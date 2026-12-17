/* Actual bundled Workers in local workerd via Miniflare. All HTTPS host names
 * are dispatchFetch identifiers; no external network, real secrets or deploy. */
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {readdir,readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import 'fake-indexeddb/auto';
import {IDBFactory} from 'fake-indexeddb';
import * as D from '../js/db.js';
import {defaultSettings} from '../js/model.js';
import {encryptBackup} from '../js/privacy.js';
import {appendGradeHistory,gradeState} from '../js/grade-history.js';
import {catalog} from '../js/health.js';
import {projectPlayerCard,projectProfilePhoto} from '../server/player-publication-gate.mjs';
import {BACKUP_VERSION} from '../js/backup.js';
import {digestToken} from '../server/cloudflare-protocol.mjs';
import {prepareNativeEncryptionCopy,activateNativeEncryption,openEncryptedStorage,exportEncryptedRecoveryCopy,recoverIntoEmptyEncryptedStorage,inspectEncryptedRecoveryCopy} from '../js/encrypted-storage.js';
import {projectScope,relayClient,deltaCandidateClient,prepareDeltaMigration,inspectDeltaMigrationDevice,freezeDeltaCandidateSource,commitDeltaMigration,cutoverDeltaCandidateDevice,activateDeltaCandidateMigration,finalizeDeltaCandidateDevice,rollbackDeltaCandidateDevice,sealDeltaMigrationRollback,deltaMigrationFenceClient,deltaCandidateSyncAdapter,prepareSync,executeSync,migrationBindingStatus,verifyLocalCheckpoint,readDeltaLab} from '../js/sync.js';

const [sourceDir,deltaDir]=process.argv.slice(2),entry=async dir=>{const js=(await readdir(dir)).filter(n=>/\.(m?js)$/.test(n));assert.equal(js.length,1,'Expected one bundled entrypoint in '+dir);return resolve(dir,js[0]);};
const sourceScript=await readFile(await entry(sourceDir),'utf8'),deltaScript=await readFile(await entry(deltaDir),'utf8'),dir=await mkdtemp(join(tmpdir(),'teachapp-v3-'));
const origin='https://app.example.com',sourceEndpoint='https://source.example.com',destinationEndpoint='https://delta.example.com',scopes=['school','coach'];
const tok=n=>n.repeat(43),sourceToken={school:tok('A'),coach:tok('B')},destinationToken={school:tok('C'),coach:tok('D')},sourceFenceToken={school:tok('E'),coach:tok('F')},destinationSealToken={school:tok('G'),coach:tok('H')};
const sourcePassword={school:'synthetic-school-source',coach:'synthetic-coach-source'},destinationPassword={school:'synthetic-school-dest',coach:'synthetic-coach-dest'},backupPassword='synthetic-migration-file-password',deviceBackupPassword='synthetic-independent-device-copy',passwords={school:'synthetic-v11-school-key',coach:'synthetic-v11-coach-key',workspace:'synthetic-v11-owner-key'};
const map=async fn=>Object.fromEntries(await Promise.all(scopes.map(async a=>[a,await fn(a)])));
const signing=await map(async()=>{const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);return {privateKey:await crypto.subtle.exportKey('jwk',pair.privateKey),publicKey:await crypto.subtle.exportKey('jwk',pair.publicKey)};});
const sourceVars={TEACHAPP_SYNC_ORIGIN:origin,TEACHAPP_SYNC_TOKEN_HASHES:JSON.stringify(await map(async a=>[await digestToken(sourceToken[a])])),TEACHAPP_SYNC_MIGRATION_CANDIDATE:'true',TEACHAPP_SYNC_MIGRATION_ENDPOINT:sourceEndpoint,TEACHAPP_SYNC_FENCE_HASHES:JSON.stringify(await map(a=>digestToken(sourceFenceToken[a]))),TEACHAPP_SYNC_ROLLBACK_VERIFY_KEYS:JSON.stringify(await map(a=>signing[a].publicKey))};
const targetVars={TEACHAPP_DELTA_CANDIDATE:'true',TEACHAPP_DELTA_ORIGIN:origin,TEACHAPP_DELTA_ENDPOINT:destinationEndpoint,TEACHAPP_DELTA_TOKEN_HASHES:JSON.stringify(await map(async a=>[await digestToken(destinationToken[a])])),TEACHAPP_DELTA_SEAL_HASHES:JSON.stringify(await map(a=>digestToken(destinationSealToken[a]))),TEACHAPP_DELTA_ROLLBACK_SIGN_KEYS:JSON.stringify(await map(a=>signing[a].privateKey))};
const start=(script,binding,className,bindings,persist)=>new Miniflare(convertV4MiniflareOptions({name:'teachapp-v3-'+persist,modules:true,script,compatibilityDate:'2026-11-01',bindings,durableObjects:{[binding]:{className,useSQLite:true}},resourcePersistencePath:join(dir,persist),enableDevRegistry:false,cf:false,upstream:persist==='source'?sourceEndpoint:destinationEndpoint,verbose:false}));
let source,target,access;
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};};
Object.defineProperty(globalThis,'localStorage',{value:store(),configurable:true,writable:true});
Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async(name,options,fn)=>fn({name})}},configurable:true});
const fetcher=(url,init={})=>{const u=new URL(url),worker=u.origin===sourceEndpoint?source:u.origin===destinationEndpoint?target:null;assert.ok(worker,'Unexpected origin '+u.origin);const headers=new Headers(init.headers);headers.set('Origin',origin);return worker.dispatchFetch(url,{...init,headers});};
const argsFor=area=>({area,sourceEndpoint,destinationEndpoint,sourceToken:sourceToken[area],destinationToken:destinationToken[area],sourcePassword:sourcePassword[area],destinationPassword:destinationPassword[area],backupPassword,protocolVersion:1,candidate:true,fetcher});
const clientFor=a=>deltaCandidateClient(destinationEndpoint,a,destinationToken[a],{confirmed:true,fetcher});
const empty=Object.fromEntries(Object.keys(D.SCHEMA).map(n=>[n,[]]));
const classRow={id:'c',name:'Synthetic class',gradeLevel:7};
const pupil={id:'s-private-v3-pupil',classId:classRow.id,fullName:'SYNTHETIC PRIVATE PUPIL'};
const lesson={id:'lesson-private-v3',classId:classRow.id,date:'2026-09-10'};
const mark={id:'mark-private-v3',studentId:pupil.id,lessonId:lesson.id,value:'4',source:'manual',flag:null};
const health={id:pupil.id,group:'synthetic-health-group',dateFrom:'2026-09-01',dateTo:null,updatedAt:'2026-09-10T12:00:00.000Z'};
const restriction={id:'school-private-v3-restriction',studentId:pupil.id,activityId:catalog[0].id,dateFrom:'2026-09-01',dateTo:null,type:'adapt'};
const team={id:'t',name:'Synthetic team',archived:false};
const athlete={id:'coach-private-v3-athlete',teamId:team.id,name:'SYNTHETIC PRIVATE ATHLETE',number:8,position:'setter',archived:false,
 restrictions:[{activityId:catalog[0].id,dateFrom:'2026-09-01',dateTo:null,type:'adapt'}]};
