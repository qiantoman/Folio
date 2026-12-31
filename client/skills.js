'use strict';

// Skill instructions are plain text. Only the name appears on the workbench.
const Skills=(()=>{
  const tr=(zh,en)=>globalThis.FolioEnglish?en:zh;
  const nameLimit=24,promptLimit=16000,maxBytes=64*1024;
  const nameKey=name=>name.normalize('NFKC').toLowerCase();
  const isFile=file=>/\.folio-skill$/i.test(file?.name);
  const full=()=>items.length>=30;
  const fullMessage=()=>tr('最多保存 30 个 Skill，请先删除不用的 Skill。','You can save 30 Skills. Delete one to make room.');
  let items=[],editing=null,confirming=false,saving=false,using=false,reading=false;
  const get=id=>items.find(s=>s.id===id);
  function init(skills){
    items=Array.isArray(skills)?skills.filter(s=>typeof s?.id==='string'&&s.id&&typeof s.name==='string'&&typeof s.prompt==='string'):[];
  }
  function toolbar(){
    const title=tr('导入 .folio-skill 文件，也可直接拖入工作台','Import a .folio-skill file or drop it onto the workspace');
    return `<div class="skillTools">
      <button class="textbtn skillAdd" data-act="skill-add" aria-haspopup="dialog">${icon('Plus')}${tr('添加 Skill','Add Skill')}</button>
      <button class="textbtn skillImport" data-act="skill-import" title="${title}"
        aria-label="${tr('导入 Skill','Import Skill')}">${icon('FileUp')}<span>${tr('导入','Import')}</span></button>
      <input type="file" id="skill-picker" accept=".folio-skill" hidden>
    </div>`;
  }
  function buttons(disabled=false){
    if(!items.length)return '';
    return `<section class="skillCards" aria-label="${tr('我的 Skill','My Skills')}">${items.map(s=>{
      const id=esc(s.id),name=esc(s.name),off=disabled?'disabled':'';
      return `<div class="surface skillCard">
        <button class="skillUse" data-act="skill-use" data-id="${id}" title="${name}" ${off}>
          <span class="badge custom">${icon('Sparkles')}</span><bdi>${name}</bdi>
        </button>
        <button class="iconbtn skillExport" data-act="skill-export" data-id="${id}"
          aria-label="${tr('导出','Export')} ${name}" title="${tr('导出名称和完整指令','Export name and full instructions')}">${icon('FileDown')}</button>
        <button class="iconbtn skillEdit" data-act="skill-edit" data-id="${id}" aria-haspopup="dialog"
          aria-label="${tr('编辑','Edit')} ${name}" title="${tr('编辑','Edit')} ${name}" ${off}>${icon('PenLine')}</button>
      </div>`;
    }).join('')}</section>`;
  }
  function error(message='',field){
    const node=$('#skillError');
    node.textContent=message;node.hidden=!message;
    if(field)field.focus();
    if(message)node.scrollIntoView?.({block:'nearest'});
  }
  function count(){
    const n=$('#skillPrompt').value.length,counter=$('#skillCount');
    counter.textContent=n.toLocaleString('en-US')+' / 16,000';
    counter.classList.toggle('danger',n>promptLimit);
    $('#skillPrompt').setAttribute('aria-invalid',String(n>promptLimit));
  }
  // Prevent invisible control characters from disguising imported instructions.
  const unsafeText=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u;
  function invalidName(name){
    if(typeof name!=='string'||!name.trim()||name.length>nameLimit)
      return tr('请填写 1 到 24 个字符的按钮名称。','Enter a name between 1 and 24 characters.');
    if(unsafeText.test(name)||/[\t\n\r]/.test(name))
      return tr('名称中含有控制字符，请删除后重试。','Remove control characters from the name.');
  }
  function invalidPrompt(prompt){
    if(typeof prompt!=='string'||!prompt.trim())return tr('请填写 Skill 指令。','Enter instructions for this Skill.');
    if(prompt.length>promptLimit)return tr('指令超过 16,000 个字符，请缩短后再保存。','Shorten the instructions to 16,000 characters or fewer.');
    if(unsafeText.test(prompt))return tr('指令中含有无法显示的控制字符，请粘贴纯文本。','Remove control characters from the instructions.');
  }
  function downloadSkill({name,prompt}){
    const problem=invalidName(name)||invalidPrompt(prompt);
    if(problem)return toast(problem);
    // Export the approved fields explicitly, never a local ID or a record snapshot.
    const text=JSON.stringify({format:'folio-skill',version:1,name,prompt},null,2)+'\n';
    const a=document.createElement('a');
    const url=URL.createObjectURL(new Blob([text],{type:'application/octet-stream'}));
    a.href=url;
    a.download='Folio-'+name.replace(/[\\/:*?"<>|]/g,'_')+'.folio-skill';
    document.body.appendChild(a);
    try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);}
  }
  function parseFile(bytes){
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const data=JSON.parse(raw);
    // This is a flat four-field format. Count JSON keys before accepting it,
    // since JSON.parse silently discards shadowed values of duplicate keys.
    const keys=['format','version','name','prompt'];
    if(data?.format!=='folio-skill'||Object.keys(data).length!==keys.length||!keys.every(key=>Object.hasOwn(data,key)))return null;
    const punctuation=raw.replace(/"(?:[^"\\]|\\.)*"/g,'');
    if(punctuation.split(':').length-1!==keys.length)return null;
    return data;
  }
  async function importFile(file){
    if(!file||reading||saving||using||dialog.open||busy||controller)return;
    if(full())return toast(fullMessage());
    if(!isFile(file)||!['','application/octet-stream','application/json','text/plain'].includes((file.type||'').split(';')[0]))
      return showError(tr('请选择 .folio-skill 纯文本文件。','Choose a .folio-skill text file.'));
    if(file.size>maxBytes)return showError(tr('Skill 文件不能超过 64 KiB。','Skill files cannot exceed 64 KiB.'));
    let data;
    reading=true;
    try{data=parseFile(await file.arrayBuffer());}
    catch{/* Do not echo private file content in an error. */}
    finally{reading=false;}
    if(dialog.open||busy||controller)return;
    if(!data)return showError(tr('文件无效，请从 Folio 重新导出 .folio-skill 文件。','Invalid file. Export a fresh .folio-skill from Folio.'));
    if(data.version!==1)return showError(tr('不支持此 Skill 文件版本。','Unsupported Skill file version.'));
    const problem=invalidName(data.name)||invalidPrompt(data.prompt);
    if(problem)return showError(problem);
    if(page==='home')showError('');
    open(null,{name:data.name.trim(),prompt:data.prompt});
  }
  function open(skill=null,imported=null){
    editing=skill;confirming=false;panel='skill';
    const title=imported?tr('检查并导入 Skill','Review Skill'):skill?tr('编辑 Skill','Edit Skill'):tr('添加 Skill','Add Skill');
    const saveLabel=imported?tr('保存为新 Skill','Save as new Skill'):skill?tr('保存修改','Save changes'):tr('保存 Skill','Save Skill');
    modal(`<fieldset id="skillEditor" aria-labelledby="skillTitle">
      <div class="sectionhead"><h2 id="skillTitle">${title}</h2>
        <button class="iconbtn" data-act="skill-close" aria-label="${tr('关闭','Close')}">${icon('X')}</button>
      </div>
      <div id="skillFields">
        ${imported?`<p class="skillWarning">${tr('分享的指令可能诱导模型泄露资料。请先读完并修改不可信的内容。保存不会运行指令。','Shared instructions can ask the model to expose your data. Review and edit them before saving. Saving never runs a Skill.')}</p>`:''}
        <label for="skillName">${tr('按钮名称','Button name')}</label>
        <input id="skillName" placeholder="${tr('例如，错题教练','For example, Study coach')}" maxlength="${nameLimit}" autocomplete="off" autofocus>
        <div class="skillPromptHead">
          <label for="skillPrompt">${tr('Skill 指令','Instructions')}</label><span id="skillCount"></span>
        </div>
        <textarea id="skillPrompt" aria-describedby="skillCount skillNote" spellcheck="false" autocomplete="off"
          placeholder="${tr('粘贴完整的 SKILL.md 或直接写下指令。&#10;&#10;例如，选出两个最容易混淆的概念，用同一道例题说明区别，再问我一道变式题。','Paste your SKILL.md or write instructions.&#10;&#10;For example, pick two concepts that are easy to confuse. Use one example to show how they differ, then quiz me on a new case.')}"></textarea>
        <p id="skillNote">${preview?tr('离线预览仅临时保存，刷新页面后会清空。','Offline previews keep Skills until you refresh.'):
          tr('保存在本机。使用时，指令会和资料一起发送给所选模型。','Saved on this device. When you use a Skill, its instructions and your material go to your selected model.')}${tr('Folio 仅读取文字，不运行脚本。',' Folio reads text only. It never runs scripts.')}</p>
        <div class="actions">
          ${skill?`<button class="textbtn danger" data-act="skill-delete">${icon('Trash2')}${tr('删除','Delete')}</button>`:''}
          <button class="secondary" data-act="skill-close">${tr('取消','Cancel')}</button>
          <button class="primary" id="skillSave" data-act="skill-save">${saveLabel}</button>
        </div>
      </div>
      ${skill?`<div id="skillConfirm" hidden>
        <p>${tr('确定删除「','Delete “')}<bdi>${esc(skill.name)}</bdi>${tr('」？按钮将被移除，已保存的历史记录仍保留原指令。','”? Your history keeps the original instructions.')}</p>
        <div class="actions">
          <button class="secondary" id="skillKeep" data-act="skill-cancel-delete">${tr('取消','Cancel')}</button>
          <button class="primary" id="skillRemove" data-act="skill-confirm-delete">${tr('确认删除','Delete Skill')}</button>
        </div>
      </div>`:''}
      <div id="skillError" class="hint" role="alert" hidden></div>
    </fieldset>`);
    const name=$('#skillName'),prompt=$('#skillPrompt');
    const initial=imported||skill;
    name.value=initial?.name||'';prompt.value=initial?.prompt||'';
    name.addEventListener('input',()=>error());
    prompt.addEventListener('input',()=>{count();error();});
    count();name.focus();
    if(imported&&items.some(s=>nameKey(s.name)===nameKey(imported.name)))
      error(tr('已有同名 Skill，请换个名称。','A Skill already uses that name. Choose another.'),name);
  }
  // Toggle the two views in place. Cancel and retry both keep the original
  // editing controls, including unsaved text, selection and scroll position.
  function confirmDelete(show){
    if(!editing)return;
    confirming=show;error();
    $('#skillFields').hidden=show;
    $('#skillConfirm').hidden=!show;
    $('#skillTitle').textContent=show?tr('删除 Skill？','Delete Skill?'):tr('编辑 Skill','Edit Skill');
    $(show?'#skillKeep':'[data-act="skill-delete"]').focus();
  }
  function close(){
    editing=null;confirming=false;dismiss();
  }
  function temporary(data,remove){
    if(remove)return items.filter(s=>s.id!==data.id);
    if(data.id)return items.map(s=>s.id===data.id?data:s);
    return [...items,{...data,id:crypto.randomUUID()}];
  }
  async function save(remove){
    if(panel!=='skill'||saving||remove!==confirming||(remove&&!editing))return;
    const data=editing?{id:editing.id}:{};
    if(!remove){
      const name=$('#skillName'),prompt=$('#skillPrompt');
      data.name=name.value.trim();data.prompt=prompt.value;
      const nameError=invalidName(data.name),promptError=invalidPrompt(data.prompt);
      if(nameError)return error(nameError,name);
      if(items.some(s=>s.id!==data.id&&nameKey(s.name)===nameKey(data.name)))return error(tr('已有同名 Skill，请换个名称。','A Skill already uses that name. Choose another.'),name);
      if(promptError)return error(promptError,prompt);
    }
    error();
    const form=$('#skillEditor'),button=$(remove?'#skillRemove':'#skillSave'),label=button.textContent;
    saving=true;form.disabled=true;button.textContent=remove?tr('正在删除…','Deleting…'):tr('正在保存…','Saving…');
    const action=remove?'skill-delete':'skill-save';
    let updated;
    try{
      updated=preview?temporary(data,remove):(await api(action,data)).skills;
      if(!Array.isArray(updated))throw new Error(tr('未收到更新后的 Skill 列表，请重试。','Could not refresh your Skills. Try again.'));
    }catch(e){
      const message=typeof Messages==='undefined'?e.message:Messages.local(e.message);
      error(message||tr('操作失败，请重试。','Something went wrong. Try again.'));return;
    }finally{
      saving=false;form.disabled=false;button.textContent=label;
    }
    const selected=data.id||updated.find(s=>!get(s.id))?.id;
    init(updated);close();if(page==='home')home();
    const target=remove?null:Array.from(document.querySelectorAll('[data-act="skill-use"]')).find(b=>b.dataset.id===selected);
    (target||$('[data-act="skill-add"]'))?.focus();
    toast(remove?tr('已删除 Skill','Skill deleted'):preview?tr('已临时保存，刷新页面后会清空','Saved until you refresh this page'):tr('已保存 Skill','Skill saved'));
  }
  async function handle(act,id){
    if(saving||using)return;
    if(panel==='skill'){
      switch(act){
        case 'close':case 'skill-close':return confirming?confirmDelete(false):close();
        case 'skill-delete':return confirmDelete(true);
        case 'skill-cancel-delete':return confirmDelete(false);
        case 'skill-confirm-delete':return save(true);
        case 'skill-save':return save(false);
      }
      return;
    }
    if(act==='skill-add'||act==='skill-import'){
      if(full())return toast(fullMessage());
      if(act==='skill-import')return $('#skill-picker').click();
      return open();
    }
    if(!['skill-edit','skill-use','skill-export'].includes(act))return;
    const skill=get(id);
    if(!skill)return toast(tr('找不到这个 Skill，请刷新后再试。','Skill not found. Refresh the page and try again.'));
    if(act==='skill-export')return downloadSkill(skill);
    if(act==='skill-edit')return open(skill);
    using=true;
    try{return await runCustom(skill);}finally{using=false;}
  }
  return {init,get,toolbar,buttons,handle,isFile,importFile};
})();
