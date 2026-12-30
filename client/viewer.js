'use strict';

// Pixels and source files are transient, never included in document JSON.
// A short page cache keeps navigation fast without rasterizing an entire deck.
const SlideViewer=(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const unavailable=()=>tr('这页暂时无法还原。请用 PowerPoint 导出 PDF 再导入，或切换到文字。','Cannot display this page. Import a PDF exported from PowerPoint, or switch to Text.');
  function canvas(w,h){
    const el=document.createElement('canvas');
    el.width=Math.ceil(w);el.height=Math.ceil(h);
    return el;
  }
  function cached(kind,draw,release=()=>{}){
    const pages=new Map();
    let queue=Promise.resolve(),timer,closed=false;
    function get(n){
      if(closed)return Promise.reject(Error(unavailable()));
      const hit=pages.get(n);
      if(hit){pages.delete(n);pages.set(n,hit);return hit;}
      const next=queue.then(async()=>{
        if(closed)throw Error(unavailable());
        clearTimeout(timer);
        try{return await draw(n);}
        catch{pages.delete(n);throw Error(unavailable());}
        finally{if(!closed)timer=setTimeout(release,90000);}
      });
      queue=next.catch(()=>{});
      pages.set(n,next);
      if(pages.size>5)pages.delete(pages.keys().next().value);
      return next;
    }
    return {kind,get,close(){closed=true;clearTimeout(timer);pages.clear();release();}};
  }
  function example(){
    return cached('example',n=>Lesson.draw(canvas(1,1),n));
  }
  // Treat projected SVG strictly as an image. No markup or links from a
  // presentation are mounted into the page or into an interactive frame.
  async function rasterize(svg){
    const match=/^<svg [^>]*?\bwidth="([\d.]+)" height="([\d.]+)"/.exec(svg);
    const w=Number(match?.[1]),h=Number(match?.[2]);
    if(!(w>=1&&h>=1&&w<=18000&&h<=18000&&w/h>=0.08&&w/h<=12))throw Error();
    const image=new Image();
    image.src=await new Promise((ok,fail)=>{
      const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=fail;
      reader.readAsDataURL(new Blob([svg],{type:'image/svg+xml'}));
    });
    await image.decode();
    const scale=1800/Math.max(w,h),target=canvas(w*scale,h*scale);
    const ctx=target.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,target.width,target.height);
    ctx.drawImage(image,0,0,target.width,target.height);
    return target;
  }
  function pptx(file,order){
    let worker,pending;
    function release(){
      worker?.terminate();worker=null;
      pending?.();pending=null;
    }
    function pageSvg(page){
      return new Promise((resolve,reject)=>{
        const init=!worker;
        if(init)worker=new Worker('./projector.mjs',{type:'module'});
        const timeout=setTimeout(release,20000);
        pending=()=>{clearTimeout(timeout);reject(Error(unavailable()));};
        worker.onerror=release;
        worker.onmessage=({data})=>{
          if(!data.svg)return release();
          clearTimeout(timeout);pending=null;resolve(data.svg);
        };
        worker.postMessage(init?{file,order,page}:{page});
      });
    }
    return cached('pptx',async n=>rasterize(await pageSvg(n)),release);
  }
  async function pdf(file){
    const lib=await import('./vendor/pdf/pdf.min.mjs');
    const base=new URL('vendor/pdf/',location.href).href;
    lib.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
    let task;
    async function open(){
      if(!task)task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),cMapUrl:base+'cmaps/',
        cMapPacked:true,standardFontDataUrl:base+'standard_fonts/',isEvalSupported:false,enableXfa:false,
        useSystemFonts:false,disableFontFace:true,maxImageSize:52000000});
      return task.promise;
    }
    function release(){const old=task;task=null;old?.destroy().catch(()=>{});}
    const view=cached('pdf',async n=>{
      const item=await (await open()).getPage(n);
      try{
        const {width,height}=item.getViewport({scale:1});
        const viewport=item.getViewport({scale:1800/Math.max(width,height)});
        const target=canvas(viewport.width,viewport.height);
        await item.render({canvasContext:target.getContext('2d'),viewport}).promise;
        return target;
      }finally{item.cleanup();}
    },release);
    try{
      const doc=await open(),pages=[];
      if(!doc.numPages||doc.numPages>1000)throw Error(tr('这个 PDF 页数过多，请拆分后导入。','This PDF has too many pages. Split it into smaller files.'));
      let size=0;
      for(let i=1;i<=doc.numPages;i++){
        const p=await doc.getPage(i);
        try{
          const content=await p.getTextContent();
          const text=content.items.filter(t=>typeof t.str==='string').map(t=>t.str+(t.hasEOL?'\n':' ')).join('').trim();
          pages.push(text);size+=text.length;
          if(size>1500000)throw Error(tr('这个 PDF 太长，请拆分后导入。','This PDF is too long. Split it into smaller files.'));
        }finally{p.cleanup();}
      }
      return {pages,view};
    }catch(e){
      release();
      if(e.name==='PasswordException')throw Error(tr('请先解锁 PDF，再导入无密码的副本。','Unlock the PDF and import an unprotected copy.'));
      if(/^(?:这个 PDF|This PDF )/.test(e.message))throw e;
      throw Error(tr('PDF 无法解析。请重新导出 PDF 后再试。','Cannot read this PDF. Export it again and retry.'));
    }
  }
  async function paint(box,source,n,small=false){
    if(!box?.replaceChildren||!source)return;
    try{
      const src=await source.get(n);
      if(!box.isConnected)return;
      const scale=small?200/Math.max(src.width,src.height):1;
      const dest=canvas(src.width*scale,src.height*scale);
      dest.getContext('2d').drawImage(src,0,0,dest.width,dest.height);
      dest.setAttribute('aria-label',tr('第 '+n+' 页','Page '+n));
      box.replaceChildren(dest);
      box.classList.add('drawn');
    }catch{
      box.textContent=small?'—':unavailable();
      box.classList.add('pageError');
    }
  }
  function mount(box,d){
    if(!d?.view||!box?.querySelector)return;
    const target=box.querySelector('.projected');
    paint(target,d.view,d.current).then(async()=>{
      if(!target?.isConnected||!target.classList.contains('drawn'))return;
      for(const thumb of box.querySelectorAll('[data-thumbnail]')){
        if(!thumb.isConnected)break;
        await paint(thumb,d.view,Number(thumb.dataset.thumbnail),true);
      }
    });
  }
  async function attachments(view,numbers,signal){
    if(!view||!numbers?.length||numbers.length>6)throw Error(tr('请选择 1 到 6 页原图。','Choose 1 to 6 pages to attach.'));
    const images=[];
    for(const page of numbers){
      signal.throwIfAborted();
      const src=await view.get(page);
      signal.throwIfAborted();
      let source;
      for(const quality of [.92,.82,.7,.55]){
        source=src.toDataURL('image/jpeg',quality);
        if(source.length<995000)break;
      }
      if(source.length>=995000||!source.startsWith('data:image/jpeg;base64,'))throw Error(tr('原页图片过大，请用截图单独提问。','The page image is too large. Ask about a screenshot instead.'));
      images.push({page,source});
    }
    return images;
  }
  return {example,pptx,pdf,mount,attachments};
})();
