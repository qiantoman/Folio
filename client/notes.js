'use strict';

// Presentation only. The original Markdown remains the source for follow-ups,
// clipboard and export. Never interpolate unescaped model text or raw HTML.
const Notes=(()=>{
  // Serialize a restricted MathML tree instead of inserting Temml HTML. That
  // also keeps the app's strict no-inline-style policy in effect offline.
  const tags=new Set(('math mi mo mn mtext ms mspace mrow mfrac msqrt mroot mstyle msub msup msubsup '+
    'munder mover munderover mtable mtr mtd mpadded mphantom mmultiscripts mprescripts none').split(' '));
  const attributes=new Set(('display displaystyle scriptlevel mathvariant accent accentunder fence form separator '+
    'stretchy symmetric largeop movablelimits rspace lspace linethickness width height depth columnspan rowspan').split(' '));
  function mathML(node){
    if(typeof node.text==='string')return esc(node.text);
    const tag=node.type;
    if(tag&&!tags.has(tag))throw Error('Unsupported math element');
    const body=node.children.map(mathML).join('');
    if(!tag)return body; // internal document fragment
    let attrs='';
    for(const [key,value] of Object.entries(node.attributes)){
      if(attributes.has(key))attrs+=' '+key+'="'+esc(value)+'"';
    }
    const classes=node.classes.filter(c=>/^tml-(?:left|right|jot|sml-pad|med-pad|lrg-pad)$/.test(c));
    if(classes.length)attrs+=' class="'+classes.join(' ')+'"';
    return '<'+tag+attrs+'>'+body+'</'+tag+'>';
  }
  function formula(tex,display,budget){
    const fallback=()=>'<code class="noteTex">'+esc(tex)+'</code>';
    if(!tex||tex.length>4096||--budget.formulas<0||budget.characters<=0)return fallback();
    if(/\\(?:[egx]?def|let|futurelet|csname|newcommand|renewcommand|providecommand|includegraphics|href|url|html\w*|cancel\w*|[bx]cancel|phantom|hphantom|vphantom)\b/i.test(tex))return fallback();
    try{
      const tree=temml.__renderToMathMLTree(tex,{displayMode:display,trust:false,strict:true,throwOnError:true,
        maxExpand:180,maxSize:[8,80]});
      const result=mathML(tree);
      if((budget.characters-=result.length)<0)return fallback();
      return '<span class="'+(display?'noteEquation':'noteInline')+'">'+result+'</span>';
    }catch{return fallback();}
  }

  // Shield code and TeX from Markdown processing. In particular, conditional
  // probabilities and absolute values must not split a table cell.
  const tokens=/`[^`\n]+`|\\[$|]|\$\$[^\n$]+?\$\$|\\\[[^\n]*?\\\]|\\\([^\n]*?\\\)|\$(?![\s$])(?:\\.|[^$\\\n])+?(?<!\s)\$(?!\d)/g;
  function cells(line){
    let text=line.trim(),last=0,cell='';
    const result=[];
    if(text.startsWith('|'))text=text.slice(1);
    if(text.endsWith('|')&&!text.endsWith('\\|'))text=text.slice(0,-1);
    for(const m of text.matchAll(tokens)){
      const pieces=text.slice(last,m.index).split('|');
      cell+=pieces.shift();
      for(const part of pieces){result.push(cell.trim());cell=part;}
      cell+=m[0];last=m.index+m[0].length;
    }
    const end=text.slice(last).split('|');
    result.push((cell+end.shift()).trim());
    return result.concat(end.map(value=>value.trim()));
  }
  function render(text,view){
    const budget={formulas:250,characters:480000};
    const prose=value=>view?Deck.cite(value,view,esc):esc(value);
    function inline(value){
      if(value.length>12000)return prose(value);
      const pieces=[];
      let last=0,bold=-1;
      function plain(text){
        // Parse ** only outside code and TeX. An unfinished marker stays
        // literal, so a truncated answer never leaves open tags.
        for(const [i,part] of text.split('**').entries()){
          if(i){
            if(bold<0){bold=pieces.length;pieces.push('**');}
            else{pieces[bold]='<strong>';pieces.push('</strong>');bold=-1;}
          }
          pieces.push(prose(part));
        }
      }
      for(const match of value.matchAll(tokens)){
        const s=match[0];
        plain(value.slice(last,match.index));last=match.index+s.length;
        if(s[0]==='`'){pieces.push('<code>'+esc(s.slice(1,-1))+'</code>');continue;}
        if(s.length===2){pieces.push(esc(s[1]));continue;}
        const display=s.startsWith('$$')||s.startsWith('\\[');
        const width=display||s[0]==='\\'?2:1;
        pieces.push(formula(s.slice(width,-width).trim(),display,budget));
      }
      plain(value.slice(last));
      return pieces.join('');
    }
    const lines=text.replace(/\r\n?/g,'\n').split('\n');
    let html='',i=0;
    const listItem=line=>/^([ \t]*)([-+*]|\d{1,6}[.)])\s+(.+)$/.exec(line||'');
    function list(first,depth=0){
      const indent=first[1].length,ordered=first[2].length>1,tag=ordered?'ol':'ul';
      let result='<'+tag+'>';
      while(i<lines.length){
        const item=listItem(lines[i]);
        if(!item||item[1].length!==indent||(item[2].length>1)!==ordered)break;
        i++;
        result+='<li'+(ordered?' value="'+parseInt(item[2],10)+'"':'')+'>'+inline(item[3]);
        let sub;
        while(depth<5&&(sub=listItem(lines[i]))&&sub[1].length>indent)result+=list(sub,depth+1);
        result+='</li>';
      }
      return result+'</'+tag+'>';
    }
    function table(){
      const labels=cells(lines[i]),rules=cells(lines[i+1]);
      if(rules.length!==labels.length||rules.length>24||!rules.every(r=>/^:?-+:?$/.test(r)))return '';
      const row=(items,tag)=>'<tr>'+rules.map((rule,j)=>{
        const align=rule.endsWith(':')?(rule.startsWith(':')?'center':'right'):'left';
        return '<'+tag+' class="notes-'+align+'"'+(tag==='th'?' scope="col"':'')+'>'+inline(items[j]||'')+'</'+tag+'>';
      }).join('')+'</tr>';
      let body='';i+=2;
      while(lines[i]?.length<=12000&&lines[i].includes('|')){
        const items=cells(lines[i]);
        if(items.length!==rules.length)break;
        body+=row(items,'td');i++;
      }
      return '<div class="noteTable" tabindex="0"><table><thead>'+row(labels,'th')+'</thead><tbody>'+body+'</tbody></table></div>';
    }
    while(i<lines.length){
      let line=lines[i].trim();
      if(!line){i++;continue;}
      if(line.startsWith('```')){
        const code=[];i++;
        while(i<lines.length&&!lines[i].trim().startsWith('```'))code.push(lines[i++]);
        i++;
        html+='<pre>'+esc(code.join('\n'))+'</pre>';continue;
      }
      if(line.length<=12000&&line.includes('|')&&lines[i+1]?.includes('|')&&/^[: \t|\-]+$/.test(lines[i+1])){
        const grid=table();
        if(grid){html+=grid;continue;}
      }
      const item=listItem(lines[i]);
      if(item){html+=list(item);continue;}
      i++;
      if(line.startsWith('>')){
        const group=[line.slice(1).trim()];
        while(/^\s*>/.test(lines[i]))group.push(lines[i++].trim().slice(1).trim());
        const warn=/^(?:\*\*)?(?:易错|误区|注意|警告|陷阱|Warning|Caution|Watch out|Pitfall|Common mistake)/i.test(group[0]);
        html+='<blockquote'+(warn?' class="noteCaution"':'')+'>'+group.map(t=>inline(t)).join('<br>')+'</blockquote>';continue;
      }
      const end=line.startsWith('$$')?'$$':line.startsWith('\\[')?'\\]':'';
      if(end&&!line.includes(end,2)){
        let j=i,joined=line;
        while(j<lines.length&&joined.length<4096&&j-i<60){
          const part=lines[j++].trim();
          joined+=' '+part;
          if(part.includes(end)){line=joined;i=j;break;}
        }
      }
      if(/^(?:---+|\*\*\*+|___+)$/.test(line)){html+='<hr>';continue;}
      const header=/^(#{1,6})\s+(.+)$/.exec(line);
      if(header){
        const tag=header[1].length<=2?'h2':'h3';
        html+='<'+tag+'>'+inline(header[2])+'</'+tag+'>';
      }else html+='<p>'+inline(line)+'</p>';
    }
    return '<div class="studyNotes">'+html+'</div>';
  }
  return {render};
})();
