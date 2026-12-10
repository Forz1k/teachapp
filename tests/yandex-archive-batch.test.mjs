import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archiveKey} from '../js/public-archive.js';
import {exportSyntheticArchive} from '../tools/candidates/yandex-archive-snapshot.mjs';
import {ydbArchiveBatch,verifyYdbArchiveBatch} from '../tools/candidates/yandex-archive-batch.mjs';

const scope={owner:'synthetic_owner',slug:'synthetic_team'};
const value={id:'synthetic_match',opponent:'Synthetic rival',startedAt:1700000000000,
 setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:17}],notes:'secret'};
const key=archiveKey(value);
const withdrawn={id:'synthetic_other',key:'0001700000000001_synthetic_other'};
const {bytes,manifest}=exportSyntheticArchive({...scope,revision:9,rows:[{key,value}],withdrawn:[withdrawn]});
const batch=()=>ydbArchiveBatch(bytes,manifest,scope);
const readback=received=>verifyYdbArchiveBatch(bytes,manifest,scope,received);

test('the YDB batch separates public score rows and payload-free withdrawal markers',()=>{
 const copies=batch();
 assert.equal(copies.head.revision,9);
 assert.equal(copies.head.visible_count,1);
 assert.equal(copies.head.withdrawn_count,1);
 assert.equal(copies.rows.find(r=>r.withdrawn).payload,null);
 assert.doesNotMatch(JSON.stringify(copies),/secret|notes/);
 assert.equal(readback({...copies,rows:[...copies.rows].reverse()}).verified,true);
});

test('readback rejects missing withdrawals, scope or revision substitution, and changed scores',()=>{
 for(const alter of [
  b=>b.rows.pop(),
  b=>b.rows[0].revision=8,
  b=>b.rows[0].slug='synthetic_other',
  b=>b.rows[0].payload='{}',
  b=>b.head.sha256='bad',
  b=>b.rows[0].privateNote='private'
 ]){
  const copy=batch();
  alter(copy);
  assert.throws(()=>readback(copy),/differs/);
 }
});
