'use strict';
// Repository browsing is independent of the immutable, line-addressed snapshot
// retained with each answer. Opening a different file never edits an old prompt.
const Repo=(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const system=text=>typeof Messages==='undefined'?text:Messages.local(text);
  const lines=s=>s.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
  const count=p=>p.text.split('\n').length;
  const last=doc=>doc.first+doc.rows.length-1;
  const docFor=w=>w.docs.get(w.path);
  const endOf=p=>p.start+count(p)-1;
  const documentation=path=>/(?:^|\/)readme(?:\.|$)|\.(?:mdx?|markdown|rst|txt|tex)$/i.test(path);
  const label=(a,b)=>a===b?'L'+a:'L'+a+'–'+b;
  const base=path=>path.split('/').at(-1);
  const int=value=>Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):0;
  function add(w,path,content,first=1,total){
    const rows=total!==undefined?content.split('\n'):lines(content);
    w.docs.set(path,{path,first,rows,total:total||rows.length});
    if(!w.files.includes(path))w.files.push(path);
  }
  function create(data){
    const w={kind:'github',title:data.name,url:data.local?'':'https://github.com/'+data.name,revision:data.revision||'',
      archiveId:data.archiveId,local:!!data.local,
      files:[...data.files],docs:new Map(),included:new Set(),warnings:[...(data.warnings||[])],partial:!!data.partial,
      history:!!data.history,path:data.defaultPath||'',tree:true,search:'',expanded:new Set(),focus:0,first:0,end:0};
    for(const file of data.documents||[]){
      add(w,file.path,file.content,file.first,file.total);w.included.add(file.path);
    }
    if(data.readme&&!w.docs.has(data.readmePath||'README.md'))add(w,data.readmePath||'README.md',data.readme);
    if(!w.docs.has(w.path))w.path=w.docs.keys().next().value||'';
    w.entry=data.history?(data.entry||''):w.path;
    if(!w.included.size&&w.path)w.included.add(w.path);
    for(const path of w.included)expand(w,path);
    return w;
  }
  function expand(w,path){
    let prefix='';
    for(const name of path.split('/').slice(0,-1)){
      prefix=prefix?prefix+'/'+name:name;w.expanded.add(prefix);
    }
  }
  function restore(r){
    if(r.kind!=='github')return;
    let saved;
    try{saved=JSON.parse(r.source);}catch{return;}
    if(saved?.folioRepo!==1||!Array.isArray(saved.parts)||!saved.parts.length)return;
    r.snapshot=saved;
    r.workspace=create({name:r.title,local:saved.local,files:saved.parts.map(p=>p.path),revision:saved.revision,partial:saved.partial,entry:saved.entry,
      documents:saved.parts.map(p=>({path:p.path,first:p.start,total:p.total,content:p.text})),history:true});
    if(saved.mode==='lines')mark(r.workspace,saved.parts[0].start,endOf(saved.parts[0]));
  }
  function lineCost(row){
    // Upper bound for JSON escaping, source line labels, and multi-byte text.
    return JSON.stringify(row).replace(/[^\x00-\x7f]/g,'xxx').length+8;
  }
  function range(doc,start,end){
    return {path:doc.path,total:doc.total,start,text:doc.rows.slice(start-doc.first,end-doc.first+1).join('\n')};
  }
  function priority(doc){
    if(doc.anchor!==undefined)return doc.anchor;
    const main=doc.rows.findIndex(row=>/\b(?:def|fn|func|function|int|void|async)\s+(?:main|run|start|execute|launch|cli)\s*\(|\b(?:app|server)\.listen\s*\(/i.test(row));
    doc.anchor=Math.max(0,main-4);
    return doc.anchor;
  }
  function excerpt(doc,cap,line){
    const rows=doc.rows;
    if(!doc.costs)doc.costs=rows.map(lineCost);
    let begin=line?line-doc.first:priority(doc),end=begin;
    let used=0;
    // Reserve space for context before an explicitly selected line.
    if(line){
      if(doc.costs[begin]>cap)return null;
      used=doc.costs[end++];
      while(begin>0&&used+doc.costs[begin-1]<=cap/2)used+=doc.costs[--begin];
    }
    while(end<rows.length&&used+doc.costs[end]<=cap)used+=doc.costs[end++];
    while(begin>0&&used+doc.costs[begin-1]<=cap)used+=doc.costs[--begin];
    if(end===begin)return null;
    return {part:range(doc,begin+doc.first,end+doc.first-1),used};
  }
  function plan(w,mode='project',provider='chatgpt',options={}){
    const trace=mode==='trace',reading=mode==='route'||trace;
    const anchor=trace&&options.anchor;
    if(anchor){
      const doc=w.docs.get(anchor.path);
      if(!w.included.has(anchor.path)||!doc||documentation(anchor.path))
        throw Error(tr('请先在目录中勾选要跟随的源码文件。','Select the source files you want to trace.'));
      if(!Number.isSafeInteger(anchor.line)||!doc.rows[anchor.line-doc.first]?.trim())
        throw Error(tr('请选择包含代码的行。','Select a line of code.'));
    }
    let remaining=provider==='ollama'?9400:56800;
    const parts=[],scope=mode;
    if(mode==='lines'){
      const doc=docFor(w);if(!doc)throw Error(tr('请先打开一个文件。','Open a file first.'));
      const from=w.first||w.focus||doc.first;
      const to=w.end||Math.min(last(doc),from+29);
      if(to-from>=40)throw Error(tr('一次最多逐行讲解 40 行。请缩小选段，或用「讲解文件」。','Select up to 40 lines or choose “Explain file”.'));
      const part=range(doc,from,to);
      if(part.text.split('\n').reduce((n,row)=>n+lineCost(row),0)>remaining)throw Error(tr('所选代码过长，请减少行数。','The selection is too long. Select fewer lines.'));
      if(!part.text.trim())throw Error(tr('只选中了空行。请再选几行代码。','The selection contains only blank lines. Include some code.'));
      parts.push(part);
    }else{
      let chosen=mode==='file'?[docFor(w)].filter(Boolean):[...w.included].map(p=>w.docs.get(p)).filter(Boolean);
      if(!chosen.length)throw Error(reading?tr('请先在目录中勾选要阅读的源码文件。','Select the source files you want to read.'):tr('请在目录中勾选要讲解的文件。','Select files to explain.'));
      if(chosen.length>24)throw Error(tr('一次最多纳入 24 个文件，请取消部分勾选。','Select up to 24 files at a time.'));
      if(chosen.every(d=>documentation(d.path))){
        if(reading)throw Error(tr('目前只勾选了文档。请先在目录中勾选源码文件。','Only documentation is selected. Include a source file to continue.'));
        mode='docs';
      }
      if(trace)chosen=chosen.filter(d=>!documentation(d.path));
      // Water-fill the budget. Preserve every line of short modules before
      // dividing the remaining room among larger files.
      let open=[...chosen],pool=remaining-chosen.reduce((n,d)=>n+3*d.path.length+100,0);
      const completed=new Map();
      while(open.length&&pool>0){
        const cap=Math.floor(pool/open.length);
        const next=[];
        for(const d of open){
          const e=excerpt(d,cap,anchor?.path===d.path?anchor.line:0);
          if(e&&count(e.part)===d.rows.length){completed.set(d.path,e.part);pool-=e.used;}
          else next.push(d);
        }
        if(next.length===open.length){
          for(const d of next){
            const e=excerpt(d,cap,anchor?.path===d.path?anchor.line:0);
            if(e)completed.set(d.path,e.part);
          }
          break;
        }
        open=next;
      }
      for(const d of chosen)if(completed.has(d.path))parts.push(completed.get(d.path));
      if(!parts.length)throw Error(tr('当前选择无法放入模型，请减少文件或改选短一些的代码。','This selection exceeds the model limit. Choose fewer files or a shorter excerpt.'));
      if(parts.length!==chosen.length)throw Error(tr('有文件无法放入当前模型。请减少勾选，或对该文件单独选段。','Some files exceed the model limit. Choose fewer files or select specific lines.'));
    }
    const partial=w.partial||w.files.length>parts.length||parts.some(p=>p.start!==1||endOf(p)<p.total);
    const snapshot={folioRepo:1,mode,revision:w.revision,partial,parts};
    if(w.local)snapshot.local=true;
    if(reading&&parts.some(p=>p.path===w.entry))snapshot.entry=w.entry;
    if(anchor)snapshot.anchor={path:anchor.path,line:anchor.line};
    if(trace&&options.scenario?.trim())snapshot.scenario=options.scenario.trim();
    const source=JSON.stringify(snapshot);
    if(source.length>60000)throw Error(tr('代码超出范围，请缩小选段。','Too much code. Shorten the selection.'));
    return {kind:'github',title:w.title,workspace:w,snapshot,source,scope,plannedFor:provider};
  }
  function mark(w,a,b=a){
    const d=docFor(w);
    if(!d)return;
    const clamp=x=>Math.max(d.first,Math.min(last(d),int(x)||d.first));
    w.first=Math.min(clamp(a),clamp(b));w.end=Math.max(clamp(a),clamp(b));w.focus=w.first;
  }
  function valid(snapshot,id,from,to){
    const part=snapshot?.parts[int(id)-1],a=int(from),b=int(to||from);
    return !!part&&a>=part.start&&b>=a&&b<=endOf(part);
  }
  const refs=/\[\[F(\d{1,2}):L?(\d{1,6})(?:[-–]L?(\d{1,6}))?\]\]/gi;
  function cite(raw,snapshot,format,plain=false){
    // Format the surrounding prose independently: file names cannot create HTML.
    let out='',lastIndex=0;
    for(const m of raw.matchAll(refs)){
      const [literal,id,a,b]=m;
      out+=format(raw.slice(lastIndex,m.index));lastIndex=m.index+literal.length;
      if(!valid(snapshot,id,a,b)){out+=plain?literal:'<span class="unverified">'+tr('引用超出选段','Outside the selection')+'</span>';continue;}
      const path=snapshot.parts[+id-1].path;
      out+=plain?path+'#L'+a+(b?'-L'+b:''):'<button class="srcRef" data-act="repo-jump" data-id="'+id+':'+a+':'+(b||a)+'" title="'+esc(path)+'">'+
        icon('CodeXml')+esc(base(path))+' · '+label(+a,+(b||a))+'</button>';
    }
    return out+format(raw.slice(lastIndex));
  }
  // This is a check for line references, not a judgement about the model's
  // explanation. A single range cannot count as a separate answer per line.
  function audit(s,answer){
    if(s.mode==='docs')return '';
    const cited=new Set();
    let any=false,fence=false;
    for(const line of answer.split(/\r?\n/)){
      if(/^```/.test(line)){fence=!fence;continue;}
      if(fence)continue;
      for(const [,id,a,b] of line.matchAll(refs)){
        if(!valid(s,id,a,b))continue;
        any=true;
        if(+id===1&&(!b||+a===+b))cited.add(+a);
      }
    }
    if(s.mode!=='lines')return any?'':'<p class="repoAudit">'+tr('这次回答没有可定位的行号引用。可展开上方范围核对原文。','No line references in this answer. Expand the sources above to check the code.')+'</p>';
    const p=s.parts[0],missing=[];
    p.text.split('\n').forEach((row,i)=>{if(row.trim()&&!cited.has(p.start+i))missing.push(p.start+i);});
    if(!missing.length)return '';
    const links=missing.slice(0,6).map(n=>'<button class="srcRef" data-act="repo-jump" data-id="1:'+n+':'+n+'">L'+n+'</button>');
    return '<p class="repoAudit">'+tr('这次回答有 '+missing.length+' 个非空行缺少单独引用。点击行号核对','Lines without individual citations: '+missing.length+'. Click to check the code.')+'<br>'+
      links.join(' ')+(missing.length>6?' …':'')+'</p>';
  }
  function stats(s){
    const n=s.parts.reduce((sum,p)=>sum+count(p),0);
    return s.parts.length+tr(' 个文件 · ',s.parts.length===1?' file · ':' files · ')+fmt(n)+tr(' 行',n===1?' line':' lines')+(s.parts.some(p=>p.start>1||p.total!==count(p))?tr(' · 含节选',' · Excerpts included'):'');
  }
  function coverage(s,action,local=false){
    const type={project:tr('项目源码','Source code'),lines:action==='explain'?tr('逐行精读','Line by line'):tr('选中片段','Selection'),file:tr('当前文件','Current file'),docs:tr('仅文档','Docs only'),route:tr('路线依据','Chapter sources'),trace:tr('推演依据','Walkthrough sources')}[s.mode];
    return '<details class="repoCoverage"><summary>'+icon('Files')+'<span>'+type+' · '+stats(s)+'</span>'+icon('ChevronDown')+'</summary>'+
      '<div class="coverageList"><p>'+(local?tr('本次仅在本机分析的范围。','Analyzed locally. '):tr('本次提供给模型的范围。','Sent to the model. '))+tr('点击文件可以定位代码。','Click a file to see the code.')+'</p>'+
      s.parts.map((p,i)=>'<button class="rangeLink" data-act="repo-jump" data-id="'+(i+1)+':'+p.start+':'+endOf(p)+'"><span class="cut">'+esc(p.path)+'</span><span>'+
        label(p.start,endOf(p))+' / '+fmt(p.total)+'</span></button>').join('')+'</div></details>';
  }
  function tree(w){
    const summaries=page==='reader'&&result?.action==='map'?Study.summaries(w):null;
    const query=w.search.toLowerCase().trim(),root={folders:new Map(),files:[]};
    for(const path of w.files){
      if(query&&!path.toLowerCase().includes(query))continue;
      let dir=root;
      for(const name of path.split('/').slice(0,-1)){
        if(!dir.folders.has(name))dir.folders.set(name,{folders:new Map(),files:[]});
        dir=dir.folders.get(name);
      }
      dir.files.push(path);
    }
    function render(dir,parent){
      let html='';
      for(const [name,group] of dir.folders){
        const path=parent?parent+'/'+name:name;
        const show=!!query||w.expanded.has(path);
        html+='<button class="repoFolder" aria-expanded="'+show+'" data-act="repo-folder" data-id="'+esc(path)+'">'+
          icon(show?'ChevronDown':'ChevronRight')+'<span class="cut">'+esc(name)+'</span></button>';
        if(show)html+='<div class="repoChildren">'+render(group,path)+'</div>';
      }
      for(const path of dir.files){
        const included=w.included.has(path),loaded=w.docs.has(path);
        const tip=summaries?.get(path)||(loaded?tr('已载入','Loaded'):tr('点击读取','Click to load'));
        html+='<div class="repoFile'+(path===w.path?' isOpen':'')+'">'+
          '<input type="checkbox" data-include="'+esc(path)+'" aria-label="'+tr('纳入项目讲解和智能阅读 ','Include in project explanations and guided reading: ')+esc(path)+'" '+(included?'checked ':'')+(w.loading?'disabled':'')+'>'+
          '<button data-act="repo-file" data-id="'+esc(path)+'" title="'+esc(path)+' · '+esc(tip)+'">'+
          icon(documentation(path)?'FileText':'FileCode2')+'<span class="cut">'+esc(base(path))+'</span></button></div>';
      }
      return html;
    }
    return render(root,'')||'<p class="repoEmpty">'+(query?tr('没有匹配的文件','No matching files'):tr('没有可展示的文件','No files to show'))+'</p>';
  }
  function advanceFrom(w){
    const s=page==='reader'&&result?.workspace===w?result.snapshot:null;
    const p=s?.mode==='lines'?s.parts[0]:null;
    return p&&p.path===w.path?endOf(p):0;
  }
  function fileBox(w,running,reader,map=false){
    const d=docFor(w);
    if(!d)return '<section class="repoSource"><p class="repoEmpty">'+tr('从左侧选择文件查看内容。','Choose a file to preview its contents.')+'</p></section>';
    const off=running||w.loading?' disabled':'';
    const selected=w.first&&w.end;
    const text=selected?label(w.first,w.end):fmt(d.total)+tr(' 行',d.total===1?' line':' lines');
    const previous=reader&&advanceFrom(w),next=previous&&previous<last(d);
    const oversized=selected&&w.end-w.first>=40;
    const message=oversized?tr('先讲前 30 行','First 30 lines'):selected?tr('讲解选段','Explain selection'):tr('逐行讲解','Line by line');
    return '<section class="repoSource"><div class="fileBar">'+
        (map?'':'<button class="iconbtn" data-act="repo-toggle" title="'+tr('显示或隐藏文件目录','Toggle file tree')+'" aria-label="'+tr('显示或隐藏文件目录','Toggle file tree')+'">'+icon('List')+'</button>')+
        '<span class="cut" dir="ltr" title="'+esc(w.path)+'">'+esc(w.path)+'</span>'+
        btn('repo-copy','Copy',selected?tr('复制选中代码','Copy selection'):tr('复制当前文件','Copy file'))+'</div>'+
      folioCode(w.path,d.rows.join('\n')+(d.rows.at(-1)===''?'\n':''),w.first||undefined,w.end||undefined,w.focus||d.first,d.first)+
      '<div class="rangeTools">'+
        (selected?'<button class="rangeChip" title="'+tr('清除选段','Clear selection')+'" data-act="repo-clear">'+text+' '+icon('X')+'</button>':
          '<span class="rangeHelp" title="'+tr('点行号选中一行，按住 Shift 再点另一行可扩选','Click a line number to select it. Shift-click another to select a range.')+'">'+text+tr(' · 点行号，Shift 连选',' · Shift-click to select a range')+'</span>')+
        '<div class="row">'+(next?'<button class="textbtn" data-act="repo-next" title="'+tr('从第 '+(previous+1)+' 行继续讲解','Continue from line '+(previous+1))+'"'+off+'>'+tr('下一段','Next')+'</button>':'')+
        '<button class="textbtn" data-act="repo-focus"'+off+'>'+tr('讲解文件','Explain file')+'</button>'+
        '<button class="primary" data-act="repo-lines"'+off+'>'+message+'</button></div></div></section>';
  }
  function title(w){
    if(w.sample)return '<div class="repoTitle">'+icon('Git')+'<span class="cut">'+tr('团体票 · 示例','Tickets · Sample')+'</span></div>';
    if(w.local)return '<div class="repoTitle">'+icon('FolderOpen')+'<span class="cut" title="'+esc(w.title)+'">'+esc(w.title)+'</span><small class="muted">'+tr('本地 ZIP','Local ZIP')+'</small></div>';
    return '<div class="repoTitle">'+icon('Git')+
      '<button class="repoUrl cut" data-act="repo-open" title="'+tr('在浏览器中打开 ','Open in browser: ')+esc(w.url)+'">'+esc(w.title)+' '+icon('ExternalLink')+'</button>'+
      btn('repo-link','Copy',tr('复制仓库地址','Copy repository URL'))+'</div>';
  }
  function directory(w){
    return '<aside class="repoSidebar" aria-label="'+tr('文件目录','File tree')+'">'+
      '<div class="fileSearch">'+icon('Search')+'<input id="repoSearch" value="'+esc(w.search)+'" aria-label="'+tr('查找文件','Find files')+'" placeholder="'+tr('查找文件','Find files')+'"></div>'+
      '<div class="repoList">'+tree(w)+'</div><div class="repoCount">'+(w.history?tr('历史选段','Saved selection'):(tr('已载入 ','Loaded ')+fmt(w.docs.size)+' / '+fmt(w.files.length)))+'</div></aside>';
  }
  function followButton(w,off){
    const selected=w.first&&!documentation(w.path);
    return '<button class="textbtn link followLink" data-act="repo-trace" title="'+
      (selected?tr('从选中行所在的函数开始','Start in the function containing the selected line'):tr('在本机跟随程序执行过程阅读','Trace the code locally without running it'))+'" '+off+'>'+icon('CirclePlay')+
      (selected?tr('从选段跟随','Trace selection'):tr('跟随执行','Walkthrough'))+'</button>';
  }
  function workspace(w,reader=false,running=false){
    if(reader&&result?.action==='map')return Study.mapWorkspace(w,directory,fileBox);
    const hidden=w.tree?'':' noTree';
    let about='',problem='';
    try{about=stats(plan(w,'project',prefs.provider).snapshot);}
    catch(e){problem=e.message;}
    const note=system(w.error)||problem||w.warnings.filter(t=>!w.history&&(!t.startsWith('暂未读到')||w.docs.size<=1)).map(system).join(' ');
    const hasCode=[...w.included].some(path=>!documentation(path));
    const off=running||w.loading||!w.included.size||problem?'disabled':'';
    return '<div id="repoWorkspace" class="repoWorkspace'+(reader?' inReader':'')+'">'+
      '<div class="repoHead">'+title(w)+
        '<div class="row">'+(!reader||w.first?followButton(w,running||w.loading?'disabled':''):'')+
        (reader?'<button class="textbtn link" data-act="repo-project" '+off+'>'+tr('按勾选讲解','Explain files')+'</button>':
          '<button class="textbtn" data-act="repo-reset">'+(w.sample?tr('退出示例','Exit sample'):tr('更换仓库','Change repo'))+'</button>')+'</div></div>'+
      '<div class="repoLayout'+hidden+'">'+(w.tree?directory(w):'')+
        fileBox(w,running,reader)+'</div>'+
      '<div class="repoStrip"><span class="cut" title="'+tr('勾选文件用于讲解和智能阅读，点击文件名可预览','Check files to include them. Click a filename to preview.')+'">'+
        (w.loading?tr('正在读取 ','Loading ')+esc(w.loading)+'…':(hasCode?tr('项目范围','Selected'):tr('仅文档','Docs only'))+' · '+esc(about||tr('未选择','None')))+'</span>'+
        '<button class="textbtn" data-act="repo-only" '+(!w.path||w.loading?'disabled':'')+'>'+tr('只选当前','Current only')+'</button>'+
        '<button class="textbtn" data-act="repo-loaded" '+(w.loading?'disabled':'')+'>'+tr('选已载入','Select loaded')+'</button></div>'+
      (note?'<div class="repoWarning'+(w.error||problem?' problem':'')+'" role="status">'+esc(note)+'</div>':'')+'</div>';
  }
  function active(){
    return page==='reader'?result?.workspace:page==='home'&&mode==='github'?repo:null;
  }
  function reveal(w,line=w.focus||w.first){
    if(w!==active())return;
    const box=$('.folio-code'),row=line&&$('.fc-line[data-line="'+int(line)+'"]');
    if(box&&row?.getBoundingClientRect&&box.getBoundingClientRect)
      box.scrollTop+=row.getBoundingClientRect().top-box.getBoundingClientRect().top-Math.floor(box.clientHeight/3);
    const list=$('.repoList'),file=$('.repoFile.isOpen');
    if(list&&file?.getBoundingClientRect&&list.getBoundingClientRect){
      const top=file.getBoundingClientRect().top-list.getBoundingClientRect().top;
      if(top<0||top>list.clientHeight-25)list.scrollTop+=top-Math.floor(list.clientHeight/3);
    }
  }
  // Only replace the source pane. This preserves an in-flight stream, scroll
  // position, selection and a half-written follow-up in the answer pane.
  function refresh(w,locate=false){
    if(w!==active())return;
    const target=$('#repoWorkspace'),box=$('.folio-code'),list=$('.repoList');
    if(!target)return;
    const top=box?.scrollTop||0,left=box?.scrollLeft||0,treeTop=list?.scrollTop||0;
    const mapTop=$('.lm-body')?.scrollTop||0;
    target.outerHTML=workspace(w,page==='reader',!!controller);
    const code=$('.folio-code'),nav=$('.repoList');
    if(nav)nav.scrollTop=treeTop;
    if(locate){reveal(w);return;}
    const map=$('.lm-body');if(map)map.scrollTop=mapTop;
    if(code){code.scrollTop=top;code.scrollLeft=left;}
  }
  function search(value){
    const w=active();if(!w)return;
    w.search=value;
    const list=$('.repoList');if(list)list.innerHTML=tree(w);
  }
  function select(w,path){
    w.path=path;w.first=w.end=w.focus=w.anchor=0;expand(w,path);
  }
  function locate(w,path,start=0,end=start){
    const d=w.docs.get(path);
    if(!d||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<start||
      (start?(start<d.first||end>last(d)):end!==0))return false;
    select(w,path);w.search='';
    if(start){mark(w,start,end);w.anchor=start;}
    return true;
  }
  function checkOne(w,path){
    if(w.included.size>=24&&!w.included.has(path))throw Error(tr('一次最多勾选 24 个文件。','Select up to 24 files.'));
    w.included.add(path);
  }
  async function open(w,path,include=false){
    if(w.loading||!w.files.includes(path))return;
    w.error='';
    try{
      if(!w.docs.has(path)){
        w.loading=path;refresh(w);
        const file=await api('file',{url:w.url,path,revision:w.revision,archiveId:w.archiveId});
        if(file.path!==path||typeof file.content!=='string')throw Error(tr('文件读取失败，请重试。','Could not load the file. Try again.'));
        add(w,path,file.content);
      }
      if(include)checkOne(w,path);
      else if(w.path!==path)select(w,path);
    }catch(e){w.error=e.message;}
    finally{w.loading='';refresh(w,!include&&!w.error);}
  }
  function include(path,checked){
    const w=active();
    if(!w||w.loading||!w.files.includes(path))return;
    if(checked)return open(w,path,true);
    w.included.delete(path);w.error='';refresh(w);
  }
  async function handle(act,id,shift){
    const w=active();if(!w)return;
    const d=docFor(w),n=int(id);
    switch(act){
      case 'repo-trace':return Study.start(w,'trace',w.first&&!documentation(w.path)?{anchor:{path:w.path,line:w.first}}:{});
      case 'repo-open':return w.url&&api('open-repo',{url:w.url});
      case 'repo-link':return w.url&&copy(w.url);
      case 'repo-reset':
        if(page==='home'){repo=null;home();$('#github')?.focus();$('#github')?.select();}
        return;
      case 'repo-toggle':w.tree=!w.tree;break;
      case 'repo-folder':
        if(w.search){w.search='';expand(w,id);}
        if(w.expanded.has(id))w.expanded.delete(id);else w.expanded.add(id);
        break;
      case 'repo-file':return open(w,id);
      case 'repo-copy':
        if(d)return copy(w.first?range(d,w.first,w.end).text:d.rows.join('\n'));
        return;
      case 'repo-only':
        if(!d||w.loading)return;
        w.included=new Set([w.path]);w.error='';break;
      case 'repo-loaded':{
        if(w.loading)return;
        const paths=[...w.docs.keys()],code=paths.filter(path=>!documentation(path));
        const chosen=code.length?code:paths;
        if(chosen.length>24){toast(tr('已载入超过 24 个文件，请分批勾选。','More than 24 files are loaded. Select a smaller group.'));return;}
        w.included=new Set(chosen);w.error='';break;
      }
      case 'repo-clear':w.first=w.end=w.anchor=0;break;
      case 'repo-page':
        if(!d||n<d.first||n>last(d))return;
        w.focus=n;return refresh(w,true);
      case 'repo-line':
        if(!d||n<d.first||n>last(d))return;
        if(!shift&&w.first===n&&w.end===n){w.first=w.end=w.anchor=0;break;}
        if(!shift||!w.first)w.anchor=n;
        const center=w.focus;
        mark(w,w.anchor||w.first,n);
        // Keep the pagination window fixed while extending a selection.
        w.focus=center;
        break;
      case 'repo-jump':{
        const [f,a,b]=String(id).split(':').map(int),s=result?.snapshot;
        if(page!=='reader'||!valid(s,f,a,b))return;
        const path=s.parts[f-1].path;
        if(!w.docs.has(path))return;
        select(w,path);w.search='';mark(w,a,b);w.anchor=a;
        refresh(w,true);
        if(window.matchMedia?.('(max-width: 788px)').matches)$('#repoWorkspace')?.scrollIntoView?.({block:'nearest'});
        return;
      }
      case 'repo-project':case 'repo-focus':case 'repo-lines':case 'repo-next':{
        if(controller||w.loading)return;
        const scope=act==='repo-project'?'project':act==='repo-focus'?'file':'lines';
        if(scope==='lines'){
          if(!d)return;
          if(act==='repo-next'){
            const previous=advanceFrom(w);
            if(!previous||previous>=last(d))return;
            mark(w,previous+1,previous+30);
          }else if(w.first&&w.end-w.first>=40){
            mark(w,w.first,w.first+29);
          }else if(!w.first){
            const area=$('.folio-code'),rows=area?.querySelectorAll?.('.fc-line');
            const start=rows&&[...rows].find(row=>row.getBoundingClientRect().bottom>area.getBoundingClientRect().top+2);
            const a=int(start?.dataset.line)||w.focus||d.first;
            mark(w,a,a+29);
          }
          w.focus=w.first;w.anchor=w.first;refresh(w,true);
        }
        return execute('explain',plan(w,scope,prefs.provider));
      }
    }
    refresh(w);
  }
  return {create,restore,plan,followButton,workspace,title,stats,coverage,cite,audit,handle,search,include,reveal,locate,refresh,documentation};
})();
