import {FriendlyError} from './state.mjs';

// Only inspect an ambiguous 403. Bound both the bytes and the time spent on
// a proxy's error page, including a stalled body or an endless chunk stream.
async function limitMessage(body){
  if(!body?.getReader)return false;
  let reader,timer;
  try{
    reader=body.getReader();
    const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve({done:true}),500);});
    const bytes=new Uint8Array(4096);
    let size=0;
    for(let n=0;n<32&&size<bytes.length;n++){
      const {value,done}=await Promise.race([reader.read(),timeout]);
      if(done)break;
      const part=value.subarray(0,bytes.length-size);
      bytes.set(part,size);size+=part.length;
    }
    let message=new TextDecoder().decode(bytes.subarray(0,size)).trim();
    if(message.startsWith('{')){
      try{message=JSON.parse(message)?.message;}
      catch{message=message.match(/^\{\s*"message"\s*:\s*"([^"]*)/)?.[1];}
    }
    return typeof message==='string'&&/\b(?:rate limit exceeded|exceeded (?:a |the |your )?(?:secondary |api )?rate limit|secondary rate limit|rate limited|too many requests|abuse detection mechanism)\b/i.test(message);
  }catch{return false;}
  finally{
    clearTimeout(timer);
    reader?.cancel().catch(()=>{});
    reader?.releaseLock();
  }
}

export function githubLimits(now=Date.now){
  let until=0;
  function error(time){
    const retry=new Date(until).toLocaleTimeString('zh-CN',{hour12:false});
    const seconds=Math.ceil((until-time)/1000);
    return Object.assign(new FriendlyError(
      `GitHub 访问次数受限。请在本地时间 ${retry} 后重试（还需 ${seconds} 秒），或在 GitHub 页导入已下载的源码 ZIP。`
    ),{limited:true});
  }
  function check(){
    const time=now();
    if(time<until)throw error(time);
  }
  async function inspect(response){
    const {status,headers}=response;
    const failed=status===403||status===429;
    if(!failed&&!response.ok)return;
    const empty=headers.get('x-ratelimit-remaining')==='0';
    if(!failed&&!empty)return;
    const retry=headers.get('retry-after')||'';
    const time=now();
    const after=/^\d{1,10}$/.test(retry)?time+Number(retry)*1000:
      / GMT$/i.test(retry)?Date.parse(retry):NaN;
    if(failed){
      if(status===403&&!empty&&!Number.isFinite(after)){
        if(!await limitMessage(response.body)){
          throw Object.assign(new FriendlyError(
            'GitHub 拒绝访问（HTTP 403）。请检查仓库是否公开，以及当前网络是否允许访问 GitHub。'
          ),{denied:true});
        }
      }else response.body?.cancel().catch(()=>{});
    }
    // A routine reset header with quota left does not describe a secondary
    // limit. Never shorten another in-flight request's cooldown.
    const reset=headers.get('x-ratelimit-reset');
    const primary=empty&&/^\d{1,10}$/.test(reset)?Number(reset)*1000:0;
    const target=Math.max(primary,Number.isFinite(after)?after:0);
    const wait=target>time?Math.min(target-time,86400000):60000;
    until=Math.max(until,time+wait);
    if(failed)throw error(time);
  }
  return {check,inspect};
}
