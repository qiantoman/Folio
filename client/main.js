'use strict';
// Vanilla renderer. No access to Node, shell, credentials, or raw filesystem paths.
const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
const $=q=>document.querySelector(q);
const root=$('#content'),dialog=$('#dialog');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>n.toLocaleString('en-US');
const icon=(name,cls='')=>'<svg aria-hidden="true" class="ic '+cls+'" viewBox="0 0 24 24">'+(shapes[name]||'')+'</svg>';
shapes.Git='<circle cx="6" cy="5" r="3"/><circle cx="6" cy="19" r="3"/><circle cx="18" cy="6" r="3"/><path d="M6 8v8m12-7c0 7-12 2-12 7"/>';
document.querySelectorAll('i[data-icon]').forEach(i=>i.outerHTML=icon(i.dataset.icon));
const languages=['简体中文','English','繁體中文','日本語','Español','Français','Deutsch','한국어'];
const languageName=lang=>globalThis.FolioEnglish?
  (['Simplified Chinese','English','Traditional Chinese','Japanese','Spanish','French','German','Korean'][languages.indexOf(lang)]||lang):lang;
const limit=60000;
let actions,githubActions,modes,fileActions,customAction,allActions;
function actionLabels(){
  actions=[
    ['explain','BookOpen',tr('讲解','Explain'),tr('拆解概念，结合实例','See how it works')],
    ['summary','ListCollapse',tr('总结','Summarize'),tr('提炼重点与结论','Find the key points')],
    ['translate','Languages',tr('翻译','Translate'),tr('翻译全文，保留结构','Keep the original structure')]
  ];
  githubActions=[
    ['explain','BookOpen',tr('讲解项目','Explain project'),tr('跟着一次调用读源码','Trace one input to its output')],
    ['route','NotebookText',tr('智能阅读','Guided reading'),tr('分章阅读或跟随执行','Read in chapters or step through')],
    ['map','Network',tr('项目地图','Project map'),tr('切换文件与逻辑视图','Explore files and dependencies')]
  ];
  modes=[['file','FileText',tr('文件','File')],['photo','Image',tr('照片','Photo')],['github','Git','GitHub'],['text','Type',tr('文本','Text')]];
  fileActions=[actions[0],Deck.action,actions[2]];
  customAction=['custom','Sparkles',tr('自定义 Skill','Custom skill')];
  allActions=[...actions,...githubActions,Deck.action,customAction,['trace','CirclePlay',tr('跟随执行','Walkthrough')]];
}
actionLabels();
const keyFor=id=>allActions.find(a=>a[0]===id)||actions[0];
const labelFor=r=>r.action==='custom'?(r.skill?.name||r.skillName||customAction[2]):
  r.action==='slides'?(Deck.modes[r.study]||Deck.action[2]):keyFor(r.action)[2];
const badge=id=>'<span class="badge '+id+'">'+icon(keyFor(id)[1])+'</span>';
const btn=(act,i,title)=>`<button class="iconbtn" title="${esc(title)}" aria-label="${esc(title)}" data-act="${act}">${icon(i)}</button>`;
const op=(id,label,active)=>`<option value="${esc(id)}" ${id===active?'selected':''}>${esc(label)}</option>`;
const tabs=(items,selected,action,disabled=false)=>`<div class="switcher">${items.map(([id,symbol,title])=>
  `<button data-act="${action}" data-id="${id}" aria-pressed="${selected===id}" class="tab ${selected===id?'active':''}" ${disabled?'disabled':''}>${icon(symbol)}${title}</button>`).join('')}</div>`;
const spin=()=>icon('LoaderCircle','spinner');
const sourceIcon=kind=>kind==='photo'?'Image':kind==='github'?'Git':kind==='text'?'Type':'FileText';
const langPicker=(disabled=false)=>`<label class="target"><span>${tr('输出语言','Answer language')}</span><span class="selectwrap"><select id="language" aria-label="${tr('输出语言','Answer language')}" ${disabled?'disabled':''}>${languages.map(l=>op(l,languageName(l),prefs.language)).join('')}</select>${icon('ChevronDown')}</span></label>`;
const example={
  kind:'file',title:'Binary Search.md',sample:true,
  source:'Binary Search\n\nBinary search looks for a target in a sorted array. It checks the middle element and discards half of the remaining search space after each comparison.\n\nFor example, consider the numbers [2, 4, 7, 10, 13, 18, 21]. To find 13, start with 10. Since 13 is greater, only [13, 18, 21] remains. Compare with 18 and then with 13. The target is found in three comparisons.\n\nThe time complexity is O(log n). An iterative implementation uses O(1) extra space.'
};
const examples={
  explain:'## 二分查找为什么这么快？\n想象你在一本按页码排列的书里找第 73 页。你会先翻到中间，看页码偏大还是偏小。二分查找也利用了这个规律。\n\n### 用原文的数字试一次\n我们要在 `[2, 4, 7, 10, 13, 18, 21]` 里找 **13**。\n\n1. 中间是 **10**。13 比它大，排除 10 和左边所有数字。\n2. 剩下 `[13, 18, 21]`。中间是 **18**，排除 18 和 21。\n3. 只剩 **13**，找到了。\n\n### 为什么要求有序？\n只有数字已经排好序，你才能通过一次比较确定哪一半可以排除。每次候选数量大约减半，所以时间复杂度是 **O(log n)**。',
  summary:'## 核心结论\n二分查找利用数组的有序性，每次比较排除约一半候选元素。\n\n- **前提**　数组已排序。\n- **示例**　在 7 个数中查找 13，依次比较 10、18 和 13。\n- **效率**　时间复杂度为 O(log n)，迭代实现的额外空间为 O(1)。',
  translate:'## 二分查找\n二分查找在有序数组中寻找目标值。它检查中间元素，每次比较后都会排除剩余搜索范围中的一半。\n\n例如，给定数字 `[2, 4, 7, 10, 13, 18, 21]`。要查找 13，先从 10 开始。由于 13 大于 10，只剩下 `[13, 18, 21]`。接着与 18 比较，再与 13 比较。经过三次比较就能找到目标值。\n\n时间复杂度为 O(log n)。迭代实现使用 O(1) 的额外空间。'
};

function sampleAnswer(action){
  if(!globalThis.FolioEnglish||action==='translate')return examples[action];
  return action==='summary'?'## Key idea\nBinary search halves the remaining range in a sorted array. To find 13, compare 10, then 18, then 13. The search takes **O(log n)** comparisons.':
    '## Why half the array can go\nIn a sorted list, every value left of 10 is at most 10. To find 13, skip that whole section, including 10. Compare the middle of the remaining section with 13 and repeat until a match is found or no values remain.';
}

