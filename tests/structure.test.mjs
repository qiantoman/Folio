import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const context=vm.createContext({}, {codeGeneration:{strings:false,wasm:false}});
vm.runInContext(readFileSync(new URL('../client/structure.js',import.meta.url),'utf8'),context);
const doc=(path,source,first=1)=>({path,first,rows:source.split('\n')});
const graph=docs=>structuredClone(context.folioStructure(docs,docs[0]?.path));
const edge=(from,to,line,kind='import')=>({from,to,line,kind});

test('Python package, relative and aliased imports lead to real definitions at absolute excerpt lines',()=>{
  const main='src/pkg/cli/main.py',agent='src/pkg/agents/core.py',model='src/pkg/model.py';
  const {nodes,edges,truncated}=graph([
    doc(main,`from ..agents.core import (
    Agent as A,
)
from pkg import model
import pkg.unknown
async def main():
    engine = A()
    result = model.generate()
    return await engine.run(result)
main()`,41),
    doc(agent,`class Agent:
    async def run(self, task):
        return await self.step(task)

    async def step(self, task):
        return task

def other(): pass`,21),
    doc(model,`from openai import OpenAI
def generate():
    return OpenAI().responses.create()`)
  ]);
  assert.equal(truncated,false);
  assert.deepEqual(nodes.map(n=>n.role),['入口','类定义','模型接入']);
  assert.equal(nodes[0].first,41);
  assert.equal(nodes[0].symbols[0].line,46);
  assert.equal(nodes[0].symbols[0].end,49);
  assert.match(nodes[0].summary,/model\.generate/);
  assert.deepEqual(edges,[edge(main,agent,41),edge(main,model,44),edge(main,agent,47,'call'),edge(main,model,48,'call')]);
  assert.deepEqual(nodes[1].symbols.map(({kind,name,line,end})=>[kind,name,line,end]),[
    ['class','Agent',21,26],['function','run',22,23],['function','step',25,26],['function','other',28,28]]);
  assert.match(nodes[1].symbols[0].summary,/run、step/);
  assert.deepEqual(nodes[1].calls,[{from:'run',to:'step',line:23}]);
});

test('TypeScript, ES module and CommonJS bindings, extension resolution, exact ranges and deduplication',()=>{
  const main='src/main.ts',lib='src/lib.ts',svc='src/service/index.ts',tool='tool.cjs';
  const {nodes,edges}=graph([
    doc(main,`import {
    go as run
} from './lib.js';
import worker from './service';
const {format: show} = require('../tool.cjs');
export async function main() {
    run(); run();
    return show(await worker());
}`,101),
    doc(lib,`export const go = async (data: string): Promise<string> => {
    return helper(data);
};
function helper(data: string) { return data; }`),
    doc(svc,`export default function serve() { return fetch('/'); }`),
    doc(tool,`function format(input) { return input; }
module.exports = {format};`)
  ]);
  assert.deepEqual(edges,[edge(main,lib,101),edge(main,svc,104),edge(main,tool,105),
    edge(main,lib,107,'call'),edge(main,tool,108,'call'),edge(main,svc,108,'call')]);
  assert.equal(nodes[0].symbols[0].line,106);
  assert.equal(nodes[0].symbols[0].end,109);
  assert.equal(nodes[1].symbols[0].end,3);
  assert.deepEqual(nodes[1].calls,[{from:'go',to:'helper',line:2}]);
  assert.equal(nodes[2].role,'网络请求');
});

test('Cross-file calls need explicit bindings and a unique, accessible definition',()=>{
  const js='src/run.js',helper='src/io.js';
  const result=graph([
    doc(js,`import * as io from './io.js';
import {hidden} from './io.js';
import {read} from './io.js';
function probe(read, io) { read(); io.read(); }
other.read();
hidden();
io.missing();
import('./bad' + ext);
import('https://example.invalid/other.js');
import './ambiguous';
import 'io';
`),
    doc(helper,`export function read() {}
function hidden() {}`),
    doc('src/ambiguous.ts',''),doc('src/ambiguous.jsx',''),doc('src/bad.js','')
  ]);
  assert.deepEqual(result.edges,[edge(js,helper,1)]);
  const {edges}=graph([
    doc('run.py',`from lib import act
act = stub
act()
obj.act()`),doc('lib.py','def act(): pass')
  ]);
  assert.deepEqual(edges,[edge('run.py','lib.py',1)]);
});

