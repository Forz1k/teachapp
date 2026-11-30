import test from 'node:test';
import assert from 'node:assert/strict';
import {SCHEMA} from '../js/db.js';
import {defaultSettings} from '../js/model.js';
import {projectTidData} from '../js/tid-sync.js';
import {buildTidDelta,applyTidDelta} from '../tools/tid-delta-lab.mjs';
const binding='a'.repeat(64),ctx={binding,revision:7},opts={binding,baseRevision:7};
const blank=()=>projectTidData(Object.fromEntries(Object.keys(SCHEMA).map(n=>[n,n==='meta'?[defaultSettings()]:[]])));
const cls=id=>({id,name:id,gradeLevel:7});
test('TID delta LAB sends only changed records, deterministic order and reconstructs exactly',async()=>{
 const a=blank();a.classes=Array.from({length:500},(_,i)=>cls('class-'+i));
 const b=structuredClone(a);b.classes[10].name='changed';b.classes.push(cls('new'));
 const p=await buildTidDelta(a,b,opts),q=await buildTidDelta({...a,classes:[...a.classes].reverse()},b,opts);
 assert.deepEqual(p,q);assert.equal(p.ops.length,2);
 assert.ok(JSON.stringify(p).length<JSON.stringify(b).length/10);
 assert.deepEqual(await applyTidDelta(a,p,ctx),projectTidData(b));
});
test('TID delta LAB rejects stale revisions, wrong account, tampering and duplicate operations without mutation',async()=>{
 const a=blank(),b=blank();b.classes.push(cls('new'));
 const p=await buildTidDelta(a,b,opts),original=structuredClone(a);
 await assert.rejects(applyTidDelta(a,p,{...ctx,revision:8}),/context/);
 await assert.rejects(applyTidDelta(a,p,{...ctx,binding:'b'.repeat(64)}),/context/);
 await assert.rejects(applyTidDelta(a,{...p,ops:[{...p.ops[0],value:cls('new'),before:'b'.repeat(64)}]},ctx),/precondition/);
 await assert.rejects(applyTidDelta(a,{...p,ops:[p.ops[0],p.ops[0]]},ctx),/duplicate/);
 await assert.rejects(applyTidDelta(a,{...p,targetHash:'b'.repeat(64)},ctx),/target digest/);
 assert.deepEqual(a,original);
});
test('TID delta LAB requires deletion approval and rejects private local settings, LIVE and duplicate IDs',async()=>{
 const a=blank();a.classes.push(cls('gone'));const b=blank(),p=await buildTidDelta(a,b,opts);
 await assert.rejects(applyTidDelta(a,p,ctx),/deletion not authorized/);
 assert.deepEqual(await applyTidDelta(a,p,{...ctx,allowDeletes:true}),b);
 const priv=structuredClone(b);priv.meta[0].theme='dark';
 await assert.rejects(buildTidDelta(a,priv,opts));
 const live=structuredClone(b);live.coachLive.push({id:'draft'});
 await assert.rejects(buildTidDelta(a,live,opts));
 const duplicate=structuredClone(a);duplicate.classes.push(cls('gone'));
 await assert.rejects(buildTidDelta(a,duplicate,opts));
});
