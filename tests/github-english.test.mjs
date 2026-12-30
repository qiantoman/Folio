import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const scripts=['messages','codeview','repository','structure','reading','trace','walk','follow','logicmap','study']
  .map(name=>readFileSync(new URL('../client/'+name+'.js',import.meta.url),'utf8')).join('\n');
const example={
  name:'demo/app',files:['main.py','maths.py'],defaultPath:'main.py',
  documents:[
    {path:'main.py',content:'from maths import double\nn = 2\nprint(double(n))'},
    {path:'maths.py',content:'def double(n):\n    return n * 2'}
  ],warnings:['已优先读取入口和相关源码，其他文件可从目录打开。']
};
function reader(){
  const ctx=vm.createContext({
    example,root:{innerHTML:''},$:()=>null,icon:()=>'',btn:(_act,_icon,title)=>title,
    esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
    githubActions:[],tabs:actions=>actions.map(item=>item[2]).join(' '),
    fmt:String,langPicker:()=>'',notice:()=>'',mode:'github',current:()=>'',page:'home',
    result:null,controller:null,busy:'',prefs:{language:'简体中文',provider:'chatgpt'}
  });
  const run=expr=>vm.runInContext(expr,ctx);
  run(scripts);
  run("const repo=Repo.create(example);function viewResult(){page='reader';Study.render(result,false)}");
  return {ctx,run};
}

test('English controls, notices and file maps update on the same workspace without changing the snapshot',async()=>{
  const {ctx,run}=reader();
  const before=run("Repo.plan(repo,'project').source");
  assert.match(run('Repo.workspace(repo)'),/跟随执行/);
  await run("Study.start(repo,'map')");
  assert.match(ctx.root.innerHTML,/逻辑视图/);
  ctx.FolioEnglish=true;
  run('viewResult()');
  assert.match(ctx.root.innerHTML,/Entry point/);
  assert.match(ctx.root.innerHTML,/Definitions/);
  assert.doesNotMatch(ctx.root.innerHTML,/\p{Script=Han}/u);
  const html=run('Repo.workspace(repo)');
  assert.match(html,/Find files/);
  assert.doesNotMatch(html,/\p{Script=Han}/u);
  assert.equal(run("Repo.plan(repo,'project').source"),before);
  const chinese="文档说明 <script>";
  ctx.comment=chinese;
  run("repo.docs.get('main.py').rows[0]=comment");
  assert.match(run("Repo.workspace(repo)"),/文档说明 .*&lt;.*script.*&gt;/);
  assert.doesNotMatch(run("Repo.workspace(repo)"),/<script>/);
});

for(const action of ['route','trace']){
  test('Language changes preserve '+action+' position, selection and original output language',async()=>{
    const {ctx,run}=reader();
    await run(`Study.start(repo,'${action}')`);
    assert.match(ctx.root.innerHTML,/章节阅读/);
    await run("Study.handle('study-next')");
    const before=run("JSON.stringify([result.source,repo.path,repo.first,result.guide.index,[...result.guide.done]])");
    ctx.FolioEnglish=true;
    run('viewResult()');
    assert.match(ctx.root.innerHTML,/Chapters Walkthrough/);
    assert.doesNotMatch(ctx.root.innerHTML,/\p{Script=Han}/u);
    assert.doesNotMatch(run('Study.output(result)'),/\p{Script=Han}/u);
    assert.equal(run("JSON.stringify([result.source,repo.path,repo.first,result.guide.index,[...result.guide.done]])"),before);
    assert.equal(ctx.result.language,'简体中文');
    ctx.FolioEnglish=false;
    run('viewResult()');
    assert.match(ctx.root.innerHTML,/章节阅读/);
    assert.equal(run("JSON.stringify([result.source,repo.path,repo.first,result.guide.index,[...result.guide.done]])"),before);
  });
}

test('Switching the interface keeps model-authored chapter text unchanged',async()=>{
  const {ctx,run}=reader();
  await run("Study.start(repo,'route')");
  run("result.local=false;result.guide.fallback=false;result.guide.steps[0].title='调用链是什么？';");
  ctx.FolioEnglish=true;
  run('viewResult()');
  assert.match(ctx.root.innerHTML,/Show code/);
  assert.match(ctx.root.innerHTML,/调用链是什么？/);
});
