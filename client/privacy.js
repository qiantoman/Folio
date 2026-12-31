'use strict';
// Only the local service can contact PostHog. The standalone demo never calls it.
const Privacy=(()=>{
  let state={},accountMode='',timer=null,last=0;
  const active=()=>{last=Date.now();};
  function sync(){
    if(timer!==null){
      clearInterval(timer);timer=null;
      for(const type of ['pointerdown','keydown','wheel','visibilitychange'])document.removeEventListener(type,active);
    }
    if(!state.allowed||preview)return;
    active();
    for(const type of ['pointerdown','keydown','wheel','visibilitychange'])document.addEventListener(type,active,{passive:true});
    timer=setInterval(()=>{
      if(document.visibilityState==='visible'&&document.hasFocus()&&Date.now()-last<90000)track('minute');
    },60000);
  }
  function init(data){
    state=data.metrics||{};accountMode=data.accountMode;sync();
  }
  function track(event){
    if(state.allowed&&!preview)void api('metrics-local',{event}).catch(()=>{});
  }
  function line(){
    if(preview)return '';
    const ask=state.available&&!state.answered;
    return `<div class="privacyLine">${ask?tr('愿意分享匿名使用统计吗？默认关闭。','Share anonymous usage stats? Off by default.'):''}
      <button data-act="privacy-open">${ask?tr('查看并选择','Review options'):tr('隐私与统计','Privacy & usage')}</button>
      ${ask?'<button data-act="privacy-off">'+tr('不用了','No thanks')+'</button>':''}</div>`;
  }
  function open(){
    panel='privacy';
    const note=accountMode==='session'?tr('桌面账号已加密。网页版单独登录，仅本次启动有效。','Your desktop account is protected. Web sign-ins last until the local service stops.'):
      accountMode==='vault'?tr('桌面版借助系统钥匙串加密登录信息。正式签名版联网检查更新。','The desktop app uses Keychain to protect sign-in data. Signed releases check for updates online.'):
      tr('网页版登录信息保存在本机账号文件中。请勿分享个人数据目录。','The web launcher stores sign-in details in a local account file. Keep the data folder private.');
    modal(`<div class="sectionhead"><h2>${tr('隐私与统计','Privacy & usage')}</h2>${btn('close','X',tr('关闭','Close'))}</div>
      <div class="privacyInfo">
        <h3>${tr('阅读资料','Reading material')}</h3>
        <p>${tr('文件由本机解析。使用云端 AI 时，选定内容、指令和必要的上下文会发给模型服务商。通过网址读取仓库会访问 GitHub。','Files are parsed locally. Cloud AI receives the selected material, instructions and relevant context. Importing a repository by URL contacts GitHub.')}</p>
        <p>${note}</p>
        <h3>${tr('可选使用统计','Optional analytics')} · ${state.allowed?tr('已开启','On'):tr('已关闭','Off')}</h3>
        <p>${tr('同意后，PostHog 将收到版本、活跃次数和分钟数、示例与功能类别、生成结果状态和耗时范围。第 7 天是否回来由设备本地计算。','If enabled, PostHog receives the version, activity counts and minutes, demo and feature categories, generation status and duration range. Day 7 returns are calculated locally.')}</p>
        <p>${tr('不含账号、文件、网址、对话、自定义指令或固定设备编号。网络连接会暴露 IP 给服务商。关闭即停止发送，清除本机计数，不影响已发送数据。','No account, files, URLs, conversations, prompts or stable device ID. The service sees the connection IP. Turning this off stops reporting and clears local counters, not previously sent data.')}</p>
        ${!state.available?'<p>'+tr('此版本未连接统计服务，不会发送统计。','Analytics is not configured in this build. No usage data is sent.')+'</p>':''}
      </div>
      <div class="privacyActions">${!state.available?'<button class="secondary" data-act="close">'+tr('知道了','Done')+'</button>':
        '<button class="secondary" data-act="privacy-off">'+(state.allowed?tr('关闭统计','Turn off analytics'):tr('保持关闭','Keep off'))+'</button>'+
        (state.allowed?'':'<button class="secondary" data-act="privacy-on">'+tr('同意并开启','Allow analytics')+'</button>')}</div>`);
  }
  async function handle(act){
    if(preview||busy)return;
    if(act==='privacy-open')return open();
    if(act!=='privacy-off'&&act!=='privacy-on')return;
    if(act==='privacy-on'&&(!state.available||panel!=='privacy'))return;
    const next=await api('metrics-consent',{allowed:act==='privacy-on'});
    state=next;sync();
    if(panel==='privacy')dismiss();
    if(page==='home')home();
    toast(state.allowed?tr('使用统计已开启','Analytics on'):tr('使用统计已关闭','Analytics off'));
  }
  return {line,init,handle,track};
})();
