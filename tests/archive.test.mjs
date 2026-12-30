import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crc32,deflateRawSync} from 'node:zlib';
import {FriendlyError} from '../lib/state.mjs';
import {maxArchive,openArchive} from '../lib/archive.mjs';

import {githubClient} from '../lib/sources.mjs';
import {start} from '../lib/app.mjs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';

const sha='0123456789abcdef'.repeat(2)+'01234567';
function zip(items,comment=sha){
  const locals=[],central=[];
  let offset=0;
  for(const {name,text='',method=0,mode=0,flags=0,crc,size,extra=Buffer.alloc(0),suffix=''} of items){
    const raw=Buffer.from(name),data=Buffer.from(text);
    const stored=Buffer.concat([method===8?deflateRawSync(data):data,Buffer.from(suffix)]);
    const lh=Buffer.alloc(30),cd=Buffer.alloc(46),descriptor=Buffer.alloc(flags&8?16:0);
    cd.writeUInt32LE(0x02014b50);cd.writeUInt16LE(20,6);
    cd.writeUInt16LE(flags,8);cd.writeUInt16LE(method,10);
    cd.writeUInt32LE(crc??crc32(data),16);cd.writeUInt32LE(stored.length,20);cd.writeUInt32LE(size??data.length,24);
    cd.writeUInt16LE(raw.length,28);cd.writeUInt16LE(extra.length,30);
    cd.writeUInt16LE(mode,40);cd.writeUInt32LE(offset,42);
    lh.writeUInt32LE(0x04034b50);cd.copy(lh,4,6,32);
    if(flags&8){
      descriptor.writeUInt32LE(0x08074b50);lh.copy(descriptor,4,14,26);lh.fill(0,14,26);
    }
    locals.push(lh,raw,extra,stored,descriptor);central.push(cd,raw,extra);
    offset+=lh.length+raw.length+extra.length+stored.length+descriptor.length;
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(items.length,8);end.writeUInt16LE(items.length,10);
  end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);end.writeUInt16LE(comment.length,20);
  return Buffer.concat([...locals,directory,end,Buffer.from(comment)]);
}
const file={name:'repo-HEAD/src/main.py',text:'print("你好")\r\n',mode:0o100755,method:8};

test('GitHub-style ZIP32 supports stored, deflated and streamed files with exact modes and contents',()=>{
  const archive=openArchive(zip([{name:'repo-HEAD/'},{name:'repo-HEAD/src/'},file,
    {name:'repo-HEAD/文档.txt',flags:0x808,text:'Read me'},{name:'repo-HEAD/empty',method:8}],sha.toUpperCase()));
  assert.equal(archive.revision,sha);
  assert.deepEqual(archive.tree,[
    {path:'src/main.py',size:Buffer.byteLength(file.text),mode:'100755',type:'blob'},
    {path:'文档.txt',size:7,mode:'100644',type:'blob'},
    {path:'empty',size:0,mode:'100644',type:'blob'}
  ]);
  assert.equal(archive.read('src/main.py'),file.text);
  assert.equal(archive.read('文档.txt'),'Read me');
  assert.equal(archive.read('empty'),'');
  for(const comment of ['','not a commit'])assert.equal(openArchive(zip([file],comment)).revision,'');
});

test('Oversized, symlink and special entries are never readable, even with DOS host metadata',()=>{
  const archive=openArchive(zip([file,{name:'repo-HEAD/link.py',mode:0o120777,text:'src/main.py'},
    {name:'repo-HEAD/fifo',mode:0o010644},{name:'repo-HEAD/big',text:'a'.repeat(350001),method:8}]));
  assert.deepEqual(archive.tree.map(e=>e.path),['src/main.py']);
  for(const path of ['link.py','fifo','big','repo-HEAD/src/main.py','src/../src/main.py','__proto__'])
    assert.throws(()=>archive.read(path),FriendlyError);
});

