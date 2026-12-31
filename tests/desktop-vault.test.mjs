import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {start} from '../lib/app.mjs';
import {accountStore,dataStore} from '../lib/state.mjs';

// A reversible stand-in to exercise the interface. Production uses Electron safeStorage.
const adapter={encrypt:s=>Buffer.from(s).toString('base64'),decrypt:s=>Buffer.from(s,'base64').toString()};
function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'folio-vault-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const store=dataStore(dir);
 const value={host:'test-host',profiles:[{access:'placeholder-only'}]};
 store.write('accounts',value);
 return {dir,store,value,raw:()=>readFileSync(join(dir,'accounts.json'),'utf8')};
}
test('Migrating account records seals them and a later browser launch cannot overwrite them',t=>{
 const {store,value,raw}=setup(t);
 const vault=accountStore(store,adapter);
 assert.deepEqual(vault.read('accounts'),value);
 assert.doesNotMatch(raw(),/placeholder-only|profiles/);
 const sealed=raw(), web=accountStore(store);
 assert.equal(web.read('accounts'),null);
 web.write('accounts',{profiles:[]});
 assert.equal(raw(),sealed);
 assert.deepEqual(accountStore(store,adapter).read('accounts'),value);
 vault.write('accounts',{host:'test-host',profiles:[]});
 assert.deepEqual(accountStore(store,adapter).read('accounts').profiles,[]);
});
test('Keychain failures preserve original data and release the startup lock',async t=>{
 const {dir,raw,store}=setup(t);
 const blocked={encrypt(){throw Error('blocked')},decrypt(){throw Error('blocked')}};
 const plain=raw();
 await assert.rejects(start({dir,credentialProtection:blocked}));
 assert.equal(raw(),plain);
 assert.equal(existsSync(join(dir,'running.lock')),false);
 accountStore(store,adapter);
 const sealed=raw();
 await assert.rejects(start({dir,credentialProtection:blocked}),/无法解锁/);
 assert.equal(raw(),sealed);
 assert.equal(existsSync(join(dir,'running.lock')),false);
});