const preview=location.protocol==='file:'||document.documentElement.hasAttribute('data-preview');
let session='';
if(!preview){
  session=location.hash.slice(1)||sessionStorage.getItem('folioSession')||'';
  if(session)sessionStorage.setItem('folioSession',session);
  history.replaceState(null,'',location.pathname);
}
const headers={'Content-Type':'application/json','X-Folio-Session':session};
let prefs={uiLanguage:'zh-CN',fontSize:17,fontWeight:500,language:languages[0],theme:'light',history:true,provider:'chatgpt',model:''};
let auth={accounts:[]},recent=[],page='home',mode='file',typed='',address='',panel='',result=null;
let selectedFile=null,selectedPhoto=null,previousPhoto=null,repo=null,busy='',hint='',toastTimer,importRev=0,controller=null,job='',catalog=[],refreshSeq=0;
let pendingAction='',provider='',whichModel='',connectMessage='',loading=false,watcher=null;
let network=null;
const account=()=>auth.accounts.find(x=>x.id===auth.active);
const useGPT=()=>prefs.model && prefs.provider==='chatgpt' && account()?.enabled;
const current=()=>prefs.provider==='chatgpt'&&!useGPT()?'':prefs.model;
const notice=()=>useGPT()?`<div class="chatgptUsage">${tr('正在使用 ChatGPT 套餐','Using your ChatGPT plan')}<button class="link" data-act="manage">${tr('管理用量','Manage usage')} ${icon('ExternalLink')}</button></div>`:'';
const toast=text=>{
  const el=$('#toast');clearTimeout(toastTimer);el.textContent=Messages.local(text);el.classList.add('show');
  toastTimer=setTimeout(()=>el.classList.remove('show'),3400);
};
async function api(name,data={},signal) {
  if(preview)throw new Error(tr('此处为离线预览。请启动 Folio 后使用模型和仓库功能。','Start the local web version to connect a model or open a repository.'));
  let r;
  const body=name==='repository-zip'?
    {headers:{...headers,'Content-Type':'application/zip','X-Folio-Name':encodeURIComponent(data.name.slice(0,180).toWellFormed())},body:data}:
    {headers,body:JSON.stringify(data)};
  try{r=await fetch('/api/'+name,{method:'POST',...body,signal});}
  catch{throw new Error(tr('本机服务连接已断开，请重新启动 Folio。','The local service disconnected. Restart Folio.'));}
  const info=await r.json();
  if(!r.ok)throw new Error(info.error || tr('当前窗口已失效，请返回启动时打开的窗口。','Use the window that opened when Folio started.'));
  return info;
}
async function preference(fields){
  Object.assign(prefs,fields);
  if(!preview)await api('preferences',fields);
}
// Interface language and reading appearance are independent of answer language.
const sizes=[15,17,19,21],weights=[400,500,600];
function appearance(){
  const html=document.documentElement;
  html.dataset.fontSize=String(sizes.includes(prefs.fontSize)?prefs.fontSize:17);
  html.dataset.fontWeight=String(weights.includes(prefs.fontWeight)?prefs.fontWeight:500);
}
function localize(){
  globalThis.FolioEnglish=prefs.uiLanguage==='en';
  actionLabels();
  document.documentElement.lang=tr('zh-CN','en');
  document.title=tr('Folio · 阅读工作台','Folio · Reading workspace');
  $('#brand').title=tr('返回工作台','Back to workspace');
  $('#navigation').setAttribute('aria-label',tr('主导航','Main navigation'));
  $('#homeNav').innerHTML=icon('PanelsTopLeft')+tr('工作台','Workspace');
  $('#histNav').innerHTML=icon('History')+tr('历史记录','History');
  $('#drop').innerHTML='<div>'+icon('FileUp')+tr('松开以导入文件','Drop to import')+'</div>';
  $('#uiLanguage').value=tr('zh-CN','en');
  $('#model').title=tr('模型设置','Model settings');
  for(const [id,label] of [['#typeSettings',tr('阅读字体','Reading preferences')],['#uiLanguage',tr('界面语言','Interface language')]]){
    const el=$(id);el.title=label;el.setAttribute('aria-label',label);
  }
  appearance();
}
function typePanel(){
  panel='type';
  const currentSize=Number(document.documentElement.dataset.fontSize);
  const currentWeight=Number(document.documentElement.dataset.fontWeight);
  const group=(name,values,selected,labels)=>values.map((v,i)=>
    `<button data-act="${name}" data-id="${v}" aria-pressed="${v===selected}">${labels[i]}</button>`).join('');
  modal(`<div class="typePanel">
    <div class="sectionhead"><h2>${tr('阅读字体','Reading preferences')}</h2>${btn('close','X',tr('关闭','Close'))}</div>
    <div class="fontSample">${tr('每比较一次，查找范围就缩小一半。','Each comparison halves the search range.')}<code>return values[mid]</code></div>
    <h3>${tr('正文字号','Text size')}</h3>
    <div class="fontChoices">${group('type-size',sizes,currentSize,sizes.map(n=>n+' px'))}</div>
    <h3>${tr('字重','Weight')}</h3>
    <div class="fontChoices">${group('type-weight',weights,currentWeight,tr(['常规','中等','加粗'],['Regular','Medium','Bold']))}</div>
    <p>${tr('应用于原文、源码和回答。课件原页保持原版式。','Applies to text, code and answers. Slide layouts stay intact.')}</p>
    <div class="row between"><button class="textbtn" data-act="type-reset">${tr('恢复默认','Reset defaults')}</button>
    <button class="primary" data-act="close">${tr('完成','Done')}</button></div>
  </div>`);
}
async function updateType(act,id){
  if(act==='type-settings')return typePanel();
  if(panel!=='type')return;
  const value=Number(id);
  const fields=act==='type-reset'?{fontSize:17,fontWeight:500}:
    act==='type-size'&&sizes.includes(value)?{fontSize:value}:
    act==='type-weight'&&weights.includes(value)?{fontWeight:value}:null;
  if(!fields)return;
  await preference(fields);
  appearance();
  typePanel();
  dialog.querySelector?.('[data-act="'+act+'"]'+(id?'[data-id="'+value+'"]':''))?.focus();
}
async function switchInterface(value){
  if(!['zh-CN','en'].includes(value)||controller||busy){
    $('#uiLanguage').value=tr('zh-CN','en');return;
  }
  const search=page==='history'?$('#search')?.value:'';
  const follow=page==='reader'?$('#ask')?.value:'';
  const attach=page==='reader'?$('#askSlide')?.checked:false;
  const scroll=page==='reader'?$('#answer')?.scrollTop:0;
  await preference({uiLanguage:value});
  localize();
  if(selectedFile?.sample&&selectedFile.deck){
    const old=selectedFile.deck;
    selectedFile=Deck.sample();selectedFile.deck.current=old.current;selectedFile.deck.textMode=old.textMode;
    old.view?.close();
  }else if(selectedFile?.deck)Deck.refresh(selectedFile);
  if(page==='home'){home();return;}
  if(page==='history'){
    showHistory();
    if(search){$('#search').value=search;filterHistory(search);}
    return;
  }
  if(result.sample){
    const r=result;
    if(r.slideView){
      const sample=selectedFile?.sample&&selectedFile.deck?selectedFile:Deck.sample();
      const where=r.slideView.current;
      await execute(r.action,{...sample,study:r.study,focusPage:r.focusPage||where});
      if(result.slideView.current!==where)await Deck.handle('deck-jump',String(where));
      if(r.slideView.textMode)await Deck.handle('deck-text');
    }else await execute(r.action,taskFor(r));
    return;
  }
  viewResult();
  if(follow&&$('#ask'))$('#ask').value=follow;
  if(attach&&$('#askSlide'))$('#askSlide').checked=true;
  if(scroll!=null&&$('#answer'))$('#answer').scrollTop=scroll;
}
function paintHeader(){
  $('#uiLanguage').disabled=!!(controller||busy);
  document.documentElement.dataset.theme=prefs.theme;
  $('#theme').innerHTML=icon(prefs.theme==='dark'?'Sun':'Moon');
  $('#theme').title=prefs.theme==='dark'?tr('使用浅色模式','Use light mode'):tr('使用深色模式','Use dark mode');
  $('#theme').setAttribute('aria-label',$('#theme').title);
  $('#histNav').classList.toggle('active',page==='history');
  $('#homeNav').classList.toggle('active',page!=='history');
  $('#model').innerHTML=`<span class="light ${current()?'on':''}"></span><span>${esc(current() || (preview?tr('离线预览','Offline preview'):tr('连接模型','Connect model')))}</span>${icon('ChevronDown')}`;
}
function pickSource(){
  if(mode==='file')return selectedFile;
  if(mode==='photo')return selectedPhoto;
  if(mode==='github')return repo;
  return typed.trim()?{kind:'text',title:typed.trim().split(/\r?\n/)[0].slice(0,36),source:typed}:null;
}
function showError(message){
  if(panel==='models'){connectMessage=message;modelPanel();return;}
  if(page==='home'){
    hint=message;const node=$('#hint');if(node){node.textContent=Messages.local(message);node.hidden=!message;return;}
  }
  toast(message);
}
function photoButton(doc){
  return `<button class="photoFrame" data-act="expand-photo" aria-label="${tr('放大查看照片','Enlarge photo')}">
    <img src="${esc(doc.source)}" alt="${esc(doc.title)}">
    <span>${icon('Maximize2')} ${tr('查看大图','Enlarge')}</span></button>`;
}
function previewPhoto(doc){
  return `<div class="sourceArea">
    <div class="previewtop">
      <div class="row shrink">${icon('Image')}<div class="name cut" title="${esc(doc.title)}">${esc(doc.title)}</div>
       ${doc.sample?`<span class="pill">${tr('示例截图','Sample image')}</span>`:''}</div>
      <div class="right"><button class="textbtn" data-act="pick-photo">${tr('更换照片','Replace photo')}</button>${btn('remove','X',tr('移除照片','Remove photo'))}</div>
    </div>
    ${photoButton(doc)}
    <div class="photoMeta">
      <span>${doc.width} × ${doc.height} px</span>
      ${doc.sample?tr('示例不消耗额度','No model usage'):preview?tr('仅在本机预览','Local preview'):prefs.history?
        `<label><input type="checkbox" id="keepPhoto" ${doc.keepPhoto?'checked':''}>${tr('在本机历史中保留照片和回答','Save the photo and answer in local history')}</label>`:tr('本机历史已关闭','Local history is off')}
    </div>
  </div>`;
}
function previewSource(doc){
  if(doc.deck)return Deck.previewBox(doc);
  if(doc.kind==='photo')return previewPhoto(doc);
  if(doc.kind==='github')return Repo.workspace(doc);
  return `<div class="sourceArea">
    <div class="previewtop">
      <div class="row shrink">${icon(sourceIcon(doc.kind))}<div class="name cut" title="${esc(doc.title)}">${esc(doc.title)}</div>
        ${doc.sample?`<span class="pill">${tr('示例','Sample')}</span>`:''}</div>
      <div class="right"><span class="muted" id="count">${fmt(doc.source.length)} ${tr('字','characters')}</span>${btn('remove','X',tr('移除资料','Remove file'))}</div>
    </div>
    <textarea aria-label="${tr('预览原文','Preview source')}" class="sourceBody" id="original" spellcheck="false" ${doc.sample?'readonly':''}>${esc(doc.source)}</textarea>
  </div>`;
}
function inputArea(){
  if(busy)return `<div class="bed">${spin()}<p class="desc">${esc(busy)}</p><button class="textbtn" data-act="cancel-import">${tr('取消','Cancel')}</button></div>`;
  if(mode==='text')return `<div class="typed bed">
    <textarea id="typed" spellcheck="false" placeholder="${tr('在这里输入或粘贴一段文字…','Type or paste text here…')}" aria-label="${tr('输入文本','Enter text')}">${esc(typed)}</textarea>
    <div class="sectionhead"><span class="muted" id="count">${fmt(typed.length)} / 60,000 ${tr('字','characters')}</span>${clipTools("typed")}<button class="textbtn" data-act="clear-text">${tr('清空','Clear')}</button></div></div>`;
  const doc=pickSource();
  if(doc)return previewSource(doc);
  if(mode==='photo')return `<button id="zone" class="bed" data-act="pick-photo">${$('#pictures').innerHTML}
    <span class="dropMain">${tr('拖入照片，或','Drop a photo or ')}<span class="link">${tr('点击选择照片','choose a photo')}</span></span>
    <span class="dropSub">${tr('JPG、PNG、WebP · 支持 ⌘V 粘贴截图 · 单张不超过 20 MB','JPG, PNG or WebP · Paste with ⌘V · Up to 20 MB')}</span></button>`;
  if(mode==='github')return `<div class="bed"><div class="gform">
    <span class="centerIcon">${icon('Git')}</span>
    <div class="row"><input id="github" aria-label="${tr('GitHub 仓库地址','GitHub repository URL')}" placeholder="https://github.com/owner/repo" autocomplete="off" spellcheck="false" value="${esc(address)}">
    <button class="primary" data-act="importRepo">${tr('导入仓库','Open repository')} ${icon('ArrowRight')}</button></div>
    <div class="repoImportTools">${clipTools("github")}
      <button class="textbtn" data-act="pick-zip" title="${tr('选择 GitHub 下载的源码 ZIP，最大 16 MB','Choose a GitHub source archive, up to 16 MB')}">${icon('FolderOpen')}${tr('导入 ZIP','Import ZIP')}</button></div>
    <p>${tr('粘贴公开仓库链接，或拖入源码 ZIP（≤ 16&nbsp;MB）。','Paste a public repository URL or drop a source ZIP (up to 16&nbsp;MB).')}</p>
  </div></div>`;
  return `<button id="zone" class="bed" data-act="pick">${$('#folder').innerHTML}
    <span class="dropMain">${tr('拖入文件，或','Drop a file or ')}<span class="link">${tr('点击选择文件','choose a file')}</span></span>
    <span class="dropSub">${preview?tr('离线预览支持 PPTX、DOCX、TXT 和代码文件','Offline preview supports PPTX, DOCX, TXT and code'):tr('支持 PPTX、PDF、DOCX、Markdown、TXT 和代码文件','PPTX, PDF, DOCX, Markdown, TXT and code')}</span></button>`;
}
function home(){
  page='home';paintHeader();
  const doc=pickSource(),sample=doc?.sample;
  const tools=mode==='github'?githubActions:mode==='file'&&(!doc||doc.deck)?fileActions:actions;
  const browsing=mode==='github'&&repo&&!busy;
  root.innerHTML=`<div class="shell${browsing?' repoHome':''}">
    <div class="intro"><h1>${mode==='github'?tr('今天想读哪个项目？','Which project are you exploring?'):tr('今天想读点什么？','What are you reading?')}</h1>
      <p>${mode==='github'?tr('从一个仓库出发，读懂代码和模块之间的关系。','Trace how a project works, from its entry point to its output.'):tr('用你自己的 AI，讲解、总结或翻译手边的资料。','Use your own AI to explain, summarize or translate.')}</p>
    </div>
    <section class="surface import" aria-label="${tr('导入资料','Add material')}">
      <div class="sectionhead">${tabs(modes,mode,'mode',!!busy)}
       <div class="importBtns">${mode==='github'?'':sample?`<button class="textbtn" data-act="remove">${tr('退出示例','Exit sample')}</button>`:
       `<button class="textbtn" data-act="${mode==='file'?'deck-example':'example'}" ${busy?'disabled':''}>${icon('CirclePlay')}${mode==='file'?tr('试试课件','Try slides'):tr('试试示例','Try a sample')}</button>`}</div>
      </div>
      ${inputArea()}
      <div id="hint" role="alert" class="hint" ${hint?'':'hidden'}>${esc(Messages.local(hint))}</div>
    </section>
    <div class="toolhead"><h2>${tr('快捷操作','Quick actions')}</h2>${Skills.toolbar()}${sample?`<span class="muted">${tr('预制示例 · 简体中文','Sample · English')}</span>`:langPicker()}</div>
    <section class="tiles" aria-label="${tr('快捷操作','Quick actions')}">${tools.map(([id,i,title,sub])=>`
      <button class="surface tile" data-act="execute" data-id="${id}" ${busy?'disabled':''}>${badge(id)}
      <span><strong>${title}</strong><small>${sub}</small></span>${icon('ArrowUpRight')}</button>`).join('')}</section>
    ${Skills.buttons(!!busy)}
    ${notice()}
    <div class="safe">${icon('ShieldCheck')}${sample?tr('示例内容已预置，不会调用模型或消耗额度。','Sample answers are built in. No model usage.'):preview?tr('离线预览 · 预制示例无需登录，使用自己的模型请启动网页版。','Offline preview · Start the local web version to use your own model.'):mode==='github'?tr('勾选源码用于讲解和智能阅读。项目地图仅在本机生成。','Select files to explain or explore. Project maps are created locally.'):mode==='photo'?tr('照片在本机预处理。使用讲解、总结或翻译时，需选择支持图片的模型。','Photos are prepared locally. Choose a model that can read images.'):tr('原文在本机解析，点击操作后才会发送给所选模型。','Files stay on this device until you run an action.')}</div>
  </div>`;
  if(doc?.deck&&!busy)SlideViewer.mount($('#deckHomePage'),doc.deck);
  if(browsing)Repo.reveal(repo);
}
function showHistory(){
  page='history';paintHeader();
  root.innerHTML=`<div class="shell"><div class="historyHead"><h1>${tr('历史记录','History')}</h1>
    ${recent.length?`<button data-act="clear-all" class="textbtn">${icon('Trash2')}${tr('清空记录','Clear history')}</button>`:''}</div>
    <p class="desc">${prefs.history?tr('最近 30 条处理记录仅保存在这台电脑上。','Your last 30 sessions are stored on this device.'):tr('已暂停保存新记录。','Saving new sessions is paused.')}</p>
    <div class="searchBar">${icon('Search')}<input type="search" id="search" aria-label="${tr('搜索记录','Search history')}" placeholder="${tr('搜索资料、操作或模型','Search files, actions or models')}"></div>
    <div id="list"></div></div>`;
  filterHistory('');
}
function filterHistory(query){
  const q=query.trim().toLowerCase();
  const filtered=recent.filter(x=>[x.title,x.excerpt,labelFor(x),x.model].join(' ').toLowerCase().includes(q));
  $('#list').innerHTML=filtered.map(x=>{
    const stamp=new Date(x.time).toLocaleString(tr('zh-CN','en-US'),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
    return `<div class="surface historyItem"><button class="row" data-act="record" data-id="${esc(x.id)}">
      ${badge(x.action)}<div class="stack"><strong class="cut">${esc(x.title)}</strong>
      <small class="cut">${esc(labelFor(x))} · ${esc(languageName(x.language))} · ${esc(x.model)}</small></div>
      <time>${esc(stamp)}</time></button>
      <button class="iconbtn" data-act="delete" data-id="${esc(x.id)}" title="${tr('删除记录','Delete session')}" aria-label="${tr('删除记录','Delete session')}">${icon('Trash2')}</button></div>`;
  }).join('')||`<div class="surface empty"><span class="badge">${icon(q?'SearchX':'History')}</span>
    <h2>${q?tr('没有匹配的记录','No matching sessions'):tr('还没有处理记录','No history yet')}</h2><p class="muted">${q?tr('换一个关键词试试。','Try another search.'):tr('处理过的资料和结果可以在这里重新打开。','Your saved sessions will appear here.')}</p>
    <button data-act="home" class="secondary">${tr('回到工作台','Back to workspace')}</button></div>`;
}

// All prose is escaped before insertion. No remote content, live HTML or links.
function markdown(value,snapshot,slideView){
  const format=text=>esc(text).replace(/`([^`\n]+)`/g,'<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>');
  const inline=text=>slideView?Deck.cite(text,slideView,format):snapshot?Repo.cite(text,snapshot,format):format(text);
  let html='',code=null;
  for(const line of value.split(/\r?\n/)){
    if(/^```/.test(line)){
      if(code!==null){html+='<pre>'+esc(code.join('\n'))+'</pre>';code=null;}
      else code=[];
      continue;
    }
    if(code!==null){code.push(line);continue;}
    const h=line.match(/^(#{1,6})\s+(.+)$/),li=line.match(/^\s*([*+-]|\d+[.)])\s+(.+)/);
    if(h){const tag=h[1].length<3?'h2':'h3';html+='<'+tag+'>'+inline(h[2])+'</'+tag+'>';}
    else if(li)html+='<div class="bullet"><span>'+(li[1].length===1?'•':li[1])+'</span><span>'+inline(li[2])+'</span></div>';
    else if(line.startsWith('> '))html+='<blockquote>'+inline(line.slice(2))+'</blockquote>';
    else if(line.trim())html+='<p>'+inline(line)+'</p>';
  }
  if(code!==null)html+='<pre>'+esc(code.join('\n'))+'</pre>';
  return html;
}
function viewResult(){
  page='reader';paintHeader();
  const r=result,desc=labelFor(r),running=!!controller;
  if(r.workspace&&['route','map','trace'].includes(r.action))return Study.render(r,running);
  const photo=r.kind==='photo',deck=Deck.restore(r);
  const tab=r.action==='slides'&&r.study!=='summary'?'':r.action;
  const content=r.turns.map((t,i)=>(t.question?'<p class="bubble">'+esc(t.question)+'</p>':'')+
    Deck.answer(t.answer,r,i===0)+(i===0&&r.action==='explain'&&r.snapshot?Repo.audit(r.snapshot,t.answer):'')).join('');
  root.innerHTML=`<div class="reader${r.workspace?' repoReader':''}">
    ${r.kind==='github'?Study.head(r,running):`<div class="sectionhead">
      <button class="textbtn" data-act="back" ${running?'disabled':''}>${icon('ArrowLeft')}${r.parent?tr('返回原讲解','Back to explanation'):r.fromHistory?tr('返回历史记录','Back to history'):tr('返回工作台','Back to workspace')}</button>
      <div class="taskgroup">${tabs(deck?fileActions:actions,tab,'other',running)}
       ${r.sample?`<span class="pill">${tr('预制示例','Sample')}</span>`:langPicker(running)}</div>
    </div>`}
    <div class="panes"><section class="surface pane${r.workspace?' repoPane':''}">
      ${r.workspace?Repo.workspace(r.workspace,true,running):`<div class="subhead"><div class="row shrink">${icon(sourceIcon(r.kind))}<h2 class="cut" title="${esc(r.title)}">${esc(r.title)}</h2></div>${photo?btn('expand-photo','Maximize2',tr('放大照片','Enlarge photo')):btn('copy-source','Copy',tr('复制原文','Copy source'))}</div>
      ${deck?Deck.reader(deck):photo?`${photoButton(r)}
        <div class="row between panefooter"><span class="muted">${r.sample?tr('示例截图','Sample image'):r.id?tr('已保存在本机历史','Saved to local history'):tr('当前照片','Current photo')}</span>
        <button class="textbtn" data-act="pick-photo" ${running?'disabled':''}>${icon('Image')}${tr('更换照片','Replace photo')}</button></div>`:
        `<div class="sourceBody" tabindex="0">${esc(r.source)}</div>
        <div class="row between panefooter"><span class="muted">${tr('原文','Source')} · ${fmt(r.source.length)} ${tr('字','characters')}</span>
        <button data-act="edit" class="textbtn" ${running?'disabled':''}>${icon('PenLine')}${tr('作为文本编辑','Edit as text')}</button></div>`}`}
    </section>
    <section class="surface pane">
      <div class="subhead"><div class="row shrink">${badge(r.action)}<h2 class="cut" title="${esc(desc)}">${esc(desc)}</h2>
         <span class="tiny cut" title="${esc(r.model)}">${esc(languageName(r.language))} · ${esc(r.model)}</span></div>
         <div class="right">${r.turns.length?btn('copy','Copy',tr('复制结果','Copy answer'))+btn('download','Download',tr('导出 Markdown','Export Markdown')):''}
         ${!running&&!r.sample?btn('retry','RotateCw',tr('重新生成','Regenerate')):''}</div>
      </div>
      ${deck?Deck.options(r.action==='slides'?r.study:'',running):''}
      ${r.snapshot?Repo.coverage(r.snapshot,r.action):''}
      ${r.sample?`<div class="note">${tr('这是预制示例，未调用 AI。切换上方按钮可查看其他效果。','This sample uses built-in answers. Try another action above.')}</div>`:''}
      <div class="result" id="answer" tabindex="0" aria-live="polite">${content}
       ${r.pending?'<p class="bubble">'+esc(r.pending)+'</p>':''}
       ${running?`<div class="tiny" id="generation">${spin()}${tr('模型正在准备回答…','Preparing an answer…')}</div><div id="stream" class="stream"></div>`:''}
       ${!running&&r.partial?'<p>'+esc(r.partial)+'</p>':''}
       ${r.error?`<div class="warning">${esc(Messages.local(r.error))}<div class="row">
         ${r.error.includes('用量')?`<button class="primary" data-act="manage">${tr('管理用量','Manage usage')}</button>`:''}
         <button class="secondary" data-act="retry">${icon('RotateCw')}${tr('重试','Retry')}</button>
         <button class="secondary" data-act="models">${tr('模型设置','Model settings')}</button></div></div>`:''}
      </div>
      ${running?`<div class="row between panefooter"><span class="muted">${tr('正在生成，完成后可导出','Generating… Export when finished.')}</span><button class="secondary" data-act="stop">${icon('Square')}${tr('停止生成','Stop')}</button></div>`:
       r.sample?`<div class="row between panefooter"><span class="muted">${tr('示例不会写入历史记录','Samples are not saved')}</span><button data-act="own" class="primary">${tr('使用自己的资料','Use my own material')}</button></div>`:
       r.turns.length?`<div class="ask panefooter"><input id="ask" aria-label="${tr('追问','Follow-up')}" placeholder="${r.snapshot?tr('针对本次讲解范围追问…','Ask about this code…'):tr('针对这份资料继续追问…','Ask a follow-up…')}" maxlength="2400" value="${esc(r.pending||'')}">${deck?.view?`<label class="askSlide"><input type="checkbox" id="askSlide"><span id="askSlideLabel">${tr('附第 '+deck.current+' 页图','Attach page '+deck.current)}</span></label>`:''}<button data-act="ask" aria-label="${tr('发送追问','Send follow-up')}" class="primary">${icon('ArrowUp')}</button></div>`:
       `<div class="panefooter row between"><span class="muted">${tr('原文已保留','Source retained')}</span><button class="textbtn" data-act="home">${tr('回到工作台','Back to workspace')}</button></div>`}
    </section></div>
    ${r.sample?'':notice()}
  </div>`;
  if(deck)SlideViewer.mount($('#deckReaderPage'),deck);
  if(r.workspace)Repo.reveal(r.workspace);
  if(r.turns.length>1||r.pending)$('#answer').scrollTop=$('#answer').scrollHeight;
}
function asDocument(r){return {title:r.title,kind:r.kind,source:r.source,sample:r.sample,
  keepPhoto:r.kind==='photo'&&!!(r.keepPhoto||r.id)};}
