'use strict';
const byId=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
let zh=query.has('lang')?query.get('lang')==='zh-CN':navigator.language.startsWith('zh');
const tr=(z,e)=>zh?z:e;
const config=window.FolioSite||{};
const labels=[...document.querySelectorAll('[data-z]')].map(el=>[el,el.innerHTML]);
const files={
  'main.py':['from checkout import total','','print(total(4))'],
  'checkout.py':['from pricing import ticket_price','','','def total(count):','    price = ticket_price(count)','    return price * count'],
  'pricing.py':['def ticket_price(count):','    if count >= 4:','        return 20','    return 25']
};
let which=query.get('demo')==='project'?'project':'lecture',index=0;
const examples=()=>({
  lecture:[
    [3,0,6,tr('为什么先比较 10？','Why start with 10?'),tr('要找的是 13。数组已从小到大排列，先看中间的 10。左边的数更小，所以连同 10 一起排除，右边只剩三个候选。','We’re looking for 13. In this sorted list, the middle value is 10. Everything to its left is smaller, so we can rule out all four values at once.')],
    [5,4,6,tr('缩小到三个候选','Three possibilities left'),tr('在剩余的 13、18 和 21 中，18 在中间。它比目标大，因此 18 和 21 都可以排除。','The new middle is 18. It’s greater than 13, so we can cross out 18 and everything to its right. Only one number remains.')],
    [4,4,4,tr('第三次就找到了','Found in three comparisons'),tr('目标值 13 在下标 4 的位置。二分查找每次能排除约一半候选，前提是数据已经有序。','The value is 13 at index 4, counting from zero. Binary search works because the list is sorted. Every miss cuts the remaining search space roughly in half.')]
  ],
  project:[
    ['main.py',3,tr('四张票一共多少钱？','How much for four tickets?'),tr('要打印结果，必须先算出 total(4)。函数来自第 1 行引入的 checkout 模块，点击下一步进入它的定义。','Before print can display a result, Python has to evaluate total(4). The import on line 1 tells us where to find that function.')],
    ['checkout.py',5,tr('数量确定了，单价呢？','What’s the unit price?'),tr('count 现在是 4。要算总价，这一行先调用 pricing 模块中的 ticket_price 函数。','The value of count is 4. This line asks ticket_price in the pricing module for the price of one ticket.')],
    ['pricing.py',2,tr('四张刚好达到门槛','Four tickets qualify'),tr('条件包含等号。四张票就能享受每张 20 元的团体价，函数返回 20，最后一行不会执行。','The comparison includes equality. With four tickets, the function returns the group rate of 20 and never reaches the final line.')],
    ['checkout.py',6,tr('返回总价 80','The total is 80'),tr('函数把单价 20 乘以数量 4。回到 main.py 后，print 输出 80。试着把数量改成 3，想想会执行哪一行。','Multiply 20 by 4, then return to main.py to print 80. If you bought three tickets instead, which line in pricing.py would set the price?')]
  ]
});
let decision;
try{decision=localStorage.getItem('folioSiteMetrics');}catch{}
let permission=decision==='yes';
function consent(yes){
  permission=yes;decision=yes?'yes':'no';
  try{localStorage.setItem('folioSiteMetrics',decision);}catch{}
  privacy();
  if(yes)event('view');
}
byId('agree').onclick=()=>consent(true);
byId('decline').onclick=()=>consent(false);
window.addEventListener('storage',e=>{
  if(e.key!=='folioSiteMetrics'&&e.key!==null)return;
  decision=e.newValue;
  permission=decision==='yes';
  privacy();
});
const endpoint=({eu:'https://eu.i.posthog.com/i/v0/e/',us:'https://us.i.posthog.com/i/v0/e/'})[config.region];
function event(key){
  if(!permission||!endpoint||!config.token||!['view','download','lecture','project'].includes(key))return;
  try{
    void fetch(endpoint,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',keepalive:true,
      body:JSON.stringify({api_key:config.token,event:'folio_site_'+key,distinct_id:crypto.randomUUID(),
        properties:{$process_person_profile:false,$geoip_disable:true,$ip:null}})}).catch(()=>{});
  }catch{}
}
function privacy(){
  const box=byId('choice');
  byId('notice').hidden=!config.token||decision==='no'||permission;
  if(!config.token){box.textContent=tr('当前官网未连接统计服务，不发送统计数据。','This site is not connected to analytics. No events are sent.');return;}
  box.innerHTML='<button type="button">'+(permission?tr('关闭网站统计','Turn site analytics off'):tr('同意并开启网站统计','Allow site analytics'))+'</button>';
  box.firstElementChild.onclick=()=>consent(!permission);

}
function draw(){
  const steps=examples()[which],step=steps[index],slides=which==='lecture',paper=byId('paper');
  byId('lecture').setAttribute('aria-pressed',String(slides));
  byId('project').setAttribute('aria-pressed',String(!slides));
  byId('demo').setAttribute('aria-label',tr('互动示例','Interactive demo'));
  paper.className=slides?'':'code';
  if(slides){
    byId('file').textContent=tr('算法导论.pptx   ·   第 2 页','Algorithms.pptx   ·   Slide 2');
    byId('mode').textContent=tr('图解本页','Explain this slide');
    const series=[2,4,7,10,13,18,21].map((n,i)=>{
      const cls=i===step[0]?(n===13?'hit':'pivot'):i<step[1]||i>step[2]?'out':'';
      return '<span class="'+cls+'">'+n+'</span>';
    }).join('');
    paper.innerHTML='<h3>'+tr('二分查找','Binary search')+'</h3><div class="series">'+series+'</div><p>'+tr('目标值 13','Target 13')+' &nbsp; · &nbsp; '+['10 &lt; 13','18 &gt; 13','13 = 13'][index]+'</p>';
  }else{
    byId('file').textContent='tickets  /  '+step[0]+'  ·  L'+step[1];
    byId('mode').textContent=tr('跟随执行','Walkthrough');
    paper.innerHTML=files[step[0]].map((l,i)=>'<div class="'+(i+1===step[1]?'current':'')+'"><b>'+(i+1)+'</b>'+l.replace(/\b(from|import|return|def|if|print)\b/g,'<strong>$1</strong>')+'</div>').join('');
  }
  byId('explain').innerHTML='<h3>'+step.at(-2)+'</h3><p>'+step.at(-1)+'</p>';
  byId('progress').textContent=(index+1)+' / '+steps.length;
  byId('prev').disabled=index===0;
  byId('next').textContent=index===steps.length-1?tr('再看一遍','Replay'):tr('下一步','Next step');
}
function render(){
  document.documentElement.lang=tr('zh-CN','en');
  document.title=tr('Folio · AI 阅读工作台','Folio · AI reading workspace');
  for(const [el,original] of labels)el.innerHTML=zh?el.dataset.z:original;
  byId('lang').textContent=tr('English','简体中文');
  if(config.download){
    byId('download').hidden=false;byId('download').href=config.download;
    byId('availability').textContent=tr('下载 Mac 版后，打开 PPTX 或 PDF，粘贴公开 GitHub 链接，或导入本地源码 ZIP。','Download Folio for Mac to open PPTX, PDF and source ZIP files, or paste a public GitHub repository URL.');
  }
  privacy();draw();
}
function choose(name,scroll){
  index=0;which=name;draw();event(name);
  if(scroll){byId('demo').focus({preventScroll:true});byId('demo').scrollIntoView({block:'center'});}
}
for(const name of ['lecture','project']){
  byId(name).onclick=()=>choose(name,false);
  byId(name==='lecture'?'openLecture':'openProject').onclick=()=>choose(name,true);
}
byId('next').onclick=()=>{index=(index+1)%examples()[which].length;draw();};
byId('prev').onclick=()=>{index=Math.max(0,index-1);draw();};
byId('lang').onclick=()=>{zh=!zh;render();};
byId('download').onclick=()=>event('download');
byId('privacyLink').onclick=()=>{
  byId('privacy').open=true;byId('privacy').scrollIntoView({block:'center'});
  byId('privacy').querySelector('summary').focus({preventScroll:true});
};
byId('saveSkill').onclick=()=>{
  const skill={format:'folio-skill',version:1,name:tr('检查理解','Concept check'),prompt:byId('prompt').textContent};
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(skill,null,2)],{type:'application/json'}));
  link.download=tr('检查理解.folio-skill','Concept-check.folio-skill');document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
};
render();event('view');
if(query.has('demo'))byId('demo').scrollIntoView({block:'center'});
