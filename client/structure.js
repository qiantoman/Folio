'use strict';

// Offline, deliberately partial index. All targets are paths in the current
// snapshot. Nothing is fetched or evaluated, including import expressions.
globalThis.folioStructure=(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const controls=new Set('if for while do switch catch with return yield typeof sizeof async await import require super assert match except throw'.split(' '));
  const base=path=>path.split('/').at(-1);
  const dir=path=>path.split('/').slice(0,-1).join('/');
  function join(root,part){
    const parts=root?root.split('/'):[];
    for(const p of part.split('/')){
      if(p==='..'){if(!parts.length)return null;parts.pop();}
      else if(p&&p!=='.')parts.push(p);
    }
    return parts.join('/');
  }
  function language(path){
    if(/\.pyi?$/i.test(path))return 'py';
    if(/\.(?:[mc]?[jt]sx?|vue|svelte)$/i.test(path))return 'js';
    if(/\.(?:[ch]|cc|cpp|cxx|hh|hpp|hxx|cu|m|mm)$/i.test(path))return 'c';
    if(/\.(?:java|kt)$/i.test(path))return 'java';
    if(/\.rs$/i.test(path))return 'rs';
    if(/\.go$/i.test(path))return 'go';
    return '';
  }

  // Keep quoted values only for literal paths. Comments, docstrings, template
  // bodies and strings cannot introduce declarations, calls or delimiters.
  function lex({rows,first},lang,budget){
    const tokens=[],stack=[],python=lang==='py',js=lang==='js';
    const pairs=new Map([[')','('],[']','['],['}','{']]);
    const word=/[$_\p{ID_Start}][$\p{ID_Continue}]*/uy;
    let close='',start;
    for(let i=0;i<rows.length;i++){
      const line=first+i,s=rows[i];
      if(typeof s!=='string'||s.length>8192||i>=12000||--budget.rows<0||(budget.chars-=s.length)<0){
        budget.truncated=true;break;
      }
      let k=0,head=true;
      while(k<s.length){
        if(close){
          if(start)start.end=line;
          if(s.startsWith(close,k)){k+=close.length;close='';start=null;}
          else k+=close!=='*/'&&s[k]==='\\'?2:1;
          continue;
        }
        const c=s[k],pair=s.slice(k,k+2);
        if(/\s/.test(c)){k++;continue;}
        if(python?c==='#':pair==='//')break;
        if(!python&&pair==='/*'){close='*/';k+=2;continue;}
        if(tokens.length>=50000||--budget.tokens<0){budget.truncated=true;return tokens;}
        const t={line,head,indent:k,depth:stack.length,v:c};
        head=false;
        const prev=tokens.at(-1)?.v;
        if(c==="'"||c==='"'||c==='`'){
          t.v='';k++;
          if((python&&s.startsWith(c+c,k))||c==='`'){
            close=c==='`'?c:c.repeat(3);start=t;k+=close.length-1;
          }else{
            const begin=k;
            while(k<s.length&&s[k]!==c)k+=s[k]==='\\'?2:1;
            if(k<s.length&&k-begin<=256)t.str=s.slice(begin,k);
            k++;
          }
        }else if(js&&c==='/'&&(!prev||['=','(',':',',','return','=>','[','!',';','{'].includes(prev))){
          // Ignore regexps in expression position. Do not interpret their text.
          let group=false;k++;
          while(k<s.length){
            const ch=s[k++];
            if(ch==='\\')k++;
            else if(ch==='[')group=true;
            else if(ch===']')group=false;
            else if(ch==='/'&&!group)break;
          }
          t.v='';
        }else{
          word.lastIndex=k;
          const m=word.exec(s);
          if(m){t.v=m[0];t.id=t.v.length<=96;k=word.lastIndex;}
          else if(['=>','::','->','==','!=','?.'].includes(pair)){t.v=pair;k+=2;}
          else k++;
        }
        if(['(','[','{'].includes(t.v))stack.push(tokens.length);
        else if(pairs.has(t.v)&&tokens[stack.at(-1)]?.v===pairs.get(t.v)){
          t.pair=stack.pop();tokens[t.pair].pair=tokens.length;
        }
        tokens.push(t);
      }
    }
    return tokens;
  }

  // An ambiguous stem (e.g. both x.ts and x.jsx) must not produce a link.
  function unique(map,key,value){
    if(!map.has(key))map.set(key,value);
    else if(map.get(key)!==value)map.set(key,null);
  }
  function resolvePaths(files){
    const js=new Map(),py=new Map(),rs=new Map();
    for(const {path,lang} of files.values()){
      const stem=path.replace(/\.[^.]+$/,'');
      if(lang==='js'){
        unique(js,stem,path);
        if(/\.tsx?$/.test(path))unique(js,stem+'.js',path);
        if(/\.[mc]ts$/.test(path))unique(js,stem+path.slice(-4,-2)+'js',path);
      }
      if(lang==='py')unique(py,stem.replace(/\/__init__$/,''),path);
      if(lang==='rs')unique(rs,stem.replace(/\/mod$/,''),path);
    }
    const one=(a,b)=>a===undefined?b:b===undefined||b===a?a:null;
    return {
      js(path,ref){
        if(!/^\.\.?\//.test(ref))return;
        const p=join(dir(path),ref);
        if(p===null)return;
        return files.has(p)?p:js.has(p)?js.get(p):js.get(p+'/index');
      },
      py(path,mod){
        const n=mod.match(/^\.+/)?.[0].length||0,part=mod.slice(n).replaceAll('.','/');
        if(n)return py.get(join(dir(path),'../'.repeat(n-1)+part));
        return one(py.get(part),py.get('src/'+part));
      },
      header(path,ref,quoted){
        if(!ref||/^[\\/]/.test(ref))return;
        const local=join(dir(path),ref);
        if(quoted&&files.has(local))return local;
        const a=join('',ref),b=join('include',ref);
        return one(files.has(a)?a:undefined,files.has(b)?b:undefined);
      },
      rust(path,mod){
        const folder=/^(?:lib|main|mod)\.rs$/.test(base(path))?dir(path):path.slice(0,-3);
        return rs.get(join(folder,mod));
      }
    };
  }

  // Bounded scans over declarations only. Never run a regex over an entire
  // document or count indentation inside a continued Python expression.
  function declarations(t,file,budget){
    const {lang,node}=file,py=lang==='py',js=lang==='js',open=[],defs=[];
    const v=i=>t[i]?.v;
    function brace(i,until=48){
      for(let j=i;j<i+until&&t[j];j++){
        if(v(j)==='{')return j;
        if([';','=','}',')','=>'].includes(v(j)))break;
        if(v(j)==='('&&t[j].pair)j=t[j].pair;
      }
    }
    for(let i=0;i<t.length;i++){
      const token=t[i],x=v(i);
      if(py&&token.head&&!token.depth){
        while(open.length&&token.indent<=open.at(-1).indent)open.pop().stop=i-1;
      }
      if(!token.id||controls.has(x)&&!(py&&x==='async'))continue;
      let name,params,body,stop,kind='function',indent=token.indent;
      if(py){
        if(!token.head||token.depth)continue;
        const offset=x==='async'?1:0;
        if(!['class','def'].includes(v(i+offset)))continue;
        name=i+offset+1;params=name+1;
        if(v(i+offset)==='class')kind='class';
        if(kind==='function'&&v(params)!=='(')continue;
        stop=t.length-1;
      }else if(x==='class'||(x==='struct'&&['c','rs'].includes(lang))){
        kind='class';name=i+1;body=brace(name+1);
      }else if(js&&x==='function'){
        name=i+(v(i+1)==='*'?2:1);params=name+1;
        if(v(params)==='<')while(params<name+30&&t[params]&&v(params)!=='(')params++;
        if(v(params)!=='(')continue;
      }else if(js&&['let','const','var'].includes(x)&&v(i+2)==='='){
        name=i+1;params=i+(v(i+3)==='async'?4:3);
        if(v(params)==='function'&&v(params+1)==='(')params++;
        else{
          let arrow=(v(params)==='('?t[params].pair:params)+1;
          if(v(arrow)===':'){
            const limit=arrow+40;
            while(arrow<limit&&t[arrow]&&!['=>',';','{','}'].includes(v(arrow)))arrow++;
          }
          if(v(arrow)!=='=>')continue;
          if(v(arrow+1)==='{')body=arrow+1;
          else{
            stop=arrow;
            while(t[stop+1]?.line===t[arrow].line&&v(stop+1)!==';')stop++;
          }
        }
      }else if(lang==='go'&&x==='func'||lang==='rs'&&x==='fn'||lang==='java'&&x==='fun'){
        name=(v(i+1)==='('?t[i+1].pair:i)+1;params=name+1;
        if(v(params)!=='(')continue;
      }else if(['js','java','c'].includes(lang)&&v(i+1)==='('&&t[i+1].pair){
        // Methods and typed functions require a body. A prototype or a call
        // followed by ';' does not define a symbol.
        if(js&&!['{','}',';','async','static','get','set','public','private','protected'].includes(v(i-1)))continue;
        if(!js&&(!t[i-1]?.id&&!['*','&','::','>','}'].includes(v(i-1))||controls.has(v(i-1))))continue;
        name=i;params=i+1;
        const after=t[params].pair+1;
        if(!['{',':','const','noexcept','throws','override'].includes(v(after)))continue;
      }else continue;
      if(!t[name]?.id||controls.has(v(name)))continue;
      if(!py){
        if(stop===undefined&&body===undefined&&v(params)==='('&&t[params].pair)body=brace(t[params].pair+1);
        if(body===undefined&&stop===undefined)continue;
        stop=stop??t[body].pair??body;
      }
      if(defs.length>=96||--budget.symbols<0){
        while(open.length)open.pop().stop=i-1;
        budget.truncated=true;break;
      }
      t[name].declaration=true;
      const symbol={kind,name:v(name),line:token.line};
      const d={symbol,i,stop,indent,params,examples:new Set(),args:[],methods:[]};
      if(py)open.push(d);
      defs.push(d);
    }
    const parents=[];
    for(const d of defs){
      const {i,params,symbol,stop}=d;
      while(parents.length&&parents.at(-1).stop<i)parents.pop();
      d.parent=parents.at(-1);
      parents.push(d);
      symbol.end=t[stop]?.end||t[stop]?.line||symbol.line;
      if(d.parent?.symbol.kind==='class')d.parent.methods.push(symbol.name);
      if(!d.parent){
        unique(file.top,symbol.name,symbol);
        const prefix=i-(v(i-1)==='async'?2:1);
        if(js&&v(prefix)==='export')unique(file.exports,symbol.name,symbol.name);
        if(js&&v(prefix)==='default'&&v(prefix-1)==='export')unique(file.exports,'default',symbol.name);
      }
      if(v(params)==='('){
        const end=t[params].pair;
        for(let j=params+1;j<end&&j<params+128;j++){
          if(t[j].id&&['(',','].includes(v(j-1))&&t[j].depth===t[params].depth+1)d.args.push(v(j));
        }
      }else if(js&&t[params]?.id&&v(params+1)==='=>')d.args.push(v(params));
      node.symbols.push(symbol);
    }
    return defs;
  }

  function imports(t,file,resolve,budget){
    const {lang,path}=file,v=i=>t[i]?.v;
    const imported=(target,line,kind='import')=>{
      if(target&&target!==path){
        if(!file.links.has(target))file.links.set(target,{from:path,to:target,line,kind});
        return target;
      }
    };
    function bind(local,target,name){
      if(!local||!target)return;
      if(file.bindings.size>=128){budget.truncated=true;return;}
      unique(file.bindings,local,{target,name});
    }
    function list(begin,end,alias,cb){
      if(end-begin>256)budget.truncated=true;
      for(let j=begin;j<end&&j<begin+256;j++){
        if(!t[j]?.id)continue;
        const name=v(j);
        if(v(j+1)===alias&&t[j+2]?.id)j+=2;
        cb(name,v(j));
        if(![',',')','}'].includes(v(j+1)))break;
      }
    }
    function python(i){
      let j=i+1;
      function module(){
        const start=j;
        while(j<i+64&&t[j]&&(v(j)==='.'||t[j].id&&v(j)!=='as'&&v(j)!=='import')&&!t[j].head)j++;
        return t.slice(start,j).map(k=>k.v).join('');
      }
      if(v(i)==='import'){
        do{
          const mod=module();if(!mod)break;
          file.packages.add(mod.split('.')[0]);
          if(v(j)==='as')j+=2;
          const target=imported(resolve.py(path,mod),t[i].line);
          bind(v(j-2)==='as'?v(j-1):mod,target,'*');
        }while(j<i+96&&v(j++)===',');
        return;
      }
      const mod=module();
      if(!mod||v(j)!=='import')return;
      file.packages.add(mod.split('.')[0]);
      const target=resolve.py(path,mod);
      j++;
      let end=Math.min(t.length,j+128);
      if(v(j)==='('){end=Math.min(end,t[j].pair??end);j++;}
      else while(end>j&&t[end-1].line>t[j].line)end--;
      if(v(j)==='*')imported(target,t[i].line);
      list(j,end,'as',(name,local)=>{
        const sub=(!target||target.endsWith('/__init__.py'))&&resolve.py(path,mod+(mod.endsWith('.')?'':'.')+name);
        const link=imported(sub||target,t[i].line);
        bind(local,link,sub?'*':name);
      });
    }
    function javascript(i){
      const x=v(i),line=t[i].line;
      let j=i+1;
      if(v(j)==='('){
        const ref=t[j+1]?.str;
        if(!ref||v(j+2)!==')')return;
        file.packages.add(ref);
        const target=imported(resolve.js(path,ref),line);
        if(x!=='require'||v(i-1)!=='='||!target)return;
        if(v(i-2)==='}'&&t[i-2].pair!==undefined){
          list(t[i-2].pair+1,i-2,':',(name,local)=>bind(local,target,name));
        }else if(t[i-2]?.id&&['const','let','var'].includes(v(i-3)))bind(v(i-2),target,'*');
        return;
      }
      if(x==='require')return;
      const typeOnly=v(j)==='type'&&v(j+1)!=='from';
      if(typeOnly)j++;
      if(x==='export'){
        if(v(j)==='default'&&t[j+1]?.id&&!['async','class','function'].includes(v(j+1))){
          unique(file.exports,'default',v(j+1));return;
        }
        if(!['{','*'].includes(v(j)))return;
      }
      if(t[j]?.str===undefined){
        if(t[j]?.id){j++;if(v(j)===',')j++;}
        if(v(j)==='{')j=t[j].pair+1;
        else if(v(j)==='*')j+=v(j+1)==='as'?3:1;
        if(v(j)!=='from'){
          if(x==='export'&&v(i+1)==='{')list(i+2,j-1,'as',(name,local)=>unique(file.exports,local,name));
          return;
        }
        j++;
      }
      const ref=t[j]?.str;
      if(!ref)return;
      file.packages.add(ref);
      const target=imported(resolve.js(path,ref),line);
      if(!target||x==='export'||typeOnly)return;
      let k=i+1;
      if(t[k]?.id){
        bind(v(k),target,'default');k++;
        if(v(k)===',')k++;
      }
      if(v(k)==='*'&&v(k+1)==='as')bind(v(k+2),target,'*');
      if(v(k)==='{')list(k+1,t[k].pair,'as',(name,local)=>bind(local,target,name));
    }
    let count=0;
    for(let i=0;i<t.length;i++){
      const token=t[i],x=token.v;
      if(count>=160){budget.truncated=true;break;}
      if(lang==='py'&&token.head&&['from','import'].includes(x)){
        count++;python(i);
      }else if(lang==='js'&&['import','export','require'].includes(x)&&!['.','?.'].includes(v(i-1))){
        count++;javascript(i);
      }else if(lang==='js'&&x==='module'&&v(i+1)==='.'&&v(i+2)==='exports'&&v(i+3)==='='&&v(i+4)==='{'){
        count++;list(i+5,t[i+4].pair,':',(key,value)=>unique(file.exports,key,value));
      }else if(lang==='c'&&token.head&&x==='#'&&v(i+1)==='include'){
        count++;
        let ref=t[i+2]?.str;
        if(v(i+2)==='<'){
          let j=i+3;
          while(t[j]?.line===token.line&&v(j)!=='>'&&j<i+48)j++;
          if(v(j)==='>')ref=t.slice(i+3,j).map(k=>k.v).join('');
        }
        imported(resolve.header(path,ref,v(i+2)!=='<'),token.line,'include');
      }else if(lang==='rs'&&x==='mod'&&t[i+1]?.id&&v(i+2)===';'){
        count++;imported(resolve.rust(path,v(i+1)),token.line);
      }else if(lang==='java'&&!token.depth&&['package','import'].includes(x)&&t[i+1]?.id){
        count++;
        let j=i+1,key=v(j);
        while(v(j+1)==='.'&&t[j+2]?.id&&j<i+48){j+=2;key+='.'+v(j);}
        if(v(j+1)!==';'&&t[j+1]&&!t[j+1].head)continue;
        if(x==='package')file.namespace=key;
        else (file.requiredTypes??=[]).push({key,line:token.line});
      }
    }
  }

  // Resolve calls only when there is an explicit declaration and either a
  // local binding or a direct import. No matching based on a shared basename.
  function callSites(t,file,defs,budget){
    const {lang,node}=file,v=i=>t[i]?.v,stack=[],names=new Map(),shadowed=new Set(),seen=new Set();
    for(const d of defs)unique(names,d.symbol.name,d);
    let next=0;
    for(let i=0;i<t.length;i++){
      while(stack.length&&stack.at(-1).stop<i)stack.pop();
      if(defs[next]?.i===i)stack.push(defs[next++]);
      const {line,id,v:x,declaration}=t[i];
      if(!id||declaration||controls.has(x)||x==='function')continue;
      if(v(i+1)==='='&&v(i+2)!=='require'&&v(i-1)!=='.')shadowed.add(x);
      if(v(i+1)!=='('||v(i-1)==='@')continue;
      let first=i;
      while(v(first-1)==='.'&&t[first-2]?.id&&i-first<20)first-=2;
      const qual=t.slice(first,i).map(t=>t.v).join('').slice(0,-1);
      const caller=stack.at(-1);
      if(lang==='c'&&!caller)continue;
      if(file.examples.size<80)file.examples.add(x);
      if(caller&&caller.examples.size<4)caller.examples.add(x);
      const self=lang==='py'&&['self','cls'].includes(qual)||lang==='js'&&qual==='this';
      if(['.','?.','::','->'].includes(v(first-1))||!self&&caller?.args.includes(v(first)))continue;
      const target=names.get(x);
      if(caller&&target&&target!==caller&&names.get(caller.symbol.name)===caller){
        const method=target.parent?.symbol.kind==='class'&&target.parent===caller.parent;
        const direct=!qual&&!target.parent;
        if(direct||method&&(self||!qual&&['java','c'].includes(lang))){
          const key=caller.symbol.name+'>'+x;
          if(!seen.has(key)){
            if(node.calls.length===128){budget.truncated=true;break;}
            seen.add(key);node.calls.push({from:caller.symbol.name,to:x,line});
          }
        }
      }
      const binding=file.bindings.get(qual||x);
      if(!binding||file.top.has(v(first))||!!qual!==(binding.name==='*'))continue;
      if(file.sites.length>=256){budget.truncated=true;break;}
      file.sites.push({target:binding.target,name:qual?x:binding.name,line,local:v(first),expression:qual?qual+'.'+x:x});
    }
    if(shadowed.size){
      file.sites=file.sites.filter(site=>!shadowed.has(site.local));
      node.calls=node.calls.filter(call=>!shadowed.has(call.to));
    }
  }

  function role(file,entry){
    const {path,packages:p,examples:c}=file;
    if(path===entry)return tr('入口','Entry point');
    if(/(?:^|\/)(?:tests?|__tests__|spec)\/|(?:^|\/)test_|[._-](?:test|spec)\./i.test(path))return tr('测试','Tests');
    if(/\.(?:json|ya?ml|toml|ini)$/i.test(path))return tr('配置','Config');
    if(/\.(?:css|scss)$/i.test(path))return tr('样式','Styles');
    if(/\.html?$/i.test(path))return tr('页面','Page');
    if(/\.h(?:pp|xx|h)?$/i.test(path))return tr('头文件','Header');
    const uses=(...names)=>names.some(n=>p.has(n));
    const calls=(...names)=>names.some(n=>c.has(n));
    if(uses('openai','anthropic','ollama','@anthropic-ai/sdk','litellm')||calls('OpenAI','AsyncOpenAI','Anthropic'))return tr('模型接入','AI provider');
    if(uses('sqlite3','node:sqlite','sqlalchemy','mongoose','psycopg','pymongo','better-sqlite3')||calls('DatabaseSync'))return tr('数据存储','Storage');
    if(uses('argparse','click','typer','commander','yargs')||calls('ArgumentParser'))return tr('命令行','CLI');
    if(uses('fastapi','flask','express','koa')||calls('createServer','HTTPServer'))return tr('HTTP 服务','HTTP server');
    if(uses('react','vue','react-dom')||calls('createElement','querySelector','getElementById')||/\.(vue|svelte|tsx|jsx)$/.test(path))return tr('界面','UI');
    if(uses('requests','axios','httpx','urllib')||calls('fetch'))return tr('网络请求','Networking');
    if(calls('readFile','writeFile','readFileSync','writeFileSync'))return tr('文件读写','File I/O');
    if(file.node.symbols.some(s=>s.kind==='class'))return tr('类定义','Classes');
    return tr('源码模块','Source');
  }
  const support=/(?:^|\/)(?:config(?:uration)?|settings|log(?:ger|ging)?|utils?|utilities|tests?)(?:[./]|$)/i;
  const short=name=>name.length>22?name.slice(0,21)+'…':name;
  const list=arr=>Array.from(arr).slice(0,3).map(short).join(tr('、',', '));
  function describe(file,entry,defs){
    const {node}=file;
    node.isEntry=file.path===entry;
    node.role=role(file,entry);
    node.auxiliary=file.path!==entry&&support.test(file.path);
    for(const {symbol,parent,methods,args,examples} of defs){
      if(symbol.kind==='class')symbol.summary=methods.length?tr('包含方法 ','Methods include ')+list(methods):tr('定义类 ','Defines class ')+short(symbol.name);
      else if(examples.size)symbol.summary=tr('调用 ','Calls ')+list(examples);
      else if(parent?.symbol.kind==='class')symbol.summary=tr(short(parent.symbol.name)+' 的方法','Method of '+short(parent.symbol.name));
      else symbol.summary=args.length&&['py','js','rs','go'].includes(file.lang)?tr('接收参数 ','Parameters include ')+list(args):tr('定义函数 ','Defines function ')+short(symbol.name);
    }
    const names=new Set([...file.exports.values(),...file.top.keys()].filter(name=>file.top.has(name)));
    const info=[];
    if(names.size)info.push(tr('定义 ','Defines ')+list(names));
    const calls=file.sites.slice().sort((a,b)=>Number(support.test(a.target))-Number(support.test(b.target)))
      .map(site=>site.expression);
    if(calls.length)info.push(tr('调用 ','Calls ')+list(new Set(calls)));
    else if(file.examples.size)info.push(tr('调用 ','Calls ')+list(file.examples));
    if(!info.length&&file.links.size)info.push(tr('引用 ','References ')+list([...file.links.keys()].map(base)));
    node.summary=info.join(tr('，',' · '))||tr('已载入 '+file.length+' 行，未识别到函数或类',file.length+' lines loaded. No functions or classes detected.');
  }

  return function folioStructure(documents,entry){
    const budget={chars:480000,rows:30000,tokens:125000,symbols:720,truncated:false};
    const files=new Map(),edges=[];
    if(!Array.isArray(documents))documents=[];
    for(let i=0;i<documents.length;i++){
      if(i>=32){budget.truncated=true;break;}
      const doc=documents[i],path=doc?.path;
      if(typeof path!=='string'||!path||path.length>256||!Array.isArray(doc.rows)||files.has(path))continue;
      const first=Number.isSafeInteger(doc.first)&&doc.first>0&&doc.first<1e9?doc.first:1;
      const node={path,first,role:'',summary:'',symbols:[],calls:[]};
      files.set(path,{node,path,lang:language(path),i,length:doc.rows.length,
        top:new Map(),exports:new Map(),bindings:new Map(),links:new Map(),sites:[],packages:new Set(),examples:new Set()});
    }
    const resolve=resolvePaths(files),types=new Map();
    for(const file of files.values()){
      const t=file.lang?lex({first:file.node.first,rows:documents[file.i].rows},file.lang,budget):[];
      const defs=declarations(t,file,budget);
      imports(t,file,resolve,budget);
      if(file.namespace){
        for(const symbol of file.top.values()){
          if(symbol?.kind==='class')unique(types,file.namespace+'.'+symbol.name,file.path);
        }
      }
      callSites(t,file,defs,budget);
      describe(file,entry,defs);
    }
    for(const file of files.values()){
      const seen=new Set();
      // Java/Kotlin package names come from declarations, not directory names.
      for(const {key,line} of file.requiredTypes||[]){
        const to=types.get(key);
        if(to&&to!==file.path&&!file.links.has(to))file.links.set(to,{from:file.path,to,line,kind:'import'});
      }
      const links=[...file.links.values()];
      for(const {target,name,line} of file.sites){
        if(seen.has(target))continue;
        const to=files.get(target);
        const local=to.lang==='js'?to.exports.get(name):name;
        if(!to.top.get(local))continue;
        seen.add(target);links.push({from:file.path,to:target,line,kind:'call'});
      }
      edges.push(...links.sort((a,b)=>a.line-b.line));
    }
    if(edges.length>256){edges.length=256;budget.truncated=true;}
    return {nodes:[...files.values()].map(f=>f.node),edges,truncated:budget.truncated};
  };
})();
