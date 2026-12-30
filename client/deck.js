'use strict';

// Only selected text and opted-in notes go into history. Views and image
// buffers stay in memory. The request builder attaches only explicit page images.
const Deck=(()=>{
  const action=['slides','PanelsTopLeft','总结 PPT','梳理主线，标注重点页码'];
  const modes={visual:'图解本页',summary:'总结 PPT',review:'考前复习',quiz:'生成自测题'};
  const empty='（本页未提取到文字）';
  function numbers(spec,count){
    const range=spec.trim().replaceAll('，',',').replace(/[–—]/g,'-');
    if(!range)return Array.from({length:count},(_,i)=>i+1);
    const set=new Set();
    for(const piece of range.split(',')){
      const match=/^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(piece);
      if(!match)throw Error('页码格式有误，请输入 1-3, 5 或留空选择全部。');
      const start=Number(match[1]),end=Number(match[2]??match[1]);
      if(start<1||end<start||end>count)throw Error('请选择 1 到 '+count+' 页之间的有效范围。');
      for(let n=start;n<=end;n++)set.add(n);
    }
    return [...set].sort((a,b)=>a-b);
  }
  // Keep any literal page labels in the supplied material distinct from our separators.
  const clean=text=>text.replace(/\r\n?/g,'\n').trim().replace(/^〔第 \d+ 页〕$/gm,' $&');
  function update(doc){
    const d=doc.deck;
    d.error='';doc.imagePages=[];
    try{d.indices=numbers(d.range,d.pages.length);}
    catch(e){d.error=e.message;doc.source='';return;}
    if(!d.indices.includes(d.current))d.current=d.indices[0];
    let blanks=0;
    doc.source=d.indices.map(n=>{
      const body=clean(d.pages[n-1]),note=d.includeNotes&&clean(d.notes[n-1]||'');
      if(!body)blanks++;
      return '〔第 '+n+' 页〕\n'+(body||empty)+(note?'\n\n【演讲者备注】\n'+note:'');
    }).join('\n\n');
    d.blanks=blanks;
    const noText=!d.indices.some(n=>d.pages[n-1].trim()||d.includeNotes&&d.notes[n-1]?.trim());
    if(d.includeImages){
      try{
        const images=d.imageRange.trim()?numbers(d.imageRange,d.pages.length):d.indices;
        if(images.length>6)d.error='最多附 6 张原图，请填写要看图的页码。';
        else if(images.some(n=>!d.indices.includes(n)))d.error='附图页码需在处理范围内。';
        else doc.imagePages=[...images];
      }catch(e){d.error=e.message;}
    }else if(noText)d.error=d.view?'未读到正文。请勾选附图或点击「图解本页」。':'这些页没有可读取的文字，请换一组页码。';
    if(doc.source.length>limit)d.error='已选 '+fmt(doc.source.length)+' 字，超过 60,000 字。请缩小页码范围。';
  }
  function create(title,{pages,notes=[],view=null}){
    const doc={kind:'file',title,deck:{pages,notes,view,range:'',includeNotes:false,includeImages:false,imageRange:'',current:1},source:''};
    update(doc);return doc;
  }
  function info(doc){
    const d=doc.deck;
    if(d.error)return '<span class="deckError" role="alert">'+esc(d.error)+'</span>';
    return '已选 '+d.indices.length+' / '+d.pages.length+' 页 · '+fmt(doc.source.length)+' 字'+
      (d.includeImages?' · 附 '+doc.imagePages.length+' 张图':' · 仅文字')+(d.blanks?'<br>'+d.blanks+' 页未提取到文字':'');
  }
  function pageText(text){
    const [first,...rest]=text.split('\n');
    return `<h3>${esc(first)}</h3>${rest.length?'<p>'+esc(rest.join('\n'))+'</p>':''}`;
  }
  function nav(d){
    const at=d.indices.indexOf(d.current);
    return `<button class="iconbtn" data-act="deck-prev" aria-label="上一页" ${at<=0?'disabled':''}>${icon('ChevronLeft')}</button>
      <span>第 ${d.current} 页</span>
      <button class="iconbtn" data-act="deck-next" aria-label="下一页" ${at>=d.indices.length-1?'disabled':''}>${icon('ChevronRight')}</button>`;
  }
  function strip(d){
    if(d.indices.length<2)return '';
    const start=Math.max(0,Math.min(d.indices.indexOf(d.current)-2,d.indices.length-5));
    return '<div class="pageStrip">'+d.indices.slice(start,start+5).map(n=>
      `<button data-act="deck-jump" data-id="${n}" aria-label="第 ${n} 页" aria-current="${n===d.current}">
        <span data-thumbnail="${n}"></span><span>${n}</span></button>`).join('')+'</div>';
  }
  function pageView(d,text,reader=false){
    const original=d.view&&!d.textMode;
    return `<div class="slidePage">
      <div class="slideNav">${nav(d)}
       ${d.view?`<div class="pageSwitch">
       <button data-act="deck-original" aria-pressed="${!!original}">原页</button>
       <button data-act="deck-text" aria-pressed="${!original}">文字</button></div>
       ${btn('deck-expand','Maximize2','放大原页')}`:'<span class="muted cut">原文摘录</span>'}
      </div>
      ${original?`<button class="projected" data-act="deck-expand" aria-label="放大第 ${d.current} 页">${spin()}正在还原页面…</button>`:''}
      <div class="slideText" ${original?'hidden':''} tabindex="0">${pageText(text||empty)}</div>
      ${reader&&original?strip(d):''}
    </div>`;
  }
  function homePages(d){
    const n=d.current;
    return pageView(d,d.pages[n-1]+(d.includeNotes&&d.notes[n-1]?'\n\n【演讲者备注】\n'+d.notes[n-1]:''));
  }
  function visualAction(d){
    return `<button class="readPicture" data-act="deck-visual" ${controller?'disabled':''} title="${d.view.kind==='example'?'查看预制图解':'发送当前页图片和选段文字给所选模型'}">${icon('Sparkles')}图解本页${d.view.kind==='example'?'':'<small>附当前页图</small>'}</button>`;
  }
  function options(current='',disabled=false){
    return `<div class="slideOptions">${Object.entries(modes).filter(([k])=>k==='review'||k==='quiz').map(([key,title])=>
      `<button data-act="deck-run" data-id="${key}" ${disabled?'disabled':''} aria-pressed="${key===current}" title="${key==='quiz'?'先做题，再展开参考答案':'按重点、公式与易错点复习'}">
      ${icon(key==='quiz'?'CircleHelp':'NotebookText')}${title}</button>`).join('')}</div>`;
  }
  function previewBox(doc){
    const d=doc.deck;
    return `<div class="deckPreview">
      <div class="previewtop"><div class="row shrink">${icon('PanelsTopLeft')}<strong class="cut" title="${esc(doc.title)}">${esc(doc.title)}</strong>
        ${doc.sample?'<span class="pill">示例</span>':''}</div>${btn('remove','X','移除课件')}</div>
      <div class="deckBody"><div id="deckHomePage">${homePages(d)}</div>
        <div class="deckSettings">
          <label for="deckRange">处理页码</label>
          ${doc.sample?'<div class="muted">全部 '+d.pages.length+' 页 · 预制课件示例</div>':`<input id="deckRange" type="text" autocomplete="off" maxlength="240" placeholder="全部 ${d.pages.length} 页，或输入 1-3, 5" value="${esc(d.range)}">
          ${d.notes.some(x=>x?.trim())?`<label class="deckCheck"><input type="checkbox" id="deckNotes" ${d.includeNotes?'checked':''}>包含演讲者备注</label>`:''}
          ${d.view?`<label class="deckCheck"><input type="checkbox" id="deckImages" ${d.includeImages?'checked':''}>给 AI 附上原图（最多 6 页）</label>
          <input id="deckImageRange" aria-label="附图页码" maxlength="120" autocomplete="off" value="${esc(d.imageRange)}" placeholder="附图页码，如 2, 5-6" ${d.includeImages?'':'hidden'}>`:''}
          <div id="deckInfo" aria-live="polite">${info(doc)}</div>`}
          ${d.view?visualAction(d):''}
          ${options()}
          ${/\.pdf$/i.test(doc.title)?'<button class="textbtn link plainSummary" data-act="execute" data-id="summary">用普通文档方式总结</button>':''}
        </div></div>
    </div>`;
  }
  function change(target){
    const doc=selectedFile;
    if(!doc?.deck||doc.sample||page!=='home'||mode!=='file')return;
    if(target.id==='deckRange')doc.deck.range=target.value;
    else if(target.id==='deckImages'){
      doc.deck.includeImages=target.checked;
      $('#deckImageRange').hidden=!target.checked;
      if(target.checked&&doc.deck.indices.length>6)$('#deckImageRange').focus();
    }
    else if(target.id==='deckImageRange')doc.deck.imageRange=target.value;
    else if(target.id==='deckNotes')doc.deck.includeNotes=target.checked;
    else return;
    update(doc);
    $('#deckInfo').innerHTML=info(doc);
    if(target.id==='deckRange'||target.id==='deckNotes'){
      $('#deckHomePage').innerHTML=doc.deck.error&&!doc.source?'':homePages(doc.deck);
      SlideViewer.mount($('#deckHomePage'),doc.deck);
    }
    const hintBox=$('#hint');if(hintBox)hintBox.hidden=true;
  }
  function restore(r){
    if(r.slideView||r.kind!=='file'||!/\.(pdf|pptx)$/i.test(r.title))return r.slideView;
    const pages=new Map();
    for(const block of r.source.split(/\n\n(?=〔第 \d+ 页〕\n)/)){
      const hit=/^〔第 (\d+) 页〕\n/.exec(block);
      if(!hit||pages.has(+hit[1]))return;
      pages.set(+hit[1],block.slice(hit[0].length));
    }
    const indices=[...pages.keys()];
    const start=r.focusPage||r.visualPages?.[0];
    return r.slideView={pages,indices,current:pages.has(start)?start:indices[0],view:r.view,visualPages:r.visualPages};
  }
  function readerPage(d){
    return pageView(d,d.pages.get(d.current),true);
  }
  function reader(d){
    const photos=d.visualPages?.length?' · 已附第 '+d.visualPages.join('、')+' 页图':'';
    const note=d.view?.kind==='example'?'预制示例':d.view?'已选 '+d.indices.length+' 页'+(photos||' · 仅文字'):'历史仅保留文字'+photos;
    return `<div id="deckReaderPage">${readerPage(d)}</div>
      <div class="panefooter deckFoot">
        <span class="muted cut" title="${esc(note)}">${esc(note)}</span>
        <button class="textbtn editText" data-act="edit" aria-label="作为文本编辑" ${controller?'disabled':''}>${icon('PenLine')}<span>编辑文字</span></button>
        ${d.view?visualAction(d):''}</div>`;
  }
  // These fields are deliberately separate from asDocument(), which is sent over HTTP.
  function local(doc){
    const view=doc.deck?.view||doc.view;
    if(!view)return {};
    return {view,focusPage:doc.focusPage||doc.deck?.current||doc.slideView?.current,
      imagePages:doc.imagePages||[],visualPages:doc.imagePages||[]};
  }
  function zoom(d){
    panel='deck';
    modal(`<div class="deckZoom"><div class="slideNav">${nav(d)}
      <button data-act="deck-scale" class="textbtn">放大 2 倍</button>
      ${btn('close','X','关闭预览')}</div>
      <div class="zoomScroll"><div class="projected">${spin()}读取原页…</div></div></div>`);
    SlideViewer.mount(dialog,d);
  }
  function cite(text,view,format,plain=false){
    let last=0,out='';
    for(const match of text.matchAll(/\[\[P(\d{1,6})\]\]/gi)){
      const n=+match[1],valid=view.pages.has(n);
      const label=valid?'第 '+n+' 页':'页码超出选段';
      out+=format(text.slice(last,match.index))+(plain?'〔'+label+'〕':valid?
        `<button class="pageRef" data-act="deck-jump" data-id="${n}">${label}</button>`:
        '<span class="unverified">'+label+'</span>');
      last=match.index+match[0].length;
    }
    return out+format(text.slice(last));
  }
  function answer(text,r,first){
    const render=t=>r.slideView?Notes.render(t,r.slideView):markdown(t,r.snapshot);
    if(!first||r.action!=='slides'||r.study!=='quiz')return render(text);
    const heading=/^##\s+参考答案\s*$/m.exec(text);
    if(!heading)return render(text);
    return render(text.slice(0,heading.index))+'<details class="quizKey"><summary>查看参考答案与解析</summary>'+
      render(text.slice(heading.index+heading[0].length))+'</details>';
  }
  async function handle(act,id){
    const reading=page==='reader',doc=reading?result:selectedFile;
    if(act==='deck-example'){
      if(!selectedFile?.sample)previousFile=selectedFile;
      selectedFile=sample();mode='file';home();return;
    }
    const d=reading?result.slideView:doc?.deck;
    if(!d)return;
    if(act==='deck-visual'&&d.view){
      if(!doc.source||doc.source.length>limit){showError(d.error||'请选择有效页码。');return;}
      const task=reading?taskFor(doc):doc;
      return execute('slides',{...task,deck:undefined,view:d.view,study:'visual',focusPage:d.current,imagePages:[d.current]});
    }
    if(act==='deck-run'&&['summary','review','quiz'].includes(id)){
      if(reading&&result.action==='slides'&&id===result.study&&result.language===prefs.language&&!result.error)return;
      const task=reading?taskFor(doc):doc;
      if(reading&&doc.study==='visual')task.imagePages=[];
      return execute('slides',{...task,study:id});
    }
    if(act==='deck-expand'&&d.view)return zoom(d);
    if(act==='deck-scale'&&panel==='deck'){
      const actual=$('.zoomScroll').classList.toggle('zoomed');
      $('[data-act="deck-scale"]').textContent=actual?'适应窗口':'放大 2 倍';return;
    }
    if(act==='deck-original'||act==='deck-text')d.textMode=act==='deck-text';
    else{
      if(!['deck-prev','deck-next','deck-jump'].includes(act))return;
      const n=act==='deck-jump'?Number(id):d.indices[d.indices.indexOf(d.current)+(act==='deck-prev'?-1:1)];
      if(!d.indices.includes(n))return;
      d.current=n;
    }
    const box=$(reading?'#deckReaderPage':'#deckHomePage');
    box.innerHTML=reading?readerPage(d):homePages(d);
    SlideViewer.mount(box,d);
    const attach=$('#askSlideLabel');
    if(reading&&attach)attach.textContent='附第 '+d.current+' 页图';
    if(panel==='deck')zoom(d);
    if(act==='deck-jump')box.scrollIntoView?.({block:'nearest'});
  }
  function sample(){
    const doc=create('二分查找 · 课堂示例.pptx',{pages:Lesson.pages,view:SlideViewer.example()});
    doc.sample=true;return doc;
  }
  return {action,modes,create,change,previewBox,restore,reader,options,cite,answer,handle,local,samples:Lesson.samples};
})();
