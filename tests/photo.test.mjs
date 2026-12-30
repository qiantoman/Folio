import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepare} from '../lib/actions.mjs';
import {providers} from '../lib/providers.mjs';
import {start} from '../lib/app.mjs';

const raw='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+V8AAAAASUVORK5CYII=';
const photo='data:image/png;base64,'+raw;
const task={provider:'chatgpt',kind:'photo',source:photo,model:'vision',title:'family.png',
  language:'简体中文',job:'task-id',action:'translate',account:'sample'};
const signal=new AbortController().signal;
const json=x=>Response.json(x);
const auth={access:async()=>'test'};
function localProvider(calls,vision=true){
  return async(url,opt)=>{
    if(url.endsWith('/api/tags'))return json({models:[{name:'vision'}]});
    if(url.endsWith('/api/show'))return json({capabilities:vision?['completion','vision']:['completion']});
    if(url.endsWith('/api/chat')){
      calls.push(JSON.parse(opt.body));
      return new Response('{"message":{"content":"图片内容"}}\n{"done":true}\n');
    }
    throw Error('unexpected URL');
  };
}
test('Photo instructions, size cap, and remote or invalid image rejection',()=>{
  for(const action of ['translate','explain','summary']){
    const r=prepare({...task,action},{});
    assert.equal(r.saveAllowed,false);
    assert.match(r.rules,/无法辨认/);
    assert(!JSON.stringify(r.messages).includes(raw));
  }
  for(const source of ['http://example.invalid/photo.png','file:///private.jpg','data:image/svg+xml;base64,AAAA','data:image/png;base64,AAAA',photo+'x','data:image/png;base64,'+'A'.repeat(6000000)]){
    assert.throws(()=>prepare({...task,source},{}));
  }
});
test('ChatGPT receives one input_image with the data URL, even on follow-up',async()=>{
  const calls=[];
  const p=providers(auth,async(url,opt)=>{
    if(url.endsWith('/models'))return json({models:[{visibility:'list',slug:'vision',input_modalities:['text','image']}]});
    calls.push(JSON.parse(opt.body));
    return new Response('data: {"type":"response.output_text.delta","delta":"result"}\n\ndata: {"type":"response.completed"}\n\n');
  });
  await p.run(prepare({...task,question:'这是什么？',transient:[{question:'',answer:'first'}]},{}),signal,()=>{});
  assert.equal(calls.length,1);
  const {input}=calls[0];
  assert.equal(input[0].content[0].type,'input_text');
  assert.equal(input[0].content[1].type,'input_image');
  assert.equal(input[0].content[1].image_url,photo);
  assert.equal(JSON.stringify(input).split(raw).length,2);
  assert(!JSON.stringify(input).includes(task.title));
  assert.equal(input.at(-1).content,'这是什么？');
});
test('Both providers decline text-only models before sending the image',async()=>{
  const calls=[];
  const l=providers({},localProvider(calls,false));
  await assert.rejects(l.run(prepare({...task,provider:'ollama'},{}),signal,()=>{}),/不支持图片/);
  const p=providers(auth,async(url)=>{
    if(url.endsWith('/models'))return json({models:[{visibility:'list',slug:'vision',input_modalities:['text']}]});
    calls.push(url);
  });
  await assert.rejects(p.run(prepare(task,{}),signal,()=>{}),/不支持图片/);
  assert.equal(calls.length,0);
});
test('Ollama receives an image array with raw base64, without a data URI',async()=>{
  const calls=[];const p=providers({},localProvider(calls));
  await p.run(prepare({...task,provider:'ollama'},{}),signal,()=>{});
  assert.deepEqual(calls[0].messages[1].images,[raw]);
  assert(!JSON.stringify(calls).includes('data:image'));
  assert(!JSON.stringify(calls).includes('family.png'));
});
test('Photo history is opt-in. Saved photos reopen, keep context, and honor global history off.',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'folio-photo-'));
  const calls=[];
  const app=await start({dir,http:localProvider(calls)});
  t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true});});
  const send=async(method,data={})=>{
    const r=await fetch(app.origin+'/api/'+method,{method:'POST',headers:{origin:app.origin,'content-type':'application/json',
      'x-folio-session':new URL(app.url).hash.slice(1)},body:JSON.stringify(data)});
    assert.equal(r.status,200);
    return method==='run'?JSON.parse((await r.text()).trim().split('\n').at(-1)):r.json();
  };
  const pic={...task,provider:'ollama'};
  assert.equal((await send('run',pic)).id,null);
  assert.deepEqual(await send('history'),[]);
  const out=await send('run',{...pic,keepPhoto:true});
  const id=out.id;
  assert(id);assert.equal((await send('get',{id})).source,photo);
  assert.equal((await send('run',{...pic,id,question:'追问'})).id,id);
  assert.deepEqual(calls.at(-1).messages[1].images,[raw]);
  assert.equal(calls.at(-1).messages.at(-1).content,'追问');
  assert.equal((await send('get',{id})).turns.length,2);
  await send('remove',{id});await send('preferences',{history:false});
  assert.equal((await send('run',{...pic,keepPhoto:true})).id,null);
  assert.deepEqual(await send('history'),[]);
});
