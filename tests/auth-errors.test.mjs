import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chatGPT} from '../lib/auth.mjs';
import {start} from '../lib/app.mjs';
import {manualPrompt,prepare} from '../lib/actions.mjs';

const memory=initial=>({read:()=>initial,write:(_,data)=>data});
const origin='http://127.0.0.1:8234';
function login(auth){
  const q=new URL(auth.begin(origin)).searchParams;
  return new URLSearchParams({state:q.get('state'),client_id:'private-issued',code:'private-code'});
}

test('Authorization code exchange preserves the issued ID and confines provider details to approved diagnostics',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'folio-invalid-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let launch,attempts=0,request;
  const id='req_'+'a'.repeat(32);
  const service=await start({dir,openExternal:url=>{launch=url;},http:async(url,options)=>{
    attempts++;request={url,...options};
    return Response.json({error:{code:'unsupported_country_region_territory',message:'private-user@example.com'},access_token:'private-access'},
      {status:403,headers:{'x-request-id':id}});
  }});
  t.after(()=>service.close());
  const {url,origin}=service;
  const call=(name,input={})=>fetch(origin+'/api/'+name,{method:'POST',headers:{origin,'content-type':'application/json',
    'x-folio-session':new URL(url).hash.slice(1)},body:JSON.stringify(input)}).then(r=>r.json());
  assert.equal((await call('login')).waiting,true);
  const q=new URL((await fetch(launch,{redirect:'manual'})).headers.get('location')).searchParams;
  const back=new URL(q.get('redirect_uri'));
  back.search=new URLSearchParams({state:q.get('state'),code:'private-code',client_id:'private-issued'});
  const landing=await fetch(back);
  assert.equal(landing.url,origin+'/auth/failed');
  assert.equal(landing.headers.get('referrer-policy'),'no-referrer');
  assert.doesNotMatch(await landing.text(),/private|code=|unsupported|state=/);
  assert.equal(request.url,'https://auth.openai.com/api/accounts/oauth/token');
  assert.equal(request.headers['Content-Type'],'application/x-www-form-urlencoded');
  assert.equal(request.body.get('client_id'),'private-issued');
  assert.equal(request.body.get('grant_type'),'authorization_code');
  assert.equal(request.body.get('redirect_uri'),q.get('redirect_uri'));
  assert.equal(request.body.get('resource'),q.get('resource'));
  const status=await call('status');
  assert.equal(status.waiting,false);
  assert.equal(status.accounts.length,0);
  assert.match(status.issue.message,/换取登录凭证.*403.*地区/);
  assert.match(status.issue.diagnostic,/HTTP 403.*JSON\/error.*unsupported_country_region_territory/);
  assert(status.issue.diagnostic.endsWith(id));
  const out=JSON.stringify(status);
  for(const secret of ['private',q.get('state'),q.get('nonce'),request.body.get('code_verifier')])assert(!out.includes(secret));
  await fetch(back);
  assert.equal(attempts,1);
  assert.deepEqual((await call('init')).auth.issue,status.issue);
  const {text}=await call('prompt',{kind:'text',title:'X',source:'a document',action:'summary',language:'简体中文'});
  assert.match(text,/a document/);
  assert.doesNotMatch(text,/private|unsupported|request_id/);
  await call('chatgpt',{source:'must never be appended'});
  assert.equal(launch,'https://chatgpt.com/');
  assert.equal(attempts,1);
  assert.deepEqual(await call('history'),[]);
  assert.equal((await call('login')).issue,null);
});

test('Unknown 403 bodies and IDs cannot leak and do not imply account eligibility',async()=>{
  for(const [raw,label] of [
    [null,'空响应'],['<html>private-login</html>','HTML'],['private-response','非 JSON'],
    [JSON.stringify({error:{code:'private_secret'},detail:'private-code'}),'JSON/error'],
    [JSON.stringify({detail:'private@example.com'}),'JSON/detail'],['null','JSON'],
    ['private-data'.repeat(7000),'响应未读完']
  ]){
    const auth=chatGPT(memory(),async()=>new Response(raw,{status:403,headers:{'x-request-id':'private-id'}}));
    await assert.rejects(auth.callback(login(auth)),/403/);
    const {issue}=auth.view();
    assert(issue.diagnostic.includes(label));
    assert.doesNotMatch(JSON.stringify(issue),/private|账号资格|会员|地区|example.com/);
    assert.equal(auth.view().waiting,false);
  }
});

