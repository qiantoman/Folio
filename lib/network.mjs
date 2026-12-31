// External transport for the browser launcher and the optional Electron client.
// Only pass credentials to an explicitly allowed TLS origin. Loopback has its
// own transport and must not be routed through a proxy (including env proxies).
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {isIP} from 'node:net';
import {request as requestHTTP,Agent} from 'node:http';
import {Readable} from 'node:stream';
import {FriendlyError,check} from './state.mjs';

const exec=promisify(execFile);
const external=new Set(['https://auth.openai.com','https://api.openai.com','https://api.github.com']);
// Keep archive downloads outside the list of origins allowed to receive
// credentials. There are exactly two public ZIP endpoints for a repository.
const archive=/^https:\/\/codeload\.github\.com\/[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}\/[A-Za-z0-9_.-]{1,100}\/zip\/(?:HEAD|[0-9a-f]{40})$/;
function archiveHeaders(url,opts,original=url.href){
  check(original===url.href&&archive.test(url.href)&&(opts.method===undefined||opts.method==='GET')&&opts.body==null,
    '不允许连接此地址。');
  const headers=new Headers(opts.headers);
  for(const key of headers.keys())check(key==='accept'||key==='user-agent','请求头无效。');
  return headers;
}
const loopback=new Agent({keepAlive:false,proxyEnv:{}});
const badConfig='无法读取完整的 macOS 代理设置。请检查系统网络设置。';
const autoConfig='检测到 macOS 自动代理配置（PAC 或自动发现）。此启动方式无法解析，请使用 Electron 桌面模式。';
const networkError='系统网络连接失败。请检查 macOS 网络与代理设置。';
const labels={
  direct:'macOS 系统路由 · 未配置适用的代理',
  http:'macOS 系统 HTTPS 代理',
  socks5h:'macOS 系统 SOCKS 代理',
  except:'macOS 系统代理例外 · 直连',
  auto:autoConfig,unknown:badConfig,
  electron:'跟随系统 · Electron 网络服务',
  node:'Node.js 默认网络'
};

