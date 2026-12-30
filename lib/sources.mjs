import {posix} from 'node:path';
import {githubLimits} from './github-limits.mjs';
import {openArchive,archiveBytes} from './archive.mjs';
import {check,FriendlyError,jsonResponse,limited,randomSecret} from './state.mjs';

// Every network destination is constructed here. Never fetch a URL from the
// tree, imports or README. Treat everything in the repository as inert data.
export function parseRepository(s) {
  const m=/^(?:https:\/\/)?github\.com\/([a-z\d](?:[a-z\d-]{0,38}))\/([a-z\d_.-]{1,100})\/?(?:[?#][^\s]*)?$/i.exec(String(s).trim());
  check(m,'请输入公开仓库的首页，例如 https://github.com/owner/repo');
  const repo=m[2].replace(/\.git$/i,'');
  check(repo && !/^\.{1,2}$/.test(repo),'仓库名称无效。');
  return m[1]+'/'+repo;
}

const sourceExt=/\.(?:[cm]?[jt]sx?|c|h|cc|cpp|cxx|hh|hpp|hxx|m|mm|py|java|kt|kts|swift|go|rs|rb|sql|cs|scala|r|jl|dart|vue|sh|bash|zsh|zig|lua|ex|exs|php|svelte|html?|css|scss|pl|asm|cu|clj|hs|fs|erl|sol)$/i;
const textExt=/\.(?:txt|md|mdx|rst|json|csv|toml|xml|ya?ml|tex|ini|gradle|proto|graphql|pyi)$/i;
const vendor=/^(?:node_modules|vendor|dist|build|out|target|venv|__pycache__|coverage|third[-_]party|generated|__generated__|bower_components)$/i;
const reserved=/(?:^|\/)(?:(?:app[-_])?(?:secrets?|credentials?|private[-_]?keys?|service[-_]?account|id_rsa|tokens?)(?:[._-].*)?|package-lock\.json|yarn\.lock|pnpm-lock\.ya?ml|composer\.lock|.*\.(?:min|bundle|generated|g)\.[^.]+|.*\.pb\.go)$/i;
const maxFiles=1200, maxBytes=350000, autoFiles=12, autoChars=200000;
const sha=value=>typeof value==='string'&&/^[a-f0-9]{40}$/i.test(value);

export function isSource(path) {
  return typeof path==='string' && path.length>0 && path.length<=256 && path.isWellFormed()
    && !path.split('/').some(part=>!part || part.startsWith('.') || vendor.test(part) ||
      /[\x00-\x1f\x7f\\\u202a-\u202e\u2066-\u2069]/.test(part))
    && !reserved.test(path)
    && (sourceExt.test(path)||textExt.test(path)||/(?:^|\/)(?:Makefile|Dockerfile|Readme|go\.mod)$/i.test(path));
}

function score({path,size}) {
  const file=posix.basename(path).toLowerCase();
  let rank=sourceExt.test(path)?50:0;
  if(/^(?:main|__main__|cli|entry|program|application|bootstrap)\./.test(file))rank+=100;
  else if(/^(?:app|index|server|run|start|lib|manage)\./.test(file))rank+=72;
  else if(/(?:application|main|server)\.java$/.test(file)||/^(?:core|agent|default|engine|runner|model|router)\./.test(file))rank+=40;
  if(/(?:^|\/)(src|lib|cmd|app|bin|run|core)\//i.test(path))rank+=18;
  if(/(?:^|\/)(?:test|tests|__tests__|testing|spec|mock|fixtures?|examples?|samples?|benchmarks?|docs?|demo|tutorials?|scripts?)\/|(?:^|\/)test_|[._-](?:test|spec)[.]/i.test(path))rank-=160;
  if(/\.d\.[cm]?ts$|\.config\.[cm]?[tj]s$|(?:^|\/)setup\.py$/i.test(path))rank-=80;
  if(/\.(?:css|scss|html?|h|hh|hpp|hxx)$/i.test(file))rank-=25;
  if(size>90000)rank-=40;
  if(size<15)rank-=10;
  return rank-path.split('/').length*3;
}

function indexTree(tree) {
  check(Array.isArray(tree?.tree),'无法读取这个仓库的目录。');
  const entries=tree.tree.filter(e=>e?.type==='blob'&&['100644','100755',undefined].includes(e.mode)
    &&isSource(e.path)&&(e.size===undefined||(Number.isInteger(e.size)&&e.size>=0&&e.size<=maxBytes)));
  const ranked=entries.map(e=>({path:e.path,size:e.size,sha:e.sha,score:score(e)}))
    .sort((a,b)=>b.score-a.score||a.path.localeCompare(b.path,'en'));
  const readme=ranked.find(e=>/^readme(?:\.(?:md|rst|txt|mdx))?$/i.test(e.path))
    ||ranked.find(e=>/^docs\/readme(?:\.(?:md|rst|txt|mdx))?$/i.test(e.path));
  const keep=ranked.slice(0,maxFiles);
  if(ranked.length>maxFiles){
    const necessary=ranked.filter(e=>e===readme||['pyproject.toml','package.json'].includes(e.path));
    for(const entry of necessary){
      if(keep.includes(entry))continue;
      const at=keep.findLastIndex(item=>!necessary.includes(item));
      keep[at]=entry;
    }
  }
  const files=new Map(keep.map(e=>[e.path,e]));
  return {files,readme,revision:sha(tree.sha)?tree.sha:'',partial:!!tree.truncated||ranked.length>keep.length};
}

// Look up references only against known, eligible paths. Guesses never create
// new network targets. This is a heuristic, not a language parser or executor.
function resolver(sources) {
  const known=new Map(sources.map(e=>[e.path,e]));
  const stems=new Map();
  for(const e of sources){
    const stem=e.path.replace(/\.[^.]+$/,'');
    for(const alias of [stem,stem.replace(/\/(?:index|__init__|mod)$/, '')]){
      if(!stems.has(alias))stems.set(alias,e);
    }
  }
  function lookup(raw){
    const path=posix.normalize(raw).replace(/^\/+/, '');
    return known.get(path)||stems.get(path)||stems.get(path.replace(/\.[cm]?jsx?$/i,''));
  }
  return function resolve(path,ref){
    if(!ref||ref.length>256||ref.includes('://'))return;
    const dir=posix.dirname(path);
    if(ref.startsWith('.'))return lookup(posix.join(dir,ref));
    const bare=ref.replace(/^[@~]\//,'');
    for(const base of ['',dir,'src','lib','app','src/main/java','src/main/kotlin']){
      const found=lookup(posix.join(base,bare));
      if(found)return found;
    }
  };
}

// Read declared launch targets as data. No scripts, packages or TOML hooks run.
function entryHints(path,content){
  if(path==='pyproject.toml'){
    const refs=[];let section=false;
    for(const raw of content.split('\n')){
      const line=raw.trim();
      if(line.startsWith('['))section=/^\[(?:project\.(?:gui-)?scripts|tool\.poetry\.scripts)\]/.test(line);
      if(section){
        const m=/=\s*["']([\w.]+):/.exec(line);
        if(m)refs.push(m[1].replaceAll('.','/'));
      }
    }
    return refs.slice(0,15);
  }
  let p;
  try{p=JSON.parse(content);}catch{return [];}
  if(!p||typeof p!=='object')return [];
  const refs=[typeof p.bin==='string'?p.bin:null,p.main,p.module,p.exports?.['.'],p.exports];
  if(p.bin&&typeof p.bin==='object')refs.push(...Object.values(p.bin).slice(0,10));
  for(const script of [p.scripts?.start,p.scripts?.dev]){
    const m=typeof script==='string'&&/^(?:node|tsx|ts-node|bun)\s+([./\w-]+)/.exec(script.trim());
    if(m)refs.push(m[1]);
  }
  return refs.filter(v=>typeof v==='string');
}

function references(path,text){
  const refs=[];
  const add=ref=>{if(ref&&ref.length<=256&&refs.length<80)refs.push(ref);};
  if(/\.[cm]?[tj]sx?$|\.(?:vue|svelte|html?)$/i.test(path)){
    for(const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*|\bsrc\s*=\s*)["']([^"'\r\n]{1,256})["']/g)){
      if(/^(?:\.|\/|[@~]\/)/.test(m[1]))add(m[1]);
    }
  }else if(/\.py$/i.test(path)){
    const python=mod=>{
      const dots=mod.match(/^\.+/)?.[0].length||0;
      return (dots?'./'+'../'.repeat(dots-1):'')+mod.slice(dots).replaceAll('.','/');
    };
    for(const m of text.matchAll(/^[ \t]*from[ \t]+([\w.]+)[ \t]+import[ \t]+([^\n#]{1,500})/gm)){
      const mod=python(m[1]);
      add(mod);
      for(const part of m[2].replace(/[()]/g,'').split(',')){
        const name=part.trim().split(/\s/)[0];
        if(name)add(mod+'/'+name);
      }
    }
    for(const m of text.matchAll(/^[ \t]*import[ \t]+([^\n#]{1,500})/gm)){
      for(const part of m[1].split(','))add(python(part.trim().split(/\s/)[0]));
    }
  }else if(/\.(?:c|cc|cpp|cxx|h|hh|hpp|hxx|m|mm|cu)$/i.test(path)){
    for(const m of text.matchAll(/^[ \t]*#[ \t]*include[ \t]*["<]([^"<>\r\n]{1,256})[">]/gm)){
      add('./'+m[1]);add(m[1]);add('include/'+m[1]);
      const stem=m[1].replace(/\.(?:h|hh|hpp|hxx)$/,'');
      if(stem!==m[1])for(const ext of ['cpp','c','cc','cxx'])add(stem+'.'+ext);
    }
  }else if(/\.rs$/i.test(path)){
    for(const m of text.matchAll(/\b(?:mod|use)\s+([\w:]+)/g)){
      const mod=m[1].replace(/^crate::/,'').replaceAll('::','/');
      add(mod);add(posix.dirname(mod));
    }
  }else if(/\.(?:java|kt|scala)$/i.test(path)){
    for(const m of text.matchAll(/\bimport\s+([\w.]+)/g))add(m[1].replaceAll('.','/'));
  }
  return refs;
}

function validText(text){
  check(text.trim()&&!text.includes('\0')&&!text.includes('\ufffd')&&!/^version https:\/\/git-lfs\.github\.com\/spec\/v1/.test(text),
    '文件为空、不是 UTF-8 文本或只包含 Git LFS 指针。');
  check(!/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/.test(text),'文件可能包含私钥，已跳过。');
  return text;
}

export function githubClient(http=fetch){
  // Small per-workbench caches use immutable Git identifiers, never branch names.
  const snapshots=new Map(),blobs=new Map(),apiLimits=githubLimits();
  const archives=new Map(),downloadLimits=githubLimits();
  function remember(cache,key,value,cap){
    cache.delete(key);cache.set(key,value);
    if(cache.size>cap)cache.delete(cache.keys().next().value);
  }
  async function get(path,raw,signal,allowMissing=false) {
    let result;
    signal?.throwIfAborted();
    apiLimits.check();
    try {
      const timeout=AbortSignal.timeout(15000);
      result=await http('https://api.github.com/repos/'+path,{
        redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout,
        headers:{Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json','User-Agent':'Folio-Desktop'}
      });
    } catch(e){
      signal?.throwIfAborted();
      if(e instanceof FriendlyError)throw e;
      throw new FriendlyError('连不上 GitHub。请检查网络和仓库地址，或用文件、文本导入。');
    }
    await apiLimits.inspect(result);
    if(!result.ok){
      await result.body?.cancel().catch(()=>{});
      if(allowMissing && result.status===404)return null;
      check(result.status!==404,'找不到这个公开仓库或文件，请确认地址和访问权限。');
      throw new FriendlyError('GitHub 暂时无法返回内容（HTTP '+result.status+'）。');
    }
    return raw?limited(result,maxBytes):jsonResponse(result,8*1024*1024);
  }
  async function treeFor(name,signal,revision=''){
    if(revision){
      check(sha(revision),'仓库版本无效，请重新导入。');
      const cached=snapshots.get(name+':'+revision);
      if(cached)return cached;
    }
    const tree=indexTree(await get(name+'/git/trees/'+(revision||'HEAD')+'?recursive=1',false,signal));
    check(!revision||revision===tree.revision,'仓库版本已变化，请重新导入。');
    remember(snapshots,name+':'+tree.revision,tree,5);
    return tree;
  }
  async function content(name,entry,signal,pinned){
    signal?.throwIfAborted();
    if(sha(entry.sha)){
      const key=name+':'+entry.sha;
      if(blobs.has(key))return blobs.get(key);
      const text=validText(await get(name+'/git/blobs/'+entry.sha,true,signal));
      remember(blobs,key,text,24);
      return text;
    }
    check(!pinned,'缺少该版本的文件标识，请重新导入仓库。');
    return validText(await get(name+'/contents/'+entry.path.split('/').map(encodeURIComponent).join('/'),true,signal));
  }
  // No filesystem writes, GitHub account or model access. Archive handles
  // never enter prompts; each one refers to a single immutable byte buffer.
  function archiveTree(buffer,local){
    const archive=openArchive(buffer);
    const tree=indexTree({tree:archive.tree,sha:archive.revision});
    check(tree.files.size,'源码包中没有可读取的源码或文档。');
    return {...tree,archive,local,archiveId:randomSecret()};
  }
  async function download(name,signal){
    downloadLimits.check();
    const timeout=AbortSignal.timeout(20000);
    const work=signal?AbortSignal.any([signal,timeout]):timeout;
    const result=await http('https://codeload.github.com/'+name+'/zip/HEAD',{
      signal:work,redirect:'error',credentials:'omit',
      headers:{Accept:'application/zip','User-Agent':'Folio-Desktop'}
    });
    await downloadLimits.inspect(result);
    if(!result.ok){
      result.body?.cancel().catch(()=>{});
      if(result.status===404)throw Object.assign(new FriendlyError('找不到这个公开仓库，请核对地址和访问权限。'),{denied:true});
      return null;
    }
    const buffer=await archiveBytes(result.body,result.headers.get('content-length'));
    work.throwIfAborted();
    return archiveTree(buffer,false);
  }
  async function repository(url,signal){
    const name=parseRepository(url);
    signal?.throwIfAborted();
    let tree;
    try{tree=await download(name,signal);}
    catch(e){
      signal?.throwIfAborted();
      if(e.limited||e.denied)throw e;
      // Some repositories exceed our bounded archive size and some networks
      // do not offer codeload. Use the selective public API in those cases.
    }
    signal?.throwIfAborted();
    if(!tree)tree=await treeFor(name,signal);
    return describe(name,tree,signal);
  }
  async function localArchive(buffer,filename,signal){
    signal?.throwIfAborted();
    const name=String(filename||'').split(/[\\/]/).at(-1).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,180).trim();
    return describe(name||'本地源码.zip',archiveTree(buffer,true),signal);
  }
  async function describe(name,tree,signal){
    const warnings=[],documents=[];
    const readmePath=tree.readme?.path||'README.md';
    const files=Array.from(tree.files.keys()).sort((a,b)=>a.split('/').length-b.split('/').length||a.localeCompare(b,'en'));
    const code=Array.from(tree.files.values()).filter(e=>e.size!==0&&sourceExt.test(e.path)&&!/^readme\./i.test(posix.basename(e.path)));
    const resolve=resolver(code);
    const budget=AbortSignal.timeout(30000);
    const work=signal?AbortSignal.any([signal,budget]):budget;
    let stopped=null,failed=0,used=0,tooBig=0;
    async function read(entry,optional=false){
      try{
        if(tree.archive)return validText(tree.archive.read(entry.path));
        return await content(name,entry,work,!!tree.revision);
      }
      catch(e){
        signal?.throwIfAborted();
        if(e.limited||e.denied)stopped=e;
        else if(!optional&&!budget.aborted)failed++;
        return '';
      }
    }
    async function readIntro(){
      if(tree.readme)return read(tree.readme,true);
      if(tree.archive||tree.revision)return '';
      try{
        const raw=await get(name+'/readme',true,work,true);
        return raw?validText(raw):'';
      }
      catch(e){signal?.throwIfAborted();if(e.limited||e.denied)stopped=e;return '';}
    }
    const manifest=['pyproject.toml','package.json'].map(path=>tree.files.get(path)).find(e=>e&&(e.size??0)<60000);
    const config=code.length>1&&manifest?await read(manifest,true):'';
    const seen=new Set(),queue=new Set();
    function enqueue(path,refs){
      for(const ref of refs){
        const entry=resolve(path,ref);
        if(entry&&!seen.has(entry))queue.add(entry);
      }
    }
    if(config)enqueue(manifest.path,entryHints(manifest.path,config));
    let cursor=0;
    // Start with an entry point. Follow imports before filling remaining slots
    // from ordinary files. Never retry a rate-limited request or send a fragment
    // under the guise of a complete file.
    while(!stopped&&!budget.aborted&&seen.size<autoFiles&&used<autoChars){
      signal?.throwIfAborted();
      let entry=queue.values().next().value;
      if(entry)queue.delete(entry);
      else entry=code[cursor++];
      if(!entry)break;
      if(seen.has(entry))continue;
      seen.add(entry);
      const text=await read(entry);
      if(!text)continue;
      if(used+text.length>autoChars){tooBig++;continue;}
      used+=text.length;
      documents.push({path:entry.path,content:text});
      enqueue(entry.path,references(entry.path,text));
    }
    // Keep any remaining quota for source code before optional documentation.
    const readme=stopped||budget.aborted?'':await readIntro();
    signal?.throwIfAborted();
    if(stopped&&!documents.length)throw stopped;
    if(tree.partial)warnings.push('仓库目录较大，仅展示部分可读文件。');
    if(stopped)warnings.push(stopped.message+' 已保留成功读取的文件。');
    if(budget.aborted)warnings.push('自动读取超时，已保留成功读取的文件。');
    if(failed)warnings.push(failed+' 个文件为空、不可用或不适合自动读取。');
    if(tooBig)warnings.push(tooBig+' 个文件超出本次自动读取上限，可单独打开。');
    if(code.length>seen.size&&!stopped&&!budget.aborted)warnings.push('已优先读取入口和相关源码，其他文件可从目录打开。');
    if(!documents.length)warnings.push('暂未读到源代码。请从目录选择文件，或导入源码文本。');
    if(tree.archive)remember(archives,tree.archiveId,tree,3);
    return {name,files,partial:tree.partial,readme,readmePath,archiveId:tree.archiveId,local:tree.local,
      documents,warnings,revision:tree.revision,defaultPath:documents[0]?.path||''};
  }
  async function file(url,path,signal,revision='',archiveId){
    signal?.throwIfAborted();
    check(isSource(path),'不支持这个文件，请选其他源码或文档。');
    if(archiveId!==undefined){
      const tree=archives.get(archiveId);
      check(tree&&tree.revision===revision,'原源码包已不在本机缓存中，请重新导入。');
      check(tree.files.has(path),'该文件不在可读的仓库目录中。');
      return {path,content:validText(tree.archive.read(path))};
    }
    const name=parseRepository(url);
    const tree=(!revision&&snapshots.get(name+':'))||await treeFor(name,signal,revision);
    const entry=tree.files.get(path);
    check(entry,'该文件不在可读的仓库目录中。');
    return {path,content:await content(name,entry,signal,!!tree.revision)};
  }
  return {repository,file,localArchive};
}
