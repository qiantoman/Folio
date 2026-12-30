import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const env={};
runInNewContext(readFileSync(new URL('../client/reading.js',import.meta.url),'utf8'),env);
const {parse,fallback}=env.folioReading;
const plain=value=>JSON.parse(JSON.stringify(value));
const snapshot=(...parts)=>({folioRepo:1,mode:'route',parts});
const main={path:'src/main.py',start:31,total:76,text:[
  'from helper import transfer',
  '',
  'def main(x):',
  '    value = validate(x)',
  '    return transfer(value)',
  '',
  'def validate(x):',
  '    return x.strip()'
].join('\n')};
const helper={path:'src/helper.py',start:4,total:8,text:'def transfer(x):\n    return x + x'};
const docs={path:'README.md',start:1,total:3,text:'# A sample\n\nTo use this…'};
const repo=snapshot(main,helper);
const row={file:'F1',start:33,end:35,title:'入口',goal:'值从哪来？',explanation:'校验 "x" 后返回 {result}。'};
const json=(...steps)=>JSON.stringify({steps});
const {file,...fields}=row;
const expected={...fields,path:main.path};

test('Accept wrapped JSON and exact supplied references without interpreting text',()=>{
  const answer='草稿 {not json} {"other":1}\n\n```json\n'+json(
    {...row,start:'33',end:'35',title:' \t入口\n',explanation:'校验 "x" 后返回 {result}。'},
    {...row,file:2,start:4,end:5},
    {...row,file:'1',start:37,end:38},
    {...row,file:'src/helper.py',start:5,end:5}
  )+'\n```\n完成。';
  assert.deepEqual(plain(parse(answer,repo)),{steps:[
    expected,{...expected,path:helper.path,start:4,end:5},
    {...expected,start:37,end:38},{...expected,path:helper.path,start:5,end:5}
  ],skipped:0});
  assert.deepEqual(plain(parse({steps:[row]},repo)),{steps:[expected],skipped:0});
});

test('Reject invented paths, offsets, out-of-excerpt or blank lines, duplicate ranges and incomplete bodies',()=>{
  const bad=[
    ...[null,false,0,-1,1.5,'F0','F3','main.py','../src/main.py','1e0','F1:33',[],{}].map(file=>({...row,file})),
    ...[null,false,0,-5,33.5,'3e1','33px','0x21',[],{}].map(start=>({...row,start})),
    {...row,start:1,end:3},{...row,start:30},{...row,end:39},{...row,end:32},
    {...row,start:32,end:32},{...row,end:undefined},
    {...row,title:'\u200b\n'},{...row,goal:'\t '},{...row,explanation:''},
    {...row,title:[]},{...row,goal:123},{...row,explanation:{text:'no'}},null,42,
    {...row,file:main.path,title:'duplicate'}
  ];
  assert.deepEqual(plain(parse(json(row,...bad),repo)),{steps:[expected],skipped:bad.length});
});

test('Never guess across invalid or ambiguous parts, nor renumber the remaining files',()=>{
  const partial=snapshot({...main,total:32},helper);
  const second={...row,file:'F2',start:4,end:5};
  assert.deepEqual(plain(parse(json(row,second,{...second,file:'F1'}),partial)),
    {steps:[{...expected,path:helper.path,start:4,end:5}],skipped:2});
  assert.equal(parse(json({...row,file:main.path}),snapshot(main,main)).skipped,1);
  for(const broken of [null,{},snapshot(),snapshot(null),snapshot({...main,text:'   '}),snapshot({...main,path:'\n'})]){
    assert.equal(parse(json(row),broken).steps.length,0);
    assert.equal(fallback(broken).steps.length,0);
  }
});

test('Malformed responses are inert, bounded and never evaluated',()=>{
  for(const answer of [null,123,'',[],{},'\n  ','[]',json(),'{"steps":null}','{"steps":[','{"steps":{}}',
    'globalThis.wasRun=true','{"steps":[globalThis.wasRun=true]}','x'.repeat(200001)+json(row)]){
    assert.deepEqual(plain(parse(answer,repo)),{steps:[],skipped:0});
  }
  assert.equal(env.wasRun,undefined);
  const larger=snapshot({...main,start:1,text:Array(41).fill('x').join('\n')});
  const long='内容'.repeat(800);
  const rows=Array.from({length:13},(_,i)=>({...row,title:long,goal:long,explanation:long,start:i+1,end:i+1}));
  const {steps,skipped}=parse(json({...row,start:1,end:41},...rows),larger);
  assert.equal(skipped,2);
  assert.equal(steps.length,12);
  assert.equal(steps[0].end,1);
  assert.ok(steps.every(s=>s.title.length<=56&&s.goal.length<=120&&s.explanation.length<=480));
});

