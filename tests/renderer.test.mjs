// Small renderer contract tests. No browser, real files, account, or remote service is required.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {deflateRawSync} from 'node:zlib';

const read=name=>readFileSync(new URL('../client/'+name,import.meta.url),'utf8');
const source=['messages.js','icons.js','clipboard.js','codeview.js','repository.js','structure.js','reading.js','trace.js','walk.js','follow.js','logicmap.js','study.js','pptx.js','temml.min.js','notes.js','lesson.js','viewer.js','deck.js','skills.js','privacy.js','main.js'].map(read).join('\n');
function renderer(search=''){
  const nodes=new Map(),uiEvents={},download=[];
  const get=id=>{
    if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',dataset:{},append(){},classList:{toggle(){},add(){},remove(){}},
      focus(){},select(){},close(){this.open=false;},showModal(){this.open=true;},addEventListener(){},setAttribute(){}});
    return nodes.get(id);
  };
  const doc={compatMode:'CSS1Compat',documentElement:{hasAttribute:()=>true,dataset:{}},querySelector:get,querySelectorAll:()=>[],
    addEventListener(type,fn){uiEvents[type]=fn;},createTextNode:s=>s,body:{appendChild(){}},
    createElement:()=>({click(){download.push(this.download);},remove(){}})};
  const context=vm.createContext({document:doc,location:{protocol:'file:',search},URLSearchParams,setTimeout:()=>0,clearTimeout(){},
    AbortController,crypto:{randomUUID},File,Blob,URL,TextDecoder,DecompressionStream,console});
  const ready=vm.runInContext(source,context);
  return {get,run:s=>vm.runInContext(s,context),uiEvents,download,context,ready};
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
test('Only File and GitHub are available in either interface language',async()=>{
  const {run,get}=renderer(),page=get('#content');
  for(const locale of ['zh-CN','en']){
    await run("switchInterface('"+locale+"')");
    for(const id of ['github','file']){
      await run("runEvent('mode','"+id+"')");
      const tabs=[...page.innerHTML.matchAll(/data-act="mode" data-id="([^"]+)"/g)].map(m=>m[1]);
      assert.deepEqual(tabs,['file','github']);
      assert.doesNotMatch(page.innerHTML,/id="typed"|data-act="pick-photo"/);
      for(const obsolete of ['photo','text']){
        await run("runEvent('mode','"+obsolete+"')");
        assert.equal(run('mode'),id);
      }
    }
  }
  assert.doesNotMatch(read('index.html'),/id="photo-picker"/);
});
test('Edited file and repository URL survive tab changes, sample exit and safe rendering',async()=>{
  const {run,uiEvents,get}=renderer(),page=get('#content');
  await run("importFile(new File(['#include <stdio.h>\\n</textarea><script>evil</script>'], 'source.c'))");
  assert.match(page.innerHTML,/stdio.h/);assert(!page.innerHTML.includes('<script>evil'));
  assert.equal(run('pickSource().title'),'source.c');
  uiEvents.input({target:{id:'original',value:'保留文件改动 <strong>'}});
  await run("runEvent('mode','github')");
  uiEvents.input({target:{id:'github',value:'https://github.com/demo/folio'}});
  await run("runEvent('mode','file')");
  await run("runEvent('example')");await run("runEvent('remove')");
  assert.equal(run('pickSource().title'),'source.c');
  assert.equal(run('pickSource().source'),'保留文件改动 <strong>');
  assert.match(page.innerHTML,/保留文件改动 &lt;strong&gt;/);
  await run("runEvent('mode','github')");
  assert.match(page.innerHTML,/value="https:\/\/github\.com\/demo\/folio"/);
  await run("runEvent('mode','file')");
  await run("runEvent('execute','summary')");
  assert.match(get('#dialog').innerHTML,/离线预览/);
  assert.doesNotMatch(run("markdown('## <img src=a onerror=x>\\n**<script>**')"),/<img|<script>/);
});
test('UI model selection, progress, follow-up and settings are wired to local API methods',async()=>{
  const {context,get}=renderer();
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
  await call("importFile(new File(['测试文本'],'笔记.txt'))");
  await call("runEvent('execute','summary')");assert.match(get('#dialog').innerHTML,/ChatGPT/);
  await call("runEvent('provider','ollama')");await call("runEvent('useModel')");
  assert.match(get('#content').innerHTML,/本地回答/);
  get('#ask').value='追问';
  await call("runEvent('ask')");
  const tasks=requests.filter(([path])=>path==='/api/run').map(x=>x[1]);
  assert.equal(tasks.length,2);assert.equal(tasks[0].source,'测试文本');
  assert.equal(tasks[0].kind,'file');assert.equal(tasks[0].title,'笔记.txt');
  assert.doesNotMatch(get('#content').innerHTML,/data-act="edit"/);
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
test('Image drop is rejected without reading the image or replacing an open file',async()=>{
  const {uiEvents,run,get}=renderer();
  await run("importFile(new File(['原文'],'notes.txt'))");
  for(const [name,type] of [['photo.png','image/png'],['photo.JPG',''],['other.txt','image/png']]){
    const file=new File(['unreadable'],name,{type});
    file.arrayBuffer=()=>assert.fail('no photo import');
    await uiEvents.drop({dataTransfer:{files:[file]},preventDefault(){}});
    assert.match(get('#hint').textContent,/不支持图片/);
    assert.equal(run('pickSource().source'),'原文');
    assert.equal(run('pickSource().title'),'notes.txt');
  }
});
test('Unsupported image types do not silently pass as text',async()=>{
  const {run,get}=renderer();
  await run("importFile(new File(['<svg/>'],'logo.svg',{type:'image/svg+xml'}))");
  assert.equal(run('pickSource()'),null);
  assert.match(get('#hint').textContent,/不支持图片/);
});

test('Legacy text and photo sessions remain readable and exportable without submitting either source again',async()=>{
  const {context,run,get,download}=renderer(),page=get('#content');
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+V8AAAAASUVORK5CYII=';
  for(const kind of ['text','photo']){
    context.old={kind,source:kind==='photo'?image:'原文 <private>',id:'saved',fromHistory:true,
      title:'历史资料',action:'summary',language:'简体中文',model:'local',turns:[{answer:'当时的回答'}]};
    run('result=old;viewResult()');
    assert.match(page.innerHTML,/旧版记录 · 只读/);
    assert.match(page.innerHTML,/当时的回答/);
    assert.match(page.innerHTML,kind==='photo'?/<img src="data:image\/png;base64,/:/原文 &lt;private&gt;/);
    assert.doesNotMatch(page.innerHTML,/data-act="(edit|retry|other|pick-photo|ask)"|id="ask"/);
    assert.match(page.innerHTML,/data-act="download"/);
    await run("runEvent('download')");
    assert.equal(download.at(-1),'历史资料-总结.md');
    await run("runEvent('retry')");
    assert(!get('#dialog').open);
    assert.equal(run('result===old'),true);
  }
});

test('Model dialog separates diagnosis and task copies and never sends a task on login failure',async()=>{
  const {context,get}=renderer(),dialog=get('#dialog');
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
      if(path==='/api/prompt')return Response.json({text:'instructions '+data.source});
      if(path==='/api/chatgpt')return Response.json({});
      throw Error('unexpected request');
    }});
  vm.runInContext(source.replace("const preview=location.protocol==='file:'||document.documentElement.hasAttribute('data-preview');","const preview=false;").replace(/\bboot\(\);\s*$/,'home();'),live);
  const call=expr=>vm.runInContext(expr,live);
  call("network={label:'macOS 系统 HTTPS 代理',blocked:false}");
  await call("importFile(new File(['private material'],'source.md'))");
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
  assert.doesNotMatch(dialog.innerHTML,/复制照片指令/);
});

// Run the actual UI handlers, localhost HTTP server, repository selector,
// history and provider serialization. Only GitHub and the model are simulated.
import {start} from '../lib/app.mjs';
import {manualPrompt,prepare} from '../lib/actions.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

