import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {crc32,deflateRawSync} from 'node:zlib';

// Node lacks the browser DOMParser. This fixture-only shim provides just
// elements, namespaces, attributes and text for the simple XML below.
class DOMParser {
  parseFromString(xml,type){
    assert.equal(type,'application/xml');
    const stack=[{children:[],ns:{}}];
    for(const [s] of xml.matchAll(/<[^>]+>|[^<]+/g)){
      const parent=stack.at(-1);
      if(!s.startsWith('<')){parent.textContent+=s.replaceAll('&lt;','<').replaceAll('&amp;','&');continue;}
      if(s.startsWith('<?'))continue;
      if(s.startsWith('</')){assert.equal(stack.pop().tag,s.slice(2,-1));continue;}
      const ns={...parent.ns},attrs={};
      for(const [,key,value] of s.matchAll(/([\w:]+)="([^"]*)"/g)){
        if(key==='xmlns')ns['']=value;
        else if(key.startsWith('xmlns:'))ns[key.slice(6)]=value;
        else attrs[key]=value;
      }
      const tag=/^<([\w:]+)/.exec(s)[1],localName=tag.split(':').at(-1);
      const el={tag,ns,localName,namespaceURI:ns[tag.includes(':')?tag.split(':')[0]:''],children:[],textContent:'',
        getAttribute:key=>attrs[key]??null,
        getAttributeNS:(uri,name)=>attrs[Object.keys(ns).find(k=>ns[k]===uri)+':'+name]??null};
      parent.children.push(el);
      if(!s.endsWith('/>'))stack.push(el);
    }
    assert.equal(stack.length,1);
    return {documentElement:stack[0].children[0],getElementsByTagNameNS:()=>[]};
  }
}
const env=vm.createContext({DOMParser,TextDecoder,DecompressionStream},{codeGeneration:{strings:false,wasm:false}});
vm.runInContext(readFileSync(new URL('../client/pptx.js',import.meta.url),'utf8'),env);
const decode=async data=>structuredClone(await env.folioPptx(data));

function archive(entries){
  const parts=[],headers=[];
  let offset=0;
  for(const [path,value,options={}] of entries){
    const {method=8,flags=0,crc,size}=options;
    const name=Buffer.from(path),raw=Buffer.from(value),packed=method===8?deflateRawSync(raw):raw;
    const local=Buffer.alloc(30),central=Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,6);
    central.writeUInt16LE(flags,8);central.writeUInt16LE(method,10);
    central.writeUInt32LE(crc??crc32(raw),16);central.writeUInt32LE(packed.length,20);
    central.writeUInt32LE(size??raw.length,24);central.writeUInt16LE(name.length,28);central.writeUInt32LE(offset,42);
    local.writeUInt32LE(0x04034b50);central.copy(local,4,6,32);
    parts.push(local,name,packed);headers.push(central,name);
    offset+=local.length+name.length+packed.length;
  }
  const directory=Buffer.concat(headers),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);
  end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
  return new File([...parts,directory,end],'lesson.pptx');
}

const ns='http://schemas.openxmlformats.org/',ref=ns+'officeDocument/2006/relationships';
const declarations=`xmlns:p="${ns}presentationml/2006/main" xmlns:a="${ns}drawingml/2006/main" xmlns:m="${ns}officeDocument/2006/math" xmlns:link="${ref}"`;
const deck=ids=>['ppt/presentation.xml',`<p:presentation ${declarations}><p:sldIdLst>${ids.map((id,i)=>
  `<p:sldId id="${300+i}" link:id="${id}"/>`).join('')}</p:sldIdLst></p:presentation>`,{method:0}];
const relations=items=>`<Relationships xmlns="${ns}package/2006/relationships">${items.map(([id,target,type='slide',mode='Internal'])=>
  `<Relationship Id="${id}" Target="${target}" Type="${ref}/${type}" TargetMode="${mode}"/>`).join('')}</Relationships>`;
