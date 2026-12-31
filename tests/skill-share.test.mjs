import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';

const source=readFileSync(new URL('../client/skills.js',import.meta.url),'utf8');
const skill={format:'folio-skill',version:1,name:'笔记 / Notes',prompt:'讲解 🧑‍🏫\nKeep {"x": 1} and "quotes".\t</textarea><script>bad()</script>'};
const file=(obj,name='lesson.folio-skill',type='')=>new File([JSON.stringify(obj)],name,{type});

function workshop({english=false,preview=false}={}){
  const elements=new Map(),requests=[],downloads=[],errors=[];
  function get(id){
    if(!elements.has(id))elements.set(id,{focus(){},addEventListener(){},setAttribute(){},classList:{toggle(){}}});
    return elements.get(id);
  }
  const dialog={open:false};
  let blob;
  const context=vm.createContext({
    dialog,panel:'',busy:false,controller:null,preview,page:'home',FolioEnglish:english,
    $:get,icon:()=>'',esc:s=>s.replaceAll('<','&lt;'),crypto:{randomUUID},Blob,TextDecoder,
    URL:{createObjectURL(value){blob=value;return 'blob:mock';},revokeObjectURL(){}},setTimeout:f=>f(),
    document:{body:{appendChild(){}},querySelectorAll:()=>[],
      createElement:()=>({click(){downloads.push({blob,filename:this.download});},remove(){}})},
    modal(html){dialog.open=true;dialog.html=html;},
    dismiss(){context.panel='';dialog.open=false;dialog.html='';},
    home(){},showError:message=>errors.push(message),toast:message=>errors.push(message),
    api:async(action,data)=>{
      requests.push([action,{...data}]);
      return {skills:[{id:'fresh',...data}]};
    },
    runCustom(){assert.fail('Import must not execute instructions');}
  });
  return {skills:vm.runInContext(source+'\nSkills',context),downloads,requests,errors,dialog,get};
}

test('A .folio-skill round trip includes just the two text fields and format/version',async()=>{
  const {skills,downloads,requests,dialog,get}=workshop();
  skills.init([{...skill,id:'private',account:'private-email',history:['private-document']},
    {id:'other',name:'other',prompt:'unrelated'}]);
  await skills.handle('skill-export','private');
  assert.equal(downloads.length,1);
  const {blob,filename}=downloads[0];
  assert.match(filename,/^[^\\/:*?"<>|]+\.folio-skill$/);
  assert.deepEqual(JSON.parse(await blob.text()),skill);
  skills.init([]);
  await skills.importFile(new File([blob],filename,{type:blob.type}));
  assert.match(dialog.html,/保存为新 Skill/);
  assert.doesNotMatch(dialog.html,/<script>/);
  assert.equal(get('#skillName').value,skill.name);
  assert.equal(get('#skillPrompt').value,skill.prompt);
  assert.deepEqual(requests,[]);
  await skills.handle('skill-close');
  assert.equal(dialog.open,false);
  assert.deepEqual(requests,[]);
  await skills.importFile(file(skill));
  get('#skillPrompt').value='Changed after review';
  await skills.handle('skill-save');
  assert.deepEqual(requests,[['skill-save',{name:skill.name,prompt:'Changed after review'}]]);
});

test('Conflicting names require an explicit rename and preview imports remain in memory',async()=>{
  const {skills,requests,get,dialog}=workshop({preview:true,english:true});
  skills.init([{id:'saved',name:'NOTES',prompt:'keep this'}]);
  await skills.importFile(file({...skill,name:'Ｎｏｔｅｓ'},'a.FOLIO-SKILL','text/plain'));
  assert.match(dialog.html,/Review Skill/);
  await skills.handle('skill-save');
  assert.equal(dialog.open,true);
  assert.match(get('#skillError').textContent,/another/);
  get('#skillName').value='<svg> revised';
  await skills.handle('skill-save');
  assert.equal(dialog.open,false);
  assert.equal(skills.get('saved').prompt,'keep this');
  assert.equal((skills.buttons().match(/data-act="skill-export"/g)||[]).length,2);
  assert.match(skills.buttons(),/&lt;svg>/);
  assert.doesNotMatch(skills.buttons(),/<svg>|<script>/);
  assert.deepEqual(requests,[]);
});

test('Unknown fields, duplicate keys, bad text, oversized files and alternate formats are rejected before review',async()=>{
  const {skills,errors,requests,dialog}=workshop();
  const files=[...[
    {},null,[],{...skill,version:2},{...skill,version:'1'},{...skill,format:'other'},{...skill,id:'target'},
    {...skill,exec:'never'},{...skill,name:'a'.repeat(25)},{...skill,name:'a\nb'},{...skill,name:4},
    {...skill,prompt:' '},{...skill,prompt:'a'.repeat(16001)},{...skill,prompt:'x\u0000'},{...skill,prompt:'\ud800'},
    {...skill,prompt:'\u202ehidden'},{...skill,prompt:['string']}
  ].map(value=>file(value)),file(skill,'other.json'),file(skill,'skill.folio-skill','text/html'),
  new File(['{','"prompt":"hidden",',JSON.stringify(skill).slice(1)],'a.folio-skill'),
  new File([Uint8Array.of(0xff,0xfe)],'a.folio-skill'),new File(['<html>private instruction</html>'],'a.folio-skill')];
  let reads=0;
  const unreadable={name:'x.folio-skill',size:8,arrayBuffer(){reads++;throw Error('private instruction');}};
  files.push(unreadable,{...unreadable,size:65537});
  for(const sample of files){
    await skills.importFile(sample);
    assert.equal(dialog.open,false);
    assert.doesNotMatch(errors.pop(),/private instruction/);
  }
  skills.init(Array.from({length:30},(_,i)=>({id:String(i),name:'n'+i,prompt:'prompt'})));
  await skills.importFile(unreadable);
  assert.match(errors.pop(),/30/);
  assert.equal(reads,1);
  assert.deepEqual(requests,[]);
});
