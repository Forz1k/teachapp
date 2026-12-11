import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {withLocalYdb} from './transport.mjs';
import {initializeFreshSyntheticSchema} from './schema-readiness.mjs';
import {archiveKey} from '../../../js/public-archive.js';
import {exportSyntheticArchive} from '../yandex-archive-snapshot.mjs';
import {archiveQueries,publishYdbArchive} from '../yandex-archive-ydb-plan.mjs';
import {readActiveYdbArchive} from '../yandex-archive-ydb-reader.mjs';

const scope={owner:'synthetic_owner',slug:'synthetic_engine'};
const value={id:'synthetic_match',opponent:'Synthetic rival',startedAt:1700000000000,
 setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:17}]};
const key=archiveKey(value);
const withdrawn=[{id:value.id,key}];
const snapshot=(revision,rows=[],withdrawn=[])=>exportSyntheticArchive({...scope,revision,rows,withdrawn});
const a=snapshot(1,[{key,value}]),b=snapshot(2,[],withdrawn),c=snapshot(3,[],withdrawn);
// The pinned SDK wraps application callback errors in an outer transaction error.
const reason=pattern=>error=>pattern.test(error?.cause?.message??error?.message??'');
const ddl=await readFile(new URL('../yandex-archive-schema.yql',import.meta.url),'utf8');

await withLocalYdb(async({ddl:execute,run})=>{
 const startupRetries=await initializeFreshSyntheticSchema(execute,ddl);
 console.log('SYNTHETIC YDB DDL READY: storage-pool startup retries='+startupRetries);
 assert.equal(await readActiveYdbArchive(run,scope),null);
 const publish=(s,tx=run)=>publishYdbArchive(tx,s.bytes,s.manifest,scope);
 assert.deepEqual(await publish(a),{applied:true,revision:1});
 assert.deepEqual(await readActiveYdbArchive(run,scope),a);
 assert.deepEqual(await publish(b),{applied:true,revision:2});
 assert.deepEqual(await publish(b),{applied:false,revision:2});
 assert.deepEqual(await readActiveYdbArchive(run,scope),b);
 await assert.rejects(publish(a),reason(/Stale or unrelated archive/));
 await assert.rejects(publish(snapshot(3)),reason(/Invalid prior withdrawal markers/));
 const broken=(mode,fn)=>run(mode,tx=>fn({query:async(sql,params)=>{
  const rows=await tx.query(sql,params);
  return sql===archiveQueries.read&&params.$revision===3?[]:rows;
 }}));
 await assert.rejects(publish(c,broken),reason(/YDB archive readback differs/));
 assert.deepEqual(await readActiveYdbArchive(run,scope),b);
 await run('snapshot-read-only',async tx=>{
  const rows=await tx.query(archiveQueries.read,{$owner:scope.owner,$slug:scope.slug,$revision:3});
  assert.deepEqual(rows,[]);
 });
 console.log('SYNTHETIC YDB ENGINE PASS: schema, active score, withdrawal, identical retry, stale rejection, atomic rollback');
});
