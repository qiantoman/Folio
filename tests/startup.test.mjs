import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync,existsSync,copyFileSync} from 'node:fs';
const root=fileURLToPath(new URL('../',import.meta.url));
const run=(exe,args,home)=>spawnSync(exe,args,{cwd:home,env:{...process.env,HOME:home,USERPROFILE:home},timeout:12000,encoding:'utf8'});
function temporary(t){
 const dir=mkdtempSync(join(tmpdir(),'Folio check '));
 t.after(()=>rmSync(dir,{force:true,recursive:true}));
 return dir;
}
test('Self-test runs without opening a browser, logging secrets or touching real profile data',t=>{
 const home=temporary(t);
 const r=run(process.execPath,[join(root,'start.mjs'),'--check'],home);
 assert.equal(r.status,0,r.stderr);
 assert.match(r.stdout,/自检通过/);
 assert.doesNotMatch(r.stdout,/127\.0\.0\.1|http:/);
 assert(!existsSync(join(home,'.folio-workbench')));
});
test('Zsh launcher resolves its own directory and reports incomplete extraction', {skip:!existsSync('/bin/zsh')}, t=>{
 const home=temporary(t);
 const cmd=join(root,'Folio.command');
 const r=run('/bin/zsh',[cmd,'--check'],home);
 assert.equal(r.status,0,r.stderr);
 assert.match(r.stdout,/自检通过/);
 const lone=join(home,'Folio.command');copyFileSync(cmd,lone);
 const err=run('/bin/zsh',[lone,'--check'],home);
 assert.equal(err.status,1);
 assert.match(err.stderr,/start\.mjs/);
});
