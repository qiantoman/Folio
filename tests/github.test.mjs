import {test} from 'node:test';
import assert from 'node:assert/strict';
import {githubClient,isSource} from '../lib/sources.mjs';

const repo='github.com/example/reader';
const base='https://api.github.com/repos/example/reader/git/';
const revision='a'.repeat(40);
const distractions=Object.fromEntries(Array.from({length:25},(_,i)=>['src/misc'+i+'.js','// unrelated '+i]));
function fixture(files,{extra=[],truncated=false,serve}={}){
  const entries=Object.entries(files).map(([path,body],i)=>({path,mode:'100644',type:'blob',
    size:Buffer.byteLength(body),sha:(i+1).toString(16).padStart(40,'0'),url:'https://untrusted.invalid/ignored'}));
  const paths=[],touches=[];
  const http=async(url,options)=>{
    // Exercise the selective API path when a source bundle is unavailable.
    if(url==='https://codeload.github.com/example/reader/zip/HEAD')return new Response(null,{status:503});
    touches.push(url);
    assert.equal(options.redirect,'error');
    assert.equal(options.signal.aborted,false);
    if(url===base+'trees/HEAD?recursive=1'||url===base+'trees/'+revision+'?recursive=1'){
      return Response.json({tree:[...entries,...extra],sha:revision,truncated});
    }
    const item=entries.find(e=>url===base+'blobs/'+e.sha);
    assert(item,'unexpected URL '+url);
    assert.equal(options.headers.Accept,'application/vnd.github.raw+json');
    paths.push(item.path);
    return serve?.(item.path)||new Response(files[item.path]);
  };
  return {client:githubClient(http),paths,touches,http};
}

test('Small public project yields complete, unmodified implementation bodies, not only README or a tree',async()=>{
  const files={'README.md':'# A short blurb','src/main.cpp':'#include "stack.h"\nint main(){run();}\n',
    'include/stack.h':'void run();\n','src/stack.cpp':'void run(){ /* actual behavior */ }\r\n','notes.txt':'not automatically selected'};
  const {client,paths,touches}=fixture(files,{extra:[{path:'linked.cpp',mode:'120000',type:'blob',size:3}]});
  const data=await client.repository(repo);
  assert.equal(data.revision,revision);assert.equal(data.readmePath,'README.md');assert.equal(data.readme,files['README.md']);
  assert.equal(data.defaultPath,'src/main.cpp');assert.equal(data.documents.length,3);
  assert.deepEqual(data.documents.map(e=>e.path),['src/main.cpp','include/stack.h','src/stack.cpp']);
  for(const entry of data.documents)assert.equal(entry.content,files[entry.path]);
  assert(!data.files.includes('linked.cpp'));assert(!paths.includes('notes.txt'));
  assert.deepEqual(data.warnings,[]);
  const opened=await client.file(repo,'notes.txt',undefined,revision);
  assert.equal(opened.content,files['notes.txt']);
  const count=touches.length;
  await client.file(repo,'src/main.cpp',undefined,revision);
  await assert.rejects(client.file(repo,'linked.cpp',undefined,revision));
  await assert.rejects(client.file(repo,'notes.txt',undefined,'../bad'));
  assert.equal(touches.length,count);
  const other=githubClient(fixture(files).http);
  assert.deepEqual(await other.file(repo,'notes.txt',undefined,revision),opened);
});

test('JS package entry and transitive local imports beat unrelated paths, handle cycles, and stay bounded',async()=>{
  const files={...distractions,'README.md':'see https://bad.invalid/file.ts','package.json':'{"bin":{"launch":"./tools/launch.ts"}}',
    'tools/launch.ts':"import {parse} from '../src/parser.js'; import('https://bad.invalid/evil.js');",
    'src/parser.ts':"const lib=require('./support');",'src/support/index.ts':"export * from '../parser.js';",
    'src/main.ts':'// not the package entry'};
  const {client,touches,paths}=fixture(files);
  const data=await client.repository(repo);
  assert.equal(data.defaultPath,'tools/launch.ts');
  assert.equal(data.documents[1].path,'src/parser.ts');
  assert(data.documents.slice(0,4).some(entry=>entry.path==='src/support/index.ts'));
  assert.equal(data.documents.length,12);assert.equal(touches.length,15);
  assert(touches.every(url=>url.startsWith(base)));
  assert.equal(new Set(paths).size,paths.length);assert(data.warnings.length>0);
  await client.repository(repo);
  assert.equal(touches.length,16,'a new HEAD lookup is needed, but immutable file contents can be reused');
});

