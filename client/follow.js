'use strict';

// The walkthrough is a reader, never a runner. Both producers go through the
// same source-range check before anything can be highlighted in the workspace.
const Follow=(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const system=text=>typeof Messages==='undefined'?text:Messages.local(text);
  const kind=key=>({entry:tr('起点','Start'),call:tr('调用','Call'),enter:tr('进入函数','Enter function'),assign:tr('赋值','Assignment'),branch:tr('条件判断','Branch'),
    loop:tr('循环','Loop'),return:tr('返回','Return'),resume:tr('回到调用处','Resume'),output:tr('输出','Output'),unknown:tr('待确认','Unknown')})[key];
  function build(r,graph){
    const {snapshot}=r;
    const parsed=r.local?null:folioTrace.parse(r.turns[0]?.answer,snapshot);
    if(parsed?.steps.length)return parsed;
    const local=folioTrace.parse(folioWalk(snapshot,graph(snapshot)),snapshot);
    return {...local,fallback:!r.local};
  }
  function status(r){
    return (r.local||r.guide?.fallback?tr('本地推演','Local trace'):tr('AI 推演 · ','AI trace · ')+r.model)+tr(' · 未运行程序',' · Code not run');
  }
  function note(r){
    const g=r.guide;
    if(r.workspace?.sample&&g.truncated)return tr('只推演了部分步骤。勾选全部文件并从入口重读，可查看完整示例。','Partial walkthrough. Select all three files and restart from the entry point for the full example.');
    const notes=[];
    if(g.fallback)notes.push(tr('模型未返回可定位的步骤，已切换到本地推演，未采用自定义场景。','The model returned no steps linked to code. Showing a local trace without your custom scenario.'));
    if(g.skipped)notes.push(tr('已略过 '+g.skipped+' 个无效步骤，调用过程可能不完整。','Skipped invalid steps: '+g.skipped+'. The walkthrough may be incomplete.'));
    if(g.truncated)notes.push(tr('推演只覆盖部分过程。可指定输入或分支，再用 AI 推演。','Partial trace. Try the AI walkthrough with a specific input or branch.'));
    return notes.join(' ');
  }
  function controls(r){
    const anchor=r.snapshot.anchor;
    return `<div class="traceControls">
      <div class="traceScope"><span class="cut" title="${esc(status(r))}">${esc(status(r))}</span>
        <button class="textbtn link" data-act="study-entry" title="${tr('按当前勾选在本机重新推演','Restart locally with the checked files')}">${icon('RotateCcw')}${anchor?tr('从入口开始','From entry'):tr('按勾选重读','Restart')}</button></div>
      ${anchor?`<div class="traceAnchor">${tr('选定位置 · ','Start · ')}${esc(anchor.path)}#L${anchor.line}</div>`:''}
      ${r.workspace?.sample?'':`<div class="traceForm">
        <input id="traceScenario" maxlength="300" autocomplete="off" value="${esc(r.scenario??r.snapshot.scenario??'')}"
          aria-label="${tr('自定义 AI 推演场景','Custom scenario for AI')}" placeholder="${tr('可选场景，例如输入 7 会怎样？','What if the input is 7?')}">
        <button class="secondary" data-act="study-simulate" title="${tr('把当前勾选的源码和场景发送给所选模型','Send checked code and this scenario to the selected model')}">${icon('Sparkles')}${tr('用 AI 推演','Trace with AI')}</button>
      </div>`}
    </div>`;
  }
  function stoppedAtBranch({local,guide:g}){
    return local&&g?.truncated&&g.index===g.steps.length-1&&g.steps[g.index].kind==='branch';
  }
  function branchOptions(r){
    if(r.workspace?.sample||!stoppedAtBranch(r))return '';
    return `<div class="traceBranches"><span>${tr('填入 AI 场景','Set scenario')}</span>
      <button data-act="study-assume" data-id="yes">${tr('假设条件成立','Assume true')}</button>
      <button data-act="study-assume" data-id="no">${tr('假设条件不成立','Assume false')}</button></div>`;
  }
  function assume(r,id){
    if(!stoppedAtBranch(r)||!['yes','no'].includes(id))return;
    const field=$('#traceScenario'),s=r.guide.steps[r.guide.index];
    const assumption=yes=>tr(
      `假设 ${s.path} 第 ${s.start} 行的条件${yes?'成立':'不成立'}，继续推演后续调用和结果。`,
      `Assume the condition in ${s.path} at line ${s.start} is ${yes?'true':'false'}. Trace the next calls and results.`);
    const draft=field.value.trim(),choice=assumption(id==='yes'),previous=assumption(id!=='yes');
    if(draft.endsWith(choice)){field.focus();return;}
    const text=draft.endsWith(previous)?draft.slice(0,-previous.length)+choice:[draft,choice].filter(Boolean).join(' ');
    if(text.length>300)return toast(tr('场景超过 300 字，请先缩短输入。','Shorten the scenario to 300 characters.'));
    r.scenario=field.value=text;
    field.focus();
  }
  function frames(s){
    if(!s.stack.length&&!s.changes.length)return '';
    return `<div class="traceState">
      ${s.stack.length?`<div class="traceStack"><span>${tr('调用栈','Call stack')}</span>${s.stack.map(name=>'<code>'+esc(name)+'</code>').join(icon('ChevronRight'))}</div>`:''}
      ${s.changes.length?`<div class="traceVars" aria-label="${tr("变量变化","Variable changes")}">${s.changes.map(c=>
        `<div><code>${esc(c.name)}</code><samp>${esc(c.before)}</samp><span aria-label="${tr('变为','becomes')}">→</span><samp>${esc(c.after)}</samp></div>`).join('')}</div>`:''}
    </div>`;
  }
  function jump(act,label,title,disabled){
    return `<button class="textbtn" data-act="study-${act}" title="${title}" ${disabled?'disabled':''}>${label}</button>`;
  }
  function panel(r,running,header,list,location){
    if(running)return `<div class="routeMessage" role="status">${spin()}<h2>${tr('正在推演执行过程','Tracing execution')}</h2>
      <p>${tr('根据勾选的源码梳理调用顺序和变量变化，不会运行仓库代码。','Following calls and variables in the selected files without running the code.')}</p>
      <button class="secondary" data-act="stop">${icon('Square')}${tr('停止生成','Stop')}</button></div>`;
    if(r.error)return `${header}<div class="guideScroll">${controls(r)}
      <div class="routeMessage"><h2>${tr('暂时无法推演','Walkthrough unavailable')}</h2><p>${esc(system(r.error))}</p>
      ${r.local?'':'<button class="secondary" data-act="study-local">'+tr('返回本地推演','Use local walkthrough')+'</button>'}</div></div>`;
    const g=r.guide,{steps,index}=g,s=steps[index],last=index===steps.length-1;
    const message=note(r);
    return `${header}
      ${Repo.coverage(r.snapshot,'trace',r.local)}
      <div class="guideScroll traceScroll">
        ${controls(r)}
        ${message?'<p class="routeNote">'+esc(message)+'</p>':''}
        <div class="routeProgress"><span>${tr('执行步骤','Steps')}</span><progress max="${steps.length}" value="${index+1}" aria-label="${tr('当前步骤','Current step')}"></progress>
          <strong>${index+1} / ${steps.length}</strong></div>
        <section class="chapterCard traceCard" aria-live="polite">
          <div class="chapterTop"><span>${tr(`第 ${index+1} 步`,`Step ${index+1}`)} · ${kind(s.kind)}</span>
          <button data-act="study-locate" class="textbtn link">${icon('CodeXml')}${tr('定位源码','Show code')}</button></div>
          <h2>${esc(s.title)}</h2>
          ${location(s)}
          <p class="chapterText">${esc(s.explanation)}</p>
          ${branchOptions(r)}${frames(s)}
        </section>
        ${g.input?`<p class="traceInput">${tr('输入与假设 ','Input and assumptions ')}<span>${esc(g.input)}</span></p>`:''}
        ${list(g,tr('执行步骤','Steps'))}
      </div>
      <div class="panefooter routeButtons traceButtons">
        ${jump('prev',icon('ChevronLeft')+tr('上一步','Back'),tr('返回上一步（←）','Previous step (←)'),index===0)}
        ${jump('over',tr('步过','Step over'),tr('跳过内部调用，停在同层或上一层的下一步','Skip nested calls'),folioTrace.over(steps,index)<0)}
        ${jump('out',tr('跳出','Step out'),tr('回到上一层调用者','Return to the caller'),folioTrace.out(steps,index)<0)}
        ${last?`<button class="primary" data-act="study-step" data-id="0">${icon('RotateCcw')}${tr('重看','Replay')}</button>`:
          `<button class="primary" data-act="study-next" title="${tr('进入下一步（→）','Next step (→)')}">${tr('下一步','Next')}${icon('ArrowRight')}</button>`}
      </div>`;
  }
  function output(r,locationOf){
    const g=r.guide;
    return ['# '+r.title+tr(' · 跟随执行',' · Walkthrough'),status(r),note(r),g.input&&tr('输入与假设 · ','Input and assumptions · ')+g.input,
      ...g.steps.map((s,i)=>['## '+(i+1)+' · '+kind(s.kind)+' · '+s.title,locationOf(s),s.explanation,
        s.stack.length?tr('调用栈 · ','Call stack · ')+s.stack.join(' → '):'',
        ...s.changes.map(c=>c.name+' · '+c.before+' → '+c.after)].filter(Boolean).join('\n\n'))
    ].filter(Boolean).join('\n\n');
  }
  return {build,panel,output,assume};
})();
