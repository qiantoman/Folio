import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';

const read=name=>readFileSync(new URL('../website/'+name,import.meta.url),'utf8');
const exampleToken='phc_'+'test'.repeat(7);
test('public build contains only the demo and accepts only public configuration',t=>{
  const dir=mkdtempSync(join(tmpdir(),'folio-site-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const build=vars=>spawnSync(process.execPath,['build/site.mjs',dir],{
    cwd:new URL('../',import.meta.url),env:{FOLIO_POSTHOG_PROJECT_TOKEN:exampleToken,
      FOLIO_POSTHOG_REGION:'eu',POSTHOG_PERSONAL_API_KEY:'phx_private',...vars}});
  for(const vars of [{FOLIO_POSTHOG_PROJECT_TOKEN:'phx_'+'x'.repeat(40)},
      {FOLIO_POSTHOG_REGION:'bad'},{FOLIO_PUBLIC_MAC_DOWNLOAD:'https://example.org/'}])
    assert.notEqual(build(vars).status,0);
  assert.equal(build({}).status,0);
  assert.deepEqual(readdirSync(dir).sort(),['config.js','index.html','mark.svg','site.css','site.js']);
  const config=readFileSync(join(dir,'config.js'),'utf8');
  assert.ok(config.includes(exampleToken));assert.ok(!config.includes('phx_private'));
  assert.match(read('index.html'),/id="download" hidden/);
});
function site(token=''){
  const page=read('index.html'),ids=new Map(),sent=[],handlers={},storage=new Map();
  for(const [,id] of page.matchAll(/\bid="([^"]+)"/g))ids.set(id,{firstElementChild:{},setAttribute(){},focus(){},scrollIntoView(){}});
  const el=id=>ids.get(id);
  let skill;
  const prompt=/<p id="prompt" data-z="([^"]+)">([^<]+)<\/p>/.exec(page);
  Object.assign(el('prompt'),{innerHTML:prompt[2],dataset:{z:prompt[1]}});
  Object.defineProperty(el('prompt'),'textContent',{get(){return this.innerHTML;}});
  vm.runInNewContext(read('site.js'),{
    window:{FolioSite:{region:'us',token},addEventListener:(key,fn)=>handlers[key]=fn},
    location:{search:'?lang=en&demo=project&private=query'},navigator:{language:'en'},URLSearchParams,
    document:{documentElement:{},getElementById:el,querySelectorAll:()=>[el('prompt')],createElement:()=>({click(){},remove(){}}),body:{append(){}}},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    URL:{createObjectURL:blob=>{skill=blob;return 'blob:test';}},Blob,setTimeout(){},crypto,
    fetch:async(url,options)=>{sent.push({url,options,data:JSON.parse(options.body)});}
  });
  return {el,sent,handlers,getSkill:async()=>JSON.parse(await skill.text())};
}
test('site preserves code step on translation and exports a plain skill in both languages',async()=>{
  const {el,sent,getSkill}=site();
  assert.ok(el('notice').hidden);
  el('next').onclick();assert.match(el('file').textContent,/checkout\.py.*L5/);
  for(const name of ['Concept check','检查理解']){
    el('saveSkill').onclick();const s=await getSkill();
    assert.deepEqual(s,{format:'folio-skill',version:1,name,prompt:el('prompt').textContent});
    assert.ok(s.prompt.length>20);el('lang').onclick();
  }
  assert.equal(el('progress').textContent,'2 / 4');
  el('openLecture').onclick();el('next').onclick();el('next').onclick();
  assert.match(el('paper').innerHTML,/hit">13/);
  assert.equal(sent.length,0);
});
test('site analytics requires opt-in, strips URL and follows opt-out across tabs',()=>{
  const {el,sent,handlers}=site(exampleToken);
  assert.equal(el('notice').hidden,false);
  el('project').onclick();el('decline').onclick();el('lecture').onclick();
  assert.equal(sent.length,0);assert.equal(el('notice').hidden,true);
  el('choice').firstElementChild.onclick();el('project').onclick();
  assert.deepEqual(sent.map(item=>item.data.event),['folio_site_view','folio_site_project']);
  assert.notEqual(sent[0].data.distinct_id,sent[1].data.distinct_id);
  for(const {options,data} of sent){
    assert.doesNotMatch(options.body,/private|query|checkout/);assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.credentials,'omit');assert.equal(data.properties.$process_person_profile,false);
  }
  handlers.storage({key:'folioSiteMetrics',newValue:'no'});el('download').onclick();
  assert.equal(sent.length,2);
});
