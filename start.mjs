import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { FriendlyError,publicMessage } from './lib/state.mjs';
import pkg from './package.json' with {type:'json'};

const onMac=process.platform==='darwin';
function launch(bin,args) {
  return new Promise((resolve,reject)=>{
    const proc=spawn(bin,args,{shell:false,stdio:'ignore',windowsHide:true,timeout:12000});
    const failed=()=>reject(new FriendlyError('系统未能打开浏览器，请检查默认浏览器设置。'));
    proc.once('error',failed);
    proc.once('close',code=>code===0?resolve():failed());
  });
}
function openExternal(url){
  if(onMac)return launch('/usr/bin/open',[url]);
  if(process.platform==='win32')return launch('rundll32.exe',['url.dll,FileProtocolHandler',url]);
  return launch('xdg-open',[url]);
}

// The self-test never reads account data and needs no Internet or browser.
async function checkInstallation(start){
  const dir=mkdtempSync(join(tmpdir(),'folio-self-test-'));
  let service;
  try{
    service=await start({dir,http:async()=>{throw Error('offline');}});
    for(const path of ['/','/main.js','/messages.js','/icons.js','/clipboard.js','/clipboard.css','/repository.js','/repository.css','/structure.js','/reading.js','/trace.js','/walk.js','/follow.js','/logicmap.js','/study.js','/logicmap.css','/study.css','/pptx.js','/deck.js','/temml.min.js','/notes.js','/notes.css','/lesson.js','/viewer.js','/projector.mjs','/vendor/pptx/emf-converter.js','/vendor/pptx/font-fallbacks.js','/vendor/pptx/main.wasm','/vendor/pptx/pptx-renderer.js','/vendor/pptx/utils.js','/vendor/pptx/wasm-compat.js','/vendor/pptx/wmf-converter.js','/vendor/pptx/zip.js','/deck.css','/skills.js','/skills.css','/privacy.js','/privacy.css','/codeview.js','/codeview.css','/view.css','/vendor/pdf/pdf.min.mjs','/vendor/pdf/pdf.worker.min.mjs']){
      const result=await fetch(service.origin+path,{signal:AbortSignal.timeout(4000)});
      if(!result.ok)throw new FriendlyError('资源不完整，请重新解压。缺少 '+path);
      await result.arrayBuffer();
    }
    const init=await fetch(service.origin+'/api/init',{method:'POST',body:'{}',
      headers:{origin:service.origin,'content-type':'application/json','x-folio-session':new URL(service.url).hash.slice(1)},
      signal:AbortSignal.timeout(4000)});
    if(!init.ok || !(await init.json()).prefs)throw new FriendlyError('本机服务初始化失败。');
    console.log('启动自检通过。界面文件和本机服务正常。未访问真实账号或调用模型。');
  }finally{
    if(service)await service.close();
    rmSync(dir,{recursive:true,force:true});
  }
}

async function main(){
  const [major,minor]=process.versions.node.split('.').map(Number);
  if(major<22 || (major===22&&minor<13))throw new FriendlyError('当前 Node.js '+process.version+' 版本偏低，请安装 22.13 或更高版本。');
  const {start}=await import('./lib/app.mjs');
  const flags=process.argv.slice(2);
  if(flags.includes('--check'))return checkInstallation(start);
  const service=await start({openExternal});
  let exiting=false, terminal;
  async function done(){
    if(exiting)return;
    exiting=true;terminal?.close();
    await service.close();process.exit(0);
  }
  for(const sig of ['SIGTERM','SIGHUP','SIGINT'])process.on(sig,done);
  console.log('\n  Folio '+pkg.version+'  ·  本机服务已启动。使用时保持此窗口打开，按 Control + C 退出。');
  function showURL(){
    console.log('  将下方整行复制到本机浏览器地址栏。链接含临时凭证，请勿分享或截图。\n  '+service.url);
  }
  if(process.stdin.isTTY){
    terminal=createInterface({input:process.stdin,output:process.stdout});
    terminal.on('SIGINT',done);
    terminal.on('line',line=>{
      if(line.trim().toLowerCase()==='q')return done();
      if(line.trim().toLowerCase()==='u')return showURL();
      if(!line.trim())openExternal(service.url).catch(e=>console.error(publicMessage(e)));
    });
    console.log('  按回车重新打开默认浏览器，输入 u 再回车显示本机地址，输入 q 再回车退出。\n');
  }
  if(flags.includes('--url'))return showURL();
  try {
    if(onMac && !flags.includes('--browser')){
      try{
        await launch('/usr/bin/open',['-na','Google Chrome','--args','--app='+service.url,'--window-size=1190,865']);
        return;
      }catch{
        console.log('  未能打开 Chrome 独立窗口，正在使用系统默认浏览器。');
      }
    }
    await openExternal(service.url);
  }catch(e){
    console.error('  '+publicMessage(e));
    if(!terminal)showURL();
  }
}
main().catch(e=>{
  const known={ERR_MODULE_NOT_FOUND:'缺少项目文件，请重新解压完整的 Folio 文件夹。',
    EADDRINUSE:'无法分配本机端口，请关闭旧的 Folio 后重试。',
    EPERM:'无法启动本机服务，请检查终端是否可以访问项目文件夹。',
    EADDRNOTAVAIL:'无法连接本机回环地址 127.0.0.1。'};
  console.error(known[e?.code] || publicMessage(e));
  process.exit(1);
});
