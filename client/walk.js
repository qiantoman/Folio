'use strict';

// A bounded walk over a frozen excerpt. Recognise a small expression grammar
// only: no application functions, properties or external inputs are accessed.
globalThis.folioWalk=(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const list=x=>Array.isArray(x)?x:[];
  const label=x=>x===undefined?tr('未知','unknown'):String(x);
  const brief=s=>s.length>80?s.slice(0,79)+'…':s;
  const integer=x=>Number.isInteger(x)&&Math.abs(x)<=2147483647?x:undefined;
  const id=/^[A-Za-z_$][\w$]{0,79}$/;
  const preamble=/^(?:#|import\s|from\s|using\s|package\s|export\s*\{)/;
  const invokesMain=/^(?:(?:print|console\.log)\s*\(\s*)?main\s*\(/;
  function arithmetic(a,op,b){
    if(!Number.isInteger(a)||!Number.isInteger(b))return;
    if(op==='+')return integer(a+b);
    if(op==='-')return integer(a-b);
    if(op==='*')return integer(a*b);
    if(op==='/'&&b)return integer(a/b);
    if(op==='%'&&b>0&&a>=0)return a%b;
  }

  // Only decide a single comparison of two known integers. Do not visit
  // either side of a chain, boolean expression or condition with a call.
  function comparison(text,vars){
    const match=/^\s*([\w$]+|[-+]\d+)\s*(<=|>=|==|!=|<|>)\s*([\w$]+|[-+]\d+)\s*$/.exec(text);
    if(!match)return;
    const number=s=>/^[-+]?(?:0|[1-9]\d*)$/.test(s)?integer(Number(s)):vars.get(s);
    const a=number(match[1]),op=match[2],b=number(match[3]);
    if(!Number.isInteger(a)||!Number.isInteger(b))return;
    return {test:a+' '+op+' '+b,take:({'<':a<b,'>':a>b,'==':a===b,'!=':a!==b,'>=':a>=b,'<=':a<=b})[op]};
  }

  // Validate the whole expression before following any calls, so a call inside
  // an unsupported conditional or short-circuit expression cannot be assumed.
  function expression(text,vars,call){
    if(text.includes('++')||text.includes('--'))return;
    const tokens=text.match(/[A-Za-z_$][\w$]*|\d+|[^\s]/g)||[];
    if(!tokens.length||tokens.length>96)return;
    let i=0;
    function parse(min=0){
      const token=tokens[i++];
      let value;
      if(token==='('){
        value=parse();
        if(tokens[i++]!==')')return;
      }else if(token==='-'||token==='+'){
        const inner=parse(3);
        if(inner)value=()=>arithmetic(0,token,inner());
      }else if(/^(?:0|[1-9]\d*)$/.test(token))value=()=>integer(Number(token));
      else if(token&&id.test(token)){
        if(tokens[i]!=='(')value=()=>vars.get(token);
        else{
          i++;
          const args=[];
          if(tokens[i]!==')')for(;;){
            const arg=parse();
            if(!arg||args.length>=8)return;
            args.push(arg);
            if(tokens[i]!==',')break;
            i++;
          }
          if(tokens[i++]!==')')return;
          value=()=>call(token,args.map(arg=>arg()));
        }
      }
      if(!value)return;
      while(i<tokens.length){
        const op=tokens[i],level=['+','-'].includes(op)?1:['*','/','%'].includes(op)?2:0;
        if(level<=min)break;
        i++;
        const left=value,right=parse(level);
        if(!right)return;
        value=()=>arithmetic(left(),op,right());
      }
      return value;
    }
    const tree=parse();
    if(tree&&i===tokens.length)return tree();
  }

  // Hide strings and comments before splitting statements. A marker preserves
  // the common integer printf format, without treating format text as code.
  function clean(rows,py){
    let close='';
    return rows.map(row=>{
      if(row.length>1024)return !row.trim()||(py?/^\s*#/:/^\s*\/\//).test(row)?'':'?';
      let s='';
      for(let i=0;i<row.length;){
        const c=row[i];
        if(close){
          if(row.startsWith(close,i)){i+=close.length;close='';s+=' ';}
          else i+=c==='\\'&&close!=='*/'?2:1;
        }else if(py?c==='#':row.startsWith('//',i))break;
        else if(!py&&row.startsWith('/*',i)){close='*/';i+=2;}
        else if(py&&['"""',"'''"].includes(row.slice(i,i+3))){close=c.repeat(3);i+=3;}
        else if(c==='`'){close=c;s+='?';i++;}
        else if(c==='"'||c==="'"){
          const start=++i;
          while(i<row.length&&row[i]!==c)i+=row[i]==='\\'?2:1;
          s+=/^%[di](?:\\n)?$/.test(row.slice(start,i))?'§':'?';i++;
        }else{s+=c;i++;}
      }
      return s;
    });
  }
  function collect(snapshot,graph){
    const files=new Map(),nodes=list(graph?.nodes).slice(0,32);
    let size=0;
    for(const p of list(snapshot?.parts).slice(0,24)){
      if(typeof p?.text!=='string'||(size+=p.text.length)>60000||typeof p.path!=='string'||!p.path.trim()||p.path.length>256||
        !Number.isInteger(p.start)||p.start<1||p.start>=1e6||files.has(p.path)||/\.(?:mdx?|markdown|txt|tex|rst)$/i.test(p.path))continue;
      const node=nodes.find(n=>n?.path===p.path),py=/\.py$/i.test(p.path);
      const original=p.text.split('\n'),rows=clean(original,py),last=p.start+rows.length-1;
      if(p.total!==undefined&&(!Number.isInteger(p.total)||last>p.total||p.total>=1e6))continue;
      const row=n=>rows[n-p.start]||'';
      const display=(n,expr)=>brief(/[?§]/.test(expr)?original[n-p.start].trim():expr);
      // Check both representations: a quoted example in a docstring is not
      // a guard, and a different literal must not open the guarded block.
      const guard=n=>py&&/^if\s+__name__\s*==\s*\?\s*:/.test(row(n))
        &&/^if\s+__name__\s*==\s*(['"])__main__\1\s*:/.test(original[n-p.start]);
      const js=/\.[cm]?[jt]sx?$/i.test(p.path);
      // A compact JS definition and its caller can share the closing line.
      function afterDefinition(n){
        if(!js)return '';
        const s=row(n),close=s.lastIndexOf('}');
        const split=close>=0?close:s.includes('=>')?s.indexOf(';'):-1;
        if(split<0)return '';
        const tail=s.slice(split+1).trim().replace(/^;\s*/,'');
        return invokesMain.test(tail)?tail:'';
      }
      const symbols=list(node?.symbols).slice(0,96).filter(s=>s?.kind!=='class'&&typeof s?.name==='string'&&id.test(s.name)
        &&Number.isInteger(s.line)&&Number.isInteger(s.end)&&s.line>=p.start&&s.line<=s.end&&s.end<=last
        &&row(s.line).match(/[\w$]+/g)?.includes(s.name));
      const first=rows.findIndex(line=>line.trim()&&!preamble.test(line.trim()));
      if(first<0)continue;
      files.set(p.path,{path:p.path,first:p.start+first,last,total:p.total,row,display,guard,afterDefinition,py,js,symbols,entry:node?.isEntry??(node?.role==='入口')});
    }
    return files;
  }

  // A CLI callback can use several lines of type annotations and nested
  // option factories. Locate the end of the signature without evaluating defaults.
  function pythonHeader(f,start,end){
    let params=[],field='',depth=0;
    for(let n=start;n<=Math.min(end,start+40);n++){
      const row=f.row(n);
      const open=n===start?row.indexOf('('):0;
      if(open<0)return;
      for(let i=open;i<row.length;i++){
        const c=row[i];
        if('([{'.includes(c))depth++;
        if(')]}'.includes(c))depth--;
        if(depth===0){
          const body=/^[^:]*:(.*)$/.exec(row.slice(i+1));
          if(c!==')'||!body)return;
          if(field.trim())params.push(field);
          return {params,line:n,body:body[1].trim()};
        }
        if(c===','&&depth===1){params.push(field);field='';}
        else if(n!==start||i!==open)field+=c;
      }
      field+=' ';
    }
  }

  return function folioWalk(snapshot,graph){
    const files=collect(snapshot,graph),edges=list(graph?.edges).slice(0,256);
    const missingInput=tr('未找到确定的输入','Input is unknown');
    const steps=[],stack=[],stop={},result={input:missingInput,steps,truncated:false};
    const anchor=snapshot?.anchor,a=files.get(anchor?.path);
    const picked=anchor!=null;
    if(picked&&(!a||!Number.isInteger(anchor.line)||!a.row(anchor.line).trim()||preamble.test(a.row(anchor.line).trim())))return result;
    const candidates=[...files.values()].sort((x,y)=>Number(y.entry)-Number(x.entry));
    const main=f=>f.symbols.find(s=>s.name==='main');
    const file=picked?a:candidates.find(main)||candidates[0];
    if(!file)return result;
    let selected=picked?file.symbols.filter(s=>s.line<=anchor.line&&s.end>=anchor.line).at(-1):main(file);
    let first=picked?anchor.line:file.first;
    let callback=false;
    if(!picked){
      // Start at the caller when a script explicitly invokes main, including
      // any preceding assignments needed to resolve its arguments.
      let moduleStart;
      for(let n=first;n<=file.last;n++){
        const def=file.symbols.find(s=>s.line===n);
        if(def)n=def.end;
        const code=def?file.afterDefinition(n):file.row(n).trim();
        if(!code||preamble.test(code))continue;
        moduleStart??=n;
        // With a decorated CLI callback, a framework dispatches to main.
        // Read the callback as an explicit assumption, not an observed call.
        if(selected&&file.guard(n)&&/^@\w+(?:\.\w+)*\.(?:command|callback)\s*\(/.test(file.row(selected.line-1).trim())){
          const app=file.row(selected.line-1).trim().split('.')[0].slice(1);
          const dispatch=code.slice(code.indexOf(':')+1).trim()||file.row(n+1).trim();
          if(dispatch.startsWith(app+'(')){callback=true;break;}
        }
        if(!selected||file.guard(n)||code.split(';').some(stmt=>invokesMain.test(stmt.trim()))||
          file.py&&/^if\s+__name__\b/.test(code)){
          selected=null;break;
        }
      }
      if(moduleStart)first=moduleStart;
      else selected??=file.symbols[0];
    }
    function add(kind,f,n,title,explanation,changes=[]){
      if(steps.length>=40){result.truncated=true;throw stop;}
      steps.push({kind,path:f.path,start:n,end:n,title,explanation,stack:[...stack],changes});
    }
    function uncertain(f,n,why){
      add('unknown',f,n,tr('这里需要运行时信息','Runtime information needed'),why);
      result.truncated=true;throw stop;
    }
    function resolve(f,n,name){
      const paths=new Set([f.path]);
      for(const e of edges)if(e?.from===f.path&&e.kind==='call'&&e.line===n&&files.has(e.to))paths.add(e.to);
      const matches=[];
      for(const path of paths){
        const source=files.get(path);
        for(const sym of source.symbols)if(sym.name===name)matches.push([source,sym]);
      }
      return matches.length===1?matches[0]:null;
    }

    function trace(f,symbol,args,depth){
      const start=symbol?.line??first,end=symbol?.end??f.last;
      const name=symbol?.name||f.path.split('/').at(-1);
      stack.push(name);
      const vars=new Map(),changes=[];
      const header=f.row(start).trim();
      const pyHeader=symbol&&f.py&&pythonHeader(f,start,end);
      const signature=symbol&&!f.py&&(/=\s*([\w$]+)\s*=>/.exec(header)||/\(([^()]*)\)/.exec(header));
      const params=pyHeader?.params||(signature?.[1]&&signature[1]!=='void'?signature[1].split(','):[]);
      if(params.length){
        params.slice(0,8).forEach((part,i)=>{
          const key=part.split(/[:=]/)[0].match(/[A-Za-z_$][\w$]*/g)?.at(-1);
          if(!key||!id.test(key))return;
          vars.set(key,args[i]);changes.push({name:key,before:tr('未绑定','unbound'),after:label(args[i])});
        });
      }
      if(!depth&&callback)result.input=tr('假设命令行框架选择了 main 回调，具体启动参数未知。','Assume the CLI framework calls main. The launch arguments are unknown.');
      const bindings=changes.map(c=>c.name+' = '+c.after).join('，');
      add(depth?'enter':'entry',f,start,(depth?tr('进入 ','Enter '):tr('从 ','Start in '))+name+(depth?'':tr(' 开始','')),
        !depth&&callback?result.input:bindings?tr('参数绑定为 '+bindings+'。','Parameter bindings: '+bindings+'.'):tr('从这行开始，按当前选段中的语句顺序推演。','Start here and follow the statements in this excerpt in order.'),changes);
      let n=start,lastVisited=start;
      function call(key,values){
        const target=!vars.has(key)&&resolve(f,n,key);
        if(!target){
          add('unknown',f,n,tr('无法确定 '+key+' 的结果','Result of '+key+' is unknown'),tr('选段中没有唯一可定位的定义，外部输入或返回值记为未知。','The excerpt does not identify a unique definition. External inputs or return values remain unknown.'));
          return;
        }
        if(depth>=5||stack.includes(key))uncertain(f,n,tr('遇到递归或调用层级过深，停止展开。','The walkthrough stops here because the call is recursive or the stack is too deep.'));
        const invocation=key+'('+values.map(label).join(', ')+')';
        if(!depth&&(values.length||key==='main')&&values.every(Number.isInteger)&&result.input===missingInput)result.input=invocation;
        add('call',f,n,tr('调用 ','Call ')+invocation,tr(`先保存 ${name} 的当前位置，等待 ${key} 返回。`,`Pause ${name} here until ${key} returns.`));
        const value=trace(...target,values,depth+1);
        stack.pop();
        add('resume',f,n,tr('回到 ','Resume ')+name,key+tr(' 的返回值为 ',' returns ')+label(value)+tr('，从原调用处继续。','. Continue at the call site.'));
        return value;
      }
      const valueOf=text=>expression(text,vars,call);
      const skipElse=new Set();
      function blockEnd(at){
        const indent=f.row(at).search(/\S/);
        while(at<end&&(!f.row(at+1).trim()||f.row(at+1).search(/\S/)>indent))at++;
        return at;
      }
      for(;n<=end;n++){
        if(skipElse.has(n)){n=blockEnd(n);continue;}
        let source=f.row(n).trim();
        if(symbol&&n===end&&f.afterDefinition(n))source=source.slice(0,-f.afterDefinition(n).length);
        if(!source||preamble.test(source))continue;
        if(!symbol&&f.guard(n)){
          add('branch',f,n,tr('检查脚本入口','Check script entry'),tr('按直接运行当前文件推演，__name__ 等于 "__main__"。作为模块导入时会跳过这一段。','Assume this file runs directly, so __name__ equals "__main__". Importing it as a module would skip this block.'));
          source=source.slice(source.indexOf(':')+1).trim();
          if(!source)continue;
        }
        if(n===start&&symbol){
          if(!signature&&!pyHeader)uncertain(f,n,tr('函数签名未完整显示，无法可靠绑定参数。','The signature is incomplete, so the arguments cannot be matched reliably.'));
          if(pyHeader){n=pyHeader.line;source=pyHeader.body;}
          else if(source.includes('=>')){
            source=source.slice(source.indexOf('=>')+2).trim();
            if(!source.startsWith('{'))source='return '+source;
          }else source=source.includes('{')?source.slice(source.indexOf('{')+1):'';
        }else{
          const nested=f.symbols.find(s=>s.line===n);
          if(nested){n=nested.end;source=f.afterDefinition(n);if(!source)continue;}
        }
        lastVisited=n;
        for(let line of source.split(/[;{}]/).map(s=>s.trim()).filter(Boolean)){
          if(/^(?:while|for|do)\b/.test(line)){
            add('loop',f,n,tr('遇到循环','Loop reached'),tr('循环次数和每轮状态需要单独确认，在这里停止推演。','The walkthrough stops here. Check the iteration count and state changes separately.'));
            result.truncated=true;throw stop;
          }
          if(/^(?:if|elif|else|switch|match)\b/.test(line)){
            const test=f.py?/^if\s+([^:]+):(.*)$/.exec(line):/^if\s*\(([^()]+)\)(.*)$/.exec(line);
            const cmp=test&&comparison(test[1],vars);
            add('branch',f,n,tr('检查条件','Check the condition'),cmp?tr('代入 ','Substitute ')+cmp.test+tr('，条件','. The condition is ')+(cmp.take?tr('成立。','true.'):tr('不成立。','false.')):
              tr('分支取决于 ','The branch depends on ')+f.display(n,line)+tr('，无法确定实际路径。','. The path is unknown.'));
            if(!cmp||!cmp.take&&!f.py&&!test[2].trim()){result.truncated=true;throw stop;}
            line=test[2].trim();
            if(cmp.take&&f.py){
              const next=blockEnd(n)+1;
              if(next<=end&&f.row(next).trim()==='else:')skipElse.add(next);
            }else if(f.py){
              if(line)break;
              n=blockEnd(n);
              if(n<end&&f.row(n+1).trim()==='else:')n++;
            }
            if(!line||!cmp.take)continue;
          }
          const ret=/^return\b(.*)/.exec(line);
          if(ret){
            const text=ret[1].trim(),value=valueOf(text);
            add('return',f,n,tr('从 '+name+' 返回','Return from '+name),!text?tr('这里没有显式返回值。','No explicit return value here.'):
              tr('返回表达式 ','The return expression ')+f.display(n,text)+tr(' 的值为 ',' evaluates to ')+label(value)+tr('。','.'));
            return value;
          }
          const output=/^(print|printf|console\.log)\s*\((.*)\)$/.exec(line)
            ||/^((?:std::)?cout)\s*<<\s*([^<]+)(?:<<\s*(?:std::)?endl)?$/.exec(line);
          if(output){
            const text=output[2].replace(/^§\s*,\s*/,''),value=valueOf(text);
            add('output',f,n,tr('查看输出','Check the output'),value===undefined?tr('输出表达式 ','The output of ')+f.display(n,text)+tr(' 的值未知。',' is unknown.'):
              tr('按当前推演，输出为 '+value+'。','Expected output: '+value+'.'));
            continue;
          }
          const write=/^(?:(?:const|let|var|int|long|float|double|auto|unsigned)\s+)*([\w$]+)\s*([+*\-]?)=(?!=)(.+)$/.exec(line);
          if(write&&id.test(write[1])){
            const [,key,op,text]=write,before=vars.get(key),rhs=valueOf(text.trim());
            const value=op?arithmetic(before,op,rhs):rhs;
            vars.set(key,value);
            add('assign',f,n,tr('更新 ','Update ')+key,f.display(n,line)+tr('，现在 ','. Now ')+key+tr(' 的值为 ',' is ')+label(value)+tr('。','.'),
              [{name:key,before:before===undefined?tr('未确定','unknown'):label(before),after:label(value)}]);
            continue;
          }
          const count=steps.length;
          if(/^[\w$]+\s*\(/.test(line))valueOf(line);
          if(count===steps.length)uncertain(f,n,tr('当前语句超出本地推演范围，请结合源码确认后续状态。','Local analysis cannot resolve this statement. Check the source for the next state.'));
        }
      }
      if(depth){
        const implicit=f.py&&!/^async\b/.test(header)&&(end<f.last||end===f.total)?'None':
          f.js&&f.row(end).includes('}')&&!/\basync\b/.test(header)?'undefined':null;
        if(implicit){
          add('return',f,lastVisited,tr('从 '+name+' 返回','Return from '+name),tr('已到函数末尾，没有显式返回值，默认返回 '+implicit+'。','The function ends without an explicit return, so it returns '+implicit+'.'));
          return implicit;
        }
        add('unknown',f,lastVisited,tr('返回值未确定','Return value unknown'),tr('当前选段没有可确认的返回表达式。','No clear return expression in this excerpt.'));
      }
    }
    try{trace(file,selected,[],0);}catch(error){if(error!==stop)throw error;}
    return result;
  };
})();