function settingsFor(action,doc){
  if(action==='custom')return {skill:doc.skill};
  if(action==='slides')return {study:doc.study||'summary'};
  return {};
}
function taskFor(r){
  return {...asDocument(r),...Deck.local(r),focusPage:r.slideView?.current,...settingsFor(r.action,r),workspace:r.workspace,snapshot:r.snapshot,repeat:true};
}
async function runCustom(skill){
  if(busy||controller)return;
  if(mode==='github'&&!repo&&address.trim()){
    await importRepo();
    if(mode!=='github'||!repo)return;
  }
  const doc=pickSource();
  if(page!=='home')return;
  if(doc?.loading){toast(tr('请等待文件载入。','Wait for the file to load.'));return;}
  if(!doc){showError(tr('请先放入资料，再点击「'+skill.name+'」。','Add material before using “'+skill.name+'”.'));return;}
  if(doc.sample){showError(tr('示例不会调用模型。请先退出示例并放入自己的资料。','Exit the sample and add your own material to use a model.'));return;}
  const task=doc.kind==='github'?Repo.plan(doc,'project',prefs.provider):doc;
  return execute('custom',{...task,skill:{...skill}});
}
async function execute(action,doc=pickSource(),question=''){
  if(controller||busy)return;
  if(doc?.kind==='github'&&doc.docs){
    if(doc.loading){toast(tr('请等待文件载入。','Wait for the file to load.'));return;}
    if(['map','route','trace'].includes(action))return Study.start(doc,action);
    doc=Repo.plan(doc,'project',prefs.provider);
  }else if(doc?.workspace&&doc.plannedFor&&doc.plannedFor!==prefs.provider){
    doc={...Repo.plan(doc.workspace,doc.scope,prefs.provider,doc.snapshot),...settingsFor(action,doc),repeat:doc.repeat};
  }
  if(doc?.deck?.error){showError(doc.deck.error);$(doc.deck.includeImages&&doc.source?'#deckImageRange':'#deckRange')?.focus();return;}
  if(!doc?.source?.trim()){
    if(mode==='github'&&address.trim()){
      await importRepo();
      if(repo&&page==='home'&&mode==='github'&&(repo.included.size||action==='map'))return execute(action);
      return;
    }
    if(mode==='photo'){$('#photo-picker').click();toast(tr('选好照片后即可使用快捷操作。','Choose a photo, then pick an action.'));}
    else if(mode==='file'){$('#picker').click();toast(action==='slides'?tr('请选择 PPTX 或导出的 PDF 课件。','Choose a PPTX or PDF slide deck.'):tr('选好文件后即可使用快捷操作。','Choose a file, then pick an action.'));}
    else {$(mode==='text'?'#typed':'#github')?.focus();showError(mode==='text'?tr('请先输入一段文字。','Enter some text first.'):tr('请先粘贴一个 GitHub 仓库地址。','Paste a GitHub repository URL first.'));}
    return;
  }
  if(doc.kind!=='photo'&&doc.source.length>limit){showError(tr('当前资料有 '+fmt(doc.source.length)+' 字，请选取 60,000 字以内的原文。','Select up to 60,000 characters. Current length is '+fmt(doc.source.length)+'.'));return;}
  if(doc.sample){
    const answer=doc.study==='visual'&&action==='slides'?Lesson.visual(doc.focusPage):
      Deck.restore(doc)?Deck.samples[action==='slides'?doc.study||'summary':action]:sampleAnswer(action);
    const language=action==='translate'?(doc.slideView?tr('English',languages[0]):languages[0]):tr(languages[0],'English');
    result={...asDocument(doc),...Deck.local(doc),...settingsFor(action,doc),action,model:tr('示例','Sample'),language,turns:[{question:'',answer}]};
    viewResult();return;
  }
  if(!current()){
    pendingAction={action,doc,question};openModels();return;
  }
  const changed=question&&result && (result.provider!==prefs.provider||result.model!==prefs.model||
    (!!result.account && result.account!==auth.active && prefs.provider==='chatgpt'));
  if(changed&&!window.confirm(tr('这会把原文和已保存的对话发送至新选择的模型，继续吗？','Send the original material and saved conversation to the new model?')))return;
  if(!question){
    const previous=page==='reader'&&doc.workspace&&result?.workspace===doc.workspace?result:null;
    // Keep a way back to the project while reading individual functions.
    const parent=previous&&(doc.repeat?previous.parent:
      (['map','route','trace'].includes(previous.action)&&['lines','file'].includes(doc.scope)?previous:previous.parent||previous));
    result={...asDocument(doc),...Deck.local(doc),...settingsFor(action,doc),workspace:doc.workspace,snapshot:doc.snapshot,parent,
      action,language:prefs.language,turns:[],fromHistory:page==='reader'&&!!result?.fromHistory};
  }
  const r=result;
  const pages=question?(r.view&&$('#askSlide')?.checked?[r.slideView.current]:[]):r.imagePages;
  const input={...asDocument(r),...settingsFor(action,r),id:question?r.id:null,action,provider:prefs.provider,
    language:r.language,model:prefs.model,account:auth.active,question,job:crypto.randomUUID()};
  // A follow-up to a non-persisted result uses its in-memory context only.
  if(question&&!r.id)input.transient=r.turns;
  Object.assign(r,{pending:question,error:'',partial:'',provider:prefs.provider,model:prefs.model,account:auth.active});
  controller=new AbortController();job=input.job;
  viewResult();
  // Keep the answer key hidden until the complete quiz can be separated.
  const holdOutput=['route','trace'].includes(action)||(action==='slides'&&r.study==='quiz'&&!question);
  let answer='',completed=false;
  try{
    if(pages?.length){
      $('#generation').textContent=tr('正在本机准备 '+pages.length+' 张课件图片…','Preparing slide images…');
      input.slideImages=await SlideViewer.attachments(r.view,pages,controller.signal);
      $('#generation').textContent=tr('模型正在阅读课件…','Reading slides…');
    }
    const response=await fetch('/api/run',{method:'POST',headers,body:JSON.stringify(input),signal:controller.signal});
    if(!response.ok)throw new Error((await response.json()).error||tr('无法开始。请重试。','Could not start. Try again.'));
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let buffer='';
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      buffer+=decoder.decode(value,{stream:true});
      const lines=buffer.split('\n');buffer=lines.pop();
      for(const line of lines){
        if(!line)continue;
        const ev=JSON.parse(line);
        if(ev.error)throw new Error(ev.error);
        if(ev.piece){
          answer+=ev.piece;
          if(!holdOutput){
            const box=$('#answer'),follow=box.scrollHeight-box.scrollTop-box.clientHeight<70;
            $('#generation').hidden=true;$('#stream').append(document.createTextNode(ev.piece));
            if(follow)box.scrollTop=box.scrollHeight;
          }
        }
        if(ev.done){
          r.turns.push({question,answer});r.id=ev.id;r.pending='';completed=true;
          if(pages?.length){
            r.visualPages=[...new Set([...(r.visualPages||[]),...pages])];
            r.slideView.visualPages=r.visualPages;
          }
          if(ev.warning)toast(ev.warning);
        }
      }
    }
    if(!completed)throw new Error(tr('连接中断，结果未保存。','Connection lost. The result was not saved.'));
  }catch(e){
    if(!completed){
      r.error=controller.signal.aborted?tr('已停止生成，本次结果未保存。','Stopped. The result was not saved.'):e.message==='Failed to fetch'?tr('本机服务已断开。','Local service disconnected.'):e.message;
      r.partial=holdOutput?'':answer;
      if(!controller.signal.aborted&&r.provider==='chatgpt'){
        auth=await api('status').catch(()=>auth);
        paintHeader();
      }
    }
  }finally{
    controller=null;job='';viewResult();
  }
}

