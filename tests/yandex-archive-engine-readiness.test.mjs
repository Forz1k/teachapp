import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeFreshSyntheticSchema} from '../tools/candidates/yandex-archive-engine/schema-readiness.mjs';

const ddl='CREATE TABLE first (x Uint64); CREATE TABLE second (x Uint64);';
const [first,second]=ddl.split(';').slice(0,2).map(s=>s.trim()+';');
const noPool=()=>Object.assign(Error('BAD_REQUEST'),{code:400010,issues:[{
 issueCode:2017,message:'Executing ESchemeOpCreateTable',issues:[{issueCode:2017,
 message:"database doesn't have storage pools at all to create tablet channels to storage pool binding by profile id"}]
}]});

test('allows fresh local YDB storage startup without replaying a successful CREATE',async()=>{
 const calls=[], waits=[];
 const retries=await initializeFreshSyntheticSchema(async stmt=>{
  calls.push(stmt);
  if(calls.length<=2)throw noPool();
 },ddl,{pause:async ms=>waits.push(ms)});
 assert.equal(retries,2);
 assert.deepEqual(calls,[first,first,first,second]);
 assert.deepEqual(waits,[1000,1000]);
});

test('fails closed at the startup limit and never starts the second statement',async()=>{
 const error=noPool();
 const calls=[], waits=[];
 await assert.rejects(initializeFreshSyntheticSchema(async stmt=>{calls.push(stmt);throw error;},ddl,
  {pause:async ms=>waits.push(ms)}),err=>err===error);
 assert.deepEqual(calls,Array(11).fill(first));
 assert.deepEqual(waits,Array(10).fill(1000));
});

test('does not retry unknown or ambiguous errors, a second CREATE, or an empty schema',async()=>{
 const ambiguous=noPool(); ambiguous.issues[0].issues.push({message:'unexpected extra failure'});
 for(const [failingStatement,error] of [[first,ambiguous],[first,Error('Unavailable')],[second,noPool()]]){
  const calls=[];
  await assert.rejects(initializeFreshSyntheticSchema(async stmt=>{
   calls.push(stmt);
   if(stmt===failingStatement)throw error;
  },ddl,{pause:async()=>assert.fail('unexpected retry')}),err=>err===error);
  assert.deepEqual(calls,failingStatement===first?[first]:[first,second]);
 }
 await assert.rejects(initializeFreshSyntheticSchema(()=>assert.fail('unexpected DDL'),' ; '),/Missing synthetic YDB schema/);
});
