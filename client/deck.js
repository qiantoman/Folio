'use strict';

// Only selected text and opted-in notes go into history. Views and image
// buffers stay in memory. The request builder attaches only explicit page images.
const Deck=(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const pageLabel=n=>tr('第 '+n+' 页','Page '+n);
  const modes=()=>tr(
    {visual:'图解本页',summary:'总结 PPT',review:'考前复习',quiz:'生成自测题'},
    {visual:'Explain this page',summary:'Summarize slides',review:'Exam review',quiz:'Self-test'}
  );
  // Page separators and note markers are also part of the model protocol.
  // Translate them only in the presentation layer.
  const empty='（本页未提取到文字）';
  function numbers(spec,count){
    const range=spec.trim().replaceAll('，',',').replace(/[–—]/g,'-');
    if(!range)return Array.from({length:count},(_,i)=>i+1);
    const set=new Set();
    for(const piece of range.split(',')){
      const match=/^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(piece);
      if(!match)throw Error(tr('页码格式有误，请输入 1-3, 5 或留空选择全部。','Enter pages like 1-3, 5 or leave blank for all pages.'));
      const start=Number(match[1]),end=Number(match[2]??match[1]);
      if(start<1||end<start||end>count)throw Error(tr('请选择 1 到 '+count+' 页之间的有效范围。','Choose pages between 1 and '+count+'.'));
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
        if(images.length>6)d.error=tr('最多附 6 张原图，请填写要看图的页码。','Select up to 6 pages to send as images.');
        else if(images.some(n=>!d.indices.includes(n)))d.error=tr('附图页码需在处理范围内。','Choose image pages within the selected range.');
        else doc.imagePages=[...images];
      }catch(e){d.error=e.message;}
    }else if(noText)d.error=d.view?tr('未读到正文。请勾选附图或点击「图解本页」。','No text found. Attach page images or choose “Explain this page”.'):tr('这些页没有可读取的文字，请换一组页码。','No text found. Choose a different page range.');
    if(doc.source.length>limit)d.error=tr('已选 '+fmt(doc.source.length)+' 字，超过 60,000 字。请缩小页码范围。',fmt(doc.source.length)+' characters selected. Reduce the range to stay under 60,000.');
  }
  function create(title,{pages,notes=[],view=null}){
    const doc={kind:'file',title,deck:{pages,notes,view,range:'',includeNotes:false,includeImages:false,imageRange:'',current:1},source:''};
    update(doc);return doc;
  }
  function info(doc){
    const d=doc.deck;
    if(d.error)return '<span class="deckError" role="alert">'+esc(d.error)+'</span>';
    if(globalThis.FolioEnglish){
      const n=doc.imagePages.length;
      return d.indices.length+' of '+d.pages.length+' pages · '+fmt(doc.source.length)+' characters'+
        (d.includeImages?' · '+n+(n===1?' image':' images'):' · Text only')+
        (d.blanks?'<br>No text found on '+d.blanks+(d.blanks===1?' page':' pages'):'');
    }
    return '已选 '+d.indices.length+' / '+d.pages.length+' 页 · '+fmt(doc.source.length)+' 字'+
      (d.includeImages?' · 附 '+doc.imagePages.length+' 张图':' · 仅文字')+(d.blanks?'<br>'+d.blanks+' 页未提取到文字':'');
  }
  function pageText(text){
    if(globalThis.FolioEnglish){
      if(text===empty||text.startsWith(empty+'\n\n【演讲者备注】'))text='No text found on this page.'+text.slice(empty.length);
      text=text.replace('\n\n【演讲者备注】\n','\n\nSpeaker notes\n');
    }
    const [first,...rest]=text.split('\n');
    return `<h3>${esc(first)}</h3>${rest.length?'<p>'+esc(rest.join('\n'))+'</p>':''}`;
  }
  function nav(d){
    const at=d.indices.indexOf(d.current);
    return `<button class="iconbtn" data-act="deck-prev" aria-label="${tr('上一页','Previous page')}" ${at<=0?'disabled':''}>${icon('ChevronLeft')}</button>
      <span>${pageLabel(d.current)}</span>
      <button class="iconbtn" data-act="deck-next" aria-label="${tr('下一页','Next page')}" ${at>=d.indices.length-1?'disabled':''}>${icon('ChevronRight')}</button>`;
  }
  function strip(d){
    if(d.indices.length<2)return '';
    const start=Math.max(0,Math.min(d.indices.indexOf(d.current)-2,d.indices.length-5));
    return '<div class="pageStrip">'+d.indices.slice(start,start+5).map(n=>
      `<button data-act="deck-jump" data-id="${n}" aria-label="${pageLabel(n)}" aria-current="${n===d.current}">
        <span data-thumbnail="${n}"></span><span>${n}</span></button>`).join('')+'</div>';
  }
  function pageView(d,text,reader=false){
    const original=d.view&&!d.textMode;
    return `<div class="slidePage">
      <div class="slideNav">${nav(d)}
       ${d.view?`<div class="pageSwitch">
       <button data-act="deck-original" aria-pressed="${!!original}">${tr('原页','Original')}</button>
       <button data-act="deck-text" aria-pressed="${!original}">${tr('文字','Text')}</button></div>
       ${btn('deck-expand','Maximize2',tr('放大原页','Enlarge original page'))}`:`<span class="muted cut">${tr('原文摘录','Extract')}</span>`}
      </div>
      ${original?`<button class="projected" data-act="deck-expand" aria-label="${tr('放大第 '+d.current+' 页','Enlarge page '+d.current)}">${spin()}${tr('正在还原页面…','Rendering page…')}</button>`:''}
      <div class="slideText" ${original?'hidden':''} tabindex="0">${pageText(text||empty)}</div>
      ${reader&&original?strip(d):''}
    </div>`;
  }
  function homePages(d){
    const n=d.current;
    return pageView(d,d.pages[n-1]+(d.includeNotes&&d.notes[n-1]?'\n\n【演讲者备注】\n'+d.notes[n-1]:''));
  }
  function visualAction(d){
    return `<button class="readPicture" data-act="deck-visual" ${controller?'disabled':''} title="${d.view.kind==='example'?tr('查看预制图解','See a sample explanation'):tr('发送当前页图片和选段文字给所选模型','Send this page image and the selected text to your model')}">${icon('Sparkles')}${tr('图解本页','Explain this page')}${d.view.kind==='example'?'':`<small>${tr('附当前页图','Includes image')}</small>`}</button>`;
  }
  function options(current='',disabled=false){
    return `<div class="slideOptions">${Object.entries(modes()).filter(([k])=>k==='review'||k==='quiz').map(([key,title])=>
      `<button data-act="deck-run" data-id="${key}" ${disabled?'disabled':''} aria-pressed="${key===current}" title="${key==='quiz'?tr('先做题，再展开参考答案','Try the questions before revealing the answers'):tr('按重点、公式与易错点复习','Review key ideas, formulas and common mistakes')}">
      ${icon(key==='quiz'?'CircleHelp':'NotebookText')}${title}</button>`).join('')}</div>`;
  }
  function previewBox(doc){
    const d=doc.deck;
    return `<div class="deckPreview">
      <div class="previewtop"><div class="row shrink">${icon('PanelsTopLeft')}<strong class="cut" title="${esc(doc.title)}">${esc(doc.title)}</strong>
        ${doc.sample?`<span class="pill">${tr('示例','Sample')}</span>`:''}</div>${btn('remove','X',tr('移除课件','Remove slides'))}</div>
      <div class="deckBody"><div id="deckHomePage">${homePages(d)}</div>
        <div class="deckSettings">
          <label for="deckRange">${tr('处理页码','Pages to read')}</label>
          ${doc.sample?`<div class="muted">${tr('全部 '+d.pages.length+' 页 · 预制课件示例',d.pages.length+' pages · Sample lesson')}</div>`:`<input id="deckRange" type="text" autocomplete="off" maxlength="240" placeholder="${tr('全部 '+d.pages.length+' 页，或输入 1-3, 5','All '+d.pages.length+' pages, or enter 1-3, 5')}" value="${esc(d.range)}">
          ${d.notes.some(x=>x?.trim())?`<label class="deckCheck"><input type="checkbox" id="deckNotes" ${d.includeNotes?'checked':''}>${tr('包含演讲者备注','Include speaker notes')}</label>`:''}
          ${d.view?`<label class="deckCheck"><input type="checkbox" id="deckImages" ${d.includeImages?'checked':''}>${tr('给 AI 附上原图（最多 6 页）','Send page images to AI (up to 6)')}</label>
          <input id="deckImageRange" aria-label="${tr('附图页码','Pages to send as images')}" maxlength="120" autocomplete="off" value="${esc(d.imageRange)}" placeholder="${tr('附图页码，如 2, 5-6','Image pages, e.g. 2, 5-6')}" ${d.includeImages?'':'hidden'}>`:''}
          <div id="deckInfo" aria-live="polite">${info(doc)}</div>`}
          ${d.view?visualAction(d):''}
          ${options()}
          ${/\.pdf$/i.test(doc.title)?`<button class="textbtn link plainSummary" data-act="execute" data-id="summary">${tr('用普通文档方式总结','Summarize as a document')}</button>`:''}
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
    const photos=d.visualPages?.length?tr(' · 已附第 '+d.visualPages.join('、')+' 页图',' · Images from '+d.visualPages.join(', ')):'';
    const count=d.indices.length;
    const note=d.view?.kind==='example'?tr('预制示例','Sample lesson'):d.view?
      tr('已选 '+count+' 页',count+(count===1?' page':' pages'))+(photos||tr(' · 仅文字',' · Text only')):
      tr('历史仅保留文字','Text saved in history')+photos;
    return `<div id="deckReaderPage">${readerPage(d)}</div>
      <div class="panefooter deckFoot">
        <span class="muted cut" title="${esc(note)}">${esc(note)}</span>
        <button class="textbtn editText" data-act="edit" aria-label="${tr('作为文本编辑','Edit as text')}" ${controller?'disabled':''}>${icon('PenLine')}<span>${tr('编辑文字','Edit text')}</span></button>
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
      <button data-act="deck-scale" class="textbtn">${tr('放大 2 倍','Zoom 2×')}</button>
      ${btn('close','X',tr('关闭预览','Close preview'))}</div>
      <div class="zoomScroll"><div class="projected">${spin()}${tr('读取原页…','Loading page…')}</div></div></div>`);
    SlideViewer.mount(dialog,d);
  }
  function cite(text,view,format,plain=false){
    let last=0,out='';
    for(const match of text.matchAll(/\[\[P(\d{1,6})\]\]/gi)){
      const n=+match[1],valid=view.pages.has(n);
      const label=valid?pageLabel(n):tr('页码超出选段','Page outside selection');
      out+=format(text.slice(last,match.index))+(plain?tr('〔'+label+'〕','['+label+']'):valid?
        `<button class="pageRef" data-act="deck-jump" data-id="${n}">${label}</button>`:
        '<span class="unverified">'+label+'</span>');
      last=match.index+match[0].length;
    }
    return out+format(text.slice(last));
  }
  function answer(text,r,first){
    const render=t=>r.slideView?Notes.render(t,r.slideView):markdown(t,r.snapshot);
    if(!first||r.action!=='slides'||r.study!=='quiz')return render(text);
    const heading=/^##[ \t]+(?:参考答案|Answer[ \t]+key)[ \t]*\r?$/im.exec(text);
    if(!heading)return render(text);
    return render(text.slice(0,heading.index))+`<details class="quizKey"><summary>${tr('查看参考答案与解析','Show answers and explanations')}</summary>`+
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
      if(!doc.source||doc.source.length>limit){showError(d.error||tr('请选择有效页码。','Choose a valid page range.'));return;}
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
      $('[data-act="deck-scale"]').textContent=actual?tr('适应窗口','Fit to window'):tr('放大 2 倍','Zoom 2×');return;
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
    if(reading&&attach)attach.textContent=tr('附第 '+d.current+' 页图','Attach page '+d.current);
    if(panel==='deck')zoom(d);
    if(act==='deck-jump')box.scrollIntoView?.({block:'nearest'});
  }
  function sample(){
    const doc=create(tr('二分查找 · 课堂示例.pptx','Binary search · Sample lesson.pptx'),{pages:Lesson.pages,view:SlideViewer.example()});
    doc.sample=true;return doc;
  }
  return {
    get action(){return ['slides','PanelsTopLeft',modes().summary,tr('梳理主线，标注重点页码','Key ideas with page references')];},
    get modes(){return modes();},
    get samples(){return Lesson.samples;},
    create,change,previewBox,restore,reader,options,cite,answer,handle,local,sample,refresh:update
  };
})();
