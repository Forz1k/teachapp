import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archiveKey} from '../js/public-archive.js';
import {exportSyntheticArchive,verifySyntheticArchive,stageSyntheticArchive} from '../tools/candidates/yandex-archive-snapshot.mjs';

const scope={owner:'synthetic_owner',slug:'synthetic_team'};
const row=(suffix,n)=>{const value={id:'synthetic_'+suffix,opponent:'Synthetic rival',startedAt:1700000000000+n,
 setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:15,privateNotes:'secret'}], privateRoster:['private']};
 return {key:archiveKey(value),value};};
const a=row('a',0),b=row('b',1),c=row('c',2);
const payload={...scope,revision:7,rows:[b,a],withdrawn:[{key:c.key,id:c.value.id}]};

test('manifest is reproducible and contains only public scores and withdrawals',()=>{
 const first=exportSyntheticArchive(payload);
 assert.deepEqual(first,exportSyntheticArchive({...payload,rows:[a,b]}));
 const snapshot=verifySyntheticArchive(first.bytes,first.manifest,scope);
 assert.deepEqual(snapshot.rows.map(x=>x.key),[a.key,b.key]);
 assert.deepEqual(snapshot.withdrawn,[{key:c.key,id:c.value.id}]);
 assert.doesNotMatch(first.bytes,/secret|private|Roster|Notes/);
 assert.equal(first.manifest.visible,2);
 assert.equal(first.manifest.withdrawn,1);
});

test('tampering, foreign scope, invalid paths and visible/withdrawn conflicts fail closed',()=>{
 const {bytes,manifest}=exportSyntheticArchive(payload);
 assert.throws(()=>verifySyntheticArchive(bytes+' ',manifest,scope));
 assert.throws(()=>verifySyntheticArchive(bytes,{...manifest,visible:99},scope));
 assert.throws(()=>verifySyntheticArchive(bytes,manifest,{...scope,owner:'synthetic_other'}));
 assert.throws(()=>exportSyntheticArchive({...payload,rows:[a,b,c]}));
 assert.throws(()=>exportSyntheticArchive({...payload,rows:[{...a,key:'bad'}]}));
 assert.throws(()=>exportSyntheticArchive({...payload,slug:'real_portal'}));
});

test('restore stops stale and same-revision divergent copies, retries are idempotent',()=>{
 const next=exportSyntheticArchive(payload);
 const first=stageSyntheticArchive(null,next.bytes,next.manifest,scope);
 assert.equal(first.applied,true);
 assert.equal(stageSyntheticArchive(first.archive,next.bytes,next.manifest,scope).applied,false);
 const stale=exportSyntheticArchive({...payload,revision:6,rows:[a,b,c],withdrawn:[]});
 assert.throws(()=>stageSyntheticArchive(first.archive,stale.bytes,stale.manifest,scope));
 const divergent=exportSyntheticArchive({...payload,rows:[a]});
 assert.throws(()=>stageSyntheticArchive(first.archive,divergent.bytes,divergent.manifest,scope));
 assert.deepEqual(first.archive.withdrawn,[{key:c.key,id:c.value.id}]);
});

test('even a newer copy cannot resurrect a withdrawn match',()=>{
 const old=exportSyntheticArchive(payload);
 const first=stageSyntheticArchive(null,old.bytes,old.manifest,scope);
 const newer=exportSyntheticArchive({...payload,revision:8,withdrawn:[],rows:[a,b,c]});
 assert.throws(()=>stageSyntheticArchive(first.archive,newer.bytes,newer.manifest,scope),/withdrawal/);
});
