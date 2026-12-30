'use strict';

// Source is data: no markup from the repository is ever interpreted. Only line
// numbers and fixed token classes can appear in generated attributes.
globalThis.folioCode=(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const pageSize=600;
  const entities={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
  const escape=text=>text.replace(/[&<>"']/g,c=>entities[c]);
  const number=n=>Number.isSafeInteger(+n)&&+n>0&&+n<1e9?+n:0;
  const keywords=new Set((
    'abstract as async await auto break case catch class const constexpr continue default def defer delete do '+
    'elif else enum except export extends extern final finally fn for foreach from func function go if implements '+
    'import in include inline instanceof interface is lambda let match mod module mut namespace new not of operator '+
    'package pass private protected public pub raise record return self static struct super switch template this '+
    'throw throws trait try type typedef typeof typename union use using val var virtual void while with yield '+
    'and or assert global nonlocal classmethod typealias override define endif'
  ).trim().split(/\s+/));
  const literals=new Set('false true null undefined False True None nil NaN nullptr NULL'.split(' '));
  const types=new Set('bool boolean byte char double float int long number short signed size_t str string unsigned'.split(' '));

  function styleFor(path){
    const ext=String(path||'').split('.').pop().toLowerCase();
    if(/^(py|pyi|rb|r|sh|bash|yml|yaml|toml|jl)$/.test(ext))return 'hash';
    if(/^(js|jsx|ts|tsx|mjs|cjs|vue|svelte|go)$/.test(ext))return 'template';
    if(/^(c|cc|cpp|h|hh|hpp|cxx|rs|swift|java|kt|cs|scala|css|dart|zig|php)$/.test(ext))return 'slash';
    if(ext==='json'||ext==='sql')return ext;
    return '';
  }

  // A lightweight lexer for visual cues, not a parser. Escaped quotes are
  // consumed in one pass, with bounded markup for dense or generated files.
  function paint(line,style,state,visible){
    if(!style||line.length>8192||state.budget<=0){
      state.close='';
      return visible?escape(line):'';
    }
    const token=/[a-zA-Z_$][\w$]*|[0-9][\w.]*|\/\/|\/\*|--|[#"`']/g;
    let html='',from=0,pos=0;
    function add(cls,i,j){
      if(!visible||!cls||!state.budget)return;
      state.budget--;
      html+=escape(line.slice(from,i))+'<span class="fc-'+cls+'">'+escape(line.slice(i,j))+'</span>';
      from=j;
    }
    while(pos<line.length){
      let i=pos;
      if(!state.close){
        token.lastIndex=pos;
        const m=token.exec(line);
        if(!m)break;
        const t=m[0];
        i=m.index;pos=token.lastIndex;
        if((t==='#'&&style==='hash')||(t==='//'&&(style==='slash'||style==='template'))||(t==='--'&&style==='sql')){
          add('comment',i,line.length);break;
        }
        if(t==='/*'&&style!=='hash'&&style!=='json')state.close='*/';
        else if(t==='"'||t==="'"||(t==='`'&&style==='template')){
          state.close=t;
          if(style==='hash'&&line.startsWith(t.repeat(3),i)){state.close=t.repeat(3);pos=i+3;}
        }else{
          if(!visible)continue;
          if(literals.has(t)||/^[0-9]/.test(t))add('value',i,pos);
          else if(keywords.has(t))add('keyword',i,pos);
          else if(types.has(t))add('type',i,pos);
          else if(/^[a-zA-Z_$]/.test(t)){
            let next=pos;
            while(line[next]===' '||line[next]==='\t')next++;
            if(line[next]==='(')add('function',i,pos);
          }
          continue;
        }
      }
      const close=state.close,comment=close==='*/';
      while(pos<line.length){
        if(line.startsWith(close,pos)){pos+=close.length;state.close='';break;}
        pos+=(!comment&&line[pos]==='\\'&&pos+1<line.length)?2:1;
      }
      add(comment?'comment':'string',i,pos);
      if(close.length===1&&close!=='`')state.close='';
    }
    return visible?html+escape(line.slice(from)):'';
  }

  // firstLine is the absolute source offset of a saved excerpt. The window
  // can be moved independently from the highlighted range via focusLine.
  return function folioCode(path,content,start,end,focusLine,firstLine=1){
    const lines=String(content??'').split(/\r\n?|\n/);
    if(lines.length>1&&lines.at(-1)==='')lines.pop();
    const first=number(firstLine)||1,last=first+lines.length-1;
    const a=number(start),b=number(end)||a,low=Math.min(a,b),high=Math.max(a,b);
    const focus=number(focusLine)||low||first;
    const from=Math.max(first,Math.min(last-pageSize+1,focus-pageSize/2));
    const to=Math.min(last,from+pageSize-1);
    const style=styleFor(path),state={close:'',budget:9000};
    const pager=(id,label)=>'<button type="button" class="fc-more" data-act="repo-page" data-id="'+id+'" aria-label="'+label+'"></button>';
    const width=last>=100000?' fc-huge':last>=1000?' fc-wide':'';
    let out='<div class="folio-code'+width+'" tabindex="0" role="region" aria-label="'+tr('源代码，第 '+from+' 至 '+to+' 行','Source code, lines '+from+' to '+to)+'" dir="ltr">';
    if(from>first)out+=pager(from-1,tr('↑ 上方还有 '+(from-first)+' 行','↑ Show earlier lines ('+(from-first)+')'));
    out+='<div class="fc-sheet">';
    for(let n=first;n<=to;n++){
      const text=lines[n-first];
      if(n<from){
        if(style&&text)paint(text,style,state,false);
        continue;
      }
      const active=!!a&&n>=low&&n<=high;
      out+='<div class="fc-line'+(active?' is-selected':'')+'" data-line="'+n+'">'+
        '<button type="button" class="fc-number" data-act="repo-line" data-id="'+n+'" aria-label="'+tr('选择第 '+n+' 行','Select line '+n)+'" aria-pressed="'+active+'"></button>'+
        '<span class="fc-text">'+paint(text,style,state,true)+'</span></div>';
    }
    out+='</div>';
    if(to<last)out+=pager(to+1,tr('↓ 下方还有 '+(last-to)+' 行','↓ Show more lines ('+(last-to)+')'));
    return out+'</div>';
  };
})();