function modal(html){
  dialog.innerHTML=html;
  if(!dialog.open)dialog.showModal();
}
function dismiss(){
  clearTimeout(watcher);refreshSeq++;panel='';dialog.close();pendingAction='';dialog.innerHTML='';
}
function openModels(){
  if(controller){toast(tr('请先停止当前生成。','Stop the current response first.'));return;}
  panel='models';provider=prefs.provider;whichModel=prefs.model;catalog=[];connectMessage='';loading=false;
  modelPanel();
  if(preview)return;
  if(auth.waiting)watchLogin();
  else if(provider==='ollama'||(account()?.enabled&&!auth.issue))refreshModels();
}
function modelPanel(){
  const p=account(),gpt=provider==='chatgpt',enabled=!gpt||p?.enabled;
  let subtitle='';
  if(pendingAction){
    const label=esc(labelFor({...pendingAction.doc,action:pendingAction.action}));
    subtitle=tr('连接后可继续「'+label+'」。','Connect to continue with “'+label+'”. ');
    const pages=pendingAction.doc.imagePages;
    if(pages?.length)subtitle+=tr('将附上第 '+pages.join('、')+' 页图片，请选择支持视觉的模型。',
      'Choose a vision model for the attached pages ('+pages.join(', ')+'). ');
  }
  const canRun=catalog.some(m=>m.id===whichModel);
  const busyAuth=!!auth.waiting;
  const issue=gpt&&!busyAuth&&!preview&&auth.issue;
  const manual=!pendingAction?.doc?.imagePages?.length&&pendingAction?.doc?.study!=='visual'&&!['route','trace'].includes(pendingAction?.action)&&gpt&&!busyAuth&&!preview&&pendingAction&&!pendingAction.question&&(!enabled||issue||connectMessage);
  const photo=manual&&pendingAction.doc.kind==='photo';
  const providerTabs=tabs([['chatgpt','Cloud','ChatGPT'],['ollama','Laptop','Ollama']],provider,'provider',busyAuth);
  let content='';
  if(preview)content=`<p>${tr('这里是离线预览。请在电脑上启动 Folio 后连接自己的 ChatGPT 或本机 Ollama。预览不会访问你的账号。','Open the local web version to connect ChatGPT or Ollama. This preview does not access your account.')}</p><button class="secondary full" data-act="example">${tr('打开预制示例','Open sample')}</button>`;
  else if(busyAuth)content=`<div class="info">${spin()} ${tr('请在系统浏览器里完成授权。','Finish authorization in your browser.')}</div><button class="textbtn" data-act="cancelLogin">${tr('取消登录','Cancel sign-in')}</button>`;
  else{
    if(gpt){
      content+=`<p>${subtitle}${tr('用你自己的 ChatGPT 套餐处理资料。授权后，符合条件的请求会消耗套餐额度或已允许使用的点数。','Use your own ChatGPT plan. Authorized requests may count toward plan limits or use credits you allow.')}</p>`;
      if(auth.accounts.length)content+=`<div class="choose"><select aria-label="${tr('选择账号','Choose account')}" id="account">${auth.accounts.map(a=>op(a.id,a.label+(a.loggedIn?'':tr('（已退出）',' (signed out)')),auth.active)).join('')}</select>${btn('addAccount','Plus',tr('添加账号','Add account'))}</div>`;
      if(p?.loggedIn)content+=`<div class="row between"><button class="textbtn link" data-act="manage">${tr('管理用量','Manage usage')} ${icon('ExternalLink')}</button><button data-act="logout" class="textbtn">${tr('退出账号','Sign out')}</button></div>`;
      if(!p?.enabled)content+=`<button data-act="login" data-oai-siwc-button class="primary full signin" ${network?.blocked?'disabled':''}>Continue with ChatGPT</button>
        <p class="tiny">${p?.loggedIn?tr('已登录，请单独授权使用套餐额度。','Signed in. Authorize plan usage separately.'):tr('登录与用量授权分开确认。不会读取聊天历史或记忆。','Sign-in and usage authorization are separate. Folio does not read your chat history or memories.')}</p>`;
      if(p?.enabled&&!p.welcomed)content+=`<div class="info">${tr('你正在使用 ChatGPT 套餐。可以随时在 ChatGPT 设置中管理用量。','Manage your plan usage in ChatGPT settings at any time.')} <button class="link" data-act="welcome">${tr('知道了','Got it')}</button></div>`;
    }else content+=`<p>${subtitle}${tr('使用本机 Ollama 中已下载的模型。请先打开 Ollama，确保本机服务正在运行。','Use a model installed on this computer. Start Ollama before connecting.')}</p>`;
    if(enabled)content+=`<label for="models">${gpt?tr('账号可用模型','Available models'):tr('本机模型','Local models')}</label>
      <div class="choose"><select id="models" ${loading||!catalog.length?'disabled':''}>
      ${catalog.map(m=>op(m.id,m.name,whichModel)).join('')||op('',loading?tr('正在读取模型…','Loading models…'):tr('暂无可用模型','No models available'),'')}</select>
      <button class="iconbtn" data-act="refresh" title="${tr('刷新模型','Refresh models')}" aria-label="${tr('刷新模型','Refresh models')}" ${loading?'disabled':''}>${loading?spin():icon('RefreshCw')}</button></div>`;
  }
  modal(`<div class="sectionhead"><h2>${tr('连接模型','Connect model')}</h2>${btn('close','X',tr('关闭','Close'))}</div>
    ${providerTabs}
    ${network&&!busyAuth?`<div class="netrow">
      <span class="${gpt&&network.blocked?'netwarn':''}" role="status">${gpt?tr('登录网络 · ','Sign-in network · ')+esc(Messages.local(network.label)):tr('本机连接 · Ollama 不经过代理','Local connection · Ollama bypasses the proxy')}</span>
      ${gpt?btn('check-network','RefreshCw',tr('重新读取系统网络设置','Refresh system network settings')):''}</div>`:''}
    <div class="provider">${content}
    ${issue?`<div class="authIssue" role="alert">${esc(Messages.local(issue.message))}
      ${issue.diagnostic?`<code>${esc(Messages.local(issue.diagnostic))}</code>
        <button class="textbtn link" data-act="copy-diagnostic">${icon('Copy')}${tr('复制诊断','Copy diagnostics')}</button>`:''}</div>`:''}
    ${connectMessage&&connectMessage!==issue?.message?`<div class="hint message">${esc(Messages.local(connectMessage))}</div>`:''}
    ${manual?`<div class="handoff"><strong>${tr('在 ChatGPT 网页中继续','Continue on ChatGPT')}</strong>
      <p>${photo?tr('只复制指令。粘贴后请另行添加照片。','Only instructions will be copied. Attach the photo after pasting.'):tr('复制后到网页粘贴，确认内容再发送。','Paste into ChatGPT and review the contents before sending.')}</p>
      <div class="row between"><button class="textbtn link" data-act="copy-task">${icon('Copy')}${photo?tr('复制照片指令','Copy photo instructions'):tr('复制指令和原文','Copy instructions and material')}</button>
        <button class="textbtn link" data-act="open-chatgpt">${tr('打开 ChatGPT','Open ChatGPT')} ${icon('ExternalLink')}</button></div></div>`:''}</div>
    ${preview?'':`<div class="more row between"><label for="saveHistory">${tr('在本机保留最近 30 条记录','Keep the last 30 sessions on this device')}</label><input id="saveHistory" type="checkbox" ${prefs.history?'checked':''}></div>`}
    <div class="actions"><button data-act="close" class="secondary">${tr('关闭','Close')}</button>
    ${enabled&&!preview&&!busyAuth?`<button data-act="useModel" class="primary" ${canRun&&!loading?'':'disabled'}>${pendingAction?tr('使用并','Run · ')+esc(labelFor({...pendingAction.doc,action:pendingAction.action})):tr('使用此模型','Use this model')}</button>`:''}</div>`);
}
async function refreshModels(){
  const seq=++refreshSeq;
  loading=true;catalog=[];connectMessage='';modelPanel();
  try{
    const list=await api('models',{provider,account:auth.active});
    if(seq!==refreshSeq)return;
    if(provider==='chatgpt'&&auth.issue?.refresh)auth={...auth,issue:null,status:''};
    catalog=list;
    if(!catalog.find(m=>m.id===whichModel))whichModel=list[0]?.id||'';
    if(!list.length)connectMessage=provider==='ollama'?tr('服务已连上，请先下载一个本地模型。','Connected. Download a local model first.'):tr('账号没有可用模型，请检查套餐及授权。','No models available. Check your plan and authorization.');
  }catch(e){
    if(seq!==refreshSeq)return;
    const next=provider==='chatgpt'?await api('status').catch(()=>auth):auth;
    if(seq===refreshSeq){auth=next;connectMessage=e.message;paintHeader();}
  }
  finally{if(seq===refreshSeq){loading=false;modelPanel();}}
}
function watchLogin(){
  clearTimeout(watcher);
  watcher=setTimeout(async()=>{
    try{
      const next=await api('status');
      if(panel!=='models')return;
      auth=next;
      if(auth.waiting){watchLogin();return;}
      paintHeader();
      if(account()?.enabled&&!auth.issue){await refreshModels();}
      else{connectMessage=auth.status;modelPanel();}
    }catch(e){showError(e.message);}
  },950);
}
function confirmDelete(id){
  panel='delete';
  modal(`<h2>${id?tr('删除这条记录？','Delete this session?'):tr('清空本机历史记录？','Clear local history?')}</h2>
    <p>${id?tr('这条记录的原文和回答将从历史记录中删除。','This removes the source and answer from your history.'):tr('这会永久删除已保存的原文和回答，导出的文件不受影响。','This permanently deletes all saved sources and answers. Exported files are unaffected.')}</p>
    <div class="actions"><button data-act="close" class="secondary">${tr('取消','Cancel')}</button><button class="primary" data-act="confirmDelete" data-id="${esc(id)}">${tr('确认删除','Delete')}</button></div>`);
}