const links=items=>['ppt/_rels/presentation.xml.rels',relations(items)];
const slide=(body,kind='sld')=>`<p:${kind} ${declarations}><p:cSld><p:spTree>${body}</p:spTree></p:cSld></p:${kind}>`;
const para=t=>`<a:p><a:r><a:t>${t}</a:t></a:r></a:p>`;
const note=(type,text)=>`<p:sp><p:nvSpPr><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody>${para(text)}</p:txBody></p:sp>`;
const single=[deck(['rId9']),links([['rId9','slides/slide1.xml']])];
const page='ppt/slides/slide1.xml',notes='ppt/slides/_rels/slide1.xml.rels';

test('Slide list order, not filename or relationship order, controls page and separate note positions',async()=>{
  const files=[
    deck(['rId41','rId2','other']),
    links([['other','slides/slide1.xml'],['rId2','slides/slide7.xml'],['rId41','/ppt/slides/slide10.xml']]),
    [page,slide(para('最后一页'))],['ppt/slides/slide7.xml',slide('<p:pic/>')],
    ['ppt/slides/slide10.xml',slide('<p:sp><p:txBody><a:p><a:r><a:t>大</a:t></a:r><a:r><a:t>纲</a:t></a:r><a:br/><a:fld><a:t>A &amp; B</a:t></a:fld></a:p></p:txBody></p:sp>')],
    [notes,relations([['note5','../notesSlides/notesSlide32.xml','notesSlide'],['web','https://invalid.example/','hyperlink','External']])],
    ['ppt/notesSlides/notesSlide32.xml',slide(note('sldNum','99')+note('body','演讲者备注')+note('dt','日期'),'notes')],
    ['ppt/slides/slide3.xml',slide(para('未引用的幻灯片'))],['ppt/media/unused.bin','unused',{crc:1}]
  ];
  assert.deepEqual(await decode(archive(files)),{pages:['大纲\nA & B','','最后一页'],notes:['','','演讲者备注']});
});

test('Tables, mathematical runs and alternate representations become plain text without duplicates',async()=>{
  const cell=text=>`<a:tc><a:txBody>${para(text)}</a:txBody></a:tc>`;
  const table=`<a:tbl><a:tr>${cell('项目')}${cell('费用')}</a:tr><a:tr>${cell('A')}${cell('100')}</a:tr></a:tbl>`;
  const formula='<a:p><m:oMath><m:f><m:num><m:r><m:t>x</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></a:p>';
  const choice=`<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice>${formula}</mc:Choice><mc:Fallback>${para('fallback')}</mc:Fallback></mc:AlternateContent>`;
  const files=[...single,[page,slide(para('&lt;标题')+table+choice)],[notes,relations([['n','https://example.invalid/notes','notesSlide','External']])]];
  assert.deepEqual(await decode(archive(files)),{pages:['<标题\n项目\t费用\nA\t100\n(x)/(2)'],notes:['']});
});

test('Missing slides, external targets, unsafe path aliases, invalid XML and note-only decks fail safely',async()=>{
  const valid=[page,slide(para('文字'))];
  for(const target of ['https://invalid.example/file.xml','../../ppt/slides/slide1.xml','//example.invalid/slide.xml','slides%2Fslide1.xml']){
    await assert.rejects(decode(archive([deck(['id']),links([['id',target]]),valid])),/无法读取 PPTX/);
  }
  for(const data of [
    archive(single),archive([...single,valid,valid]),archive([...single,valid,['../else.xml','x']]),
    archive([...single,[page,'<!DOCTYPE sld [<!ENTITY fake "oops">]>'+valid[1]]]),
    archive([...single,[page,slide(para('note'),'notes')]]),
    archive([...single,[page,'<p:sld>']]),new Blob(['trash'])
  ])await assert.rejects(decode(data),/无法读取 PPTX/);
  await assert.rejects(decode(archive([...single,[page,slide('<p:pic/>')],[notes,relations([['n','../notesSlides/n.xml','notesSlide']])],
    ['ppt/notesSlides/n.xml',slide(note('body','私密备注'),'notes')]])),/正文/);
});

