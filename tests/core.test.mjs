import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPairSync,sign} from 'node:crypto';
import {githubClient,parseRepository,isSource} from '../lib/sources.mjs';
import {dataStore,historyStore} from '../lib/state.mjs';
import {chatGPT,verifyIdentity} from '../lib/auth.mjs';
import {providers,consumeOpenAI,consumeOllama} from '../lib/providers.mjs';
import {prepare} from '../lib/actions.mjs';
import {start} from '../lib/app.mjs';
const json=data=>Response.json(data);
const signal=new AbortController().signal;
const base={kind:'text',title:'A',source:'资料',job:'abc',action:'summary',language:'简体中文',provider:'ollama',model:'local'};
function temp(t){
  const dir=mkdtempSync(join(tmpdir(),'folio-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;
}
test('GitHub source allows only public repo roots and text paths',()=>{
  assert.equal(parseRepository('https://github.com/a/b.git/'),'a/b');
  assert.equal(parseRepository('github.com/example/a-2?tab=readme'),'example/a-2');
  for(const s of ['file:///etc/passwd','https://github.com/abc/def/tree/master','http://example.org/','https://github.com/abc/..','https://github.com@bad.example/a/b','https://github.com/a/%2F'])
    assert.throws(()=>parseRepository(s));
  for(const path of ['.env','../a.cpp','.hidden/key.js','a/b.exe','secrets.json','key.pem','src/test\0.md'])assert.equal(isSource(path),false);
  assert(isSource('src/示例.ts'));assert(isSource('main.cpp'));
});
test('GitHub import automatically includes safe implementation files and supports manual reads',async()=>{
  const calls=[];
  const g=githubClient(async(url,opts)=>{
    assert.equal(opts.redirect,'error');
    if(url==='https://codeload.github.com/test/project/zip/HEAD')return new Response(null,{status:503});
    calls.push(url);
    if(url.endsWith('/readme'))return new Response('Test README');
    if(url.endsWith('recursive=1'))return json({tree:[{path:'lib/代码.cpp',mode:'100644',type:'blob',size:100},
      {path:'secret.key',mode:'100644',type:'blob',size:1},{path:'linked.md',mode:'120000',type:'blob',size:10}]});
    return new Response('int main() {}');
  });
  const r=await g.repository('github.com/test/project',signal);
  assert.deepEqual(r.files,['lib/代码.cpp']);assert.equal(r.readme,'Test README');assert.equal(calls.length,3);
  assert.deepEqual(r.documents,[{path:'lib/代码.cpp',content:'int main() {}'}]);
  const file=await g.file('github.com/test/project',r.files[0],signal);assert.equal(file.content,'int main() {}');
  assert(calls.at(-1).includes('/contents/lib/%E4%BB%A3%E7%A0%81.cpp'));
  await assert.rejects(g.file('github.com/test/project','../secret.txt',signal));
  assert.equal(calls.length,4);
});
test('HTTP errors and missing README are handled',async()=>{
  const missing=githubClient(async u=>u.endsWith('/readme')?new Response('',{status:404}):json({tree:[]}));
  assert.equal((await missing.repository('github.com/x/y',signal)).readme,'');
  await assert.rejects(githubClient(async()=>new Response('',{status:403})).repository('github.com/x/y',signal),/拒绝访问.*403/);
});
test('Local file protection, history cap and deletion',t=>{
  const dir=temp(t),store=dataStore(dir),unlock=store.acquire();
  assert.throws(()=>store.acquire(),/已在运行/);unlock();
  const hist=historyStore(store);
  for(let i=0;i<32;i++)hist.save(prepare({...base,title:String(i)},hist),'test');
  assert.equal(hist.list().length,30);assert.equal(hist.list()[0].title,'31');
  assert.equal(statSync(join(dir,'history.json')).mode&0o777,0o600);
  hist.remove(hist.list()[0].id);assert.equal(hist.list().length,29);hist.clear();assert.deepEqual(hist.list(),[]);
});
test('Input validation and follow-up context, including history disabled',t=>{
  const hist=historyStore(dataStore(temp(t)));
  for(const body of [{source:''},{action:'constructor'},{language:'bogus'},{provider:'remote'},{source:'a'.repeat(60001)}])assert.throws(()=>prepare({...base,...body},hist));
  const input=prepare({...base,action:'translate',language:'English'},hist);
  assert.match(input.rules,/English/);assert.match(input.rules,/翻译/);
  const id=hist.save(input,'初次回答');
  const second=prepare({...base,id,source:'other',question:'举例'},hist);
  assert.equal(second.source,base.source);assert.equal(second.action,'translate');
  assert.deepEqual(second.messages.slice(1).map(x=>x.content),['初次回答','举例']);
  const transient=prepare({...base,transient:[{question:'',answer:'回答'}],question:'第二个问题'},hist);
  assert.equal(transient.messages.at(-1).content,'第二个问题');assert.equal(transient.messages[1].role,'assistant');
});
function chunks(text){
  const bytes=Buffer.from(text);
  return new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=2)c.enqueue(bytes.slice(i,i+2));c.close();}});
}
test('SSE and NDJSON decode partial Unicode safely and require a terminal event',async()=>{
  let out='';
  await consumeOpenAI(chunks('event: response.output_text.delta\r\ndata: {"type":"response.output_text.delta","delta":"你好🌕"}\r\n\r\ndata: {"type":"response.completed"}\n\n'),d=>out+=d);
  await consumeOllama(chunks('{"message":{"content":"世界"}}\n{"done":true}'),d=>out+=d);
  assert.equal(out,'你好🌕世界');
  await assert.rejects(consumeOpenAI(chunks('data: [DONE]\n\n'),()=>{}),/中断/);
  await assert.rejects(consumeOpenAI(chunks('data: {"type":"response.failed","response":{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}}\n\n'),()=>{}),/用量/);
  await assert.rejects(consumeOllama(chunks('{"done":true,"done_reason":"length"}'),()=>{}),/上限/);
});
test('Ollama excludes remote models and does not call them',async()=>{
  const urls=[];
  const p=providers({},async u=>{
    urls.push(u);
    if(u.endsWith('/tags'))return json({models:[{name:'local'},{name:'x:cloud'},{name:'remote',remote_host:'host'}]});
    if(u.endsWith('/show'))return json({remote_model:'known-cloud'});
    throw Error('unexpected URL');
  });
  assert.deepEqual(await p.models('ollama',null,signal),[{id:'local',name:'local'}]);
  await assert.rejects(p.run(prepare(base,{}),signal,()=>{}),/本地模型/);
  assert(!urls.some(x=>x.endsWith('chat')));
});
test('Official plan route, visible models and direct streaming settings',async()=>{
  const inputs=[];const p=providers({access:async()=> 'test-token'},async(url,opts)=>{
    assert.equal(opts.headers.Authorization,'Bearer test-token');
    if(url==='https://api.openai.com/v1/models')return json({models:[{slug:'test-model',visibility:'list'},{slug:'not-listed',visibility:'hide'}]});
    assert.equal(url,'https://api.openai.com/v1/responses');
    const input=JSON.parse(opts.body);
    assert.equal(input.store,false);assert.equal(input.stream,true);assert(input.instructions);assert(Array.isArray(input.input));
    return new Response('data: {"type":"response.output_text.delta","delta":"OK"}\n\ndata: {"type":"response.completed"}\n\n');
  });
  const input=prepare({...base,provider:'chatgpt',model:'test-model'},{});
  await p.run(input,signal,c=>inputs.push(c));assert.deepEqual(inputs,['OK']);
});
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwks={keys:[{...publicKey.export({format:'jwk'}),kid:'unit',alg:'RS256',use:'sig'}]};
function fixtureToken(nonce,more={}){
  const now=Math.floor(Date.now()/1000);
  const data=[{kid:'unit',alg:'RS256'},{sub:'user',nonce,iss:'https://auth.openai.com',aud:'issued',iat:now,exp:now+300,...more}]
    .map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');
  return data+'.'+sign('RSA-SHA256',Buffer.from(data),privateKey).toString('base64url');
}
test('ID tokens must be signed for this client, issuer, nonce and lifetime',async()=>{
  const http=async()=>json(jwks);
  assert.equal((await verifyIdentity(fixtureToken('n'),'issued','n',http)).sub,'user');
  for(const fields of [{nonce:'other'},{iss:'other'},{aud:'other'},{exp:0},{sub:''}]){
    await assert.rejects(verifyIdentity(fixtureToken('n',fields),'issued','n',http));
  }
  await assert.rejects(verifyIdentity(fixtureToken('n')+'XX','issued','n',http));
});
test('Account consent, refresh rotation, reauthorization and sign-out use simulated endpoints',async t=>{
  const dir=temp(t),store=dataStore(dir);
  let nonce='',renewals=0;
  const http=async(url,{body}={})=>{
    if(url.endsWith('/jwks.json'))return json(jwks);
    if(url.endsWith('/openid-configuration'))return json({issuer:'https://auth.openai.com',revocation_endpoint:'https://auth.openai.com/revoke'});
    if(url.endsWith('/revoke')){assert.equal(body.get('token'),'refresh-two');return new Response('');}
    assert.equal(body.get('client_id'),'issued');
    if(body.get('grant_type')==='refresh_token'){
      renewals++;assert.equal(body.get('refresh_token'),'refresh-one');
      return json({access_token:'two',refresh_token:'refresh-two',expires_in:1200});
    }
    return json({id_token:fixtureToken(nonce),access_token:'one',refresh_token:'refresh-one',expires_in:10,scope:'chatgpt.tokens.use.direct'});
  };
  const auth=chatGPT(store,http),url=new URL(auth.begin('http://127.0.0.1:8200')),p=url.searchParams;
  assert.equal(p.get('client_id'),'dynamic_agent_client');assert.equal(p.get('code_challenge_method'),'S256');nonce=p.get('nonce');
  const params=new URLSearchParams({state:p.get('state'),client_id:'issued',code:'mock-code'});
  await assert.rejects(auth.callback(new URLSearchParams({state:'incorrect'})));
  await auth.callback(params);
  const id=auth.view().active;
  assert(auth.view().accounts[0].enabled);
  assert(!JSON.stringify(auth.view()).includes('refresh-one'));
  assert.deepEqual(await Promise.all([auth.access(id),auth.access(id)]),['two','two']);assert.equal(renewals,1);
  await assert.rejects(auth.callback(params));
  await auth.logout(id);await assert.rejects(auth.access(id));
  const again=new URL(auth.begin('http://127.0.0.1:3245',id)).searchParams;
  assert.equal(again.get('client_id'),'issued');assert.equal(again.get('ext_agent_host_id'),p.get('ext_agent_host_id'));
  assert(!again.has('agent_name_hint'));assert(!again.has('id_token_hint'));
  await assert.rejects(auth.callback(new URLSearchParams({state:again.get('state'),error:'access_denied'})));
  assert.equal(statSync(join(dir,'accounts.json')).mode&0o777,0o600);
});
test('Loopback API checks session and origin. Run, follow up, clear and disable history.',async t=>{
  const dir=temp(t),calls=[];
  const service=await start({dir,http:async(url,opts)=>{
    if(url.endsWith('/tags'))return json({models:[{name:'local'}]});
    if(url.endsWith('/show'))return json({model_info:{'model.context_length':8192}});
    if(url.endsWith('/chat')){calls.push(JSON.parse(opts.body));return new Response('{"message":{"content":"输出"}}\n{"done":true}\n');}
    throw Error('Unexpected network call');
  }});
  t.after(()=>service.close());
  const {url,origin}=service;
  const headers={origin,'content-type':'application/json','x-folio-session':new URL(url).hash.slice(1)};
  const call=(name,b={},extra={})=>fetch(origin+'/api/'+name,{method:'POST',headers:{...headers,...extra},body:JSON.stringify(b)});
  const run=async b=>(await (await call('run',b)).text()).trim().split('\n').map(x=>JSON.parse(x));
  assert.equal((await call('init',{}, {origin:'https://example.com'})).status,403);
  assert.equal((await call('init',{}, {'x-folio-session':'wrong'})).status,403);
  assert.equal((await fetch(origin+'/lib/auth.mjs')).status,404);
  assert.equal((await fetch(origin+'/vendor/pdf/pdf.worker.min.mjs')).status,200);
  assert.match(await (await fetch(origin)).text(),/Folio/);
  const res=await run(base);assert(res.at(-1).done);assert.equal(res[1].piece,'输出');
  const id=res.at(-1).id;
  assert.equal((await run({...base,id,question:'更多'})).at(-1).id,id);
  assert.equal(calls[1].messages.at(-1).content,'更多');
  assert.equal((await (await call('get',{id})).json()).turns.length,2);
  await call('clear');await call('preferences',{history:false});
  const transient=await run(base);assert.equal(transient.at(-1).id,null);
  assert.deepEqual(await (await call('history')).json(),[]);
  assert(existsSync(join(dir,'preferences.json')));
});
test('Stopping a pending inference never saves an answer',async t=>{
  let started;
  const active=new Promise(r=>{started=r;});
  const service=await start({dir:temp(t),http:async(url,{signal})=>{
    if(url.endsWith('/tags'))return json({models:[{name:'local'}]});
    if(url.endsWith('/show'))return json({});
    started();
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  }});
  t.after(()=>service.close());
  const {origin,url}=service;
  const call=(name,b={})=>fetch(origin+'/api/'+name,{method:'POST',headers:{origin,'content-type':'application/json',
    'x-folio-session':new URL(url).hash.slice(1)},body:JSON.stringify(b)});
  const running=call('run',base);
  await active;await call('stop',{job:base.job});
  assert.match(await(await running).text(),/停止/);
  assert.deepEqual(await(await call('history')).json(),[]);
});

