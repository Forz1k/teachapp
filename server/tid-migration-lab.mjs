/* 8.2.6 LAB: one atomic protocol fence in the same workspace SQLite transaction.
 * No production enablement. The Worker derives both keys; clients cannot select keys,
 * owner, scope, migration mode or supply arbitrary anchor/rollback ciphertext.
 */
import {createHash} from 'node:crypto';
import {deviceByHash} from './platform-devices.mjs';
import {tidEnvelopeValid,dispatchTidSync} from './tid-sync.mjs';
import {normalizeTidLedgerPacket,sealTidLedgerPacket,TID_LEDGER_LIMITS,tidEpochBoundary} from './tid-ledger-wire-lab.mjs';
import {normalizeTidBackup,sealTidBackup,openTidBackup} from './tid-backup-wire-lab.mjs';
import {dispatchTidLedgerLab} from './tid-ledger-lab.mjs';
import {dispatchTidBackupLab} from './tid-backup-lab.mjs';
import {decryptBackup,encryptBackup,encryptedEnvelopeBytes} from '../js/privacy.js';
import {BACKUP_VERSION} from '../js/backup.js';
import {checkedTidProjection,tidDataDigest} from '../tools/tid-delta-lab.mjs';
import {makeTidAnchor,recoverTidLedger} from '../tools/tid-ledger-recovery-lab.mjs';
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const bad=(status,error)=>({status,body:{error}}),ok=(body,status=200)=>({status,body});
const fingerprint=v=>createHash('sha256').update(JSON.stringify(v),'utf8').digest('hex');
const rid=()=>crypto.randomUUID().replaceAll('-','');
const scopeOf=(state,actor)=>JSON.stringify([state.id,actor.identityHash]);
const actorOf=(state,input,now)=>input.accountSync===true&&input.candidate===true&&input.identityProvider==='firebase'&&hash(input.epoch)&&state?.id===input.workspaceId?state.members.find(m=>m.role==='owner'&&m.identityHash===input.operatorIdentity&&deviceByHash(m,input.auth,now,input.epoch)):null;
export function tidV2LabAllowed(env,settings,origin){
 // This exact synthetic-only fence cannot be enabled on forz1k.github.io by a flag.
 return env.TEACHAPP_TID_V2_LAB_ENABLED==='true'&&settings?.candidate===true&&settings.origin==='https://platform-ui.example.invalid'&&settings.apiOrigin==='https://platform-api.example.invalid'&&origin===settings.origin&&settings.identity?.provider==='firebase'&&settings.identity?.projectId==='teachapp-synthetic';
}
// Separate physical acceptance Worker. Neither production nor the former
// iPhone preview can satisfy these pins, even if the flag is set by mistake.
export const TID82_PILOT=Object.freeze({origin:'https://teachapp-tid82-preview.pages.dev',apiOrigin:'https://teachapp-platform-8-2-pilot.forzik.workers.dev',workspace:'teachapp-82-pilot',projectId:'teachapp-96626'});
export function tidV2PilotBoundary(env){
 return env.TEACHAPP_PLATFORM_ORIGIN===TID82_PILOT.origin||env.TEACHAPP_PLATFORM_API_ORIGIN===TID82_PILOT.apiOrigin;
}
export function tidV2PilotWorkspaceAllowed(env,settings,workspace){
 return !tidV2PilotBoundary(env)||settings?.candidate===true&&settings.origin===TID82_PILOT.origin&&settings.apiOrigin===TID82_PILOT.apiOrigin&&!settings.previewOrigin&&settings.identity?.provider==='firebase'&&settings.identity.projectId===TID82_PILOT.projectId&&workspace===TID82_PILOT.workspace;
}
export function tidV2PilotAllowed(env,settings,origin,workspace){
 return env.TEACHAPP_TID_V2_PILOT_ENABLED==='true'&&tidV2PilotBoundary(env)&&tidV2PilotWorkspaceAllowed(env,settings,workspace)&&origin===TID82_PILOT.origin;
}
// A separate operator-reviewed deployment path. A LAB/pilot flag, an
// unreviewed configuration, the old preview and all other workspaces remain off.
export const TID82_PRODUCTION=Object.freeze({origin:'https://forz1k.github.io',apiOrigin:'https://teachapp-platform-https-candidate.forzik.workers.dev',workspace:'teachapp',projectId:'teachapp-96626',appPath:'/teachapp/'});
export function tidV2ProductionConfigured(env){
 const p=TID82_PRODUCTION;
 return env.TEACHAPP_TID_V2_PRODUCTION_ENABLED==='true'&&hash(env.TEACHAPP_TID_V2_REVIEW_DIGEST)&&env.TEACHAPP_PLATFORM_ORIGIN===p.origin&&env.TEACHAPP_PLATFORM_API_ORIGIN===p.apiOrigin;
}
export function tidV2ProductionAllowed(env,settings,origin,workspace){
 const p=TID82_PRODUCTION;
 return tidV2ProductionConfigured(env)&&settings?.candidate===true&&settings.origin===p.origin&&settings.apiOrigin===p.apiOrigin&&settings.identity?.provider==='firebase'&&settings.identity.projectId===p.projectId&&origin===p.origin&&workspace===p.workspace;
}
export function tidMigrationSqlStorage(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS tid_migration_lab (scope TEXT PRIMARY KEY, mode TEXT NOT NULL, v1_tag TEXT NOT NULL, v2_binding TEXT NOT NULL, source_revision INTEGER NOT NULL, source_digest TEXT NOT NULL, anchor_digest TEXT NOT NULL, rollback_revision INTEGER)');
 return {
  get(scope){const r=sql.exec('SELECT mode,v1_tag AS v1Tag,v2_binding AS v2Binding,source_revision AS sourceRevision,source_digest AS sourceDigest,anchor_digest AS anchorDigest,rollback_revision AS rollbackRevision FROM tid_migration_lab WHERE scope=?',scope).toArray()[0]??null;
   if(r&&(!['v2','rolled-back'].includes(r.mode)||!hash(r.v1Tag)||!hash(r.v2Binding)||!rev(r.sourceRevision)||r.sourceRevision<1||!hash(r.sourceDigest)||!hash(r.anchorDigest)||(r.mode==='v2'?r.rollbackRevision!==null:r.rollbackRevision!==r.sourceRevision+1)))throw Error('migration fence corrupted');return r;
  },
  activate(scope,r){sql.exec('INSERT INTO tid_migration_lab(scope,mode,v1_tag,v2_binding,source_revision,source_digest,anchor_digest,rollback_revision) VALUES(?,?,?,?,?,?,?,NULL)',scope,'v2',r.v1Tag,r.v2Binding,r.sourceRevision,r.sourceDigest,r.anchorDigest);},
  rollback(scope,revision){sql.exec("UPDATE tid_migration_lab SET mode='rolled-back',rollback_revision=? WHERE scope=? AND mode='v2'",revision,scope);}
 };
}
// Explicit historical envelope parser. Strict projection refuses LIVE/local settings.
export async function openTidV1MigrationSnapshot(row,key){
 check(row&&rev(row.revision)&&row.revision>0&&tidEnvelopeValid(row.envelope)&&hash(key?.tag)&&hash(key?.key),'invalid v1 snapshot');
 const p=await decryptBackup(row.envelope,key.key);
 check(exact(p,['app','version','backupVersion','binding','revision','data'])&&p.app==='teachapp-tid-sync'&&p.version===1&&p.backupVersion===BACKUP_VERSION&&p.binding===key.tag&&p.revision===row.revision,'v1 snapshot mismatch');
 return checkedTidProjection(p.data);
}
const sourceRow=(v1,actor,key)=>{
 const head=v1.head(actor.identityHash);
 if(!head||head.tag!==key.tag||!rev(head.revision)||head.revision<1)return null;
 return {revision:head.revision,envelope:v1.read(actor.identityHash,head)};
};
const validConfirm=b=>exact(b,['expectedRevision','expectedDigest','confirmed','backupVerified'])&&rev(b.expectedRevision)&&b.expectedRevision>0&&hash(b.expectedDigest)&&b.confirmed===true&&b.backupVerified===true;
const sameHead=(a,b)=>a&&b&&['binding','revision','anchorRevision','count','bytes'].every(k=>a[k]===b[k]);
// This function performs async cryptography outside SQLite transaction. The
// prepared result is server-local, never accepted from an HTTP request.
// Every state/read precondition is rechecked by dispatchTidProtocol in its
// final synchronous transaction, so a concurrent old/new client cannot fork.
// Only public, synthetic bytes are used; never send account keys or snapshot
// contents to another service. The same legacy codec is used for rollback.
// Cache the completed result per isolate. Do not share an in-flight crypto
// promise between requests; Workers isolate async work by request.
export function createTidLegacyCryptoCheck({seal=encryptBackup,open=decryptBackup}={}){
 let result;
 return async()=>{
  if(result!==undefined)return result;
  try{
   const password='tid-v1-compatibility-public-probe',marker='legacy-rollback-readiness-v1';
   const packet=await seal({marker},password);
   result=Boolean(tidEnvelopeValid(packet)&&(await open(packet,password))?.marker===marker);
  }catch{result=false;}
  return result;
 };
}
const legacyCryptoReady=createTidLegacyCryptoCheck();
export async function prepareTidProtocolTransition({input,keys,access,readState,transaction,now,checkLegacyCrypto=legacyCryptoReady}){
 const path=input.path;
 if(!['account-sync/v2/migrate','account-sync/v2/rollback','account-sync/v2/compact'].includes(path)||input.method!=='POST')return null;
 if(!input.tidV2Lab||!keys.v1||!keys.v2)return {error:bad(404,'tid-v2-disabled')};
 if(!validConfirm(input.body))return {error:bad(400,'confirmation')};
 const captured=transaction(()=>{
  const state=readState(),actor=actorOf(state,input,now);
  if(!actor)return {error:bad(401,'unauthorized')};
  const scope=scopeOf(state,actor),marker=access.migration.get(scope),h=access.ledger.head(scope);
  const source=sourceRow(access.v1,actor,keys.v1);
  if(!source)return {error:bad(409,'v1-source-unavailable')};
  if(path.endsWith('/migrate')){
   if(marker||h||access.backup.list(scope).length)return {error:bad(409,'migration-already-started')};
   if(source.revision!==input.body.expectedRevision)return {error:bad(409,'revision')};
   return {scope,source};
  }
  if(marker?.mode!=='v2'||marker.v1Tag!==keys.v1.tag||marker.v2Binding!==keys.v2.binding||source.revision!==marker.sourceRevision||fingerprint(source.envelope)!==marker.sourceDigest||!h||h.binding!==keys.v2.binding||h.revision!==input.body.expectedRevision)return {error:bad(409,'revision-or-fence')};
  if(!rev(h.anchorRevision)||h.anchorRevision<1||h.anchorRevision>h.revision||h.revision>TID_LEDGER_LIMITS.receipts||h.revision-h.anchorRevision+1>TID_LEDGER_LIMITS.entries||h.count!==h.revision-h.anchorRevision+1)return {error:bad(409,'invalid-ledger-head')};
  if(path.endsWith('/compact')&&(h.count<2&&!tidEpochBoundary(h.revision)||h.revision>=TID_LEDGER_LIMITS.receipts))return {error:bad(409,'compaction-unavailable')};
  const copy=path.endsWith('/compact')?access.backup.list(scope).find(r=>r.revision===h.revision):null;
  if(path.endsWith('/compact')&&!copy)return {error:bad(409,'current-backup-required')};
  const backup=copy?access.backup.read(scope,copy.id):null;
  const entries=[];
  for(let r=h.anchorRevision;r<=h.revision;r++){const row=access.ledger.entry(scope,r);if(!row)throw Error('missing ledger entry');entries.push(row);}
  return {scope,source,marker,head:h,entries,backup};
 });
 if(captured.error)return captured;
 // A switch must not open v2 if this runtime cannot write and read v1 again.
 if(!path.endsWith('/compact')&&!await checkLegacyCrypto())return {error:bad(503,'tid-legacy-crypto-unavailable')};
 try{
  if(path.endsWith('/migrate')){
   const data=await openTidV1MigrationSnapshot(captured.source,keys.v1),digest=await tidDataDigest(data);
   if(digest!==input.body.expectedDigest)return {error:bad(409,'data-changed')};
   const value=await makeTidAnchor(data,{binding:keys.v2.binding,revision:1});
   const anchor=normalizeTidLedgerPacket(await sealTidLedgerPacket(value,keys.v2.key,{binding:keys.v2.binding,requestId:rid(),kind:'anchor',expectedRevision:0}),keys.v2.binding);
   const backup=normalizeTidBackup(await sealTidBackup({format:1,binding:keys.v2.binding,revision:1,digest,data},keys.v2.key,{binding:keys.v2.binding,requestId:rid(),revision:1}),keys.v2.binding);
   check(anchor&&backup,'migration packet limit');
   return {kind:'migrate',scope:captured.scope,sourceRevision:captured.source.revision,sourceDigest:fingerprint(captured.source.envelope),anchorDigest:digest,anchor,backup};
  }
  const h=captured.head,rows=new Map(captured.entries.map(r=>[r.revision,r]));
  const cp=await recoverTidLedger({...keys.v2,getHead:async()=>h,getEntry:async r=>({status:200,body:rows.get(r)})});
  if(cp.digest!==input.body.expectedDigest)return {error:bad(409,'data-changed')};
  if(path.endsWith('/compact')){
   const row=captured.backup,value=await openTidBackup(row.packet,keys.v2.key,keys.v2.binding);
   check(exact(value,['format','binding','revision','digest','data'])&&value.format===1&&value.binding===keys.v2.binding&&value.revision===h.revision&&value.digest===cp.digest&&await tidDataDigest(value.data)===cp.digest,'backup mismatch');
   const anchor=normalizeTidLedgerPacket(await sealTidLedgerPacket(await makeTidAnchor(cp.data,{binding:keys.v2.binding,revision:h.revision+1}),keys.v2.key,{binding:keys.v2.binding,requestId:rid(),kind:'compact',expectedRevision:h.revision}),keys.v2.binding);
   check(anchor,'compaction size');
   return {kind:'compact',scope:captured.scope,sourceRevision:captured.source.revision,sourceDigest:fingerprint(captured.source.envelope),head:h,digest:cp.digest,backupId:row.id,backupFingerprint:fingerprint(row.packet),anchor};
  }
  const revision=captured.source.revision+1;
  check(rev(revision),'revision limit');
  const value={app:'teachapp-tid-sync',version:1,backupVersion:BACKUP_VERSION,binding:keys.v1.tag,revision,data:cp.data};
  check(encryptedEnvelopeBytes(value)+100<=8*1024*1024,'rollback packet limit');
  const envelope=await encryptBackup(value,keys.v1.key);
  return {kind:'rollback',scope:captured.scope,sourceRevision:captured.source.revision,sourceDigest:fingerprint(captured.source.envelope),head:h,digest:cp.digest,envelope,revision};
 }catch{return {error:bad(409,'transition-data-invalid-or-too-large')};}
}
// Must be invoked inside the same transaction as membership and rate checks.
// ledger and backup adapters here use the already-open outer transaction.
export function dispatchTidProtocol({state,input,keys,access,prepared,now}){
 if(!keys.v1)return bad(404,'tid-sync-disabled');
 const actor=actorOf(state,input,now);
 if(!actor)return bad(401,'unauthorized');
 const scope=scopeOf(state,actor),marker=access.migration.get(scope),v2=input.path.startsWith('account-sync/v2/');
 if(!v2){
  // Never silently fall back if the flag is disabled after a migration.
  if(marker?.mode==='v2'||!marker&&access.ledger.head(scope))return bad(409,'tid-v2-active');
  if(marker&&marker.v1Tag!==keys.v1?.tag)return bad(409,'tid-key-changed');
  return dispatchTidSync(state,input,keys.v1,access.v1,now);
 }
 if(!input.tidV2Lab||!keys.v1||!keys.v2)return bad(404,'tid-v2-disabled');
 if(marker&&(marker.v1Tag!==keys.v1.tag||marker.v2Binding!==keys.v2.binding))return bad(409,'tid-key-changed');
 const head=access.ledger.head(scope),path=input.path.slice('account-sync/v2/'.length);
 if(path==='status'&&input.method==='GET'){
  if(!marker&&head)return bad(409,'fence-inconsistent');
  return ok({mode:marker?.mode??'v1',sourceBinding:marker?.v1Tag??keys.v1.tag,sourceRevision:marker?.sourceRevision??access.v1.head(actor.identityHash)?.revision??0,anchorDigest:marker?.anchorDigest??null,revision:head?.revision??0,rollbackRevision:marker?.rollbackRevision??null});
 }
 if(['migrate','rollback','compact'].includes(path)&&input.method==='POST'){
  if(prepared?.error)return prepared.error;
  if(!validConfirm(input.body)||prepared?.kind!==path||prepared.scope!==scope)return bad(409,'transition-not-prepared');
  const source=sourceRow(access.v1,actor,keys.v1);
  if(!source||source.revision!==prepared.sourceRevision||fingerprint(source.envelope)!==prepared.sourceDigest)return bad(409,'revision');
  if(path==='migrate'){
   if(marker||head||access.backup.list(scope).length||input.body.expectedRevision!==source.revision||input.body.expectedDigest!==prepared.anchorDigest)return bad(409,'migration-already-started-or-changed');
   const {anchor,backup}=prepared;
   access.ledger.append(scope,keys.v2.binding,1,anchor,{revision:0,anchorRevision:0,count:0,bytes:0});
   access.backup.insert(scope,keys.v2.binding,backup,now);
   access.migration.activate(scope,{v1Tag:keys.v1.tag,v2Binding:keys.v2.binding,sourceRevision:source.revision,sourceDigest:prepared.sourceDigest,anchorDigest:prepared.anchorDigest});
   return ok({mode:'v2',sourceRevision:source.revision,revision:1,anchorDigest:prepared.anchorDigest},201);
  }
  if(marker?.mode!=='v2'||!sameHead(head,prepared.head)||input.body.expectedRevision!==head.revision||input.body.expectedDigest!==prepared.digest||source.revision!==marker.sourceRevision||fingerprint(source.envelope)!==marker.sourceDigest)return bad(409,'revision-or-fence');
  if(path==='compact'){
   const copy=access.backup.read(scope,prepared.backupId);
   if(!copy||copy.revision!==head.revision||fingerprint(copy.packet)!==prepared.backupFingerprint||head.count<2&&!tidEpochBoundary(head.revision)||head.revision>=TID_LEDGER_LIMITS.receipts)return bad(409,'backup-or-head-changed');
   access.ledger.append(scope,keys.v2.binding,head.revision+1,prepared.anchor,head);
   return ok({revision:head.revision+1,anchorRevision:head.revision+1,digest:prepared.digest},201);
  }
  access.v1.write(actor.identityHash,keys.v1.tag,prepared.revision,prepared.envelope);
  access.migration.rollback(scope,prepared.revision);
  return ok({mode:'rolled-back',revision:prepared.revision,retainedV2Revision:head.revision});
 }
 // A rolled-back ledger is immutable. Owners may authenticate the exact
 // pending ciphertext against its retained receipt, even after compaction.
 // No append, nonce reservation or other ledger mutation is possible here.
 if(['rollback-key','rollback-receipt'].includes(path)){
  if(marker?.mode!=='rolled-back'||!head||head.binding!==keys.v2.binding)return bad(409,'tid-v2-inactive');
  if(path==='rollback-key'&&input.method==='GET')return ok({...keys.v2,revision:head.revision});
  if(path!=='rollback-receipt'||input.method!=='POST')return bad(405,'method');
  const n=normalizeTidLedgerPacket(input.body,keys.v2.binding);
  if(!n||!['anchor','delta'].includes(n.packet.kind))return bad(400,'packet');
  const p=n.packet,prior=access.ledger.request(scope,p.requestId);
  if(!prior){
   if(access.ledger.hasIv(scope,p.iv))return bad(409,'nonce-reused');
   return bad(409,'revision');
  }
  if(prior.digest!==createHash('sha256').update(n.serialized,'utf8').digest('hex'))return bad(409,'request-id-reused');
  if(prior.revision!==p.expectedRevision+1||prior.revision>head.revision)throw Error('ledger receipt corrupted');
  return ok({revision:prior.revision,headRevision:head.revision,replayed:true});
 }
 if(marker?.mode!=='v2'||!head||head.binding!==keys.v2.binding)return bad(409,'tid-v2-inactive');
 if(path==='key'&&input.method==='GET')return ok({...keys.v2,revision:head.revision});
 if(path==='source-key'&&input.method==='GET'){
  const source=sourceRow(access.v1,actor,keys.v1);
  if(!source||source.revision!==marker.sourceRevision||fingerprint(source.envelope)!==marker.sourceDigest)return bad(409,'migration-source-changed');
  return ok({binding:keys.v1.tag,key:keys.v1.key,revision:source.revision});
 }
 // Trusted route mapping, never trust lab/compaction flags supplied by clients.
 const mapped={...input,lab:true,path};
 if(path==='head'||path==='append'||/^entry\/[1-9][0-9]{0,5}$/.test(path)){
  if(path==='append'&&input.body?.kind==='compact')return bad(409,'compaction-requires-verified-backup');
  if(path.startsWith('entry/')){mapped.path='entry';mapped.revision=Number(path.slice(6));}
  return dispatchTidLedgerLab({input:mapped,binding:keys.v2.binding,loadState:()=>state,storage:access.ledger,now});
 }
 if(path==='backups'&&input.method==='GET'||path==='backup'&&input.method==='PUT'||/^backup\/[a-f0-9]{32}$/.test(path)&&input.method==='GET'||path==='backup/prune'&&input.method==='POST'){
  if(path==='backups'){mapped.path='list';}
  else if(path==='backup/prune'&&input.method==='POST'){
   // Keep the migration baseline available to prepared devices indefinitely.
   if(access.backup.list(scope).some(r=>r.revision===1&&r.id===input.body?.id))return bad(409,'migration-backup-protected');
   mapped.path='copy';mapped.method='DELETE';
  }
  else {mapped.path='copy';if(path.startsWith('backup/'))mapped.id=path.slice(7);}
  return dispatchTidBackupLab({input:mapped,binding:keys.v2.binding,loadState:()=>state,ledger:access.ledger,storage:access.backup,now});
 }
 return bad(404,'route');
}
