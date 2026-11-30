import test from 'node:test';
import assert from 'node:assert/strict';
import {SCHEMA} from '../js/db.js';
import {defaultSettings} from '../js/model.js';
import {projectTidData} from '../js/tid-sync.js';
import {buildTidDelta,checkedTidProjection} from '../tools/tid-delta-lab.mjs';
import {makeTidAnchor,recoverTidLedger,prepareTidCompaction} from '../tools/tid-ledger-recovery-lab.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deriveTidLedgerKey,sealTidLedgerPacket,openTidLedgerPacket,dispatchTidLedgerLab,tidLedgerSqlStorage,TID_LEDGER_LIMITS} from '../server/tid-ledger-lab.mjs';
const identity='a'.repeat(64),auth='b'.repeat(64),epoch='c'.repeat(64),other='d'.repeat(64),secret='e'.repeat(64),now=1000;
const owner={role:'owner',identityHash:identity,revokedAt:null,expiresAt:99999,deviceSessions:[{id:'pc',tokenHash:auth,epoch,until:99999},{id:'phone',tokenHash:other,epoch,until:99999}]};
const state={id:'demo',members:[owner]};
const requestId=n=>n.toString(16).padStart(32,'0');
function fixture(t,file=':memory:'){
 let db=new DatabaseSync(file),fault=false,inside=false;
 const sql={exec(q,...args){
  if(fault&&q.startsWith('INSERT INTO tid_lab_head'))throw Error('injected interrupted append');
  const s=db.prepare(q);
  if(q.startsWith('SELECT'))return {toArray:()=>s.all(...args)};
  s.run(...args);return {toArray:()=>[]};
 }};
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');inside=true;try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}finally{inside=false;}};
 const storage=tidLedgerSqlStorage(sql,tx);
 t.after(()=>db.close());
 return {storage,sql,inside:()=>inside,fail:v=>{fault=v;},reopen(){db.close();db=new DatabaseSync(file);}};
}
async function setup(t,file){
 const f=fixture(t,file),k=await deriveTidLedgerKey(secret,'demo',identity);
 const input={lab:true,candidate:true,identityProvider:'firebase',operatorIdentity:identity,auth,epoch,workspaceId:'demo',method:'GET',path:'head'};
 const run=(patch={},s=state,binding=k.binding)=>dispatchTidLedgerLab({input:{...input,...patch},binding,storage:f.storage,now,loadState:()=>{assert.equal(f.inside(),true);return s;}});
 const make=(n,expectedRevision,kind='delta',value={synthetic:n})=>sealTidLedgerPacket(value,k.key,{binding:k.binding,requestId:requestId(n),expectedRevision,kind});
 const append=body=>run({method:'PUT',path:'append',body});
 return {...f,k,run,make,append};
}
test('TID ledger LAB encrypted packet binds all request metadata and account',async t=>{
 const {k,make}=await setup(t),p=await make(1,0,'anchor',{synthetic:'secret content'});
 assert.ok(!JSON.stringify(p).includes('secret content'));
 assert.deepEqual(await openTidLedgerPacket(p,k.key,k.binding),{synthetic:'secret content'});
 for(const q of [{...p,requestId:requestId(2)},{...p,kind:'delta'},{...p,expectedRevision:1},{...p,data:(p.data[0]==='A'?'B':'A')+p.data.slice(1)}])await assert.rejects(openTidLedgerPacket(q,k.key,k.binding));
 assert.notEqual(k.key,(await deriveTidLedgerKey(secret,'other',identity)).key);
 await assert.rejects(openTidLedgerPacket(p,'f'.repeat(64),k.binding));
});
test('TID ledger LAB CAS, durable ACK replay after later writes, competing devices, no duplicate entry',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'tid-ledger-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const {run,make,append,reopen,k}=await setup(t,join(dir,'ledger.sqlite'));
 assert.equal(run().body.revision,0);
 assert.equal(append(await make(9,0)).status,409);
 const a=await make(1,0,'anchor'),b=await make(2,1),c=await make(3,1);
 assert.equal(append(a).status,201);
 assert.equal(run({auth:other,method:'PUT',path:'append',body:b}).status,201);
 assert.equal(append(c).status,409);
 reopen();
 assert.deepEqual(append(a),{status:200,body:{revision:1,headRevision:2,replayed:true}});
 assert.equal(append(await make(1,0,'anchor')).body.error,'request-id-reused');
 assert.equal(append({...c,iv:b.iv}).body.error,'nonce-reused');
 assert.equal(run().body.count,2);
 const entry=run({path:'entry',revision:2}).body;
 assert.deepEqual(await openTidLedgerPacket(entry.packet,k.key,k.binding),{synthetic:2});
});
test('TID ledger LAB rejects disabled, wrong role, revoked devices, foreign scope and key changes before replay',async t=>{
 const {run,make,append}=await setup(t),a=await make(1,0,'anchor');
 assert.equal(append(a).status,201);
 const retry={method:'PUT',path:'append',body:a};
 for(const [p,s] of [[{auth:'f'.repeat(64)},state],[{epoch:'f'.repeat(64)},state],[{workspaceId:'other'},state],[{}, {...state,members:[{...owner,role:'coach'}]}],[{}, {...state,members:[{...owner,revokedAt:now}]}],[{auth:other},{...state,members:[{...owner,deviceSessions:[owner.deviceSessions[0]]}]}]])assert.equal(run({...retry,...p},s).status,401);
 assert.equal(run({...retry,lab:false}).status,404);
 assert.equal(run(retry,state,'f'.repeat(64)).body.error,'key-changed');
 assert.equal(run().body.revision,1);
});
test('TID ledger LAB interrupted multi-chunk write rolls back head, parts and receipt',async t=>{
 const {run,make,append,fail,sql}=await setup(t),a=await make(1,0,'anchor',{synthetic:'x'.repeat(400000)});
 fail(true);assert.throws(()=>append(a),/interrupted/);fail(false);
 assert.equal(run().body.revision,0);
 for(const table of ['tid_lab_entry','tid_lab_part','tid_lab_head','tid_lab_receipt'])assert.equal(sql.exec('SELECT COUNT(*) AS n FROM '+table).toArray()[0].n,0);
 assert.equal(append(a).status,201);assert.ok(sql.exec('SELECT COUNT(*) AS n FROM tid_lab_part').toArray()[0].n>1);
 sql.exec('DELETE FROM tid_lab_part WHERE part=1');
 assert.throws(()=>run({path:'entry',revision:1}),/chunks corrupted/);
});
test('TID ledger LAB bounded history, oversized payload and malformed fields fail closed',async t=>{
 const {run,make,append}=await setup(t),a=await make(1,0,'anchor');
 assert.equal(append({...a,extra:'plaintext'}).status,400);
 assert.equal(append({...a,data:'A'.repeat(TID_LEDGER_LIMITS.anchor+4)}).status,400);
 assert.equal(append(a).status,201);
 for(let i=2;i<=TID_LEDGER_LIMITS.entries;i++)assert.equal(append(await make(i,i-1)).status,201);
 assert.equal(append(await make(999,TID_LEDGER_LIMITS.entries)).status,507);
 assert.equal(run().body.revision,TID_LEDGER_LIMITS.entries);
 assert.equal(append(a).body.replayed,true);
});

