import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {githubLimits} from '../lib/github-limits.mjs';
import {parseRepository} from '../lib/sources.mjs';
import {skillSnapshot,publicMessage} from '../lib/state.mjs';

const script=readFileSync(new URL('../client/messages.js',import.meta.url),'utf8');
function load(english=true){
  const scope=vm.createContext({FolioEnglish:english});
  return {...vm.runInContext(script+'\nMessages',scope),scope};
}

test('System messages follow UI language at display time and preserve unrelated content',()=>{
  const {local,scope}=load(false);
  const label='macOS 系统 HTTPS 代理';
  assert.equal(local(label),label);
  scope.FolioEnglish=true;
  assert.equal(local(label),'macOS HTTPS proxy');
  for(const value of ['未知错误','账号不存在。\n原始文件名','toString','__proto__','<pre>请先选择模型。</pre>',
    '换取登录凭证失败（HTTP 403）。任意字符串','本地数据文件无法读取，请先备份 my-project.json。',null,undefined]){
    assert.equal(local(value),value);
  }
  scope.FolioEnglish=false;
  assert.equal(local(label),label);
});

test('Local, model and GitHub errors translate the original backend messages',()=>{
  const {local}=load();
  assert.match(local(publicMessage({name:'TimeoutError'})),/timed out/);
  assert.throws(()=>skillSnapshot({}),error=>local(error.message)==='Invalid skill ID.');
  assert.throws(()=>parseRepository('localhost'),error=>local(error.message).includes('public repository URL'));
  assert.match(local('本地数据文件无法读取，请先备份 skills.json。'),/Back up skills\.json/);
  assert.match(local('模型未能读取课件图片。请切换到支持图片的模型，或减少图片大小和数量。'),/slide images/);
  assert.match(local('ChatGPT 没有完成请求（HTTP 502）。请尝试其他可用模型或缩短输入。'),/HTTP 502/);
  assert.match(local('Ollama 请求失败（HTTP 503）。请刷新本地模型或缩短材料。'),/HTTP 503/);
});

test('GitHub throttling preserves retry times, partial imports and file counts',async()=>{
  const {local}=load();
  const now=Date.UTC(2026,11,30,12,15);
  const limits=githubLimits(()=>now);
  const kept=' 已保留成功读取的文件。';
  await assert.rejects(limits.inspect(new Response('',{status:429,headers:{'retry-after':'120'}})),error=>{
    const msg=local(error.message+kept);
    assert(msg.includes(new Date(now+120000).toLocaleTimeString('zh-CN',{hour12:false})));
    assert.match(msg,/120 s/);
    assert.match(msg,/already loaded/);
    return true;
  });
  await assert.rejects(limits.inspect(new Response('access denied',{status:403})),error=>{
    assert.match(local(error.message+kept),/HTTP 403.*already loaded/);
    return true;
  });
  assert.match(local('1 个文件为空、不可用或不适合自动读取。'),/^1 file was empty/);
  assert.match(local('2 个文件超出本次自动读取上限，可单独打开。'),/^2 files exceeded/);
});

test('Sign-in messages retain the exact status, service code and diagnostic request ID',()=>{
  const {local}=load();
  const msg='换取登录凭证失败（HTTP 403）。服务报告当前地区不受支持。请核对 OpenAI 支持的地区。若判断有误，请联系 OpenAI 支持。';
  assert.match(local(msg),/Token exchange failed \(HTTP 403\).*unsupported region/);
  const suffix=' · HTTP 403 · JSON/error · unsupported_country_region_territory · request_id=req_'+'f'.repeat(32);
  assert.equal(local('Folio 0.5.1 · 换取登录凭证'+suffix),'Folio 0.5.1 · Token exchange'+suffix);
  assert.equal(local('Folio 0.5.1 · 刷新登录凭证 · HTTP 401 · 空响应 · 未识别到错误码'),
    'Folio 0.5.1 · Token refresh · HTTP 401 · Empty response · Unrecognized error code');
});
