import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planManagedYdbPilot,checkManagedYdbReadback,checkManagedYdbCleanupTarget} from '../tools/candidates/yandex-archive-engine/managed-pilot-gate.mjs';

const folderId='b1g'+'1'.repeat(17),databaseId='etn'+'2'.repeat(17),namespace='b1g'+'3'.repeat(17);
const run={folderId,runId:'0123456789abcdef',startedAt:1700000000000};
const endpoint='grpcs://ydb.serverless.yandexcloud.net:2135';
const databasePath='/ru-central1/'+namespace+'/'+databaseId;
const expiresAt=run.startedAt+1800000;
function receipt(){
 const {config}=planManagedYdbPilot(run);
 return {run,databaseId,namespace,now:run.startedAt+2000,readback:{
  ...config,id:databaseId,createdAt:new Date(run.startedAt+1000).toISOString(),
  status:'RUNNING',endpoint:endpoint+'/?database='+databasePath,
  backupConfig:{backupSettings:[{name:'daily',type:'SYSTEM'}]}
 }};
}

test('creates only a dry-run plan for one bounded on-demand serverless database',()=>{
 const x=planManagedYdbPilot(run);
 assert.equal(x.expiresAt,expiresAt);
 assert.deepEqual(x.config,{folderId,locationId:'ru-central1',name:'teachapp-13-ydb-0123456789abcdef',
  labels:{'teachapp-pilot':'synthetic-ydb','teachapp-run':run.runId},
  serverlessDatabase:{enableThrottlingRcuLimit:true,throttlingRcuLimit:'10',storageSizeLimit:'1073741824',provisionedRcuLimit:'0'}});
 assert.equal(x.estimatedUsage.meteredRequestUnits,21000);
 assert.equal(x.estimatedUsage.withoutFreeTierRequestCostRub,21000*24.64/1e6);
 assert.throws(()=>planManagedYdbPilot({...run,folderId:'teachapp'}),/invalid scope/);
});

test('accepts fresh exact metadata and canonical provider path without assuming folder equals namespace',()=>{
 const x=receipt();
 delete x.readback.serverlessDatabase.provisionedRcuLimit; // protobuf default zero
 assert.deepEqual(checkManagedYdbReadback(x),{endpoint,databasePath,expiresAt});
});

test('rejects foreign, recycled, unready, expired, or public-IP database configurations',()=>{
 for(const bad of [
  x=>{x.readback.id='etn'+'9'.repeat(17);},
  x=>{x.readback.folderId=namespace;},
  x=>{x.readback.labels['teachapp-run']='0123456789abcdee';},
  x=>{x.readback.createdAt=new Date(run.startedAt-1000).toISOString();},
  x=>{x.now=expiresAt;},
  x=>{x.readback.status='PROVISIONING';},
  x=>{x.readback.assignPublicIps=true;},
  x=>{x.readback.dedicatedDatabase={};},
 ]){const x=receipt();bad(x);assert.throws(()=>checkManagedYdbReadback(x),/pilot blocked/);}
});

test('rejects missing or unexpected controls and non-system backups',()=>{
 for(const bad of [
  a=>{delete a.serverlessDatabase.enableThrottlingRcuLimit;},
  a=>{a.serverlessDatabase.throttlingRcuLimit='0';},
  a=>{a.serverlessDatabase.throttlingRcuLimit='1000';},
  a=>{a.serverlessDatabase.storageSizeLimit='0';},
  a=>{a.serverlessDatabase.provisionedRcuLimit='1';},
  a=>{a.backupConfig.backupSettings[0].type='USER';},
 ]){const x=receipt();bad(x.readback);assert.throws(()=>checkManagedYdbReadback(x),/pilot blocked/);}
});

test('blocks unpinned endpoint/namespace/ID, alternate scheme or credentials, and duplicate parameters',()=>{
 for(const alter of [
  s=>s.replace('grpcs:','grpc:'),s=>s.replace(':2135',':443'),s=>s.replace('yandexcloud.net','yandexcloud.net.example'),
  s=>s.replace('://','://secret@'),s=>s.replace(namespace,folderId),s=>s.replace(databaseId,'etn'+'9'.repeat(17)),
  s=>s+'&database='+databasePath,s=>s+'&auth=throwaway-fixture',s=>s+'#fragment'
 ]){const x=receipt();x.readback.endpoint=alter(x.readback.endpoint);assert.throws(()=>checkManagedYdbReadback(x),/pilot blocked/);}
});

test('expiry and failed provisioning do not prevent identifying the one disposable cleanup target',()=>{
 const x=receipt();x.readback.status='ERROR';x.now=expiresAt+1000;
 assert.deepEqual(checkManagedYdbCleanupTarget(x),{databaseId});
 x.readback.labels['teachapp-pilot']='production';
 assert.throws(()=>checkManagedYdbCleanupTarget(x),/identity mismatch/);
});
