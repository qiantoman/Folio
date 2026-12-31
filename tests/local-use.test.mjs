import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from '../lib/app.mjs';
import {createNetwork} from '../lib/network.mjs';

test('Mac local workflow uses loopback only, even when Ollama stops or a model moves to the cloud',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'folio-local-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const unexpected=[],requests=[];
  const deny=async()=>{unexpected.push('external request');throw new Error('Offline');};
  let state='ok';
  const local=async(url,options)=>{
    assert.equal(url.origin,'http://127.0.0.1:11434');
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    assert.equal(new Headers(options.headers).has('Authorization'),false);
    requests.push(url.pathname);
    if(state==='down')throw new Error('Ollama is offline');
    if(url.pathname==='/api/tags')return Response.json({models:[{name:'local'},{name:'remote:cloud'}]});
    if(url.pathname==='/api/show')return Response.json(state==='remote'
      ?{remote_host:'https://example.invalid'}:{model_info:{'local.context_length':32768}});
    assert.equal(url.pathname,'/api/chat');
    const data=JSON.parse(options.body);
    assert.equal(data.model,'local');
    assert.ok(data.messages.some(m=>m.content.includes('SAMPLE_LOCAL_DOCUMENT')));
    return new Response('{"message":{"content":"Local answer"},"done":true}\n');
  };
  const network=createNetwork({platform:'darwin',desktop:deny,other:deny,send:deny,local});
  const service=await start({dir,network,openExternal:deny,analytics:{token:'',region:'us'}});
  t.after(()=>service.close());
  const {url,origin}=service;
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  const api=async (path,data={})=>{
    const res=await fetch(origin+'/api/'+path,{method:'POST',body:JSON.stringify(data),
      headers:{'content-type':'application/json',origin,'x-folio-session':new URL(url).hash.slice(1)}});
    assert.equal(res.status,200);
    if(path==='run')return (await res.text()).trim().split('\n').map(row=>JSON.parse(row));
    return res.json();
  };
  const prefs={provider:'ollama',model:'local',history:false};
  const task={...prefs,kind:'file',title:'sample.md',source:'SAMPLE_LOCAL_DOCUMENT',
    job:'example',action:'summary',language:'English'};
  assert.equal((await api('init')).metrics.available,false);
  assert.equal(requests.length,0);
  await api('preferences',prefs);
  assert.deepEqual(await api('models',prefs),[{id:'local',name:'local'}]);
  const output=await api('run',task);
  assert.equal(output.at(-1).done,true);
  assert.equal(output[1].piece,'Local answer');
  assert.deepEqual(requests.splice(0),['/api/tags','/api/tags','/api/show','/api/chat']);
  state='remote';
  assert.match((await api('run',task)).at(-1).error,/本地模型/);
  assert.deepEqual(requests.splice(0),['/api/tags','/api/show']);
  state='down';
  assert.match((await api('run',task)).at(-1).error,/Ollama/);
  assert.deepEqual(requests,['/api/tags']);
  assert.deepEqual(await api('history'),[]);
  assert.deepEqual(unexpected,[]);
});
