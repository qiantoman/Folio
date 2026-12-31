import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setImmediate as waitTurn} from 'node:timers/promises';
import {releaseSettings,prepareDistribution} from '../build/distribute.mjs';
import {candidate,manifestName,approvedFeed,updateChecks,credentialProtection,openFeedback} from '../build/mac-runtime.mjs';

const owner='qiantoman/Folio-releases';
const manifest={arch:'arm64',version:'0.7.0',sha256:'8'.repeat(64),size:1024};
const env={CSC_LINK:'testSecret',CSC_KEY_PASSWORD:'testSecret',APPLE_ID:'testSecret',
  APPLE_APP_SPECIFIC_PASSWORD:'testSecret',APPLE_TEAM_ID:'ABCDEF1234'};
const temporary=t=>{
  const dir=mkdtempSync(join(tmpdir(),'folio-dist-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));return dir;
};
const json=file=>JSON.parse(readFileSync(file,'utf8'));

test('macOS CI stays manual and skips non-public repositories before provisioning runners',()=>{
  const workflow=readFileSync(new URL('../.github/workflows/mac.yml',import.meta.url),'utf8');
  assert.match(workflow,/^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(workflow,/^  (?:push|schedule|pull_request|pull_request_target):/m);
  assert.match(workflow,/^    if: github\.ref == 'refs\/heads\/main' && github\.event\.repository\.visibility == 'public'$/m);
  assert.deepEqual([...workflow.matchAll(/- runner: (\S+)/g)].map(m=>m[1]),['macos-15','macos-15-intel']);
});

test('Only signed distributions have a release feed and require hardened runtime and notarization',t=>{
  for(const channel of ['beta','signed'])for(const arch of ['arm64','x64']){
    const dir=temporary(t),settings=releaseSettings(channel,arch,env),signed=channel==='signed';
    const config=prepareDistribution(dir,settings,{...env,FOLIO_POSTHOG_PROJECT_TOKEN:'phc_'+'A'.repeat(32),FOLIO_POSTHOG_REGION:'eu'});
    const pkg=json(join(dir,'package.json'));
    assert.equal(pkg.folioUpdates,signed?owner:undefined);
    assert.equal(config.forceCodeSigning, signed?true:undefined);
    assert.equal(config.mac.identity,signed?undefined:'-');
    assert.equal(config.mac.hardenedRuntime,signed);assert.equal(config.mac.notarize,signed);
    assert.equal(config.dmg.sign,signed);assert.equal(config.publish,null);
    assert.ok(config.dmg.artifactName.endsWith('mac-'+arch+'.dmg'));
    assert.equal(config.dmg.artifactName.includes('-beta-'),!signed);
    assert.equal(config.electronFuses.runAsNode,false);
    assert.equal(config.electronFuses.enableEmbeddedAsarIntegrityValidation,true);
    assert.ok(config.files.includes('build/mac-runtime.mjs'));
    assert.equal(json(join(dir,'lib/analytics-config.json')).region,'eu');
    assert.ok(!JSON.stringify([settings,pkg,config]).includes('testSecret'));
  }
});
test('Misconfigured release secrets, destinations and analytics credentials fail closed',t=>{
  assert.throws(()=>releaseSettings('signed','arm64',{}),/CSC_LINK/);
  assert.throws(()=>releaseSettings('sign','arm64',{}));
  assert.throws(()=>releaseSettings('signed','arm64',{...env,FOLIO_RELEASE_REPOSITORY:'x/..'}));
  assert.throws(()=>releaseSettings('signed','arm64',{...env,FOLIO_RELEASE_REPOSITORY:'https://invalid.example'}));
  assert.throws(()=>prepareDistribution(temporary(t),releaseSettings('beta','x64',{}),
    {FOLIO_POSTHOG_PROJECT_TOKEN:'phx_not_a_project_token'}),/project token/);
});
test('Keychain protection fails closed and redacts OS errors; only the one trusted feedback link opens',()=>{
  const dummy={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
  const box=credentialProtection(dummy);
  assert.equal(box.decrypt(box.encrypt('data')),'data');
  assert.throws(()=>credentialProtection({isEncryptionAvailable:()=>false}).encrypt('x'),/钥匙串/);
  assert.throws(()=>credentialProtection({...dummy,decryptString:()=>{throw Error('secret');}}).decrypt('x'),
    e=>e.message.includes('钥匙串')&&!e.message.includes('secret'));
  const app='http://127.0.0.1:1234',target='https://tally.so/r/2jLoxg',opened=[];
  for(const [url,source] of [[target,app+'/'],[target,app+'/login'],[target,'https://unrelated.example/'],
    [target+'?context=data',app+'/'],['file:///dev/null',app+'/']]){
    assert.equal(openFeedback({url},source,app,async address=>opened.push(address)).action,'deny');
  }
  assert.deepEqual(opened,[target]);
});
test('Only newer stable releases are eligible and update URLs are derived locally',async t=>{
  assert.throws(()=>manifestName('ia32'));
  const get=(patch={},current='0.6.0')=>candidate({...manifest,...patch},'arm64',current,owner);
  for(const patch of [{version:'0.8.0-beta'},{version:'2.1.0/private'},{version:'01.2.3'},{arch:'x64'},
    {size:'5'},{size:0},{size:2**40},{sha256:'no digest'}])assert.throws(()=>get(patch));
  assert.equal(get({},'0.7.0'),null);assert.equal(get({},'0.10.0'),null);
  const approved=get({url:'https://unrelated.example/',delta:{}});
  assert.equal(approved.url,'https://github.com/qiantoman/Folio-releases/releases/download/v0.7.0/Folio-0.7.0-mac-arm64.zip');
  assert.equal(approved.delta,undefined);
  const feed=await approvedFeed(approved);t.after(feed.stop);
  assert.equal((await fetch(feed.url+'abc')).status,404);
  assert.deepEqual(await (await fetch(feed.url)).json(),approved);
  await assert.rejects(fetch(feed.url));
});
test('An update requires consent before Squirrel can stage it, then an explicit immediate restart',async()=>{
  const prompts=[],requests=[],actions=[];
  const updater=new EventEmitter();
  updater.setFeedURL=opts=>actions.push(opts.url);
  updater.checkForUpdates=()=>actions.push('check');
  updater.quitAndInstall=()=>actions.push('restart');
  let consent=false,restart=false,latest=false;
  const args={arch:'arm64',current:'0.6.0',updater,
    fetch:async(url,init)=>{
      assert.equal(init.credentials,'omit');requests.push(url);
      return Response.json({...manifest,version:latest?'0.6.0':'0.7.0'});
    },
    ask:async id=>{prompts.push(id);return id==='download'?consent:restart;},
    feed:async()=>({url:'local',stop:()=>actions.push('stop')})};
  const disabled=updateChecks(args);await disabled();await disabled(true);
  assert.deepEqual(prompts,['disabled']);assert.deepEqual(requests,[]);
  const check=updateChecks({...args,repository:owner});
  latest=true;await check();await check(true);
  assert.equal(prompts.at(-1),'latest');latest=false;
  await check();assert.equal(prompts.at(-1),'download');assert.deepEqual(actions,[]);
  consent=true;await check();await check(true);
  assert.equal(prompts.at(-1),'busy');assert.deepEqual(actions,['local','check']);
  updater.emit('error',Error('bad signature'));await waitTurn();
  assert.equal(prompts.at(-1),'error');assert.ok(!actions.includes('restart'));
  await check();updater.emit('update-downloaded');await waitTurn();
  assert.equal(prompts.at(-1),'restart');assert.ok(!actions.includes('restart'));
  restart=true;await check(true);assert.equal(actions.at(-1),'restart');
  assert.ok(requests.every(url=>url==='https://github.com/'+owner+'/releases/latest/download/folio-mac-arm64.json'));
});