const training={id:'schedule-private-v3',teamId:team.id,date:'2026-09-10',time:'13:00',title:'SYNTHETIC PRIVATE TRAINING',minutes:60,
 exercises:[{name:'Private exercise',activityId:catalog[0].id,minutes:25}],roster:[athlete.id],attendance:{[athlete.id]:'limited'},effort:{[athlete.id]:{minutes:40,rpe:3}},held:true};
const match={id:'archive-private-v3',teamId:team.id,date:'2026-09-11',opponent:'Synthetic opponent',competition:'Synthetic competition',
 sets:[{ours:25,theirs:18},{ours:25,theirs:22}],roster:[athlete.id],stats:{[athlete.id]:{points:8,aces:2,attackKills:5,blocks:1}}};
const localDraft={id:'player-publication-draft:'+JSON.stringify([team.id,athlete.id]),allowed:true,number:8,reviewedAt:1000};
const history=[];
await appendGradeHistory({get:async()=>undefined,put:async r=>history.push(r)},{scope:'lesson',studentId:pupil.id,lessonId:lesson.id},gradeState(null),gradeState(mark));
const data={...empty,meta:[defaultSettings(),localDraft],classes:[classRow],students:[pupil],lessons:[lesson],marks:[mark],studentHealthProfiles:[health],activityRestrictions:[restriction],workRecords:history,
 coachTeams:[team],coachPlayers:[athlete],coachTrainings:[training],coachMatches:[match]};
