'use strict';
// A map can inspect every loaded file. Guides only use the frozen selection.
const Study=(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const system=text=>typeof Messages==='undefined'?text:Messages.local(text);
  const routes=new WeakMap(),traces=new WeakMap(),graphs=new WeakMap(),modes=new WeakMap();
  const readingMode=w=>modes.get(w)||'route';
  const guideActions=()=>[['route','NotebookText',tr('章节阅读','Chapters')],['trace','CirclePlay',tr('跟随执行','Walkthrough')]];
  let writes=Promise.resolve();
  const number=n=>String(n).padStart(2,'0');
  const locationOf=s=>s.path+'#L'+s.start+(s.end>s.start?'-L'+s.end:'');
  const formatRange=s=>'L'+s.start+(s.end>s.start?'–'+s.end:'');
  const viewActions=()=>[
    ['files','FolderOpen',tr('文件视图','Files')],['logic','Network',tr('逻辑视图','Logic')]
  ];
  function graphFor(w){
    const cached=graphs.get(w);
    if(cached?.size===w.docs.size&&cached.english===!!globalThis.FolioEnglish)return cached.graph;
    const documents=[...w.docs.values()].filter(d=>!Repo.documentation(d.path));
    const graph=folioStructure(documents,w.entry);
    graphs.set(w,{size:w.docs.size,english:!!globalThis.FolioEnglish,graph});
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
    const status=logic?tr(
      `本机分析 · ${g.nodes.length} 个模块 · ${g.edges.length} 条关系${g.truncated?' · 部分已载入内容未展开':''}`,
      `Local analysis · Modules: ${g.nodes.length} · Links: ${g.edges.length}${g.truncated?' · Partial':''}`
    ):tr(`${w.history?'历史选段':'可浏览'} · ${fmt(w.files.length)} 个文件 · 已勾选 ${w.included.size} 个`,
      `${w.history?'Saved':'Available'} · Files: ${fmt(w.files.length)} · Selected: ${w.included.size}`);
    const info=w.loading?tr('正在读取 ','Loading ')+w.loading+'…':logic?
      tr('仅分析已载入的源码，动态调用可能缺失。点击模块或函数定位代码。','Select a module or function to see its code. Only loaded files are indexed. Dynamic calls may be missing.'):
      tr('打开文件后，逻辑视图会更新。勾选决定讲解项目和智能阅读的范围。','Opening a file updates the logic view. Check files to include them in the explanation or reading guide.');
    return `<div id="repoWorkspace" class="repoWorkspace inReader inMap ${logic?'logicView':'filesView'}">
      <div class="repoHead">
        ${Repo.title(w)}
        <div class="row">${w.first?Repo.followButton(w,w.loading?'disabled':''):''}${tabs(viewActions(),result.view,'study-view')}</div>
      </div>
      <div class="repoLayout mapLayout">
        ${logic?`<aside class="mapNavigation" aria-label="${tr('模块和调用关系','Modules and calls')}">${folioLogicMap(g,w.path,w.first)}</aside>`:directory(w)}
        ${fileBox(w,false,true,true)}
      </div>
      <div class="mapInfo"><b>${esc(status)}</b><span role="status" class="${w.error?'unverified':''}">${esc(system(w.error)||info)}</span></div>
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
    if(r.workspace.sample)return ProjectLesson.chapters(r.snapshot);
    const parsed=r.local?null:folioReading.parse(r.turns[0]?.answer||'',r.snapshot);
    if(parsed?.steps.length)return parsed;
    return {...folioReading.fallback(r.snapshot,selectedGraph(r.snapshot)),fallback:true,skipped:0};
  }
  function setup(r){
    if(!r.snapshot)return;
    // Switch only locally generated instructions. Keep AI responses, user
    // scenarios, current source position and chapter progress intact.
    const previous=r.guide,english=!!globalThis.FolioEnglish;
    const relabel=previous&&(r.local||previous.fallback)&&previous.english!==english;
    if((previous&&!relabel)||(r.error&&!r.localError))return;
    const trace=r.action==='trace';
    const guide=trace?Follow.build(r,selectedGraph):chapters(r);
    const {steps}=guide;
    if(!steps.length){
      r.localError=true;
      r.error=trace?tr('请勾选含有实现的文件，选择有可执行语句的行，或尝试用 AI 推演。','Select files with implementations, choose an executable line or try an AI walkthrough.'):tr('没有找到可定位的代码段，请选择其他源码。','No matching code found. Select other source files.');return;
    }
    const index=previous?.index??r.progress?.index??0;
    const completed=previous?[...previous.done]:r.progress?.done||[];
    r.guide={...guide,english,index:steps[index]?index:0,done:new Set(trace?[]:completed.filter(i=>steps[i]))};
    if(!relabel)point(r);
    (trace?traces:routes).set(r.workspace,r);
  }
  function save(r){
    if(!r.id||!prefs.history)return;
    const body={id:r.id,index:r.guide.index,done:[...r.guide.done]};
    // Queue only progress, never original code or completed requests. A stale
    // update cannot recreate a deleted item or replace a newer chapter.
    writes=writes.then(()=>api('reading-progress',body)).catch(()=>{
      if(result===r)toast(tr('本次进度只保留在当前窗口。','Progress is available only in this window.'));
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
    if(!options&&cached&&cached.source===task.source&&cached.language===prefs.language&&(w.sample||trace||!cached.local||!current())){
      result=context.parent?.guide===cached.guide?context.parent:
        {...cached,parent:context.parent,fromHistory:context.fromHistory};
      cache.set(w,result);
      point(result);viewResult();return;
    }
    if(!trace&&!w.sample&&current())return execute('route',{...task,repeat:previous?.action==='trace'});
    result={...context,source:task.source,snapshot:task.snapshot,local:true,model:trace?tr('本地推演','Local walkthrough'):tr('本地路线','Local guide')};
    if(trace&&previous?.action==='trace')result.scenario=previous.scenario??previous.snapshot.scenario;
    viewResult();
  }
  function head(r,running){
    const back=r.parent?({route:tr('返回阅读路线','Back to chapters'),trace:tr('返回跟随执行','Back to walkthrough'),map:tr('返回项目地图','Back to map')}[r.parent.action]||tr('返回原讲解','Back to explanation')):
      r.fromHistory?tr('返回历史记录','Back to history'):tr('返回工作台','Back to workspace');
    return `<div class="sectionhead">
      <button class="textbtn" data-act="back" ${running?'disabled':''}>${icon('ArrowLeft')}${back}</button>
      <div class="taskgroup">${tabs(githubActions,r.action==='trace'?'route':r.action,'other',running)}${r.workspace?.sample?
        `<button class="textbtn link" data-act="own">${tr('退出示例','Exit sample')}</button>`:langPicker(running)}</div>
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
    const trace=r.action==='trace',label=trace?tr('执行步骤','walkthrough'):tr('阅读路线','reading guide');
    const tools=r.guide?btn('copy','Copy',tr('复制','Copy ')+label)+btn('download','Download',tr('导出','Export ')+label):'';
    const retry=trace||!r.guide||r.workspace.sample?'':r.local?'<button data-act="study-retry" class="textbtn link">'+tr('用 AI 生成','Use AI')+'</button>':
      btn('study-retry','RotateCw',tr('用当前勾选重新生成路线','Regenerate the guide from the current selection'));
    return `<div class="subhead readingModes">${tabs(guideActions(),r.action,'study-mode')}
      <div class="right">${tools}${retry}</div></div>`;
  }
  function guidePanel(r,running){
    const header=guideHeader(r);
    if(r.action==='trace')return Follow.panel(r,running,header,stepList,locationButton);
    if(running)return `<div class="routeMessage" role="status">${spin()}<h2>${tr('正在生成阅读路线','Building your reading guide')}</h2>
      <p>${tr('沿着源码中的调用关系安排章节，完成后会打开第一段代码。','Following calls through the code. The first excerpt will open automatically.')}</p>
      <button class="secondary" data-act="stop">${icon('Square')}${tr('停止生成','Stop')}</button></div>`;
    if(r.error)return `${header}<div class="routeMessage"><h2>${tr('本次路线未生成','Could not build the guide')}</h2><p>${esc(system(r.error))}</p><div class="row">
      <button class="secondary" data-act="study-local">${tr('使用本地路线','Use local guide')}</button>
      <button class="primary" data-act="study-retry">${tr('重试','Retry')}</button></div></div>`;
    const {steps,index,done,skipped,fallback}=r.guide,s=steps[index];
    const all=done.size===steps.length,last=index===steps.length-1;
    const note=r.workspace.sample?tr('这是预制阅读路线，未调用 AI。切换到「跟随执行」可查看变量变化。','Built-in chapters. No AI used. Choose Walkthrough to follow the variables.'):
      r.local?tr('本地路线根据勾选的源码生成，未调用模型。','Generated on this device from the selected files. No model used.'):
      fallback?tr('模型未返回可定位的章节，已改用本机源码结构生成路线。','The model returned no chapters linked to code. Showing a local guide instead.'):
      r.model+(skipped?tr(' · 已略过 '+skipped+' 个重复或无法定位的章节。',' · Duplicate or unlinked chapters skipped: '+skipped):'');
    const currentLabel=all?tr('全部读完','Done'):last?(done.has(index)?tr('继续未读','Resume'):done.size===steps.length-1?tr('完成阅读','Finish'):tr('完成并继续','Done & next')):tr('完成并继续','Done & next');
    return `${header}
      ${r.local?'<div class="routeLocal">'+esc(Repo.stats(r.snapshot))+''+tr(' · 仅本机',' · Local only')+'</div>':Repo.coverage(r.snapshot,r.action)}
      <div class="guideScroll">
        <div class="routeProgress"><span>${all?tr('阅读完成','Completed'):tr('阅读进度','Progress')}</span><progress max="${steps.length}" value="${done.size}" aria-label="${tr('阅读进度','Reading progress')}"></progress>
          <strong>${done.size} / ${steps.length}</strong></div>
        ${note?'<p class="routeNote">'+esc(note)+'</p>':''}
        <section class="chapterCard" aria-live="polite">
          <div class="chapterTop"><span>${tr(`第 ${number(index+1)} 章`,`Chapter ${number(index+1)}`)}</span>
          <button data-act="study-locate" class="textbtn link">${icon('CodeXml')}${tr('定位源码','Show code')}</button></div>
          <h2>${esc(s.title)}</h2>
          ${locationButton(s)}
          <p class="chapterGoal">${esc(s.goal)}</p><p class="chapterText">${esc(s.explanation)}</p>
        </section>
        ${stepList(r.guide,tr('阅读章节','Chapters'))}
      </div>
      <div class="panefooter routeButtons">
        <button class="textbtn" data-act="study-prev" ${index===0?'disabled':''}>${icon('ChevronLeft')}${tr('上一章','Previous')}</button>
        <button class="textbtn" data-act="study-toggle">${done.has(index)?tr('标为未读','Mark unread'):tr('标为已读','Mark read')}</button>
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
    return '# '+r.title+tr(' · 阅读路线',' · Reading guide')+'\n\n'+r.guide.steps.map((s,i)=>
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
    if(w.sample&&['study-assume','study-simulate','study-retry'].includes(act))return;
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
      result={...r,local:true,error:'',id:null,model:tr('本地路线','Local guide'),turns:[],guide:null};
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
