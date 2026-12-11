import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {exportSyntheticArchive} from '../tools/candidates/yandex-archive-snapshot.mjs';
import {sqliteArchiveRehearsal} from '../tools/candidates/yandex-archive-transaction.mjs';
import {planSyntheticArchiveReplay,verifySyntheticRollbackReadback} from '../tools/candidates/yandex-archive-rollback.mjs';

const scope={owner:'synthetic_owner',slug:'synthetic_team'};
const snap=(revision,s=scope)=>exportSyntheticArchive({...s,revision,rows:[],withdrawn:[]});
const write=(store,s,spec=scope)=>store.install(s.bytes,s.manifest,spec);
function opened(t){
 const dir=mkdtempSync(join(tmpdir(),'teachapp-freeze-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'archive.sqlite');
 const open=()=>sqliteArchiveRehearsal(file);
 return {file,open};
}

test('freeze rejects an old checkpoint and persists across independent writers and reopen',t=>{
 const {open}=opened(t),a=open(),b=open();
 const one=snap(1),two=snap(2),three=snap(3);
 let fence;
 try{
  write(a,one);
  write(b,two);
  assert.throws(()=>a.freeze(scope,one.manifest),/changed/);
  fence=a.freeze(scope,two.manifest);
  assert.throws(()=>write(b,three),/frozen/);
  assert.deepEqual(b.freeze(scope,two.manifest),fence);
  const other={...scope,slug:'synthetic_other'};
  assert.equal(write(b,snap(1,other),other).applied,true);
 }finally{b.close();a.close();}
 const reopened=open();
 try{
  assert.deepEqual(reopened.freeze(scope,two.manifest),fence);
  assert.throws(()=>write(reopened,three),/frozen/);
  const planned=planSyntheticArchiveReplay(one,[{from:one.manifest,snapshot:two}],fence,scope);
  assert.deepEqual(planned,two);
  assert.equal(verifySyntheticRollbackReadback(two,fence,scope).verified,true);
 }finally{reopened.close();}
});

test('tampered stored score cannot create a freeze fence',t=>{
 const {file,open}=opened(t),a=open(),db=new DatabaseSync(file);
 try{
  const one=snap(1);
  write(a,one);
  db.prepare('UPDATE checkpoint SET withdrawn=?').run(JSON.stringify([
   {id:'synthetic_ghost',key:'0001700000000000_synthetic_ghost'}
  ]));
  assert.throws(()=>a.freeze(scope,one.manifest),/content differs/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM frozen_archive').get().n,0);
 }finally{db.close();a.close();}
});