test('Ambiguous paths, alternate roots, encrypted data, unsupported methods and invalid headers fail closed',()=>{
  for(const name of ['a.py','/repo/x','../repo/x','repo-HEAD//x','repo-HEAD/../x','repo-HEAD/./x',
    'repo-HEAD/C:/x','repo-HEAD/a\\b','repo-HEAD/a\0b','other/y',file.name,'repo-HEAD/src',file.name+'/child',
    Buffer.from([0x78,0x2f,0xff])]){
    assert.throws(()=>openArchive(zip([file,{name}])),FriendlyError);
  }
  for(const changes of [{flags:1},{method:93},{extra:Buffer.from([1,0,0,0])},{extra:Buffer.from([1])}]){
    assert.throws(()=>openArchive(zip([{...file,...changes}])),FriendlyError);
  }
  const good=zip([file]),local=Buffer.from(good),header=Buffer.from(good),disk=Buffer.from(good);
  local[30]^=1;header.writeUInt32LE(0xffffffff,18);disk.writeUInt16LE(1,disk.length-22-sha.length+4);
  assert.equal(maxArchive,16*1024*1024);
  for(const data of [null,Buffer.alloc(0),Buffer.alloc(maxArchive+1),good.subarray(1),good.subarray(0,-1),local,header,disk])
    assert.throws(()=>openArchive(data),FriendlyError);
});

test('Lazy reads bound inflated bytes and verify full stream consumption, CRC and strict UTF-8',()=>{
  for(const changes of [{crc:0},{text:Buffer.from([0xff])},{text:'a'.repeat(500000),size:16},{suffix:'extra data'},{size:55}]){
    const archive=openArchive(zip([{...file,...changes},{name:'repo-HEAD/ok',text:'yes'}]));
    assert.equal(archive.read('ok'),'yes');
    assert.throws(()=>archive.read('src/main.py'),FriendlyError);
  }
});

const url='https://github.com/demo/hello';
const repoZip=zip([
  {name:'hello-HEAD/README.md',text:'# Hello'},
  {name:'hello-HEAD/pyproject.toml',text:'[project.scripts]\nhello = "hello.runner:main"'},
  {name:'hello-HEAD/main.py',text:'# unrelated'},
  {name:'hello-HEAD/src/hello/runner.py',text:'from . import work\ndef main(): return work.run()',method:8},
  {name:'hello-HEAD/src/hello/work.py',text:'def run(): return 7',method:8},
  {name:'hello-HEAD/src/notes.txt',text:'manual'},
  {name:'hello-HEAD/.env',text:'secret'},
  {name:'hello-HEAD/credentials.json',text:'secret'},
  {name:'hello-HEAD/secret.key',text:'secret'},
  {name:'hello-HEAD/helper.js',text:'-----BEGIN PRIVATE KEY-----'},
  {name:'hello-HEAD/link.py',mode:0o120777,text:'src/hello/runner.py'}
]);

test('One public ZIP replaces all GitHub REST calls, including extra reads, with the usual source filters',async()=>{
  const requests=[];
  const github=githubClient(async(address,opts)=>{
    requests.push(address);
    assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');
    return new Response(repoZip);
  });
  const r=await github.repository(url+'.git');
  assert.equal(r.revision,sha);assert.equal(r.defaultPath,'src/hello/runner.py');
  assert.equal(r.readme,'# Hello');assert(r.archiveId);
  assert.equal(r.documents.length,3);
  assert.doesNotMatch(JSON.stringify(r),/secret|credentials\.json|\.env|PRIVATE KEY|link\.py/);
  const more=path=>github.file(url,path,undefined,sha,r.archiveId);
  assert.equal((await more('src/notes.txt')).content,'manual');
  for(const name of ['credentials.json','../main.py','helper.js','link.py'])await assert.rejects(more(name));
  await assert.rejects(github.file(url,'main.py',undefined,sha,'missing'),/重新导入/);
  await assert.rejects(github.file(url,'main.py',undefined,'a'.repeat(40),r.archiveId),/重新导入/);
  assert.deepEqual(requests,['https://codeload.github.com/demo/hello/zip/HEAD']);
});

