// The normal --check and local .app builder never call this module. Distribution
// is explicit, Mac-only and creates files locally. It does not publish releases.
import {createHash} from 'node:crypto';
import {createReadStream,copyFileSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {stage,run,findBundle,buildEnvironment} from './mac.mjs';
import {releaseBase,manifestName} from './mac-runtime.mjs';
import pkg from '../package.json' with {type:'json'};

const root=fileURLToPath(new URL('../',import.meta.url));
const signingKeys=['CSC_LINK','CSC_KEY_PASSWORD','APPLE_ID','APPLE_APP_SPECIFIC_PASSWORD','APPLE_TEAM_ID'];
const readJson=file=>JSON.parse(readFileSync(file,'utf8'));
const json=(file,value)=>writeFileSync(file,JSON.stringify(value,null,2)+'\n',{mode:0o600});
const ensure=(valid,message)=>{if(!valid)throw Error(message);};

export function releaseSettings(channel,arch,env){
  ensure(channel==='beta'||channel==='signed','Choose beta or signed.');
  manifestName(arch);
  const signed=channel==='signed';
  const repository=env.FOLIO_RELEASE_REPOSITORY||'qiantoman/Folio-releases';
  if(signed){
    releaseBase(repository);
    for(const key of signingKeys)ensure(env[key]?.trim(),'Missing '+key);
    ensure(/^[A-Z0-9]{10}$/.test(env.APPLE_TEAM_ID),'Invalid Apple team ID.');
  }
  return {signed,repository:signed?repository:null,arch,
    stem:'Folio-'+pkg.version+(signed?'':'-beta')+'-mac-'+arch,folder:channel+'-'+arch};
}

export function prepareDistribution(src,settings,env){
  const {signed,repository,stem}=settings;
  const config=stage(root,src);
  const metrics=join(src,'lib/analytics-config.json');
  const data=readJson(metrics);
  if(env.FOLIO_POSTHOG_PROJECT_TOKEN)data.projectToken=env.FOLIO_POSTHOG_PROJECT_TOKEN;
  if(env.FOLIO_POSTHOG_REGION)data.region=env.FOLIO_POSTHOG_REGION;
  ensure(['us','eu'].includes(data.region)&&(!data.projectToken||/^phc_[A-Za-z0-9_-]{16,120}$/.test(data.projectToken)),
    'Expected a public PostHog project token and us or eu.');
  json(metrics,data);
  config.mac.target='dmg';
  config.dmg={artifactName:stem+'.dmg',sign:signed,writeUpdateInfo:false,
    title:signed?'Folio '+pkg.version:'Folio '+pkg.version+' Beta'};
  if(signed){
    const manifest=join(src,'package.json');
    json(manifest,{...readJson(manifest),folioUpdates:repository});
    const entitlements='build/mac-entitlements.plist';
    copyFileSync(join(root,entitlements),join(src,entitlements));
    delete config.mac.identity;
    config.forceCodeSigning=true;
    Object.assign(config.mac,{hardenedRuntime:true,notarize:true,type:'distribution',entitlements,
      entitlementsInherit:entitlements,extendInfo:{NSAppTransportSecurity:{NSAllowsLocalNetworking:true}}});
  }
  json(join(src,'electron-builder.json'),config);
  return config;
}

async function checksum(path){
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(path))hash.update(chunk);
  return hash.digest('hex');
}

async function distribute(channel){
  const settings=releaseSettings(channel,process.arch,process.env);
  const {signed,arch,stem,folder}=settings;
  ensure(process.platform==='darwin','Mac installers must be built on macOS.');
  const cli=join(root,'build/node_modules/electron-builder/cli.js');
  ensure(existsSync(cli),'Run npm ci --prefix build --ignore-scripts first.');
  const dist=join(root,'dist'),target=join(dist,folder);
  mkdirSync(dist,{recursive:true,mode:0o700});
  ensure(!lstatSync(dist).isSymbolicLink()&&!existsSync(target),'Move the previous output before building again.');
  const temp=mkdtempSync(join(tmpdir(),'folio-build-'));
  const pending=mkdtempSync(join(dist,'.assembling-'));
  try{
    const src=join(temp,'source'),out=join(src,'output');
    const config=prepareDistribution(src,settings,process.env);
    const env=buildEnvironment();
    if(signed)for(const key of signingKeys)env[key]=process.env[key];
    run(process.execPath,[cli,'--mac','dmg','--'+arch,'--config','electron-builder.json','--publish','never'],
      src,35*60000,'Failed to package application.',env);

    const app=findBundle(out),dmg=join(out,stem+'.dmg'),zip=join(out,stem+'.zip');
    const exec=(name,args)=>run('/usr/bin/'+name,args,temp,180000,name+' failed.');
    exec('codesign',['--verify','--strict','--deep',app]);
    if(signed){
      const {notarize}=await import('@electron/notarize');
      await notarize({appPath:dmg,appleId:env.APPLE_ID,appleIdPassword:env.APPLE_APP_SPECIFIC_PASSWORD,teamId:env.APPLE_TEAM_ID});
      exec('codesign',['--verify','--strict',dmg]);
      exec('xcrun',['stapler','validate',dmg]);
      exec('spctl',['--assess','--type','open','--context','context:primary-signature','--verbose=2',dmg]);
    }
    exec('hdiutil',['verify',dmg]);
    // ditto preserves the app's stapled ticket, file modes and symlinks.
    exec('ditto',['-c','-k','--sequesterRsrc','--keepParent',app,zip]);
    const unpacked=join(temp,'unpacked');
    exec('ditto',['-x','-k',zip,unpacked]);
    const installed=findBundle(unpacked);
    exec('codesign',['--verify','--strict','--deep',installed]);
    if(signed){
      const requirement='anchor apple generic and identifier "'+config.appId+'" and certificate leaf[subject.OU] = "'+
        env.APPLE_TEAM_ID+'" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists';
      exec('codesign',['--verify','--strict','-R='+requirement,installed]);
      exec('xcrun',['stapler','validate',installed]);
      exec('spctl',['--assess','--type','execute','--verbose=2',installed]);
    }
    run(join(installed,'Contents/MacOS/Folio'),['--folio-smoke-test'],temp,90000,
      'Packaged app self-test failed.',{...buildEnvironment(),FOLIO_CHECK_DIR:temp});
    ensure(readFileSync(join(temp,'checked'),'utf8')===pkg.version,'Unexpected package version.');
    const sha256=await checksum(zip),imageHash=await checksum(dmg);
    for(const ext of ['.zip','.dmg'])copyFileSync(join(out,stem+ext),join(pending,stem+ext));
    writeFileSync(join(pending,stem+'.sha256'),imageHash+'  '+stem+'.dmg\n'+sha256+'  '+stem+'.zip\n');
    if(signed)json(join(pending,manifestName(arch)),{version:pkg.version,arch,sha256,size:lstatSync(zip).size});
    renameSync(pending,target);
    console.log(signed?'Signed and notarized installers':'Beta only. Ad hoc signature. No notarization or auto-update.',target);
  }finally{
    rmSync(pending,{force:true,recursive:true});
    rmSync(temp,{force:true,recursive:true});
  }
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  distribute(process.argv[2]??'beta').catch(err=>{console.error(err.message);process.exitCode=1;});
}
