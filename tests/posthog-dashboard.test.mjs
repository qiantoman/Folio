import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {run,plan} from '../tools/posthog-dashboard.mjs';

const key='phx_'+randomUUID();
const env={POSTHOG_PERSONAL_API_KEY:key,FOLIO_POSTHOG_PROJECT_ID:'92',FOLIO_POSTHOG_REGION:'eu'};
const never=()=>assert.fail('Unexpected network request');

test('CLI defaults to a dry run, ignores credentials and accepts no key argument',async()=>{
  for(const args of [[],['--dry-run']]){
    const result=await run(args,env,never);
    assert.deepEqual(result,{dryRun:true,...plan()});
    const script=fileURLToPath(new URL('../tools/posthog-dashboard.mjs',import.meta.url));
    const cli=spawnSync(process.execPath,[script,...args],{env:{},encoding:'utf8'});
    assert.equal(cli.status,0);
    assert.deepEqual(JSON.parse(cli.stdout),result);
  }
  for(const args of [['--apply',key],['--apply','--dry-run'],['--key',key]]){
    await assert.rejects(run(args,env,never),err=>!err.message.includes(key));
  }
  for(const fields of [{FOLIO_POSTHOG_REGION:'constructor'},{FOLIO_POSTHOG_REGION:'https://other.invalid'},
    {FOLIO_POSTHOG_PROJECT_ID:'2/../1'},{POSTHOG_PERSONAL_API_KEY:undefined},{POSTHOG_PERSONAL_API_KEY:key.replace('phx','phc')}]){
    await assert.rejects(run(['--apply'],{...env,...fields},never),/FOLIO_POSTHOG|POSTHOG_PERSONAL_API_KEY/);
  }
});

test('HogQL counts anonymous events, with non-overlapping site/demo tiles and complete D7 windows',()=>{
  const {insights}=plan(),queries={};
  for(const tile of insights){
    assert.equal(tile.query.kind,'DataVisualizationNode');
    assert.equal(tile.query.source.kind,'HogQLQuery');
    const query=tile.query.source.query;
    assert.doesNotMatch(query,/\bdistinct\b|distinct_id|uniq|person_id|email|rating|survey|tally|feedback/i);
    const name=tile.tags[0].replace('folio-usage-v1-','');
    if(name!=='day7')assert.match(query,/UTC.*interval 6 day/);
    queries[name]=query;
  }
  const events=Object.values(queries).join(' ').match(/folio_\w+/g);
  assert.deepEqual([...new Set(events)].sort(),['opt_in','active_day','active_week','first_success','generation','active_minute',
    'session','day_7','map','demo_lecture','demo_project','site_view','site_lecture','site_project','site_download']
    .map(x=>'folio_'+x).sort());
  assert.match(queries.skills,/GROUP BY skill_name/);
  assert.match(queries.generation,/success'.*nullIf\(count\(\), 0\)/);
  assert.match(queries.sessions,/active_minute'.+nullIf\(.+folio_session'/);
  assert.match(queries.day7,/folio_opt_in' AND timestamp >= .*interval 14 day\s+AND timestamp < .*interval 7 day/);
  assert.match(queries.day7,/folio_day_7' AND timestamp >= .*interval 7 day\s+AND timestamp < .*UTC/);
  assert.match(queries.day7,/properties.cohort = formatDateTime/);
  assert.match(queries.day7,/GROUP BY joined_utc HAVING countIf\(event = 'folio_opt_in'\) > 0/);
  assert.doesNotMatch(queries.demo,/folio_site_|folio_generation/);
  assert.doesNotMatch(queries.site,/folio_demo_|folio_generation/);
});

function fakeCloud(region='eu'){
  const dashboards=[],insights=[],writes=[],calls=[];
  const http=async(input,options)=>{
    const url=new URL(input);
    calls.push({url,options});
    const list=url.pathname==='/api/projects/92/dashboards/'?dashboards:insights;
    if(options.method==='GET'){
      const offset=Number(url.searchParams.get('offset'));
      return Response.json({results:list.slice(offset,offset+2),next:offset+2<list.length?'https://untrusted.invalid/page':null});
    }
    const item={...JSON.parse(options.body),id:list.length+1,is_shared:false};
    writes.push(item);
    list.push(item);
    return Response.json(item,{status:201});
  };
  function check(){
    for(const {url,options} of calls){
      assert.equal(url.origin,'https://'+region+'.posthog.com');
      assert.match(url.pathname,/^\/api\/projects\/92\/(dashboards|insights)\/$/);
      assert.equal(options.redirect,'error');
      assert.equal(options.headers.Authorization,'Bearer '+key);
      assert.ok(!(url.href+options.body).includes(key));
    }
  }
  return {dashboards,insights,writes,check,apply:()=>run(['--apply'],{...env,FOLIO_POSTHOG_REGION:region},http)};
}

test('Apply creates once, checks pagination, and resumes a partial setup without replacing anything',async()=>{
  for(const region of ['us','eu']){
    const {dashboards,insights,writes,apply,check}=fakeCloud(region);
    const n=plan().insights.length;
    assert.deepEqual(await apply(),{dashboard:'https://'+region+'.posthog.com/project/92/dashboard/1',created:n,kept:0});
    assert.equal((await apply()).created,0);
    assert.equal(writes.length,n+1);
    assert.equal(dashboards.length,1);
    assert.ok(insights.every(x=>x.dashboards.length===1&&x.dashboards[0]===1));
    insights.pop();
    assert.equal((await apply()).created,1);
    assert.equal(writes.length,n+2);
    check();
  }
});

test('Sharing, unmanaged names and edited insights stop changes. Provider errors stay private.',async()=>{
  const {dashboards,insights,writes,apply}=fakeCloud();
  dashboards.push({id:1,name:plan().dashboard.name,is_shared:false});
  await assert.rejects(apply(),/重名/);
  dashboards[0]={id:1,...plan().dashboard,is_shared:true};
  await assert.rejects(apply(),/分享/);
  dashboards[0].is_shared=false;
  insights.push({id:1,...plan().insights[4],query:{},dashboards:[1]});
  await assert.rejects(apply(),/未覆盖/);
  assert.equal(writes.length,0);
  for(const http of [async()=>{throw Error(key);},async()=>new Response(key,{status:403}),async()=>new Response(key)]){
    await assert.rejects(run(['--apply'],env,http),err=>!err.stack.includes(key));
  }
});