const graph={
  nodes:[
    {path:helper.path,role:'源码模块',first:4,symbols:[{name:'transfer',line:4,end:5,summary:'返回两次拼接的结果。'}]},
    {path:main.path,role:'入口',first:31,symbols:[
      {name:'main',line:33,end:35},{name:'validate',line:37,end:38}
    ],calls:[{from:'main',to:'validate',line:34}]}
  ],
  edges:[
    {from:main.path,to:helper.path,line:31,kind:'import'},
    {from:main.path,to:helper.path,line:35,kind:'call'}
  ]
};
test('Offline reading follows entry, local call, cross-file call and falls back to imports',()=>{
  const sample=snapshot(docs,helper,main);
  const {steps,skipped}=fallback(sample,graph);
  assert.equal(skipped,0);
  assert.deepEqual(plain(steps.map(s=>[s.path,s.start,s.end])),[
    [main.path,33,35],[main.path,37,38],[helper.path,4,5]
  ]);
  assert.match(steps[0].title,/main/);
  assert.match(steps[1].explanation,/34 行.*validate/);
  assert.match(steps[2].explanation,/35 行.*transfer.*拼接/);
  const imported=fallback(sample,{...graph,edges:graph.edges.slice(0,1)});
  assert.match(imported.steps[2].explanation,/31 行.*引入.*helper/);
});

test('Offline questions target actual lines in the structure index, also for partial files',()=>{
  const index={};
  runInNewContext(readFileSync(new URL('../client/structure.js',import.meta.url),'utf8'),index);
  const branch={...helper,text:'def transfer(x):\n    if x:\n        return x + x\n    return x'};
  const sample=snapshot(main,branch);
  const docs=sample.parts.map(p=>({path:p.path,first:p.start,rows:p.text.split('\n')}));
  const {steps}=fallback(sample,index.folioStructure(docs,main.path));
  assert.match(steps[0].goal,/main.*35 行/);
  assert.match(steps[1].explanation,/34 行.*validate/);
  assert.match(steps[2].goal,/5 行.*条件/);
  assert.match(steps[2].explanation,/35 行.*transfer/);
});

test('Invalid symbols or calls cannot create steps outside the loaded files',()=>{
  const bad={nodes:[{path:main.path,symbols:[
    {name:'invented',line:33,end:34,summary:'invented'},
    {name:'validate',line:37,end:100,summary:'invented'},
    {name:'main',line:1,end:2,summary:'invented'},
    {name:'<tag>',line:37,end:38,summary:'invented'},null
  ]},...graph.nodes.slice(0,1)],edges:[
    {from:main.path,to:helper.path,line:30,kind:'import'},
    {from:main.path,to:helper.path,line:33,kind:'call'},
    {from:main.path,to:'not-loaded.py',line:31,kind:'import'},null
  ]};
  const result=fallback(repo,bad);
  assert.equal(result.steps.length,2);
  assert.doesNotMatch(JSON.stringify(result),/invented|not-loaded|调用了|引入了/);
  assert.equal(fallback(snapshot(main),graph).steps.some(s=>s.path===helper.path),false);
});

test('A missing index yields short real excerpts, with docs identified separately',()=>{
  assert.deepEqual(plain(fallback(snapshot(main)).steps.map(s=>[s.start,s.end])),[[33,38]]);
  const doc=fallback(snapshot(docs),{nodes:[],edges:[]}).steps[0];
  assert.equal(doc.path,docs.path);
  assert.match(doc.explanation,/仅有文档/);
  const big=snapshot(...Array.from({length:10},(_,i)=>({...main,path:'src/'+i+'.py'})));
  assert.equal(fallback(big).steps.length,6);
  const lengthy=snapshot({...main,start:1,text:'def main():\n'+'    pass\n'.repeat(60)});
  const indexed={nodes:[{path:main.path,symbols:[{name:'main',line:1,end:61}]}]};
  assert.equal(fallback(lengthy,indexed).steps[0].end,40);
});

test('A long entry reveals its call site and direct dependencies before nested setup helpers',()=>{
  const first={path:'main.py',start:1,total:49,text:[
    'from config import setup','from engine import process','from output import emit','def main(x):',
    '    setup()',...Array(42).fill('    x += 1'),'    r = process(x)','    return emit(r)'
  ].join('\n')};
  const part=(name,text)=>({path:name+'.py',text,start:1,total:text.split('\n').length});
  const sample=snapshot(first,part('config','from log import debug\ndef setup():\n    debug()'),
    part('log','def debug():\n    return True'),part('engine','def process(x):\n    return x'),
    part('output','def emit(r):\n    return r'));
  const index={};
  runInNewContext(readFileSync(new URL('../client/structure.js',import.meta.url),'utf8'),index);
  const docs=sample.parts.map(p=>({path:p.path,first:p.start,rows:p.text.split('\n')}));
  const {steps}=fallback(sample,index.folioStructure(docs,first.path));
  assert.deepEqual(plain(steps.slice(0,4).map(s=>s.path)),['main.py','main.py','engine.py','output.py']);
  assert.ok(steps[1].start<=48&&steps[1].end===49);
  assert.match(steps[1].explanation,/process、emit/);
  assert.ok(steps.every(s=>s.end-s.start<40));
});
