import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {archiveKey} from '../js/public-archive.js';
import {exportSyntheticArchive} from '../tools/candidates/yandex-archive-snapshot.mjs';
import {sqliteArchiveRehearsal} from '../tools/candidates/yandex-archive-transaction.mjs';

const scope={owner:'synthetic_owner',slug:'synthetic_team'};
const value={id:'synthetic_match',opponent:'Synthetic rival',startedAt:1700000000000,
 setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:15}]};
const key=archiveKey(value);
const one=exportSyntheticArchive({...scope,revision:1,rows:[{key,value}],withdrawn:[]});
const two=exportSyntheticArchive({...scope,revision:2,rows:[],withdrawn:[{key,id:value.id}]});
const install=(store,snapshot)=>store.install(snapshot.bytes,snapshot.manifest,scope);

function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'teachapp-archive-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 return join(dir,'archive.sqlite');
}
test('durable archive reads scores, then withdrawal survives reopen with no fallback',t=>{
 const path=fixture(t);
 let store=sqliteArchiveRehearsal(path);
 try{
  assert.equal(install(store,one).applied,true);
  assert.deepEqual(store.read(scope,key),value);
  assert.equal(install(store,two).applied,true);
 }finally{store.close();}
 store=sqliteArchiveRehearsal(path);
 try{
  assert.equal(store.read(scope,key),null);
  assert.equal(install(store,two).applied,false);
  assert.throws(()=>install(store,one));
  assert.equal(store.read(scope,key),null);
 }finally{store.close();}
});

test('failed write rolls back both revision and rows for a second connection',t=>{
 const path=fixture(t), first=sqliteArchiveRehearsal(path), second=sqliteArchiveRehearsal(path);
 const observer=new DatabaseSync(path);
 try{
  install(first,one);
  observer.exec(`CREATE TRIGGER blocked_delete BEFORE DELETE ON public_score
    BEGIN SELECT RAISE(ABORT,'synthetic write failure'); END;`);
  assert.throws(()=>install(first,two),/synthetic write failure/);
  assert.deepEqual(second.read(scope,key),value);
  assert.equal(install(second,one).applied,false);
  observer.exec('DROP TRIGGER blocked_delete;');
  assert.equal(install(second,two).applied,true);
  assert.equal(first.read(scope,key),null);
 }finally{observer.close();second.close();first.close();}
});
