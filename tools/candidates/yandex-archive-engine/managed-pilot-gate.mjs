/* Offline admission for a proposed disposable Managed YDB smoke test.
 * This module does not authorize or execute provisioning, queries, or deletion. */
const location='ru-central1';
const host='ydb.serverless.yandexcloud.net:2135';
const maxWindow=30*60*1000;
const storage='1073741824';
const rate='10';
const resourceId=/^[a-z0-9]{20}$/;
const nonce=/^[a-f0-9]{16}$/;
const obj=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const bad=reason=>{throw Error('YDB pilot blocked: '+reason);};

function buildRun({folderId,runId,startedAt}={}){
 if(typeof folderId!=='string'||!resourceId.test(folderId)||typeof runId!=='string'||!nonce.test(runId)||
  !Number.isSafeInteger(startedAt)||startedAt<1||startedAt>8640000000000000-maxWindow)bad('invalid scope');
 return {folderId,runId,startedAt,name:'teachapp-13-ydb-'+runId};
}

export function planManagedYdbPilot(run){
 const {folderId,runId,startedAt,name}=buildRun(run);
 return {
  expiresAt:startedAt+maxWindow,
  config:{folderId,locationId:location,name,labels:{'teachapp-pilot':'synthetic-ydb','teachapp-run':runId},
   serverlessDatabase:{enableThrottlingRcuLimit:true,throttlingRcuLimit:rate,storageSizeLimit:storage,provisionedRcuLimit:'0'}},
  // Planning scenario, not a financial guarantee.
  estimatedUsage:{windowSeconds:maxWindow/1000,nominalBurstSeconds:300,meteredRequestUnits:21000,withoutFreeTierRequestCostRub:0.51744}
 };
}

function checkIdentity(run,expectedId,value){
 if(typeof expectedId!=='string'||!resourceId.test(expectedId)||
  !obj(value)||value.id!==expectedId||value.folderId!==run.folderId||
  value.locationId!==location||value.name!==run.name||value.labels?.['teachapp-pilot']!=='synthetic-ydb'||
  value.labels?.['teachapp-run']!==run.runId)bad('identity mismatch');
 const createdAt=typeof value.createdAt==='string'?Date.parse(value.createdAt):NaN;
 if(!Number.isFinite(createdAt)||createdAt<run.startedAt||createdAt>run.startedAt+maxWindow)bad('resource not created for this run');
 return createdAt;
}

function checkEndpoint(value,id,expectedNamespace){
 let u;
 try{u=new URL(value);}catch{bad('invalid endpoint');}
 if(typeof value!=='string'||value.trim()!==value||u.protocol!=='grpcs:'||u.host!==host||u.username||u.password||u.pathname!=='/'||u.hash||
  u.searchParams.size!==1||!u.searchParams.has('database')||typeof expectedNamespace!=='string'||!resourceId.test(expectedNamespace))
  bad('invalid endpoint');
 const path=u.searchParams.get('database');
 if(path!=='/'+location+'/'+expectedNamespace+'/'+id)bad('foreign database path');
 return {endpoint:'grpcs://'+host,databasePath:path};
}

/** namespace is pinned independently from the returned endpoint; it is not the folder ID. */
export function checkManagedYdbReadback({run,databaseId,namespace,readback,now}={}){
 const window=buildRun(run);
 const createdAt=checkIdentity(window,databaseId,readback);
 if(!Number.isSafeInteger(now)||now<createdAt||now>=window.startedAt+maxWindow)bad('test window expired');
 if(readback.status!=='RUNNING'||!obj(readback.serverlessDatabase)||
  ['dedicatedDatabase','regionalDatabase','zonalDatabase'].some(k=>readback[k]!=null)||
  readback.assignPublicIps===true||readback.deletionProtection===true)bad('unexpected database configuration');
 const config=readback.serverlessDatabase;
 if(config.enableThrottlingRcuLimit!==true||config.throttlingRcuLimit!==rate||
  config.storageSizeLimit!==storage||(Object.hasOwn(config,'provisionedRcuLimit')&&config.provisionedRcuLimit!=='0'))bad('unverified cost controls');
 const backups=readback.backupConfig?.backupSettings??[];
 if(!Array.isArray(backups)||backups.some(x=>x?.type!=='SYSTEM'))bad('unexpected backup configuration');
 return {...checkEndpoint(readback.endpoint,databaseId,namespace),expiresAt:window.startedAt+maxWindow};
}

/** This identifies the disposable resource even when provisioning failed or the window expired.
 * It does NOT perform/authorize deletion. Never discover substitutes by name. */
export function checkManagedYdbCleanupTarget({run,databaseId,readback}={}){
 checkIdentity(buildRun(run),databaseId,readback);
 return {databaseId};
}
