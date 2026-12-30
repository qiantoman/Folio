import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync,readdirSync,cpSync,mkdirSync,symlinkSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {stage,buildEnvironment,options,bundleOnMac,targetArch,findBundle,versions} from '../build/mac.mjs';
import pkg from '../package.json' with {type:'json'};

const root=fileURLToPath(new URL('../',import.meta.url));
function temporary(t){
  const dir=mkdtempSync(join(tmpdir(),'Folio 打包 test '));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  return dir;
}
test('Mac build preflight is offline and works when launched from another directory',t=>{
  const home=temporary(t);
  const command=join(root,'Build-Folio.command');
  assert(statSync(command).mode&0o100);
  if(!existsSync('/bin/zsh'))return;
  const result=spawnSync('/bin/zsh',[command,'--check'],{cwd:home,encoding:'utf8',timeout:15000,env:{...process.env,HOME:home}});
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/打包输入检查通过/);assert(!existsSync(join(home,'.folio-workbench')));
});
test('Build target follows hardware even under Rosetta, opts out of publishing and skips developer credentials',()=>{
  assert.equal(targetArch('x64',true),'arm64');
  assert.equal(targetArch('x64',false),'x64');
  assert.equal(targetArch('arm64',false),'arm64');
  assert.throws(()=>targetArch('ia32',false));
  const args=options('arm64');
  assert(args.includes('--arm64'));assert(args.includes('--package=electron-builder@'+versions.builder));
  assert.equal(args[args.indexOf('--publish')+1],'never');
  const env=buildEnvironment({CSC_LINK:'private',APPLE_ID:'private',GH_TOKEN:'private',ELECTRON_RUN_AS_NODE:'1'});
  assert(!JSON.stringify(env).includes('private'));assert(!env.ELECTRON_RUN_AS_NODE);
});
test('Installed files are selected explicitly, PDFs and icons are preserved and local APIs can boot from that tree',async t=>{
  const dir=temporary(t),src=join(dir,'staged');
  const config=stage(root,src);
  assert.equal(config.mac.identity,'-');assert.equal(config.mac.notarize,false);
  assert.equal(config.electronVersion,versions.electron);
  assert.equal(config.asar,true);assert.equal(config.publish,null);
  assert.equal(JSON.parse(readFileSync(join(src,'package.json'))).main,'desktop.mjs');
  const staged=readdirSync(src,{recursive:true});
  for(const lib of ['lib/github-limits.mjs','lib/archive.mjs'])assert(staged.includes(lib));
  assert(staged.includes('clipboard-preload.cjs'));assert(config.files.includes('clipboard-preload.cjs'));
  assert(!staged.some(f=>/accounts\.json|node_modules|\.command|\.test\.mjs|\.folio-workbench|\.env/.test(f)));
  const pdf='client/vendor/pdf';
  assert.deepEqual(readdirSync(join(src,pdf),{recursive:true}).sort(),readdirSync(join(root,pdf),{recursive:true}).sort());
  const icon=readFileSync(join(src,'build/Folio.icns'));
  assert.equal(icon.toString('ascii',0,4),'icns');assert.equal(icon.readUInt32BE(4),icon.length);
  const sections=[];
  for(let off=8;off<icon.length;){
    const len=icon.readUInt32BE(off+4);
    assert(len>8&&off+len<=icon.length);
    sections.push(icon.toString('ascii',off,off+4));off+=len;
  }
  assert(sections.includes('ic10')&&sections.includes('ic07'));
  const {start}=await import(pathToFileURL(join(src,'lib/app.mjs')));
  const s=await start({dir:join(dir,'data'),http:async()=>{throw Error('offline');}});
  try{
    for(const item of ['/','/main.js','/messages.js','/clipboard.js','/clipboard.css','/codeview.js','/codeview.css','/repository.js','/repository.css','/structure.js','/reading.js','/trace.js','/walk.js','/follow.js','/logicmap.js','/study.js','/logicmap.css','/study.css','/pptx.js','/deck.js','/temml.min.js','/notes.js','/notes.css','/lesson.js','/viewer.js','/projector.mjs','/vendor/pptx/emf-converter.js','/vendor/pptx/font-fallbacks.js','/vendor/pptx/main.wasm','/vendor/pptx/pptx-renderer.js','/vendor/pptx/utils.js','/vendor/pptx/wasm-compat.js','/vendor/pptx/wmf-converter.js','/vendor/pptx/zip.js','/deck.css','/skills.js','/skills.css','/vendor/pdf/pdf.worker.min.mjs']){
      const r=await fetch(s.origin+item);assert(r.ok);await r.arrayBuffer();
    }
    const status=await fetch(s.origin+'/api/status',{method:'POST',headers:{origin:s.origin,'Content-Type':'application/json',
      'X-Folio-Session':new URL(s.url).hash.slice(1)},body:'{}'});
    assert.deepEqual((await status.json()).accounts,[]);
  }finally{await s.close();}
});
test('Build ignores injected files, rejects substituted source links and refuses an incomplete bundle',t=>{
  const dir=temporary(t),src=join(dir,'src');
  stage(root,src);
  writeFileSync(join(src,'accounts.json'),'private');
  writeFileSync(join(src,'lib/ignored.mjs'),'private');
  const dest=join(dir,'dest');
  stage(src,dest);
  assert(!existsSync(join(dest,'accounts.json')));assert(!existsSync(join(dest,'lib/ignored.mjs')));
  rmSync(join(src,'client/main.js'));
  symlinkSync(join(src,'accounts.json'),join(src,'client/main.js'));
  assert.throws(()=>stage(src,join(dir,'other')),/链接/);
  mkdirSync(join(dest,'Folio.app'));
  assert.throws(()=>findBundle(dest),/缺少/);
});
function simulatedBuild(t,failAt){
  const dir=temporary(t),src=join(dir,'project'),temp=join(dir,'tmp');
  stage(root,src);mkdirSync(temp);
  const first=join(src,'dist/Folio.app');mkdirSync(first,{recursive:true});
  writeFileSync(join(first,'existing'),'keep');
  const calls=[];
  const fake=(bin,args,cwd,timeout,why,env)=>{
    calls.push(bin);
    if(bin==='npm'){
      const app=join(cwd,'output/mac-arm64/Folio.app/Contents');
      mkdirSync(join(app,'Resources'),{recursive:true});mkdirSync(join(app,'MacOS'));
      for(const file of ['Info.plist','Resources/app.asar','MacOS/Folio'])writeFileSync(join(app,file),'fixture');
    }else if(bin.endsWith('/MacOS/Folio')){
      assert.equal(args[0],'--folio-smoke-test');
      if(failAt!=='launch')writeFileSync(join(env.FOLIO_CHECK_DIR,'checked'),pkg.version);
    }else if(bin==='/usr/bin/ditto'){
      cpSync(args[0],args[1],{recursive:true});
    }else if(bin==='/usr/bin/codesign'&&failAt==='sign')throw Error('signature');
  };
  return {src,first,calls,run:()=>bundleOnMac(src,temp,'arm64',fake)};
}
test('Simulated packaging verifies before export and never overwrites a previous app',t=>{
  const {first,calls,run}=simulatedBuild(t);const app=run();
  assert.notEqual(first,app);
  assert.equal(readFileSync(join(first,'existing'),'utf8'),'keep');
  assert(existsSync(join(app,'Contents/Resources/app.asar')));
  assert.equal(calls.filter(b=>b==='/usr/bin/codesign').length,2);
  assert(calls.findIndex(b=>b.endsWith('/MacOS/Folio'))<calls.indexOf('/usr/bin/ditto'));
});
test('A failed local sign or launch check prevents copying a broken app',t=>{
  for(const failAt of ['launch','sign']){
    const {run,calls,first}=simulatedBuild(t,failAt);
    assert.throws(run);assert(!calls.includes('/usr/bin/ditto'));
    assert.equal(readFileSync(join(first,'existing'),'utf8'),'keep');
  }
});
test('Desktop smoke entry uses a separate data directory and reaches the protected API with Electron simulated',t=>{
  const temp=mkdtempSync(join(tmpdir(),'folio-build-'));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  const src=join(temp,'source');
  stage(root,src);
  const stub=join(src,'node_modules/electron');
  mkdirSync(stub,{recursive:true});
  writeFileSync(join(stub,'package.json'),JSON.stringify({name:'electron',type:'module',main:'index.js'}));
  writeFileSync(join(stub,'index.js'),`
    import {runInNewContext} from 'node:vm';
    import assert from 'node:assert/strict';
    import pkg from '../../package.json' with {type:'json'};
    export const app={setName(){},setPath(){},commandLine:{appendSwitch(){}},whenReady:async()=>{},getVersion:()=>pkg.version,
      exit:code=>{process.exitCode=code;}};
    export const shell={},Menu={},dialog={};
    export const session={fromPartition:()=>({setProxy:async p=>assert.equal(p.mode,'system')}),
      defaultSession:{setProxy:async p=>assert.equal(p.mode,'direct'),setPermissionRequestHandler(){}}};
    export class BrowserWindow{
      constructor(opts){
        assert(opts.webPreferences.sandbox&&!opts.webPreferences.nodeIntegration&&!opts.show);
        this.webContents={setWindowOpenHandler(){},on(){},executeJavaScript:code=>runInNewContext(code,{
          document:{querySelector:()=>({click(){}}),querySelectorAll:()=>[1,2,3],
            createElement:()=>({querySelector:()=>true})},setTimeout,
          Repo:{create:spec=>spec,workspace:spec=>spec.name},
          sessionStorage:{getItem:key=>key==='folioSession'?this.secret:''},
          fetch:(path,init)=>fetch(this.origin+path,{...init,headers:{...init.headers,origin:this.origin}})
        })};
      }
      async loadURL(address){
        const url=new URL(address);this.origin=url.origin;this.secret=url.hash.slice(1);
        const html=await (await fetch(address)).text();assert(html.includes('id="model"'));
      }
    }
  `);
  const child=spawnSync(process.execPath,[join(src,'desktop.mjs'),'--folio-smoke-test'],{
    cwd:temp,env:{...process.env,HOME:temp,USERPROFILE:temp,FOLIO_CHECK_DIR:temp},timeout:16000,encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
  assert.equal(readFileSync(join(temp,'checked'),'utf8'),pkg.version);
  assert(!existsSync(join(temp,'.folio-workbench')));
  assert(!existsSync(join(temp,'data/running.lock')));
});
