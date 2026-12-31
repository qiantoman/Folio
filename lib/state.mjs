import { mkdirSync, readFileSync, writeFileSync, renameSync, rmSync, chmodSync, openSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';

export class FriendlyError extends Error {}
export function check(condition, why) {
  if (!condition) throw new FriendlyError(why);
}
export function publicMessage(err) {
  if (err instanceof FriendlyError) return err.message;
  if (err?.name === 'TimeoutError') return '请求超时。请检查网络或模型运行状态，然后重试。';
  if (err?.name === 'AbortError') return '已停止。';
  if (['EACCES','EROFS','ENOSPC'].includes(err?.code)) return '本机无法写入数据，请检查目录权限和磁盘空间。';
  return '请求未完成。请检查连接，或重新打开工作台后再试。';
}
export const randomSecret = () => randomBytes(32).toString('base64url');

export function dataStore(dir) {
  mkdirSync(dir,{recursive:true,mode:0o700});
  chmodSync(dir,0o700);
  const read=(name, init)=>{
    try { return JSON.parse(readFileSync(join(dir,name+'.json'),'utf8')); }
    catch(e) { if(e.code==='ENOENT') return init; throw new FriendlyError('本地数据文件无法读取，请先备份 '+name+'.json。'); }
  };
  const write=(name, value)=>{
    const file=join(dir,name+'.json'), tmp=file+'.'+randomUUID();
    try {
      writeFileSync(tmp, JSON.stringify(value), {mode:0o600,flag:'wx'});
      renameSync(tmp,file);
    } finally { rmSync(tmp,{force:true}); }
    return value;
  };
  // Only one process may renew the saved OAuth sessions.
  function acquire(){
    const file=join(dir,'running.lock');
    function create(){
      const fd=openSync(file,'wx',0o600);
      try {writeFileSync(fd,''+process.pid);} finally {closeSync(fd);}
    }
    try {create();} catch (e) {
      if(e.code!=='EEXIST')throw e;
      const pid=Number(readFileSync(file,'utf8'));
      if (Number.isInteger(pid) && pid>0) {
        try {process.kill(pid,0);throw new FriendlyError('Folio 已在运行。请返回原来的窗口，或先结束原来的进程。');}
        catch(err) { if(err.code!=='ESRCH')throw err; }
      } else throw new FriendlyError('启动锁文件不可用，请检查 Folio 的数据目录。');
      rmSync(file,{force:true});create();
    }
    return ()=>rmSync(file,{force:true});
  }
  return {read,write,acquire};
}

// Only the main process can unlock the desktop vault. The web launcher
// must never replace the vault with a plaintext account on another launch.
export function accountStore(store,protection){
  const legacy=store.read('accounts',null);
  if(!protection && legacy?.vault!==undefined){
    let current=null;
    return {read:()=>current,write:(_,value)=>(current=value),temporary:true};
  }
  if(!protection)return store;
  const write=(_,value)=>{
    const sealed=protection.encrypt(JSON.stringify(value));
    check(typeof sealed==='string'&&sealed.length>0,'无法安全地保存账号。');
    store.write('accounts',{vault:1,sealed});
    return value;
  };
  let snapshot=legacy;
  if(legacy?.vault!==undefined){
    try{
      if(legacy.vault!==1||typeof legacy.sealed!=='string')throw Error();
      snapshot=JSON.parse(protection.decrypt(legacy.sealed));
      if(!Array.isArray(snapshot?.profiles)||!snapshot.host)throw Error();
    }catch{throw new FriendlyError('无法解锁本机账号，请在原来的 Mac 用户中检查钥匙串。原文件已保留。');}
  }else if(legacy){
    check(Array.isArray(legacy.profiles)&&legacy.host,'本机账号文件格式有误，原文件已保留。');
    write('accounts',legacy);
  }
  return {read:()=>snapshot,write};
}

// A prompt is plain text. Copy only these three fields into a request or
// history record, independently of later changes to the local collection.
export function skillSnapshot(value){
  const {id,name,prompt}=value||{};
  check(typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id),'技能编号无效。');
  check(typeof name==='string'&&name.trim()&&name.length<=24&&!/[\x00-\x1f\x7f]/.test(name),'请输入 1 到 24 字的技能名称。');
  check(typeof prompt==='string'&&prompt.trim()&&prompt.length<=16000&&!prompt.includes('\0'),'请输入 1 到 16,000 字的技能说明。');
  return {id,name:name.trim(),prompt};
}

