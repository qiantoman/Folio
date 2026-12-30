import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {manualPrompt,prepare} from '../lib/actions.mjs';
import {providers} from '../lib/providers.mjs';
import {start} from '../lib/app.mjs';
import {FriendlyError} from '../lib/state.mjs';

// Only the raster envelope and byte limits are checked here. Providers are simulated.
function jpeg(size=96,fill=0){
  const bytes=Buffer.alloc(size,fill);
  bytes.set([255,216,255,224]);bytes.set([255,217],size-2);
  return 'data:image/jpeg;base64,'+bytes.toString('base64');
}
const slides={kind:'file',title:'课程.pptx',source:'〔第 2 页〕\n公式\n\n〔第 5 页〕\n图表\n\n〔第 9 页〕\n未提取到文字',
  provider:'ollama',model:'demo',language:'简体中文',action:'slides'};
const image={page:9,source:jpeg()},other={page:2,source:jpeg(76,8)};
const slideImages=[image,other];
const skill={id:randomUUID(),name:'卡片',prompt:'整理成卡片。'};
const signal=new AbortController().signal;
const auth={access:async()=>'mock'};
function upstream(calls,{vision=true,context=32768}={}){
  return async(url,opts)=>{
    if(url.endsWith('/models'))return Response.json({models:[{visibility:'list',slug:'demo',input_modalities:vision?['text','image']:['text']}]});
    if(url.endsWith('/tags'))return Response.json({models:[{name:'demo'}]});
    if(url.endsWith('/show'))return Response.json({capabilities:vision?['vision']:['completion'],model_info:{'test.context_length':context}});
    if(url.endsWith('/responses')){
      calls.push(JSON.parse(opts.body));
      return new Response('data: {"type":"response.output_text.delta","delta":"result"}\n\ndata: {"type":"response.completed"}\n\n');
    }
    if(url.endsWith('/chat')){
      calls.push(JSON.parse(opts.body));
      return new Response('{"message":{"content":"ok"},"done":true}\n');
    }
    throw Error('Unexpected URL');
  };
}

test('Only the current visual selections enter the model request. Manual handoff is text-only',()=>{
  for(const action of ['slides','explain','summary','translate','custom']){
    const task={...slides,slideImages,action,skill};
    const prepared=prepare(task);
    assert.deepEqual(prepared.slideImages,slideImages);
    assert.match(prepared.rules,/图 1 对应第 9 页、图 2 对应第 2 页.*图例.*其余页只有提取文字/);
    assert.match(prepared.rules,/LaTeX.*Markdown 表格/);
    assert.doesNotMatch(JSON.stringify(prepared.messages)+prepared.rules,/base64/);
    assert.equal(manualPrompt(task),manualPrompt({...task,slideImages:[]}));
    assert.match(manualPrompt(task),/本次没有附图/);
    assert.doesNotMatch(manualPrompt(task),/base64|图 1 对应/);
  }
  assert(!('slideImages' in prepare({...slides,visualPages:[9]})));
  const transient={question:'',answer:'first',slideImages};
  const follow=prepare({...slides,question:'why?',transient:[transient]});
  assert.doesNotMatch(JSON.stringify(follow),/base64|slideImages/);
  const visual={...slides,study:'visual',title:'讲义.PDF'};
  assert.throws(()=>prepare(visual),/支持视觉输入/);
  assert.throws(()=>prepare({...visual,slideImages}),/需要一张/);
  assert.throws(()=>manualPrompt({...visual,slideImages:[image]}),/支持视觉输入/);
  const focus=prepare({...visual,slideImages:[image]});
  assert.equal(focus.study,'visual');
  assert.match(focus.rules,/只精讲.*数据点.*变量.*适用条件.*第 9 页/);
});