test('Python console script resolves src layout, relative imports and nested implementations',async()=>{
  const files={...distractions,'pyproject.toml':'[project.scripts]\nmini = "minisweagent.run.mini:main"',
    'src/minisweagent/run/mini.py':'from ..agents.default import DefaultAgent\nfrom minisweagent.envs import shell\n',
    'src/minisweagent/agents/default.py':'from minisweagent.models.llm import generate\ndef step(): return generate()',
    'src/minisweagent/envs/shell.py':'def execute(s): return s',
    'src/minisweagent/models/llm.py':'def generate(): return "a"','main.py':'# unrelated'};
  const {client}=fixture(files);
  const data=await client.repository(repo);
  assert.equal(data.defaultPath,'src/minisweagent/run/mini.py');
  assert.deepEqual(data.documents.slice(0,4).map(d=>d.path),['src/minisweagent/run/mini.py',
    'src/minisweagent/agents/default.py','src/minisweagent/envs/shell.py','src/minisweagent/models/llm.py']);
});

test('Non-source, dependency, generated, hidden and sensitive files are not automatically read',async()=>{
  const excluded=['dist/file.js','target/build.rs','generated/make.go','secret.json','keys/private-key.ts',
    'password/credentials.json','a.min.js','node_modules/lib/file.ts','bin/../bad.c','lib/.private.js','vendor/other.c','a.pb.go'];
  for(const name of excluded)assert(!isSource(name),name);
  const files=Object.fromEntries(excluded.map(k=>[k,'sensitive']));
  const {client,paths}=fixture({...files,'docs/README.rst':'only docs','bad.js':'text\0data','empty.py':'  ',
    'hidden.ts':'-----BEGIN PRIVATE KEY-----\nprivate','large.c':'a'.repeat(350001),'doc.md':'not implementation'});
  const data=await client.repository(repo);
  assert.equal(data.readmePath,'docs/README.rst');
  assert.equal(data.documents.length,0);assert.equal(data.defaultPath,'');
  assert.match(data.warnings.join(' '),/暂未读到/);
  assert(paths.every(x=>['docs/README.rst','bad.js','empty.py','hidden.ts'].includes(x)));
  assert(!JSON.stringify(data).includes('PRIVATE KEY'));
});

test('Automatic character cap excludes entire files, allowing manual inspection in the same snapshot',async()=>{
  const files={'main.go':'a'.repeat(130000),'second.go':'b'.repeat(85000),'tiny.go':'example'};
  const {client}=fixture(files,{truncated:true});
  const data=await client.repository(repo);
  assert(data.partial);assert.match(data.warnings.join('\n'),/上限/);
  assert.deepEqual(data.documents.map(e=>e.path),['main.go','tiny.go']);
  assert.equal((await client.file(repo,'second.go',undefined,revision)).content,files['second.go']);
});

test('Quota stops new requests but retains valid sources; cancellation propagates without fake partial success',async()=>{
  const {client,paths}=fixture({ ...distractions,'main.py':'print(1)'},{serve:path=>path==='main.py'?null:new Response('limit',{status:429})});
  const data=await client.repository(repo);
  assert.equal(data.documents.length,1);assert.equal(data.documents[0].path,'main.py');
  assert(paths.length<=3);assert.match(data.warnings.join(' '),/次数受限/);
  const cancel=new AbortController();
  const abort=fixture({...distractions},{serve:()=>{cancel.abort();cancel.signal.throwIfAborted();}});
  await assert.rejects(abort.client.repository(repo,cancel.signal),e=>e.name==='AbortError');
  assert.equal(abort.paths.length,1);
});

test('A very large tree retains project metadata, README and entry points ahead of generated examples',async()=>{
  const many=Object.fromEntries(Array.from({length:1300},(_,i)=>['samples/demo'+i+'/main.js','// example']));
  const files={...many,'src/actual-handler.ts':'function run(){}','src/cli.ts':'// unrelated',
    'README.md':'short introduction','package.json':'{"main":"./src/actual-handler.ts"}'};
  const {client,touches}=fixture(files);
  const result=await client.repository(repo);
  assert.equal(result.files.length,1200);
  assert(result.partial);
  assert(result.files.includes('package.json'));assert(result.files.includes('README.md'));
  assert.equal(result.defaultPath,'src/actual-handler.ts');
  assert.equal(touches.length,15);
});

test('The API stops at the last successful response and does not retry or consume quota for README',async()=>{
  const {client,touches,paths}=fixture({'README.md':'intro','main.py':'ok','other.py':'later'},{
    serve:()=>new Response('ok',{headers:{'x-ratelimit-remaining':'0','x-ratelimit-reset':Math.floor(Date.now()/1000)+120}})
  });
  const data=await client.repository(repo);
  assert.deepEqual(paths,['main.py']);
  assert.match(data.warnings.join(' '),/本地时间/);
  assert.equal(data.documents[0].content,'ok');
  await assert.rejects(client.file(repo,'other.py',undefined,revision),e=>e.limited);
  assert.equal((await client.file(repo,'main.py',undefined,revision)).content,'ok');
  await assert.rejects(client.repository(repo),e=>e.limited);
  assert.equal(touches.length,2);
});

test('An access denial on a file is not reported as quota exhaustion and does not cause more requests',async()=>{
  const {client,paths}=fixture({'main.py':'ok',...distractions},{serve:()=>new Response('Forbidden',{status:403})});
  await assert.rejects(client.repository(repo),e=>e.denied&&/HTTP 403/.test(e.message));
  assert.equal(paths.length,1);
});