export function skillStore(store){
  const list=()=>store.read('skills',[]).map(skillSnapshot);
  const key=name=>name.normalize('NFKC').toLowerCase();
  return {
    list,
    save(value){
      const items=list(),create=value?.id===undefined;
      const skill=skillSnapshot({id:create?randomUUID():value.id,name:value?.name,prompt:value?.prompt});
      const index=items.findIndex(item=>item.id===skill.id);
      check(create||index!==-1,'技能不存在或已删除。');
      check(!create||items.length<30,'最多保存 30 个技能，请先删除不用的技能。');
      check(!items.some(item=>item.id!==skill.id&&key(item.name)===key(skill.name)),'已有同名技能，请换个名称。');
      if(create)items.push(skill);
      else items[index]=skill;
      return store.write('skills',items);
    },
    remove(id){
      const items=list(),index=items.findIndex(item=>item.id===id);
      check(index!==-1,'技能不存在或已删除。');
      items.splice(index,1);
      return store.write('skills',items);
    }
  };
}

export function historyStore(store) {
  const read=()=>store.read('history',[]);
  return {
    list:()=>read().map(({id,title,kind,time,action,model,provider,language,turns,skill,study})=>({
      id,title,kind,time,action,model,provider,language,excerpt:turns[0].answer.slice(0,140),
      ...(action==='custom'?{skillName:skill?.name}:{}),...(action==='slides'?{study}:{})})),
    get(id){ const item=read().find(r=>r.id===id);check(item,'记录已删除。');return item; },
    progress(id,index,done){
      const records=read(),item=records.find(r=>r.id===id);
      check(item?.kind==='github'&&['route','trace'].includes(item.action),'没有找到这条阅读记录。');
      const trace=item.action==='trace';
      const inRange=n=>Number.isSafeInteger(n)&&n>=0&&n<(trace?40:12);
      check(inRange(index)&&Array.isArray(done)&&done.length<=(trace?0:12)&&done.every(inRange),'阅读进度无效。');
      item.progress={index,done:[...new Set(done)]};
      store.write('history',records);
      return item.progress;
    },
    remove(id){ store.write('history',read().filter(r=>r.id!==id)); },
    clear(){ store.write('history',[]); },
    save(input,answer){
      const old=read(), id=input.id || randomUUID();
      const previous=input.id&&old.find(r=>r.id===id);
      if(input.id && !previous)return null;
      const {source,title,kind,action,model,language,provider,turns,question}=input;
      const item={id,time:Date.now(),source,title,kind,action,model,language,provider,
          account:provider==='chatgpt'?input.account:null,
          turns:[...turns,{question,answer}]};
      if(action==='custom')item.skill=skillSnapshot(input.skill);
      if(action==='slides')item.study=input.study;
      // Preserve a record of which pages were seen without persisting the images.
      if(input.slideImages?.length||previous?.visualPages?.length){
        item.visualPages=[...new Set([...(previous?.visualPages||[]),...(input.slideImages||[]).map(s=>s.page)])];
      }
      const all=[item,...old.filter(r=>r.id!==id)].slice(0,30);
      while(all.length>1 && Buffer.byteLength(JSON.stringify(all))>12*1024*1024) all.pop();
      store.write('history',all);
      return id;
    }
  };
}

export async function limited(response,limit=1048576) {
  let size=0,parts=[];
  check(response.body,'服务器没有返回内容。');
  for await(const chunk of response.body) {
    size+=chunk.length;
    check(size<=limit,'返回的数据过大，请改用较小的文件。');
    parts.push(Buffer.from(chunk));
  }
  return Buffer.concat(parts).toString('utf8');
}
export async function jsonResponse(response,limit){
  try {return JSON.parse(await limited(response,limit));}
  catch(e){ if(e instanceof FriendlyError)throw e;throw new FriendlyError('服务返回了无法解析的数据。'); }
}
