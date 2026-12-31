import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=name=>readFileSync(new URL('../client/'+name,import.meta.url),'utf8');
const view=read('view.css'),code=read('codeview.css');
const block=(css,selector)=>css.split(selector+'{')[1].split('}')[0];
const tokens=css=>Object.fromEntries([...css.matchAll(/--([\w-]+):\s*([^;}]+)/g)].map(m=>[m[1],m[2].trim()]));
const light={...tokens(block(view,':root')),...tokens(block(code,'.folio-code'))};
const dark={...light,...tokens(block(view,':root[data-theme=dark]')),...tokens(block(code,':root[data-theme=dark] .folio-code'))};

// Relative luminance of a solid sRGB token, including theme aliases.
function luminance(palette,name){
  const color=palette[name],alias=color?.match(/^var\(--([\w-]+)\)$/);
  if(alias)return luminance(palette,alias[1]);
  assert.match(color,/^#(?:[\da-f]{3}|[\da-f]{6})$/i,name);
  const hex=color.length===4?color.slice(1).replace(/./g,'$&$&'):color.slice(1);
  const [r,g,b]=hex.match(/../g).map(pair=>parseInt(pair,16)/255)
    .map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
}
function check(palette,foregrounds,backgrounds,min=4.5){
  for(const fg of foregrounds)for(const bg of backgrounds){
    const a=luminance(palette,fg),b=luminance(palette,bg);
    const ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    assert(ratio>=min,fg+' on '+bg+' has contrast '+ratio.toFixed(2)+' < '+min);
  }
}

for(const [name,palette] of Object.entries({light,dark})){
  test(name+' theme keeps small text and highlighted code legible',()=>{
    check(palette,['text','muted','green'],['surface','bg','bed','chip','hover','mint']);
    check(palette,['sub'],['bg','surface','bed','hover']);
    check(palette,['blue'],['sky']);
    check(palette,['orange'],['sun'],3);
    check(palette,['fc-note','fc-key','fc-str','fc-val','fc-fn','fc-type'],['surface','hover','mint']);
  });
}
test('Light controls have visible borders and labels switch in sync with their backgrounds',()=>{
  check(light,['control'],['surface','bed'],3);
  // Color transitions on buttons alone can strand light labels on white
  // when the parent toolbar or a nested caption changes theme immediately.
  for(const selector of ['button','.historyItem']){
    const transition=block(view,selector).match(/(?:^|;)transition:([^;]+)/)?.[1]??'';
    assert.doesNotMatch(transition,/\b(?:all|color|background)\b/);
  }
});