test('Structured OAuth rejection is distinguished from a refusal in the browser',async()=>{
  for(const [err,word] of [['unauthorized_client','注册'],['invalid_scope','权限'],['subscription_sharing_user_not_eligible','工作区']]){
    let calls=0;
    const auth=chatGPT(memory(),async()=>{calls++;return Response.json({error:err,error_description:'private'},{status:403});});
    await assert.rejects(auth.callback(login(auth)));
    assert(auth.view().issue.message.includes(word));
    assert(auth.view().issue.diagnostic.includes(err));
    const q=login(auth);q.set('error','access_denied');q.delete('code');
    await assert.rejects(auth.callback(q),/未授权/);
    assert.equal(auth.view().issue.diagnostic,'');assert.equal(calls,1);
  }
});

test('Expired code can be authorized afresh only after a user action with the retained client, new state and PKCE',async()=>{
  let calls=0;
  const auth=chatGPT(memory(),async()=>{calls++;return Response.json({error:'invalid_grant'},{status:400});});
  const first=new URL(auth.begin(origin)).searchParams;
  await assert.rejects(auth.callback(new URLSearchParams({state:first.get('state'),client_id:'issued',code:'old'})),/授权码已失效/);
  assert.equal(calls,1);
  const next=new URL(auth.begin(origin)).searchParams;
  assert.equal(next.get('client_id'),'issued');
  assert(!next.has('agent_name_hint'));
  for(const k of ['state','nonce','code_challenge'])assert.notEqual(next.get(k),first.get(k));
  await assert.rejects(auth.callback(new URLSearchParams({state:next.get('state'),client_id:'other',code:'new'})));
  assert.equal(calls,1);
});

test('A 403 during refresh retains credentials, a successful refresh clears diagnostics, an invalid refresh signs out',async()=>{
  const p={id:'user',client:'issued',access:'private-token',refresh:'private-refresh',expires:0,scopes:['chatgpt.tokens.use.direct']};
  const queue=[
    Response.json({detail:{code:'access_denied'}},{status:403}),
    Response.json({access_token:'renewed',expires_in:600}),
    Response.json({error:'invalid_grant'},{status:400})];
  const auth=chatGPT(memory({active:p.id,profiles:[p]}),async()=>queue.shift());
  await assert.rejects(auth.access(p.id),/刷新登录凭证.*403/);
  assert.match(auth.view().issue.diagnostic,/刷新登录凭证.*access_denied/);
  assert.doesNotMatch(JSON.stringify(auth.view()),/private/);
  assert.equal(p.refresh,'private-refresh');
  assert.equal(await auth.access(p.id),'renewed');
  assert.equal(auth.view().issue,null);
  p.expires=0;
  await assert.rejects(auth.access(p.id),/已失效/);
  assert.equal(auth.view().accounts[0].loggedIn,false);
  assert(!p.access&&!p.refresh);
});

test('Manual prompts reuse all three instructions, exclude chat history and never embed a photo',()=>{
  for(const action of ['translate','summary','explain']){
    const input={title:'Document title',kind:'github',source:'edited text',language:'简体中文',action,provider:'chatgpt',model:'test'};
    const {rules,messages}=prepare(input);
    assert.equal(manualPrompt({...input,transient:[{answer:'private'}]}),rules+'\n\n'+messages[0].content);
    const photo=manualPrompt({...input,kind:'photo',source:'data:image/png;base64,private'});
    assert.match(photo,/照片|截图/);assert.doesNotMatch(photo,/private|Document title|base64/);
  }
});