// Parse top-level settings only. Per-interface dictionaries can describe a
// different route, so do not take the last matching port in scutil's output.
export function parseProxy(text){
  if(/^<dictionary>\s*\{\s*\}$/.test(text.trim()))return {mode:'direct'};
  const rows=text.trim().split(/\r?\n/);
  check(rows.shift()?.trim()==='<dictionary> {'&&rows.pop()?.trim()==='}',badConfig);
  const keys=Object.create(null),exceptions=[];
  let depth=0,inList=false;
  for(const raw of rows){
    const line=raw.trim();
    if(line==='}'){if(--depth===0)inList=false;continue;}
    const pair=/^([^:]+?)\s*:\s*(.*)$/.exec(line);
    if(!pair)continue;
    const [,key,value]=pair;
    if(/^<(array|dictionary)> \{$/.test(value)){
      if(depth++===0)inList=key==='ExceptionsList';
    }else if(!depth)keys[key]=value;
    else if(depth===1&&inList)exceptions.push(value.toLowerCase());
  }
  check(depth===0,badConfig);
  if(keys.ProxyAutoConfigEnable==='1'||keys.ProxyAutoDiscoveryEnable==='1')return {mode:'auto'};
  const prefix=keys.HTTPSEnable==='1'?'HTTPS':keys.SOCKSEnable==='1'?'SOCKS':null;
  if(!prefix)return {mode:'direct'};
  const host=(keys[prefix+'Proxy']||'').replace(/^\[(.+)\]$/,'$1'),port=keys[prefix+'Port'];
  check((isIP(host)||/^(?=.{1,253}$)[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.?$/i.test(host)) &&
    /^\d{1,5}$/.test(port)&&+port>=1&&+port<=65535,badConfig);
  const mode=prefix==='HTTPS'?'http':'socks5h';
  return {mode,proxy:mode+'://'+(isIP(host)===6?'['+host+']':host)+':'+port,exceptions};
}
export function route(settings,hostname){
  const excluded=settings.exceptions?.some(pattern=>{
    if(!pattern||!/^[a-z0-9*_.-]+$/.test(pattern))return false;
    if(pattern.startsWith('.'))return hostname===pattern.slice(1)||hostname.endsWith(pattern);
    if(!pattern.includes('*'))return pattern===hostname;
    // Only a few fixed, short hostnames are matched. Avoid untrusted regexes.
    const parts=pattern.split('*');
    if(!hostname.startsWith(parts[0]))return false;
    let i=parts[0].length;
    for(const part of parts.slice(1,-1)){
      const at=hostname.indexOf(part,i);
      if(at<0)return false;
      i=at+part.length;
    }
    return hostname.slice(i).endsWith(parts.at(-1));
  });
  return excluded?{mode:'except'}:settings;
}
async function readSettings(){
  const {stdout}=await exec('/usr/sbin/scutil',['--proxy'],{timeout:2500,maxBuffer:256*1024,encoding:'utf8'});
  return parseProxy(stdout);
}
function localRequest(url,options){
  return new Promise((resolve,reject)=>{
    const req=requestHTTP(url,{agent:loopback,method:options.method||'GET',headers:options.headers,
      signal:options.signal},res=>{
      if(res.statusCode>=300&&res.statusCode<400){res.destroy();reject(new FriendlyError('本机服务不应重定向。'));return;}
      const empty=[204,205,304].includes(res.statusCode);
      if(empty)res.resume();
      resolve(new Response(empty?null:Readable.toWeb(res),{status:res.statusCode,headers:res.headers}));
    });
    req.on('error',reject);
    req.end(options.body);
  });
}

// No shell, config files, credentials in arguments, redirects, or proxy retries.
// --data-raw does not interpret a leading @ as a filename. This app sends UTF-8
// form/JSON payloads only. The same code path handles streaming Responses.
function configLine(name,value){
  check(typeof value==='string'&&!/[\x00-\x1f\x7f]/.test(value),'请求字段无效。');
  return name+' = '+JSON.stringify(value)+'\n';
}
export function curlConfig(url,opts,proxy){
  const req=new Request(url,opts);
  check(['GET','POST'].includes(req.method)&&!url.username&&!url.password,'不允许连接此地址。');
  if(!external.has(url.origin))archiveHeaders(url,req);
  let input=configLine('url',url.href)+configLine('proxy',proxy||'');
  for(const [k,v] of req.headers){
    check(!['proxy-authorization','host','cookie'].includes(k),'请求头无效。');
    input+=configLine('header',k+': '+v);
  }
  if(req.method==='POST'){
    check(typeof opts.body==='string'||opts.body instanceof URLSearchParams,'请求正文无效。');
    input+=configLine('header','Expect:')+configLine('data-raw',String(opts.body));
  }
  return input;
}

export async function macRequest(url,opts,settings,launch=spawn){
  opts.signal?.throwIfAborted();
  const input=curlConfig(url,opts,settings.proxy);
  const child=launch('/usr/bin/curl',['-q','--silent','--no-buffer','--include','--suppress-connect-headers',
    '--proto','=https','--globoff','--connect-timeout','15','--config','-'],
    {stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/bin:/bin'},shell:false,signal:opts.signal});
  const closed=new Promise(resolve=>{
    child.once('error',()=>resolve(false));
    child.once('close',code=>resolve(code===0));
  });
  const stop=()=>{if(child.exitCode===null&&!child.killed)child.kill();};
  child.stdin.on('error',stop);
  child.stdin.end(input,'utf8');
  const chunks=child.stdout[Symbol.asyncIterator]();
  let prefix=Buffer.alloc(0);
  try{
    let status,headers;
    do{
      let end;
      while((end=prefix.indexOf('\r\n\r\n'))<0){
        check(prefix.length<65536,networkError);
        const next=await chunks.next();
        check(!next.done,networkError);
        prefix=Buffer.concat([prefix,next.value]);
      }
      check(end<65536,networkError);
      const lines=prefix.subarray(0,end).toString('latin1').split('\r\n');
      prefix=prefix.subarray(end+4);
      const match=/^HTTP\/[\d.]+ (\d{3})(?: |$)/.exec(lines.shift());
      check(match,networkError);status=Number(match[1]);
      headers=new Headers();
      for(const line of lines){
        const at=line.indexOf(':');
        if(at>0&&/^(content-type|content-length|x-request-id|retry-after|x-ratelimit-reset|x-ratelimit-remaining)$/i.test(line.slice(0,at))){
          headers.set(line.slice(0,at),line.slice(at+1).trim());
        }
      }
    }while(status>=100&&status<200);
    check(status>=200&&status<=599&&(status<300||status>=400),'不允许外部请求发生重定向。');
    if(status===204||status===205){stop();return new Response(null,{status,headers});}
    const body=new ReadableStream({
      async pull(controller){
        try{
          if(prefix.length){controller.enqueue(prefix);prefix=Buffer.alloc(0);return;}
          const next=await chunks.next();
          if(!next.done){controller.enqueue(next.value);return;}
          check(await closed,networkError);
          controller.close();
        }catch{stop();controller.error(opts.signal?.reason||new FriendlyError(networkError));}
      },
      cancel:stop
    });
    return new Response(body,{status,headers});
  }catch(error){
    stop();
    throw opts.signal?.reason||(error instanceof FriendlyError?error:new FriendlyError(networkError));
  }
}

export function createNetwork({platform=process.platform,read=readSettings,send=macRequest,desktop,
  local=localRequest,other=fetch}={}){
  async function plan(hostname){
    if(desktop)return {mode:'electron'};
    if(platform!=='darwin')return {mode:'node'};
    try{return route(await read(),hostname);}catch{return {mode:'unknown'};}
  }
  async function describe(){
    const {mode}=await plan('auth.openai.com');
    return {label:labels[mode],blocked:['auto','unknown'].includes(mode)};
  }
  async function http(address,opts={}){
    const url=new URL(address);
    check(!url.username&&!url.password,'地址无效。');
    const options={...opts,redirect:'error',credentials:'omit'};
    if(url.origin==='http://127.0.0.1:11434')return local(url,options);
    if(/^https:\/\/(us|eu)\.i\.posthog\.com\/i\/v0\/e\/$/.test(String(address))){
      check(options.method==='POST'&&typeof options.body==='string'&&options.body.length<1024&&
        [...new Headers(options.headers).keys()].every(key=>key==='content-type'),'统计请求无效。');
      options.headers={'Content-Type':'application/json'};
    }else if(!external.has(url.origin))options.headers=archiveHeaders(url,options,String(address));
    const settings=await plan(url.hostname);
    options.signal?.throwIfAborted();
    if(settings.mode==='node')return other(url.href,options);
    if(settings.mode==='electron')return desktop(url.href,options);
    if(['auto','unknown'].includes(settings.mode))throw new FriendlyError(labels[settings.mode]);
    return send(url,options,settings);
  }
  return {describe,http};
}
