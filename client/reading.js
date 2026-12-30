'use strict';

// A reading route can only point into the frozen, line-addressed snapshot.
// This module returns text, never HTML. It has no access to a live repository.
globalThis.folioReading=(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const empty=()=>({steps:[],skipped:0});
  const list=v=>Array.isArray(v)?v:[];
  function positive(v){
    if(typeof v==='string'&&/^\d{1,9}$/.test(v.trim()))v=Number(v.trim());
    return Number.isSafeInteger(v)&&v>0?v:0;
  }
  function brief(s,max){
    if(typeof s!=='string')return '';
    const text=s.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,' ').replace(/\s+/gu,' ').trim();
    return text.length<=max?text:[...text].slice(0,max-1).join('').trimEnd()+'…';
  }
  function files(snapshot){
    const parts=list(snapshot?.parts);
    if(snapshot?.folioRepo!==1||!parts.length||parts.length>24)return [];
    // Keep null slots so rejecting a malformed part never renumbers F2 as F1.
    return Array.from(parts,p=>{
      const start=positive(p?.start),total=positive(p?.total);
      if(!start||!total||total>=1e6||typeof p?.path!=='string'||!p.path.trim()||p.path.length>256||
        /[\x00-\x1f\x7f]/.test(p.path)||typeof p.text!=='string'||p.text.length>60000||!p.text.trim())return null;
      const rows=p.text.split('\n'),last=start+rows.length-1;
      if(last>total)return null;
      const line=n=>rows[n-start]||'';
      function contains(a,b){
        if(!a||!b||a<start||b<a||b>last)return false;
        for(let n=a;n<=b;n++)if(line(n).trim())return true;
        return false;
      }
      return {path:p.path,start,last,rows,line,contains};
    });
  }
  function resolve(parts,value){
    const raw=typeof value==='string'?value.trim():value;
    const id=positive(typeof raw==='string'?raw.replace(/^f(?=\d+$)/i,''):raw);
    if(id)return parts[id-1];
    if(typeof value!=='string')return null;
    const matches=parts.filter(part=>part&&part.path===value);
    return matches.length===1?matches[0]:null;
  }
  function body(answer){
    if(typeof answer==='object')return list(answer?.steps);
    if(typeof answer!=='string'||!answer.trim()||answer.length>200000)return [];
    try{return list(JSON.parse(answer)?.steps);}catch{}
    // Handle prose or Markdown surrounding a JSON object. Braces in quoted
    // text and escaped quotes must not close the object. Never evaluate code.
    let start=0,depth=0,quoted=false,escaped=false;
    for(let i=0;i<answer.length;i++){
      const ch=answer[i];
      if(!depth){if(ch==='{'){start=i;depth=1;}continue;}
      if(quoted){
        if(escaped)escaped=false;
        else if(ch==='\\')escaped=true;
        else if(ch==='"')quoted=false;
      }else if(ch==='"')quoted=true;
      else if(ch==='{')depth++;
      else if(ch==='}'&&!--depth){
        try{
          const data=JSON.parse(answer.slice(start,i+1));
          if(Array.isArray(data?.steps))return data.steps;
        }catch{}
      }
    }
    return [];
  }

  function parse(answer,snapshot){
    try{
      const parts=files(snapshot),rows=body(answer),steps=[],seen=new Set();
      if(!parts.length)return empty();
      for(const row of rows){
        if(steps.length===12)break;
        const file=resolve(parts,row?.file),start=positive(row?.start),end=positive(row?.end);
        if(end-start>=40||!file?.contains(start,end))continue;
        const title=brief(row.title,56),goal=brief(row.goal,120),explanation=brief(row.explanation,480);
        const key=JSON.stringify([file.path,start,end]);
        if(!title||!goal||!explanation||seen.has(key))continue;
        seen.add(key);
        steps.push({title,path:file.path,start,end,goal,explanation});
      }
      return {steps,skipped:rows.length-steps.length};
    }catch{return empty();}
  }

  const docPath=/(?:^|\/)readme(?:\.|$)|\.(?:mdx?|txt|rst|tex)$/i;
  const entryPath=/(?:^|\/)(?:__main__|main|index|cli|app|server|start)\.[^.]+$/i;
  const entryName=/^(?:main|cli|run|start|launch|execute|bootstrap)$/i;
  const importRow=/(?:\b(?:import|from|require|include|use|mod|export)\b|^\s*#\s*include\b)/;
  const base=path=>brief(path.split('/').at(-1),38);
  const identifier=name=>typeof name==='string'&&/^[\p{L}_$][\p{L}\p{N}_$]{0,79}$/u.test(name);
  const namesIn=line=>line.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu)||[];
  function callsIn(line){
    const names=new Set();
    // Consume even identifiers without a following '(' in a single pass.
    for(const m of line.matchAll(/([\p{L}_$][\p{L}\p{N}_$]*)\s*(\()?/gu))if(m[2])names.add(m[1]);
    return names;
  }
  const comment=/^\s*(?:\/\/|\/\*|#(?!\s*include\b))/;
  function details(file,node){
    const doc=docPath.test(file.path);
    const symbols=[];
    for(const raw of list(node?.symbols).slice(0,600)){
      const start=positive(raw?.line),end=raw?.end===undefined?start:positive(raw.end);
      if(!identifier(raw?.name)||!file.contains(start,end)||comment.test(file.line(start)))continue;
      if(!namesIn(file.line(start)).includes(raw.name))continue;
      symbols.push({name:raw.name,start,end,kind:raw.kind==='class'?'class':'function',
        summary:brief(raw.summary,110)});
    }
    symbols.sort((a,b)=>a.start-b.start);
    const main=symbols.find(s=>s.name==='main')||symbols.find(s=>entryName.test(s.name));
    const entry=node?.isEntry??(node?.role==='入口');
    const priority=doc?-10:entry?5:main?4:entryPath.test(file.path)?3:symbols.length?2:1;
    return {...file,doc,main,symbols,priority,node,entry,links:[]};
  }
  function collectLinks(sources,graph){
    // Both ends must exist in this snapshot. Edges from files/lines that
    // were visible in the workspace but left out of the prompt are ignored.
    for(const edge of list(graph?.edges).slice(0,2000)){
      const a=sources.get(edge?.from),b=sources.get(edge?.to),n=positive(edge?.line);
      if(!a||!b||a===b||a.doc||b.doc||!a.contains(n,n))continue;
      const row=a.line(n);
      if(comment.test(row))continue;
      const call=edge.kind==='call';
      if(!call&&(!['include','import'].includes(edge.kind)||!importRow.test(row)))continue;
      const names=call?callsIn(row):new Set(namesIn(row));
      const symbol=b.symbols.find(s=>names.has(s.name));
      if(call&&!symbol)continue;
      a.links.push({from:a,to:b,line:n,call,symbol});
    }
  }
  // Show the entry's own calls before following an incidental import into
  // logging, configuration or command-line helpers in a large project.
  function orderedLinks(file,symbol){
    const score=l=>(l.call?4:0)+(symbol&&l.line>=symbol.start&&l.line<=symbol.end?2:0)-
      Number(!!l.to.node?.auxiliary);
    return file.links.sort((a,b)=>score(b)-score(a)||a.line-b.line);
  }
  function localCall(file,symbol){
    if(!symbol)return;
    for(const call of list(file.node?.calls).slice(0,1000)){
      const n=positive(call?.line);
      if(!n||call.from!==symbol.name||n<symbol.start||n>symbol.end||comment.test(file.line(n)))continue;
      const target=file.symbols.find(s=>s.name===call.to&&s!==symbol);
      if(target&&callsIn(file.line(n)).has(target.name))return {line:n,from:file,to:file,call:true,symbol:target};
    }
  }
  function excerpt(file){
    const first=pred=>file.rows.findIndex(row=>row.trim()&&pred(row));
    const i=file.doc?first(row=>/^\s*#+\s/.test(row)):
      first(row=>!importRow.test(row)&&!comment.test(row));
    const start=file.start+(i<0?first(()=>true):i);
    return {start,end:Math.min(file.last,start+9)};
  }
  function sentence(s){
    return !s||/[。.!?！？]$/u.test(s)?s:s+tr('。','. ');
  }
  // Base a local reading question on an actual statement in the excerpt.
  // Keep it a question: this offline index does not infer runtime behavior.
  function focus(file,name,start,end){
    for(let n=start;n<=end;n++){
      const row=file.line(n).trimStart();
      if(/^(?:if|elif|switch|match)\b/.test(row))return [
        tr(`第 ${n} 行的条件如何影响 ${name} 接下来的执行？`,`How does the condition on line ${n} affect the next step in ${name}?`),
        tr('试着选两个会进入不同分支的输入，对照各自的输出或状态变化。','Pick two inputs that take different branches. Compare the outputs or the state after each branch.')];
      if(/^(?:for|while)\b/.test(row))return [
        tr(`第 ${n} 行的循环何时结束？`,`When does the loop on line ${n} stop?`),
        tr('手动跟踪前两轮，比较每轮开始和结束时变量的值。','Trace the first two iterations. Compare each variable before and after each pass.')];
      if(/^return\b\s*[^\s;})#]/.test(row))return [
        tr(`${name} 在第 ${n} 行返回的值是如何计算的？`,`How does ${name} compute the value returned on line ${n}?`),
        tr('从返回表达式往前读，逐个找出其中的参数、变量或函数调用。','Work backwards from the return expression. Trace each parameter, variable and function call.')];
    }
    return [tr(`哪些数据进入了 ${name}，它又把结果交给了谁？`,`What goes into ${name}, and who uses its result?`),
      tr('用一个具体输入走过函数体，记录参数的用途和执行前后的变化。','Try one input. Follow each parameter through the function and record what changes.')];
  }
  function chapter(file,symbol,link,first){
    const range=symbol||excerpt(file),start=range.start,end=Math.min(start+39,range.end);
    const name=symbol?brief(symbol.name,36):base(file.path);
    const role=brief(file.node?.role,14);
    const prefix=link?base(link.from.path)+tr(` 第 ${link.line} 行`,` (line ${link.line}) `)+
      (link.call?tr('调用了 ','calls ')+name:tr('引入了 ','imports ')+base(file.path))+tr('。','. '):'';
    let title,goal,explanation;
    if(file.doc){
      title=tr('阅读 ','Read ')+name;
      goal=tr('找出文档承诺的输入和预期结果。','What inputs and results does the documentation describe?');
      explanation=tr('先记下一个使用示例和关键术语。这里仅有文档，具体执行过程还需要对照源文件。','Note one usage example and the key terms. Check the source files to see how the program implements them.');
    }else if(symbol?.kind==='class'){
      title=tr('看 '+name+' 保存了什么','What does '+name+' store?');
      goal=tr('分清初始化时设置的字段与后续会变化的状态。','Which fields are set at initialization? Which change later?');
      explanation=prefix+sentence(symbol.summary)+tr('从类定义和初始化方法开始，再找一个会修改这些字段的方法。','Read the class definition and initializer. Find a method that modifies these fields.');
    }else if(symbol){
      title=first?tr('从 '+name+' 开始','Start with '+name):link?.call?tr('跟进 ','Follow ')+name:tr('阅读 ','Read ')+name;
      const [question,hint]=focus(file,name,start,end);
      goal=question;
      explanation=prefix+sentence(symbol.summary)+hint;
    }else{
      title=first&&file.entry?tr('从 '+name+' 开始','Start with '+name):(role&&role!==tr('源码模块','Source')?role+' · ':tr('查看 ','Inspect '))+name;
      goal=tr('区分依赖声明与真正执行的语句。','Which statements declare dependencies, and which do the work?');
      explanation=prefix+tr('从选段第一处有效语句开始，标出用到的变量，再找它们的来源和去向。','Find the first statement in the excerpt. Identify its variables and trace where their values come from and where they go.');
    }
    return {title:brief(title,56),path:file.path,start,end,goal,explanation:brief(explanation,480)};
  }
  function fallback(snapshot,graph){
    try{
      const source=new Map(),nodes=new Map();
      for(const n of list(graph?.nodes))if(n&&typeof n.path==='string')nodes.set(n.path,n);
      for(const f of files(snapshot))if(f&&!source.has(f.path))source.set(f.path,details(f,nodes.get(f.path)));
      collectLinks(source,graph);
      const order=[...source.values()].sort((a,b)=>b.priority-a.priority);
      const steps=[],seen=new Set(),visited=new Set();
      function include(file,step){
        if(steps.length>=6)return;
        const key=JSON.stringify([step.path,step.start,step.end]);
        if(seen.has(key)||!file.contains(step.start,step.end))return;
        seen.add(key);steps.push(step);
      }
      function walk(root){
        const queue=[{to:root}];
        for(let i=0;i<queue.length&&steps.length<6;i++){
          const link=queue[i],file=link.to;
          if(visited.has(file.path))continue;
          visited.add(file.path);
          const symbol=link.symbol||file.main||file.symbols[0];
          include(file,chapter(file,symbol,i?link:null,!steps.length));
          const links=orderedLinks(file,symbol);
          // A long entry function can hide its most important calls beyond
          // the first 40 lines. Open the call site before its implementations.
          const next=links[0];
          if(!i&&next?.call&&symbol&&next.line>=symbol.start+40&&next.line<=symbol.end&&steps.length<6){
            const start=Math.max(symbol.start+40,next.line-4),end=Math.min(symbol.end,next.line+10);
            const names=links.filter(l=>l.call&&l.line>=start&&l.line<=end).slice(0,3).map(l=>l.symbol.name);
            include(file,{path:file.path,start,end,title:tr('跟踪 '+brief(symbol.name,36)+' 的调用','Trace calls from '+brief(symbol.name,36)),
              goal:tr('调用时传入了哪些参数？返回值接下来在哪里使用？','Which arguments are passed in? Where is the result used?'),
              explanation:tr('在这一段中找到 ','Find ')+brief(names.join(tr('、',', ')),110)+
                tr('，对照各自的函数定义，跟踪数据如何跨文件传递。',' in this excerpt. Check each definition and trace how values move between files.')});
          }
          const call=!i&&localCall(file,symbol);
          if(call)include(file,chapter(file,call.symbol,call,false));
          queue.push(...links);
        }
      }
      for(const f of order)if(!f.doc||order[0].doc)walk(f);
      for(const f of order)if(!f.doc)for(const symbol of f.symbols){
        if(steps.length>=6)break;
        include(f,chapter(f,symbol,null,!steps.length));
      }
      return {steps,skipped:0};
    }catch{return empty();}
  }
  return {parse,fallback};
})();
