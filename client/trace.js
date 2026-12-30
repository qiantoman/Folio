'use strict';

// The model describes an execution. We validate locations against exactly the
// supplied excerpt. No source code or expressions in the response are run.
globalThis.folioTrace=(()=>{
  const kinds=new Set(['entry','call','enter','assign','branch','loop','return','resume','output','unknown']);
  const docs=/(?:^|\/)readme(?:\.|$)|\.(?:mdx?|markdown|rst|txt|tex)$/i;
  const hidden=/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u;
  const controls=new RegExp(hidden.source,'gu');
  const empty=()=>({input:'',steps:[],skipped:0,truncated:false});
  function text(s,limit){
    if(typeof s!=='string'||s.length>200000)return '';
    const clean=s.replace(controls,' ').replace(/\s+/gu,' ').trim();
    if(clean.length<=limit)return clean;
    return clean.slice(0,limit-1).replace(/[\ud800-\udbff]$/,'').trimEnd()+'…';
  }
  function value(v){
    if(v===null||typeof v==='boolean'||Number.isFinite(v))return String(v);
    return v===''?'""':text(v,160);
  }
  function json(answer){
    if(typeof answer==='object')return answer;
    if(typeof answer!=='string'||answer.length>200000||!answer.trim())return;
    try{return JSON.parse(answer);}catch{}
    // Parse complete JSON objects in prose/fences in a single pass. A brace
    // inside a string (including an escaped quote) cannot end the object.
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
          const candidate=JSON.parse(answer.slice(start,i+1));
          if(Array.isArray(candidate.steps))return candidate;
        }catch{}
      }
    }
  }
  const positive=n=>Number.isSafeInteger(n)&&n>0&&n<1e6;
  function part(p){
    if(!positive(p?.start)||!positive(p.total)||typeof p.path!=='string'||p.path.length>256||
      !p.path.trim()||hidden.test(p.path)||docs.test(p.path)||typeof p.text!=='string'||p.text.length>60000)return;
    const rows=p.text.split('\n'),last=p.start+rows.length-1;
    if(last<=p.total)return {path:p.path,start:p.start,last,rows};
  }
  function resolve(parts,file,exactPath){
    if(typeof file==='number')return positive(file)?parts[file-1]:null;
    if(typeof file!=='string'||file.length>256)return;
    const id=/^F?(\d{1,2})$/i.exec(file.trim());
    if(id&&!exactPath)return parts[+id[1]-1];
    const matches=parts.filter(p=>p?.path===file);
    if(matches.length===1)return matches[0];
  }
  function line(n){
    if(typeof n==='string'&&/^L?\d{1,6}$/i.test(n.trim()))n=Number(n.trim().replace(/^L/i,''));
    return positive(n)?n:0;
  }
  function location(parts,row){
    let file=row?.file??row?.path;
    let from=row?.start??row?.startLine??row?.line??row?.lines;
    let to=row?.end===undefined?row?.endLine:row.end;
    if(typeof file==='string'&&from===undefined){
      const ref=file.startsWith('[[')&&file.endsWith(']]')?file.slice(2,-2):file;
      const combined=/^(F\d{1,2}):(L?\d{1,6}(?:[-–]L?\d{1,6})?)$/i.exec(ref);
      if(combined){file=combined[1];from=combined[2];}
    }
    const p=resolve(parts,file,row?.file==null);
    if(!p)return;
    if(to===undefined&&typeof from==='string'){
      const range=/^(L?\d{1,6})\s*[-–]\s*(L?\d{1,6})$/i.exec(from.trim());
      if(range){from=range[1];to=range[2];}
    }
    const start=line(from),end=to===undefined?start:line(to);
    if(start<p.start||end>p.last||end<start||end-start>=8)return;
    for(let n=start;n<=end;n++)if(p.rows[n-p.start].trim())return {path:p.path,start,end};
  }
  function frames(stack){
    // Dropping just one bad frame would fabricate a different call depth.
    if(!Array.isArray(stack)||stack.length>32)return [];
    const names=[];
    for(const frame of stack){
      const name=text(frame,96);
      if(!name)return [];
      names.push(name);
    }
    return names;
  }
  function changes(list){
    const items=[];
    if(Array.isArray(list))for(const c of list.slice(0,8)){
      const name=text(c?.name,64),before=value(c?.before),after=value(c?.after);
      if(name&&before&&after)items.push({name,before,after});
    }
    return items;
  }
  function parse(answer,snapshot){
    try{
      if(snapshot?.folioRepo!==1||snapshot.mode!=='trace'||!Array.isArray(snapshot.parts)||
        !snapshot.parts.length||snapshot.parts.length>24)return empty();
      // Preserve F numbers even when a preceding part is invalid or a README.
      const parts=snapshot.parts.map(part),data=json(answer);
      if(!Array.isArray(data?.steps)||data.steps.length>10000)return empty();
      const result=empty();
      result.input=text(data.input,400);
      result.truncated=data.truncated===true;
      for(const row of data.steps){
        if(result.steps.length===40){result.truncated=true;break;}
        const loc=location(parts,row);
        if(!loc){result.skipped++;continue;}
        const title=text(row.title,64),explanation=text(row.explanation,640);
        if(!title||!explanation){result.skipped++;continue;}
        const kind=kinds.has(row.kind)?row.kind:'unknown';
        // Loops and recursive calls legitimately revisit the same source.
        result.steps.push({kind,...loc,title,explanation,stack:frames(row.stack),changes:changes(row.changes)});
      }
      return result;
    }catch{return empty();}
  }
  function next(steps,index,leave){
    if(!Array.isArray(steps)||!Number.isInteger(index)||index<0||index>=steps.length)return -1;
    const depth=frames(steps[index]?.stack).length;
    if(!depth)return -1;
    for(let i=index+1;i<steps.length;i++){
      const d=frames(steps[i]?.stack).length;
      if(!d)return -1;
      if(d<depth||(!leave&&d===depth))return i;
    }
    return -1;
  }
  return {parse,over:(steps,index)=>next(steps,index,false),out:(steps,index)=>next(steps,index,true)};
})();
