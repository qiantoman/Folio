'use strict';
// A map can inspect every loaded file. Guides only use the frozen selection.
const Study=(()=>{
  const routes=new WeakMap(),traces=new WeakMap(),graphs=new WeakMap(),modes=new WeakMap();
  const readingMode=w=>modes.get(w)||'route';
  const guideActions=[['route','NotebookText','章节阅读'],['trace','CirclePlay','跟随执行']];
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
        ${Repo.title(w)}
        <div class="row">${w.first?Repo.followButton(w,w.loading?'disabled':''):''}${tabs(viewActions,result.view,'study-view')}</div>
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
  function selectedGraph(snapshot){
    const docs=snapshot.parts.filter(p=>!Repo.documentation(p.path))
      .map(p=>({path:p.path,first:p.start,rows:p.text.split('\n')}));
    return folioStructure(docs,snapshot.entry);
  }
  function point(r){
    const chapter=r.guide?.steps[r.guide.index];
    return chapter&&Repo.locate(r.workspace,chapter.path,chapter.start,chapter.end);
  }
  function chapters(r){
    const parsed=r.local?null:folioReading.parse(r.turns[0]?.answer||'',r.snapshot);
    if(parsed?.steps.length)return parsed;
    return {...folioReading.fallback(r.snapshot,selectedGraph(r.snapshot)),fallback:true,skipped:0};
  }
  function setup(r){
    if(r.guide||r.error||!r.snapshot)return;
    const trace=r.action==='trace';
    const guide=trace?Follow.build(r,selectedGraph):chapters(r);
    const {steps}=guide;
    if(!steps.length){
      r.error=trace?'请勾选含有实现的文件，选择有可执行语句的行，或尝试用 AI 推演。':'没有找到可定位的代码段，请选择其他源码。';return;
    }
    const index=r.progress?.index||0;
    r.guide={...guide,index:steps[index]?index:0,done:new Set(trace?[]:(r.progress?.done||[]).filter(i=>steps[i]))};
    point(r);
    (trace?traces:routes).set(r.workspace,r);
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
  async function start(w,action,options){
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
    // A mode change is a sibling view, not a new entry in the back stack.
    const trace=action==='trace';
    if(previous?.action==='trace'||previous?.action==='route')context.parent=previous.parent;
    const cache=trace?traces:routes,cached=cache.get(w);
    const last=trace&&cached?.snapshot;
    const resume=last&&(!last.anchor||w.included.has(last.anchor.path));
    // A local walk is not constrained by the connected model's context size.
    // Re-plan with the real provider only when the user requests a simulation.
    const provider=trace&&(options||!resume||cached.local)?'local':prefs.provider;
    const task=Repo.plan(w,action,provider,options??(resume?last:{}));
    if(!options&&cached&&cached.source===task.source&&cached.language===prefs.language&&(trace||!cached.local||!current())){
      result=context.parent?.guide===cached.guide?context.parent:
        {...cached,parent:context.parent,fromHistory:context.fromHistory};
      cache.set(w,result);
      point(result);viewResult();return;
    }
    if(!trace&&current())return execute('route',{...task,repeat:previous?.action==='trace'});
    result={...context,source:task.source,snapshot:task.snapshot,local:true,model:trace?'本地推演':'本地路线'};
    if(trace&&previous?.action==='trace')result.scenario=previous.scenario??previous.snapshot.scenario;
    viewResult();
  }
  function head(r,running){
    const back=r.parent?({route:'返回阅读路线',trace:'返回跟随执行',map:'返回项目地图'}[r.parent.action]||'返回原讲解'):
      r.fromHistory?'返回历史记录':'返回工作台';
    return `<div class="sectionhead">
      <button class="textbtn" data-act="back" ${running?'disabled':''}>${icon('ArrowLeft')}${back}</button>
      <div class="taskgroup">${tabs(githubActions,r.action==='trace'?'route':r.action,'other',running)}${langPicker(running)}</div>
    </div>`;
  }
  function locationButton(s){
    return `<button class="chapterPath" data-act="study-locate" title="${esc(s.path)}"><span class="cut">${esc(s.path)}</span><b>${formatRange(s)}</b></button>`;
  }
  function stepList({steps,index,done},label){
    return `<div class="routeList" aria-label="${label}">${steps.map((step,i)=>`<button type="button" class="routeStep${i===index?' current':''}${done.has(i)?' complete':''}"
          aria-current="${i===index?'step':'false'}" data-act="study-step" data-id="${i}" title="${esc(locationOf(step))}">
          <span class="stepNumber">${done.has(i)?icon('Check'):number(i+1)}</span>
          <span class="cut">${esc(step.title)}</span><small class="cut">${esc(step.path.split('/').at(-1))}</small>
          ${icon('ChevronRight')}</button>`).join('')}</div>`;
  }
  function guideHeader(r){
    const trace=r.action==='trace',label=trace?'执行步骤':'阅读路线';
    const tools=r.guide?btn('copy','Copy','复制'+label)+btn('download','Download','导出'+label):'';
    const retry=trace||!r.guide?'':r.local?'<button data-act="study-retry" class="textbtn link">用 AI 生成</button>':
      btn('study-retry','RotateCw','用当前勾选重新生成路线');
    return `<div class="subhead readingModes">${tabs(guideActions,r.action,'study-mode')}
      <div class="right">${tools}${retry}</div></div>`;
  }
  function guidePanel(r,running){
    const header=guideHeader(r);
    if(r.action==='trace')return Follow.panel(r,running,header,stepList,locationButton);
    if(running)return `<div class="routeMessage" role="status">${spin()}<h2>正在生成阅读路线</h2>
      <p>沿着源码中的调用关系安排章节，完成后会打开第一段代码。</p>
      <button class="secondary" data-act="stop">${icon('Square')}停止生成</button></div>`;
    if(r.error)return `${header}<div class="routeMessage"><h2>本次路线未生成</h2><p>${esc(r.error)}</p><div class="row">
      <button class="secondary" data-act="study-local">使用本地路线</button>
      <button class="primary" data-act="study-retry">重试</button></div></div>`;
    const {steps,index,done,skipped,fallback}=r.guide,s=steps[index];
    const all=done.size===steps.length,last=index===steps.length-1;
    const note=r.local?'本地路线根据勾选的源码生成，未调用模型。':
      fallback?'模型未返回可定位的章节，已改用本机源码结构生成路线。':
      r.model+(skipped?' · 已略过 '+skipped+' 个重复或无法定位的章节。':'');
    const currentLabel=all?'全部读完':last?(done.has(index)?'继续未读':done.size===steps.length-1?'完成阅读':'完成并继续'):'完成并继续';
    return `${header}
      ${r.local?'<div class="routeLocal">'+esc(Repo.stats(r.snapshot))+' · 仅本机</div>':Repo.coverage(r.snapshot,r.action)}
      <div class="guideScroll">
        <div class="routeProgress"><span>${all?'阅读完成':'阅读进度'}</span><progress max="${steps.length}" value="${done.size}" aria-label="阅读进度"></progress>
          <strong>${done.size} / ${steps.length}</strong></div>
        ${note?'<p class="routeNote">'+esc(note)+'</p>':''}
        <section class="chapterCard" aria-live="polite">
          <div class="chapterTop"><span>第 ${number(index+1)} 章</span>
          <button data-act="study-locate" class="textbtn link">${icon('CodeXml')}定位源码</button></div>
          <h2>${esc(s.title)}</h2>
          ${locationButton(s)}
          <p class="chapterGoal">${esc(s.goal)}</p><p class="chapterText">${esc(s.explanation)}</p>
        </section>
        ${stepList(r.guide,'阅读章节')}
      </div>
      <div class="panefooter routeButtons">
        <button class="textbtn" data-act="study-prev" ${index===0?'disabled':''}>${icon('ChevronLeft')}上一章</button>
        <button class="textbtn" data-act="study-toggle">${done.has(index)?'标为未读':'标为已读'}</button>
        <button class="primary" data-act="study-next" ${all?'disabled':''}>${currentLabel}${icon(all?'Check':'ArrowRight')}</button>
      </div>`;
  }
  function render(r,running){
    const map=r.action==='map';
    if(!map&&!running){modes.set(r.workspace,r.action);setup(r);}
    const workspace=Repo.workspace(r.workspace,true,running);
    const panes=map?`<section class="surface pane repoPane mapPane">${workspace}</section>`:
      `<div class="panes"><section class="surface pane repoPane">${workspace}</section>
       <section class="surface pane routePane">${guidePanel(r,running)}</section></div>`;
    root.innerHTML=`<div class="reader repoReader ${map?'mapReader':'routeReader'}">${head(r,running)}${panes}${map||r.local?'':notice()}</div>`;
    Repo.reveal(r.workspace);
  }
  function output(r){
    if(r.action==='trace')return Follow.output(r,locationOf);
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
    const trace=r.action==='trace';
    if(!trace&&r.action!=='route')return;
    if(act==='study-mode'&&['route','trace'].includes(id))return id===r.action?undefined:start(w,id);
    if(trace&&act==='study-assume')return Follow.assume(r,id);
    if(trace&&act==='study-entry')return start(w,'trace',{});
    if(trace&&act==='study-local')return start(w,'trace',{anchor:r.snapshot.anchor});
    if(trace&&act==='study-simulate'){
      const task=Repo.plan(w,'trace',prefs.provider,{anchor:r.snapshot.anchor,scenario:r.scenario??r.snapshot.scenario});
      return execute('trace',{...task,repeat:true});
    }
    if(!trace&&act==='study-retry'){
      const task=Repo.plan(w,'route',prefs.provider);
      return execute('route',{...task,repeat:true});
    }
    if(!trace&&act==='study-local'){
      result={...r,local:true,error:'',id:null,model:'本地路线',turns:[],guide:null};
      viewResult();return;
    }
    const g=r.guide;if(!g)return;
    const current=g.index;
    switch(act){
      case 'study-step':if(!/^\d+$/.test(id)||!g.steps[+id])return;g.index=+id;break;
      case 'study-prev':g.index=Math.max(0,current-1);break;
      case 'study-over':case 'study-out':{
        if(!trace)return;
        const next=act==='study-over'?folioTrace.over(g.steps,current):folioTrace.out(g.steps,current);
        if(next<0)return;
        g.index=next;break;
      }
      case 'study-toggle':if(trace)return;if(g.done.has(current))g.done.delete(current);else g.done.add(current);break;
      case 'study-next':{
        if(trace){g.index=Math.min(current+1,g.steps.length-1);break;}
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
    if(g.index!==current||act==='study-step'){
      if(trace&&globalThis.matchMedia?.('(max-width: 788px)').matches){
        // Keep the selected code and step controls in reach on a stacked screen.
        $('.traceButtons')?.scrollIntoView?.({block:'nearest'});
      }else showSource();
    }
    return save(r);
  }
  return {start,readingMode,render,head,mapWorkspace,summaries,handle,output,point,wait:()=>writes};
})();
