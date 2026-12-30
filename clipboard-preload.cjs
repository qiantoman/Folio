// Sandboxed and isolated from web content. A genuine button press can
// request two built-in commands. Never read the system clipboard or expose IPC.
'use strict';
const {ipcRenderer}=require('electron');
function feedback(code){
  document.dispatchEvent(new CustomEvent('folio:edit-status',{detail:code}));
}
window.addEventListener('click',event=>{
  const button=event.target.closest?.('button[data-clip][data-field]');
  if(!event.isTrusted||!button||button.disabled)return;
  const {clip,field}=button.dataset;
  if(!['copy','paste'].includes(clip)||!['github','typed'].includes(field))return;
  event.preventDefault();event.stopImmediatePropagation();
  const input=document.getElementById(field);
  if(!input||input.disabled||input.readOnly||!input.matches('input,textarea'))return;
  input.focus();
  if(document.activeElement!==input)return;
  if(clip==='copy'&&!input.value){feedback('empty');return;}
  if((clip==='copy'&&input.selectionStart===input.selectionEnd)||(clip==='paste'&&field==='github'))input.select();
  ipcRenderer.invoke('folio:edit-input',clip).then(ok=>{
    if(!ok)feedback(clip);
    else if(clip==='copy')feedback('copied');
  },()=>feedback(clip));
},true);
