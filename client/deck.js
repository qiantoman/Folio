'use strict';

// A deck stays in the renderer. Only the selected text, with original page
// numbers and any explicitly included notes, goes into requests and history.
const Deck=(()=>{
  const action=['slides','PanelsTopLeft','总结 PPT','梳理主线，标注重点页码'];
  const modes={summary:'总结 PPT',review:'考前复习',quiz:'生成自测题'};
  const empty='（本页未提取到文字，图片内容未知）';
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
    d.error='';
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
    if(!d.indices.some(n=>d.pages[n-1].trim()||d.includeNotes&&d.notes[n-1]?.trim()))d.error='这些页没有可读取的文字。请换一组页码，或把截图放到「照片」里。';
    if(doc.source.length>limit)d.error='已选 '+fmt(doc.source.length)+' 字，超过 60,000 字。请缩小页码范围。';
  }
  function create(title,{pages,notes=[]}){
    const doc={kind:'file',title,deck:{pages,notes,range:'',includeNotes:false,current:1},source:''};
    update(doc);return doc;
  }
  function info(doc){
    const d=doc.deck;
    if(d.error)return '<span class="deckError" role="alert">'+esc(d.error)+'</span>';
    return '已选 '+d.indices.length+' / '+d.pages.length+' 页 · '+fmt(doc.source.length)+' 字'+
      (d.blanks?' · '+d.blanks+' 页未提取到文字':'')+' · 仅文字';
  }
  function pageText(text){
    const [first,...rest]=text.split('\n');
    return `<h3>${esc(first)}</h3>${rest.length?'<p>'+esc(rest.join('\n'))+'</p>':''}`;
  }
  function pageView(num,list,text){
    const index=list.indexOf(num);
    return `<div class="slidePage"><div class="slideNav">
      <button class="iconbtn" data-act="deck-prev" aria-label="上一页" ${index<=0?'disabled':''}>${icon('ChevronLeft')}</button>
      <span>第 ${num} 页</span>
      <button class="iconbtn" data-act="deck-next" aria-label="下一页" ${index>=list.length-1?'disabled':''}>${icon('ChevronRight')}</button>
      <span class="muted cut">原文摘录</span></div>
      <div class="slideText" tabindex="0">${pageText(text||empty)}</div></div>`;
  }
  function homePages(d){
    const n=d.current;
    return pageView(n,d.indices,d.pages[n-1]+(d.includeNotes&&d.notes[n-1]?'\n\n【演讲者备注】\n'+d.notes[n-1]:''));
  }
  function options(current='',disabled=false){
    return `<div class="slideOptions">${Object.entries(modes).filter(([k])=>k!=='summary').map(([key,title])=>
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
          <div id="deckInfo" aria-live="polite">${info(doc)}</div>`}
          ${options()}
          ${/\.pdf$/i.test(doc.title)?'<button class="textbtn link plainSummary" data-act="execute" data-id="summary">用普通文档方式总结</button>':''}
        </div></div>
    </div>`;
  }
  function change(target){
    const doc=selectedFile;
    if(!doc?.deck||doc.sample||page!=='home'||mode!=='file')return;
    if(target.id==='deckRange')doc.deck.range=target.value;
    else if(target.id==='deckNotes')doc.deck.includeNotes=target.checked;
    else return;
    update(doc);
    $('#deckInfo').innerHTML=info(doc);
    $('#deckHomePage').innerHTML=doc.deck.error&&!doc.source?'':homePages(doc.deck);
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
    return r.slideView={pages,indices,current:indices[0]};
  }
  function readerPage(d){
    return pageView(d.current,d.indices,d.pages.get(d.current));
  }
  function reader(d){
    return `<div id="deckReaderPage">${readerPage(d)}</div>
      <div class="panefooter row between"><span class="muted">已选 ${d.indices.length} 页 · 仅文字</span>
      <button class="textbtn" data-act="edit" ${controller?'disabled':''}>${icon('PenLine')}作为文本编辑</button></div>`;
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
    const render=t=>markdown(t,r.snapshot,r.slideView);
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
    if(act==='deck-run'&&Object.hasOwn(modes,id)){
      if(reading&&result.action==='slides'&&id===result.study&&result.language===prefs.language&&!result.error)return;
      return execute('slides',{...(reading?taskFor(doc):doc),study:id});
    }
    const d=reading?result.slideView:doc?.deck;
    if(!d||!['deck-prev','deck-next','deck-jump'].includes(act))return;
    const n=act==='deck-jump'?Number(id):d.indices[d.indices.indexOf(d.current)+(act==='deck-prev'?-1:1)];
    if(!d.indices.includes(n))return;
    d.current=n;
    const box=$(reading?'#deckReaderPage':'#deckHomePage');
    box.innerHTML=reading?readerPage(d):homePages(d);
    if(act==='deck-jump'){
      box.querySelector?.('.slideText')?.focus({preventScroll:true});
      box.scrollIntoView?.({block:'nearest'});
    }
  }
  function sample(){
    const doc=create('二分查找 · 课堂示例.pptx',{pages:[
      '二分查找的前提\n输入按升序排列。每次检查中间元素，只保留目标值可能出现的一半。',
      '一次查找\n有序数组 [2, 4, 7, 10, 13, 18, 21]，下标从 0 开始。目标是 13。\n先比较 10，再比较 18，最后命中 13。',
      '如何移动边界\n闭区间 [left, right]。目标大于中间值时令 left = mid + 1，目标较小时令 right = mid − 1。',
      '复杂度与停止条件\n时间复杂度 O(log n)。left > right 时搜索区间为空，查找失败。'
    ]});doc.sample=true;return doc;
  }
  const samples={
    summary:'## 把查找范围不断减半\n二分查找依赖有序性。每次比较都能排除一半候选位置。[[P1]]\n## 跟着 13 走一遍\n- 先看 10，目标在右边。[[P2]]\n- 再看 18，目标在左边。第三次比较找到 13。[[P2]]\n## 容易写错的地方\n更新边界时要排除已经检查过的中点。[[P3]]\n查找需要 O(log n) 时间，区间为空时停止。[[P4]]',
    review:'## 考前必会\n- 先检查数组是否有序。[[P1]]\n- 能手算每轮比较的元素，解释为什么可以舍弃一半。[[P2]]\n- 闭区间更新时排除中点，避免范围不变。[[P3]]\n## 自查\n为什么 left 等于 right 时还需要比较一次？[[P4]]',
    quiz:'## 先独立作答\n1. 查找 13 时依次比较哪些数？\n2. 如果目标小于中间值，闭区间的右边界如何更新？\n3. 什么时候可以确认目标不存在？\n## 参考答案\n1. 10、18、13。[[P2]]\n2. 令 right = mid − 1，排除已检查的元素。[[P3]]\n3. 当 left > right，区间已空。[[P4]]',
    explain:'## 为什么能丢掉一半？\n数组有序，13 比 10 大，所以 10 和它左侧的所有数都不可能是答案。[[P1]][[P2]]\n每一次都排除刚比较过的中点。[[P3]]',
    translate:'## Binary search\n- The sequence must be sorted. [[P1]]\n- Compare 10, then 18, then 13. [[P2]]\n- Exclude the midpoint when you move a boundary. [[P3]]\n- Stop when left exceeds right. The time complexity is O(log n). [[P4]]'
  };
  return {action,modes,create,change,previewBox,restore,reader,options,cite,answer,handle,samples};
})();
