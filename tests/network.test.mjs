import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createNetwork,parseProxy,route,macRequest,curlConfig} from '../lib/network.mjs';
import {start} from '../lib/app.mjs';

const settings=(body='')=>parseProxy('<dictionary> {\n'+body+'\n}');
const manual=settings(`  ExceptionsList : <array> {
    0 : *.local
    1 : *.example.com
    2 : 169.254/16
    3 : api.github.com
  }
  HTTPSEnable : 1
  HTTPSProxy : 127.0.0.1
  HTTPSPort : 8899
  __SCOPED__ : <dictionary> {
    en0 : <dictionary> {
      HTTPSProxy : should-be-ignored
      HTTPSPort : 1
    }
  }`);
const endpoints=['https://auth.openai.com/api/accounts/oauth/token','https://api.openai.com/v1/models',
  'https://api.openai.com/v1/responses','https://api.github.com/repos/test/test/readme'];
test('System proxy reader distinguishes a manual proxy, host exceptions, auto proxy, SOCKS and standard routing',()=>{
  assert.equal(manual.proxy,'http://127.0.0.1:8899');
  assert.equal(route(manual,'auth.openai.com').mode,'http');
  assert.equal(route(manual,'abc.example.com').mode,'except');
  assert.equal(route(manual,'example.com').mode,'http');
  assert.equal(route(manual,'api.github.com').mode,'except');
  assert.equal(route(manual,'anotherapi.github.com').mode,'http');
  assert.equal(settings('HTTPEnable : 1\nHTTPProxy : example.invalid').mode,'direct');
  assert.equal(parseProxy('<dictionary> {}').mode,'direct');
  assert.equal(settings('ProxyAutoConfigEnable : 1\nHTTPSEnable : 1').mode,'auto');
  assert.equal(settings('ProxyAutoDiscoveryEnable : 1').mode,'auto');
  assert.equal(settings('SOCKSEnable : 1\nSOCKSProxy : ::1\nSOCKSPort : 9999').proxy,'socks5h://[::1]:9999');
  assert.throws(()=>settings('HTTPSEnable : 1\nHTTPSProxy : user:pass@host\nHTTPSPort : 1'));
  assert.throws(()=>settings('HTTPSEnable : 1\nHTTPSProxy : host\nHTTPSPort : 65536'));
});
test('External destinations follow changes in system settings. Loopback uses its own transport.',async()=>{
  const requests=[],locals=[];
  let config=manual,reads=0;
  const net=createNetwork({platform:'darwin',read:async()=>{reads++;return config;},
    send:async(url,options,plan)=>{requests.push({url:url.href,options,plan});return Response.json({});},
    local:async url=>{locals.push(url.href);return Response.json({});}});
  for(const url of endpoints)await net.http(url);
  assert.deepEqual(requests.map(req=>req.plan.mode),['http','http','http','except']);
  assert(requests.every(req=>req.options.redirect==='error'&&req.options.credentials==='omit'));
  config=settings();
  await net.http(endpoints[1]);
  assert.equal(requests.at(-1).plan.mode,'direct');
  await net.http('http://127.0.0.1:11434/api/tags');
  assert.equal(reads,5);assert.equal(locals.length,1);
  for(const url of ['http://auth.openai.com/','https://api.github.com.attacker.invalid','https://secret@api.openai.com/',
    'http://127.0.0.1:11435/api/tags','https://127.0.0.1:11434'])await assert.rejects(net.http(url));
  assert.equal(reads,5);assert.equal(requests.length,5);
});
test('Automatic or broken proxy is not silently replaced with a direct connection. Electron delegates to Chromium.',async()=>{
  let calls=0;
  for(const read of [async()=>settings('ProxyAutoConfigEnable : 1'),async()=>{throw Error('private');}]){
    const net=createNetwork({platform:'darwin',read,send:async()=>calls++});
    const state=await net.describe();
    assert(state.blocked);assert(!state.label.includes('private'));
    await assert.rejects(net.http(endpoints[0]),/代理/);
  }
  assert.equal(calls,0);
  const system=createNetwork({platform:'darwin',desktop:async(url,opts)=>{
    assert.equal(url,endpoints[0]);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');calls++;
  }});
  await system.http(endpoints[0]);assert.equal(calls,1);
});
test('Network overview is local and does not expose proxy details or start a login',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'folio-net-'));
  let config=manual,calls=0;
  const network=createNetwork({platform:'darwin',read:async()=>config,send:async()=>calls++});
  const service=await start({dir,network,openExternal:()=>calls++});
  t.after(async()=>{await service.close();rmSync(dir,{recursive:true,force:true});});
  const {origin,url}=service;
  const call=name=>fetch(origin+'/api/'+name,{method:'POST',headers:{origin,'content-type':'application/json',
    'x-folio-session':new URL(url).hash.slice(1)},body:'{}'});
  const init=await (await call('init')).json();
  assert.match(init.network.label,/HTTPS/);assert.doesNotMatch(JSON.stringify(init),/8899|127\.0\.0\.1/);
  config=settings('ProxyAutoConfigEnable : 1');
  assert((await (await call('network')).json()).blocked);
  assert.equal((await call('login')).status,400);
  assert.equal(calls,0);
});
test('Request config preserves escaped form/JSON, blocks control characters and denies arbitrary destinations',()=>{
  const url=new URL(endpoints[0]);
  const req=curlConfig(url,{method:'POST',body:new URLSearchParams({q:'a&b c'}),headers:{Authorization:'Bearer mock'}},manual.proxy);
  assert.match(req,/data-raw = "q=a%26b\+c"/);assert.match(req,/content-type: application\/x-www-form-urlencoded/);
  assert.throws(()=>curlConfig(url,{method:'POST',body:'abc\nurl = "http://example.org"'}));
  assert.throws(()=>curlConfig(new URL('https://example.org'),{}));
  assert.throws(()=>curlConfig(url,{headers:{Cookie:'private'}}));
});