test('ZIP without Git revision stays local, cannot overwrite an online copy, and old handles expire safely',async()=>{
  let calls=0;
  const github=githubClient(async()=>{calls++;return new Response(repoZip);});
  const original=await github.repository(url);
  const local=await github.localArchive(zip([{name:'repo/src/notes.txt',text:'offline'}],''),'../我的项目.zip');
  assert.equal(local.name,'我的项目.zip');assert(local.local);assert.equal(local.readme,'');
  assert.equal(local.revision,'');
  assert.equal((await github.file('','src/notes.txt',undefined,'',local.archiveId)).content,'offline');
  assert.equal((await github.file(url,'src/notes.txt',undefined,sha,original.archiveId)).content,'manual');
  for(let i=0;i<3;i++)await github.localArchive(repoZip,'local.zip');
  await assert.rejects(github.file('','src/notes.txt',undefined,'',local.archiveId),/重新导入/);
  assert.equal(calls,1);
});

test('A large or unsupported ZIP falls back once to a bounded API lookup, with no requests during cooldown',async()=>{
  for(const response of [()=>new Response('not a zip'),
    ()=>new Response(null,{headers:{'content-length':maxArchive+1}}),
    ()=>new Response(new ReadableStream({start(s){s.enqueue(new Uint8Array(maxArchive));s.enqueue(new Uint8Array(1));s.close();}}))]){
    let apiCalls=0;
    const github=githubClient(async address=>{
      if(address.startsWith('https://codeload.github.com/'))return response();
      apiCalls++;return new Response('sensitive',{status:403,headers:{'x-ratelimit-remaining':'0','retry-after':'108'}});
    });
    await assert.rejects(github.repository(url),e=>e.limited&&/108 秒/.test(e.message)&&!e.message.includes('sensitive'));
    await assert.rejects(github.repository(url),e=>e.limited);
    assert.equal(apiCalls,1);
    const local=await github.localArchive(repoZip,'local.zip');
    assert.equal(local.defaultPath,'src/hello/runner.py');
  }
});

test('Genuine codeload denial, throttling, cancellation or missing repo cannot trigger a retry storm',async()=>{
  for(const status of [403,404,429,'abort']){
    const controller=new AbortController();
    let calls=0;
    const github=githubClient(async()=>{
      calls++;
      if(status==='abort'){controller.abort();controller.signal.throwIfAborted();}
      return new Response('Forbidden',{status});
    });
    await assert.rejects(github.repository(url,controller.signal),e=>status==='abort'?e.name==='AbortError':status===429?e.limited:e.denied);
    if(status===429)await assert.rejects(github.repository(url),e=>e.limited);
    assert.equal(calls,1);
  }
});

test('The session-protected ZIP endpoint reads local source without a GitHub address or outbound traffic',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'folio-zip-test-'));
  let calls=0;
  const app=await start({dir,http:async()=>{calls++;throw Error('unexpected network');}});
  t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true});});
  const headers={'Content-Type':'application/zip',origin:app.origin,
    'X-Folio-Session':new URL(app.url).hash.slice(1),'X-Folio-Name':encodeURIComponent('中文项目.zip')};
  const send=(body,extra={})=>fetch(app.origin+'/api/repository-zip',{method:'POST',headers:{...headers,...extra},body});
  assert.equal((await send(repoZip,{origin:'https://invalid.invalid'})).status,403);
  assert.equal((await send(repoZip,{'X-Folio-Session':''})).status,403);
  assert.equal((await send(repoZip,{'Content-Type':'application/json'})).status,403);
  assert.equal((await send('bad zip')).status,400);
  const r=await (await send(repoZip)).json();
  assert.equal(r.name,'中文项目.zip');assert(r.local);
  const file=await fetch(app.origin+'/api/file',{method:'POST',headers:{...headers,'Content-Type':'application/json'},
    body:JSON.stringify({path:'src/notes.txt',archiveId:r.archiveId,revision:r.revision})});
  assert.equal((await file.json()).content,'manual');
  assert(!readdirSync(dir).some(f=>f.endsWith('.zip')||f.endsWith('.py')));
  assert.equal(calls,0);
});
