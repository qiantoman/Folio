'use strict';
// No clipboard reads at load, on focus or when changing tabs. The Electron
// preload handles trusted button clicks before this browser fallback runs.
function clipTools(field){
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  if(!['github','typed'].includes(field))return '';
  const url=field==='github';
  const button=(action,title,label,svg)=>'<button type="button" class="textbtn" data-clip="'+action+'" data-field="'+field+
    '" title="'+title+'" aria-label="'+title+'">'+svg+label+'</button>';
  const pasteIcon='<svg aria-hidden="true" class="ic" viewBox="0 0 24 24"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M8 12h8m-8 4h6"/></svg>';
  return `<span class="clipTools" role="group" aria-label="${tr('剪贴板','Clipboard')}">`+
    button('paste',url?tr('粘贴仓库地址','Paste repository URL'):tr('粘贴文本','Paste text'),url?tr('粘贴链接','Paste link'):tr('粘贴','Paste'),pasteIcon)+
    button('copy',url?tr('复制仓库地址或选中部分','Copy repository URL or selection'):tr('复制选中部分或全文','Copy selection or all text'),url?tr('复制链接','Copy link'):tr('复制','Copy'),icon('Copy'))+'</span>';
}

(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const mod=()=>/Mac|iPhone|iPad|iPod/.test(navigator.platform||'')?'⌘':'Ctrl + ';
  function feedback(code){
    if(code==='empty')toast(tr('没有可复制的内容。','Nothing to copy.'));
    if(code==='copied')toast(tr('已复制','Copied'));
    if(code==='copy')toast(tr('请按 '+mod()+'C 复制，或使用右键菜单。','Press '+mod()+'C to copy, or right-click and choose Copy.'));
    if(code==='paste')toast(tr('请按 '+mod()+'V 粘贴，或使用右键菜单。','Press '+mod()+'V to paste, or right-click and choose Paste.'));
  }
  document.addEventListener('folio:edit-status',e=>feedback(e.detail));
  // Retain selection when the user clicks a button beside a text field.
  document.addEventListener('mousedown',event=>{
    if(event.button===0&&event.target.closest?.('button[data-clip]'))event.preventDefault();
  });
  document.addEventListener('click',async event=>{
    if(event.defaultPrevented||!event.isTrusted)return;
    const button=event.target.closest?.('button[data-clip][data-field]');
    if(!button||button.disabled)return;
    const {clip,field}=button.dataset;
    if(!['github','typed'].includes(field)||!['paste','copy'].includes(clip))return;
    const input=document.getElementById(field);
    if(!input||input.disabled||input.readOnly||!input.matches('input,textarea'))return;
    input.focus();
    if(document.activeElement!==input)return;
    const before=input.value;
    if(clip==='copy'){
      if(!before){feedback('empty');return;}
      if(input.selectionStart===input.selectionEnd)input.select();
      const text=before.slice(input.selectionStart,input.selectionEnd);
      try{await navigator.clipboard.writeText(text);feedback('copied');}
      catch{
        if(!input.isConnected||document.activeElement!==input)return;
        // Do not copy a new selection while a permission prompt was open.
        if(input.value.slice(input.selectionStart,input.selectionEnd)!==text)return;
        let ok=false;
        try{ok=document.execCommand('copy');}catch{}
        feedback(ok?'copied':'copy');
      }
      return;
    }
    if(field==='github')input.select();
    const start=input.selectionStart,end=input.selectionEnd;
    let text;
    try{text=await navigator.clipboard.readText();}
    catch{if(input.isConnected)feedback('paste');return;}
    // During a browser permission prompt the user may have changed the field,
    // moved their cursor or switched documents. Never paste into a stale target.
    if(!input.isConnected||document.activeElement!==input||input.value!==before||
      input.selectionStart!==start||input.selectionEnd!==end||input.disabled||input.readOnly)return;
    if(field==='github')text=text.trim();
    if(!text){toast(tr('剪贴板里没有文本。','No text on the clipboard.'));return;}
    if(field==='github'&&/[\r\n]/.test(text)){toast(tr('请只粘贴一个仓库地址。','Paste one repository URL at a time.'));return;}
    // insertText preserves native undo. setRangeText is the fallback in browsers
    // without it, with the same input event used by keyboard paste.
    let notified=false;
    const changed=()=>{notified=true;};
    input.addEventListener('input',changed);
    try{document.execCommand('insertText',false,text);}catch{}
    finally{input.removeEventListener('input',changed);}
    if(notified)return;
    if(input.value===before)input.setRangeText(text,start,end,'end');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
})();
