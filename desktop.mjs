// Installed desktop entry. Electron supplies its own Node.js and Chromium.
import * as electron from 'electron';
import { writeFileSync, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { start } from './lib/app.mjs';
import { publicMessage } from './lib/state.mjs';
import { createNetwork } from './lib/network.mjs';
import { credentialProtection, openFeedback, updateChecks } from './build/mac-runtime.mjs';
import pkg from './package.json' with {type:'json'};

const {app,BrowserWindow,dialog,Menu,shell,session,safeStorage,autoUpdater}=electron;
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
async function updateDialog(id,version){
  if(!win||win.isDestroyed())return false;
  const english=await win.webContents.executeJavaScript('document.documentElement.lang==="en"');
  const t=(zh,en)=>english?en:zh;
  const messages={
    download:t('发现 Folio '+version+'，下载并在下次启动时安装？','Download Folio '+version+' and install on next launch?'),
    restart:t('更新已验证。现在重启 Folio 吗？','Update verified. Restart Folio now?'),
    latest:t('当前已是最新版本。','You have the latest version.'),
    busy:t('正在检查或下载更新。','An update check or download is in progress.'),
    disabled:t('此测试版本未启用自动更新。请向发布者获取新版本。','Automatic updates are disabled for this test build. Contact the publisher for a new copy.'),
    error:t('无法获取或验证更新，请稍后重试。','Could not retrieve or verify the update. Try again later.')
  };
  const action=id==='download'?t('下载更新','Download update'):id==='restart'?t('立即重启','Restart now'):null;
  const result=await dialog.showMessageBox(win,{
    type:id==='error'?'warning':'info',title:'Folio',message:messages[id],
    detail:id==='restart'?t('请先保存工作并等待生成完成。选“稍后”将在下次启动时更新。',
      'Save your work and let any generation finish. Choose Later to update on the next launch.'):'',
    buttons:action?[action,t('稍后','Later')]:[t('确定','OK')],defaultId:action?1:0,cancelId:action?1:0
  });
  return result.response===0;
}
function configureMenu(checkUpdates){
  if(process.platform!=='darwin')return;
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'Folio',submenu:[
      {role:'about',label:'关于 Folio'},
      {label:'检查更新… / Check for Updates…',click:()=>void checkUpdates(true)},{type:'separator'},
      {role:'hide',label:'隐藏 Folio'},{role:'hideOthers',label:'隐藏其他应用'},
      {role:'unhide',label:'全部显示'},{type:'separator'},{role:'quit',label:'退出 Folio'}]},
    {label:'编辑',submenu:[
      {role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},
      {role:'cut',label:'剪切',accelerator:'CmdOrCtrl+X'},{role:'copy',label:'复制',accelerator:'CmdOrCtrl+C'},
      {role:'paste',label:'粘贴',accelerator:'CmdOrCtrl+V'},{role:'selectAll',label:'全选',accelerator:'CmdOrCtrl+A'}]},
    {label:'显示',submenu:[{role:'resetZoom',label:'实际大小'},{role:'zoomIn',label:'放大'},
      {role:'zoomOut',label:'缩小'},{type:'separator'},{role:'togglefullscreen',label:'切换全屏'}]},
    {label:'窗口',submenu:[{role:'minimize',label:'最小化'},{role:'zoom',label:'缩放'},{role:'close',label:'关闭窗口'}]}
  ]));
}

