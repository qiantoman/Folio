import {test} from 'node:test';
import assert from 'node:assert/strict';
import {githubLimits} from '../lib/github-limits.mjs';
import {FriendlyError} from '../lib/state.mjs';

const start=1800000000000;
const limited=e=>e instanceof FriendlyError&&e.limited===true&&!e.denied;
const denied=e=>e instanceof FriendlyError&&e.denied===true&&!e.limited;
const reply=(status,headers={},body='')=>new Response(body,{status,headers});

test('The last successful response remains readable and starts a per-client cooldown',async()=>{
  let now=start;
  const api=githubLimits(()=>now);
  const res=reply(200,{'x-ratelimit-remaining':'0','x-ratelimit-reset':start/1000+17},'source');
  await api.inspect(res);
  assert.equal(res.bodyUsed,false);
  assert.equal(await res.text(),'source');
  assert.throws(api.check,e=>limited(e)&&/本地时间 \d+:\d{2}:\d{2}.*17 秒/.test(e.message));
  githubLimits(()=>now).check();
  now+=16001;assert.throws(api.check,/还需 1 秒/);
  now+=999;api.check();
});

test('Retry-After accepts seconds or a date and overlapping limits never shorten the wait',async()=>{
  let now=start;
  const api=githubLimits(()=>now);
  await assert.rejects(api.inspect(reply(403,{'Retry-After':'12'})),limited);
  await assert.rejects(api.inspect(reply(429,{'Retry-After':new Date(start+18000).toUTCString()})),limited);
  await assert.rejects(api.inspect(reply(429,{'Retry-After':'3'})),limited);
  now+=17999;assert.throws(api.check,limited);
  now++;api.check();
  await assert.rejects(api.inspect(reply(403,{'x-ratelimit-remaining':'0',
    'x-ratelimit-reset':now/1000+67,'retry-after':'5'})),limited);
  assert.throws(api.check,/67 秒/);
});

test('Secondary limits fall back to one minute without revealing GitHub’s error message',async()=>{
  for(const res of [reply(429),reply(429,{'retry-after':'Infinity'}),
    reply(403,{},'API rate limit exceeded for SECRET'),
    Response.json({message:'You have exceeded a secondary rate limit. SECRET'},{status:403,
      headers:{'x-ratelimit-remaining':'12','x-ratelimit-reset':start/1000+700}})]){
    let now=start;
    const api=githubLimits(()=>now);
    await assert.rejects(api.inspect(res),e=>limited(e)&&!/SECRET/.test(e.message)&&/60 秒/.test(e.message));
    now+=60000;api.check();
  }
});

test('Plain 403 is an access denial. Unrelated statuses and ordinary responses are untouched',async()=>{
  const api=githubLimits(()=>start);
  for(const res of [reply(403,{},'Forbidden SECRET'),Response.json({message:'Access denied',details:'rate limit exceeded'},
    {status:403,headers:{'x-ratelimit-reset':start/1000+50}})]){
    await assert.rejects(api.inspect(res),e=>denied(e)&&/403/.test(e.message)&&!/SECRET|受限/.test(e.message));
    api.check();
  }
  for(const status of [200,401,404,500]){
    const res=reply(status,{'x-ratelimit-remaining':status===200?'1':'0'},'body');
    await api.inspect(res);api.check();
    assert.equal(await res.text(),'body');
  }
});

test('A large or stalled 403 body is cancelled without leaking data or waiting for cleanup',{timeout:3000},async()=>{
  for(const huge of [true,false]){
    let cancelled=false;
    const body=new ReadableStream({
      start(ctrl){if(huge)ctrl.enqueue(Buffer.from(' '.repeat(8192)+'rate limit exceeded'));},
      cancel(){cancelled=true;return new Promise(()=>{});}
    });
    await assert.rejects(githubLimits().inspect(reply(403,{},body)),denied);
    assert(cancelled);
  }
});