const blank=()=>projectTidData(Object.fromEntries(Object.keys(SCHEMA).map(n=>[n,n==='meta'?[defaultSettings()]:[]])));
const cls=id=>({id,name:id,gradeLevel:7});
const access=(run,k,checkpoint=null)=>({binding:k.binding,key:k.key,checkpoint,getHead:async()=>run().body,getEntry:async revision=>run({path:'entry',revision})});
async function seeded(t){
 const f=await setup(t),a=blank(),b=structuredClone(a);
 a.classes.push(cls('old'));b.classes.push(cls('old'),cls('new'));
 const p=await f.make(1,0,'anchor',await makeTidAnchor(a,{binding:f.k.binding,revision:1}));
 const q=await f.make(2,1,'delta',await buildTidDelta(a,b,{binding:f.k.binding,baseRevision:1}));
 assert.equal(f.append(p).status,201);assert.equal(f.append(q).status,201);
 return {...f,a,b,p,q};
}
test('TID recovery LAB authenticates history, compacts identical data and recovers a long-offline checkpoint',async t=>{
 const {run,k,p,q,a,b,sql}=await seeded(t),options=access(run,k);
 const old={binding:k.binding,revision:1,digest:(await makeTidAnchor(a,{binding:k.binding,revision:1})).digest,data:a};
 const current=await recoverTidLedger(options);assert.deepEqual(current.data,checkedTidProjection(b));
 await assert.rejects(prepareTidCompaction(options,{requestId:requestId(3)}),/backup/);
 const packet=await prepareTidCompaction(options,{requestId:requestId(3),backupVerified:true});
 const compact=()=>run({method:'PUT',path:'append',body:packet,allowCompaction:true});
 assert.equal(run({method:'PUT',path:'append',body:packet}).status,409);
 assert.equal(compact().status,201);
 assert.equal(run().body.anchorRevision,3);assert.equal(run().body.count,1);
 assert.equal(run({path:'entry',revision:1}).status,410);
 assert.equal(sql.exec('SELECT COUNT(*) AS n FROM tid_lab_entry').toArray()[0].n,1);
 assert.equal(sql.exec('SELECT COUNT(*) AS n FROM tid_lab_receipt').toArray()[0].n,3);
 assert.equal(run({method:'PUT',path:'append',body:p}).body.replayed,true);
 assert.equal(run({method:'PUT',path:'append',body:q}).body.replayed,true);
 assert.equal(compact().body.replayed,true);
 const resumed=await recoverTidLedger(access(run,k,old));
 assert.equal(resumed.revision,3);assert.equal(resumed.digest,current.digest);assert.deepEqual(resumed.data,current.data);
 assert.deepEqual(old.data,a);
});
test('TID recovery LAB stale compaction and interrupted compaction preserve prior chain',async t=>{
 const {run,k,append,make,fail,b,sql}=await seeded(t),options=access(run,k);
 const stale=await prepareTidCompaction(options,{requestId:requestId(3),backupVerified:true});
 const c=structuredClone(b);c.classes.push(cls('latest'));
 assert.equal(append(await make(4,2,'delta',await buildTidDelta(b,c,{binding:k.binding,baseRevision:2}))).status,201);
 assert.equal(run({method:'PUT',path:'append',body:stale,allowCompaction:true}).body.error,'revision');
 const fresh=await prepareTidCompaction(options,{requestId:requestId(5),backupVerified:true});
 const apply=()=>run({method:'PUT',path:'append',body:fresh,allowCompaction:true});
 fail(true);assert.throws(apply,/interrupted/);fail(false);
 assert.equal(run().body.revision,3);assert.equal(run().body.anchorRevision,1);
 assert.equal(sql.exec('SELECT COUNT(*) AS n FROM tid_lab_receipt').toArray()[0].n,3);
 assert.deepEqual((await recoverTidLedger(options)).data,checkedTidProjection(c));
 assert.equal(apply().status,201);
 assert.deepEqual((await recoverTidLedger(options)).data,checkedTidProjection(c));
});
test('TID recovery LAB refuses corrupt, missing, changed and rolled-back history',async t=>{
 const {run,k,b}=await seeded(t),options=access(run,k),good=await recoverTidLedger(options);
 await assert.rejects(recoverTidLedger({...options,getEntry:async()=>({status:410})}),/missing/);
 await assert.rejects(recoverTidLedger({...options,getEntry:async r=>{const row=run({path:'entry',revision:r});row.body.packet.data=(row.body.packet.data[0]==='A'?'B':'A')+row.body.packet.data.slice(1);return row;}}));
 await assert.rejects(recoverTidLedger({...options,checkpoint:{...good,digest:'f'.repeat(64)}}),/checkpoint digest/);
 let calls=0;await assert.rejects(recoverTidLedger({...options,getHead:async()=>{const h=run().body;return ++calls===1?h:{...h,revision:3,count:3};}}),/history changed/);
 const old={...good,revision:3};await assert.rejects(recoverTidLedger({...options,checkpoint:old}),/stale/);
 assert.deepEqual((await recoverTidLedger(options)).data,checkedTidProjection(b));
});
test('TID ledger LAB compaction frees entry cap but keeps nonce and request fences',async t=>{
 const {run,k,make,append}=await setup(t),a=await make(1,0,'anchor');
 assert.equal(append(a).status,201);
 for(let i=2;i<=TID_LEDGER_LIMITS.entries;i++)assert.equal(append(await make(i,i-1)).status,201);
 const r=TID_LEDGER_LIMITS.entries,packet=await make(1000,r,'compact');
 assert.equal(run({method:'PUT',path:'append',body:packet,allowCompaction:true}).status,201);
 assert.equal(run().body.count,1);
 const n=await make(1001,r+1);
 assert.equal(append({...n,iv:a.iv}).body.error,'nonce-reused');
 assert.equal(append({...n,requestId:a.requestId}).body.error,'request-id-reused');
 assert.equal(append(n).status,201);
 assert.equal(append(a).body.replayed,true);
});