const zip='https://codeload.github.com/Owner-2/Repo_1.0/zip/';
test('Public archive requests only target HEAD or a lowercase commit, with no redirects or credentials',async()=>{
  const requests=[];
  const record=async(url,options)=>requests.push({url:String(url),options});
  const transports=[{platform:'linux',other:record},{desktop:record},
    {platform:'darwin',read:async()=>manual,send:record}];
  for(const ref of ['HEAD','a09f'.repeat(10)]){
    const url=zip+ref;
    const headers={Accept:'application/zip','User-Agent':'Folio-Desktop'};
    const config=curlConfig(new URL(url),{headers});
    assert.ok(config.includes('url = "'+url+'"'));
    assert.doesNotMatch(config,/data-raw|cookie|authorization/i);
    for(const transport of transports){
      await createNetwork(transport).http(url,{headers,credentials:'include',redirect:'follow'});
      const last=requests.at(-1);
      assert.equal(last.url,url);
      assert.equal(last.options.credentials,'omit');
      assert.equal(last.options.redirect,'error');
      assert.equal(new Headers(last.options.headers).get('accept'),'application/zip');
    }
  }
  assert.equal(requests.length,6);
});
test('Malformed archive URLs, other methods and sensitive headers never reach a transport',async()=>{
  let calls=0;
  const net=createNetwork({platform:'linux',other:()=>calls++});
  const url=zip+'HEAD';
  for(const invalid of [
    ...['head','main','HEAD/','HEAD?a=b','HEAD?','HEAD#fragment','HEAD#','HEAD%00','refs/heads/main',
      'a'.repeat(39),'a'.repeat(41),'A'.repeat(40),'g'.repeat(40)].map(ref=>zip+ref),
    url.replace('https:','http:'),url.replace('github.com','github.com.other.invalid'),
    url.replace('github.com','github.com:4433'),url.replace('codeload','user:secret@codeload'),
    url.replace('/zip/','/tar.gz/'),url.replace('/zip/','/ZIP/'),
    ...['','_bad','foo--bar','-bad','bad-','a'.repeat(40)].map(owner=>url.replace('Owner-2',owner)),
    ...['','.','..','x/y','bad%2Fname','x'.repeat(101)].map(repo=>url.replace('Repo_1.0',repo))
  ]){
    await assert.rejects(net.http(invalid));
    assert.throws(()=>curlConfig(new URL(invalid),{}));
  }
  await assert.rejects(net.http(zip+'../zip/HEAD'));
  for(const opts of [
    {method:'POST'},{method:'HEAD'},{method:'PUT'},{body:'unexpected'},
    ...['Cookie','Authorization','proxy-authorization','Host','x-api-key'].map(k=>({headers:{[k]:'private'}})),
    {headers:new Headers([['aUthORIzation','private']])}
  ]){
    await assert.rejects(net.http(url,opts));
    assert.throws(()=>curlConfig(new URL(url),opts));
  }
  assert.equal(calls,0);
});