test('User login without plan sharing is identity only and cannot invoke a model',async t=>{
  const store=dataStore(temp(t));let nonce;
  const auth=chatGPT(store,async url=>url.endsWith('/jwks.json')?json(jwks):
    json({id_token:fixtureToken(nonce),access_token:'short',scope:'openid email',expires_in:1200}));
  const q=new URL(auth.begin('http://127.0.0.1:4540')).searchParams;
  nonce=q.get('nonce');
  await auth.callback(new URLSearchParams({state:q.get('state'),client_id:'issued',code:'test'}));
  const state=auth.view();
  assert.equal(state.accounts[0].loggedIn,true);assert.equal(state.accounts[0].enabled,false);
  await assert.rejects(auth.access(state.active),/授权/);
});
test('Browser login launch is one use and remains separate from the local app session',async t=>{
  let launch;
  const service=await start({dir:temp(t),openExternal:u=>{launch=u;}});
  t.after(()=>service.close());
  const {origin,url}=service;
  const res=await fetch(origin+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json',
    'x-folio-session':new URL(url).hash.slice(1)},body:'{}'});
  assert.equal((await res.json()).waiting,true);
  assert.equal(new URL(launch).origin,origin);assert(!launch.includes(new URL(url).hash.slice(1)));
  const redir=await fetch(launch,{redirect:'manual'});
  const dest=new URL(redir.headers.get('location'));
  assert.equal(dest.origin,'https://auth.openai.com');assert.equal(dest.searchParams.get('redirect_uri'),origin+'/auth/callback');
  assert.equal((await fetch(launch,{redirect:'manual'})).status,404);
});