function configureEditing(window,origin){
  const contents=window.webContents;
  const shortcuts=new Map([['c','copy'],['v','paste'],['x','cut'],['a','selectAll']]);
  function localPage(){
    if(window.isDestroyed()||contents.isDestroyed())return false;
    try{
      const url=new URL(contents.getURL());
      return url.origin===origin&&url.pathname==='/';
    }catch{return false;}
  }
  // Route real key presses through Chromium's editing commands. Preventing
  // the original event also suppresses a second paste from menu accelerators.
  contents.on('before-input-event',(event,input)=>{
    const shortcut=process.platform==='darwin'?input.meta&&!input.control:input.control&&!input.meta;
    if(!shortcut||input.type!=='keyDown'||input.shift||input.alt||input.isComposing||!localPage())return;
    const edit=shortcuts.get(input.key?.toLowerCase());
    if(!edit)return;
    event.preventDefault();
    contents[edit]();
  });
  contents.on('context-menu',(event,{isEditable,selectionText,editFlags:flags={}})=>{
    if(!localPage()||(!isEditable&&!selectionText))return;
    event.preventDefault();
    const hasSelection=!!selectionText||!!flags.canCopy;
    const item=(label,command,enabled=true)=>({label,enabled,click:()=>{if(localPage())contents[command]();}});
    const entries=[];
    if(isEditable)entries.push(item('撤销','undo',!!flags.canUndo),item('重做','redo',!!flags.canRedo),
        {type:'separator'},item('剪切','cut',hasSelection&&flags.canCut!==false));
    entries.push(item('复制','copy',hasSelection));
    if(isEditable)entries.push(item('粘贴','paste'),{type:'separator'},item('全选','selectAll'));
    Menu.buildFromTemplate(entries).popup({window});
  });
  // Commands only. No renderer gets a clipboard API, raw clipboard contents,
  // or a way to send arbitrary IPC. Keep the session permissions default-deny.
  contents.ipc.handle('folio:edit-input',(event,command)=>{
    if(event.sender!==contents||!localPage()||!window.isFocused()||
      !event.senderFrame||event.senderFrame!==contents.mainFrame||
      (command!=='copy'&&command!=='paste'))return false;
    contents[command]();
    return true;
  });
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
        if(!status.ok||!Array.isArray((await status.json()).accounts))return false;
        // Check the actual packaged controls without using the OS clipboard,
        // making a network request or spending any model quota.
        const find=selector=>document.querySelector(selector);
        find('[data-act="mode"][data-id="github"]').click();
        if(!find('#github')||!find('[data-field="github"][data-clip="paste"]'))return false;
        if(!find('[data-field="github"][data-clip="copy"]'))return false;
        find('[data-act="mode"][data-id="file"]').click();
        if(!find('#zone')||!find('#picker')||!find('[data-act="deck-example"]'))return false;
        const sample=Repo.create({name:'example/sample',files:['main.py'],
          documents:[{path:'main.py',content:'print(11)'}]});
        const slot=document.createElement('div');
        slot.innerHTML=Repo.workspace(sample);
        return !!slot.querySelector('[data-act="repo-line"][data-id="1"]')&&
          !!slot.querySelector('[data-act="repo-file"][data-id="main.py"]');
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
    :{network,openExternal:url=>shell.openExternal(url),credentialProtection:credentialProtection(safeStorage)});
  session.defaultSession.setPermissionRequestHandler((_contents,_permission,cb)=>cb(false));
  win=new BrowserWindow({width:1190,height:865,minWidth:740,minHeight:620,show:false,
    backgroundColor:'#f8f9f6',title:'Folio',autoHideMenuBar:true,
    webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,devTools:!app.isPackaged,
      preload:fileURLToPath(new URL('./clipboard-preload.cjs',import.meta.url))}});
  win.webContents.setWindowOpenHandler(details=>testing?{action:'deny'}:
    openFeedback(details,win.webContents.getURL(),service.origin,url=>shell.openExternal(url)));
  win.webContents.on('will-navigate',(event,url)=>{if(new URL(url).origin!==service.origin)event.preventDefault();});
  if(!testing){
    const checkUpdates=updateChecks({
      repository:app.isPackaged&&process.platform==='darwin'&&pkg.folioUpdates,
      arch:process.arch,current:pkg.version,updater:autoUpdater,ask:updateDialog,
      fetch:(url,init)=>upstream.fetch(url,init)
    });
    configureMenu(checkUpdates);
    win.webContents.once('did-finish-load',()=>setTimeout(()=>void checkUpdates(),4000).unref());
    configureEditing(win,service.origin);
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
