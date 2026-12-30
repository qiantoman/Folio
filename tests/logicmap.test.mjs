import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read=name=>readFileSync(new URL('../client/'+name,import.meta.url),'utf8');
const context=vm.createContext({
  icon:()=>'<svg aria-hidden="true"></svg>',
  esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'",'&#39;')
});
vm.runInContext(read('logicmap.js'),context);
const render=context.folioLogicMap;
const node=path=>({path,role:'源码模块',summary:'处理网络请求',first:1,symbols:[],calls:[]});
const graph=(paths,links=[])=>({nodes:paths.map(node),
  edges:links.map(([a,b,line,kind])=>({from:paths[a],to:paths[b],line,kind}))});
const links=html=>Array.from(html.matchAll(/data-act="repo-map-jump" data-id="(\d+:\d+:\d+)"/g),m=>m[1]);

test('Map draws directed branches and opens each reference at the source of its edge',()=>{
  const g=graph(['app.ts','src/index.ts','network.ts','other.ts','disconnected.ts'],
    [[0,1,9,'import'],[1,2,15,'call'],[1,3,31,'include'],[0,3,5,'call']]);
  const html=render(g,'src/index.ts');
  assert.match(html,/id="repoMapModule"/);
  assert.match(html,/<option value="1:0:0" selected>src\/index.ts/);
  assert.match(html,/<option value="4:0:0">disconnected.ts/);
  assert.equal((html.match(/class="lm-edges"/g)||[]).length,2);
  assert.equal((html.match(/class="lm-wire"/g)||[]).length,3);
  assert.match(html,/lm-in[\s\S]+app\.ts[\s\S]+lm-current[\s\S]+lm-out[\s\S]+network\.ts/);
  assert.match(html,/处理网络请求/);
  assert.deepEqual(links(html).sort(),['0:0:0','0:9:9','1:0:0','1:15:15','1:31:31','2:0:0','3:0:0']);
  assert.match(render(g,'disconnected.ts'),/暂未识别到跨文件引用/);
  assert.doesNotMatch(render(g,'disconnected.ts'),/lm-edges/);
});

test('The graph stays legible at high degree and keeps secondary links accessible',()=>{
  const g=graph(['main.ts','a/index.ts','b/index.ts','math.ts','io.ts','test.ts'],
    [[0,1,2,'import'],[0,2,3,'import'],[0,3,4,'import'],[0,4,5,'import'],[0,5,6,'import'],[0,1,27,'call']]);
  g.truncated=true;
  const before=JSON.stringify(g),html=render(g,'main.ts');
  const [diagram,more]=html.split('</figure>');
  assert.equal((diagram.match(/class="lm-peer"/g)||[]).length,3);
  assert.match(diagram,/>a\/index\.ts</);
  assert.match(diagram,/>b\/index\.ts</);
  assert.match(diagram,/调用 <b>L27/);
  assert.match(more,/更多引用 · 3/);
  assert.match(html,/部分结果/);
  for(const i of [2,3,4,5,6,27])assert(links(html).includes(`0:${i}:${i}`));
  assert.match(render(g,'main.ts',5).split('</figure>')[0],/lm-hit" data-act="repo-map-jump" data-id="0:5:5"/);
  assert.equal(JSON.stringify(g),before);
});

test('Class, method, callee and call-site links keep absolute lines and highlight the innermost definition',()=>{
  const g=graph(['app.py','server.py']);
  Object.assign(g.nodes[1],{first:701,symbols:[
    {name:'Client',kind:'class',line:702,end:740},
    {name:'open',kind:'function',line:709,end:725,summary:'连接服务'},
    {name:'send',kind:'function',line:745,end:754}
  ],calls:[{from:'open',to:'send',line:716}]});
  const html=render(g,'server.py',716);
  assert.match(html,/class="lm-def"[^>]+data-id="1:709:725" aria-current="true"/);
  assert.match(html,/class="lm-call lm-hit"/);
  assert.match(html,/连接服务/);
  for(const id of ['1:702:740','1:709:725','1:745:754','1:716:716'])assert(links(html).includes(id));
  assert.match(html,/文件内调用 · 1/);
  g.nodes[1].symbols.push({name:'send',line:756,end:770});
  const ambiguous=render(g,'server.py').split('class="lm-call"')[1].split('</div>')[0];
  assert.deepEqual(links(ambiguous),['1:709:725','1:716:716']);
});

test('Empty, partial and hostile data cannot inject markup, event handlers or line targets',()=>{
  for(const input of [undefined,{}, {nodes:[]},{nodes:[null]}])assert.match(render(input),/暂无可展示的模块/);
  const payload='"></option><img src=x onerror="evil()"><script>0</script>';
  const g=graph([payload,'main.ts'],[[1,0,1,'import']]);
  g.nodes.unshift(null);
  Object.assign(g.nodes[1],{summary:payload,role:payload,symbols:[
    {line:8,end:payload,summary:payload,name:payload},{name:'invalid',line:payload}
  ],calls:[{from:payload,to:payload,line:8},{from:'a',to:'b',line:payload}]});
  g.edges.push({from:payload,to:'unknown.ts',line:3,kind:payload});
  const html=render(g,'unknown.ts',payload);
  assert.match(html,/&lt;img src=x onerror=&quot;/);
  assert.doesNotMatch(html,/<img|<script|<[^>]+\s(?:style|onclick|onerror)="/i);
  assert(!html.includes('invalid'));
  assert(links(html).includes('1:8:8'));
  assert.equal((html.match(/<button /g)||[]).length,links(html).length);
});

test('Python package cards show directory names and keep config helpers available under more links',()=>{
  const g=graph(['main.py','config.py','models/__init__.py','agents/__init__.py','engine.py'],
    [[0,1,11,'call'],[0,2,13,'call'],[0,3,14,'call'],[0,4,15,'call']]);
  g.nodes[1].auxiliary=true;
  const [diagram,more]=render(g,'main.py').split('</figure>');
  assert.match(diagram,/>models\/</);
  assert.match(diagram,/>agents\/</);
  assert.match(diagram,/>engine\.py</);
  assert.match(more,/config\.py/);
  assert.match(render(g,'main.py',11).split('</figure>')[0],/lm-hit" data-act="repo-map-jump" data-id="0:11:11"/);
});
