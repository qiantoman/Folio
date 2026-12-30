import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const read=name=>readFileSync(new URL('../client/'+name,import.meta.url),'utf8');
const scripts=['temml.min.js','notes.js','lesson.js','deck.js'].map(read).join('\n');
const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const notes=vm.runInNewContext(scripts+'\nNotes',{esc});
const view={pages:new Map([[2,'A'],[8,'B']])};
const render=value=>notes.render(value,view);

test('Notes render inline and multiline math, page citations and meaningful hierarchy',()=>{
  const html=render(String.raw`## 条件概率
**先验 $P(A)$** [[P2]]
$$
P(A \mid B)=\frac{P(A)P(B\mid A)}
{P(B)}
$$ [[P8]]
### 复习
3. 先看 \(n^2\)
   - 然后看 \[\sqrt{n}\]
4. 结束
> **易错点** 无法确认的来源 [[P3]]`);
  assert.match(html,/<h2>条件概率<\/h2>/);
  assert.match(html,/<strong>先验 <span class="noteInline"><math>.*<\/math><\/span><\/strong>/);
  assert.match(html,/<math display="block">.*<mfrac>.*<\/mfrac>/);
  assert.match(html,/<ol><li value="3">.*<msup>.*<ul><li>.*<msqrt>.*<\/li><\/ul><\/li><li value="4">/);
  assert.match(html,/class="noteCaution".*页码超出选段/);
  assert.equal((html.match(/class="pageRef"/g)||[]).length,2);
  assert.match(html,/data-act="deck-jump" data-id="8"/);
  assert.doesNotMatch(html,/data-id="3"|style=|noteTex/);
});

test('Markdown comparison grids keep pipes in code, TeX and escaped literals in their own cells',()=>{
  const html=render('| 量 | 说明 | 排序 |\n|:---|:---:|---:|\n| $P(A|B)$ | A\\|B | 1 [[P8]] |\n| `A|B` | <img src=x> | 2 |\n结论');
  assert.match(html,/<table><thead><tr><th class="notes-left" scope="col">量/);
  assert.match(html,/class="notes-center">A\|B<\/td>/);
  assert.match(html,/class="notes-right">1 <button class="pageRef"/);
  assert.equal((html.match(/<td /g)||[]).length,6);
  assert.match(html,/<code>A\|B<\/code>/);
  assert.match(html,/&lt;img src=x&gt;/);
  assert.match(html,/<\/table><\/div><p>结论/);
});

test('Code examples, unclosed formatting and plain currency are never treated as live Markdown',()=>{
  const html=render('`**x** = $10 [[P2]]`\n```js\n<script>[[P2]]</script>\n```\n$5 to $20\n**未完成');
  assert.match(html,/<code>\*\*x\*\* = \$10 \[\[P2\]\]<\/code>/);
  assert.match(html,/<pre>&lt;script&gt;\[\[P2\]\]&lt;\/script&gt;<\/pre>/);
  assert.match(html,/<p>\$5 to \$20<\/p><p>\*\*未完成<\/p>/);
  assert.doesNotMatch(html,/<script|<button|<strong|<math/);
});

test('Formula markup never enables active content, styles, URLs or macros',()=>{
  const html=render(String.raw`\[\href{https://example.com/}{Click}\]
$\htmlClass{foo}{x}$
$\includegraphics{https://example.com/foo}$
$\text{</math><script>alert(1)</script>}$
$\color{red}x$
$\def\evil{\evil}\evil$
$\notARealCommand{}$
<img src="https://example.com/">`);
  assert.match(html,/noteTex/);
  assert.match(html,/&lt;script&gt;/);
  assert.doesNotMatch(html,/<(?:img|a|script|style|svg)\b|<[^>]+\s(?:style|src|href|on\w+)=/);
  const repeated=render('$a$ '.repeat(262));
  assert.equal((repeated.match(/<math>/g)||[]).length,250);
  assert.match(repeated,/noteTex/);
});
