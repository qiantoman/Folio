import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepare,manualPrompt} from '../lib/actions.mjs';
import {dataStore,historyStore} from '../lib/state.mjs';

const snapshot={folioRepo:1,mode:'route',partial:true,parts:[
  {path:'src/service.py',total:289,start:220,text:'def run(value):\n    return value * 2'}]};
const request={kind:'github',action:'route',title:'demo/test',provider:'chatgpt',model:'model',
  language:'简体中文',source:JSON.stringify(snapshot)};
test('Only an opt-in route request gets the JSON chapter contract and absolute source ranges',()=>{
  const job=prepare(request);
  assert.match(job.rules,/"steps":/);
  assert.match(job.rules,/仅输出指定的 JSON/);
  assert.doesNotMatch(job.rules,/使用清晰的 Markdown|\[\[F1/);
  assert.match(job.messages[0].content,/F1 "src\/service.py".*220–221.*\n220 \| def run/);
  assert.match(manualPrompt(request),/221 \|     return value/);
  for(const variant of [
    {kind:'text'}, {action:'explain'}, {action:'map'}, {source:'# readme'},
    {source:JSON.stringify({...snapshot,mode:'file'})}
  ])assert.throws(()=>prepare({...request,...variant}));
  const ordinary=prepare({...request,action:'explain',source:JSON.stringify({...snapshot,mode:'project'})});
  assert.match(ordinary.rules,/跨文件/);
  assert.doesNotMatch(ordinary.rules,/"steps":/);
});

test('Chapter progress belongs only to one reading history record and cannot replace source or answers',t=>{
  const dir=mkdtempSync(join(tmpdir(),'folio-study-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const store=historyStore(dataStore(dir));
  const id=store.save(prepare(request),'model text');
  const second=store.save(prepare(request),'other route');
  const ordinary=store.save(prepare({...request,kind:'text',action:'explain',source:'original'}),'plain text');
  const original=store.get(id);
  store.progress(id,2,[0,0,1]);
  assert.deepEqual(store.get(id),{...original,progress:{index:2,done:[0,1]}});
  assert.equal(store.get(second).progress,undefined);
  for(const [record,i,done] of [[ordinary,1,[]],[id,-1,[]],[id,12,[]],[id,0,['x']],[id,0,[999]],[id,1,null]]){
    assert.throws(()=>store.progress(record,i,done));
  }
  store.remove(id);
  assert.throws(()=>store.progress(id,1,[0]));
  assert.equal(store.list().length,2);
});
