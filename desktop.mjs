// Installed desktop entry. Electron supplies its own Node.js and Chromium.
import { app, BrowserWindow, dialog, Menu, shell, session } from 'electron';
import { writeFileSync, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { start } from './lib/app.mjs';
import { publicMessage } from './lib/state.mjs';
import { createNetwork } from './lib/network.mjs';

const testing=process.argv.includes('--folio-smoke-test');
let service,win,testDir;
app.setName('Folio');
if(testing){
  // Use an isolated temporary profile, never the user's real credentials.
  testDir=process.env.FOLIO_CHECK_DIR;
  if(!testDir||!/^folio-build-[A-Za-z0-9]{6}$/.test(basename(testDir))||
    realpathSync(dirname(testDir))!==realpathSync(tmpdir())||!lstatSync(testDir).isDirectory()){
    throw Error('Missing isolated build directory');
  }
  const profile=join(testDir,'profile');
  mkdirSync(profile,{mode:0o700});app.setPath('userData',profile);app.setPath('sessionData',profile);
  app.commandLine.appendSwitch('disable-background-networking');
  app.dock?.hide();
}

function focusWindow(){
  if(!win||win.isDestroyed())return;
  if(win.isMinimized())win.restore();
  win.show();win.focus();
}
function configureMenu(){
  if(process.platform!=='darwin')return;
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'Folio',submenu:[
      {role:'about',label:'关于 Folio'},{type:'separator'},
      {role:'hide',label:'隐藏 Folio'},{role:'hideOthers',label:'隐藏其他应用'},
      {role:'unhide',label:'全部显示'},{type:'separator'},{role:'quit',label:'退出 Folio'}]},
    {label:'编辑',submenu:[
      {role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},
      {role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},
      {role:'selectAll',label:'全选'}]},
    {label:'显示',submenu:[{role:'resetZoom',label:'实际大小'},{role:'zoomIn',label:'放大'},
      {role:'zoomOut',label:'缩小'},{type:'separator'},{role:'togglefullscreen',label:'切换全屏'}]},
    {label:'窗口',submenu:[{role:'minimize',label:'最小化'},{role:'zoom',label:'缩放'},{role:'close',label:'关闭窗口'}]}
  ]));
}

async function checkWindow(){
  // Verify the packaged renderer, including its protected localhost session.
  // An error fallback page can also finish loading, so check actual controls.
  const ready=await win.webContents.executeJavaScript(`(async()=>{
    for(let i=0;i<120;i++){
      const actions=document.querySelectorAll('button[data-act="execute"]');
      if(actions.length===3 && document.querySelector('#zone') && document.querySelector('#model')){
        const status=await fetch('/api/status',{method:'POST',body:'{}',
          headers:{'Content-Type':'application/json','X-Folio-Session':sessionStorage.getItem('folioSession')}});
        return status.ok && Array.isArray((await status.json()).accounts);
      }
      await new Promise(r=>setTimeout(r,100));
    }
    return false;
  })()`);
  if(!ready)throw Error('Packaged renderer initialization failed');
  await service.close();service=null;
  writeFileSync(join(testDir,'checked'),app.getVersion(),{mode:0o600,flag:'wx'});
  app.exit(0);
}

async function launch(){
  await app.whenReady();
  const upstream=session.fromPartition('folio-external',{cache:false});
  await upstream.setProxy({mode:'system'});
  const network=createNetwork({desktop:(url,options)=>upstream.fetch(url,options)});
  await session.defaultSession.setProxy({mode:'direct'});
  const offline=()=>{throw Error('Network disabled during application check');};
  service=await start(testing?{dir:join(testDir,'data'),http:offline,openExternal:offline}
    :{network,openExternal:url=>shell.openExternal(url)});
  session.defaultSession.setPermissionRequestHandler((_contents,_permission,cb)=>cb(false));
  win=new BrowserWindow({width:1190,height:865,minWidth:740,minHeight:620,show:false,
    backgroundColor:'#f8f9f6',title:'Folio',autoHideMenuBar:true,
    webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,devTools:!app.isPackaged}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',(event,url)=>{if(new URL(url).origin!==service.origin)event.preventDefault();});
  if(!testing){
    configureMenu();
    win.once('ready-to-show',focusWindow);
    app.on('second-instance',focusWindow);
    app.on('activate',focusWindow);
    app.on('window-all-closed',async()=>{await service?.close();app.quit();});
  }
  await win.loadURL(service.url);
  if(testing)await checkWindow();
}

if(!testing&&!app.requestSingleInstanceLock())app.quit();
else launch().catch(async err=>{
  const message=publicMessage(err);
  if(testing)console.error('Folio 应用自检失败。',err?.code||err?.name||'',message);
  else dialog.showErrorBox('无法打开 Folio',message+'\n如有旧版在终端运行，请先按 Control + C 停止它。');
  await service?.close().catch(()=>{});app.exit(1);
});
