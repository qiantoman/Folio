import {test} from 'node:test';
import assert from 'node:assert/strict';
import {metrics} from '../lib/metrics.mjs';
import {createNetwork} from '../lib/network.mjs';
import {dataStore} from '../lib/state.mjs';
import {start} from '../lib/app.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const token='phc_'+'test'.repeat(8);
function fixture(t,options={}){
  const dir=mkdtempSync(join(tmpdir(),'folio-usage-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const store=dataStore(dir),events=[],requests=[];
  let clock=Date.UTC(2026,8,3,10);
  const send=async (url,req)=>{requests.push([url,req]);events.push(JSON.parse(req.body));return new Response('{}');};
  const run=()=>metrics(store,send,{now:()=>clock,token,region:'eu',...options});
  return {run,store,dir,events,requests,send,advance:ms=>clock+=ms,count:s=>events.filter(e=>e.event==='folio_'+s).length};
}
const example={action:'custom',title:'privateFile',source:'privateSource',skill:{name:'privateSkill'},question:'privateQ',account:'privateAccount',model:'privateModel'};
test('Explicit consent, fail-closed config and precise field allowlist',t=>{
  const f=fixture(t),m=f.run();
  m.visit();m.startRun(example)('success');m.local('map');assert.equal(f.events.length,0);
  assert.throws(()=>m.consent('true'));m.consent(true);
  m.startRun(example)('success');m.startRun({action:'private'})('failure');m.local('private');
  assert.equal(f.count('generation'),1);
  assert.equal(f.count('first_success'),1);
  assert.equal(f.events.find(e=>e.event==='folio_generation').properties.skill,'custom');
  assert.doesNotMatch(JSON.stringify(f.events),/private|@|https?:/i);
  for(const [url,req] of f.requests){
    assert.equal(url,'https://eu.i.posthog.com/i/v0/e/');
    assert.deepEqual(req.headers,{'Content-Type':'application/json'});
    const props=JSON.parse(req.body).properties;
    assert.equal(props.$ip,null);assert.equal(props.$geoip_disable,true);assert.equal(props.$process_person_profile,false);
  }
  assert.equal(new Set(f.events.map(e=>e.distinct_id)).size,f.events.length);
  for(const options of [{token:''},{token:'phx_'+'a'.repeat(30)},{region:'evil.invalid'}]){
    const g=fixture(t,options);g.store.write('metrics',{consent:true});
    const no=g.run();no.visit();assert.throws(()=>no.consent(true));assert.equal(g.events.length,0);
  }
});
test('Disabling aborts requests, clears counters and excludes in-flight work after re-enabling',t=>{
  const f=fixture(t),m=f.run(),pending=m.startRun(example);
  m.consent(true);pending('success');const end=m.startRun(example);
  m.consent(false);
  assert.ok(f.requests.every(([,q])=>q.signal.aborted));
  assert.deepEqual(f.store.read('metrics'),{consent:false});
  m.consent(true);end('success');assert.equal(f.count('generation'),0);
});
test('Daily, weekly and exact day 7 counters do not use a device identifier; samples do not activate',t=>{
  const f=fixture(t),m=f.run();m.consent(true);m.local('demo_lecture');m.local('demo_project');m.local('map');
  f.advance(60000);m.local('minute');m.local('minute');
  assert.equal(f.count('first_success'),0);assert.equal(f.count('active_minute'),1);
  const another=f.run();another.visit();assert.equal(f.count('active_day'),1);assert.equal(f.count('active_week'),1);
  f.advance(7*86400000);another.visit();another.visit();assert.equal(f.count('day_7'),1);
  assert.equal(f.count('active_week'),2);
  assert.equal(f.events.find(e=>e.event==='folio_day_7').properties.cohort,'2026-09-03');
  for(const outcome of ['cancelled','failure','success','success'])another.startRun({action:'slides',study:'quiz'})(outcome);
  assert.equal(f.count('first_success'),1);assert.equal(f.count('generation'),4);
});
test('Only protected endpoints accept consent; preferences, arbitrary events and cross-origin calls cannot enable tracking',async t=>{
  const f=fixture(t);const service=await start({dir:f.dir,http:f.send,analytics:{token,region:'us'}});
  try{
    const {origin,url}=service;
    const request=(method,data={},o=origin)=>fetch(origin+'/api/'+method,{method:'POST',headers:{origin:o,'Content-Type':'application/json','X-Folio-Session':new URL(url).hash.slice(1)},body:JSON.stringify(data)});
    assert.equal((await request('metrics-consent',{allowed:true},'https://example.org')).status,403);
    await request('preferences',{metrics:true,consent:true});
    assert.equal((await (await request('init')).json()).metrics.allowed,false);
    assert.equal(f.events.length,0);
    await request('metrics-consent',{allowed:true});
    assert.equal(f.count('opt_in'),1);
    await request('metrics-local',{event:'private'});await request('metrics-local',{event:'map',source:'private'});
    assert.equal(f.count('map'),1);assert.doesNotMatch(JSON.stringify(f.events),/private/);
    await request('metrics-consent',{allowed:false});const n=f.events.length;
    await request('metrics-local',{event:'map'});await request('init');assert.equal(n,f.events.length);
  }finally{await service.close();}
});
test('Stats network permission does not grant an origin access to normal API headers or other routes',async()=>{
  const url='https://us.i.posthog.com/i/v0/e/',post={method:'POST',body:'{}'};
  const network=createNetwork({platform:'linux',other:async(_url,o)=>o});
  assert.equal((await network.http(url,post)).credentials,'omit');
  for(const bad of [url+'?token=1',url+'go','https://us.i.posthog.com.evil.invalid/i/v0/e/'])await assert.rejects(network.http(bad,post));
  await assert.rejects(network.http(url,{...post,headers:{Authorization:'secret'}}));
});
