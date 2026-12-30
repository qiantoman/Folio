'use strict';

// Read only the presentation, its ordered slide list, and each slide's own
// optional notes. No package part is navigated to, mounted or interpreted.
globalThis.folioPptx=(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const mb=1024*1024,maxInput=20*mb;
  const large=()=>tr('这份 PPTX 的内容太多，请拆分后导入。','This presentation is too large. Split it into smaller files.');
  const invalid=()=>tr('无法读取 PPTX。请确认文件未加密、没有损坏，或重新另存为 .pptx。','Cannot read the PPTX file. Check that it is intact and unlocked, or save a new .pptx copy.');
  class ImportError extends Error {}
  function check(ok,message=invalid()){if(!ok)throw new ImportError(message);}

  const table=Uint32Array.from({length:256},(_,n)=>{
    for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1;
    return n;
  });
  function crc32(bytes){
    let crc=0xffffffff;
    for(const b of bytes)crc=table[(crc^b)&255]^(crc>>>8);
    return (crc^0xffffffff)>>>0;
  }
  async function inflate(bytes,size){
    const stream=new DecompressionStream('deflate-raw');
    const writer=stream.writable.getWriter(),reader=stream.readable.getReader();
    const result=new Uint8Array(size);
    // Supply small compressed chunks as the output drains. Never materialise
    // arbitrary output from a part whose declared size may be forged.
    async function write(){
      for(let i=0;i<bytes.length;i+=4096)await writer.write(bytes.subarray(i,i+4096));
      await writer.close();
    }
    async function read(){
      let at=0;
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        if(at+value.length>size){await reader.cancel();throw new ImportError(invalid());}
        result.set(value,at);at+=value.length;
      }
      check(at===size);
    }
    await Promise.all([read(),write()]);
    return result;
  }

  // Bounded, single-disk ZIP32. Index metadata first, then expand individual
  // XML parts lazily. Media and attachments are never decompressed.
  function archive(buffer){
    const view=new DataView(buffer),length=view.byteLength;
    const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
    const utf8=new TextDecoder('utf-8',{fatal:true}),entries=new Map();
    let end=length-22;
    const lower=Math.max(0,end-65535);
    while(end>=lower&&(u32(end)!==0x06054b50||end+22+u16(end+20)!==length))end--;
    check(end>=lower&&u32(end+4)===0);
    const count=u16(end+10),central=u32(end+16);
    check(count&&count===u16(end+8)&&central+u32(end+12)===end);
    check(count<=12000,large());
    let pos=central;
    for(let i=0;i<count;i++){
      check(pos+46<=end&&u32(pos)===0x02014b50&&u16(pos+34)===0);
      const flags=u16(pos+8),method=u16(pos+10),crc=u32(pos+16);
      const packed=u32(pos+20),size=u32(pos+24),n=u16(pos+28),local=u32(pos+42);
      const next=pos+46+n+u16(pos+30)+u16(pos+32);
      check(n>0&&n<=1024&&next<=end&&!(flags&~0x080e)&&(method===8||method===0&&packed===size));
      const path=utf8.decode(new Uint8Array(buffer,pos+46,n));
      check(path&&!entries.has(path)&&!/[\\:\x00-\x1f]/.test(path)&&!path.startsWith('/')&&
        !path.replace(/\/$/,'').split('/').some(x=>!x||x==='.'||x==='..'));
      check(local+30<=central&&u32(local)===0x04034b50&&u16(local+6)===flags&&u16(local+8)===method);
      const start=local+30+n+u16(local+28);
      check(start+packed<=central&&u16(local+26)===n&&utf8.decode(new Uint8Array(buffer,local+30,n))===path);
      if(!(flags&8))check(u32(local+14)===crc&&u32(local+18)===packed&&u32(local+22)===size);
      entries.set(path,{start,local,packed,size,crc,method});
      pos=next;
    }
    check(pos===end);
    let previous=0;
    for(const {local,start,packed} of [...entries.values()].sort((a,b)=>a.local-b.local)){
      check(local>=previous);previous=start+packed;
    }
    let remaining=48*mb;
    const parser=new DOMParser();
    return async function xml(path,optional=false){
      const part=entries.get(path);
      if(!part&&optional)return null;
      check(part);
      const {start,packed,size,method,crc}=part;
      check(size<=4*mb&&packed<=5*mb&&(remaining-=size)>=0,large());
      const data=new Uint8Array(buffer,start,packed);
      const bytes=method===8?await inflate(data,size):data;
      check(crc32(bytes)===crc);
      const raw=utf8.decode(bytes);
      check(!/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)/i.test(raw));
      let tags=0;
      for(let i=raw.indexOf('<');i>=0;i=raw.indexOf('<',i+1))check(++tags<=120000,large());
      const doc=parser.parseFromString(raw,'application/xml');
      check(doc.documentElement&&!doc.getElementsByTagNameNS('*','parsererror').length);
      return doc.documentElement;
    };
  }

  // Transitional and Strict OOXML use different namespace URIs. Prefixes
  // such as p, a and r are arbitrary and cannot identify the elements.
  const office='http://schemas.openxmlformats.org/',strict='http://purl.oclc.org/ooxml/';
  const presentation=[office+'presentationml/2006/main',strict+'presentationml/main'];
  const drawing=[office+'drawingml/2006/main',strict+'drawingml/main'];
  const math=[office+'officeDocument/2006/math',strict+'officeDocument/math'];
  const refs=[office+'officeDocument/2006/relationships',strict+'officeDocument/relationships'];
  const packages=[office+'package/2006/relationships',strict+'package/relationships'];
  const is=(el,ns,name)=>el&&el.localName===name&&ns.includes(el.namespaceURI);
  const children=el=>Array.from(el?.children||[]);
  const child=(el,ns,name)=>children(el).find(c=>is(c,ns,name));
  const relFile=path=>path.replace(/([^/]+)$/,'_rels/$1.rels');
  function target(owner,raw){
    check(raw&&raw.length<=1024&&!/%(?:2f|5c)/i.test(raw));
    const path=decodeURIComponent(raw);
    check(!/[\\:?#\x00-\x1f]/.test(path)&&!path.startsWith('//'));
    const parts=path.startsWith('/')?[]:owner.split('/').slice(0,-1);
    for(const name of path.replace(/^\//,'').split('/')){
      if(name==='.')continue;
      if(name==='..'){check(parts.length);parts.pop();}
      else{check(name);parts.push(name);}
    }
    check(parts[0]==='ppt'&&parts.at(-1).endsWith('.xml'));
    return parts.join('/');
  }
  async function relationships(xml,owner,type){
    const root=await xml(relFile(owner),type==='notesSlide'),links=new Map();
    if(!root)return links;
    check(is(root,packages,'Relationships'));
    for(const link of children(root)){
      if(!is(link,packages,'Relationship')||!refs.some(ns=>link.getAttribute('Type')===ns+'/'+type))continue;
      const mode=link.getAttribute('TargetMode');
      if(mode&&mode!=='Internal')continue;
      const id=link.getAttribute('Id');
      check(id&&id.length<=256&&!links.has(id));
      links.set(id,target(owner,link.getAttribute('Target')));
    }
    return links;
  }

  // Use a single alternate representation so the compatibility fallback
  // doesn't repeat the text of a modern shape or equation.
  function content(el){
    const parts=children(el);
    if(el.localName!=='AlternateContent')return parts;
    const selected=parts.find(c=>c.localName==='Choice')||parts.find(c=>c.localName==='Fallback');
    return selected?[selected]:[];
  }
  function inline(el,depth=0){
    check(depth<64,large());
    if(is(el,drawing,'t')||is(el,math,'t'))return el.textContent;
    if(is(el,drawing,'br'))return '\n';
    if(is(el,drawing,'tab'))return '\t';
    if(math.includes(el.namespaceURI)){
      const part=name=>{const e=child(el,math,name);return e?inline(e,depth+1):'';};
      switch(el.localName){
        case 'f':return '('+part('num')+')/('+part('den')+')';
        case 'sSup':return part('e')+'^('+part('sup')+')';
        case 'sSub':return part('e')+'_('+part('sub')+')';
        case 'sSubSup':return part('e')+'_('+part('sub')+')^('+part('sup')+')';
        case 'rad':return part('deg')+'√('+part('e')+')';
      }
    }
    return content(el).map(c=>inline(c,depth+1)).join('');
  }
  function body(root,notes){
    check(is(root,presentation,notes?'notes':'sld'));
    const lines=[];
    function visit(el,depth){
      check(depth<64,large());
      if(notes&&is(el,presentation,'sp')){
        const nv=child(child(el,presentation,'nvSpPr'),presentation,'nvPr');
        const type=child(nv,presentation,'ph')?.getAttribute('type');
        if(type&&type!=='body')return;
      }
      if(is(el,drawing,'p')||is(el,math,'oMath')){
        const text=inline(el).trim();
        if(text)lines.push(text);
        return;
      }
      if(is(el,drawing,'tr')){
        const cells=children(el).filter(c=>is(c,drawing,'tc')).map(cell=>{
          const box=child(cell,drawing,'txBody');
          return children(box).filter(c=>is(c,drawing,'p')).map(p=>inline(p).trim()).join(' ');
        });
        if(cells.some(Boolean))lines.push(cells.join('\t'));
        return;
      }
      if(el.localName==='extLst')return;
      for(const c of content(el))visit(c,depth+1);
    }
    visit(child(root,presentation,'cSld')||root,0);
    return lines.join('\n').trim();
  }

  return async function folioPptx(file,{project=false}={}){
    try{
      check(file?.size<=maxInput,tr('PPTX 超过 20 MB，请拆分后导入。','This PPTX file exceeds 20 MB. Split it into smaller files.'));
      const buffer=await file.arrayBuffer();
      check(buffer.byteLength<=maxInput,tr('PPTX 超过 20 MB，请拆分后导入。','This PPTX file exceeds 20 MB. Split it into smaller files.'));
      const xml=archive(buffer),main='ppt/presentation.xml',root=await xml(main);
      check(is(root,presentation,'presentation'));
      const order=children(child(root,presentation,'sldIdLst')).filter(el=>is(el,presentation,'sldId'));
      check(order.length,tr('这份 PPTX 没有可读取的幻灯片。','This presentation has no readable slides.'));
      check(order.length<=1000,large());
      const links=await relationships(xml,main,'slide'),seen=new Set(),pages=[],notes=[];
      let length=0;
      for(const slide of order){
        const id=refs.map(ns=>slide.getAttributeNS(ns,'id')).find(Boolean);
        const path=links.get(id);
        check(path&&!seen.has(path));seen.add(path);
        const text=body(await xml(path),false);
        const noteLinks=await relationships(xml,path,'notesSlide');
        check(noteLinks.size<=1);
        const note=noteLinks.size?body(await xml(noteLinks.values().next().value),true):'';
        length+=text.length+note.length;
        check(length<=1500000,large());
        pages.push(text);notes.push(note);
      }
      if(project)return {pages,notes,order:[...seen]};
      check(pages.some(Boolean),tr('没有读到幻灯片正文。纯图片演示文稿暂不支持文字提取。','No slide text found. Image-only slides have no text to extract.'));
      return {pages,notes};
    }catch(error){
      if(error instanceof ImportError)throw error;
      throw new ImportError(invalid());
    }
  };
})();
