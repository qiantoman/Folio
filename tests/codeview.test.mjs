import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const js=readFileSync(new URL('../client/codeview.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../client/codeview.css',import.meta.url),'utf8');
const context=vm.createContext({});
vm.runInContext(js,context);
const render=context.folioCode;
const rows=html=>Array.from(html.matchAll(/data-line="([0-9]+)"/g),m=>Number(m[1]));
const selected=html=>Array.from(html.matchAll(/class="fc-line is-selected" data-line="(\d+)"/g),m=>Number(m[1]));
const pagers=html=>Array.from(html.matchAll(/data-act="repo-page" data-id="(\d+)"/g),m=>Number(m[1]));
const restored=html=>Array.from(html.matchAll(/<span class="fc-text">(.*?)<\/span><\/div>/gs),m=>m[1]
  .replace(/<[^>]*>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"')
  .replace(/&#39;/g,"'").replace(/&amp;/g,'&'));

test('Repo source retains whitespace and empty lines, while the gutter contains no copyable numbers',()=>{
  const original=['\tdef square(x):','    return x ** 2  # 例子','','','  '];
  const html=render('src/calc.py',original.join('\r\n')+'\r\n',3,2);
  assert.deepEqual(rows(html),[1,2,3,4,5]);assert.deepEqual(selected(html),[2,3]);
  assert.deepEqual(restored(html),original);
  assert.match(html,/data-act="repo-line" data-id="2" aria-label="选择第 2 行" aria-pressed="true"><\/button>/);
  assert.equal((html.match(/<button[^>]*><\/button>/g)||[]).length,5);
  assert.match(css,/content:attr\(data-id\)/);assert.match(css,/user-select:none/);
  assert.match(css,/white-space:pre/);
  assert.deepEqual(selected(render('data.json','{}')),[]);
  assert.deepEqual(rows(render('empty','')),[1]);
});
test('Source is escaped in literals, tokens, prose, comments and chunk fallbacks',()=>{
  const attack='</span><svg onload="evil()"><script>alert(1)</script> &lt;x&gt; & \'';
  for(const path of ['path.py','path.cpp','src/m.ts','N.md',attack]){
    const input=['//'+attack,'# '+attack,attack,'const part = "'+attack+'";','<'.repeat(8300)+attack];
    const html=render(path,input.join('\n'),'1" onclick="evil()',3,-5,-25);
    assert(!/<(?:svg|script)\b| onclick=/.test(html));assert.deepEqual(restored(html),input);
    assert.deepEqual(selected(html),[]);assert.deepEqual(rows(html),[1,2,3,4,5]);
  }
});
test('Keywords, functions, strings, numbers and multi-line comments have distinct, inert spans',()=>{
  const examples=[
    ['x.py',['def read(x):','    """Doc','    line"""','    return 0 if x == "#" else 1 # n']],
    ['x.js',['function serve(x) {','/* ABC',' DEF */','  return "hello" + 3; // trailing','}']],
    ['x.cpp',['int main() {','  // value','  const char *s = "3 //";','  return 0;','}']]
  ];
  for(const [path,lines] of examples){
    const html=render(path,lines.join('\n'));
    assert.deepEqual(restored(html),lines);
    for(const kind of ['keyword','function','string','value','comment'])assert(html.includes('fc-'+kind),kind);
  }
});
test('The source window is bounded and keeps citations and frozen excerpt offsets absolute',()=>{
  const lines=Array.from({length:1800},(_,i)=>'let row = '+(i+1)+';').join('\n');
  const html=render('index.ts',lines,971,1070,undefined,701);
  assert.equal(rows(html).length,600);assert.equal(rows(html)[0],701);
  assert.deepEqual(selected(html),Array.from({length:100},(_,i)=>971+i));
  assert.deepEqual(pagers(html),[1301]);
  const moved=render('index.ts',lines,971,1070,1600,701);
  assert.deepEqual(pagers(moved),[1299,1900]);assert.deepEqual(selected(moved),[]);
  assert.equal(rows(moved)[0],1300);assert.equal(rows(moved).at(-1),1899);
  assert.match(moved,/data-act="repo-line" data-id="1600"/);
  const end=render('index.ts',lines,2500,2500,2500,701);
  assert.equal(rows(end).at(-1),2500);assert.deepEqual(selected(end),[2500]);
  assert.deepEqual(pagers(end),[1900]);
});
test('Large files and dense token streams stay bounded without omitting text from the visible window',()=>{
  const dense='1 '.repeat(1700);
  const parts=Array(100).fill(dense),html=render('generated.ts',parts.join('\n'));
  assert((html.match(/class="fc-value"/g)||[]).length<=9000);
  assert.deepEqual(restored(html),parts);
  const blanks=render('generated.js','\n'.repeat(350000),349999);
  assert.equal(rows(blanks).length,600);assert.deepEqual(selected(blanks),[349999]);
  const wide='\\'.repeat(349980)+'<script>';
  assert.deepEqual(restored(render('generated.ts',wide)),[wide]);
});
