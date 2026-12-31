import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { check, dataStore, accountStore, historyStore, skillStore, limited, publicMessage, randomSecret } from './state.mjs';
import { archiveBytes } from './archive.mjs';
import { githubClient,parseRepository } from './sources.mjs';
import { chatGPT } from './auth.mjs';
import { providers } from './providers.mjs';
import { prepare,manualPrompt } from './actions.mjs';
import {metrics} from './metrics.mjs';
import { createNetwork } from './network.mjs';

const client=fileURLToPath(new URL('../client/',import.meta.url));
const dataDir=join(homedir(),'.folio-workbench');
const types={'.wasm':'application/wasm','.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.svg':'image/svg+xml'};
const csp="default-src 'self'; base-uri 'none'; script-src 'self'; img-src 'self' data:; style-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; form-action 'none'";
function respond(res,body,status=200,type='application/json; charset=utf-8'){
  if(res.destroyed||res.writableEnded)return;
  res.writeHead(status,{'Content-Type':type});
  res.end(type.startsWith('application/json')?JSON.stringify(body):body);
}
export async function start({dir=dataDir,network=createNetwork(),http=network.http,openExternal,credentialProtection,analytics}={}) {
  const inspect=http===network.http?network.describe:async()=>({label:'本机测试',blocked:false});
  const store=dataStore(dir);
  const release=store.acquire();
  let closing=false;
  const unlock=()=>{if(!closing){closing=true;release();}};
  process.once('exit',unlock);
  let accounts,auth;
  try{
    accounts=accountStore(store,credentialProtection);
    auth=chatGPT(accounts,http);
  }catch(e){process.removeListener('exit',unlock);unlock();throw e;}
  const history=historyStore(store),skills=skillStore(store),github=githubClient(http),engines=providers(auth,http);
  const stats=metrics(store,http,analytics);
  const secret=randomSecret();
  const prefs=()=>({uiLanguage:'zh-CN',fontSize:17,fontWeight:500,language:'简体中文',theme:'light',
    provider:'chatgpt',model:'',history:true,...store.read('preferences',{})});
  let origin,active=null,redirect=null;
  const handle=async(req,res)=>{
    // Only the isolated slide worker needs WebAssembly compilation.
    res.setHeader('Content-Security-Policy',req.method==='GET'&&req.url==='/projector.mjs'
      ? "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'" : csp);
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    if(!origin || req.headers.host!==origin.slice(7) || !req.url.startsWith('/')||req.url.startsWith('//'))return respond(res,{},403);
    const url=new URL(req.url,origin),path=url.pathname;
    // Start the browser through a one-use local link. Never put an ID token hint
    // in OS command-line arguments, the renderer, or the localhost launch link.
    if(req.method==='GET' && redirect && path===redirect.path && Date.now()<redirect.until){
      const dest=redirect.dest;
      redirect=null;
      res.writeHead(302,{Location:dest});res.end();return;
    }
    if(req.method==='GET'&&path==='/auth/callback'){
      // Leave the code and state behind. All diagnostic information stays in
      // the session-protected app, never on a shareable callback page.
      let destination='/auth/complete';
      try{await auth.callback(url.searchParams);}catch{destination='/auth/failed';}
      res.writeHead(303,{Location:destination});res.end();return;
    }
    if(req.method==='GET'&&(path==='/auth/failed'||path==='/auth/complete')){
      const english=prefs().uiLanguage==='en';
      const message=english?(path==='/auth/complete'?
        'Sign-in complete. Return to Folio to choose a model.':
        'Sign-in was not completed. Return to Folio to view the error and network diagnostics.'):
        path==='/auth/complete'?'已完成登录。请返回 Folio 查看授权状态。':'登录未完成。请返回 Folio 的「连接模型」查看原因和诊断信息。';
      return respond(res,message+(english?'\nYou can close this page.':'\n可以关闭这个页面。'),200,'text/plain; charset=utf-8');
    }
    if(req.method==='GET'){
      const asset=path==='/'?'index.html':path.slice(1);
      if(!/^(?:(?:projector\.mjs|temml\.min\.js|messages\.js|index\.html|main\.js|icons\.js|(?:repository|codeview|clipboard|study|logicmap|deck|skills|notes|privacy)\.(?:js|css)|(?:structure|reading|trace|walk|follow|pptx|lesson|viewer)\.js|view\.css|mark\.svg)|vendor\/pptx\/(?:main\.wasm|[\w-]+\.js)|vendor\/pdf\/(?:(?:cmaps|standard_fonts)\/)?[\w.-]+)$/.test(asset) || asset.includes('..'))
        return respond(res,{},404);
      const content=await readFile(join(client,asset)).catch(()=>null);
      if(!content)return respond(res,{},404);
      return respond(res,content,200,types[extname(asset)]||'application/octet-stream');
    }
    const archive=path==='/api/repository-zip';
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-folio-session']!==secret||
      req.headers['content-type']!==(archive?'application/zip':'application/json'))return respond(res,{},403);
    const controller=new AbortController();
    res.once('close',()=>{if(!res.writableEnded)controller.abort();});
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(12*60*1000)]);
    if(archive){
      const buffer=await archiveBytes(req,req.headers['content-length']);
      let filename;
      try{filename=decodeURIComponent(req.headers['x-folio-name']||'');}catch{}
      return respond(res,await github.localArchive(buffer,filename,signal));
    }
    const data=JSON.parse(await limited({body:req},(path==='/api/run'?7:1)*1024*1024));
    let out={};
    switch(path) {
      case '/api/metrics-consent':out=stats.consent(data?.allowed);break;
      case '/api/metrics-local':stats.local(data?.event);break;
      case '/api/init':stats.visit();out={metrics:stats.status(),accountMode:accounts.temporary?'session':credentialProtection?'vault':'local',prefs:prefs(),auth:auth.view(),recent:history.list(),skills:skills.list(),network:await inspect()};break;
      case '/api/skill-save':out={skills:skills.save(data)};break;
      case '/api/skill-delete':out={skills:skills.remove(data?.id)};break;
      case '/api/network':out=await inspect();break;
      case '/api/preferences':{
        const prev=prefs();
        if(['zh-CN','en'].includes(data.uiLanguage))prev.uiLanguage=data.uiLanguage;
        if([15,17,19,21].includes(data.fontSize))prev.fontSize=data.fontSize;
        if([400,500,600].includes(data.fontWeight))prev.fontWeight=data.fontWeight;
        if(['light','dark'].includes(data.theme))prev.theme=data.theme;
        if(typeof data.history==='boolean')prev.history=data.history;
        if(typeof data.language==='string'&&data.language.length<30)prev.language=data.language;
        if(['ollama','chatgpt'].includes(data.provider)&&typeof data.model==='string'&&data.model.length<=160){
          prev.provider=data.provider;prev.model=data.model;
        }
        out=store.write('preferences',prev);break;
      }
      case '/api/history':out=history.list();break;
      case '/api/get':out=history.get(data.id);break;
      case '/api/reading-progress':
        if(prefs().history)out=history.progress(data.id,data.index,data.done);
        break;
      case '/api/remove':history.remove(data.id);break;
      case '/api/clear':history.clear();break;
      case '/api/repository':out=await github.repository(data.url,signal);break;
      case '/api/file':out=await github.file(data.url,data.path,signal,data.revision,data.archiveId);break;
      case '/api/open-repo':await openExternal('https://github.com/'+parseRepository(data.url));break;
      case '/api/prompt':out={text:manualPrompt(data)};break;
      case '/api/chatgpt':await openExternal('https://chatgpt.com/');break;
      case '/api/login':{
        check(!active,'请先停止当前生成。');
        const status=await inspect();
        check(!status.blocked,status.label);
        check(!active,'请先停止当前生成。');
        const dest=auth.begin(origin,data.id);
        redirect={path:'/auth/start/'+randomSecret(),dest,until:Date.now()+90000};
        try{await openExternal(origin+redirect.path);}catch(e){redirect=null;auth.cancel();throw e;}
        out=auth.view();break;
      }
      case '/api/logout':check(!active,'请先停止当前生成。');out=await auth.logout(data.id);break;
      case '/api/manage':await openExternal('https://chatgpt.com/settings/usage');break;
      case '/api/welcome':auth.welcome();out=auth.view();break;
      case '/api/select':check(!active,'请先停止当前生成。');out=auth.select(data.id);break;
      case '/api/cancel':redirect=null;auth.cancel();out=auth.view();break;
      case '/api/status':out=auth.view();break;
      case '/api/models':out=await engines.models(data.provider,data.account,signal);break;
      case '/api/stop':if(active && data.job===active.job)active.controller.abort();break;
      case '/api/run':{
        check(!active,'有任务正在生成，请稍后再试。');
        const input=prepare(data,history);
        check(typeof data.job==='string'&&data.job.length>0,'缺少任务编号。');
        active={job:data.job,controller};
        res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8'});
        const send=x=>{if(!res.destroyed&&!res.writableEnded)res.write(JSON.stringify(x)+'\n');};
        const finish=stats.startRun(input);
        let answer='';
        try{
          send({started:true});
          await engines.run(input,signal,piece=>{
            signal.throwIfAborted();answer+=piece;
            check(answer.length<170000,'结果过长，请分段处理。');send({piece});
          });
          signal.throwIfAborted();
          check(answer.trim(),'模型没有输出正文。可检查模型是否支持所选任务。');
          let id=null,warning='';
          if(prefs().history && input.saveAllowed)try{id=history.save(input,answer);}catch{warning='本次结果未能保存到历史记录，请先导出。';}
          finish('success');send({done:true,id,warning});
        }catch(e){finish(controller.signal.aborted?'cancelled':'failure');send({error:publicMessage(e)});}
        finally{active=null;res.end();}
        return;
      }
      default:return respond(res,{},404);
    }
    respond(res,out);
  };
  const server=createServer((req,res)=>handle(req,res).catch(err=>{
    if(!res.headersSent)respond(res,{error:publicMessage(err)},400);else res.end();
  }));
  await new Promise((yes,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',yes);});
  origin='http://127.0.0.1:'+server.address().port;
  return {url:origin+'/#'+secret,origin,async close(){
    stats.stop();active?.controller.abort();auth.cancel();
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
    process.removeListener('exit',unlock);unlock();
  }};
}
