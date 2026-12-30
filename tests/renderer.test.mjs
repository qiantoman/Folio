// Small renderer contract tests. No browser, real files, account, or remote service is required.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {deflateRawSync} from 'node:zlib';

const read=name=>readFileSync(new URL('../client/'+name,import.meta.url),'utf8');
const source=read('icons.js')+'\n'+read('main.js');
function renderer(){
  const nodes=new Map(),uiEvents={},download=[];
  const get=id=>{
    if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',dataset:{},append(){},classList:{toggle(){},add(){},remove(){}},
      focus(){},close(){this.open=false;},showModal(){this.open=true;},addEventListener(){},setAttribute(){}});
    return nodes.get(id);
  };
  const doc={documentElement:{hasAttribute:()=>true,dataset:{}},querySelector:get,querySelectorAll:()=>[],
    addEventListener(type,fn){uiEvents[type]=fn;},createTextNode:s=>s,body:{appendChild(){}},
    createElement:()=>({click(){download.push(this.download);},remove(){}})};
  const context=vm.createContext({document:doc,location:{protocol:'file:'},setTimeout:()=>0,clearTimeout(){},
    AbortController,crypto:{randomUUID},File,Blob,URL,TextDecoder,DecompressionStream,console});
  vm.runInContext(source,context);
  return {get,run:s=>vm.runInContext(s,context),uiEvents,download,context};
}
test('Offline UI renders all three actions and reader examples, including export',async()=>{
  const {get,run,download}=renderer(),page=get('#content');
  assert.match(page.innerHTML,/点击选择文件/);
  assert.equal((page.innerHTML.match(/class="surface tile"/g)||[]).length,3);
  await run("runEvent('example')");
  assert.match(page.innerHTML,/Binary Search/);
  for(const [id,excerpt] of [['explain','二分查找为什么这么快'],['summary','核心结论'],['translate','在有序数组中寻找目标值']]){
    await run("runEvent('execute','"+id+"')");
    assert.match(page.innerHTML,new RegExp(excerpt));
    assert.match(page.innerHTML,/预制示例/);assert.match(page.innerHTML,/未调用 AI/);
  }
  await run("runEvent('download')");
  assert.equal(download[0],'Binary Search.md-翻译.md');
  await run("runEvent('own')");assert.match(page.innerHTML,/点击选择文件/);
  await run("runEvent('theme')");assert.equal(run('prefs.theme'),'dark');
});
test('Text and file inputs stay separate, example restores the file, and source is escaped',async()=>{
  const {run,uiEvents,get}=renderer(),page=get('#content');
  await run("runEvent('mode','text')");
  uiEvents.input({target:{id:'typed',value:'保留文本草稿'}});
  await run("importFile(new File(['#include <stdio.h>\\n</textarea><script>evil</script>'], 'source.c'))");
  assert.match(page.innerHTML,/stdio.h/);assert(!page.innerHTML.includes('<script>evil'));
  assert.equal(run('pickSource().title'),'source.c');
  await run("runEvent('example')");await run("runEvent('remove')");
  assert.equal(run('pickSource().title'),'source.c');
  await run("runEvent('mode','text')");
  assert.equal(run('pickSource().source'),'保留文本草稿');
  await run("runEvent('execute','summary')");
  assert.match(get('#dialog').innerHTML,/离线预览/);
  assert.doesNotMatch(run("markdown('## <img src=a onerror=x>\\n**<script>**')"),/<img|<script>/);
});
test('UI model selection, progress, follow-up and settings are wired to local API methods',async()=>{
  const {context,run,get,uiEvents}=renderer();
  const requests=[];
  context.fetch=async (path,{body})=>{
    const data=JSON.parse(body);requests.push([path,data]);
    if(path==='/api/models')return Response.json([{id:'mock-local',name:'mock-local'}]);
    if(path==='/api/run')return new Response('{"started":true}\n{"piece":"## 本地回答"}\n{"done":true,"id":"first"}\n');
    return Response.json({});
  };
  // Use the fetch transport with a fake endpoint, no network or browser.
  const live=vm.createContext({...context,sessionStorage:{getItem(){return ''},setItem(){}},history:{replaceState(){}},
    location:{hash:'#local',pathname:'/',protocol:'http:'}});
  vm.runInContext(source.replace("const preview=location.protocol==='file:'||document.documentElement.hasAttribute('data-preview');","const preview=false;").replace(/\bboot\(\);\s*$/,'home();'),live);
  const call=expr=>vm.runInContext(expr,live);
  await call("runEvent('mode','text')");uiEvents.input({target:{id:'typed',value:'测试文本'}});
  await call("runEvent('execute','summary')");assert.match(get('#dialog').innerHTML,/ChatGPT/);
  await call("runEvent('provider','ollama')");await call("runEvent('useModel')");
  assert.match(get('#content').innerHTML,/本地回答/);
  get('#ask').value='追问';
  await call("runEvent('ask')");
  const tasks=requests.filter(([path])=>path==='/api/run').map(x=>x[1]);
  assert.equal(tasks.length,2);assert.equal(tasks[0].source,'测试文本');
  assert.equal(tasks[1].id,'first');assert.equal(tasks[1].question,'追问');
});
test('DOCX ZIP reader only opens the main document part',async()=>{
  const {context,run}=renderer();
  // The only browser-specific call is DOMParser. Feed it a real deflate-compressed XML entry.
  const xml='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>文本来自 DOCX</w:t></w:r></w:p></w:body></w:document>';
  let decoded;
  context.DOMParser=class {parseFromString(raw){decoded=raw;return {getElementsByTagNameNS(){return [{getElementsByTagNameNS(){return [{textContent:'文本来自 DOCX'}];}}];}};}};
  const bytes=deflateRawSync(Buffer.from(xml)),name=Buffer.from('word/document.xml');
  const lh=Buffer.alloc(30),cd=Buffer.alloc(46),end=Buffer.alloc(22);
  lh.writeUInt32LE(0x04034b50);lh.writeUInt16LE(8,8);lh.writeUInt16LE(name.length,26);
  cd.writeUInt32LE(0x02014b50);cd.writeUInt16LE(8,10);cd.writeUInt32LE(bytes.length,20);cd.writeUInt32LE(Buffer.byteLength(xml),24);cd.writeUInt16LE(name.length,28);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,10);end.writeUInt32LE(lh.length+name.length+bytes.length,16);
  context.docx=new Blob([lh,name,bytes,cd,name,end]);
  assert.equal(await run('wordText(docx)'),'文本来自 DOCX');assert.equal(decoded,xml);
  await assert.rejects(run("wordText(new Blob(['broken']))"),/DOCX/);
});
test('A scanned/binary file is not passed to the model as plain text',async()=>{
  const {run,get}=renderer();
  await run("importFile(new File(['abc\\0xyz'],'empty.txt'))");
  assert.match(get('#content').innerHTML,/二进制/);
  assert.equal(run('pickSource()'),null);
});
test('Photo tab, paste, drop, opt-in and removal stay independent of text drafts',async()=>{
  const {context,uiEvents,run,get}=renderer();
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+V8AAAAASUVORK5CYII=';
  let closed=0;
  context.createImageBitmap=async()=>({width:4800,height:3200,close:()=>closed++});
  context.document.createElement=()=>({getContext:()=>({fillRect(){},drawImage(){},fillText(){},measureText(){return {width:10};}}),toDataURL:()=>data});
  const file=new File([Buffer.from(data.split(',')[1],'base64')],'photo.png',{type:'image/png'});
  await run("runEvent('mode','text')");
  uiEvents.input({target:{id:'typed',value:'原文'}});
  await run("runEvent('mode','photo')");
  assert.match(get('#content').innerHTML,/点击选择照片/);
  let prevented=false;
  await uiEvents.paste({clipboardData:{items:[{kind:'file',type:'image/png',getAsFile:()=>file}]},preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(closed,1);
  assert.equal(run('pickSource().width'),2400);
  assert.equal(run('pickSource().height'),1600);
  assert.equal(run('pickSource().keepPhoto'),false);
  assert.match(get('#content').innerHTML,/查看大图/);
  await run("runEvent('example')");await run("runEvent('execute','translate')");
  assert.match(get('#content').innerHTML,/在有序数组中寻找目标/);
  assert.match(get('#content').innerHTML,/data:image\/png/);
  assert.doesNotMatch(get('#content').innerHTML,/作为文本编辑/);
  await run("runEvent('own')");
  assert.equal(run('pickSource().title'),'photo.png');
  await run("runEvent('expand-photo')");
  assert.match(get('#dialog').innerHTML,/原始大小/);
  await run("runEvent('close')");await run("runEvent('remove')");
  assert.equal(run('pickSource()'),null);
  await uiEvents.drop({dataTransfer:{files:[file]},preventDefault(){}});
  assert.equal(run('pickSource().source'),data);
  await uiEvents.change({target:{id:'keepPhoto',checked:true}});
  assert(run('asDocument(pickSource()).keepPhoto'));
  await run("runEvent('mode','text')");
  assert.equal(run('pickSource().source'),'原文');
});
test('Unsupported image types do not silently pass as text',async()=>{
  const {run,get}=renderer();
  await run("importFile(new File(['<svg/>'],'logo.svg',{type:'image/svg+xml'}))");
  assert.equal(run('pickSource()'),null);assert.match(get('#content').innerHTML,/WebP 图片/);
});

test('Model dialog separates diagnosis and task copies and never sends a task on login failure',async()=>{
  const {context,get,uiEvents}=renderer(),dialog=get('#dialog');
  const copies=[],calls=[],buttons=new Map();
  const diagnostic='Folio · 换取登录凭证 · HTTP 403 · JSON/error · forbidden';
  let tick;
  dialog.querySelectorAll=()=>[...buttons.values()];
  dialog.querySelector=selector=>{
    if(selector==='.manualCopy')return null;
    if(!buttons.has(selector))buttons.set(selector,{dataset:{},innerHTML:'copy'});
    return buttons.get(selector);
  };
  const live=vm.createContext({...context,sessionStorage:{getItem(){return ''},setItem(){}},history:{replaceState(){}},
    location:{hash:'#local',pathname:'/',protocol:'http:'},setTimeout:fn=>{tick=fn;return 1;},
    navigator:{clipboard:{writeText:text=>copies.push(text)}},
    fetch:async (path,{body})=>{
      const data=JSON.parse(body);calls.push([path,data]);
      if(path==='/api/login')return Response.json({accounts:[],waiting:true});
      if(path==='/api/status')return Response.json({accounts:[],waiting:false,status:'拒绝',issue:{message:'拒绝',diagnostic}});
      if(path==='/api/prompt')return Response.json({text:data.kind==='photo'?'photo instructions':'instructions '+data.source});
      if(path==='/api/chatgpt')return Response.json({});
      throw Error('unexpected request');
    }});
  vm.runInContext(source.replace("const preview=location.protocol==='file:'||document.documentElement.hasAttribute('data-preview');","const preview=false;").replace(/\bboot\(\);\s*$/,'home();'),live);
  const call=expr=>vm.runInContext(expr,live);
  call("network={label:'macOS 系统 HTTPS 代理',blocked:false}");
  await call("runEvent('mode','text')");uiEvents.input({target:{id:'typed',value:'private material'}});
  await call("runEvent('execute','translate')");
  assert.match(dialog.innerHTML,/登录网络 · macOS 系统 HTTPS 代理/);
  assert.match(dialog.innerHTML,/重新读取系统网络设置/);
  assert.match(dialog.innerHTML,/复制指令和原文/);
  await call("runEvent('login')");
  assert.doesNotMatch(dialog.innerHTML,/复制诊断/);
  await tick();
  assert.match(dialog.innerHTML,/复制诊断/);
  assert.doesNotMatch(dialog.innerHTML,/private material/);
  assert.deepEqual(copies,[]);
  await call("runEvent('copy-diagnostic')");
  await call("runEvent('copy-task')");
  await call("runEvent('open-chatgpt')");
  assert.deepEqual(copies,[diagnostic,'instructions private material']);
  assert.deepEqual(calls.map(([p])=>p),['/api/login','/api/status','/api/prompt','/api/chatgpt']);
  assert.deepEqual(calls[3][1],{});
  await call("runEvent('close')");await call("runEvent('models')");
  assert.match(dialog.innerHTML,/复制诊断/);
  await call("runEvent('close')");await call("execute('summary',{kind:'photo',source:'private-image'})");
  assert.match(dialog.innerHTML,/复制照片指令/);
  await call("runEvent('copy-task')");
  assert.equal(copies.at(-1),'photo instructions');
  assert(!JSON.stringify(calls.at(-1)).includes('private-image'));
});