test('Attachments reject unknown references, invalid formats and excessive sizes',()=>{
  for(const invalid of [null,{},[null],[image,image],[{...image,page:3}],[{...image,page:'9'}],
    ...['file:///tmp/photo.jpg','https://invalid/photo.jpg','data:image/png;base64,AAAA',
      'data:image/jpeg;base64,'+'AAAA'.repeat(10),image.source+'x',jpeg(1024*1024+1)].map(source=>[{...image,source}])]){
    assert.throws(()=>prepare({...slides,slideImages:invalid}),FriendlyError);
  }
  for(const variant of [{kind:'text'},{title:'notes.txt'},{source:'ordinary paragraph\n\n〔第 9 页〕\ncaption'},
    {source:'〔第 2 页〕\ncaption\n〔第 9 页〕\nmore'},{source:slides.source+'\n\n〔第 9 页〕\nmore'}]){
    assert.throws(()=>prepare({...slides,action:'explain',slideImages:[image],...variant}),FriendlyError);
  }
  const pages=Array.from({length:7},(_,i)=>i+1),source=pages.map(n=>'〔第 '+n+' 页〕\ncaption').join('\n\n');
  const images=pages.map(page=>({page,source:jpeg()}));
  assert.throws(()=>prepare({...slides,source,slideImages:images}),/最多附带/);
  assert.equal(prepare({...slides,source,slideImages:images.slice(0,6)}).slideImages.length,6);
  const large=jpeg(1024*1024);
  assert.throws(()=>prepare({...slides,source,slideImages:pages.slice(0,5).map(page=>({page,source:large}))}),/总大小/);
  assert.equal(prepare({...slides,slideImages:[{page:2,source:large}]}).slideImages[0].source,large);
});

test('ChatGPT identifies each image by page, uses the full data URL once and disables remote storage',async()=>{
  const calls=[],engine=providers(auth,upstream(calls));
  await engine.run(prepare({...slides,slideImages,provider:'chatgpt'}),signal,()=>{});
  assert.equal(calls.length,1);
  const request=calls[0],parts=request.input[0].content;
  assert.equal(request.store,false);
  assert.match(parts[0].text,/公式.*图表/);
  assert.deepEqual(parts.slice(1),slideImages.flatMap(({page,source})=>[
    {type:'input_text',text:'〔第 '+page+' 页〕'},
    {type:'input_image',image_url:source,detail:'high'}
  ]));
  assert.equal(JSON.stringify(request).split('data:image').length,3);
});

test('Text-only models and insufficient local context never receive a page image',async()=>{
  const calls=[];
  for(const provider of ['chatgpt','ollama']){
    const engine=providers(auth,upstream(calls,{vision:false}));
    await assert.rejects(engine.run(prepare({...slides,provider,slideImages}),signal,()=>{}),/不支持图片/);
  }
  const limited=providers(auth,upstream(calls,{context:4096}));
  await assert.rejects(limited.run(prepare({...slides,slideImages}),signal,()=>{}),/减少附图/);
  assert.equal(calls.length,0);
});

test('Ollama gets ordered base64 images. History stores page numbers and requires fresh images for each follow-up',async t=>{
  const calls=[],dir=mkdtempSync(join(tmpdir(),'folio-visual-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const app=await start({dir,http:upstream(calls)});
  t.after(()=>app.close());
  const {origin}=app,session=new URL(app.url).hash.slice(1);
  const post=(route,data)=>fetch(origin+'/api/'+route,{method:'POST',body:JSON.stringify(data),
    headers:{origin,'content-type':'application/json','x-folio-session':session}});
  const run=async data=>{
    const response=await post('run',{...slides,...data,job:randomUUID()});
    assert(response.ok);
    const end=JSON.parse((await response.text()).trim().split('\n').at(-1));
    assert(end.done);assert(end.id);return end.id;
  };
  const id=await run({slideImages});
  const first=calls[0].messages;
  assert.deepEqual(first[1].images,slideImages.map(s=>s.source.split(',')[1]));
  assert.doesNotMatch(JSON.stringify(first),/data:image/);
  const question='图中的横轴呢？';
  const response=await post('run',{...slides,id,source:'〔第 1 页〕\nreplacement',question,slideImages:[{...image,page:1}],job:'bad'});
  assert.equal(response.status,400);
  assert.equal(await run({id,question}),id);
  assert.match(calls[1].messages[0].content,/本次没有附图/);
  assert(!calls[1].messages.some(m=>m.images));
  assert.equal(await run({id,question,slideImages:[{...other,page:5}]}),id);
  assert.deepEqual(calls[2].messages[1].images,[other.source.split(',')[1]]);
  const record=await (await post('get',{id})).json();
  assert.deepEqual(record.visualPages,[9,2,5]);
  assert.equal(record.turns.length,3);
  const focus=await run({study:'visual',slideImages:[image]});
  await run({id:focus,question});
  assert(!calls.at(-1).messages.some(m=>m.images));
  const saved=await (await post('get',{id:focus})).json();
  assert.deepEqual(saved.visualPages,[9]);
  assert.equal(saved.study,'visual');
  const raw=readFileSync(join(dir,'history.json'),'utf8');
  assert.doesNotMatch(raw,/base64|slideImages|data:image/);
  for(const item of slideImages)assert(!raw.includes(item.source.split(',')[1]));
});
