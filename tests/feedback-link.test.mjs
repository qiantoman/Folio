import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=name=>readFileSync(new URL('../client/'+name,import.meta.url),'utf8');

test('Header feedback opens only the public survey without access to Folio or its URL',()=>{
  const header=read('index.html').match(/<header\b[^>]*>[\s\S]*?<\/header>/)?.[0]??'';
  const links=header.match(/<a\b[^>]*\sid="feedbackLink"[^>]*>/g)??[];
  assert.equal(links.length,1);
  const attrs=Object.fromEntries([...links[0].matchAll(/\s([\w-]+)="([^"]*)"/g)].map(([,key,value])=>[key,value]));
  assert.equal(attrs.href,'https://tally.so/r/2jLoxg');
  assert.equal(attrs.target,'_blank');
  assert.match(attrs.rel,/\bnoopener\b/);
  assert.match(attrs.rel,/\bnoreferrer\b/);
  assert.equal(attrs.referrerpolicy,'no-referrer');
  assert.equal(attrs['aria-label'],'意见反馈');
  assert.equal(attrs.title,attrs['aria-label']);
  assert.match(read('main.js'),/['"]#feedbackLink['"],\s*tr\(['"]意见反馈['"],\s*['"]Feedback['"]\)/);
});