test('Names in comments, quoted data, docstrings, regexps and templates cannot create links',()=>{
  const data=graph([
    doc('main.js',`// import './other.js';
/* function phantom() {
    require('./other');
} */
const a = "import x from './other.js'";
const b = \`something
import x from './other.js'
function phantom() {}
\`;
const re = /function phantom() {}/;
class Store {
  open() { this.read(); }
  read() { return '}'; }
}`),
    doc('other.js','export function phantom() {}'),
    doc('x.py',`"""
from package import ghost
def hidden(): pass
"""
# from package import ghost
def visible():
    return "ghost()"`),
    doc('package.py','def ghost(): pass')
  ]);
  assert.deepEqual(data.edges,[]);
  assert.deepEqual(data.nodes[0].symbols.map(s=>s.name),['Store','open','read']);
  assert.deepEqual(data.nodes[0].calls,[{from:'open',to:'read',line:12}]);
  assert.equal(data.nodes[0].symbols[0].end,14);
  assert.deepEqual(data.nodes[2].symbols.map(s=>s.name),['visible']);
});

test('C++ headers are connected to include directives, never a similarly named implementation',()=>{
  const {nodes,edges}=graph([
    doc('src/main.cpp',`#include <vector>
#include "stack.h"
int main() {
    run();
}`,70),
    doc('include/stack.h','void run();'),
    doc('src/stack.cpp',`#include <stack.h>
void run() { step(); }
static void step() {}`)
  ]);
  assert.deepEqual(edges,[edge('src/main.cpp','include/stack.h',71,'include'),edge('src/stack.cpp','include/stack.h',1,'include')]);
  assert.equal(nodes[0].symbols[0].end,74);
  assert.equal(nodes[1].role,'头文件');
  assert.deepEqual(nodes[1].symbols,[]);
  assert.deepEqual(nodes[2].calls,[{from:'run',to:'step',line:2}]);
});

test('Declared Java packages, Rust modules and Go functions keep independent scopes',()=>{
  const {nodes,edges}=graph([
    doc('Main.java','package app;\nimport models.Task;\nimport missing.Task;\nclass Main { void start() { next(); } void next() {} }'),
    doc('java/Task.java','package models;\npublic class Task {}'),
    doc('missing/Task.java','package unrelated;\npublic class Task {}'),
    doc('src/main.rs','mod queue;\nfn main() { run(); }\nfn run() {}'),
    doc('src/queue/mod.rs','pub fn enqueue() {}'),
    doc('cmd/main.go','package main\nfunc main() { run() }\nfunc run() {}')
  ]);
  assert.deepEqual(edges,[edge('Main.java','java/Task.java',2),edge('src/main.rs','src/queue/mod.rs',1)]);
  assert.deepEqual(nodes[0].calls,[{from:'start',to:'next',line:4}]);
  assert.deepEqual(nodes[3].calls,[{from:'main',to:'run',line:2}]);
  assert.deepEqual(nodes[5].calls,[{from:'main',to:'run',line:2}]);
});

test('Output size, input work and retained source are bounded even on generated input',()=>{
  const docs=[doc('main.js','function main() {}'),
    doc('wide.py','x'.repeat(350000)),
    doc('generated.ts','export function repeat() {}\n'.repeat(12000)),
    doc('blank.py','\n'.repeat(350000)),
    ...Array.from({length:200},(_,i)=>doc('more/'+i+'.js','const x = "unrelated text";'))];
  const result=graph(docs);
  assert.equal(result.truncated,true);
  assert(result.nodes.length<=32);
  assert.equal(result.nodes[0].symbols[0].name,'main');
  assert(result.nodes[2].symbols.length<=96);
  assert(!JSON.stringify(result).includes('unrelated text'));
  assert(!result.nodes.some(n=>Object.hasOwn(n,'rows')));
  assert.deepEqual(graph([]),{nodes:[],edges:[],truncated:false});
});
