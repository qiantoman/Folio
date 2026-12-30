'use strict';

// The walkthrough is a reader, never a runner. Both producers go through the
// same source-range check before anything can be highlighted in the workspace.
const Follow=(()=>{
  const kinds={entry:'起点',call:'调用',enter:'进入函数',assign:'赋值',branch:'条件判断',
    loop:'循环',return:'返回',resume:'回到调用处',output:'输出',unknown:'待确认'};
  function build(r,graph){
    const {snapshot}=r;
    const parsed=r.local?null:folioTrace.parse(r.turns[0]?.answer,snapshot);
    if(parsed?.steps.length)return parsed;
    const local=folioTrace.parse(folioWalk(snapshot,graph(snapshot)),snapshot);
    return {...local,fallback:!r.local};
  }
  function status(r){
    return (r.local||r.guide?.fallback?'本地推演':'AI 推演 · '+r.model)+' · 未运行程序';
  }
  function note(g){
    const notes=[];
    if(g.fallback)notes.push('模型未返回可定位的步骤，已切换到本地推演，未采用自定义场景。');
    if(g.skipped)notes.push('已略过 '+g.skipped+' 个无效步骤，调用过程可能不完整。');
    if(g.truncated)notes.push('推演只覆盖部分过程。可指定输入或分支，再用 AI 推演。');
    return notes.join(' ');
  }
  function controls(r){
    const anchor=r.snapshot.anchor;
    return `<div class="traceControls">
      <div class="traceScope"><span class="cut" title="${esc(status(r))}">${esc(status(r))}</span>
        <button class="textbtn link" data-act="study-entry" title="按当前勾选在本机重新推演">${icon('RotateCcw')}${anchor?'从入口开始':'按勾选重读'}</button></div>
      ${anchor?`<div class="traceAnchor">选定位置 · ${esc(anchor.path)}#L${anchor.line}</div>`:''}
      <div class="traceForm">
        <input id="traceScenario" maxlength="300" autocomplete="off" value="${esc(r.scenario??r.snapshot.scenario??'')}"
          aria-label="自定义 AI 推演场景" placeholder="可选场景，例如输入 7 会怎样？">
        <button class="secondary" data-act="study-simulate" title="把当前勾选的源码和场景发送给所选模型">${icon('Sparkles')}用 AI 推演</button>
      </div>
    </div>`;
  }
  function stoppedAtBranch({local,guide:g}){
    return local&&g?.truncated&&g.index===g.steps.length-1&&g.steps[g.index].kind==='branch';
  }
  function branchOptions(r){
    if(!stoppedAtBranch(r))return '';
    return `<div class="traceBranches"><span>填入 AI 场景</span>
      <button data-act="study-assume" data-id="yes">假设条件成立</button>
      <button data-act="study-assume" data-id="no">假设条件不成立</button></div>`;
  }
  function assume(r,id){
    if(!stoppedAtBranch(r)||!['yes','no'].includes(id))return;
    const field=$('#traceScenario'),s=r.guide.steps[r.guide.index];
    const prefix='假设 '+s.path+' 第 '+s.start+' 行的条件';
    const assumption=yes=>prefix+(yes?'成立':'不成立')+'，继续推演后续调用和结果。';
    const draft=field.value.trim(),choice=assumption(id==='yes'),previous=assumption(id!=='yes');
    if(draft.endsWith(choice)){field.focus();return;}
    const text=draft.endsWith(previous)?draft.slice(0,-previous.length)+choice:[draft,choice].filter(Boolean).join(' ');
    if(text.length>300)return toast('场景超过 300 字，请先缩短输入。');
    r.scenario=field.value=text;
    field.focus();
  }
  function frames(s){
    if(!s.stack.length&&!s.changes.length)return '';
    return `<div class="traceState">
      ${s.stack.length?`<div class="traceStack"><span>调用栈</span>${s.stack.map(name=>'<code>'+esc(name)+'</code>').join(icon('ChevronRight'))}</div>`:''}
      ${s.changes.length?`<div class="traceVars" aria-label="变量变化">${s.changes.map(c=>
        `<div><code>${esc(c.name)}</code><samp>${esc(c.before)}</samp><span aria-label="变为">→</span><samp>${esc(c.after)}</samp></div>`).join('')}</div>`:''}
    </div>`;
  }
  function jump(act,label,title,disabled){
    return `<button class="textbtn" data-act="study-${act}" title="${title}" ${disabled?'disabled':''}>${label}</button>`;
  }
  function panel(r,running,header,list,location){
    if(running)return `<div class="routeMessage" role="status">${spin()}<h2>正在推演执行过程</h2>
      <p>根据勾选的源码梳理调用顺序和变量变化，不会运行仓库代码。</p>
      <button class="secondary" data-act="stop">${icon('Square')}停止生成</button></div>`;
    if(r.error)return `${header}<div class="guideScroll">${controls(r)}
      <div class="routeMessage"><h2>暂时无法推演</h2><p>${esc(r.error)}</p>
      ${r.local?'':'<button class="secondary" data-act="study-local">返回本地推演</button>'}</div></div>`;
    const g=r.guide,{steps,index}=g,s=steps[index],last=index===steps.length-1;
    const message=note(g);
    return `${header}
      ${Repo.coverage(r.snapshot,'trace',r.local)}
      <div class="guideScroll traceScroll">
        ${controls(r)}
        ${message?'<p class="routeNote">'+esc(message)+'</p>':''}
        <div class="routeProgress"><span>执行步骤</span><progress max="${steps.length}" value="${index+1}" aria-label="当前步骤"></progress>
          <strong>${index+1} / ${steps.length}</strong></div>
        <section class="chapterCard traceCard" aria-live="polite">
          <div class="chapterTop"><span>第 ${index+1} 步 · ${kinds[s.kind]}</span>
          <button data-act="study-locate" class="textbtn link">${icon('CodeXml')}定位源码</button></div>
          <h2>${esc(s.title)}</h2>
          ${location(s)}
          <p class="chapterText">${esc(s.explanation)}</p>
          ${branchOptions(r)}${frames(s)}
        </section>
        ${g.input?`<p class="traceInput">输入与假设 <span>${esc(g.input)}</span></p>`:''}
        ${list(g,'执行步骤')}
      </div>
      <div class="panefooter routeButtons traceButtons">
        ${jump('prev',icon('ChevronLeft')+'上一步','返回上一步（←）',index===0)}
        ${jump('over','步过','跳过内部调用，停在同层或上一层的下一步',folioTrace.over(steps,index)<0)}
        ${jump('out','跳出','回到上一层调用者',folioTrace.out(steps,index)<0)}
        ${last?`<button class="primary" data-act="study-step" data-id="0">${icon('RotateCcw')}重看</button>`:
          `<button class="primary" data-act="study-next" title="进入下一步（→）">下一步${icon('ArrowRight')}</button>`}
      </div>`;
  }
  function output(r,locationOf){
    const g=r.guide;
    return ['# '+r.title+' · 跟随执行',status(r),note(g),g.input&&'输入与假设 · '+g.input,
      ...g.steps.map((s,i)=>['## '+(i+1)+' · '+kinds[s.kind]+' · '+s.title,locationOf(s),s.explanation,
        s.stack.length?'调用栈 · '+s.stack.join(' → '):'',
        ...s.changes.map(c=>c.name+' · '+c.before+' → '+c.after)].filter(Boolean).join('\n\n'))
    ].filter(Boolean).join('\n\n');
  }
  return {build,panel,output,assume};
})();
