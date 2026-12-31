// Build on the destination Mac. Keep tooling, test runs and live profiles apart.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
         renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, delimiter } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pkg from '../package.json' with {type:'json'};

export const versions=Object.freeze({builder:'26.18.1',electron:'45.8.2'});
const project=fileURLToPath(new URL('../',import.meta.url));
const print=message=>console.log('  '+message);
const runtime=['desktop.mjs','clipboard-preload.cjs','build/mac-runtime.mjs',
  'client/privacy.js','client/privacy.css','lib/metrics.mjs','lib/analytics-config.json',
  'client/clipboard.css','client/clipboard.js','client/codeview.js','client/codeview.css','client/repository.js','client/repository.css',
  'client/structure.js','client/reading.js','client/trace.js','client/walk.js','client/follow.js','client/logicmap.js','client/study.js','client/logicmap.css','client/study.css',
  'licenses/pptx-svg.txt','licenses/Temml.txt',
  'client/temml.min.js','client/notes.js','client/notes.css',
  'client/lesson.js','client/viewer.js','client/projector.mjs',
  'client/vendor/pptx/emf-converter.js','client/vendor/pptx/font-fallbacks.js','client/vendor/pptx/main.wasm',
  'client/vendor/pptx/pptx-renderer.js','client/vendor/pptx/utils.js','client/vendor/pptx/wasm-compat.js',
  'client/vendor/pptx/wmf-converter.js','client/vendor/pptx/zip.js',
  'client/pptx.js','client/deck.js','client/deck.css','client/skills.js','client/skills.css',
  'client/index.html','client/main.js','client/messages.js','client/icons.js','client/view.css','client/mark.svg',
  'lib/actions.mjs','lib/app.mjs','lib/auth.mjs','lib/network.mjs','lib/providers.mjs','lib/sources.mjs','lib/github-limits.mjs','lib/archive.mjs','lib/state.mjs',
  'client/vendor/pdf/pdf.min.mjs','client/vendor/pdf/pdf.worker.min.mjs','licenses/Lucide.txt','licenses/PDF.js.txt'];
