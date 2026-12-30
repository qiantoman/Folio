// Local public client. No client secret and no browser cookie access.
// https://developers.openai.com/siwc/token-sharing-open-source/sign-in
import { randomUUID, createHash, createPublicKey, verify } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { randomSecret, check, jsonResponse, limited, FriendlyError } from './state.mjs';
import pkg from '../package.json' with {type:'json'};

const ISSUER='https://auth.openai.com';
const TOKEN_URL=ISSUER+'/api/accounts/oauth/token';
const DYNAMIC='dynamic_agent_client';
export const RESOURCE='https://api.openai.com/v1';
const SHARE='chatgpt.tokens.use.direct';
const SCOPES='openid profile email offline_access resource.invoke '+SHARE;
const authError='登录未通过身份验证。请关闭登录页并重试。';
const expired='登录已失效，请在模型设置中重新连接 ChatGPT。';

// Only display fixed labels. A gateway or an OAuth server may echo user data,
// cookies, codes or even the entire request in an error body.
const expiredCodes=new Set(['invalid_grant','invalid_refresh_token','token_expired',
  'refresh_token_expired','refresh_token_invalidated','refresh_token_reused']);
const clientHint='服务未接受 Folio 的应用注册或请求参数。请保留诊断信息，先不要重复登录。';
const scopeHint='本次授权未允许所请求的权限。请核对授权范围和工作区限制。';
const hints=new Map(Object.entries({
  unsupported_country_region_territory:'服务报告当前地区不受支持。请核对 OpenAI 支持的地区。若判断有误，请联系 OpenAI 支持。',
  subscription_sharing_user_not_eligible:'当前账号、工作区或相关策略不允许共享套餐用量。请勿重复授权。',
  access_denied:'授权未获同意或被拒绝。请核对你在浏览器里选择的账号和授权选项。',
  invalid_client:clientHint, unauthorized_client:clientHint, invalid_request:clientHint,
  invalid_target:clientHint, invalid_resource:clientHint, unsupported_grant_type:clientHint,
  invalid_scope:scopeHint, insufficient_scope:scopeHint, chatpass_v2_scope_not_authorized:scopeHint,
  chatpass_v2_invalid_authorization_context:scopeHint,
  rate_limit_exceeded:'请求太频繁，请稍后再试。',temporarily_unavailable:'授权服务暂时不可用，请稍后再试。',
  server_error:'授权服务出现错误，请稍后再试。',request_forbidden:'',forbidden:''
}));
async function tokenError(res,refresh){
  let body,shape='空响应';
  if(res.body)try{
    const raw=await limited(res,65536);
    if(raw.trim())try{
      body=JSON.parse(raw);
      shape=body?.error?'JSON/error':body?.detail?'JSON/detail':'JSON';
    }catch{shape=/^\s*</.test(raw)||res.headers.get('content-type')?.includes('text/html')?'HTML':'非 JSON';}
  }catch{shape='响应未读完';}
  const values=[body?.error?.code,body?.detail?.error?.code,body?.detail?.code,body?.code,
    body?.error,body?.error?.type,body?.detail?.type,body?.detail];
  const code=values.find(s=>hints.has(s)||expiredCodes.has(s));
  const terminal=refresh&&expiredCodes.has(code);
  const phase=refresh?'刷新登录凭证':'换取登录凭证';
  const fallback=res.status===403
    ?(shape==='HTML'?'收到网页形式的拒绝响应。请检查网络是否要求额外验证。':'请求被拒绝，无法确定原因。请复制下方诊断信息，先不要重复登录。')
    :res.status===429?'请求太频繁，请稍后再试。':res.status>=500?'授权服务暂时不可用，请稍后再试。':'请复制下方诊断信息。';
  const hint=terminal?expired:code==='invalid_grant'?'这次授权码已失效。请从 Folio 重新发起一次登录。':hints.get(code)||fallback;
  const error=new FriendlyError(phase+'失败（HTTP '+res.status+'）。'+hint);
  const id=res.headers.get('x-request-id')||'';
  const requestId=/^(?:req_)?(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(id)?' · request_id='+id:'';
  error.terminal=terminal;
  error.code=code;
  error.diagnostic=['Folio '+pkg.version,phase,'HTTP '+res.status,shape,code||'未识别到错误码'].join(' · ')+requestId;
  return error;
}

export async function verifyIdentity(jwt,client,nonce,http=fetch) {
  try {
    const parts=jwt.split('.');
    check(parts.length===3,authError);
    const [h,p,s]=parts;
    const decode=part=>JSON.parse(Buffer.from(part,'base64url').toString('utf8'));
    const header=decode(h);
    check(header.alg==='RS256' && typeof header.kid==='string' && header.kid,authError);
    const r=await http(ISSUER+'/.well-known/jwks.json',{signal:AbortSignal.timeout(15000),redirect:'error'});
    check(r.ok,authError);
    const matches=(await jsonResponse(r)).keys.filter(k=>k.kid===header.kid);
    const key=matches[0];
    check(matches.length===1 && key.kty==='RSA' && (!key.alg || key.alg==='RS256') && (!key.use || key.use==='sig'),authError);
    const verified=verify('RSA-SHA256',Buffer.from(h+'.'+p),createPublicKey({key,format:'jwk'}),Buffer.from(s,'base64url'));
    check(verified,authError);
    const payload=decode(p),now=Date.now()/1000;
    const audience=Array.isArray(payload.aud)?payload.aud:[payload.aud];
    check(payload.iss===ISSUER && audience.includes(client) && (!payload.azp||payload.azp===client)
      && (audience.length===1 || payload.azp===client) && payload.nonce===nonce
      && Number.isFinite(payload.exp) && payload.exp>now-5 && Number.isFinite(payload.iat) && payload.iat<now+5
      && (payload.nbf===undefined || (Number.isFinite(payload.nbf)&&payload.nbf<=now+5))
      && typeof payload.sub==='string' && payload.sub.trim().length,authError);
    return payload;
  } catch { throw new FriendlyError(authError); }
}

function authorized(p){ return !!p?.access && p.scopes?.includes(SHARE); }
function secrets(data,old={}) {
  check(typeof data.access_token==='string' && data.access_token && Number(data.expires_in)>0,authError);
  return {access:data.access_token,refresh:data.refresh_token||old.refresh||null,
    idToken:data.id_token||old.idToken||null,
    expires:Date.now()+Number(data.expires_in)*1000,
    scopes:typeof data.scope==='string'?data.scope.split(/\s+/):(old.scopes||[])};
}
function clearProfile(p){
  for(const field of ['access','refresh','idToken','scopes','expires'])delete p[field];
}

export function chatGPT(store,http=fetch) {
  const saved=store.read('accounts',null) || store.write('accounts',{host:'urn:uuid:'+randomUUID(),profiles:[],active:null});
  const save=()=>store.write('accounts',saved);
  const profile=id=>saved.profiles.find(p=>p.id===id);
  let pending=null, status='', revision=0, issue=null, retryClient=null;
  const refreshing=new Map();
  function view() {
    if(pending && pending.deadline<Date.now()){pending=null;status='登录已超时，请重试。';}
    return {active:saved.active,waiting:!!pending,revision,status,issue,
      accounts:saved.profiles.map((p,i)=>({id:p.id,label:(p.email||'ChatGPT')+' · '+(i+1),
        loggedIn:!!p.access,enabled:!!authorized(p),welcomed:!!p.welcomed}))};
  }
  function begin(origin,id) {
    const previous=id?profile(id):null;
    check(!id||previous,'找不到之前的账号。');
    const tx={state:randomSecret(),nonce:randomSecret(),verifier:randomSecret(),uri:origin+'/auth/callback',
      client:previous?.client||retryClient,previous,deadline:Date.now()+300000};
    retryClient=null;
    const q=new URLSearchParams({client_id:tx.client||DYNAMIC,ext_agent_host_id:saved.host,
      redirect_uri:tx.uri,scope:SCOPES,resource:RESOURCE,state:tx.state,nonce:tx.nonce,response_type:'code',
      code_challenge:createHash('sha256').update(tx.verifier).digest('base64url'),code_challenge_method:'S256'});
    if(!tx.client)q.set('agent_name_hint','Folio');
    if(previous?.email)q.set('login_hint',previous.email);
    if(previous?.idToken)q.set('id_token_hint',previous.idToken);
    if(previous?.access && !authorized(previous))q.set('prompt','consent');
    pending=tx;status='';issue=null;revision++;
    return ISSUER+'/api/accounts/authorize?'+q;
  }
  async function exchange(form) {
    let res;
    try {
      res=await http(TOKEN_URL,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},
        body:new URLSearchParams({...form,resource:RESOURCE}),
        signal:AbortSignal.timeout(20000),redirect:'error'});
    }catch(e){if(e instanceof FriendlyError)throw e;throw new FriendlyError('连接 OpenAI 登录服务失败，请检查网络。');}
    if(!res.ok)throw await tokenError(res,form.grant_type==='refresh_token');
    return jsonResponse(res);
  }
  async function callback(q){
    const tx=pending;
    check(tx&&!tx.exchanging&&tx.state===q.get('state')&&tx.deadline>Date.now()&&
      ['state','code','client_id','error'].every(k=>q.getAll(k).length<=1),'登录链接已过期或不匹配，请返回 Folio。');
    tx.exchanging=true;
    try {
      check(!q.has('error') && q.get('code'),'登录已取消或未授权。');
      const client=q.get('client_id')||tx.client;
      check(client&&client!==DYNAMIC&&(!tx.client||tx.client===client),authError);
      tx.client=client;
      const data=await exchange({grant_type:'authorization_code',client_id:client,code:q.get('code'),
        redirect_uri:tx.uri,code_verifier:tx.verifier});
      const user=await verifyIdentity(data.id_token,client,tx.nonce,http);
      const prev=tx.previous||saved.profiles.find(a=>a.client===client);
      check(!prev||prev.subject===user.sub,authError);
      check(pending===tx,'本次登录已取消。');
      const next={...prev,id:prev?.id||randomUUID(),client,subject:user.sub,
        email:typeof user.email==='string'?user.email:prev?.email,...secrets(data)};
      if(prev)saved.profiles[saved.profiles.indexOf(prev)]=next;
      else saved.profiles.push(next);
      saved.active=next.id;save();
      status=authorized(next)?'已连接 ChatGPT。':'登录成功，但未授权套餐用量。请在模型设置里授权。';
      return status;
    }catch(e){
      if(pending===tx){
        status=e instanceof FriendlyError?e.message:authError;
        issue={message:status,diagnostic:e.diagnostic||''};
        if(!tx.previous&&e.code==='invalid_grant')retryClient=tx.client;
      }
      throw e;
    }
    finally{if(pending===tx)pending=null;revision++;}
  }
  async function access(id) {
    const p=profile(id);
    check(id===saved.active && authorized(p),'请先登录 ChatGPT 并授权使用套餐额度。');
    if(p.expires>Date.now()+90000)return p.access;
    if(refreshing.has(id))return refreshing.get(id);
    const renew=async()=>{
      check(p.refresh,expired);
      try{
        const data=await exchange({client_id:p.client,grant_type:'refresh_token',refresh_token:p.refresh});
        check(profile(id)===p && !!p.access,expired);
        Object.assign(p,secrets(data,p));save();
        if(issue?.refresh&&saved.active===id){issue=null;status='';revision++;}
        check(authorized(p),'套餐权限有变化，请重新授权。');
        return p.access;
      }catch(e){
        if(profile(id)===p){
          if(e.terminal){clearProfile(p);save();}
          if(!pending&&saved.active===id&&e.diagnostic){
            status=e.message;issue={message:status,diagnostic:e.diagnostic,refresh:true};revision++;
          }
        }
        throw e;
      }
    };
    const job=renew().finally(()=>refreshing.delete(id));
    refreshing.set(id,job);return job;
  }
  async function logout(id){
    const p=profile(id); check(p,'账号不存在。');
    pending=null;
    if(refreshing.has(id))await refreshing.get(id).catch(()=>{});
    let revoked=false;
    const refresh=p.refresh;
    clearProfile(p);save();
    if(refresh)for(let i=0;i<2&&!revoked;i++){
      if(i)await wait(450);
      try {
        const opts={redirect:'error',signal:AbortSignal.timeout(5000)};
        const config=await http(ISSUER+'/.well-known/openid-configuration',opts);
        const meta=await jsonResponse(config);
        const endpoint=new URL(meta.revocation_endpoint);
        check(meta.issuer===ISSUER && endpoint.origin===ISSUER && !endpoint.username&&!endpoint.password,authError);
        const r=await http(endpoint.href,{...opts,method:'POST',body:new URLSearchParams({token:refresh,
          token_type_hint:'refresh_token',client_id:p.client})});
        revoked=r.status===200;
      }catch{}
    }
    issue=null;retryClient=null;
    status=revoked?'已退出 ChatGPT。':'本机已退出，远程撤销未确认。可在 ChatGPT 用量设置中断开连接。';
    revision++;return view();
  }
  const select=id=>{
    check(profile(id),'账号不存在。');saved.active=id;pending=null;status='';issue=null;retryClient=null;save();return view();
  };
  return {view,begin,callback,access,logout,select,
    welcome(){const p=profile(saved.active);if(p){p.welcomed=true;save();}},
    cancel(){pending=null;status='';issue=null;retryClient=null;revision++;}};
}
