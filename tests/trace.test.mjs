import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const env={};
runInNewContext(readFileSync(new URL('../client/trace.js',import.meta.url),'utf8'),env);
const {parse,over,out}=env.folioTrace;
const plain=v=>JSON.parse(JSON.stringify(v));
const part={path:'src/count.py',start:300,total:500,text:[
  'def count(n):','    if n == 0:', '        return 0','', '    return 1 + count(n-1)',
  '', 'x = count(3)', 'print(x)', 'print("done")'
].join('\n')};
const snapshot={folioRepo:1,mode:'trace',parts:[
  {path:'README.md',start:1,total:1,text:'# Count'},part
]};
const step={kind:'call',file:'F2',start:304,end:304,title:'继续递归',explanation:'传给 count 的是 "n-1" {示例}。',
  stack:['main','count'],changes:[{name:'n',before:'3',after:'2'}]};
const response=(...steps)=>JSON.stringify({input:'n = 3',steps});
const read=(...steps)=>plain(parse(response(...steps),snapshot));

test('Recover fenced JSON, preserve original absolute lines and equivalent source references',()=>{
  const {file,...rest}=step;
  const answer='说明 {not JSON} {"ignore":1}\n```json\n'+response(step)+'\n```\n结束';
  assert.deepEqual(plain(parse(answer,snapshot)),{
    input:'n = 3',steps:[{...rest,path:part.path}],skipped:0,truncated:false
  });
  const {start,end,...other}=rest;
  const result=read({...other,file:2,line:'L301'},{...other,path:part.path,startLine:'300',endLine:302},
    {...other,file:'2',lines:'L306–L307'},{...other,file:'[[F2:300-301]]'});
  assert.deepEqual(result.steps.map(s=>[s.start,s.end]),[[301,301],[300,302],[306,307],[300,301]]);
});

test('Only supplied non-document, nonblank source spans up to eight lines survive',()=>{
  const bad=[
    {file:'F1',start:1,end:1},{file:'F3'},{file:0},{file:true},{file:'count.py'},
    {file:'../src/count.py'},{file:'F02x'},{start:1,end:1},{start:299},{end:309},{end:300},
    {start:300,end:308},{start:303,end:303},{start:'3e2'},{start:304.2},{start:[]},{end:null},
    {title:'\t'},{explanation:'\u200b'},{explanation:{}}
  ];
  const result=read(...bad.map(p=>({...step,...p})),{...step,start:300,end:307});
  assert.equal(result.skipped,bad.length);
  assert.equal(result.steps.length,1);
  assert.equal(result.steps[0].start,300);
  for(const sample of [null,{}, {...snapshot,mode:'route'},{...snapshot,folioRepo:2},
    {...snapshot,parts:[null,{...part,total:301}]},{...snapshot,parts:[null,{...part,path:'src/a\u202E.js'}]}]){
    assert.equal(parse(response(step),sample).steps.length,0);
  }
});

test('Loops and recursion may revisit a line. Step over and out use depth, never unique frame names',()=>{
  const depths=[1,2,2,3,4,3,2,1];
  const {steps}=read(...depths.map(depth=>({...step,stack:['main',...Array(depth-1).fill('count')]})));
  assert.equal(steps.length,depths.length);
  assert.deepEqual(steps.map((_,i)=>over(steps,i)),[7,2,6,5,5,6,7,-1]);
  assert.deepEqual(steps.map((_,i)=>out(steps,i)),[-1,7,7,6,5,6,7,-1]);
});

test('An unknown call depth stops navigation instead of treating a gap as a return',()=>{
  for(const stack of [undefined,null,[],{},['main',false],['main',' '],Array(33).fill('f')]){
    const {steps}=read(step,{...step,stack},{...step,stack:['main']});
    assert.deepEqual(steps[1].stack,[]);
    for(const index of [0,1,-1,0.5,3]){
      assert.equal(over(steps,index),-1);
      assert.equal(out(steps,index),-1);
    }
  }
});

test('A local walk can be checked again without losing its stop marker or exact file path',()=>{
  const {file,...rest}=step;
  const walk={input:'x = 3',steps:[{...rest,path:part.path}],truncated:true};
  assert.deepEqual(plain(parse(walk,snapshot)),{...walk,skipped:0});
  const duplicate={...snapshot,parts:[part,part]};
  assert.equal(parse(walk,duplicate).steps.length,0);
});

test('Sanitize and cap display strings and changes, preserving primitive values',()=>{
  const hostile='\x00\u202E\n\u200bglobalThis.ran=true;\t'+'x'.repeat(1500);
  const changes=[{name:'x',before:false,after:0},{name:'y',before:null,after:''},
    {name:'omit',before:{},after:1},...Array(10).fill({name:hostile,before:'1',after:hostile})];
  const result=plain(parse(JSON.stringify({input:hostile,steps:[{...step,kind:'invalid',changes,
    stack:[hostile],title:hostile,explanation:hostile}]}),snapshot));
  const s=result.steps[0];
  assert.equal(s.kind,'unknown');
  assert.ok(result.input.length<=400&&s.title.length<=64&&s.explanation.length<=640&&s.stack[0].length<=96);
  assert.deepEqual(s.changes.slice(0,2),[{name:'x',before:'false',after:'0'},{name:'y',before:'null',after:'""'}]);
  assert.ok(s.changes.length<=8&&s.changes.every(c=>c.name!=='omit'&&c.name.length<=64&&c.after.length<=160));
  assert.doesNotMatch(JSON.stringify(result),/[\u202E\u200b]|\\u0000|\\n/);
  assert.equal(env.ran,undefined);
});

test('Reject malformed and oversized answers without evaluating them and flag a capped trace',()=>{
  for(const answer of [null,{},undefined,[],42,'not json','{"steps":[','{"steps":{}}',
    '{"steps":[globalThis.ran=true]}','x'.repeat(200001)+response(step)]){
    assert.deepEqual(plain(parse(answer,snapshot)),{input:'',steps:[],skipped:0,truncated:false});
  }
  assert.equal(env.ran,undefined);
  const result=read(null,...Array(41).fill(step));
  assert.equal(result.steps.length,40);
  assert.equal(result.skipped,1);
  assert.equal(result.truncated,true);
  assert.equal(read(...Array(40).fill(step)).truncated,false);
});

test('A literal path resembling an F number cannot silently select another file',()=>{
  const parts=[{...part,path:'unrelated.py'},{...part,path:'F1'}];
  const {file,...rest}=step;
  const parsed=parse(response({...rest,path:'F1'},{...rest,file:'F1'}),{...snapshot,parts});
  assert.deepEqual(plain(parsed.steps.map(s=>s.path)),['F1','unrelated.py']);
});