// Only ever connect to the ephemeral HTTP server below. Substitute the test
// origin at the subprocess boundary. No external service or user data is needed.
test('System transfer streams data before completion, keeps secrets off arguments and stops on redirects',
  {skip:!existsSync('/usr/bin/curl'),timeout:10000}, async t=>{
  const records=[];
  let finish;
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c);
    records.push({body:Buffer.concat(chunks).toString(),auth:req.headers.authorization});
    if(req.url==='/redirect'){res.writeHead(302,{Location:'/must-not-follow'});res.end();return;}
    if(req.url==='/forbidden'){
      const body='{"error":"forbidden"}';
      res.writeHead(403,{'Content-Type':'application/json','x-request-id':'test-id','Content-Length':Buffer.byteLength(body),
        'Retry-After':'61','X-RateLimit-Reset':'1800000000','x-ratelimit-remaining':'0','Set-Cookie':'private','X-Extra':'ignore'});
      res.end(body);return;
    }
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    res.write('data: first\n\n');finish=()=>res.end('data: last\n\n');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>{server.closeAllConnections();server.close();});
  const launch=(exe,args,options)=>{
    assert.equal(args[0],'-q');assert(!JSON.stringify(args).includes('private'));
    assert(!JSON.stringify(options.env).includes('private'));
    const child=spawn(exe,args.map(x=>x==='=https'?'=http':x),options);
    const write=child.stdin.end.bind(child.stdin);
    child.stdin.end=(config,encoding)=>write(config.replace('https://api.openai.com','http://127.0.0.1:'+server.address().port),encoding);
    return child;
  };
  const call=(path,options={})=>macRequest(new URL('https://api.openai.com/'+path),options,{mode:'direct'},launch);
  const body=JSON.stringify({content:'private text 中文\n"quotes" \\ escaped',image:'a'.repeat(125000)});
  const res=await call('stream',{method:'POST',headers:{Authorization:'Bearer private','Content-Type':'application/json'},body});
  assert.equal(res.status,200);assert.equal(records[0].auth,'Bearer private');assert.equal(records[0].body,body);
  const stream=res.body.getReader();
  assert.equal(new TextDecoder().decode((await stream.read()).value),'data: first\n\n');
  finish();
  assert.equal(new TextDecoder().decode((await stream.read()).value),'data: last\n\n');
  assert((await stream.read()).done);
  const denied=await call('forbidden',{method:'POST',body:new URLSearchParams({q:'test + /'})});
  assert.equal(denied.status,403);assert.equal(denied.headers.get('x-request-id'),'test-id');
  assert.equal(denied.headers.get('retry-after'),'61');
  assert.equal(denied.headers.get('x-ratelimit-reset'),'1800000000');
  assert.equal(denied.headers.get('x-ratelimit-remaining'),'0');
  assert.equal(denied.headers.get('content-length'),String(Buffer.byteLength('{"error":"forbidden"}')));
  assert.equal(denied.headers.get('set-cookie'),null);
  assert.equal(denied.headers.get('x-extra'),null);
  assert.deepEqual(await denied.json(),{error:'forbidden'});assert.equal(records[1].body,'q=test+%2B+%2F');
  await assert.rejects(call('redirect'),/重定向/);assert.equal(records.length,3);
  const stop=new AbortController();
  const running=await call('abort',{signal:stop.signal});
  const reader=running.body.getReader();
  assert.equal((await reader.read()).done,false);
  stop.abort();
  await assert.rejects(reader.read(),e=>e.name==='AbortError');
});
