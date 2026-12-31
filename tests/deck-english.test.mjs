import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const files=['clipboard','pptx','lesson','viewer','deck','skills','temml.min','notes'];
const source=files.map(file=>readFileSync(new URL('../client/'+file+'.js',import.meta.url),'utf8')).join('\n');
function load(){
  const nodes=new Map();
  function get(key){
    if(!nodes.has(key))nodes.set(key,{innerHTML:'',value:'',classList:{toggle(){}},
      focus(){},addEventListener(){},setAttribute(){}});
    return nodes.get(key);
  }
  const context=vm.createContext({
    document:{compatMode:'CSS1Compat',addEventListener(){}},panel:'',controller:null,preview:true,
    icon:()=>'',spin:()=>'',btn:(_,__,title)=>title,fmt:n=>n.toLocaleString('en-US'),limit:60000,
    esc:t=>String(t).replaceAll('<','&lt;').replaceAll('>','&gt;'),$:get,
    modal:html=>{get('#dialog').innerHTML=html;},setTimeout,clearTimeout
  });
  const api=vm.runInContext(source+'\n;({Deck,Lesson,Skills,clipTools,folioPptx,SlideViewer})',context);
  return {...api,context,get};
}

test('Runtime language changes leave uploaded material, page keys, notes and custom names intact',async()=>{
  const {context,Deck,Skills,clipTools,get,folioPptx,SlideViewer}=load();
  const doc=Deck.create('中文讲义.pdf',{pages:['原文 不改','英文 <unsafe>'],notes:['笔记','']});
  doc.deck.includeNotes=true;
  Deck.refresh(doc);
  const original=doc.source;
  assert.match(original,/〔第 1 页〕\n原文 不改\n\n【演讲者备注】\n笔记/);
  assert.equal(Deck.action[2],'总结 PPT');
  assert.match(clipTools('github'),/粘贴链接/);
  context.FolioEnglish=true;
  Deck.refresh(doc);
  assert.equal(doc.source,original);
  assert.equal(Deck.action[2],'Summarize slides');
  assert.equal(Deck.modes.visual,'Explain this page');
  assert.match(clipTools('github'),/Paste link/);
  assert.match(clipTools('github'),/Copy link/);
  assert.equal(clipTools('typed'),'');
  const box=Deck.previewBox(doc);
  assert.match(box,/Pages to read/);
  assert.match(box,/原文 不改/);
  assert.match(box,/Speaker notes\n笔记/);
  assert.match(box,/Summarize as a document/);
  const view=Deck.restore(doc);
  assert.match(Deck.cite('模型原文 [[P1]] [[P7]]',view,s=>s),/模型原文 .*Page 1.*Page outside selection/);
  doc.deck.range='88';
  Deck.refresh(doc);
  assert.match(doc.deck.error,/between 1 and 2/);
  await assert.rejects(folioPptx({size:24*1024*1024}),/20 MB/);
  await assert.rejects(SlideViewer.attachments(null,[],null),/Choose 1 to 6/);
  Skills.init([{id:'test',name:'术语练习',prompt:'用户指令'}]);
  assert.match(Skills.toolbar(),/Add Skill/);
  assert.match(Skills.buttons(),/Edit 术语练习/);
  assert.doesNotMatch(Skills.buttons(),/用户指令/);
  await Skills.handle('skill-edit','test');
  assert.match(get('#dialog').innerHTML,/Edit Skill/);
  assert.match(get('#dialog').innerHTML,/Paste your SKILL.md/);
  assert.equal(get('#skillPrompt').value,'用户指令');
  context.FolioEnglish=false;
  Deck.refresh(doc);
  assert.match(doc.deck.error,/请选择 1 到 2/);
  assert.equal(Deck.modes.visual,'图解本页');
  assert.match(Skills.toolbar(),/添加 Skill/);
});

test('English sample slides, diagrams, quiz and references agree after a live switch',()=>{
  const {context,Deck,Lesson}=load();
  assert.match(Deck.sample().title,/二分查找/);
  context.FolioEnglish=true;
  const sample=Deck.sample(),view=Deck.restore(sample);
  assert.match(sample.title,/Binary search/);
  assert.doesNotMatch(Deck.previewBox(sample),/\p{Script=Han}/u);
  assert.match(Deck.samples.summary,/Trace the search/);
  const summary=Deck.answer(Deck.samples.summary,{action:'slides',study:'summary',slideView:view},true);
  assert.match(summary,/<table\b/);
  assert.match(summary,/<math\b/);
  assert.match(summary,/noteCaution/);
  assert.doesNotMatch(summary,/noteTex/);
  const labels=[],ctx={fillText(text){labels.push(text);},fillRect(){},beginPath(){},
    roundRect(){},fill(){},moveTo(){},lineTo(){},stroke(){},arc(){}};
  for(let n=1;n<=4;n++){
    labels.length=0;
    Lesson.draw({getContext:()=>ctx},n);
    assert.ok(labels.includes(Lesson.pages[n-1].split('\n')[0]));
    assert.doesNotMatch(labels.join('')+Lesson.visual(n),/\p{Script=Han}/u);
    assert.ok([...Lesson.visual(n).matchAll(/\[\[P(\d+)\]\]/g)].every(ref=>+ref[1]===n));
  }
  for(const heading of ['Answer key','ANSWER KEY','参考答案']){
    const answer=Deck.answer('Try this\n## '+heading+'\nSolution',{action:'slides',study:'quiz',slideView:view},true);
    assert.match(answer,/<details class="quizKey"><summary>Show answers and explanations<\/summary>.*Solution.*<\/details>/s);
  }
});