test('File size, encrypted parts, forged output sizes, XML expansion and checksums are bounded',async()=>{
  await assert.rejects(decode({size:20*1024*1024+1}),/20 MB/);
  for(const options of [{flags:1},{method:9},{crc:1},{size:8},{size:5000000}]){
    await assert.rejects(decode(archive([...single,[page,slide(para('a'.repeat(250000))),options]])),/PPTX/);
  }
  await assert.rejects(decode(archive([...single,[page,slide(para('a'.repeat(1500001)))]])),/内容太多/);
});

test('Projection accepts image-only presentations, while transcript-only imports still reject them',async()=>{
  const file=archive([...single,[page,slide('<p:pic/>')]]);
  assert.deepEqual(structuredClone(await env.folioPptx(file,{project:true})),{order:[page],pages:[''],notes:['']});
  await assert.rejects(decode(file),/没有读到幻灯片正文/);
});

test('The bundled PowerPoint projector actually draws the native fraction inside a14:m',async()=>{
  const {openDeck}=await import('../client/projector.mjs');
  const wasm=readFileSync(new URL('../client/vendor/pptx/main.wasm',import.meta.url));
  const pres=deck(['rId9']);
  pres[1]=pres[1].replaceAll('link:','r:').replace('xmlns:link','xmlns:r').replace('</p:presentation>','<p:sldSz cx="9144000" cy="6858000"/></p:presentation>');
  const shape=`<p:sp><p:nvSpPr><p:cNvPr id="4" name="Formula"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="548640" y="100000"/><a:ext cx="4389120" cy="1280160"/></a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>
    <p:txBody><a:bodyPr/><a:lstStyle/><a:p>
    <a14:m xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main">
    <m:oMath><m:r><m:t>μ = </m:t></m:r><m:f><m:num><m:r><m:t>l + r</m:t></m:r></m:num>
    <m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></a14:m>
    </a:p></p:txBody></p:sp>`;
  const original=slide(shape);
  const file=archive([pres,links([['rId9','slides/slide1.xml']]),[page,original]]);
  const parsed=await env.folioPptx(file,{project:true});
  assert.match(parsed.pages[0],/μ = \(l \+ r\)\/\(2\)/);
  const draw=await openDeck(file,parsed.order,wasm);
  const svg=draw(1);
  assert.match(svg,/<text [^>]*>l \+ r<\/text>/);
  assert.match(svg,/<line [^>]*stroke=/);
  assert.match(svg,/<text [^>]*>2<\/text>/);
  assert.throws(()=>draw(2),/mismatch/);
  assert.deepEqual(structuredClone(await env.folioPptx(file,{project:true})),structuredClone(parsed));
});

test('Projection follows slide relationships after moving or deleting slides in PowerPoint',async()=>{
  const {openDeck}=await import('../client/projector.mjs');
  const wasm=readFileSync(new URL('../client/vendor/pptx/main.wasm',import.meta.url));
  const pres=deck(['rId2','rId1']);
  pres[1]=pres[1].replaceAll('link:','r:').replace('xmlns:link','xmlns:r').replace('</p:presentation>','<p:sldSz cx="9144000" cy="6858000"/></p:presentation>');
  const graphic=text=>slide(`<p:sp><p:nvSpPr><p:cNvPr id="2" name="Label"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="1" y="1"/><a:ext cx="4100000" cy="1200000"/></a:xfrm></p:spPr>
    <p:txBody><a:bodyPr/><a:lstStyle/>${para(text)}</p:txBody></p:sp>`);
  const file=archive([pres,links([['rId1','slides/slide1.xml'],['rId2','slides/slide8.xml']]),
    [page,graphic('Last')],['ppt/slides/slide8.xml',graphic('First')],['ppt/slides/slide2.xml',graphic('Removed')]]);
  const {order}=await env.folioPptx(file,{project:true});
  const draw=await openDeck(file,order,wasm);
  assert.match(draw(1),/First/);
  assert.match(draw(2),/Last/);
  assert.doesNotMatch(draw(1)+draw(2),/Removed/);
});
