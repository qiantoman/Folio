// Local PPTX projection, isolated from the application DOM and session.
// Only preflighted presentations reach this worker. No remote resources.
import {PptxRenderer} from './vendor/pptx/pptx-renderer.js';
import {extractZip} from './vendor/pptx/zip.js';

// PowerPoint wraps OMML with a14:m. The renderer expects an oMath or
// oMathPara child of the paragraph. Normalize the render copy only.
export function unwrapEquations(xml){
  if(!xml.includes('oMath'))return xml;
  return xml.replace(/<\/?a14:m(?=[\s>])[^>]*>/g,'');
}
export async function openDeck(file,order,wasm,measureText){
  const renderer=new PptxRenderer({logLevel:'silent',measureText});
  await renderer.init(wasm);
  const {textFiles,binaryFiles}=await extractZip(await file.arrayBuffer());
  // This renderer indexes slideN.xml numerically. PowerPoint records the
  // actual page order separately. Move each XML and its relationships as a
  // pair, even when two image-only pages have identical shape XML.
  const slidePath=n=>'ppt/slides/slide'+n+'.xml';
  const rels=path=>path.replace(/([^/]+)$/,'_rels/$1.rels');
  const slides=order.map(path=>{
    if(!/^ppt\/slides\/[^/]+\.xml$/.test(path)||!textFiles.has(path))throw Error('Missing slide');
    return {xml:unwrapEquations(textFiles.get(path)),links:textFiles.get(rels(path))};
  });
  for(const path of textFiles.keys()){
    if(/^ppt\/slides\/(?:_rels\/)?[^/]+\.xml(?:\.rels)?$/.test(path))textFiles.delete(path);
  }
  slides.forEach(({xml,links},i)=>{
    const path=slidePath(i+1);
    textFiles.set(path,xml);
    if(links)textFiles.set(rels(path),links);
  });
  renderer.files=textFiles;
  renderer.rawFiles=binaryFiles;
  const status=renderer.exports.initialize_pptx();
  if(status.startsWith('ERROR:')||renderer.getSlideCount()!==order.length)throw Error('Unexpected slide count');
  return page=>{
    // Never substitute a numerically adjacent ZIP entry for a selected page.
    if(!order[page-1]||renderer.getSlideXmlRaw(page-1)!==slides[page-1].xml)throw Error('Slide order mismatch');
    const svg=renderer.renderSlideSvg(page-1);
    if(!svg.startsWith('<svg ')||svg.length>32*1024*1024)throw Error('Slide unavailable');
    return svg;
  };
}
let draw;
if(typeof self!=='undefined')self.onmessage=async({data:{file,order,page}})=>{
  try{
    if(file){
      const ctx=new OffscreenCanvas(1,1).getContext('2d');
      draw=await openDeck(file,order,undefined,(text,font,size)=>{
        ctx.font=size+'px "'+font.replace(/["\\]/g,'')+'", sans-serif';
        return ctx.measureText(text).width;
      });
    }
    postMessage({svg:draw(page)});
  }catch{postMessage({error:true});}
};