const create=path=>mkdirSync(path,{recursive:true,mode:0o700});
const json=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2)+'\n',{mode:0o600});
const ensure=(condition,message)=>{if(!condition)throw new Error(message);};
export function targetArch(nodeArch,armCapable){
  const arch=armCapable?'arm64':nodeArch;
  ensure(['arm64','x64'].includes(arch),'此构建支持 Apple 芯片和 Intel Mac。');
  return arch;
}
export function stage(from,to){
  // Never package node_modules, .env, test fixtures, user data or unrelated files.
  create(to);
  function include(name){
    const src=join(from,name),dst=join(to,name);
    let parent=from;
    for(const part of name.split('/')){
      parent=join(parent,part);
      ensure(!lstatSync(parent).isSymbolicLink(),'请使用原始项目文件，不能打包链接。');
    }
    ensure(lstatSync(src).isFile(),'项目文件异常。');
    create(dirname(dst));copyFileSync(src,dst);
  }
  for(const name of runtime)include(name);
  for(const group of ['cmaps','standard_fonts']){
    const dir='client/vendor/pdf/'+group;
    const names=readdirSync(join(from,dir)).filter(name=>/^(?:[\w.-]+\.(?:bcmap|pfb|ttf)|LICENSE[\w.-]*)$/.test(name));
    ensure(names.length>0,'PDF 资源不完整，请重新解压。');
    for(const name of names)include(dir+'/'+name);
  }
  include('build/Folio.icns');
  const {name,productName,version,description,main,type,license}=pkg;
  json(join(to,'package.json'),{name,productName,version,description,main,type,license,private:true});
  const config={
    appId:'local.folio.workbench',productName:'Folio',electronVersion:versions.electron,asar:true,
    directories:{buildResources:'resources',output:'output'},npmRebuild:false,publish:null,
    files:['desktop.mjs','clipboard-preload.cjs','build/mac-runtime.mjs','lib/**/*','client/**/*','licenses/**/*','package.json'],
    electronFuses:{runAsNode:false,enableNodeOptionsEnvironmentVariable:false,enableNodeCliInspectArguments:false,
      enableEmbeddedAsarIntegrityValidation:true,onlyLoadAppFromAsar:true,grantFileProtocolExtraPrivileges:false},
    mac:{target:'dir',category:'public.app-category.productivity',icon:'build/Folio.icns',
      identity:'-',hardenedRuntime:false,notarize:false}
  };
  json(join(to,'electron-builder.json'),config);
  return config;
}
export function buildEnvironment(base=process.env){
  const env={...base};
  // Local development signature only. Do not import publishing or signing credentials.
  for(const key of Object.keys(env)){
    if(/^(?:CSC_|WIN_CSC_|APPLE_|AC_PASSWORD|GH_TOKEN|GITHUB_TOKEN|GITLAB_TOKEN|ELECTRON_RUN_AS_NODE|ELECTRON_NO_ASAR|ELECTRON_BUILDER_PUBLISH|NODE_OPTIONS)/i.test(key))delete env[key];
  }
  env.PATH=dirname(process.execPath)+delimiter+(env.PATH||'/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin');
  env.npm_config_fund='false';env.npm_config_audit='false';
  return env;
}
export function run(bin,args,cwd,timeout,reason,env=buildEnvironment()){
  const result=spawnSync(bin,args,{cwd,timeout,stdio:'inherit',shell:false,env,killSignal:'SIGKILL'});
  if(result.error?.code==='ENOENT')throw new Error('找不到 '+bin+'。请检查 Node.js、npm 及 Mac 系统工具。');
  if(result.error?.code==='ETIMEDOUT')throw new Error('等待超时。'+reason);
  ensure(!result.error&&result.status===0,reason);
}
export function options(arch){
  return ['exec','--yes','--package=electron-builder@'+versions.builder,'--','electron-builder',
    '--mac','dir','--'+arch,'--config','electron-builder.json','--publish','never'];
}
export function findBundle(output){
  const found=[];
  function visit(dir,depth){
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      if(!entry.isDirectory()||entry.isSymbolicLink())continue;
      const path=join(dir,entry.name);
      if(entry.name==='Folio.app')found.push(path);
      else if(depth>0&&!entry.name.endsWith('.app'))visit(path,depth-1);
    }
  }
  visit(output,2);
  ensure(found.length===1,'没有找到唯一的 Folio.app，请检查打包日志。');
  const bundle=found[0];
  for(const file of ['Info.plist','MacOS/Folio','Resources/app.asar']){
    const path=join(bundle,'Contents',file);
    ensure(existsSync(path)&&lstatSync(path).isFile()&&lstatSync(path).size>0,'应用缺少 '+file+'。');
  }
  return bundle;
}
export function nextOutput(dist){
  create(dist);
  ensure(!lstatSync(dist).isSymbolicLink(),'输出文件夹不能是链接。');
  const first=join(dist,'Folio.app');
  if(!existsSync(first))return first;
  return join(mkdtempSync(join(dist,'Folio-'+pkg.version+'-')),'Folio.app');
}
export function bundleOnMac(root,temp,arch,exec=run){
  const src=join(temp,'source');
  print('1/4  收集应用文件并检查本机服务');
  stage(root,src);
  exec(process.execPath,['start.mjs','--check'],root,30000,'启动自检失败，请重新解压完整项目。');
  print('2/4  准备 Electron '+versions.electron+' 和打包工具，首次运行需要访问 npm 和 GitHub');
  print('正在生成 '+arch+' 版 Folio，下载期间请保留窗口。');
  exec('npm',options(arch),src,25*60000,'无法完成打包。若下载失败，请确认 npm 和 GitHub 可访问，再重新运行。');
  const app=findBundle(join(src,'output'));
  print('3/4  检查本机签名，并在临时目录中验证应用能否打开工作台');
  exec('/usr/bin/codesign',['--verify','--deep','--strict',app],src,90000,'本机签名验证失败。');
  const check=join(temp,'checked');
  exec(join(app,'Contents','MacOS','Folio'),['--folio-smoke-test'],temp,60000,
    '应用自检未完成，请查看上方报错。',{...buildEnvironment(),FOLIO_CHECK_DIR:temp});
  ensure(existsSync(check)&&readFileSync(check,'utf8')===pkg.version,'工作台没有完成初始化。');
  print('4/4  保存应用');
  const dest=nextOutput(join(root,'dist'));
  // Copy to the target volume before renaming. Never replace an existing installation.
  const transfer=mkdtempSync(join(dirname(dest),'.folio-export-'));
  try{
    const pending=join(transfer,'Folio.app');
    exec('/usr/bin/ditto',[app,pending],src,120000,'复制应用失败。请检查剩余磁盘空间及目录权限。');
    exec('/usr/bin/codesign',['--verify','--deep','--strict',pending],src,90000,'复制后的应用签名验证失败。');
    ensure(!existsSync(dest),'输出位置已存在应用，请重试。');
    renameSync(pending,dest);
  }finally{rmSync(transfer,{recursive:true,force:true});}
  return dest;
}
function main(){
  const check=process.argv.includes('--check');
  ensure(check||process.platform==='darwin','请使用 Mac 生成 Folio.app。可用 --check 仅检查打包输入。');
  const temp=mkdtempSync(join(tmpdir(),'folio-build-'));
  try{
    if(check){
      stage(project,join(temp,'source'));
      print('打包输入检查通过。未下载依赖或生成应用。');return;
    }
    const arm=spawnSync('/usr/sbin/sysctl',['-n','hw.optional.arm64'],{encoding:'utf8',timeout:4000});
    const arch=targetArch(process.arch,arm.stdout?.trim()==='1');
    console.log('\n  Folio '+pkg.version+' · 制作 Mac 应用\n');
    const dest=bundleOnMac(project,temp,arch);
    console.log('\n  已生成 '+dest+'\n  将 Folio.app 拖入「应用程序」。如旧版仍在运行，先按 Control + C 关闭旧版。\n');
    spawnSync('/usr/bin/open',['-R',dest],{timeout:8000,stdio:'ignore'});
  }finally{rmSync(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main();}catch(e){
    const message=e.code==='ENOENT'?'打包所需文件不完整，请解压整个项目。':e.code==='ENOSPC'?'磁盘空间不足。':e.message;
    console.error('\n  打包中止。'+message);process.exitCode=1;
  }
}
