import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const context=vm.createContext({}, {codeGeneration:{strings:false,wasm:false}});
for(const script of ['structure','walk','trace'])vm.runInContext(readFileSync(new URL('../client/'+script+'.js',import.meta.url),'utf8'),context);
const part=(path,text,start=1)=>({path,text,start,total:start+text.split('\n').length-1});
function walk(parts,anchor){
  const graph=context.folioStructure(parts.map(p=>({path:p.path,first:p.start,rows:p.text.split('\n')})),parts[0]?.path);
  const snapshot={folioRepo:1,mode:'trace',parts,anchor,scenario:'假设输入 99999'};
  const result=structuredClone(context.folioWalk(snapshot,graph));
  assert.equal(context.folioTrace.parse(result,snapshot).steps.length,result.steps.length);
  assert(result.steps.length<=40);
  for(const s of result.steps){
    const p=parts.find(x=>x.path===s.path);
    assert(p&&s.start===s.end&&p.text.split('\n')[s.start-p.start]?.trim());
    assert(s.stack.length&&s.stack.length<=6);
    assert(s.title&&s.explanation&&Array.isArray(s.changes));
  }
  assert(!JSON.stringify(result).includes('99999'));
  return result;
}

test('Three Python files unwind in call order, with literal arguments, source offsets and a real output',()=>{
  const {input,steps,truncated}=walk([
    part('main.py','from stage import process\nprint(process(7))',9),
    part('stage.py','from core import scale\ndef process(x):\n    return scale(x+5)',41),
    part('core.py','def scale(x):\n    return x * 73',105)
  ]);
  assert.equal(input,'process(7)');assert(!truncated);
  assert.deepEqual(steps.map(s=>s.kind),['entry','call','enter','call','enter','return','resume','return','resume','output']);
  assert.deepEqual(steps.map(s=>s.start),[10,10,42,43,105,106,43,43,10,10]);
  assert.equal(steps[2].changes[0].after,'7');
  assert.equal(steps[4].changes[0].after,'12');
  assert.deepEqual(steps[5].stack,['main.py','process','scale']);
  assert.deepEqual(steps[6].stack,['main.py','process']);
  assert.match(steps.at(-1).explanation,/876/);
});

test('C, C++ and JS compute simple straight-line assignments before returning to the caller',()=>{
  for(const [path,text] of [
    ['main.c','#include <stdio.h>\nint twice(int x){return x*2;}\nint main(){int x=3; x+=4; printf("%d\\n",twice(x)); return 0;}'],
    ['main.cpp','int twice(int x){return x*2;}\nint main(){int x=3; x+=4; std::cout << twice(x) << std::endl;}'],
    ['main.js','function twice(x){return x*2;}\nfunction main(){let x=3; x+=4; console.log(twice(x));}'],
    ['main.js','const twice = n => n*2;\nlet x=3; x+=4; console.log(twice(x));']
  ]){
    const {steps}=walk([part(path,text)]);
    assert.deepEqual(steps[2].changes,[{name:'x',before:'3',after:'7'}]);
    assert.equal(steps[3].kind,'call');
    assert.match(steps.find(s=>s.kind==='output').explanation,/14/);
  }
});

test('Anchors start at the enclosing function, while literal main arguments resolve simple branches',()=>{
  const source=part('main.py','def helper(x):\n    return x + 1\ndef main(n):\n    if n > 0:\n        return helper(n)\n    return 0\nprint(main(4))',53);
  const {steps}=walk([source]);
  assert(steps.some(s=>s.kind==='branch'&&s.explanation.includes('成立')));
  assert.match(steps.at(-1).explanation,/5/);
  const anchored=walk([source],{path:'main.py',line:54});
  assert.equal(anchored.steps[0].start,53);
  assert.deepEqual(anchored.steps[0].stack,['helper']);
  assert.match(anchored.steps.at(-1).explanation,/未知/);
});

test('Unresolved input, loops and recursion never invent a path or execute repository text',()=>{
  const x=walk([part('a.py','value = input()\nif value > 0:\n    print(53)')]);
  assert(x.truncated&&x.steps.some(s=>s.kind==='unknown'));
  assert.equal(x.steps.at(-1).kind,'branch');
  assert.equal(walk([part('b.py','for i in range(5):\n    print(i)')]).steps.at(-1).kind,'loop');
  const recur=walk([part('c.py','def main():\n    return main()')]);
  assert(recur.truncated&&recur.steps.at(-1).kind==='unknown');
  walk([part('main.js','let x = (globalThis.executed = 1); console.log(x);')]);
  assert.equal(context.executed,undefined);
  const long=walk([part('long.js','x = 5;\n'.repeat(500))]);
  assert(long.truncated&&long.steps.length===40);
  assert.equal(walk([]).steps.length,0);
});

