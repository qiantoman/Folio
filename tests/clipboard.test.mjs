import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
function fieldHarness(id='github',initial='draft'){
  const handlers={},messages=[],commands=[],events=[];
  const listen=(name,fn)=>{handlers[name]=fn;};
  const document={
    addEventListener:listen,dispatchEvent:e=>handlers[e.type]?.(e),
    getElementById:name=>name===id?input:null,
    execCommand:command=>{commands.push(command);return false;}
  };
  const input={
    id,value:initial,selectionStart:0,selectionEnd:0,isConnected:true,
    addEventListener(type,listener){this[type+'Listener']=listener;},
    removeEventListener(type){delete this[type+'Listener'];},
    matches:selector=>selector==='input,textarea',
    focus(){document.activeElement=this;},
    select(){this.selectionStart=0;this.selectionEnd=this.value.length;},
    setRangeText(text,start,end){this.value=this.value.slice(0,start)+text+this.value.slice(end);},
    dispatchEvent(e){this[e.type+'Listener']?.(e);events.push([e.type,e.bubbles,this.value]);}
  };
  const click=(clip,trusted=true,field=id)=>{
    const button={dataset:{field,clip}};
    return handlers.click({target:{closest:()=>button},isTrusted:trusted,
      preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation(){this.stopped=true;}});
  };
  const clipboard={},context=vm.createContext({document,navigator:{platform:'MacIntel',clipboard},icon:()=>'<svg/>',
    window:{addEventListener:listen},toast:t=>messages.push(t),CustomEvent,Event});
  return {handlers,messages,commands,events,document,input,click,clipboard,context};
}
function browser(...args){
  const h=fieldHarness(...args);
  vm.runInContext(read('client/clipboard.js'),h.context);return h;
}
test('GitHub toolbar pastes a single plain URL, updates application state and refuses invalid or untrusted operations',async()=>{
  const {click,input,clipboard,context,events,messages}=browser('github','https://github.com/example/old');
  assert.match(vm.runInContext("clipTools('github')",context),/粘贴链接/);
  let reads=0;
  clipboard.readText=async()=>{reads++;return ' https://github.com/example/new\n';};
  await click('paste',false);await click('paste',true,'other');assert.equal(reads,0);
  await click('paste');
  assert.equal(input.value,'https://github.com/example/new');
  assert.equal(reads,1);assert.deepEqual(events,[['input',true,input.value]]);
  clipboard.readText=async()=>'https://github.com/a/a\nhttps://github.com/b/b';
  await click('paste');assert.match(messages.at(-1),/一个仓库/);
  assert.equal(input.value,'https://github.com/example/new');
});
test('GitHub copy uses the selection or full address and leaves the input intact',async()=>{
  const url='https://github.com/demo/repo';
  const {click,input,clipboard,events,messages}=browser('github',url);
  input.selectionStart=url.indexOf('demo');input.selectionEnd=url.length;
  let copied='';
  clipboard.writeText=async t=>{copied=t;};
  await click('copy');assert.equal(copied,'demo/repo');
  input.selectionStart=input.selectionEnd=3;
  await click('copy');assert.equal(copied,url);assert.match(messages.at(-1),/已复制/);
  assert.equal(input.value,url);assert.deepEqual(events,[]);
});
test('A removed text input does not have access to clipboard controls',async()=>{
  const {click,input,clipboard,context}=browser('typed','private');
  assert.equal(vm.runInContext("clipTools('typed')",context),'');
  let count=0;
  clipboard.readText=clipboard.writeText=async()=>{count++;return 'replace';};
  await click('copy');await click('paste');
  assert.equal(count,0);assert.equal(input.value,'private');
});
test('Denied clipboard permissions retain keyboard access and do not destroy drafts',async()=>{
  const {click,input,document,clipboard,commands,messages}=browser();
  clipboard.readText=clipboard.writeText=async()=>{throw Error('denied');};
  await click('paste');assert.equal(input.value,'draft');
  assert.equal(document.activeElement,input);assert.match(messages.at(-1),/⌘V/);
  await click('copy');assert.deepEqual(commands,['copy']);assert.match(messages.at(-1),/⌘C/);
  assert.equal(input.selectionEnd,input.value.length);
});
test('Native text insertion and silent execCommand implementations both notify the draft exactly once',async()=>{
  for(const fires of [false,true]){
    const {click,input,document,clipboard,events}=browser('github','');
    document.execCommand=(cmd,_,value)=>{
      assert.equal(cmd,'insertText');input.value=value;
      if(fires)input.dispatchEvent(new Event('input',{bubbles:true}));
      return true;
    };
    clipboard.readText=async()=>'from clipboard';
    await click('paste');
    assert.deepEqual(events,[['input',true,'from clipboard']]);
  }
});
test('Clipboard responses arriving after input edits or a tab change are discarded',async()=>{
  const {click,input,clipboard,events}=browser();
  let resolve;
  clipboard.readText=()=>new Promise(done=>{resolve=done;});
  const paste=click('paste');input.value='new draft';resolve('late');await paste;
  const next=click('paste');input.isConnected=false;resolve('later');await next;
  assert.equal(input.value,'new draft');assert.deepEqual(events,[]);
});
test('Isolated preload delegates only trusted controls and sends no clipboard or field contents',async()=>{
  const {context,click,input,document}=fieldHarness('github','private-text');
  const ipc=[];
  context.require=name=>{assert.equal(name,'electron');return {ipcRenderer:{invoke:async(...args)=>{ipc.push(args);return true;}}};};
  vm.runInContext(read('clipboard-preload.cjs'),context);
  document.getElementById=name=>{assert.equal(name,'github');return input;};
  click('paste',false);click('paste',true,'typed');click('paste',true,'unrelated');click('untrusted');assert.equal(ipc.length,0);
  click('copy');click('paste');assert.equal(document.activeElement,input);
  assert.equal(input.selectionEnd,input.value.length);
  assert.deepEqual(ipc,[['folio:edit-input','copy'],['folio:edit-input','paste']]);
});
function desktop(){
  const calls=[],hooks={};
  const mainFrame={},contents={
    ipc:{handle(name,fn){hooks[name]=fn;}},
    on:(name,fn)=>{hooks[name]=fn;},mainFrame,isDestroyed:()=>false,getURL:()=>'http://127.0.0.1:9123/'
  };
  for(const command of ['paste','copy','selectAll','cut'])contents[command]=()=>calls.push(command);
  const window={isDestroyed:()=>false,isFocused:()=>true,webContents:contents};
  const src=read('desktop.mjs');
  const code=src.slice(src.indexOf('function configureEditing('),src.indexOf('async function checkWindow('));
  vm.runInNewContext(code+"\nconfigureEditing(window,'http://127.0.0.1:9123');",{
    window,URL,process:{platform:'darwin'},
    Menu:{buildFromTemplate:items=>({popup(){hooks.menu=items;}})}
  });
  return {hooks,calls,window,contents,mainFrame};
}
test('macOS native Cmd+C/V/A/X fire once and do not override IME or other key combinations',()=>{
  const {hooks,calls}=desktop();
  let prevented=0;
  const key=(key,extras={})=>hooks['before-input-event']({preventDefault(){prevented++;}},{key,type:'keyDown',meta:true,...extras});
  for(const c of ['c','V','a','x'])key(c);
  key('v',{type:'keyUp'});key('v',{shift:true});key('v',{isComposing:true});key('v',{meta:false});key('e');
  assert.equal(prevented,4);assert.deepEqual(calls,['copy','paste','selectAll','cut']);
  hooks['context-menu']({preventDefault(){}},{isEditable:true,selectionText:'hello',editFlags:{canCopy:true}});
  hooks.menu.find(item=>item.label==='粘贴').click();
  assert.equal(calls.at(-1),'paste');
  hooks['context-menu']({preventDefault(){}},{isEditable:false,selectionText:'code'});
  assert.equal(hooks.menu.length,1);assert.equal(hooks.menu[0].label,'复制');
});
test('Native editing IPC rejects remote pages, secondary frames, unfocused windows and non-edit verbs',()=>{
  const {hooks,calls,contents,window,mainFrame}=desktop();
  const invoke=(verb,overrides={})=>hooks['folio:edit-input']({sender:contents,senderFrame:mainFrame,...overrides},verb);
  assert.equal(invoke('paste'),true);assert.equal(invoke('readText'),false);
  assert.equal(invoke('paste',{senderFrame:{}}),false);
  assert.equal(invoke('paste',{sender:{}}),false);
  window.isFocused=()=>false;assert.equal(invoke('copy'),false);
  window.isFocused=()=>true;contents.getURL=()=>'https://example.com/';assert.equal(invoke('copy'),false);
  assert.deepEqual(calls,['paste']);
});
