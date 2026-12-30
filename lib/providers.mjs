import {check, FriendlyError, jsonResponse} from './state.mjs';
import {RESOURCE} from './auth.mjs';
const LOCAL='http://127.0.0.1:11434/api';
const noLocal='未连接到 Ollama。请先在这台电脑打开 Ollama，再刷新模型列表。';
const noCloud='暂时无法连接 OpenAI。请检查网络和登录状态。';

async function* rows(stream){
  check(stream,'模型没有返回数据。');
  const decoder=new TextDecoder();
  let pending='';
  for await(const bytes of stream) {
    pending+=decoder.decode(bytes,{stream:true});
    const lines=pending.split(/\r?\n/);pending=lines.pop();
    for(const line of lines)yield line;
    check(pending.length<4e6,'模型返回的单条消息过长。');
  }
  pending+=decoder.decode();
  if(pending)yield pending;
}
async function* events(stream){
  let lines=[];
  for await(const line of rows(stream)) {
    if(line===''){if(lines.length)yield lines.join('\n');lines=[];}
    else if(line.startsWith('data:'))lines.push(line.slice(5).trimStart());
  }
  if(lines.length)yield lines.join('\n');
}
function remoteError(status,code){
  if(status===429 || /usage_limit|rate_limit/.test(code||''))return new FriendlyError('ChatGPT 用量或频率达到限制，暂时不能继续。请管理用量或稍后重试。');
  if(status===401)return new FriendlyError('ChatGPT 授权失效，请重新连接。');
  if(status===403)return new FriendlyError('ChatGPT 未允许这次请求。请检查账号、工作区或所在地区是否支持。');
  if(/context|too_long/.test(code||''))return new FriendlyError('资料超出了该模型的上下文限制，请先缩短原文。');
  return new FriendlyError('ChatGPT 没有完成请求'+(status?'（HTTP '+status+'）':'')+'。请尝试其他可用模型或缩短输入。');
}
export async function consumeOpenAI(body,emit){
  let done=false,seen=false;
  for await(const data of events(body)){
    if(data==='[DONE]')break;
    const item=JSON.parse(data);
    if(item.type==='response.output_text.delta'||item.type==='response.refusal.delta'){
      if(typeof item.delta==='string'&&item.delta){emit(item.delta);seen=true;}
    }
    if(['error','response.failed','response.incomplete'].includes(item.type)){
      throw remoteError(0,item.response?.error?.code||item.code||item.error?.code);
    }
    if(item.type==='response.completed'){
      if(!seen){
        const full=(item.response?.output||[]).flatMap(o=>o.content||[]).map(c=>c.text||'').join('');
        if(full)emit(full);
      }
      done=true;break;
    }
  }
  check(done,'模型连接中断，结果未保存。请重试。');
}
export async function consumeOllama(body,emit){
  for await(const line of rows(body)){
    if(!line.trim())continue;
    const item=JSON.parse(line);
    check(!item.error,'Ollama 没有完成请求。请检查可用内存、模型和输入长度。');
    if(typeof item.message?.content==='string')emit(item.message.content);
    if(item.done){
      check(item.done_reason!=='length','模型输出达到上限，请缩短输入或分段处理。');
      return;
    }
  }
  throw new FriendlyError('本地模型连接中断，结果未保存。请重试。');
}
export function providers(auth,http=fetch) {
  async function call(url,opts,signal,media='') {
    const local=url.startsWith(LOCAL);
    let res;
    try {res=await http(url,{...opts,redirect:'error',signal});}
    catch(e){
      if(signal.aborted)throw signal.reason;
      if(e instanceof FriendlyError)throw e;
      throw new FriendlyError(local?noLocal:noCloud);
    }
    if(!res.ok){
      if(media && [400,413,415,422].includes(res.status))throw new FriendlyError('模型未能读取'+media+'。请切换到支持图片的模型，或减少图片大小和数量。');
      if(local)throw new FriendlyError('Ollama 请求失败（HTTP '+res.status+'）。请刷新本地模型或缩短材料。');
      const err=await jsonResponse(res).catch(()=>null);
      throw remoteError(res.status,err?.error?.code);
    }
    return res;
  }
  async function models(provider,account,signal) {
    const short=AbortSignal.any([signal,AbortSignal.timeout(17000)]);
    if(provider==='ollama'){
      const data=await jsonResponse(await call(LOCAL+'/tags',{},short));
      return (data.models||[]).filter(m=>m.name&&!m.remote_host&&!m.remote_model&&!/[-:]cloud($|[-:])/i.test(m.name))
        .map(m=>({id:m.name,name:m.name}));
    }
    check(provider==='chatgpt','请选择模型来源。');
    const key=await auth.access(account);
    const data=await jsonResponse(await call(RESOURCE+'/models',{headers:{Authorization:'Bearer '+key}},short),4e6);
    return (data.models||[]).filter(m=>m.visibility==='list'&&m.slug)
      .map(m=>({id:m.slug,name:m.display_name||m.slug,
        vision:Array.isArray(m.input_modalities)?m.input_modalities.some(v=>v==='image'||v==='input_image'):undefined}));
  }
  async function run(input,signal,emit) {
    const {provider,model,account,messages,rules}=input;
    const available=await models(provider,account,signal);
    const selected=available.find(m=>m.id===model);
    check(selected,'当前账号或电脑没有这个模型。请在模型设置中刷新。');
    const photo=input.kind==='photo',slides=input.slideImages||[];
    const images=photo?[input.source]:slides.map(s=>s.source);
    const media=photo?'照片':images.length?'课件图片':'';
    const noVision='当前模型不支持图片。请在「模型设置」中选择支持视觉输入的模型'+(slides.length?'，或取消课件附图':'')+'。';
    const [first,...rest]=messages;
    const headers={'Content-Type':'application/json'};
    if(provider==='chatgpt') {
      check(!media||selected.vision!==false,noVision);
      const key=await auth.access(account);
      headers.Authorization='Bearer '+key;
      const userInput=media?[{role:'user',content:[
        {type:'input_text',text:first.content},
        ...images.flatMap((image_url,i)=>[
          ...(photo?[]:[{type:'input_text',text:'〔第 '+slides[i].page+' 页〕'}]),
          {type:'input_image',image_url,detail:photo?'auto':'high'}
        ])
      ]},...rest]:messages;
      const res=await call(RESOURCE+'/responses',{method:'POST',headers,body:JSON.stringify({
        model,instructions:rules,input:userInput,stream:true,store:false
      })},signal,media);
      await consumeOpenAI(res.body,emit);
    }else{
      const details=await jsonResponse(await call(LOCAL+'/show',{method:'POST',headers,body:JSON.stringify({model})},signal),5e6);
      check(!details.remote_host&&!details.remote_model,'这里仅支持 Ollama 本地模型。');
      if(media)check(details.capabilities?.includes('vision')||(!details.capabilities&&
        (details.projector_info || details.details?.families?.includes('clip'))),noVision);
      const length=Object.entries(details.model_info||{}).find(([k])=>k.endsWith('.context_length'))?.[1] || 8192;
      const budget=Math.min(length,32768);
      const needed=Math.ceil(Buffer.byteLength(rules+messages.map(m=>m.content).join('\n'))/2)+1800+images.length*1900;
      check(needed<=budget,'资料可能超出当前本地模型的上下文，请先'+(slides.length?'减少附图或缩小页码范围':'选取较短段落')+'。');
      const options={num_ctx:Math.min(budget,Math.max(4096,Math.ceil(needed/2048)*2048))};
      const localInput=media?[{...first,images:images.map(s=>s.slice(s.indexOf(',')+1))},...rest]:messages;
      const res=await call(LOCAL+'/chat',{method:'POST',headers,body:JSON.stringify({
        model,stream:true,options,messages:[{role:'system',content:rules},...localInput]
      })},signal,media);
      await consumeOllama(res.body,emit);
    }
  }
  return {models,run};
}