test('Python script guards explain direct execution and forward arguments from the actual call',()=>{
  const inline=walk([part('script.py',"def main(x):\n    print(x + 7)\nif __name__ == '__main__': main(4)",51)]);
  assert.equal(inline.input,'main(4)');
  assert.equal(inline.truncated,false);
  assert.deepEqual(inline.steps.map(s=>s.kind),['entry','branch','call','enter','output','return','resume']);
  assert.deepEqual(inline.steps.map(s=>s.start),[53,53,53,51,52,52,53]);
  assert.match(inline.steps[1].explanation,/直接运行/);
  assert.equal(inline.steps[3].changes[0].after,'4');
  assert.match(inline.steps[4].explanation,/11/);
  assert.match(inline.steps[5].explanation,/None/);
  const block=walk([part('main.py','def main():\n    print(42)\nif __name__ == "__main__": # script\n    main()')]);
  assert.equal(block.input,'main()');
  assert.equal(block.steps.find(s=>s.kind==='call').start,4);
  assert.match(block.steps.find(s=>s.kind==='output').explanation,/42/);
  const other=walk([part('main.py','def main(): print(8)\nif __name__ == "different": main()')]);
  assert(other.truncated&&!other.steps.some(s=>s.kind==='output'));
});

test('JavaScript main receives the value from the top-level invocation, including a compact script',()=>{
  for(const script of [
    'function main(n) { console.log(n * 2); }\nconst arg = 4;\nmain(arg);',
    'function main(n) { console.log(n * 2); } main(4);',
    'const main = n => n * 2;\nconsole.log(main(4));'
  ]){
    const {steps,input,truncated}=walk([part('index.js',script)]);
    assert.equal(input,'main(4)');assert(!truncated);
    assert.equal(steps.find(s=>s.kind==='enter').changes[0].after,'4');
    assert.match(steps.find(s=>s.kind==='output').explanation,/8/);
  }
});

test('A blank, commented or missing anchor never falls through to a different program',()=>{
  const sources=[part('main.py','def main(): print(888)'),
    part('helper.py','\n# comment\n"""example\nmain()\n"""\ndef f(): return 5',22),
    part('lib.js','// main()\n/* more\nmain() */\nfunction helper() {return 3;}',9)];
  for(const [path,line] of [['helper.py',22],['helper.py',23],['helper.py',25],['lib.js',9],['lib.js',11],['absent.py',1],['main.py',80]]){
    assert.deepEqual(walk(sources,{path,line}).steps,[]);
  }
});

test('A known integer comparison follows only its branch, while compound conditions stop before calls',()=>{
  for(const value of [0,4]){
    const {steps,truncated}=walk([part('main.py','def main(x):\n    if x > 1:\n        print(31)\n    else:\n        print(52)\nmain('+value+')')]);
    assert(!truncated);
    assert.deepEqual(steps.filter(s=>s.kind==='output').map(s=>s.start),[value?3:5]);
    assert(!steps.some(s=>s.start===(value?5:3)));
  }
  for(const expr of ['0 < n < 9','n > 1 and n < 8','n == 4 == 4','0 > n and never()','check(n) > 1']){
    const {steps,truncated}=walk([part('main.py','n = 4\nif '+expr+':\n    print(44)')]);
    assert(truncated);
    assert.deepEqual(steps.map(s=>s.kind),['entry','assign','branch']);
    assert.match(steps.at(-1).explanation,/无法确定/);
  }
});

test('A decorated Python CLI with multiline defaults starts at its callback with explicit assumptions',()=>{
  const py=[
    'from setup import initialize',
    'app = framework.CLI()',
    '@app.command(help="Example")',
    'def main(',
    '    task: str = option("example", help="What to do"),',
    '    args: tuple[int, int] = (2, 4),',
    ') -> None:',
    '    initialize()',
    '    if task == "list":',
    '        print(42)',
    'if __name__ == "__main__":',
    '    app()'
  ].join('\n');
  const w=walk([part('main.py',py),part('setup.py','def initialize():\n    return 1')]);
  assert.match(w.input,/假设.*main/);
  assert.equal(w.steps[0].start,4);
  assert.deepEqual(w.steps[0].changes.map(c=>c.name),['task','args']);
  assert.equal(w.steps[1].start,8);
  assert.equal(w.steps[2].path,'setup.py');
  assert.equal(w.steps.at(-1).kind,'branch');
  assert(w.truncated&&!w.steps.some(s=>s.kind==='output'));
});
