// Main process only. No renderer-controlled URLs, filesystem paths, or release
// metadata are accepted by the updater.
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {FriendlyError,limited} from '../lib/state.mjs';

export const feedbackURL='https://tally.so/r/2jLoxg';
export function openFeedback({url},source,origin,open){
  try{
    const page=new URL(source);
    if(url===feedbackURL&&page.origin===origin&&page.pathname==='/')open(feedbackURL).catch(()=>{});
  }catch{/* Invalid or destroyed frame. */}
  return {action:'deny'};
}

// Electron 45's synchronous API matches Folio's atomic JSON store. Fail
// closed when the login keychain is locked or its private key changes.
export function credentialProtection(storage) {
  const protect=fn=>value=>{
    try{
      if(typeof value==='string' && storage?.isEncryptionAvailable() &&
        !(process.platform==='linux' && storage.getSelectedStorageBackend?.()==='basic_text'))return fn(value);
    }catch{/* Do not expose platform errors or credential contents. */}
    throw new FriendlyError('无法访问登录钥匙串。请解锁后重试。 / Unlock the login keychain and try again.');
  };
  return {
    encrypt:protect(value=>storage.encryptString(value).toString('base64')),
    decrypt:protect(value=>storage.decryptString(Buffer.from(value,'base64')))
  };
}

export function releaseBase(repository){
  if(!/^[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}$/i.test(repository)||
    ['.','..'].includes(repository.split('/')[1]))throw Error('Invalid release repository');
  return 'https://github.com/'+repository+'/releases';
}
function versionParts(value){
  if(typeof value!=='string'||!/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(value))throw Error('Invalid version');
  return value.split('.').map(Number);
}
export function manifestName(arch){
  if(!['arm64','x64'].includes(arch))throw Error('Invalid architecture');
  return 'folio-mac-'+arch+'.json';
}
export function candidate({version,arch,size,sha256},expectedArch,current,repository){
  const next=versionParts(version),running=versionParts(current);
  if(arch!==expectedArch||!Number.isSafeInteger(size)||size<1||size>1024*1024*1024||
     typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256))throw Error('Invalid manifest');
  const first=next.findIndex((v,i)=>v!==running[i]);
  if(first<0||next[first]<running[first])return null;
  const name='Folio-'+version+'-mac-'+arch+'.zip';
  return {version,name:'Folio '+version,size,sha256,url:releaseBase(repository)+'/download/v'+version+'/'+name};
}

// Squirrel stages a downloaded update for the next launch even if the user
// never calls quitAndInstall. Ask before giving it a feed. Serve exactly the
// approved entry once, avoiding a second, mutable remote manifest lookup.
export function approvedFeed(entry){
  return new Promise((resolve,reject)=>{
    const route='/'+randomBytes(32).toString('hex');
    const server=createServer({headersTimeout:5000},(req,res)=>{
      if(req.method!=='GET'||req.url!==route||req.headers.host!==host){
        res.writeHead(404).end();return;
      }
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store',Connection:'close'});
      res.end(JSON.stringify(entry));stop();
    });
    let timer,host;
    function stop(){clearTimeout(timer);server.close();}
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      host='127.0.0.1:'+server.address().port;
      timer=setTimeout(stop,30000);timer.unref();
      resolve({url:'http://'+host+route,stop});
    });
  });
}

export function updateChecks({repository,arch,current,fetch,updater,ask,feed=approvedFeed}){
  let pending=false,ready=false,stopFeed;
  function release(){stopFeed?.();stopFeed=null;pending=false;}
  const notify=(id,version)=>Promise.resolve(ask(id,version)).catch(()=>false);
  async function restart(){
    if(await notify('restart'))updater.quitAndInstall();
  }
  if(repository){
    updater.on('error',()=>{release();void notify('error');});
    updater.on('update-not-available',()=>{release();void notify('latest');});
    updater.on('update-downloaded',()=>{release();ready=true;void restart();});
  }
  return async function check(manual=false){
    if(!repository){if(manual)await notify('disabled');return;}
    if(ready){if(manual)await restart();return;}
    if(pending){if(manual)await notify('busy');return;}
    pending=true;
    let downloading=false;
    try{
      const url=releaseBase(repository)+'/latest/download/'+manifestName(arch);
      const res=await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
      if(!res.ok)throw Error('Manifest unavailable');
      const entry=candidate(JSON.parse(await limited(res,4096)),arch,current,repository);
      if(!entry){if(manual)await notify('latest');return;}
      if(!await notify('download',entry.version))return;
      const local=await feed(entry);stopFeed=local.stop;
      updater.setFeedURL({url:local.url,serverType:'default'});
      updater.checkForUpdates();downloading=true;
    }catch{
      if(manual||stopFeed)await notify('error');
    }finally{if(!downloading)release();}
  };
}
