import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exportSyntheticArchive} from '../tools/candidates/yandex-archive-snapshot.mjs';
import {archiveQueries as q,publishYdbArchive} from '../tools/candidates/yandex-archive-ydb-plan.mjs';

const scope={owner:"synthetic_owner",slug:"synthetic_team"};
const tomb={id:'synthetic_other',key:'0001700000000001_synthetic_other'};

function harness(){
 let saved={head:null,rows:[]},commands=[],corrupt=false;
 const run=async(mode,work)=>{
  assert.equal(mode,'serializable-read-write');
  const staged=structuredClone(saved);
  const out=await work({query:async(sql,params)=>{
   const name=Object.keys(q).find(k=>q[k]===sql);
   assert.ok(name);
   assert.ok(!sql.includes(scope.owner));
   commands.push(name);
   for(const k of Object.keys(params))assert.ok(sql.includes('DECLARE '+k+' AS '));
   if(name==='insert'){
    assert.ok(params.$rows.every(r=>!staged.rows.some(s=>s.revision===r.revision)));
    staged.rows.push(...structuredClone(params.$rows));
   }else if(name==='publish'){
    staged.head=Object.fromEntries(Object.entries(params).map(([k,v])=>[k.slice(1),v]));
   }else if(name==='head'){
    return staged.head?[structuredClone(staged.head)]:[];
   }else{
    assert.equal(params.$owner,scope.owner);
    assert.equal(params.$slug,scope.slug);
    return staged.rows.filter(r=>r.revision===params.$revision&&(!corrupt||r.revision===1));
   }
  }});
  saved=staged;
  return out;
 };
 const send=(revision,withdrawn=[tomb])=>{
  const {bytes,manifest}=exportSyntheticArchive({...scope,revision,rows:[],withdrawn});
  return publishYdbArchive(run,bytes,manifest,scope);
 };
 return {send,commands,state:()=>structuredClone(saved),corrupt:()=>{corrupt=true;}};
}

test('YDB plan reads one pinned generation, writes immutable rows, then verifies before commit',async()=>{
 const h=harness();
 assert.deepEqual(await h.send(1),{applied:true,revision:1});
 assert.deepEqual(h.commands,['head','insert','publish','head','read']);
 assert.deepEqual(await h.send(1),{applied:false,revision:1});
 assert.deepEqual(h.commands.slice(5),['head','read']);
 assert.deepEqual(await h.send(2),{applied:true,revision:2});
 assert.deepEqual(h.state().rows.map(r=>r.revision),[1,2]);
 assert.equal(h.state().rows[1].payload,null);
 await assert.rejects(h.send(1),/Stale/);
 await assert.rejects(h.send(2,[]),/differs/);
});

test('missing prior withdrawal or corrupt readback cannot publish a new pointer',async()=>{
 const h=harness();
 await h.send(1);
 const first=h.state();
 await assert.rejects(h.send(2,[]),/withdrawal/);
 h.corrupt();
 await assert.rejects(h.send(2),/differs/);
 assert.deepEqual(h.state(),first);
});
