import {check,FriendlyError,jsonResponse,limited} from './state.mjs';

// Do not fetch arbitrary pasted addresses or follow redirects. Only GitHub's
// public REST endpoints are used. Repositories, documents and code stay inert.
export function parseRepository(s) {
  const m=/^(?:https:\/\/)?github\.com\/([a-z\d](?:[a-z\d-]{0,38}))\/([a-z\d_.-]{1,100})\/?(?:[?#][^\s]*)?$/i.exec(String(s).trim());
  check(m,'请输入公开仓库的首页，例如 https://github.com/owner/repo');
  const repo=m[2].replace(/\.git$/i,'');
  check(repo && !/^\.{1,2}$/.test(repo),'仓库名称无效。');
  return m[1]+'/'+repo;
}

const codeExt=/\.(txt|md|mdx|rst|json|csv|toml|xml|ya?ml|ts|tsx|js|jsx|cjs|mjs|css|html|c|h|cc|cpp|hpp|py|java|kt|swift|go|rs|rb|sql|cs|scala|r|jl|dart|vue|sh|zig|lua|ex|php|svelte|tex)$/i;
export function isSource(path) {
  return typeof path==='string' && path.length>0 && path.length<=256 && !path.split('/').some(part=>
    !part || part.startsWith('.') || part==='node_modules' || /[\x00-\x1f\\]/.test(part)) &&
    !/(?:package-lock\.json|\.min\.(js|css)|credentials\.json|secrets?\.\w+|\.pem)$/i.test(path)
    && (codeExt.test(path)||/(?:^|\/)(?:Makefile|Dockerfile|Readme)$/i.test(path));
}
export function githubClient(http=fetch){
  async function get(path,raw,signal,allowMissing=false) {
    let result;
    try {
      result=await http('https://api.github.com/repos/'+path,{
        redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),
        headers:{Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json','User-Agent':'Folio-Desktop/0.1'}
      });
    } catch(e){if(e instanceof FriendlyError)throw e;throw new FriendlyError('连不上 GitHub。请检查网络和仓库地址，或用文件、文本导入。');}
    if(allowMissing && result.status===404){await result.body?.cancel();return null;}
    check(result.status!==404,'找不到这个公开仓库或文件，请确认地址和访问权限。');
    check(![403,429].includes(result.status),'GitHub 暂时限制了访问次数，请稍后重试或用文件导入。');
    check(result.ok,'GitHub 暂时无法返回内容（HTTP '+result.status+'）。');
    return raw?limited(result,600000):jsonResponse(result,8*1024*1024);
  }
  async function repository(url,signal) {
    const name=parseRepository(url);
    const [tree,readme]=await Promise.all([
      get(name+'/git/trees/HEAD?recursive=1',false,signal),
      get(name+'/readme',true,signal,true)
    ]);
    const paths=tree.tree.filter(t=>t.type==='blob' && t.mode!=='120000' && isSource(t.path) && t.size<=350000)
      .map(t=>t.path).sort((a,b)=>a.split('/').length-b.split('/').length || a.localeCompare(b));
    const files=paths.slice(0,1200);
    const body=(readme||'').trim();
    return {name,files,partial:Boolean(tree.truncated || paths.length>files.length),
      readme:body,outline:files.slice(0,55).join('\n')};
  }
  async function file(url,path,signal){
    const name=parseRepository(url);
    check(isSource(path),'不支持这个文件，请选其他源码或文档。');
    const content=await get(name+'/contents/'+path.split('/').map(encodeURIComponent).join('/'),true,signal);
    check(content.trim()&&!content.includes('\0'),'文件为空或不是可读文本。');
    return {path,content};
  }
  return {repository,file};
}