const expected=Object.fromEntries(scopes.map(area=>[area,projectScope(data,area)]));
assert.doesNotMatch(JSON.stringify(expected.school),/PRIVATE ATHLETE|coach-private|player-publication-draft/);
assert.doesNotMatch(JSON.stringify(expected.coach),/PRIVATE PUPIL|s-private|mark-private|health-group|school-private-v3-restriction|player-publication-draft/);
async function checkScopedData(actual,expectedCoach=expected.coach){
 assert.deepEqual(projectScope(actual,'school'),expected.school);
 assert.deepEqual(projectScope(actual,'coach'),expectedCoach);
 // A migrated roster, its private stats, an expired permission, and a
 // local permission draft are not authority for publishing a profile.
 const restored=actual.coachPlayers.find(p=>p.id===athlete.id),record=actual.coachMatches.find(m=>m.id===match.id);
 const slot={active:true,publicTeam:'synthetic-team-public',publicSlot:'synthetic-slot-public',teamId:team.id,number:restored.number,
  athlete:restored,stats:record.stats[restored.id],consent:null};
 for(const consent of [null,localDraft,{allowed:true,playerId:restored.id,teamId:team.id,revision:1,grantedAt:1000,expiresAt:2000}]){
  assert.deepEqual(projectPlayerCard({...slot,consent},3000),{number:8});
  assert.equal(projectProfilePhoto({...slot,consent},3000),null);
 }
 const allowed={allowed:true,playerId:restored.id,teamId:team.id,revision:1,grantedAt:1000,expiresAt:4000};
 assert.deepEqual(projectPlayerCard({...slot,consent:allowed},3000),{number:8,name:athlete.name,position:athlete.position,stats:match.stats[athlete.id]});

}
async function seed(snapshot){const q=indexedDB.open('teachapp',10),db=await new Promise((resolve,reject)=>{q.onupgradeneeded=()=>{for(const [n,d] of Object.entries(D.SCHEMA)){const s=q.result.createObjectStore(n,{keyPath:d.keyPath});for(const [i,k,o] of d.indexes)s.createIndex(i,k,o||{});}};q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});await new Promise((resolve,reject)=>{const tx=db.transaction(Object.keys(D.SCHEMA),'readwrite');for(const [n,rows] of Object.entries(snapshot))for(const row of rows)tx.objectStore(n).add(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();}
async function fresh(){return exportEncryptedRecoveryCopy({data:await D.dumpAll(),backupPassword:deviceBackupPassword});}
try{
 source=start(sourceScript,'SNAPSHOTS','SyncSnapshot',sourceVars,'source');
 target=start(deltaScript,'DELTA_LEDGERS','DeltaLedger',targetVars,'target');
 const plans={};
 for(const a of scopes){
  const workspaceId=crypto.randomUUID(),envelope=await encryptBackup({app:'teachapp-sync',version:1,backupVersion:BACKUP_VERSION,area:a,workspaceId,revision:1,snapshot:projectScope(data,a)},sourcePassword[a]);
  assert.equal((await relayClient(sourceEndpoint,a,sourceToken[a],{fetcher}).put(0,envelope)).revision,1);
  data.meta.push({id:'sync-checkpoint-'+a,endpoint:sourceEndpoint,workspaceId,revision:1,envelope});
  plans[a]=await prepareDeltaMigration({...argsFor(a),current:data});assert.equal(plans[a].sourceRevision,1);
  assert.ok(!/PRIVATE PUPIL|PRIVATE ATHLETE|health-group|player-publication-draft/.test(JSON.stringify(plans[a].file)),'migration envelope must not contain plaintext');
 }
 await seed(data);const initialFile=await prepareNativeEncryptionCopy({backupPassword:deviceBackupPassword});
 await activateNativeEncryption({passwords,backupPassword:deviceBackupPassword,file:initialFile,checkpointPasswords:sourcePassword,confirmed:true});
 access=await openEncryptedStorage({passwords});D.configureEncryptedStorage({...access,isUnlocked:()=>!access.isClosed()});
 const gates=Object.fromEntries(scopes.map(a=>[a,{migrationId:plans[a].migrationId,anchorCommitment:plans[a].destinationAnchorCommitment}]));
 const vars={...targetVars,TEACHAPP_DELTA_MIGRATION_GATES:JSON.stringify(gates)};
 await target.dispose();target=start(deltaScript,'DELTA_LEDGERS','DeltaLedger',vars,'target');
 const operator=a=>({...argsFor(a),file:plans[a].file,current:data,sourceFenceToken:sourceFenceToken[a],destinationSealToken:destinationSealToken[a],sourceFenceId:plans[a].migrationId,expectedMigrationId:plans[a].migrationId,expectedSourceRevision:1,confirmed:true,backupVerified:true,allDevicesReconciled:true,sourceFrozen:true});
 const device=a=>{const {sourceFenceToken,destinationSealToken,current,...rest}=operator(a);return rest;};
 const wrong=data.meta.find(r=>r.id==='sync-checkpoint-school').envelope;
 await assert.rejects(clientFor('school').anchor(wrong),e=>e.status===423);
 await assert.rejects(clientFor('school').append(1,wrong),e=>e.status===423);
 // A UI confirmation is not proof of a clean local source. Neither
 // an offline grade nor a coach's unfinished draft may freeze the source.
 const dirtySchool={...data,marks:[{...mark,value:'5'}]};
 const dirtyCoach={...data,coachLive:[{id:'synthetic-unfinished'}]};
 const noSourceCheckpoint={...data,meta:data.meta.filter(row=>row.id!=='sync-checkpoint-school')};
 const journalBefore=await D.dumpAll();
 const checkDevice=(a,current)=>inspectDeltaMigrationDevice({...device(a),current,fetcher:()=>{throw Error('Local inspection attempted a network request');}});
 for(const a of scopes){const report=await checkDevice(a,journalBefore);assert.equal(report.ready,true);assert.equal(report.status,'clean-source');assert.equal(report.sourceRevision,1);assert.deepEqual(Object.keys(report).sort(),['area','localChanges','localRevision','ready','sourceRevision','status']);}
 assert.equal((await checkDevice('school',dirtySchool)).status,'local-changes');
 assert.equal((await checkDevice('school',noSourceCheckpoint)).status,'missing-checkpoint');
 await assert.rejects(checkDevice('coach',dirtyCoach),/черновики/);
 const sourceMeta=data.meta.find(row=>row.id==='sync-checkpoint-school');
 const substitute={...data,meta:data.meta.map(row=>row===sourceMeta?{...row,envelope:{...row.envelope,data:row.envelope.data.slice(0,-1)+(row.envelope.data.endsWith('A')?'B':'A')}}:row)};
 assert.equal((await checkDevice('school',substitute)).status,'checkpoint-mismatch');
 const {projectTidData}=await import('../js/tid-sync.js'),{tidDataDigest}=await import('../js/tid-v2-delta.js');
 const tidView=projectTidData(journalBefore),tidDigest=await tidDataDigest(tidView),tidBinding='a'.repeat(64);
 const tidEnvelope=await encryptBackup({app:'teachapp-tid-sync',version:1,backupVersion:BACKUP_VERSION,binding:tidBinding,revision:1,data:tidView},'synthetic-independent-tid-key');
 const tidMarkers=[
  {id:'sync-checkpoint-tid-v1',binding:tidBinding,revision:1,envelope:tidEnvelope,successfulAt:'2026-12-17T00:00:00Z'},
  {id:'sync-checkpoint-tid-v2',phase:'active',binding:tidBinding,generation:1,source:{kind:'new',binding:tidBinding,revision:1,digest:tidDigest},checkpoint:{binding:tidBinding,revision:1,data:tidView,digest:tidDigest},pending:null}
 ];
 for(const marker of tidMarkers){
  const linked={...journalBefore,meta:[...journalBefore.meta,marker]};
  for(const a of scopes){
   assert.equal((await checkDevice(a,linked)).status,'teachid-bound');
   await assert.rejects(freezeDeltaCandidateSource({...operator(a),current:linked}),/TeachID/);
   await assert.rejects(activateDeltaCandidateMigration({...operator(a),current:linked}),/TeachID/);
  }
  await D.syncTransaction('meta','readwrite',stores=>stores.meta.put(marker));
  try{
   for(const a of scopes){
    const d={...device(a),fetcher:()=>{throw Error('Incorrectly contacted the server');}};
    await assert.rejects(cutoverDeltaCandidateDevice(d),/TeachID/);
    await assert.rejects(finalizeDeltaCandidateDevice(d),/TeachID/);
    assert.deepEqual(await D.get('meta',marker.id),marker);
   }
  }finally{await D.syncTransaction('meta','readwrite',stores=>stores.meta.delete(marker.id));}
 }
 assert.deepEqual(await D.dumpAll(),journalBefore);
 console.log('DELTA V3 DEVICE PREFLIGHT PASS: authenticated offline checks for two areas, dirty checkpoint refusal, no database writes.');
 await assert.rejects(freezeDeltaCandidateSource({...operator('school'),current:noSourceCheckpoint}),/точную исходную контрольную точку/);
 await assert.rejects(freezeDeltaCandidateSource({...operator('school'),current:dirtySchool}),/локальные изменения/);
 await assert.rejects(freezeDeltaCandidateSource({...operator('coach'),current:dirtyCoach}),/черновики/);
 for(const a of scopes){
  assert.equal((await deltaMigrationFenceClient(operator(a)).get()).fence,null);
  assert.equal((await clientFor(a).head()).revision,0);
 }
 const unauth=await fetcher(destinationEndpoint+'/v3/delta/school/migration-activate',{method:'PUT',headers:{Authorization:'Bearer '+destinationToken.school,'Content-Type':'application/json'},body:JSON.stringify({...gates.school,expectedRevision:1})});assert.equal(unauth.status,401);
 for(const a of scopes){
  const op=operator(a);assert.equal((await freezeDeltaCandidateSource(op)).status,'source-frozen');
  await assert.rejects(relayClient(sourceEndpoint,a,sourceToken[a],{fetcher}).put(1,data.meta.find(r=>r.id==='sync-checkpoint-'+a).envelope),e=>e.code==='migration-frozen');
  assert.equal((await commitDeltaMigration(op)).status,'verified-fenced-copy');assert.equal((await commitDeltaMigration(op)).replayed,true);
  const d=device(a);assert.equal((await cutoverDeltaCandidateDevice({...d,confirmed:false})).status,'cutover-preview');
  await assert.rejects(cutoverDeltaCandidateDevice(d),/пароль/);
  const before=await fresh();assert.equal((await cutoverDeltaCandidateDevice({...d,deviceBackupFile:before,deviceBackupPassword})).status,'cutover-completed');
  assert.equal((await migrationBindingStatus(a)).status,'v3-pending');assert.equal((await D.get('meta','sync-checkpoint-'+a)).protocol,'delta-v3');
  await assert.rejects(finalizeDeltaCandidateDevice({...d,confirmed:false}),/Барьер/);
  const adapter=deltaCandidateSyncAdapter({...argsFor(a),endpoint:destinationEndpoint,token:destinationToken[a],password:destinationPassword[a],confirmed:true,readData:D.dumpAll});await assert.rejects(adapter.get(),/перенос/);
  await verifyLocalCheckpoint({area:a,data:await D.dumpAll(),password:destinationPassword[a]});
  const anchored=await readDeltaLab({area:a,client:clientFor(a),password:destinationPassword[a],current:data});
  assert.equal(anchored.revision,1);
  assert.deepEqual(anchored.snapshot,expected[a]);
 }
 // Verify durable gate cannot be bypassed by removing runtime configuration.
 await target.dispose();target=start(deltaScript,'DELTA_LEDGERS','DeltaLedger',targetVars,'target');
 await assert.rejects(clientFor('school').head(),e=>e.status===503);
 await target.dispose();target=start(deltaScript,'DELTA_LEDGERS','DeltaLedger',vars,'target');
 assert.equal((await clientFor('school').migrationStatus()).gate.active,false);
 // Exact independent recovery in a separate empty profile retains both pending bindings.
 await checkScopedData(await D.dumpAll());
 const pending=await fresh(),report=await inspectEncryptedRecoveryCopy({file:pending,backupPassword:deviceBackupPassword,checkpointPasswords:destinationPassword,current:await D.dumpAll()});assert.equal(report.pendingMigrations,2);assert.equal(report.checkpoints,2);assert.equal(report.currentVerified,true);assert.equal(report.activationAllowed,false);await assert.rejects(inspectEncryptedRecoveryCopy({file:pending,backupPassword:deviceBackupPassword,checkpointPasswords:{...destinationPassword,coach:'wrong-password-for-checkpoint'}}));
 const originalDB=indexedDB,originalStorage=localStorage;
 globalThis.indexedDB=new IDBFactory();globalThis.localStorage=store();
 try{await recoverIntoEmptyEncryptedStorage({passwords,backupPassword:deviceBackupPassword,file:pending,checkpointPasswords:destinationPassword,confirmed:true});
  const recovered=await openEncryptedStorage({passwords});try{const snapshot=await recovered.transaction(Object.keys(D.SCHEMA),'readonly',async stores=>Object.fromEntries(await Promise.all(Object.keys(D.SCHEMA).map(async key=>[key,await stores[key].getAll()]))));assert.equal(snapshot.meta.filter(r=>r.id.startsWith('sync-checkpoint-migration-')).length,2);await checkScopedData(snapshot);}finally{recovered.close();}
 }finally{globalThis.indexedDB=originalDB;globalThis.localStorage=originalStorage;}
 // Rollback school, including signed receipt and refusal of a tampered signature.
 const school=operator('school'),sd=device('school');
 assert.equal((await sealDeltaMigrationRollback(school)).status,'rollback-sealed');
 await assert.rejects(activateDeltaCandidateMigration(school),/закрыто/);
 const sb=await fresh();assert.equal((await rollbackDeltaCandidateDevice({...sd,deviceBackupPassword,deviceBackupFile:sb})).status,'rollback-completed');
 assert.equal((await migrationBindingStatus('school')).status,'none');
 const receipt=await clientFor('school').rollbackReceipt(),fence=deltaMigrationFenceClient(school),resume={expectedRevision:1,migrationId:plans.school.migrationId,confirmed:true,backupVerified:true,allDevicesReconciled:true};
 await assert.rejects(fence.resumeCloudflareSource({...resume,receipt:{...receipt,signature:'A'.repeat(86)}}),/HTTP 409/);
 assert.equal((await fence.resumeCloudflareSource({...resume,receipt})).fence,null);
 assert.equal((await relayClient(sourceEndpoint,'school',sourceToken.school,{fetcher}).put(1,wrong)).revision,2);
 // Activate coach. Once active even revision 1 may never be sealed.
 const coach=operator('coach'),cd=device('coach');
 assert.equal((await activateDeltaCandidateMigration(coach)).status,'activated');
 assert.equal((await activateDeltaCandidateMigration(coach)).replayed,true);
 await assert.rejects(sealDeltaMigrationRollback(coach),/Барьер/);
 await assert.rejects(finalizeDeltaCandidateDevice({...cd,deviceBackupPassword,deviceBackupFile:pending}),/устарела/);
 const cb=await fresh();assert.equal((await finalizeDeltaCandidateDevice({...cd,deviceBackupPassword,deviceBackupFile:cb})).status,'finalize-completed');
 await D.put('coachTeams',{id:'t',name:'Edited after activation',archived:false});
 const client=deltaCandidateSyncAdapter({endpoint:destinationEndpoint,area:'coach',token:destinationToken.coach,password:destinationPassword.coach,confirmed:true,readData:D.dumpAll,fetcher});
 const plan=await prepareSync({area:'coach',endpoint:destinationEndpoint,password:destinationPassword.coach,client});
 assert.equal((await executeSync({plan,choices:{},password:destinationPassword.coach,client,confirmed:true})).revision,2);
 assert.equal((await D.get('meta','sync-checkpoint-coach')).revision,2);
 const edited={...expected.coach,coachTeams:[{...team,name:'Edited after activation'}]};
 await checkScopedData(await D.dumpAll(),edited);
 const final=await readDeltaLab({area:'coach',client:clientFor('coach'),password:destinationPassword.coach,current:data});
 assert.equal(final.revision,2);assert.deepEqual(final.snapshot,edited);
 console.log('LINKED SCOPES PASS: preserved class/pupil/lesson/grade/history and team/player/training/archived match relationships; migrated private roster without consent projects jersey number only.');
 console.log('DELTA V3 MIGRATION PASS: actual local workerd HTTPS dispatch, pinned source and destination, durable gate, v11 CAS, independent pending recovery, signed rollback, activation and delta-only sync.');
}finally{access?.close();await Promise.allSettled([source?.dispose(),target?.dispose()]);await rm(dir,{recursive:true,force:true});}
