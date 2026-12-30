'use strict';
// Both project tools are opt-in. The map only inspects loaded text. For an
// AI route the only input is the immutable snapshot of the selected lines.
const Study=(()=>{
  const routes=new WeakMap(),graphs=new WeakMap();
  let writes=Promise.resolve();
  const number=n=>String(n).padStart(2,'0');
  const locationOf=s=>s.path+'#L'+s.start+(s.end>s.start?'-L'+s.end:'');
  const formatRange=s=>'L'+s.start+(s.end>s.start?'–'+s.end:'');
  const viewActions=[
    ['files','FolderOpen','文件视图'],['logic','Network','逻辑视图']
  ];
  function graphFor(w){
    const cached=graphs.get(w);
    if(cached?.size===w.docs.size)return cached.graph;
    const documents=[...w.docs.values()].filter(d=>!Repo.documentation(d.path));
    const graph=folioStructure(documents,w.entry);
    graphs.set(w,{size:w.docs.size,graph});
    return graph;
  }
  function summaries(w){
    return new Map(graphFor(w).nodes.map(n=>[n.path,n.role+' · '+n.summary]));
  }
  function showSource(){
    if(globalThis.matchMedia?.('(max-width: 788px)').matches)
      $('.repoSource')?.scrollIntoView?.({block:'nearest'});
  }
  function mapWorkspace(w,directory,fileBox){
    const logic=result.view==='logic',g=logic?graphFor(w):null;
    const status=logic?`本机分析 · ${g.nodes.length} 个模块 · ${g.edges.length} 条关系${g.truncated?' · 部分已载入内容未展开':''}`:
      `${w.history?'历史选段':'可浏览'} · ${fmt(w.files.length)} 个文件 · 已勾选 ${w.included.size} 个`;
    const info=w.loading?'正在读取 '+w.loading+'…':logic?
      '仅分析已载入的源码，动态调用可能缺失。点击模块或函数定位代码。':
      '打开文件后，逻辑视图会更新。勾选决定讲解项目和智能阅读的范围。';
    return `<div id="repoWorkspace" class="repoWorkspace inReader inMap ${logic?'logicView':'filesView'}">
      <div class="repoHead">
        <div class="repoTitle">${icon('Git')}<button class="repoUrl cut" data-act="repo-open" title="${esc(w.url)}">${esc(w.title)} ${icon('ExternalLink')}</button>
          ${btn('repo-link','Copy','复制仓库地址')}</div>
        ${tabs(viewActions,result.view,'study-view')}
      </div>
      <div class="repoLayout mapLayout">
        ${logic?`<aside class="mapNavigation" aria-label="模块和调用关系">${folioLogicMap(g,w.path,w.first)}</aside>`:directory(w)}
        ${fileBox(w,false,true,true)}
      </div>
      <div class="mapInfo"><b>${esc(status)}</b><span role="status" class="${w.error?'unverified':''}">${esc(w.error||info)}</span></div>
    </div>`;
  }
  function focusModule(w){
    const g=graphFor(w);
    if(g.nodes.length&&!g.nodes.some(n=>n.path===w.path))Repo.locate(w,g.nodes[0].path);
  }
  function mapJump(w,id){
    if(result?.action!=='map'||result.view!=='logic'||w.loading)return;
    const m=/^(\d+):(\d+):(\d+)$/.exec(id);
    if(!m)return;
    const node=graphFor(w).nodes[+m[1]];
    if(node&&Repo.locate(w,node.path,+m[2],+m[3])){
      w.error='';Repo.refresh(w,true);showSource();
      const panel=$('.lm-body'),row=$('.lm-call.lm-hit, .lm-ref.lm-hit')?.closest?.('.lm-call, .lm-peer')||$('.lm-def[aria-current="true"]');
      if(panel?.getBoundingClientRect&&row?.getBoundingClientRect){
        const offset=row.getBoundingClientRect().top-panel.getBoundingClientRect().top;
        if(offset>panel.clientHeight-row.offsetHeight)panel.scrollTop+=offset-panel.clientHeight/3;
      }
    }
  }
  // Use just the excerpt for a local route, including after restoration from history.
  function localSteps(snapshot){
    const docs=snapshot.parts.filter(p=>!Repo.documentation(p.path))
      .map(p=>({path:p.path,first:p.start,rows:p.text.split('\n')}));
    return folioReading.fallback(snapshot,folioStructure(docs,snapshot.entry));
  }
  function point(r){
    const chapter=r.guide?.steps[r.guide.index];
    return chapter&&Repo.locate(r.workspace,chapter.path,chapter.start,chapter.end);
  }
  function setup(r){
    if(r.guide||r.error||!r.snapshot)return;
    const parsed=r.local?{steps:[],skipped:0}:folioReading.parse(r.turns[0]?.answer||'',r.snapshot);
    const fallback=!parsed.steps.length;
    const {steps}=fallback?localSteps(r.snapshot):parsed;
    if(!steps.length){r.error='没有找到可定位的代码段，请选择其他源码。';return;}
    const index=r.progress?.index||0;
    r.guide={steps,index:steps[index]?index:0,done:new Set((r.progress?.done||[]).filter(i=>steps[i])),
      fallback,skipped:parsed.skipped};
    point(r);
    routes.set(r.workspace,{...r,parent:null});
  }
  function save(r){
    if(!r.id||!prefs.history)return;
    const body={id:r.id,index:r.guide.index,done:[...r.guide.done]};
    // Queue only progress, never original code or completed requests. A stale
    // update cannot recreate a deleted item or replace a newer chapter.
    writes=writes.then(()=>api('reading-progress',body)).catch(()=>{
      if(result===r)toast('本次进度只保留在当前窗口。');
    });
    return writes;
  }
  async function start(w,action){
    if(w.loading||controller||busy)return;
    const previous=page==='reader'&&result?.workspace===w?result:null;
    const context={kind:'github',workspace:w,title:w.title,action,turns:[],language:prefs.language,
      fromHistory:!!previous?.fromHistory,parent:previous?.parent||previous};
    if(action==='map'){
      if(context.parent?.action==='map'){
        result=context.parent;
        if(result.view==='logic')focusModule(w);
        viewResult();return;
      }
      const view=graphFor(w).nodes.length?'logic':'files';
      result={...context,view};
      if(view==='logic')focusModule(w);
      viewResult();return;
    }
    const task=Repo.plan(w,'route',prefs.provider);
    const cached=routes.get(w);
    if(cached&&cached.source===task.source&&cached.language===prefs.language&&(!cached.local||!current())){
      result=context.parent?.guide===cached.guide?context.parent:
        {...cached,parent:context.parent,fromHistory:context.fromHistory};
      point(result);viewResult();return;
    }
    if(current())return execute('route',task);
    result={...context,source:task.source,snapshot:task.snapshot,local:true,model:'本地路线'};
    viewResult();
  }
  function head(r,running){
    const back=r.parent?({route:'返回阅读路线',map:'返回项目地图'}[r.parent.action]||'返回原讲解'):
      r.fromHistory?'返回历史记录':'返回工作台';
    return `<div class="sectionhead">
      <button class="textbtn" data-act="back" ${running?'disabled':''}>${icon('ArrowLeft')}${back}</button>
      <div class="taskgroup">${tabs(githubActions,r.action,'other',running)}${langPicker(running)}</div>
    </div>`;
  }
  function guidePanel(r,running){
    if(running)return `<div class="routeMessage" role="status">${spin()}<h2>正在生成阅读路线</h2>
      <p>沿着源码中的调用关系安排章节，完成后会打开第一段代码。</p>
      <button class="secondary" data-act="stop">${icon('Square')}停止生成</button></div>`;
    if(r.error)return `<div class="routeMessage"><h2>本次路线未生成</h2><p>${esc(r.error)}</p><div class="row">
      <button class="secondary" data-act="study-local">使用本地路线</button>
      <button class="primary" data-act="study-retry">重试</button></div></div>`;
    const {steps,index,done,skipped,fallback}=r.guide,s=steps[index];
    const all=done.size===steps.length,last=index===steps.length-1;
    const note=r.local?'未调用模型，已根据本机源码结构生成基础路线。':
      fallback?'模型未返回可定位的章节，已改用本机源码结构生成路线。':
      skipped?'已略过 '+skipped+' 个重复或无法定位的章节。':'';
    const currentLabel=all?'全部读完':last?(done.has(index)?'继续未读':done.size===steps.length-1?'完成阅读':'完成并继续'):'完成并继续';
    return `<div class="subhead">
      <div class="row shrink">${badge('route')}<h2>智能阅读</h2>
        <span class="tiny cut" title="${esc(r.model)}">${esc(r.model)}</span></div>
      <div class="right">${btn('copy','Copy','复制阅读路线')+btn('download','Download','导出阅读路线')}
        ${r.local?'<button data-act="study-retry" class="textbtn link">用 AI 生成</button>':btn('study-retry','RotateCw','用当前勾选重新生成路线')}</div>
      </div>
      ${r.local?'<div class="routeLocal">'+esc(Repo.stats(r.snapshot))+' · 仅本机</div>':Repo.coverage(r.snapshot,r.action)}
      <div class="guideScroll">
        <div class="routeProgress"><span>${all?'阅读完成':'阅读进度'}</span><progress max="${steps.length}" value="${done.size}" aria-label="阅读进度"></progress>
          <strong>${done.size} / ${steps.length}</strong></div>
        ${note?'<p class="routeNote">'+esc(note)+'</p>':''}
        <section class="chapterCard" aria-live="polite">
          <div class="chapterTop"><span>第 ${number(index+1)} 章</span>
          <button data-act="study-locate" class="textbtn link">${icon('CodeXml')}定位源码</button></div>
          <h2>${esc(s.title)}</h2>
          <button class="chapterPath" data-act="study-locate" title="${esc(s.path)}"><span class="cut">${esc(s.path)}</span><b>${formatRange(s)}</b></button>
          <p class="chapterGoal">${esc(s.goal)}</p><p class="chapterText">${esc(s.explanation)}</p>
        </section>
        <div class="routeList" aria-label="阅读章节">${steps.map((step,i)=>`<button type="button" class="routeStep${i===index?' current':''}${done.has(i)?' complete':''}"
          aria-current="${i===index?'step':'false'}" data-act="study-step" data-id="${i}" title="${esc(locationOf(step))}">
          <span class="stepNumber">${done.has(i)?icon('Check'):number(i+1)}</span>
          <span class="cut">${esc(step.title)}</span><small class="cut">${esc(step.path.split('/').at(-1))}</small>
          ${icon('ChevronRight')}</button>`).join('')}</div>
      </div>
      <div class="panefooter routeButtons">
        <button class="textbtn" data-act="study-prev" ${index===0?'disabled':''}>${icon('ChevronLeft')}上一章</button>
        <button class="textbtn" data-act="study-toggle">${done.has(index)?'标为未读':'标为已读'}</button>
        <button class="primary" data-act="study-next" ${all?'disabled':''}>${currentLabel}${icon(all?'Check':'ArrowRight')}</button>
      </div>`;
  }
  function render(r,running){
    const map=r.action==='map';
    if(!map&&!running)setup(r);
    const workspace=Repo.workspace(r.workspace,true,running);
    const panes=map?`<section class="surface pane repoPane mapPane">${workspace}</section>`:
      `<div class="panes"><section class="surface pane repoPane">${workspace}</section>
       <section class="surface pane routePane">${guidePanel(r,running)}</section></div>`;
    root.innerHTML=`<div class="reader repoReader ${map?'mapReader':'routeReader'}">${head(r,running)}${panes}${map||r.local?'':notice()}</div>`;
    Repo.reveal(r.workspace);
  }
  function output(r){
    return '# '+r.title+' · 阅读路线\n\n'+r.guide.steps.map((s,i)=>
      '## '+number(i+1)+' '+s.title+'\n\n'+locationOf(s)+'\n\n'+s.goal+'\n\n'+s.explanation).join('\n\n');
  }
  async function handle(act,id){
    const r=result,w=r?.workspace;
    if(page!=='reader'||!w||controller||w.loading)return;
    if(act==='repo-map-jump')return mapJump(w,id);
    if(act==='study-view'&&r.action==='map'&&['logic','files'].includes(id)){
      if(id===r.view)return;
      r.view=id;
      if(id==='logic')focusModule(w);
      Repo.refresh(w,true);return;
    }
    if(r.action!=='route')return;
    if(act==='study-retry'){
      const task=Repo.plan(w,'route',prefs.provider);
      return execute('route',{...task,repeat:true});
    }
    if(act==='study-local'){
      result={...r,local:true,error:'',id:null,model:'本地路线',turns:[],guide:null};
      viewResult();return;
    }
    const g=r.guide;if(!g)return;
    const current=g.index;
    switch(act){
      case 'study-step':if(!/^\d+$/.test(id)||!g.steps[+id])return;g.index=+id;break;
      case 'study-prev':g.index=Math.max(0,current-1);break;
      case 'study-toggle':if(g.done.has(current))g.done.delete(current);else g.done.add(current);break;
      case 'study-next':{
        g.done.add(current);
        const next=g.steps.findIndex((_,i)=>i>current&&!g.done.has(i));
        const first=next===-1?g.steps.findIndex((_,i)=>!g.done.has(i)):next;
        if(first!==-1)g.index=first;
        break;
      }
      case 'study-locate':point(r);Repo.refresh(w,true);showSource();return;
      default:return;
    }
    point(r);viewResult();
    if(g.index!==current||act==='study-step')showSource();
    return save(r);
  }
  return {start,render,head,mapWorkspace,summaries,handle,output,point,wait:()=>writes};
})();
