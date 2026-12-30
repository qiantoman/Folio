'use strict';

// A one-hop graph keeps filenames legible even when the project is large.
// Module links use the original graph index. All source positions are absolute.
globalThis.folioLogicMap = (graph,focusPath,focusLine)=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const list=value=>Array.isArray(value)?value:[];
  const text=value=>typeof value==='string'?value:'';
  const line=n=>Number.isSafeInteger(n)&&n>0?n:0;
  const base=path=>path.split('/').at(-1);
  const nodes=list(graph?.nodes),index=new Map();
  nodes.forEach((n,i)=>{if(text(n?.path))index.set(n.path,i);});
  if(!index.size)return '<div class="logicMap"><p class="lm-empty">'+tr('暂无可展示的模块。请在文件视图中打开源码文件。','Open source files in Files to see modules here.')+'</p></div>';

  const id=index.get(focusPath)??index.values().next().value;
  const current=nodes[id],focus=current.path===focusPath?line(focusLine):0;
  const jump=(i,start=0,end=start)=>`data-act="repo-map-jump" data-id="${i}:${start}:${end}"`;
  const options=Array.from(index,([path,i])=>
    `<option value="${i}:0:0"${i===id?' selected':''}>${esc(path)}</option>`).join('');
  const toolbar=`<div class="lm-top">${icon('Network')}<span>${tr('模块 · ','Modules · ')}${index.size}</span>
    <div class="lm-picker"><select id="repoMapModule" aria-label="${tr('切换模块','Switch module')}" title="${esc(current.path)}">${options}</select>${icon('ChevronDown')}</div>
    ${graph.truncated?'<span class="lm-limit" title="'+tr('分析达到上限，部分模块、定义或关系未显示','Analysis limit reached. Some results are omitted.')+'">'+tr('部分结果','Partial')+'</span>':''}</div>`;

  // Each edge label opens the reference in its source file, even for an
  // incoming link. A filename always opens that module instead.
  const incoming=[],outgoing=[];
  for(const edge of list(graph.edges)){
    const from=index.get(edge?.from),to=index.get(edge?.to);
    if(from===undefined||to===undefined||from===to||(from!==id&&to!==id))continue;
    const kind=edge.kind;
    const at=line(edge.line);
    (from===id?outgoing:incoming).push({peer:from===id?to:from,from,to,kind,at});
  }
  function reference({from,to,kind:type,at}){
    const kind=type==='include'?tr('包含','Includes'):type==='call'?tr('调用','Calls'):tr('导入','Imports');
    if(!at)return `<span class="lm-ref">${kind}</span>`;
    const tip=tr(`${nodes[from].path} 第 ${at} 行${kind} ${nodes[to].path}`,
      `${nodes[from].path} (line ${at}) ${kind.toLowerCase()} ${nodes[to].path}`);
    return `<button class="lm-ref${from===id&&focus===at?' lm-hit':''}" ${jump(from,at)}
      title="${esc(tip)}" aria-label="${esc(tip)}">${kind} <b>L${at}</b></button>`;
  }
  function describe(n){
    return esc([n.path,text(n.role),text(n.summary)].filter(Boolean).join(' · '));
  }
  function peerCard(edge,peers){
    const n=nodes[edge.peer],description=describe(n);
    // Distinguish similarly named modules such as api/index.ts and ui/index.ts.
    const parts=n.path.split('/');
    let name=parts.pop();
    if(parts.length&&name==='__init__.py')name=parts.pop()+'/';
    const others=peers.filter(p=>p!==edge).map(p=>nodes[p.peer].path);
    while(parts.length&&others.some(path=>path===name||path.endsWith('/'+name)))name=parts.pop()+'/'+name;
    return `<div class="lm-peer">
      <button class="lm-open" ${jump(edge.peer)} aria-label="${description}" title="${description}">
        <bdi class="cut">${esc(name)}</bdi>
        <span class="lm-tip" aria-hidden="true"><strong>${esc(n.path)}</strong>${esc(text(n.summary)||text(n.role))}</span>
      </button>${reference(edge)}</div>`;
  }
  // Card centres are evenly spaced. Draw one arrowhead per destination.
  function connectors(count,upstream){
    const centres=Array.from({length:count},(_,i)=>(i+.5)*480/count);
    const paths=centres.map(x=>{
      const start=upstream?x:240,end=upstream?240:x;
      return `<path class="lm-wire" d="M${start} 0 C${start} 12 ${end} 6 ${end} 18"/>`;
    });
    const arrows=(upstream?[240]:centres).map(x=>`<path d="M${x-5} 15h10l-5 7z"/>`);
    return `<svg class="lm-edges" aria-hidden="true" viewBox="0 0 480 22" preserveAspectRatio="none">${paths.join('')}${arrows.join('')}</svg>`;
  }
  const extra=[];
  function branch(edges,upstream){
    if(!edges.length)return '';
    // Show a known call before a plain import of the same module. Keep
    // every other reference available in the expandable list below.
    const rank=e=>e.from===id&&focus&&e.at===focus?3:
      2*Number(e.kind==='call')-Number(!!nodes[e.peer].auxiliary);
    edges.sort((a,b)=>rank(b)-rank(a));
    const seen=new Set(),primary=[];
    for(const edge of edges){
      if(primary.length===3||seen.has(edge.peer))extra.push(edge);
      else{seen.add(edge.peer);primary.push(edge);}
    }
    const links=connectors(primary.length,upstream);
    const row=`<div class="lm-row ${upstream?'lm-in':'lm-out'}" role="group"
      aria-label="${upstream?tr('引用当前模块的文件','Files that reference this module'):tr('当前模块引用的文件','Files referenced by this module')}">${primary.map(edge=>peerCard(edge,primary)).join('')}</div>`;
    return upstream?row+links:links+row;
  }
  const diagram=`<figure class="lm-graph" aria-label="${tr('模块引用方向','Module dependencies')}">
    ${branch(incoming,true)}
    <button class="lm-current" ${jump(id)} aria-current="true" title="${describe(current)}">
      <span>${icon('FileCode2')}<bdi class="cut">${esc(base(current.path))}</bdi>
        <small>${tr('当前','Current')}${text(current.role)?' · '+esc(current.role):''}</small></span>
      ${text(current.summary)?'<span class="lm-summary">'+esc(current.summary)+'</span>':''}
    </button>
    ${branch(outgoing,false)}
    ${!incoming.length&&!outgoing.length?'<figcaption>'+tr('在已载入的文件中，暂未识别到跨文件引用。','No cross-file references found in the loaded files.')+'</figcaption>':''}</figure>`;
  const more=extra.length?`<details class="lm-more"><summary>${icon('ChevronRight')}${tr('更多引用 · ','More references · ')}${extra.length}</summary>
    ${extra.map(edge=>`<div class="lm-link"><span>${edge.from===id?tr('指向','To'):tr('来自','From')}</span>
      <button class="cut" ${jump(edge.peer)} title="${describe(nodes[edge.peer])}">${esc(nodes[edge.peer].path)}</button>
      ${reference(edge)}</div>`).join('')}</details>`:'';

  const symbols=list(current.symbols).filter(s=>text(s?.name)&&line(s.line));
  const calls=list(current.calls).filter(c=>text(c?.from)&&text(c.to)&&line(c.line));
  const end=s=>Math.max(s.line,line(s.end));
  const contains=(s,n)=>n>=s.line&&n<=end(s);
  const byName=new Map(),byCaller=new Map();
  let active;
  for(const s of symbols){
    if(!byName.has(s.name))byName.set(s.name,[]);
    byName.get(s.name).push(s);
    if(contains(s,focus)&&(!active||end(s)-s.line<end(active)-active.line))active=s;
  }
  for(const call of calls){
    const caller=byName.get(call.from)?.find(s=>contains(s,call.line));
    if(!byCaller.has(caller))byCaller.set(caller,[]);
    byCaller.get(caller).push(call);
  }
  function endpoint(name,s){
    // Ambiguous names may refer to different class methods. Only jump to
    // a definition if its location can be resolved.
    if(!s)return `<span class="cut" title="${esc(name)}">${esc(name)}</span>`;
    return `<button class="cut" ${jump(id,s.line,end(s))} title="${esc(name)} · L${s.line}">${esc(name)}</button>`;
  }
  function callRows(s){
    const group=byCaller.get(s)||[];
    const rows=group.map(c=>{
      const targets=byName.get(c.to);
      return `<div class="lm-call${c.line===focus?' lm-hit':''}">${endpoint(c.from,s)}${icon('ArrowRight')}
        ${endpoint(c.to,targets?.length===1?targets[0]:null)}
        <button class="lm-ref" ${jump(id,c.line)} title="${tr('定位调用位置','Go to call site')}">L${c.line}</button></div>`;
    });
    if(rows.length<=3||group.some(c=>c.line===focus))return rows.join('');
    return rows.slice(0,2).join('')+`<details class="lm-more"><summary>${icon('ChevronRight')}${tr(`其余 ${rows.length-2} 处调用`,`More calls · ${rows.length-2}`)}</summary>${rows.slice(2).join('')}</details>`;
  }
  function definition(s){
    const range='L'+s.line+(end(s)>s.line?'–'+end(s):'');
    return `<div class="lm-unit">
      <button class="lm-def" ${jump(id,s.line,end(s))}${s===active?' aria-current="true"':''} title="${esc([s.name,text(s.summary),range].filter(Boolean).join(' · '))}">
        <span class="lm-kind">${s.kind==='class'?tr('类','Class'):tr('函数','Function')}</span><span class="lm-signature">
          <bdi class="cut">${esc(s.name)}</bdi>${text(s.summary)?'<span class="cut">'+esc(s.summary)+'</span>':''}
        </span><span class="lm-range">${range}</span>
      </button>${callRows(s)}</div>`;
  }
  const body=symbols.map(definition).join('')+callRows(undefined);
  return `<section class="logicMap" aria-label="${tr('逻辑视图','Logic view')}">${toolbar}
    <div class="lm-body">${diagram}${more}
      <div class="lm-caption">${icon('Braces')}${tr('定义 · ','Definitions · ')}${symbols.length}<span>${tr('文件内调用 · ','Local calls · ')}${calls.length}</span></div>
      ${body||'<p class="lm-empty">'+tr('当前文件中暂未识别到函数或类定义。','No functions or classes detected in this file.')+'</p>'}
    </div></section>`;
};
