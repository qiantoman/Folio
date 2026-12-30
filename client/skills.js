'use strict';

// Skill instructions are plain text. Only the name appears on the workbench.
const Skills=(()=>{
  const nameLimit=24,promptLimit=16000;
  const nameKey=name=>name.normalize('NFKC').toLowerCase();
  let items=[],editing=null,confirming=false,saving=false,using=false;
  const get=id=>items.find(s=>s.id===id);
  function init(skills){
    items=Array.isArray(skills)?skills.filter(s=>typeof s?.id==='string'&&s.id&&typeof s.name==='string'&&typeof s.prompt==='string'):[];
  }
  function toolbar(){
    return `<button class="textbtn skillAdd" data-act="skill-add" aria-haspopup="dialog">${icon('Plus')}添加 Skill</button>`;
  }
  function buttons(disabled=false){
    if(!items.length)return '';
    return `<section class="skillCards" aria-label="我的 Skill">${items.map(s=>{
      const id=esc(s.id),name=esc(s.name),off=disabled?'disabled':'';
      return `<div class="surface skillCard">
        <button class="skillUse" data-act="skill-use" data-id="${id}" title="${name}" ${off}>
          <span class="badge custom">${icon('Sparkles')}</span><bdi>${name}</bdi>
        </button>
        <button class="iconbtn skillEdit" data-act="skill-edit" data-id="${id}" aria-haspopup="dialog"
          aria-label="编辑 ${name}" title="编辑 ${name}" ${off}>${icon('PenLine')}</button>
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
  function open(skill=null){
    editing=skill;confirming=false;panel='skill';
    modal(`<fieldset id="skillEditor" aria-labelledby="skillTitle">
      <div class="sectionhead"><h2 id="skillTitle">${skill?'编辑':'添加'} Skill</h2>
        <button class="iconbtn" data-act="skill-close" aria-label="关闭">${icon('X')}</button>
      </div>
      <div id="skillFields">
        <label for="skillName">按钮名称</label>
        <input id="skillName" placeholder="例如，错题教练" maxlength="${nameLimit}" autocomplete="off" autofocus>
        <div class="skillPromptHead">
          <label for="skillPrompt">Skill 指令</label><span id="skillCount"></span>
        </div>
        <textarea id="skillPrompt" aria-describedby="skillCount skillNote" spellcheck="false" autocomplete="off"
          placeholder="粘贴完整的 SKILL.md 或直接写下指令。&#10;&#10;例如，选出两个最容易混淆的概念，用同一道例题说明区别，再问我一道变式题。"></textarea>
        <p id="skillNote">${preview?'离线预览仅临时保存，刷新页面后会清空。':
          '保存在本机。使用时，指令会和资料一起发送给所选模型。'}Folio 仅读取文字，不运行脚本。</p>
        <div class="actions">
          ${skill?`<button class="textbtn danger" data-act="skill-delete">${icon('Trash2')}删除</button>`:''}
          <button class="secondary" data-act="skill-close">取消</button>
          <button class="primary" id="skillSave" data-act="skill-save">${skill?'保存修改':'保存 Skill'}</button>
        </div>
      </div>
      ${skill?`<div id="skillConfirm" hidden>
        <p>确定删除「<bdi>${esc(skill.name)}</bdi>」？按钮将被移除，已保存的历史记录仍保留原指令。</p>
        <div class="actions">
          <button class="secondary" id="skillKeep" data-act="skill-cancel-delete">取消</button>
          <button class="primary" id="skillRemove" data-act="skill-confirm-delete">确认删除</button>
        </div>
      </div>`:''}
      <div id="skillError" class="hint" role="alert" hidden></div>
    </fieldset>`);
    const name=$('#skillName'),prompt=$('#skillPrompt');
    name.value=skill?.name||'';prompt.value=skill?.prompt||'';
    name.addEventListener('input',()=>error());
    prompt.addEventListener('input',()=>{count();error();});
    count();name.focus();
  }
  // Toggle the two views in place. Cancel and retry both keep the original
  // editing controls, including unsaved text, selection and scroll position.
  function confirmDelete(show){
    if(!editing)return;
    confirming=show;error();
    $('#skillFields').hidden=show;
    $('#skillConfirm').hidden=!show;
    $('#skillTitle').textContent=show?'删除 Skill？':'编辑 Skill';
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
      if(!data.name||data.name.length>nameLimit)return error('请填写 1 到 24 个字符的按钮名称。',name);
      if(/[\x00-\x1f\x7f]/.test(data.name))return error('名称中含有控制字符，请删除后重试。',name);
      if(items.some(s=>s.id!==data.id&&nameKey(s.name)===nameKey(data.name)))return error('已有同名 Skill，请换个名称。',name);
      if(!data.prompt.trim())return error('请填写 Skill 指令。',prompt);
      if(data.prompt.includes('\0'))return error('指令中含有空字符，请粘贴纯文本。',prompt);
      if(data.prompt.length>promptLimit)return error('指令超过 16,000 个字符，请缩短后再保存。',prompt);
    }
    error();
    const form=$('#skillEditor'),button=$(remove?'#skillRemove':'#skillSave'),label=button.textContent;
    saving=true;form.disabled=true;button.textContent=remove?'正在删除…':'正在保存…';
    const action=remove?'skill-delete':'skill-save';
    let updated;
    try{
      updated=preview?temporary(data,remove):(await api(action,data)).skills;
      if(!Array.isArray(updated))throw new Error('未收到更新后的 Skill 列表，请重试。');
    }catch(e){
      error(e.message||'操作失败，请重试。');return;
    }finally{
      saving=false;form.disabled=false;button.textContent=label;
    }
    const selected=data.id||updated.find(s=>!get(s.id))?.id;
    init(updated);close();home();
    const target=remove?null:Array.from(document.querySelectorAll('[data-act="skill-use"]')).find(b=>b.dataset.id===selected);
    (target||$('[data-act="skill-add"]'))?.focus();
    toast(remove?'已删除 Skill':preview?'已临时保存，刷新页面后会清空':'已保存 Skill');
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
    if(act==='skill-add'){
      if(items.length>=30)return toast('最多保存 30 个 Skill，请先删除不用的 Skill。');
      return open();
    }
    if(act!=='skill-edit'&&act!=='skill-use')return;
    const skill=get(id);
    if(!skill)return toast('找不到这个 Skill，请刷新后再试。');
    if(act==='skill-edit')return open(skill);
    using=true;
    try{return await runCustom(skill);}finally{using=false;}
  }
  return {init,get,toolbar,buttons,handle};
})();
