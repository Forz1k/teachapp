import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archiveKey} from '../js/public-archive.js';
import {ydbArchiveBatch} from '../tools/candidates/yandex-archive-batch.mjs';
import {archiveQueries} from '../tools/candidates/yandex-archive-ydb-plan.mjs';
import {exportSyntheticArchive} from '../tools/candidates/yandex-archive-snapshot.mjs';
import {readActiveYdbArchive} from '../tools/candidates/yandex-archive-ydb-reader.mjs';

const scope={owner:'synthetic_owner',slug:'synthetic_team'};
const value={id:'synthetic_match',opponent:'Synthetic rival',startedAt:1700000000000,
 setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:17}]};
const key=archiveKey(value);
const v1=exportSyntheticArchive({...scope,revision:1,rows:[{key,value}],withdrawn:[]});
const v2=exportSyntheticArchive({...scope,revision:2,rows:[],withdrawn:[{key,id:value.id}]});
const generation=ydbArchiveBatch(v2.bytes,v2.manifest,scope);

function transport(state){
 return async(mode,work)=>{
  assert.equal(mode,'snapshot-read-only');
  return work({query:async(sql,params)=>{
   assert.equal(params.$owner,scope.owner);
   assert.equal(params.$slug,scope.slug);
   if(sql===archiveQueries.head)return state.head?[state.head]:[];
   assert.equal(sql,archiveQueries.read);
   assert.equal(params.$revision,state.head.revision);
   return state.rows;
  }});
 };
}

test('active reader pins a consistent revision and does not fall back after withdrawal',async()=>{
 const state=structuredClone(generation);
 assert.deepEqual(await readActiveYdbArchive(transport(state),scope),v2);
 assert.equal(JSON.parse(v2.bytes).rows.length,0);
 const old=ydbArchiveBatch(v1.bytes,v1.manifest,scope);
 assert.deepEqual(await readActiveYdbArchive(transport(old),scope),v1);
 await assert.rejects(readActiveYdbArchive(transport({...state,rows:old.rows}),scope),/Unrelated/);
 assert.equal(await readActiveYdbArchive(transport({rows:old.rows}),scope),null);
});

test('active reader rejects corruption instead of returning a partial or mixed archive',async()=>{
 for(const bad of [
  b=>b.rows.pop(), b=>b.head.sha256='0'.repeat(64), b=>b.head.visible_count=201,
  b=>b.rows[0].slug='synthetic_alien', b=>b.rows[0].payload='{}',
  b=>b.rows[0].unexpected='private', b=>b.rows[0].withdrawn='yes'
 ]){
  const copy=structuredClone(generation);
  bad(copy);
  await assert.rejects(readActiveYdbArchive(transport(copy),scope));
 }
 await assert.rejects(readActiveYdbArchive(()=>assert.fail(),{...scope,owner:'real_owner'}),/scope/);
});