async function wordText(file){
  // Extract only word/document.xml; do not expand arbitrary ZIP entries.
  try{
    const buf=await file.arrayBuffer(),v=new DataView(buf);
    const u32=k=>v.getUint32(k,true),u16=k=>v.getUint16(k,true);
    let end=buf.byteLength-22;
    const lower=Math.max(0,end-65535);
    while(end>=lower && u32(end)!==0x06054b50)end--;
    if(end<lower)throw new Error();
    let pos=u32(end+16);
    for(let n=0;n<u16(end+10);n++){
      if(u32(pos)!==0x02014b50)throw new Error();
      const name=new TextDecoder().decode(new Uint8Array(buf,pos+46,u16(pos+28)));
      if(name==='word/document.xml'){
        const loc=u32(pos+42),size=u32(pos+20),method=u16(pos+10);
        if(u32(loc)!==0x04034b50||u32(pos+24)>12000000||![0,8].includes(method))throw new Error();
        const begin=loc+30+u16(loc+26)+u16(loc+28);
        const bytes=new Blob([new Uint8Array(buf,begin,size)]);
        let stream=bytes.stream();
        if(method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
        const reader=stream.getReader(),chunks=[];
        let total=0;
        while(true){
          const {value,done}=await reader.read();
          if(done)break;
          total+=value.byteLength;
          if(total>12000000){await reader.cancel();throw new Error();}
          chunks.push(value);
        }
        const raw=await new Blob(chunks).text();
        if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw new Error();
        const doc=new DOMParser().parseFromString(raw,'application/xml');
        const paragraphs=Array.from(doc.getElementsByTagNameNS('*','p'));
        const plain=paragraphs.map(p=>Array.from(p.getElementsByTagNameNS('*','t')).map(t=>t.textContent).join('')).join('\n\n').trim();
        if(plain)return plain;
        break;
      }
      pos+=46+u16(pos+28)+u16(pos+30)+u16(pos+32);
    }
  }catch{}
  throw new Error(tr('未读到 DOCX 正文，请确认文件没有密码，或直接粘贴文字。','Could not read this DOCX. Remove its password or paste the text.'));
}
let repoController=null;
function cancelImport(){repoController?.abort();repoController=null;importRev++;busy='';hint='';}
// Both the standalone preview and the local desktop client use this same
// decoder. The original file, filename and EXIF fields are not sent to a model.
async function preparePhoto(file){
  if(file.size>20*1024*1024)throw new Error(tr('照片超过 20 MB，请先缩小照片。','Reduce the photo to 20 MB or less.'));
  const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const starts=(...a)=>a.every((b,i)=>head[i]===b);
  const png=starts(137,80,78,71,13,10,26,10);
  const jpeg=starts(255,216,255);
  const webp=starts(82,73,70,70)&&String.fromCharCode(...head.slice(8,12))==='WEBP';
  if(!png&&!jpeg&&!webp)throw new Error(tr('请选择 JPG、PNG 或 WebP 图片。HEIC 照片请先导出为 JPEG。','Choose a JPG, PNG or WebP. Export HEIC as JPEG first.'));
  let bitmap;
  try{
    bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
  }catch{throw new Error(tr('照片无法解码，请检查文件或改用 JPG、PNG 格式。','Unable to read this photo. Check the file or try JPG or PNG.'));}
  try{
    if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>52000000)throw new Error(tr('照片像素过多或尺寸无效，请缩小后重试。','Invalid or oversized photo. Resize it and try again.'));
    const scale=Math.min(1,2400/Math.max(bitmap.width,bitmap.height));
    const width=Math.max(1,Math.round(bitmap.width*scale));
    const height=Math.max(1,Math.round(bitmap.height*scale));
    const canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw new Error(tr('无法预处理这张照片，请重新打开工作台。','Unable to prepare this photo. Reopen the workspace.'));
    ctx.imageSmoothingQuality='high';
    ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
    ctx.drawImage(bitmap,0,0,width,height);
    // Preserve crisp text on screenshots when possible. Re-encoding also
    // bakes the orientation into the pixels and omits camera metadata.
    const cap=4*1024*1024;
    const fits=s=>s.startsWith('data:image/') && s.length<Math.floor(cap*4/3);
    let source=png?canvas.toDataURL('image/png'):'';
    for(const quality of [.93,.85,.74]){
      if(fits(source))break;
      source=canvas.toDataURL('image/jpeg',quality);
    }
    if(!fits(source))throw new Error(tr('处理后照片仍然过大，请只截取需要的部分。','The photo is still too large. Crop it to the area you need.'));
    return {title:file.name||tr('粘贴的截图','Pasted screenshot'),kind:'photo',source,width,height,keepPhoto:false};
  }finally{bitmap.close?.();}
}
function importPhoto(file){
  if(!file||controller||busy)return;
  mode='photo';
  return load(tr('正在本机处理照片…','Preparing photo on this device…'),()=>preparePhoto(file),doc=>{
    selectedPhoto=doc;previousPhoto=null;
  });
}
// A screenshot of exactly the same lesson as the text example. This sample
// is never treated as results for a user's own photo.
function photoExample(){
  const canvas=document.createElement('canvas');
  canvas.width=1260;canvas.height=764;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#f4f7f3';ctx.fillRect(0,0,1260,764);
  ctx.fillStyle='#ffffff';ctx.fillRect(38,34,1184,696);
  ctx.fillStyle='#187256';ctx.font='bold 21px sans-serif';ctx.fillText('FOLIO     /     ALGORITHMS     01',99,106);
  ctx.fillStyle='#192e25';ctx.font='bold 55px Georgia,serif';ctx.fillText('Binary Search',96,182);
  ctx.fillStyle='#c8e4d6';ctx.fillRect(98,212,1064,3);
  ctx.fillStyle='#253a32';ctx.font='29px Georgia,serif';
  let y=269;
  for(const paragraph of example.source.split('\n\n').slice(1)){
    let line='';
    for(const word of paragraph.split(' ')){
      if(ctx.measureText(line+word).width>1055){ctx.fillText(line,98,y);line='';y+=43;}
      line+=word+' ';
    }
    ctx.fillText(line,98,y);y+=68;
  }
  return {kind:'photo',title:'Binary Search.png',width:1260,height:764,source:canvas.toDataURL('image/png'),sample:true};
}
function showPhoto(){
  const doc=page==='reader'?result:pickSource();
  if(doc?.kind!=='photo')return;
  panel='photo';
  modal(`<div class="sectionhead"><div class="name cut">${esc(doc.title)}</div><div class="right">
    <button class="secondary" data-act="zoom-photo" aria-pressed="false">${tr('原始大小','Actual size')}</button>${btn('close','X',tr('关闭大图','Close preview'))}</div></div>
    <div class="photoFull"><img alt="${esc(doc.title)}" src="${esc(doc.source)}"></div>`);
}
async function load(label,fn,assign){
  const seq=++importRev;busy=label;hint='';home();
  try{
    const res=await fn();
    if(seq!==importRev){res?.deck?.view?.close();return;}
    assign(res);
    if(mode!=='photo'&&!pickSource()?.deck&&pickSource()?.source?.length>limit)hint=tr('内容超过 60,000 字。可直接编辑预览中的原文，缩短后再选择操作。','More than 60,000 characters. Shorten the source in the preview first.');
  }catch(e){if(seq===importRev)hint=e.message;}
  finally{if(seq===importRev){busy='';if(page==='home')home();}}
}
async function importFile(file){
  if(!file||controller)return;
  if(/\.zip$/i.test(file.name))return importRepo(file);
  if(file.type?.startsWith('image/')||/\.(png|jpe?g|webp|heic|heif)$/i.test(file.name))return importPhoto(file);
  mode='file';
  await load(tr('正在本机读取文件…','Reading file on this device…'),async()=>{
    if(file.size>20*1024*1024)throw new Error(tr('文件超过 20 MB，请拆分或粘贴选段。','File exceeds 20 MB. Split it or paste an excerpt.'));
    const name=file.name,extension=name.toLowerCase().split('.').at(-1);
    let body='';
    if(extension==='ppt')throw Error(tr('暂不支持旧版 .ppt。请用 PowerPoint 另存为 .pptx，或导出 PDF 后再导入。','Save this legacy .ppt as .pptx or export it to PDF before importing.'));
    if(extension==='pptx'){
      const data=await folioPptx(file,{project:true});
      const view=preview?null:SlideViewer.pptx(file,data.order);
      return Deck.create(name,{...data,view});
    }
    if(extension==='pdf'){
      if(preview)throw Error(tr('请启动本机网页版后再导入 PDF。','Start the local web version to import PDFs.'));
      return Deck.create(name,await SlideViewer.pdf(file));
    }
    if(extension==='docx')body=await wordText(file);
    else{
      if(file.size>2500000)throw new Error(tr('文本文件太大，请先截取要处理的段落。','Text file too large. Choose a shorter passage.'));
      if(!/^text\//.test(file.type)&&!/^(txt|md|mdx|rst|log|csv|tsv|json|xml|yml|yaml|py|js|jsx|tsx|ts|mjs|html|css|cs|vue|c|cc|h|hpp|cpp|swift|sql|rs|go|sh|java|lua|rb|kt|tex|s|asm|toml|makefile|r|pl|jl|php)$/i.test(extension))throw new Error(tr('暂不支持此类型。请选择 PPTX、PDF、DOCX、可读文本或代码。','Choose a PPTX, PDF, DOCX, text or source code file.'));
      const data=await file.arrayBuffer();
      try{body=new TextDecoder('utf-8',{fatal:true}).decode(data);}catch{throw new Error(tr('请将文件另存为 UTF-8 文本。','Save the file as UTF-8 text.'));}
      if(body.includes('\0'))throw new Error(tr('检测到二进制内容，请改用文本文件。','Binary data detected. Choose a text file.'));
    }
    if(!body.trim())throw new Error(tr('没有读到文字，请检查文件内容。','No text found. Check the file.'));
    return {kind:'file',title:name,source:body};
  },doc=>{
    selectedFile?.deck?.view?.close();previousFile?.deck?.view?.close();
    selectedFile=doc;previousFile=null;
  });
}
async function importRepo(zip){
  if(busy||controller)return;
  const url=address.trim();
  if(!zip&&!url){showError(tr('请先粘贴一个 GitHub 仓库地址。','Paste a GitHub repository URL first.'));$('#github')?.focus();return;}
  if(zip){
    if(!/\.zip$/i.test(zip.name)){showError(tr('请选择 GitHub 下载的源码 ZIP。','Choose a source ZIP downloaded from GitHub.'));return;}
    if(zip.size>16*1024*1024){showError(tr('源码 ZIP 超过 16 MB，请改用仓库链接或导入单个文件。','ZIP exceeds 16 MB. Use a repository link or a single file.'));return;}
    mode='github';
  }
  const req=repoController=new AbortController();
  try{
    await load(zip?tr('正在本机读取源码 ZIP…','Reading source ZIP locally…'):tr('正在读取公开仓库，查找入口和相关源码…','Looking for entry points and related code…'),
      ()=>zip?api('repository-zip',zip,req.signal):api('repository',{url},req.signal),
      data=>{repo=Repo.create(data);address=repo.url;});
  }finally{if(repoController===req)repoController=null;}
}
function outputText(){
  if(result.guide)return Study.output(result);
  return result.turns.map(t=>(t.question?'## '+t.question+'\n\n':'')+
    (result.slideView?Deck.cite(t.answer,result.slideView,text=>text,true):result.snapshot?Repo.cite(t.answer,result.snapshot,text=>text,true):t.answer)).join('\n\n');
}
async function copyInPanel(action,text,feedback){
  const button=dialog.querySelector('[data-act="'+action+'"]');
  if(!button||!text)return;
  dialog.querySelector('.manualCopy')?.remove();
  for(const item of dialog.querySelectorAll('[data-original]'))item.innerHTML=item.dataset.original;
  if(!button.dataset.original)button.dataset.original=button.innerHTML;
  try{
    await navigator.clipboard.writeText(text);
    button.textContent=feedback;
  }catch{
    if(!button.isConnected)return;
    const area=document.createElement('textarea');
    area.className='manualCopy';area.value=text;area.readOnly=true;
    area.setAttribute('aria-label',tr('请手动复制已选文字','Copy the selected text manually'));
    button.closest('.authIssue,.handoff').append(area);area.focus();area.select();
    button.textContent=tr('按 ⌘C 复制','Press ⌘C to copy');
  }
}
async function copy(text){
  try{await navigator.clipboard.writeText(text);toast(tr('已复制','Copied'));}
  catch{
    const area=document.createElement('textarea');area.value=text;document.body.appendChild(area);area.select();
    const ok=document.execCommand('copy');area.remove();toast(ok?tr('已复制','Copied'):tr('请选中文字后复制。','Select text to copy.'));
  }
}
function download(){
  const url=URL.createObjectURL(new Blob([outputText()],{type:'text/markdown;charset=UTF-8'}));
  const a=document.createElement('a');a.href=url;a.download=(result.title.slice(0,70)+'-'+labelFor(result)).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_')+'.md';
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
}
let previousFile=null;
function exitSample(){if(selectedFile?.sample){selectedFile=previousFile;previousFile=null;}}
async function runEvent(act,id,shift=false){
  if(controller&&!act.startsWith('repo-')&&!['deck-prev','deck-next','deck-original','deck-text','deck-jump','deck-scale','deck-expand'].includes(act)&&!['stop','copy-source','copy','download','theme','manage','close','expand-photo','zoom-photo'].includes(act)){toast(tr('请等待生成完成，或点击停止生成。','Wait for the response to finish or click Stop.'));return;}
  if(page==='home'&&act!=='theme'){hint='';const el=$('#hint');if(el)el.hidden=true;}
  if(act.startsWith('type-'))return updateType(act,id);
  if(act.startsWith('skill-')||(act==='close'&&panel==='skill'))return Skills.handle(act,id);
  if(act.startsWith('deck-'))return Deck.handle(act,id);
  if(act.startsWith('study-')||act==='repo-map-jump')return Study.handle(act,id);
  if(act.startsWith('repo-'))return Repo.handle(act,id,shift);
  switch(act){
    case 'home':cancelImport();home();break;
    case 'back':if(result.parent){result=result.parent;if(result.guide)Study.point(result);viewResult();break;}if(result.fromHistory)return runEvent('history');home();break;
    case 'own':
      if(result?.kind==='photo'){mode='photo';if(selectedPhoto?.sample){selectedPhoto=previousPhoto;previousPhoto=null;}}
      else{exitSample();mode='file';}
      home();break;
    case 'theme':await preference({theme:prefs.theme==='dark'?'light':'dark'});paintHeader();break;
    case 'models':pendingAction='';openModels();break;
    case 'mode':if(busy)return;mode=id;home();if(mode==='text')$('#typed')?.focus();if(mode==='github')$('#github')?.focus();break;
    case 'example':
      if(panel)dismiss();
      if(mode==='photo'||(page==='reader'&&result?.kind==='photo')){
        if(!selectedPhoto?.sample)previousPhoto=selectedPhoto;
        selectedPhoto=photoExample();mode='photo';
      }else{
        if(!selectedFile?.sample)previousFile=selectedFile;
        selectedFile=example;mode='file';
      }
      home();break;
    case 'pick':$('#picker').click();break;
    case 'pick-zip':$('#zip-picker').click();break;
    case 'pick-photo':$('#photo-picker').click();break;
    case 'expand-photo':showPhoto();break;
    case 'zoom-photo':{
      const actual=$('.photoFull').classList.toggle('actual');
      const button=$('[data-act="zoom-photo"]');
      button.setAttribute('aria-pressed',String(actual));
      button.textContent=actual?tr('适应窗口','Fit to window'):tr('原始大小','Actual size');break;
    }
    case 'remove':
      if(mode==='photo'){selectedPhoto=selectedPhoto?.sample?previousPhoto:null;previousPhoto=null;}
      else if(mode==='github')repo=null;
      else if(selectedFile?.sample)exitSample();
      else{selectedFile?.deck?.view?.close();selectedFile=null;}
      home();break;
    case 'clear-text':typed='';home();$('#typed').focus();break;
    case 'importRepo':await importRepo();break;
    case 'cancel-import':cancelImport();home();break;
    case 'execute':await execute(id);break;
    case 'other':{
      if(id==='slides'&&result.study&&result.study!=='summary')return Deck.handle('deck-run','summary');
      if(!result.sample&&result.action===id&&result.language===prefs.language&&!result.error)break;
      if(result.kind==='github'){
        if(!result.workspace){
          if(id==='explain')return execute('explain',taskFor(result));
          toast(tr('旧版历史未包含独立源码文件，请在工作台重新导入仓库。','This older session has no source files. Import the repository again.'));break;
        }
        if(id==='route'&&result.action==='trace')return;
        return execute(id==='route'?Study.readingMode(result.workspace):id,result.workspace);
      }
      await execute(id,{...taskFor(result),...(result.study==='visual'?{imagePages:[]}:{})});break;
    }
    case 'ask':{
      const q=$('#ask').value.trim();if(q)await execute(result.action,taskFor(result),q);else $('#ask').focus();break;
    }
    case 'retry':
      if(result.study==='visual'&&!result.view&&!result.pending){toast(tr('历史记录未存原图，请重新导入课件。','Reimport your slides to restore the original images.'));break;}
      await execute(result.action,taskFor(result),result.pending||'');break;
    case 'stop':if(controller){controller.abort();await api('stop',{job}).catch(()=>{});}break;
    case 'edit':mode='text';typed=result.source;home();$('#typed').focus();break;
    case 'copy-source':await copy(result.source);break;
    case 'copy':await copy(outputText());break;
    case 'download':download();break;
    case 'history':cancelImport();if(!preview)recent=await api('history');showHistory();break;
    case 'record':await Study.wait();result={...await api('get',{id}),fromHistory:true};if(result.kind==='github')Repo.restore(result);viewResult();break;
    case 'delete':confirmDelete(id);break;
    case 'clear-all':confirmDelete('');break;
    case 'confirmDelete':
      if(id)await api('remove',{id});else await api('clear');
      dismiss();return runEvent('history');
    case 'close':if(auth.waiting)auth=await api('cancel');dismiss();break;
    case 'provider':
      if(auth.waiting)return;
      refreshSeq++;provider=id;loading=false;catalog=[];whichModel=prefs.provider===provider?prefs.model:'';connectMessage='';
      if(!preview&&(provider==='ollama'||(account()?.enabled&&!auth.issue)))await refreshModels();else modelPanel();
      break;
    case 'refresh':await refreshModels();break;
    case 'check-network':{
      const button=$('[data-act="check-network"]');
      if(button)button.disabled=true;
      try{network=await api('network');}
      finally{if(panel==='models')modelPanel();}
      break;
    }
    case 'copy-diagnostic':
      if(auth.issue?.diagnostic)await copyInPanel('copy-diagnostic',auth.issue.diagnostic,tr('已复制诊断','Diagnostics copied'));
      break;
    case 'copy-task':{
      const task=pendingAction;
      if(!task||task.question)break;
      const {kind,title,source}=task.doc;
      const payload={kind,action:task.action,language:prefs.language,...settingsFor(task.action,task.doc)};
      if(kind!=='photo')Object.assign(payload,{title,source});
      const {text}=await api('prompt',payload);
      if(task===pendingAction&&provider==='chatgpt')await copyInPanel('copy-task',text,kind==='photo'?tr('已复制照片指令','Photo instructions copied'):tr('已复制指令和原文','Instructions and material copied'));
      break;
    }
    case 'open-chatgpt':await api('chatgpt');break;
    case 'login':case 'addAccount':
      if(auth.waiting)return;
      refreshSeq++;connectMessage='';loading=false;
      auth=await api('login',act==='login'&&account()?{id:auth.active}:{});
      modelPanel();watchLogin();break;
    case 'cancelLogin':clearTimeout(watcher);auth=await api('cancel');modelPanel();break;
    case 'welcome':auth=await api('welcome');modelPanel();break;
    case 'logout':{
      const id=auth.active;
      refreshSeq++;loading=true;catalog=[];connectMessage=tr('正在退出…','Signing out…');modelPanel();
      auth=await api('logout',{id});loading=false;connectMessage=auth.status;
      if(prefs.provider==='chatgpt')await preference({provider:'chatgpt',model:''});
      paintHeader();modelPanel();break;
    }
    case 'manage':await api('manage');break;
    case 'useModel':{
      if(!catalog.some(m=>m.id===whichModel))return;
      if(provider==='chatgpt'&&!account()?.welcomed)auth=await api('welcome');
      await preference({provider,model:whichModel});
      const task=pendingAction;dismiss();paintHeader();
      if(task)await execute(task.action,task.doc,task.question);
      else{if(page==='home')home();else if(page==='reader')viewResult();toast(tr('已选择 ','Selected ')+whichModel);}
      break;
    }
  }
}
function fire(act,id,shift){runEvent(act,id,shift).catch(e=>showError(e.message));}
document.addEventListener('click',e=>{
  const button=e.target.closest('button[data-act]');if(button&&!button.disabled)fire(button.dataset.act,button.dataset.id,e.shiftKey);
  else if(e.target===dialog){
    const box=dialog.getBoundingClientRect();
    if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)fire('close');
  }
});
dialog.addEventListener('cancel',e=>{e.preventDefault();fire('close');});
document.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if((panel==='deck'||(!dialog.open&&page==='reader'&&result?.slideView))&&
    !e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&['ArrowLeft','ArrowRight'].includes(e.key)&&
    !e.target?.closest?.('input,textarea,select,[contenteditable],.slideText,.result')){
    e.preventDefault();fire(e.key==='ArrowRight'?'deck-next':'deck-prev');return;
  }
  if(page==='reader'&&result?.action==='trace'&&result.guide&&!controller&&!dialog.open&&
    !e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&['ArrowLeft','ArrowRight'].includes(e.key)&&
    !e.target?.closest?.('input,textarea,select,[contenteditable],.folio-code,.repoSidebar')){
    const {index,steps}=result.guide,forward=e.key==='ArrowRight';
    if(forward?index<steps.length-1:index>0){
      e.preventDefault();fire(forward?'study-next':'study-prev');
    }
    return;
  }
  if(e.key!=='Enter')return;
  if(e.target.id==='github'){e.preventDefault();fire('importRepo');}
  if(e.target.id==='ask'){e.preventDefault();fire('ask');}
});
document.addEventListener('change',async e=>{
  const node=e.target;
  try{
    if(node.id==='deckNotes'||node.id==='deckImages')return Deck.change(node);
    if(node.id==='repoMapModule')return await Study.handle('repo-map-jump',node.value);
    if(node.dataset?.include)return await Repo.include(node.dataset.include,node.checked);
    if(node.id==='picker'){const file=node.files[0];node.value='';await importFile(file);}
    if(node.id==='zip-picker'){const file=node.files[0];node.value='';if(file)await importRepo(file);}
    if(node.id==='photo-picker'){const file=node.files[0];node.value='';await importPhoto(file);}
    if(node.id==='keepPhoto'&&selectedPhoto)selectedPhoto.keepPhoto=node.checked;
    if(node.id==='uiLanguage')return await switchInterface(node.value);
    if(node.id==='language'){await preference({language:node.value});if(page==='reader')toast(tr('下次处理将使用','Next answer language · ')+languageName(node.value));}
    if(node.id==='saveHistory')await preference({history:node.checked});
    if(node.id==='models'){whichModel=node.value;}
    if(node.id==='account'){
      auth=await api('select',{id:node.value});paintHeader();catalog=[];whichModel='';connectMessage='';
      if(prefs.provider==='chatgpt')await preference({provider:'chatgpt',model:''});
      paintHeader();
      if(account()?.enabled)await refreshModels();else modelPanel();
    }
  }catch(e){showError(e.message);}
});
document.addEventListener('input',e=>{
  const n=e.target,value=n.value;
  if(n.id==='deckRange'||n.id==='deckImageRange')return Deck.change(n);
  if(n.id==='repoSearch')Repo.search(value);
  if(n.id==='traceScenario'&&result?.action==='trace')result.scenario=value;
  if(n.id==='github')address=value;
  if(n.id==='typed'||n.id==='original'){
    if(n.id==='typed')typed=value;else if(!pickSource()?.sample)pickSource().source=value;
    $('#count').textContent=fmt(value.length)+(n.id==='typed'?' / 60,000':'')+tr(' 字',' characters');
    showError(value.length>limit?tr('原文超过 60,000 字，请选取部分内容。','Select up to 60,000 characters.'):'');
  }
  if(n.id==='search')filterHistory(value);
});
document.addEventListener('paste',e=>{
  if(dialog.open||controller||busy||page!=='home'||!e.clipboardData)return;
  // Pasting a rich selection often provides both text and a preview image.
  // Let the focused editor handle it as text without changing input modes.
  if(e.target?.matches?.('input,textarea,[contenteditable=true]')&&
    (e.clipboardData.types?.includes?.('text/plain')||e.clipboardData.getData?.('text/plain')))return;
  const items=Array.from(e.clipboardData.items||[]).filter(i=>i.kind==='file'&&i.type.startsWith('image/'));
  if(!items.length)return;
  e.preventDefault();
  if(items.length>1){toast(tr('一次只可粘贴一张照片。','Paste one photo at a time.'));return;}
  return importPhoto(items[0].getAsFile());
});
document.addEventListener('dragover',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();if(!dialog.open&&!controller&&!busy)$('#drop').hidden=false;
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('#drop').hidden=true;});
document.addEventListener('drop',e=>{
  if(!e.dataTransfer.files.length)return;e.preventDefault();$('#drop').hidden=true;
  if(dialog.open||controller||busy)return;
  if(e.dataTransfer.files.length!==1){toast(tr('一次请导入一份文件。','Import one file at a time.'));return;}
  return importFile(e.dataTransfer.files[0]);
});
async function boot(){
  try{
    if(!preview){
      const data=await api('init');Skills.init(data.skills);prefs=data.prefs;auth=data.auth;recent=data.recent;network=data.network;
    }
    localize();home();
  }catch(e){
    root.innerHTML=`<section class="shell"><div class="empty surface"><h2>${tr('工作台尚未连接','Workspace disconnected')}</h2><p class="muted">${esc(Messages.local(e.message))}</p></div></section>`;
  }
}
boot();
