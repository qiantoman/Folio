import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const script=readFileSync(new URL('../client/lesson.js',import.meta.url),'utf8');
const lesson=vm.runInNewContext(script+'\nLesson');

test('The offline lesson has matching transcripts, visual notes and answer references',()=>{
  assert.equal(lesson.pages.length,4);
  for(let n=1;n<=lesson.pages.length;n++){
    const refs=[...lesson.visual(n).matchAll(/\[\[P(\d+)\]\]/g)];
    assert.ok(refs.length);
    assert.ok(refs.every(ref=>+ref[1]===n));
  }
  for(const action of ['summary','review','quiz','explain','translate']){
    const answer=lesson.samples[action];
    for(const [,number] of answer.matchAll(/\[\[P(\d+)\]\]/g))assert.ok(lesson.pages[number-1]);
  }
  assert.match(lesson.samples.summary,/\| 轮次 \|/);
  assert.ok(lesson.samples.summary.includes('\\frac{r-l}{2}'));
  assert.equal(lesson.samples.quiz.split('\n## 参考答案\n').length,2);
});

test('The four 16:9 canvases label the correct slide and keep the worked example in sync',()=>{
  const labels=[];
  const ctx={fillText(text){labels.push(text);},fillRect(){},beginPath(){},roundRect(){},
    fill(){},moveTo(){},lineTo(){},stroke(){},arc(){}};
  const canvas={getContext(name){assert.equal(name,'2d');return ctx;}};
  for(let n=1;n<=lesson.pages.length;n++){
    labels.length=0;
    assert.equal(lesson.draw(canvas,n),canvas);
    assert.equal(canvas.width/canvas.height,16/9);
    assert.ok(labels.includes(lesson.pages[n-1].split('\n')[0]));
    if(n===2)assert.deepEqual(labels.filter(s=>/^13 [>=<]/.test(s)),['13 > 10','13 < 18','13 = 13']);
    if(n===3)assert.ok(labels.includes('left = mid + 1'));
    if(n===4)assert.ok(labels.includes('⌊log₂ n⌋ + 1'));
  }
  assert.throws(()=>lesson.draw(canvas,0),/页码无效/);
  assert.throws(()=>lesson.draw(canvas,5),/页码无效/);
});
