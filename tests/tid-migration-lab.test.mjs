import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {SCHEMA} from '../js/db.js';
import {defaultSettings} from '../js/model.js';
import {projectTidData} from '../js/tid-sync.js';
import {BACKUP_VERSION} from '../js/backup.js';
import {encryptBackup,decryptBackup} from '../js/privacy.js';
import {tidSyncKey,tidSqlStorage} from '../server/tid-sync.mjs';
import {tidLedgerSqlStorage,deriveTidLedgerKey,sealTidLedgerPacket} from '../server/tid-ledger-lab.mjs';
import {tidBackupSqlStorage} from '../server/tid-backup-lab.mjs';
import {tidMigrationSqlStorage,tidV2LabAllowed,tidV2PilotAllowed,tidV2PilotWorkspaceAllowed,TID82_PILOT,createTidLegacyCryptoCheck,prepareTidProtocolTransition,dispatchTidProtocol} from '../server/tid-migration-lab.mjs';
import {tidDataDigest,buildTidDelta} from '../tools/tid-delta-lab.mjs';
const identity='a'.repeat(64),auth='b'.repeat(64),epoch='c'.repeat(64),phone='d'.repeat(64),secret='e'.repeat(64),now=1000;
const blank=()=>projectTidData(Object.fromEntries(Object.keys(SCHEMA).map(n=>[n,n==='meta'?[defaultSettings()]:[]])));
async function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());let fail='';
 const sql={exec(q,...args){if(fail&&q.startsWith(fail))throw Error('injected transaction failure');const s=db.prepare(q);if(q.startsWith('SELECT'))return {toArray:()=>s.all(...args)};s.run(...args);return {toArray:()=>[]};}};
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
 const state={id:'demo',members:[{role:'owner',identityHash:identity,revokedAt:null,expiresAt:99999,deviceSessions:[{id:'pc',tokenHash:auth,epoch,until:99999},{id:'phone',tokenHash:phone,epoch,until:99999}]}]};
 const access={v1:tidSqlStorage(sql),ledger:tidLedgerSqlStorage(sql,fn=>fn()),backup:tidBackupSqlStorage(sql,fn=>fn()),migration:tidMigrationSqlStorage(sql)};
 const keys={v1:await tidSyncKey(secret,'demo',identity),v2:await deriveTidLedgerKey(secret,'demo',identity)};
 const input={workspaceId:'demo',candidate:true,accountSync:true,tidV2Lab:true,identityProvider:'firebase',operatorIdentity:identity,auth,epoch,path:'account-sync/snapshot',method:'GET'};
 const run=(patch={},prepared=null)=>tx(()=>dispatchTidProtocol({state,input:{...input,...patch},keys,access,prepared,now}));
 const prepare=(patch,checkLegacyCrypto)=>prepareTidProtocolTransition({input:{...input,...patch},keys,access,readState:()=>state,transaction:tx,now,checkLegacyCrypto});
 const data=blank();data.classes.push({id:'one',name:'Synthetic',gradeLevel:7});
 const envelope=(data,revision)=>encryptBackup({app:'teachapp-tid-sync',version:1,backupVersion:BACKUP_VERSION,binding:keys.v1.tag,revision,data},keys.v1.key);
 assert.equal(run({method:'PUT',body:{expectedRevision:0,envelope:await envelope(data,1)}}).status,200);
 const confirm={expectedRevision:1,expectedDigest:await tidDataDigest(data),confirmed:true,backupVerified:true};
 const request={path:'account-sync/v2/migrate',method:'POST',body:confirm};
 return {db,state,access,keys,run,prepare,data,envelope,request,confirm,fail:q=>{fail=q;}};
}
test('TID migration LAB only exact synthetic origin and project enable v2',()=>{
 const env={TEACHAPP_TID_V2_LAB_ENABLED:'true'},settings={candidate:true,origin:'https://platform-ui.example.invalid',apiOrigin:'https://platform-api.example.invalid',identity:{provider:'firebase',projectId:'teachapp-synthetic'}};
 assert.equal(tidV2LabAllowed(env,settings,settings.origin),true);
 for(const patch of [{origin:'https://forz1k.github.io'},{apiOrigin:'https://production.example'},{identity:{provider:'firebase',projectId:'teachapp-96626'}},{candidate:false}])assert.equal(tidV2LabAllowed(env,{...settings,...patch},settings.origin),false);
 assert.equal(tidV2LabAllowed({},settings,settings.origin),false);
});
test('TID migration LAB stale source and revoked grant cannot commit prepared transition',async t=>{
 const f=await fixture(t),p=await f.prepare(f.request);
 assert.equal(p.kind,'migrate');
 const updated=structuredClone(f.data);updated.classes.push({id:'two',name:'New',gradeLevel:7});
 assert.equal(f.run({method:'PUT',auth:phone,body:{expectedRevision:1,envelope:await f.envelope(updated,2)}}).status,200);
 assert.equal(f.run(f.request,p).status,409);
 const request={...f.request,body:{...f.confirm,expectedRevision:2,expectedDigest:await tidDataDigest(updated)}},fresh=await f.prepare(request);
 f.state.members[0].deviceSessions=f.state.members[0].deviceSessions.filter(x=>x.id!=='pc');
 assert.equal(f.run(request,fresh).status,401);
 assert.equal(f.run({auth:phone}).body.revision,2);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM tid_migration_lab').get().n,0);
});
test('TID migration LAB interrupted transaction rolls back anchor, backup and fence; forward rollback retains latest records',async t=>{
 const f=await fixture(t),p=await f.prepare(f.request);
 f.fail('INSERT INTO tid_migration_lab');assert.throws(()=>f.run(f.request,p),/injected/);f.fail('');
 for(const table of ['tid_lab_head','tid_lab_part','tid_lab_receipt','tid_backup_lab_copy','tid_backup_lab_part','tid_migration_lab'])assert.equal(f.db.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
 assert.equal(f.run().body.revision,1);assert.equal(f.run(f.request,p).status,201);
 assert.equal(f.run({tidV2Lab:false}).status,409);
 const next=structuredClone(f.data);next.classes.push({id:'new',name:'New',gradeLevel:7});
 const delta=await buildTidDelta(f.data,next,{binding:f.keys.v2.binding,baseRevision:1});
 const packet=await sealTidLedgerPacket(delta,f.keys.v2.key,{binding:f.keys.v2.binding,requestId:'a'.repeat(32),kind:'delta',expectedRevision:1});
 assert.equal(f.run({path:'account-sync/v2/append',method:'PUT',body:packet}).status,201);
 const rollback={path:'account-sync/v2/rollback',method:'POST',body:{...f.confirm,expectedRevision:2,expectedDigest:await tidDataDigest(next)}};
 const r=await f.prepare(rollback);assert.equal(r.kind,'rollback');
 f.fail('UPDATE tid_migration_lab');assert.throws(()=>f.run(rollback,r),/injected/);f.fail('');
 assert.equal(f.run().status,409);assert.equal(f.run({path:'account-sync/v2/head'}).body.revision,2);
 assert.equal(f.run(rollback,r).status,200);
 const latest=f.run().body;assert.equal(latest.revision,2);assert.equal(await tidDataDigest((await decryptBackup(latest.envelope,f.keys.v1.key)).data),rollback.body.expectedDigest);
 assert.equal(f.run({path:'account-sync/v2/head'}).status,409);
 assert.equal(f.run(f.request,p).status,409);
});

test('8.2 physical pilot pins both origins, Firebase project and single workspace independently of production',()=>{
 const p=TID82_PILOT,env={TEACHAPP_PLATFORM_ORIGIN:p.origin,TEACHAPP_PLATFORM_API_ORIGIN:p.apiOrigin,TEACHAPP_TID_V2_PILOT_ENABLED:'true'};
 const settings={candidate:true,origin:p.origin,apiOrigin:p.apiOrigin,identity:{provider:'firebase',projectId:p.projectId}};
 assert.equal(tidV2PilotAllowed(env,settings,p.origin,p.workspace),true);
 for(const bad of [{origin:'https://forz1k.github.io'},{apiOrigin:'https://teachapp-platform-https-candidate.forzik.workers.dev'},{previewOrigin:'https://teachapp-id-preview.pages.dev'},{identity:{provider:'firebase',projectId:'other-project'}}]){
  assert.equal(tidV2PilotAllowed(env,{...settings,...bad},p.origin,p.workspace),false);
  assert.equal(tidV2PilotWorkspaceAllowed(env,{...settings,...bad},p.workspace),false);
 }
 assert.equal(tidV2PilotAllowed(env,settings,p.origin,'teachapp'),false);
 assert.equal(tidV2PilotWorkspaceAllowed(env,settings,'teachapp'),false);
 assert.equal(tidV2PilotAllowed({...env,TEACHAPP_TID_V2_PILOT_ENABLED:'false'},settings,p.origin,p.workspace),false);
 assert.equal(tidV2PilotWorkspaceAllowed({...env,TEACHAPP_TID_V2_PILOT_ENABLED:'false'},settings,'teachapp'),false);
 assert.equal(tidV2PilotAllowed({TEACHAPP_TID_V2_PILOT_ENABLED:'true'},settings,p.origin,p.workspace),false);
 assert.equal(tidV2PilotAllowed(env,settings,'https://forz1k.github.io',p.workspace),false);
 assert.equal(tidV2PilotWorkspaceAllowed({TEACHAPP_PLATFORM_ORIGIN:'https://forz1k.github.io'},settings,'teachapp'),true);
});

test('legacy crypto check uses unchanged envelope and shares one result per isolate',async()=>{
 let invocations=0;
 const compatible=createTidLegacyCryptoCheck({seal:(...args)=>{invocations++;return encryptBackup(...args);}});
 assert.equal(await compatible(),true);
 assert.equal(await compatible(),true);
 assert.equal(invocations,1);
 const noRead=createTidLegacyCryptoCheck({open:async()=>{throw Error('PBKDF2 unsupported');}});
 assert.equal(await noRead(),false);
 const noWrite=createTidLegacyCryptoCheck({seal:async()=>{throw Error('PBKDF2 unsupported');}});
 assert.equal(await noWrite(),false);
});

test('unsupported legacy crypto cannot switch or roll back the workspace',async t=>{
 const f=await fixture(t);let checks=0;
 const failClosed=async()=>{checks++;return false;};
 const denied=await f.prepare({...f.request,auth:'f'.repeat(64)},failClosed);
 assert.equal(denied.error.status,401);
 assert.equal(checks,0);
 const unsupported=await f.prepare(f.request,failClosed);
 assert.deepEqual(f.run(f.request,unsupported),{status:503,body:{error:'tid-legacy-crypto-unavailable'}});
 assert.equal(checks,1);
 assert.equal(f.run().body.revision,1);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM tid_migration_lab').get().n,0);
 assert.equal(f.run(f.request,await f.prepare(f.request)).status,201);
 const rollback={...f.request,path:'account-sync/v2/rollback'};
 assert.equal(f.run(rollback,await f.prepare(rollback,failClosed)).status,503);
 assert.equal(f.run({path:'account-sync/v2/status'}).body.mode,'v2');
 assert.equal(f.run({path:'account-sync/v2/head'}).body.revision,1);
 assert.equal(f.run().status,409);
});