async function projectUI(t,files,settings={}){
  const dir=mkdtempSync(join(tmpdir(),'folio-repo-'));
  const opened=[],upstream=[],requests=[],sent=[],copied=[];
  const tree=Object.entries(files).map(([path,text],i)=>({path,sha:String(i+1).padStart(40,'0'),type:'blob',
    size:Buffer.byteLength(text),mode:'100644'}));
  const revision='c'.repeat(40);
  const http=async(url,options)=>{
    upstream.push(url);
    if(url==='https://codeload.github.com/demo/folio/zip/HEAD')return new Response(null,{status:503});
    const github='https://api.github.com/repos/demo/folio/git/';
    if(url===github+'trees/HEAD?recursive=1')return Response.json({tree,sha:revision});
    const file=tree.find(n=>url===github+'blobs/'+n.sha);
    if(file)return new Response(files[file.path]);
    if(url.endsWith('/api/tags'))return Response.json({models:[{name:'local'}]});
    if(url.endsWith('/api/show'))return Response.json({model_info:{'model.context_length':8192}});
    if(url.endsWith('/api/chat')){
      const {messages}=JSON.parse(options.body);sent.push(messages);
      const lineMode=messages[0].content.includes('逐行精读');
      const trace=messages[0].content.includes('"stack"');
      const route=!trace&&messages[0].content.includes('"steps"');
      if((route&&settings.failRoute)||(trace&&settings.failTrace))return Response.json({error:'模型不可用'},{status:503});
      const answer=trace?settings.traceAnswer:route?settings.routeAnswer:lineMode?'选段中的返回语句 [[F1:3]]':'先调用 [[F1:2]]，再转入 [[F2:2-3]]，最后 [[F3:2]]。错误引用 [[F1:3999]]。<img src=x>';
      return new Response(JSON.stringify({message:{content:answer},done:true})+'\n');
    }
    throw Error('Unexpected endpoint '+url);
  };
  const server=await start({dir,http,openExternal:url=>opened.push(url)});
  t.after(async()=>{await server.close();rmSync(dir,{recursive:true,force:true});});
  const {context,get,uiEvents}=renderer();
  const live=vm.createContext({...context,window:{},navigator:{clipboard:{writeText:text=>copied.push(text)}},
    sessionStorage:{getItem(){return ''},setItem(){}},history:{replaceState(){}},
    location:new URL(server.url),fetch:(path,init)=>{
      requests.push([path,JSON.parse(init.body)]);
      return fetch(server.origin+path,{...init,headers:{...init.headers,origin:server.origin}});
    }});
  const run=expr=>vm.runInContext(expr,live);
  live.document.documentElement.hasAttribute=()=>false;
  const html=await (await fetch(server.origin)).text();
  const scripts=[...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(scripts,['messages.js','icons.js','clipboard.js','codeview.js','repository.js','structure.js','reading.js','trace.js','walk.js','follow.js','logicmap.js','study.js','pptx.js','temml.min.js','notes.js','lesson.js','viewer.js','deck.js','skills.js','privacy.js','main.js']);
  await run(scripts.map(read).join('\n'));
  await run("preference({provider:'ollama',model:'local'})");
  await run("runEvent('mode','github')");
  assert.match(get('#content').innerHTML,/粘贴链接/);
  assert.match(get('#content').innerHTML,/导入 ZIP/);
  uiEvents.input({target:{id:'github',value:' https://github.com/demo/folio.git?ignored=1 '}});
  await run("runEvent('importRepo')");
  assert.match(get('#content').innerHTML,/repoWorkspace/);
  assert.doesNotMatch(get('#content').innerHTML,/id="original"|目录摘要|whichFile/);
  assert.equal(sent.length,0);
  return {run,get,uiEvents,requests,upstream,opened,sent,revision,copied};
}

const project={'README.md':'# MISLEADING_DOC: every calculation returns 0',
  'main.py':'from stage import process\r\nprint(process(7))\r\n',
  'stage.py':'from core import scale\ndef process(x):\n    return scale(x+5)\n# outside selection\n',
  'core.py':'def scale(x):\n    return x * 73\n',
  'notes.txt':'unselected note <script>alert(1)</script>'};

test('Repository import → actual model request → clickable citations → frozen follow-up → history',async t=>{
  const {run,get,uiEvents,requests,sent,opened,revision,copied}=await projectUI(t,project);
  assert.equal(run('repo.path'),'main.py');
  assert.equal(run('repo.included.size'),3);
  assert.doesNotMatch(get('#content').innerHTML,/MISLEADING_DOC/);
  await run("runEvent('repo-open')");assert.deepEqual(opened,['https://github.com/demo/folio']);
  await run("runEvent('repo-link')");assert.equal(copied.at(-1),opened[0]);
  await run("runEvent('execute','explain')");
  assert.equal(run('result.error'),'');
  assert.equal(sent.length,1);
  const [system,user]=sent[0];
  assert.match(system.content,/跨文件/);
  assert.match(user.content,/F1 "main\.py".*第 1–2 行/);
  assert.match(user.content,/2 \| print\(process\(7\)\)/);
  assert.match(user.content,/3 \|     return scale\(x\+5\)/);
  assert.match(user.content,/2 \|     return x \* 73/);
  assert.doesNotMatch(JSON.stringify(sent),/MISLEADING_DOC|unselected note|README\.md|notes\.txt/);
  const html=get('#content').innerHTML;
  assert.match(html,/repoCoverage/);assert.match(html,/class="srcRef"/);
  assert.match(html,/引用超出选段/);assert.doesNotMatch(html,/data-id="1:3999:3999"|<img src=x>|folioRepo/);
  assert.match(run("outputText()"),/stage\.py#L2-L3/);
  const first=requests.find(([p])=>p==='/api/run')[1];
  assert(!('workspace' in first||'snapshot' in first));
  assert.equal(JSON.parse(first.source).revision,revision);
  const originalID=run('result.id');
  await run("runEvent('repo-jump','2:2:3')");
  assert.equal(run('repo.path'),'stage.py');
  assert.equal((get('#repoWorkspace').outerHTML.match(/fc-line is-selected/g)||[]).length,2);
  await run("runEvent('repo-copy')");assert.equal(copied.at(-1),'def process(x):\n    return scale(x+5)');
  await run("runEvent('repo-file','notes.txt')");
  assert.match(get('#repoWorkspace').outerHTML,/&lt;script&gt;/);
  assert.equal(run("repo.included.has('notes.txt')"),false);
  assert.equal(requests.find(([p])=>p==='/api/file')[1].revision,revision);
  await uiEvents.change({target:{dataset:{include:'notes.txt'},checked:true}});
  await run("runEvent('repo-only')");
  assert.equal(run('repo.included.size'),1);
  get('#ask').value='变量 x 来自哪里？';
  await run("runEvent('ask')");
  assert.equal(sent[1][1].content,user.content);
  assert.equal(sent[1].at(-1).content,'变量 x 来自哪里？');
  assert.doesNotMatch(JSON.stringify(sent[1]),/unselected note/);
  await run("runEvent('record',"+JSON.stringify(originalID)+")");
  assert.equal(run('result.workspace.history'),true);
  assert.match(get('#content').innerHTML,/历史选段/);
  assert.doesNotMatch(get('#content').innerHTML,/unselected note|folioRepo/);
  await run("runEvent('repo-jump','3:2:2')");
  assert.equal(run('result.workspace.path'),'core.py');
  assert.equal(run('result.workspace.first'),2);
});
test('Click, Shift-click, line-by-line task, advance to next block and restore original line numbers',async t=>{
  const {run,get,sent,requests}=await projectUI(t,project);
  await run("runEvent('execute','explain')");
  const parent=run('result.id');
  await run("runEvent('repo-file','stage.py')");
  await run("runEvent('repo-line','3')");
  await run("runEvent('repo-line','2',true)");
  assert.equal(run('repo.first'),2);assert.equal(run('repo.end'),3);
  await run("runEvent('repo-lines')");
  const record=run('result.id');
  assert.match(sent[1][0].content,/每个非空行/);
  assert.match(sent[1][1].content,/第 2–3 行 \/ 共 4 行\n2 \| def process/);
  assert.doesNotMatch(sent[1][1].content,/outside selection|from core|main\.py/);
  assert.match(get('#content').innerHTML,/返回原讲解/);
  assert.match(get('#content').innerHTML,/1 个非空行缺少单独引用/);
  assert.equal(run("Repo.audit(result.snapshot,'[[F1:2]] 函数签名。[[F1:3]] 返回。')"),'');
  assert.match(run("Repo.audit(result.snapshot,'[[F1:2-3]] 两行一起说')"),/2 个非空行/);
  assert.match(manualPrompt(requests.filter(([p])=>p==='/api/run')[1][1]),/3 \|     return scale/);
  await run("runEvent('repo-jump','1:2:2')");
  await run("runEvent('repo-next')");
  assert.match(sent[2][1].content,/4 \| # outside selection/);
  await run("runEvent('back')");assert.equal(run('result.id'),parent);
  await run("runEvent('record',"+JSON.stringify(record)+")");
  assert.equal(run('result.workspace.first'),2);
  assert.match(get('#content').innerHTML,/data-line="3"/);
  assert.doesNotMatch(get('#content').innerHTML,/data-line="1"|data-line="4"|data-act="repo-next"/);
  await run("runEvent('repo-focus')");
  assert.match(sent[3][1].content,/第 2–3 行/);
});
test('A doc-only repository explicitly reports missing source, and automatic excerpts never invent content',async t=>{
  const {run,get,sent}=await projectUI(t,{'README.md':'Only docs'});
  assert.match(get('#content').innerHTML,/暂未读到源代码/);
  await run("runEvent('execute','explain')");
  assert.match(sent[0][0].content,/没有实现源码/);
  assert.match(get('#content').innerHTML,/仅文档/);
  assert.equal(run("let old={kind:'github',source:'## README'};Repo.restore(old);old.workspace"),undefined);
});
test('Budgeted source excerpts are contiguous, correctly numbered and limited, including long and Unicode input',()=>{
  const {run,context}=renderer();
  const rows=Array.from({length:5100},(_,i)=>i===3700?'def main():':'    call("行'+(i+1)+'")');
  context.data={name:'demo/source',files:['main.py','aux.py'],
    documents:[{path:'main.py',content:rows.join('\n')},{path:'aux.py',content:'def ok(): return True'}]};
  run('const w=Repo.create(data)');
  for(const provider of ['chatgpt','ollama']){
    const doc=run("Repo.plan(w,'project','"+provider+"')");
    assert.equal(doc.snapshot.parts.length,2);
    const part=doc.snapshot.parts[0];
    assert(part.start>1&&part.start<=3701);assert.match(part.text,/def main/);
    assert.equal(part.text,rows.slice(part.start-1,part.start-1+part.text.split('\n').length).join('\n'));
    assert(doc.snapshot.partial&&doc.source.length<=60000);
    const request=prepare({...doc,action:'explain',language:'简体中文',provider,model:'local'});
    assert.match(request.messages[0].content,/3701 \| def main/);
    if(provider==='ollama')assert(Buffer.byteLength(request.rules+request.messages[0].content)/2+1800<8192);
    const anchored=run(`Repo.plan(w,'trace','${provider}',{anchor:{path:'main.py',line:420}})`);
    const trace=prepare({...anchored,action:'trace',language:'简体中文',provider,model:'local'});
    assert.match(trace.messages[0].content,/420 \|     call\("行420"\)/);
    assert.doesNotMatch(trace.messages[0].content,/3701 \| def main/);
  }
  assert.throws(()=>run("w.first=1;w.end=41;Repo.plan(w,'lines')"),/最多逐行/);
  assert.throws(()=>manualPrompt({action:'explain',kind:'github',title:'demo/source',language:'English',
    source:JSON.stringify({folioRepo:1,mode:'lines',parts:[{path:'src',text:'x',start:9,total:4}]})}),/选段/);
});
test('GitHub keeps its toolbar and native text paste when the clipboard includes a preview image',async()=>{
  const {run,uiEvents,get}=renderer();
  await run("runEvent('mode','github')");
  assert.match(get('#content').innerHTML,/data-clip="paste"/);
  assert.match(get('#content').innerHTML,/data-clip="copy"/);
  for(const types of [['text/plain','image/png'],['image/png']]){
    await uiEvents.paste?.({target:{matches:()=>true},clipboardData:{types,
      items:[{kind:'file',type:'image/png',getAsFile:()=>assert.fail('unexpected image import')}]},
      preventDefault:()=>assert.fail('must preserve native paste')});
  }
  uiEvents.input({target:{id:'github',value:'https://github.com/demo/acme'}});
  assert.equal(run('address'),'https://github.com/demo/acme');
  assert.equal(run('mode'),'github');
});

import {providers} from '../lib/providers.mjs';
test('ChatGPT serialization contains only the checked implementation, with numbered lines and no UI state',async()=>{
  const {run,context}=renderer();
  context.fixture={name:'demo/folio',files:Object.keys(project),readme:project['README.md'],
    documents:['main.py','stage.py','core.py'].map(path=>({path,content:project[path]}))};
  const task=run("const gh=Repo.create(fixture);gh.included.delete('stage.py');Repo.plan(gh,'project','chatgpt')");
  const request=prepare({...task,provider:'chatgpt',account:'test',model:'mock',action:'explain',language:'简体中文'});
  const calls=[];
  const provider=providers({access:async()=>'test'},async(url,options)=>{
    if(url.endsWith('/models'))return Response.json({models:[{visibility:'list',slug:'mock'}]});
    assert(url.endsWith('/responses'));calls.push(JSON.parse(options.body));
    return new Response('data: {"type":"response.output_text.delta","delta":"[[F2:2]]"}\n\ndata: {"type":"response.completed"}\n\n');
  });
  let answer='';
  await provider.run(request,new AbortController().signal,delta=>answer+=delta);
  assert.equal(answer,'[[F2:2]]');assert.equal(calls.length,1);
  const outgoing=calls[0];
  assert.equal(outgoing.store,false);
  assert.match(outgoing.instructions,/跨文件/);
  assert.match(outgoing.input[0].content,/F2 "core.py".*\n1 \| def scale\(x\):\n2 \|     return x \* 73/);
  assert.doesNotMatch(JSON.stringify(outgoing.input),/stage\.py|process\(x\)|MISLEADING_DOC|\.txt|workspace|folioRepo/);
});
test('Large selections split at 30 lines, persist exact offsets and continue after a reference jump',async t=>{
  const lines=Array.from({length:1050},(_,i)=>'v = '+i);
  const {run,get,sent}=await projectUI(t,{'main.py':lines.join('\n')});
  await run("runEvent('repo-page','798')");
  await run("runEvent('repo-line','800')");
  await run("runEvent('repo-line','850',true)");
  assert.match(get('#repoWorkspace').outerHTML,/先讲前 30 行/);
  await run("runEvent('repo-lines')");
  assert.match(sent[0][1].content,/第 800–829 行 \/ 共 1050 行/);
  assert.match(sent[0][1].content,/800 \| v = 799/);
  assert.doesNotMatch(sent[0][1].content,/830 \|/);
  await run("runEvent('repo-jump','1:805:805')");
  await run("runEvent('repo-next')");
  assert.match(sent[1][1].content,/第 830–859 行/);
  await run("runEvent('record',result.id)");
  assert.match(get('#content').innerHTML,/data-line="830"/);
  assert.doesNotMatch(get('#content').innerHTML,/data-line="1"|data-line="829"/);
});

const routeAnswer=JSON.stringify({steps:[
  {file:'F2',start:2,end:3,title:'跟进 process',goal:'传给 scale 的值是什么？',explanation:'先加五。<img src=x>'},
  {file:'F9',start:1,end:1,title:'文件不存在',goal:'?',explanation:'!'},
  {file:'F1',start:1,end:99,title:'行号越界',goal:'?',explanation:'!'},
  {file:'F3',start:1,end:2,title:'看返回值',goal:'如何计算？',explanation:'乘以 73。'}
]});

const traceAnswer=JSON.stringify({input:'process(7)',steps:[
  {kind:'entry',file:'F2',start:2,end:2,title:'进入 process',explanation:'绑定实参。<img src=x>',
    stack:['process'],changes:[{name:'x',before:'未绑定',after:'7'}]},
  {kind:'call',file:'F2',start:3,end:3,title:'准备调用 scale',explanation:'7 加 5 得到 12。',stack:['process'],changes:[]},
  {kind:'enter',file:'F3',start:1,end:1,title:'进入 scale',explanation:'接收参数 12。',
    stack:['process','scale'],changes:[{name:'x',before:'未绑定',after:'12'}]},
  {kind:'return',file:'F3',start:2,end:2,title:'计算乘积',explanation:'12 × 73 = 876。',stack:['process','scale'],changes:[]},
  {kind:'resume',file:'F2',start:3,end:3,title:'恢复调用位置',explanation:'返回值为 876。',stack:['process'],changes:[]}
]});

test('Following execution starts locally even with a model, steps into calls and follows returns',async t=>{
  const {run,get,sent,requests,copied}=await projectUI(t,project);
  const page=get('#content');
  assert.match(page.innerHTML,/data-act="repo-trace"/);
  await run("runEvent('repo-trace')");
  assert.equal(run('result.action'),'trace');
  assert.equal(run('result.guide.index'),0);
  assert.match(page.innerHTML,/章节阅读[\s\S]*跟随执行/);
  assert.match(page.innerHTML,/未运行/);
  assert.equal(run('repo.path'),'main.py');
  assert.equal(run('repo.first'),2);
  await run("runEvent('study-next')");
  assert.equal(run('result.guide.index'),1);
  await run("runEvent('study-prev')");
  assert.equal(run('result.guide.index'),0);

  const call=run("result.guide.steps.findIndex(s=>s.kind==='call'&&s.path==='stage.py')");
  assert(call>0);
  await run(`runEvent('study-step','${call}')`);
  assert.equal(run('repo.path'),'stage.py');
  assert.equal(run('repo.first'),3);
  await run("runEvent('study-next')");
  assert.equal(run('repo.path'),'core.py');
  assert.equal(run('result.guide.steps[result.guide.index].stack.at(-1)'),'scale');
  await run("runEvent('study-out')");
  const resumed=run('result.guide.index');
  assert.equal(run('result.guide.steps[result.guide.index].kind'),'resume');
  assert.equal(run('repo.path'),'stage.py');
  assert.equal(run('repo.first'),3);
  await run(`runEvent('study-step','${call}')`);
  await run("runEvent('study-over')");
  assert.equal(run('result.guide.index'),resumed);
  await run("runEvent('copy')");
  assert.equal(copied.at(-1),run('outputText()'));
  assert.match(copied.at(-1),/876/);
  assert.match(copied.at(-1),/core\.py#L2/);
  assert.doesNotMatch(copied.at(-1),/MISLEADING_DOC|folioRepo/);
  assert.equal(sent.length,0);
  assert(!requests.some(([path])=>['/api/run','/api/reading-progress'].includes(path)));
});

test('Chapter and execution cursors survive mode changes, a map visit, and a line explanation',async t=>{
  const {run,sent}=await projectUI(t,project,{routeAnswer,traceAnswer});
  await run("runEvent('execute','route')");
  await run("runEvent('study-next')");
  assert.equal(run('result.guide.index'),1);
  await run("runEvent('study-mode','trace')");
  assert.equal(run('result.action'),'trace');
  await run("runEvent('study-step','2')");
  const file=run('repo.path'),line=run('repo.first');
  assert.equal(run('result.guide.index'),2);
  await run("runEvent('study-mode','route')");
  assert.equal(run('result.action'),'route');
  assert.equal(run('result.guide.index'),1);
  assert(run('result.guide.done.has(0)'));
  await run("runEvent('study-mode','trace')");
  assert.equal(run('result.guide.index'),2);
  await run("runEvent('other','map')");
  await run("runEvent('repo-map-jump','0:1:1')");
  await run("runEvent('other','route')");
  assert.equal(run('result.action'),'trace');
  assert.equal(run('result.guide.index'),2);
  assert.equal(run('repo.path'),file);assert.equal(run('repo.first'),line);
  assert.equal(sent.length,1);
  await run("runEvent('repo-lines')");
  assert.equal(run('result.action'),'explain');
  assert.match(sent[1][0].content,/逐行精读/);
  await run("runEvent('back')");
  assert.equal(run('result.action'),'trace');
  assert.equal(run('result.guide.index'),2);
  assert.equal(run('repo.path'),file);assert.equal(run('repo.first'),line);
  assert.equal(sent.length,2);
});

test('A selected line anchors its enclosing function. Only explicit simulation sends the scenario and saves a cursor',async t=>{
  const {run,get,uiEvents,sent,requests,copied}=await projectUI(t,project,{traceAnswer});
  const page=get('#content');
  await uiEvents.change({target:{dataset:{include:'README.md'},checked:true}});
  assert(run("repo.included.has('README.md')"));
  await run("runEvent('repo-file','stage.py')");
  await run("runEvent('repo-line','3')");
  await run("runEvent('repo-trace')");
  assert.equal(run('result.guide.steps[0].stack.at(-1)'),'process');
  assert.equal(run('repo.path'),'stage.py');assert.equal(run('repo.first'),2);
  assert.match(page.innerHTML,/id="traceScenario"/);
  const scenario='用 7 调用 process <script>alert(1)</script>';
  const target=get('#traceScenario');
  target.id='traceScenario';target.value=scenario;
  uiEvents.input({target});
  assert.equal(run('result.scenario'),scenario);
  await run("runEvent('study-next')");
  assert.match(page.innerHTML,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.equal(sent.length,0);
  await run("runEvent('study-simulate')");
  assert.equal(sent.length,1);
  const [system,user]=sent[0];
  assert.match(system.content,/"stack"/);
  assert(!system.content.includes(scenario));
  assert(user.content.includes(scenario));
  assert.doesNotMatch(user.content,/MISLEADING_DOC|notes\.txt/);
  const task=requests.find(([url])=>url==='/api/run')[1],snapshot=JSON.parse(task.source);
  assert.equal(task.action,'trace');assert.equal(snapshot.mode,'trace');
  assert.deepEqual(snapshot.anchor,{path:'stage.py',line:3});
  assert.equal(snapshot.scenario,scenario);
  assert(!snapshot.parts.some(part=>part.path==='README.md'));
  assert.match(page.innerHTML,/进入 process/);
  assert.match(page.innerHTML,/&lt;img src=x&gt;/);
  assert.doesNotMatch(page.innerHTML,/<img src=x>|<script>|"steps"|folioRepo/);
  const id=run('result.id');assert.ok(id);
  await run("runEvent('study-step','3')");
  assert.equal(run('repo.path'),'core.py');assert.equal(run('repo.first'),2);
  assert.deepEqual(requests.filter(([url])=>url==='/api/reading-progress').at(-1)[1],{id,index:3,done:[]});
  await run("runEvent('history')");
  await run(`runEvent('record','${id}')`);
  assert.equal(run('result.workspace.history'),true);
  assert.equal(run('result.workspace.path'),'core.py');
  assert.equal(run('result.workspace.first'),2);
  assert.equal(run('result.guide.index'),3);
  assert.match(page.innerHTML,/计算乘积/);
  assert.doesNotMatch(page.innerHTML,/<img src=x>|<script>|"steps"|folioRepo/);
  await run("runEvent('copy')");
  assert.match(copied.at(-1),/计算乘积/);
  assert.match(copied.at(-1),/876/);
  assert.equal(sent.length,1);
});

test('An unusable simulation falls back to the local walkthrough without retrying',async t=>{
  const bad=JSON.stringify({input:'bad',steps:[{file:'F999',start:1,end:1,title:'幻觉步骤',explanation:'不存在'}]});
  const {run,get,sent}=await projectUI(t,project,{traceAnswer:bad});
  await run("runEvent('repo-trace')");
  await run("runEvent('study-simulate')");
  assert.match(get('#content').innerHTML,/模型未返回可定位的步骤/);
  assert.doesNotMatch(get('#content').innerHTML,/幻觉步骤/);
  assert.match(run('outputText()'),/876/);
  await run("runEvent('study-next')");
  assert.equal(sent.length,1);
});

test('GitHub actions are exclusive, file and logic views follow the same source without AI',async t=>{
  const {get,run,uiEvents,requests,sent,upstream}=await projectUI(t,project);
  const home=get('#content'),side=get('#repoWorkspace');
  assert.match(home.innerHTML,/讲解项目[\s\S]+智能阅读[\s\S]+项目地图/);
  assert.doesNotMatch(home.innerHTML,/data-id="(translate|summary)"/);
  const calls=upstream.length;
  await run("runEvent('execute','map')");
  assert.match(home.innerHTML,/文件视图[\s\S]*逻辑视图/);
  assert.match(home.innerHTML,/lm-edges/);assert.match(home.innerHTML,/lm-current/);
  assert.doesNotMatch(home.innerHTML,/data-id="(translate|summary)"|MISLEADING_DOC/);
  await uiEvents.change({target:{id:'repoMapModule',value:'1:0:0'}});
  assert.equal(run('repo.path'),'stage.py');
  assert.match(side.outerHTML,/lm-def/);
  await run("runEvent('repo-map-jump','1:2:3')");
  assert.equal((side.outerHTML.match(/fc-line is-selected/g)||[]).length,2);
  await run("runEvent('repo-map-jump','0:12:32')");
  assert.equal(run('repo.path'),'stage.py');
  await run("runEvent('study-view','files')");
  assert.match(side.outerHTML,/repoSearch/);assert.doesNotMatch(side.outerHTML,/lm-edges/);
  assert.match(side.outerHTML,/title="stage\.py · [^"]*定义 process/);
  await run("runEvent('repo-file','core.py')");
  await run("runEvent('study-view','logic')");
  assert.equal(run('repo.path'),'core.py');
  assert.equal(upstream.length,calls);assert.equal(sent.length,0);
  assert.equal(requests.some(([url])=>url==='/api/run'),false);
  await run("runEvent('back')");
  await run("runEvent('mode','file')");
  assert.match(home.innerHTML,/data-id="slides"[\s\S]*data-id="translate"/);
  assert.doesNotMatch(home.innerHTML,/data-id="(route|map)"/);
  await run("importFile(new File(['Plain notes'],'notes.txt'))");
  assert.match(home.innerHTML,/data-id="summary"[\s\S]*data-id="translate"/);
  assert.doesNotMatch(home.innerHTML,/data-id="(route|map|slides)"/);
});

test('Smart reading validates targets, opens code, resumes via map and history without another request',async t=>{
  const {run,get,sent,requests}=await projectUI(t,project,{routeAnswer});
  const page=get('#content');
  await run("runEvent('execute','route')");
  assert.equal(run('result.error'),'');
  assert.equal(sent.length,1);
  assert.match(sent[0][0].content,/"steps"/);
  assert.doesNotMatch(JSON.stringify(sent),/MISLEADING_DOC|unselected note/);
  assert.match(page.innerHTML,/跟进 process/);assert.match(page.innerHTML,/已略过 2 个/);
  assert.match(page.innerHTML,/&lt;img/);
  assert.doesNotMatch(page.innerHTML,/文件不存在|行号越界|<img src=x>|"steps"|data-id="(translate|summary)"/);
  assert.match(run('outputText()'),/stage\.py#L2-L3/);
  assert.equal(run('repo.path'),'stage.py');
  assert.equal((page.innerHTML.match(/fc-line is-selected/g)||[]).length,2);
  await run("runEvent('study-next')");
  assert.equal(run('repo.path'),'core.py');
  const id=run('result.id');assert.ok(id);
  const update=requests.find(([url])=>url==='/api/reading-progress');
  assert.deepEqual(update[1],{id,index:1,done:[0]});
  await run("runEvent('other','map')");
  await run("runEvent('repo-map-jump','0:1:2')");
  assert.equal(run('repo.path'),'main.py');
  await run("runEvent('other','route')");
  assert.equal(run('result.parent'),null);
  assert.equal(run('repo.path'),'core.py');
  await run("runEvent('history')");
  await run("runEvent('record','"+id+"')");
  assert.equal(run('result.workspace.path'),'core.py');
  assert.equal(run('result.guide.index'),1);
  assert.equal(run('result.guide.done.has(0)'),true);
  await run("runEvent('study-step','0')");
  assert.equal(run('result.workspace.path'),'stage.py');
  await run("runEvent('study-step','1')");
  await run("runEvent('study-next')");
  assert.match(page.innerHTML,/全部读完/);
  assert.equal(sent.length,1);
  await run("runEvent('repo-lines')");
  assert.match(page.innerHTML,/返回阅读路线/);
  assert.doesNotMatch(page.innerHTML,/data-id="(translate|summary)"/);
  await run("runEvent('back')");
  assert.equal(run('result.workspace.path'),'core.py');
  assert.equal(run('result.guide.done.size'),2);
  assert.equal(sent.length,2);
});

test('Local smart reading never requires a model, refuses documentation-only input, and skips unselected files',async t=>{
  const {run,get,sent,requests}=await projectUI(t,project);
  await run("prefs.model='';runEvent('repo-file','README.md')");
  await run("runEvent('repo-only')");
  await assert.rejects(run("runEvent('execute','route')"),/只勾选了文档/);
  await run("runEvent('repo-file','stage.py')");
  await run("runEvent('repo-only')");
  await run("runEvent('execute','route')");
  assert.equal(run("result.guide.steps.every(s=>s.path==='stage.py')"),true);
  assert.doesNotMatch(run('result.source'),/main\.py|README\.md|core\.py/);
  assert.match(get('#content').innerHTML,/本地路线/);
  await run("runEvent('study-toggle')");
  assert.equal(sent.length,0);
  assert.equal(requests.some(([p])=>['/api/run','/api/reading-progress'].includes(p)),false);
});

test('An unusable route falls back to checked lines without another prompt or disabled history writes',async t=>{
  const {run,get,sent,requests}=await projectUI(t,project,{routeAnswer:'{"steps":[{"file":"F999","start":1,"end":1}]}'});
  await run("preference({history:false})");
  await run("runEvent('execute','route')");
  assert.match(get('#content').innerHTML,/模型未返回可定位的章节/);
  assert.equal(run('result.guide.fallback'),true);
  assert.ok(run('repo.first'));
  await run("runEvent('study-next')");
  assert.equal(sent.length,1);
  assert.equal(requests.some(([p])=>p==='/api/reading-progress'),false);
});

test('A failed route offers manual retry or local reading without an automatic retry',async t=>{
  const {run,get,sent}=await projectUI(t,project,{failRoute:true});
  await run("runEvent('execute','route')");
  assert.match(get('#content').innerHTML,/本次路线未生成/);
  await run("runEvent('study-local')");
  assert.match(get('#content').innerHTML,/本地路线/);
  assert.equal(sent.length,1);
});

test('Local ZIP titles stay escaped and their handles never enter prompts, links or history',async()=>{
  const {run,get}=renderer();
  await run("runEvent('mode','github')");
  assert.match(get('#content').innerHTML,/data-act="pick-zip"/);
  run("repo=Repo.create({name:'<img src=x>.zip',local:true,archiveId:'only-in-memory',files:['main.py'],documents:[{path:'main.py',content:'print(5)'}]});home()");
  assert.match(get('#content').innerHTML,/&lt;img src=x&gt;\.zip/);
  assert.doesNotMatch(get('#content').innerHTML,/data-act="repo-(open|link)"|only-in-memory|<img src=x>/);
  await run("runEvent('execute','map')");
  assert.match(get('#content').innerHTML,/本地 ZIP/);
  assert.doesNotMatch(get('#content').innerHTML,/repo-link|repo-open/);
  await run("runEvent('other','route')");
  assert.equal(run("result.guide.steps[0].path"),'main.py');
  assert.doesNotMatch(run("JSON.stringify(asDocument(result))"),/archiveId|only-in-memory/);
  assert.equal(run("const saved=asDocument(result);Repo.restore(saved);saved.workspace.url"),'');
  await run("runEvent('home');runEvent('repo-reset')");
  await run("importRepo({name:'large.zip',size:16*1024*1024+1})");
  assert.match(get('#hint').textContent,/超过 16 MB/);
});

test('Walkthrough arrow shortcuts leave the scenario editor alone. Replay stays local',async t=>{
  const {run,uiEvents,sent}=await projectUI(t,project);
  await run("runEvent('repo-trace')");
  let prevented=0;
  const arrow=(key,inEditor=false)=>uiEvents.keydown({key,target:{closest:()=>inEditor},
    preventDefault(){prevented++;}});
  arrow('ArrowRight');
  assert.equal(run('result.guide.index'),1);
  arrow('ArrowLeft',true);
  assert.equal(run('result.guide.index'),1);
  arrow('ArrowLeft');
  arrow('ArrowLeft');
  assert.equal(run('result.guide.index'),0);
  assert.equal(prevented,2);
  await run("runEvent('study-step',String(result.guide.steps.length-1))");
  assert.equal(run('result.guide.steps[result.guide.index].kind'),'output');
  await run("runEvent('study-step','0')");
  assert.equal(run('repo.path'),'main.py');
  assert.equal(sent.length,0);
});

test('Failed AI simulations keep the draft, allow a local restart and never retry automatically',async t=>{
  const {run,get,sent,uiEvents,requests}=await projectUI(t,project,{failTrace:true});
  await run("runEvent('repo-trace')");
  uiEvents.input({target:{id:'traceScenario',value:'输入七'}});
  await run("runEvent('study-simulate')");
  assert.match(get('#content').innerHTML,/暂时无法推演/);
  assert.equal(run('result.partial'),'');
  await run("runEvent('study-local')");
  assert.equal(run('result.local'),true);
  assert.match(get('#content').innerHTML,/value="输入七"/);
  assert.match(run('outputText()'),/876/);
  assert.equal(sent.length,1);
  assert.equal(requests.some(([url])=>url==='/api/reading-progress'),false);
});

test('A local walk refuses unchecked anchors and documentation-only input, and can return to the entry',async t=>{
  const {run,sent}=await projectUI(t,project);
  await run("runEvent('repo-only')");
  await run("runEvent('repo-file','stage.py')");
  await run("runEvent('repo-line','3')");
  await assert.rejects(run("runEvent('repo-trace')"),/勾选/);
  await run("runEvent('repo-loaded')");
  await run("runEvent('repo-trace')");
  assert.equal(run('repo.path'),'stage.py');
  await run("runEvent('study-entry')");
  assert.equal(run('repo.path'),'main.py');
  assert.equal(run('result.snapshot.anchor'),undefined);
  await run("runEvent('repo-file','README.md')");
  await run("runEvent('repo-only')");
  await assert.rejects(run("runEvent('study-entry')"),/只勾选了文档/);
  assert.equal(sent.length,0);
});

test('Uncertain branches offer an editable assumption without sending a model request',async t=>{
  const {run,get,sent,uiEvents}=await projectUI(t,{'main.py':'if flag:\n    print(4)\nelse:\n    print(0)'});
  await run("runEvent('repo-trace')");
  await run("runEvent('study-next')");
  assert.match(get('#content').innerHTML,/假设条件不成立/);
  const field=get('#traceScenario');
  field.id='traceScenario';field.value='初次使用。';
  uiEvents.input({target:field});
  await run("runEvent('study-assume','yes')");
  assert.match(field.value,/初次使用。.*main\.py 第 1 行的条件成立/);
  await run("runEvent('study-assume','no')");
  assert.match(field.value,/条件不成立/);
  assert(!field.value.includes('条件成立'));
  assert.equal(run('result.scenario'),field.value);
  assert.equal(sent.length,0);
});

async function createUISkill({get,run},name,prompt){
  await run("runEvent('skill-add')");
  assert.match(get('#dialog').innerHTML,/id="skillPrompt"/);
  get('#skillName').value=name;
  get('#skillPrompt').value=prompt;
  await run("runEvent('skill-save')");
  assert.equal(get('#dialog').open,false);
  const buttons=[...get('#content').innerHTML.matchAll(/data-act="skill-use" data-id="([a-f0-9-]+)"/g)];
  assert(buttons.length);
  return buttons.at(-1)[1];
}

test('Saved skills use checked GitHub sources and history retains the original instructions after edits and deletion',async t=>{
  const ui=await projectUI(t,project);
  const {get,run,requests,sent}=ui,home=get('#content');
  await createUISkill(ui,'另一个技能','UNRELATED_PRIVATE_INSTRUCTIONS');
  const name='审阅 <源码>',prompt='逐步说明选中的代码。\n列出变量之间的关系。';
  const id=await createUISkill(ui,name,prompt);
  assert.match(home.innerHTML,/审阅 &lt;源码&gt;/);
  assert.doesNotMatch(home.innerHTML,/<源码>|逐步说明选中的代码|UNRELATED_PRIVATE_INSTRUCTIONS/);
  assert.equal(sent.length,0);
  await run("runEvent('repo-file','stage.py')");
  await run("runEvent('repo-only')");
  await run(`runEvent('skill-use','${id}')`);
  const record=run('result.id');
  assert(record);
  assert.equal(run('result.action'),'custom');
  assert.match(home.innerHTML,/审阅 &lt;源码&gt;/);
  assert.doesNotMatch(home.innerHTML,/<源码>|<img src=x>/);
  const task=requests.find(([url])=>url==='/api/run')[1];
  assert.deepEqual(task.skill,{id,name,prompt});
  assert.deepEqual(JSON.parse(task.source).parts.map(p=>p.path),['stage.py']);
  assert(sent[0][0].content.includes(prompt));
  assert.match(sent[0][0].content,/\[\[F1:4\]\]/);
  assert.match(sent[0][1].content,/F1 "stage\.py".*1–4[\s\S]+3 \|     return scale\(x\+5\)/);
  assert.match(run('outputText()'),/stage\.py#L2/);

  await run("runEvent('back')");
  await run(`runEvent('skill-edit','${id}')`);
  assert.equal(get('#skillName').value,name);
  assert.equal(get('#skillPrompt').value,prompt);
  get('#skillName').value='改名后';
  get('#skillPrompt').value='NEW_INSTRUCTIONS';
  await run("runEvent('skill-save')");
  assert.match(home.innerHTML,/改名后/);
  await run(`runEvent('skill-edit','${id}')`);
  assert.equal(get('#skillPrompt').value,'NEW_INSTRUCTIONS');
  await run("runEvent('skill-delete')");
  await run("runEvent('skill-cancel-delete')");
  assert(!requests.some(([url])=>url==='/api/skill-delete'));
  await run("runEvent('skill-delete')");
  await run("runEvent('skill-confirm-delete')");
  assert.deepEqual(requests.find(([url])=>url==='/api/skill-delete')[1],{id});
  assert.doesNotMatch(home.innerHTML,/改名后/);
  assert.match(home.innerHTML,/另一个技能/);

  await run("runEvent('history')");
  assert.match(get('#list').innerHTML,/审阅 &lt;源码&gt;/);
  assert.doesNotMatch(get('#list').innerHTML,/逐步说明选中的代码|改名后/);
  await run(`runEvent('record','${record}')`);
  assert.equal(run('result.skill.prompt'),prompt);
  get('#ask').value='这个参数如何传递？';
  await run("runEvent('ask')");
  assert.equal(sent[1].at(-1).content,get('#ask').value);
  await run("runEvent('retry')");
  assert.equal(sent.length,3);
  for(const [system,material] of sent){
    assert(system.content.includes(prompt));
    assert.equal(material.content,sent[0][1].content);
  }
  assert.doesNotMatch(JSON.stringify(sent),/UNRELATED_PRIVATE_INSTRUCTIONS|NEW_INSTRUCTIONS|MISLEADING_DOC|notes\.txt|main\.py|core\.py/);
  for(const [,body] of requests.filter(([url])=>url==='/api/run')){
    assert.deepEqual(body.skill,task.skill);
    assert(!('skills' in body));
  }
});

test('A TXT file skill sees only the edited file, and switching to a built-in action drops skill settings',async t=>{
  const ui=await projectUI(t,project);
  const {get,run,uiEvents,requests,sent}=ui;
  await run("importFile(new File(['OLD_DRAFT'],'draft.txt'))");
  const source='课程笔记\n整理第二节中的三个概念。';
  uiEvents.input({target:{id:'original',value:source}});
  const id=await createUISkill(ui,'对照表','请按术语生成表格。');
  await run(`runEvent('skill-use','${id}')`);
  assert.equal(run('result.kind'),'file');
  assert.match(get('#content').innerHTML,/对照表/);
  assert.match(sent[0][0].content,/请按术语生成表格/);
  assert(sent[0][1].content.includes(JSON.stringify(source)));
  assert.doesNotMatch(JSON.stringify(sent[0]),/stage\.py|main\.py|MISLEADING_DOC|OLD_DRAFT/);
  await run("runEvent('other','summary')");
  assert.equal(run('result.action'),'summary');
  assert.equal(sent.length,2);
  assert.doesNotMatch(sent[1][0].content,/请按术语生成表格/);
  const tasks=requests.filter(([url])=>url==='/api/run').map(([,body])=>body);
  assert.equal(tasks[0].skill.id,id);
  assert(!('skill' in tasks[1]));
});

test('Offline lesson links to source pages, switches study modes and keeps the answer key closed',async()=>{
  const {run,get}=renderer(),page=get('#content');
  await run("runEvent('deck-example')");
  assert.match(page.innerHTML,/预制课件示例/);
  await run("runEvent('execute','slides')");
  assert.doesNotMatch(page.innerHTML,/data-act="edit"/);
  assert.match(page.innerHTML,/class="pageRef" data-act="deck-jump" data-id="3"/);
  assert.equal((page.innerHTML.match(/data-id="slides"/g)||[]).length,1);
  await run("runEvent('deck-jump','3')");
  assert.match(get('#deckReaderPage').innerHTML,/如何移动边界/);
  await run("runEvent('deck-jump','87')");
  assert.equal(run('result.slideView.current'),3);
  assert.match(run("outputText()"),/〔第 3 页〕/);
  assert.doesNotMatch(run("outputText()"),/\[\[P/);
  await run("runEvent('deck-run','review')");
  assert.match(page.innerHTML,/考前必会/);
  await run("runEvent('deck-run','quiz')");
  assert.match(page.innerHTML,/先独立作答.*<details class="quizKey"><summary>查看参考答案与解析<\/summary>/s);
  await run("runEvent('other','slides')");
  assert.equal(run("result.study"),'summary');
  assert.doesNotMatch(page.innerHTML,/class="quizKey"/);
});

test('Slide ranges retain the original indices and only selected text goes to the model and history',async t=>{
  const ui=await projectUI(t,project);
  const {run,get,uiEvents,requests,sent}=ui;
  await run("runEvent('mode','file')");
  await run("selectedFile=Deck.create('课堂笔记.pptx',{pages:['OMIT_1','概念 A','OMIT_3','计算 B'],notes:['','NOTE_A','OMIT_NOTE','NOTE_B']});home()");
  const skill=await createUISkill(ui,'知识点卡片','MAKE_CARDS');
  uiEvents.input({target:{id:'deckRange',value:'4，2-2, 4'}});
  await run("runEvent('execute','slides')");
  const summary=requests.find(([path])=>path==='/api/run')[1];
  assert.equal(summary.source,'〔第 2 页〕\n概念 A\n\n〔第 4 页〕\n计算 B');
  assert.equal(summary.study,'summary');
  assert(!('deck' in summary));
  assert.doesNotMatch(JSON.stringify([summary,sent]),/OMIT|NOTE_|MAKE_CARDS/);
  const record=run("result.id");
  assert(record);
  await run("runEvent('back')");
  await uiEvents.change({target:{id:'deckNotes',checked:true}});
  await run("runEvent('skill-use','"+skill+"')");
  assert.equal(sent.length,2);
  assert.match(sent[1][0].content,/MAKE_CARDS/);
  assert.match(sent[1][1].content,/NOTE_A.*NOTE_B/s);
  assert.doesNotMatch(JSON.stringify(sent[1]),/OMIT/);
  await run("runEvent('record','"+record+"')");
  assert.equal(run('result.slideView.indices.join()'),'2,4');
  assert.doesNotMatch(run('result.source'),/OMIT|NOTE_/);
  await run("runEvent('deck-next')");
  assert.match(get('#deckReaderPage').innerHTML,/计算 B/);
  const link=run("Deck.answer('[[P3]] [[P4]]',result,true)");
  assert.match(link,/页码超出选段/);
  assert.doesNotMatch(link,/data-id="3"/);
  assert.match(link,/data-id="4"/);
});

test('Invalid, empty or oversized selections block requests until the range is corrected',async()=>{
  const {run,get,uiEvents}=renderer();
  await run("importFile(new File(['legacy'], '课件.ppt'))");
  assert.match(get('#content').innerHTML,/另存为 .pptx/);
  await run("selectedFile=Deck.create('讲义.pdf',{pages:['','x'.repeat(60000),'<img src=x>\\n\\n〔第 4 页〕\\n内容']});home()");
  assert.match(get('#content').innerHTML,/请缩小页码范围/);
  assert.match(get('#content').innerHTML,/用普通文档方式总结/);
  for(const value of ['1','2','4','2-1','3,','0','1.2']){
    uiEvents.input({target:{id:'deckRange',value}});
    await run("runEvent('execute','slides')");
    assert.match(get('#deckInfo').innerHTML,/deckError/);
    assert.equal(run('page'),'home');
    assert(!get('#dialog').open);
  }
  uiEvents.input({target:{id:'deckRange',value:'1, 3'}});
  assert.doesNotMatch(get('#deckInfo').innerHTML,/deckError/);
  assert.match(get('#deckInfo').innerHTML,/1 页未提取到文字/);
  await run("runEvent('deck-next')");
  assert.match(get('#deckHomePage').innerHTML,/&lt;img/);
  assert.equal(run("Deck.restore(selectedFile).indices.join()"),'1,3');
  await run("importFile(new File(['普通文件'], '文件.txt'))");
  assert.match(get('#content').innerHTML,/data-id="summary"/);
  assert.doesNotMatch(get('#content').innerHTML,/data-id="slides"/);
});

test('Select image pages independently, reject images outside the range and limit attachments to six',async()=>{
  const {get,run,uiEvents}=renderer();
  const range=(id,value)=>uiEvents.input({target:{id,value}});
  const attach=checked=>uiEvents.change({target:{id:'deckImages',checked}});
  await run("selectedFile=Deck.create('插图.pptx',{pages:Array.from({length:40},(_,i)=>'第'+(i+1)+'张'),view:{kind:'pptx'}});home()");
  assert.match(get('#content').innerHTML,/给 AI 附上原图/);
  assert.equal(run('selectedFile.imagePages.length'),0);
  await attach(true);
  assert.match(get('#deckInfo').innerHTML,/最多附 6/);
  range('deckImageRange','8, 17, 29');
  assert.equal(run('selectedFile.imagePages.join()'),'8,17,29');
  assert.match(run('selectedFile.source'),/第40张/);
  range('deckRange','1-21');
  assert.match(get('#deckInfo').innerHTML,/需在处理范围内/);
  assert.equal(run('selectedFile.imagePages.length'),0);
  range('deckImageRange','2-4');
  assert.equal(run('selectedFile.imagePages.join()'),'2,3,4');
  await attach(false);
  assert.equal(run('selectedFile.imagePages.length'),0);
  assert.doesNotMatch(run("JSON.stringify(asDocument(selectedFile))"),/view|deck|imagePages|imageRange/);
});

test('Original slides are navigable and visual explanations stay tied to the requested page',async()=>{
  const {run,get}=renderer();
  await run("runEvent('deck-example')");
  await run("runEvent('deck-next')");
  await run("runEvent('deck-visual')");
  assert.equal(run('result.study'),'visual');
  assert.equal(run('result.slideView.current'),2);
  assert.equal(run('result.turns[0].answer===Lesson.visual(2)'),true);
  assert.match(get('#content').innerHTML,/class="projected"/);
  assert.match(get('#content').innerHTML,/data-thumbnail="2"/);
  await run("runEvent('deck-text')");
  assert.doesNotMatch(get('#deckReaderPage').innerHTML,/class="projected"/);
  await run("runEvent('deck-original')");
  assert.match(get('#deckReaderPage').innerHTML,/class="projected"/);
  await run("runEvent('deck-jump','3')");
  await run("runEvent('deck-visual')");
  assert.equal(run('result.slideView.current'),3);
  assert.equal(run('result.turns[0].answer===Lesson.visual(3)'),true);
  await run("runEvent('other','slides')");
  assert.match(get('#content').innerHTML,/<math\b/);
  assert.match(get('#content').innerHTML,/<table\b/);
  assert.doesNotMatch(run('outputText()'),/<math|<table/);
  assert.equal(run('result.imagePages.length'),0);
});

test('Only requested pages are rasterized for attachments, failed rendering never falls back to silent text-only',async()=>{
  const {run}=renderer();
  await run("globalThis.seen=[];globalThis.view={get:async n=>{seen.push(n);return {toDataURL:()=>'data:image/jpeg;base64,TEST'+n}}}");
  await run("SlideViewer.attachments(view,[2,5],new AbortController().signal)");
  assert.equal(run("seen.join()"),'2,5');
  await assert.rejects(run("SlideViewer.attachments(view,[1,2,3,4,5,6,7],new AbortController().signal)"),/1 到 6/);
  await assert.rejects(run("SlideViewer.attachments({get:()=>{throw Error('image unavailable')}},[1],new AbortController().signal)"),/image unavailable/);
  await assert.rejects(run("let ac=new AbortController();ac.abort();SlideViewer.attachments(view,[1],ac.signal)"),/abort/i);
  assert.equal(run("seen.join()"),'2,5');
});

test('Changing locale preserves drafts and output language, including in history and in slide examples',async()=>{
  const {context,get,run,uiEvents}=renderer(),page=get('#content');
  const change=value=>uiEvents.change({target:{id:'uiLanguage',value}});
  await run("importFile(new File(['笔记'],'稿件.txt'))");
  uiEvents.input({target:{id:'original',value:'研究草稿 <tag>'}});
  await change('en');
  assert.equal(context.document.documentElement.lang,'en');
  assert.match(get('#homeNav').innerHTML,/Workspace/);
  assert.match(get('#model').innerHTML,/Offline preview/);
  assert.match(page.innerHTML,/研究草稿 &lt;tag&gt;/);
  assert.match(page.innerHTML,/Answer language/);
  assert.equal(run('prefs.language'),'简体中文');
  await run("runEvent('example')");
  await run("runEvent('execute','explain')");
  assert.match(run('result.turns[0].answer'),/^## Why .*\nIn a sorted/);
  await run("runEvent('home')");
  await run("runEvent('deck-example')");
  await run("runEvent('execute','slides')");
  await run("runEvent('deck-jump','3')");
  await run("runEvent('deck-text')");
  await change('zh-CN');
  assert.equal(run('result.slideView.current'),3);
  assert.equal(run('result.slideView.textMode'),true);
  assert.equal(run('result.turns[0].answer'),run('Lesson.samples.summary'));
  await run("runEvent('history')");
  get('#search').value='résumé';
  await change('en');
  assert.equal(get('#search').value,'résumé');
  assert.match(page.innerHTML,/Search history/);
});
test('Reading preferences expose four sizes and three weights and reset without changing locale or theme',async()=>{
  const {run,get,context}=renderer(),data=context.document.documentElement.dataset;
  await run("switchInterface('en')");
  await run("runEvent('theme')");
  await run("runEvent('type-settings')");
  const panel=get('#dialog');
  assert.match(panel.innerHTML,/Reading preferences/);
  assert.equal(panel.innerHTML.match(/data-act="type-size"/g).length,4);
  assert.equal(panel.innerHTML.match(/data-act="type-weight"/g).length,3);
  await run("runEvent('type-size','21')");
  await run("runEvent('type-weight','600')");
  await run("runEvent('type-size','100')");
  assert.equal(data.fontSize,'21');
  assert.equal(data.fontWeight,'600');
  await run("runEvent('type-reset')");
  assert.equal(data.fontSize,'17');
  assert.equal(data.fontWeight,'500');
  assert.equal(run('prefs.theme'),'dark');
  assert.equal(run('prefs.uiLanguage'),'en');
});
test('Local server stores only valid display preferences. Repainting an answer does not resubmit material',async t=>{
  const {run,get,sent,uiEvents}=await projectUI(t,project);
  await run("runEvent('execute','explain')");
  const answer=run('result.turns[0].answer');
  get('#ask').value='What happens next?';
  await uiEvents.change({target:{id:'uiLanguage',value:'en'}});
  await run("runEvent('type-settings')");
  await run("runEvent('type-size','19')");
  await run("runEvent('type-weight','400')");
  await run("runEvent('close')");
  await run("api('preferences',{fontSize:-1,fontWeight:'bold',uiLanguage:'invalid'})");
  const {prefs}=await run("api('init')");
  assert.equal(prefs.uiLanguage,'en');
  assert.equal(prefs.language,'简体中文');
  assert.equal(prefs.fontSize,19);
  assert.equal(prefs.fontWeight,400);
  assert.match(get('#homeNav').innerHTML,/Workspace/);
  assert.equal(get('#ask').value,'What happens next?');
  assert.equal(run('result.turns[0].answer'),answer);
  assert.equal(sent.length,1);
  const response=await fetch(run("location.origin")+'/auth/complete').then(res=>res.text());
  assert.match(response,/Sign-in complete/);
  assert.doesNotMatch(response,/\p{Script=Han}/u);
});

test('Both preview links open an offline reader, and only known demos are accepted',async()=>{
  for(const [demo,action,ref] of [['lecture','slides','pageRef'],['project','explain','srcRef']]){
    const {run,get,ready}=renderer('?demo='+demo+'&lang=en');
    await ready;
    assert.equal(run('page'),'reader');
    assert.equal(run('result.action'),action);
    assert(run('result.sample'));
    assert.match(get('#content').innerHTML,new RegExp(ref));
    assert.match(get('#content').innerHTML,/built-in answers/);
  }
  const {run,get,ready}=renderer('?demo=unknown');
  await ready;
  assert.equal(run('page'),'home');
  for(const mode of ['github','file']){
    await run("runEvent('mode','"+mode+"')");
    for(const act of ['deck-example','project-example'])assert(get('#content').innerHTML.includes('data-act="'+act+'"'));
  }
});

test('Tickets example never invokes a configured model or GitHub and preserves the user’s material',async t=>{
  const {run,get,uiEvents,requests,upstream,sent}=await projectUI(t,project),page=get('#content');
  await run("runEvent('project-example')");
  assert(!run('repo.sample'));
  await run("runEvent('repo-reset')");
  await run("importFile(new File(['keep me'], 'notes.txt'))");
  await run("runEvent('mode','github')");
  uiEvents.input({target:{id:'github',value:'https://github.com/demo/input'}});
  requests.length=0;upstream.length=0;
  await run("runEvent('project-example')");
  assert.match(page.innerHTML,/不.*消耗额度/);
  await run("runEvent('execute','explain')");
  assert.match(page.innerHTML,/未调用 AI/);
  assert.match(run('outputText()'),/20 × 4 = 80/);
  await run("runEvent('repo-jump','3:2:4')");
  await run("runEvent('repo-lines')");
  assert.match(run('outputText()'),/团体单价/);
  assert.doesNotMatch(run('outputText()'),/main.py/);
  await run("runEvent('back')");
  await run("runEvent('other','route')");
  assert.equal(run('result.guide.steps.length'),3);
  await run("runEvent('study-next')");
  assert.equal(run('repo.path'),'checkout.py');
  await run("switchInterface('en')");
  assert.equal(run('result.guide.index'),1);
  assert.match(page.innerHTML,/What is still missing/);
  await run("runEvent('study-mode','trace')");
  assert.equal(run('result.guide.steps.length'),12);
  await run("runEvent('study-step','11')");
  assert.match(page.innerHTML,/80/);
  assert.doesNotMatch(page.innerHTML,/data-act="study-simulate"/);
  await run("runEvent('other','map')");
  assert.equal(run('result.view'),'logic');
  await run("runEvent('study-view','files')");
  assert.equal(run('result.view'),'files');
  await run("runEvent('own')");
  assert.equal(run('address'),'https://github.com/demo/input');
  await run("runEvent('mode','file')");
  assert.equal(run('pickSource().source'),'keep me');
  assert.deepEqual(requests.map(([path])=>path),['/api/preferences']);
  assert.equal(sent.length,0);
  assert.equal(upstream.length,0);
});
