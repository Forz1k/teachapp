/* Exact bundled HTTPS candidate in local workerd. All provider requests
 * intercepted; no cloud configuration, actual identity provider or real data. */
import assert from 'node:assert/strict';
import {Miniflare,Response,convertV4MiniflareOptions} from 'miniflare';
import {readdir,readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {encryptBackup,decryptBackup} from '../js/privacy.js';
import {BACKUP_VERSION} from '../js/backup.js';
import {SCHEMA} from '../js/db.js';
import {defaultSettings} from '../js/model.js';
import {projectTidData} from '../js/tid-sync.js';
import {recoverTidLedger} from '../js/tid-v2-recovery.js';
import {tidDataDigest,buildTidDelta} from './tid-delta-lab.mjs';
import {sealTidLedgerPacket} from '../server/tid-ledger-wire-lab.mjs';
import {verifyTidBackup} from './tid-backup-client-lab.mjs';
import {digestToken} from '../server/cloudflare-protocol.mjs';
import {createPairingRequest,approvePairing,receivePairing} from '../js/account-pairing.js';
import {FIREBASE_JWKS} from '../server/platform-firebase-identity.mjs';
import {startMigrationQaHttps} from './platform-migration-https-qa.mjs';
import {TID82_PILOT as pilot,TID82_PRODUCTION as production} from '../server/tid-migration-lab.mjs';
const soakMs=Number(process.env.TEACHAPP_PROTECTED_SOAK_MS??0);
const gradeReviewQa=process.env.TEACHAPP_GRADE_REVIEW_QA==='1';
const rollbackQa=process.env.TEACHAPP_PROTECTED_ROLLBACK_QA==='1';
assert.ok(Number(gradeReviewQa)+Number(rollbackQa)+Number(soakMs>0)<=1,'Run grade review, rollback and soak separately');
assert.ok(Number.isInteger(soakMs)&&(soakMs===0||soakMs===30000||soakMs===3600000),'Use the quick 30 s rehearsal or the full 60 min synthetic soak');
const [bundle]=process.argv.slice(2),entries=(await readdir(bundle)).filter(n=>/\.(m?js)$/.test(n));assert.equal(entries.length,1);
const script=await readFile(resolve(bundle,entries[0]),'utf8'),dir=await mkdtemp(join(tmpdir(),'teachapp-platform-candidate-'));
const apiOrigin='https://platform-api.example.invalid',origin='https://platform-ui.example.invalid',issuer='https://identity.example.invalid/',audience='teachapp-candidate',clientId='candidate-test';
const random=()=>Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),root=random(),backup=random(),storage=random();
const signing=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const pub=await crypto.subtle.exportKey('jwk',signing.publicKey),vapid=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),vapidJwk=await crypto.subtle.exportKey('jwk',vapid.privateKey);
const bindings={TEACHAPP_PLATFORM_STAGE:'candidate',TEACHAPP_PLATFORM_ORIGIN:origin,TEACHAPP_PLATFORM_API_ORIGIN:apiOrigin,TEACHAPP_PLATFORM_ROOT_HASH:await digestToken(root),TEACHAPP_PLATFORM_OPERATOR_IDENTITY:await digestToken(JSON.stringify([issuer,'owner'])),TEACHAPP_PLATFORM_IDENTITY:JSON.stringify({issuer,audience,clientId,key:{kty:'RSA',kid:'candidate',n:pub.n,e:pub.e,alg:'RS256',use:'sig'}}),TEACHAPP_PLATFORM_BACKUP_KEY:backup,TEACHAPP_PLATFORM_PUSH_ENABLED:'true',TEACHAPP_PLATFORM_PUSH_STORAGE_KEY:storage,TEACHAPP_PLATFORM_PUSH_CONTACT:'mailto:lab@example.invalid',TEACHAPP_PLATFORM_PUSH_PROVIDERS:JSON.stringify([{origin:'https://fcm.googleapis.com',prefix:'/fcm/send/'}]),TEACHAPP_PLATFORM_VAPID_PRIVATE_JWK:JSON.stringify(Object.fromEntries(['kty','crv','x','y','d'].map(k=>[k,vapidJwk[k]])))};
let signingKid='candidate';
const b64=v=>Buffer.from(v).toString('base64url'),encode=v=>b64(JSON.stringify(v));
async function token(sub,extra={}){
 const t=Math.floor(Date.now()/1000),unsigned=encode({alg:'RS256',kid:signingKid,typ:'at+jwt'})+'.'+encode({iss:issuer,aud:audience,client_id:clientId,sub,jti:crypto.randomUUID(),iat:t,exp:t+300,...extra});
 return unsigned+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',signing.privateKey,new TextEncoder().encode(unsigned)));
}
const endpoint='https://fcm.googleapis.com/fcm/send/synthetic-candidate',sent=[];
let firebaseKeyReads=0,revokedSince=0,disabledUid=null;
const createRuntime=()=>new Miniflare(convertV4MiniflareOptions({name:'teachapp-platform-candidate',modules:true,script,compatibilityDate:'2026-11-01',compatibilityFlags:['nodejs_compat'],bindings,durableObjects:{WORKSPACES:{className:'PlatformWorkspace',useSQLite:true},INGRESS:{className:'PlatformIngress',useSQLite:true}},ratelimits:{EDGE_LIMIT:{namespace_id:'80000601',simple:{limit:120,period:60}}},resourcePersistencePath:dir,enableDevRegistry:false,cf:{colo:'TST',country:'GB'},upstream:bindings.TEACHAPP_PLATFORM_API_ORIGIN,verbose:false,outboundService:async req=>{
  if(new URL(req.url).origin==='https://www.googleapis.com'&&decodeURIComponent(new URL(req.url).pathname)===new URL(FIREBASE_JWKS).pathname){assert.equal(req.method,'GET');assert.equal(req.headers.get('Authorization'),null);firebaseKeyReads++;return new Response(JSON.stringify({keys:[{kid:'firebase-test',kty:'RSA',alg:'RS256',use:'sig',e:pub.e,n:pub.n}]}),{headers:{'Cache-Control':'public, max-age=300','Content-Type':'application/json'}});}
  if(new URL(req.url).origin==='https://identitytoolkit.googleapis.com'&&new URL(req.url).pathname==='/v1/accounts:lookup'){
   assert.equal(req.method,'POST');assert.equal(new URL(req.url).searchParams.get('key'),'synthetic_public_key');const {idToken}=await req.json(),claims=JSON.parse(Buffer.from(idToken.split('.')[1],'base64url').toString('utf8'));return new Response(JSON.stringify({users:[{localId:claims.sub,validSince:String(revokedSince),disabled:claims.sub===disabledUid}]}),{headers:{'Content-Type':'application/json'}});
  }
  const bytes=new Uint8Array(await req.arrayBuffer());
  sent.push({url:req.url,method:req.method,encoding:req.headers.get('Content-Encoding'),authorization:req.headers.get('Authorization'),bytes});
  return new Response(null,{status:req.url===endpoint?201:403});
}}));
let mf=createRuntime();
let closedMigrationHttps=null;
async function call(w,path,secret,method='GET',body){
 const route='/v1/workspaces/'+w+'/'+path;
 const init={method,headers:{Origin:origin,'CF-Connecting-IP':w==='tid-migrate'?'192.0.2.11':w==='tid-ui'?'192.0.2.20':w==='tid-main'?'192.0.2.30':'192.0.2.10',Authorization:'Bearer '+secret,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})};
 const res=await (w==='tid-migrate'&&closedMigrationHttps?closedMigrationHttps.fetch(route,init):mf.dispatchFetch(apiOrigin+route,init));
 return {status:res.status,...await res.json()};
}
try{
 const health=await mf.dispatchFetch(apiOrigin+'/healthz');assert.equal(health.status,200);assert.deepEqual(await health.json(),{status:'candidate-ready',tidSync:'disabled'});
 assert.equal((await call('w','bootstrap',root,'POST',{name:'Blocked raw bootstrap'})).status,401);
 const ownerJwt=await token('owner'),athleteJwt=await token('athlete',{role:'owner'}),stranger=await token('stranger');
 assert.equal((await call('w','identity/bootstrap',stranger,'POST',{credential:root,name:'Blocked'})).status,401);
 const owner=await call('w','identity/bootstrap',ownerJwt,'POST',{credential:root,name:'Synthetic HTTPS'});assert.equal(owner.status,201,JSON.stringify({status:owner.status,error:owner.error}));assert.equal(owner.member.role,'owner');
 assert.equal((await call('w','owner/recovery',owner.token,'POST',{recoveryHash:await digestToken(random()),expectedVersion:0})).status,200);
 assert.equal((await call('w','identity/bind',ownerJwt,'POST',{credential:owner.token})).status,401);
 assert.equal((await call('w','teams',owner.token,'POST',{id:'t',name:'Team',players:[{id:'p',name:'Player',number:1}]})).status,201);
 const invite=await call('w','invite',owner.token,'POST',{role:'athlete',teamId:'t',athleteId:'p',matchId:null});assert.equal(invite.status,201);
 let member=await call('w','identity/redeem',athleteJwt,'POST',{credential:invite.invite});assert.equal(member.status,201);assert.equal(member.member.role,'athlete');
 assert.equal((await call('w','identity/session',athleteJwt,'POST',{})).status,401);assert.equal((await call('w','me',member.token)).status,200);
 assert.equal((await call('w','members',member.token)).status,403);assert.equal((await call('other','identity/session',athleteJwt,'POST',{})).status,401);
 assert.equal((await call('w','notification-lab',member.token)).status,404);
 const state=await call('w','notification/provider',member.token);assert.equal(state.status,200);assert.equal(state.enabled,false);
 const receiver=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']),sub={endpoint,p256dh:b64(await crypto.subtle.exportKey('raw',receiver.publicKey)),auth:b64(crypto.getRandomValues(new Uint8Array(16))),expirationTime:null};
 assert.equal((await call('w','notification/provider',member.token,'PUT',{expectedRevision:0,subscription:{...sub,endpoint:'https://other.invalid/synthetic'}})).status,400);
 const enabled=await call('w','notification/provider',member.token,'PUT',{expectedRevision:0,subscription:sub});assert.equal(enabled.status,200);assert.equal(enabled.enabled,true);
 const renewal=await token('athlete'),concurrent=await Promise.all([call('w','identity/session',renewal,'POST',{}),call('w','identity/session',renewal,'POST',{})]);assert.deepEqual(concurrent.map(x=>x.status).sort(),[200,401]);const refreshed=concurrent.find(x=>x.status===200);assert.equal(refreshed.status,200);assert.equal((await call('w','me',member.token)).status,401);member=refreshed;assert.equal((await call('w','notification/provider',member.token)).enabled,true);
 const profile={expectedRevision:0,goals:[{id:'g',name:'Synthetic goal',status:'active',to:'2026-12-01'}],assignments:[],schedule:[]};
 assert.equal((await call('w','teams/t/athletes/p',owner.token,'PUT',profile)).status,200);
 const queued=await call('w','notification/provider/inbox',member.token);assert.equal(queued.pending,true,'Profile write must enqueue a notice');
 for(let i=0;i<100&&!sent.length;i++)await sleep(200);
 if(!sent.length){
  // Only synthetic status is printed, never ciphertext, endpoint, identity or credentials.
  for(const file of await readdir(dir,{recursive:true})){if(!file.endsWith('.sqlite'))continue;let db;try{db=new DatabaseSync(resolve(dir,file),{readOnly:true});const row=db.prepare('SELECT body FROM workspace_state WHERE id=1').get();const state=JSON.parse(row.body);console.log('Synthetic delivery diagnostic:',state.members.filter(m=>m.role==='athlete').map(m=>({pending:m.notificationLab?.notice?.pending,phase:m.notificationLab?.notice?.delivery?.phase??'ready',attempt:m.notificationLab?.notice?.delivery?.attempt??0})));}catch{}finally{db?.close();}}
 }
 assert.equal(sent.length,1,'Expected one background provider attempt');assert.equal(sent[0].url,endpoint);assert.equal(sent[0].method,'POST');assert.equal(sent[0].encoding,'aes128gcm');assert.match(sent[0].authorization,/^vapid t=/);assert.ok(sent[0].bytes.length>86);assert.ok(!Buffer.from(sent[0].bytes).includes(Buffer.from('Synthetic goal')));
 const inbox=await call('w','notification/provider/inbox',member.token);assert.equal(inbox.pending,true);
 assert.equal((await call('w','notification/provider/ack',member.token,'POST',{expectedRevision:inbox.revision,sequence:inbox.sequence})).pending,false);
 assert.equal((await call('w','notification/provider',member.token,'PUT',{expectedRevision:enabled.revision,subscription:null})).enabled,false);
 assert.equal((await call('w','teams/t/athletes/p',owner.token,'PUT',{...profile,expectedRevision:1})).status,200);
 await sleep(2500);assert.equal(sent.length,1);
 const copy=await call('w','workspace/backup',owner.token);assert.equal(copy.status,200);assert.ok(!JSON.stringify(copy).includes(endpoint));
 const restored=await call('restored','identity/restore',ownerJwt,'POST',{credential:root,sourceWorkspaceId:'w',packet:copy.packet});assert.equal(restored.status,201);
 assert.equal((await call('restored','teams/t/roster',restored.token)).team.players.length,1);
 assert.equal((await call('restored','members',restored.token)).members.length,1);
 assert.equal((await call('restored','identity/session',athleteJwt,'POST',{})).status,401);
 const short=await token('athlete',{exp:Math.floor(Date.now()/1000)+3}),fresh=await call('w','identity/session',short,'POST',{});assert.equal(fresh.status,200);
 assert.equal((await call('w','me',member.token)).status,401);
 await sleep(3500);assert.equal((await call('w','me',fresh.token)).status,401);
 const againJwt=await token('athlete'),again=await call('w','identity/session',againJwt,'POST',{});assert.equal(again.status,200);assert.equal(again.member.role,'athlete');
 await mf.dispose();mf=createRuntime();
 assert.equal((await call('w','identity/session',againJwt,'POST',{})).status,401);
 assert.equal((await call('w','me',again.token)).status,200);
 console.log('RC8 IDENTITY REPLAY PASS: successful exchange survives runtime restart without invalidating replacement session.');
 assert.equal((await call('w','revoke',owner.token,'POST',{memberId:again.member.id})).status,200);
 assert.equal((await call('w','identity/session',athleteJwt,'POST',{})).status,401);
 // Changing the approved pin must invalidate opaque sessions, not data.
 await mf.dispose();signingKid='candidate-rotated';
 const rotatedConfig=JSON.parse(bindings.TEACHAPP_PLATFORM_IDENTITY);rotatedConfig.key.kid=signingKid;bindings.TEACHAPP_PLATFORM_IDENTITY=JSON.stringify(rotatedConfig);
 mf=createRuntime();
 assert.equal((await call('w','me',owner.token)).status,401);
 assert.equal((await call('restored','me',restored.token)).status,401);
 assert.equal((await call('w','identity/session',ownerJwt,'POST',{})).status,401);
 const newOwner=await call('w','identity/session',await token('owner'),'POST',{});assert.equal(newOwner.status,200);
 assert.equal((await call('w','teams/t/roster',newOwner.token)).team.players[0].id,'p');
 assert.equal((await call('w','me',owner.token)).status,401);
 console.log('RC8 IDENTITY EPOCH PASS: signing pin rotation denies old sessions and tokens, preserves role and data.');
 console.log('PLATFORM HTTPS CANDIDATE PASS: signed bootstrap/enrollment, single-use assertion race, expiry, role isolation, encrypted subscription, actual durable alarm and intercepted provider POST, acknowledgement, opt-out, encrypted restore.');
 // Exercise actual bundled worker with a distinct Firebase project and
 // synthetic signed tokens. Google key retrieval is intercepted above.
 await mf.dispose();
 const firebaseProject='teachapp-synthetic',firebaseIssuer='https://securetoken.google.com/'+firebaseProject;
 bindings.TEACHAPP_PLATFORM_IDENTITY=JSON.stringify({provider:'firebase',projectId:firebaseProject,epoch:'a'.repeat(64),apiKey:'synthetic_public_key'});
 bindings.TEACHAPP_PLATFORM_OPERATOR_IDENTITY=await digestToken(JSON.stringify([firebaseIssuer,'firebase-owner']));
 async function firebaseToken(uid,extra={}){
  const now=Math.floor(Date.now()/1000),unsigned=encode({alg:'RS256',typ:'JWT',kid:'firebase-test'})+'.'+encode({iss:firebaseIssuer,aud:firebaseProject,sub:uid,user_id:uid,iat:now,auth_time:now-1,exp:now+3600,firebase:{sign_in_provider:'password'},syntheticNonce:crypto.randomUUID(),...extra});
  return unsigned+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',signing.privateKey,new TextEncoder().encode(unsigned)));
 }
 mf=createRuntime();
 // Atomic setup cannot strand a new owner without recovery or overwrite data.
 const initialRecovery=random(),initialHash=await digestToken(initialRecovery),setupBody={credential:root,name:'Atomic Firebase setup',recoveryHash:initialHash};
 assert.equal((await call('firebase-setup','identity/setup',await firebaseToken('other'),'POST',setupBody)).status,401);
 assert.equal((await call('firebase-setup','identity/setup',await firebaseToken('firebase-owner'),'POST',{...setupBody,recoveryHash:await digestToken(root)})).status,400);
 const setup=await call('firebase-setup','identity/setup',await firebaseToken('firebase-owner'),'POST',setupBody);assert.equal(setup.status,201);
 const ready=await call('firebase-setup','owner/recovery',setup.token);assert.equal(ready.configured,true);assert.equal(ready.version,1);
 assert.equal((await call('firebase-setup','identity/setup',await firebaseToken('firebase-owner'),'POST',setupBody)).status,409);
 const setupDevice=await call('firebase-setup','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'Setup PC'});assert.equal(setupDevice.status,201);
 assert.ok(setupDevice.device.grantUntil>Date.now()+29*86400000);
 const recoveredSetup=await call('firebase-setup','identity/recover',await firebaseToken('firebase-owner'),'POST',{credential:initialRecovery});assert.equal(recoveredSetup.status,201);
 assert.equal((await call('firebase-setup','me',setupDevice.token)).status,401);
 assert.equal((await call('firebase-setup','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'Recovered PC'})).status,201);
 console.log('TEACHAPP ID SETUP PASS: atomic owner and independent recovery; overwrite denied, recovery invalidates prior devices.');
 assert.equal((await call('firebase-w','identity/bootstrap',await firebaseToken('firebase-owner',{aud:'foreign-project'}),'POST',{credential:root,name:'Blocked'})).status,401);
 assert.equal((await call('firebase-w','identity/bootstrap',await firebaseToken('other',{role:'owner'}),'POST',{credential:root,name:'Blocked'})).status,401);
 const firebaseOwnerJwt=await firebaseToken('firebase-owner'),firebaseOwner=await call('firebase-w','identity/bootstrap',firebaseOwnerJwt,'POST',{credential:root,name:'Synthetic Firebase'});
 assert.equal(firebaseOwner.status,201,JSON.stringify({status:firebaseOwner.status,error:firebaseOwner.error,keyReads:firebaseKeyReads,otherOutbound:sent.map(x=>new URL(x.url).origin)}));assert.equal(firebaseOwner.member.role,'owner');
 assert.equal((await call('firebase-w','identity/session',firebaseOwnerJwt,'POST',{})).status,401);
 assert.equal((await call('firebase-w','identity/session',await firebaseToken('other'),'POST',{})).status,401);
 assert.equal((await call('firebase-other','identity/session',await firebaseToken('firebase-owner'),'POST',{})).status,401);
 const noRecovery=await call('firebase-w','identity/session',await firebaseToken('firebase-owner'),'POST',{});assert.equal(noRecovery.status,409);assert.equal(noRecovery.error,'recovery-required');
 assert.equal((await call('firebase-w','owner/recovery',firebaseOwner.token,'POST',{recoveryHash:await digestToken(random()),expectedVersion:0})).status,200);
 const firebaseRenewal=await firebaseToken('firebase-owner'),renewed=await call('firebase-w','identity/session',firebaseRenewal,'POST',{});
 assert.equal(renewed.status,200);assert.equal((await call('firebase-w','me',firebaseOwner.token)).status,401);assert.equal((await call('firebase-w','me',renewed.token)).status,200);
 assert.equal(firebaseKeyReads,1,'Google key set must be cached');
 await mf.dispose();mf=createRuntime();
 assert.equal((await call('firebase-w','identity/session',firebaseRenewal,'POST',{})).status,401,'Replay must stay rejected after restart');
 assert.equal((await call('firebase-w','me',renewed.token)).status,200);
 console.log('TEACHAPP ID FIREBASE PASS: synthetic signed project, owner proof, workspace isolation, key cache, session exchange, durable replay rejection.');
 // Separate owner devices retain one member and independent grants.
 const pc=await call('firebase-w','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'PC'}),phone=await call('firebase-w','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'iPhone'});
 assert.equal(pc.status,201,JSON.stringify({status:pc.status,error:pc.error}));assert.equal(phone.status,201);
 assert.equal((await call('firebase-w','account-sync/key',pc.token)).status,404,'TID sync is opt-in');
 bindings.TEACHAPP_TID_SYNC_ENABLED='true';bindings.TEACHAPP_TID_SYNC_KEY=random();await mf.dispose();mf=createRuntime();
 assert.deepEqual(await (await mf.dispatchFetch(apiOrigin+'/healthz')).json(),{status:'candidate-ready',tidSync:'enabled'});
 const syncKey=await call('firebase-w','account-sync/key',pc.token),phoneKey=await call('firebase-w','account-sync/key',phone.token);assert.equal(syncKey.status,200);assert.equal(syncKey.key,phoneKey.key);assert.equal(syncKey.binding,phoneKey.binding);assert.equal(syncKey.revision,0);
 assert.equal((await call('firebase-w','account-sync/key',renewed.token)).status,401);assert.equal((await call('firebase-other','account-sync/key',pc.token)).status,401);
 const envelope={app:'teachapp-encrypted',version:1,kdf:'PBKDF2-SHA256',iterations:600000,cipher:'AES-256-GCM',salt:'A'.repeat(22)+'==',iv:'A'.repeat(16),data:'A'.repeat(4*100000)};
 assert.equal((await call('firebase-w','account-sync/snapshot',pc.token,'PUT',{expectedRevision:0,envelope})).revision,1);
 assert.equal((await call('firebase-w','account-sync/snapshot',phone.token,'PUT',{expectedRevision:0,envelope})).status,409);
 await mf.dispose();mf=createRuntime();const synced=await call('firebase-w','account-sync/snapshot',phone.token);assert.equal(synced.status,200);assert.equal(synced.revision,1);assert.deepEqual(synced.envelope,envelope);
 console.log('TID SYNC PASS: opt-in, independent devices, isolated workspace, CAS, chunked SQLite persistence after restart.');
 // Separate synthetic workspace, actual Worker routes and durable protocol fence.
 assert.equal((await call('firebase-w','account-sync/v2/status',pc.token)).status,404);
 if(process.env.TEACHAPP_QA_CLOUDFLARED){
  assert.equal(firebaseProject,'teachapp-synthetic');
  closedMigrationHttps=await startMigrationQaHttps(process.env.TEACHAPP_QA_CLOUDFLARED,(route,init)=>mf.dispatchFetch(apiOrigin+route,{...init,headers:{...init.headers,Origin:origin,'CF-Connecting-IP':'192.0.2.11'}}));
 }
 const migrationOwner=await call('tid-migrate','identity/setup',await firebaseToken('firebase-owner'),'POST',{credential:root,name:'Synthetic migration',recoveryHash:await digestToken(random())});assert.equal(migrationOwner.status,201);
 const mpc=await call('tid-migrate','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'Migration PC'}),mphone=await call('tid-migrate','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'Migration phone'});
 assert.equal(mpc.status,201);assert.equal(mphone.status,201);
 const mcall=(path,method='GET',body,device=mpc.token)=>call('tid-migrate','account-sync/'+path,device,method,body);
 const oldKey=await mcall('key'),data=projectTidData(Object.fromEntries(Object.keys(SCHEMA).map(n=>[n,n==='meta'?[defaultSettings()]:[]])));
 data.classes.push({id:'one',name:'Synthetic class',gradeLevel:7});
 const oldEnvelope=await encryptBackup({app:'teachapp-tid-sync',version:1,backupVersion:BACKUP_VERSION,binding:oldKey.binding,revision:1,data},oldKey.key);
 assert.equal((await mcall('snapshot','PUT',{expectedRevision:0,envelope:oldEnvelope})).revision,1);
 const originalDigest=await tidDataDigest(data);
 // Independent encrypted copy outside the Worker databases, reopened before
 // switching. This transport fixture uses no real journal data.
 const copyPath=join(dir,'synthetic-independent-copy.json'),copyPassword=random();
 await writeFile(copyPath,JSON.stringify(await encryptBackup({data},copyPassword)),{flag:'wx',mode:0o600});
 const localCopy=await decryptBackup(JSON.parse(await readFile(copyPath,'utf8')),copyPassword);
 assert.equal(await tidDataDigest(localCopy.data),originalDigest);
 const confirm={expectedRevision:1,expectedDigest:originalDigest,confirmed:true,backupVerified:true};
 bindings.TEACHAPP_TID_V2_LAB_ENABLED='true';await mf.dispose();mf=createRuntime();
 assert.equal((await mcall('v2/status')).mode,'v1');
 assert.equal((await mcall('v2/migrate','POST',{...confirm,backupVerified:false})).status,400);
 assert.equal((await mcall('v2/migrate','POST',{...confirm,expectedDigest:'f'.repeat(64)})).status,409);
 assert.equal((await mcall('v2/migrate','POST',confirm,'f'.repeat(64))).status,401);
 assert.equal((await mcall('v2/migrate','POST',confirm)).status,201);
 assert.equal((await mcall('v2/watch/0')).status,404,'revision watch is disabled unless explicitly enabled for synthetic QA');
 assert.equal((await mcall('snapshot','PUT',{expectedRevision:1,envelope:oldEnvelope},mphone.token)).status,409);
 assert.equal((await mcall('key')).status,409);
 const v2=await mcall('v2/key');assert.equal(v2.status,200);assert.notEqual(v2.key,oldKey.key);
 const backups=await mcall('v2/backups');assert.equal(backups.copies.length,1);
 const backupRow=await mcall('v2/backup/'+backups.copies[0].id);delete backupRow.status;
 assert.equal((await verifyTidBackup(backupRow,v2)).digest,originalDigest);
 const next=structuredClone(data);next.classes.push({id:'two',name:'Synthetic newer class',gradeLevel:7});
 const delta=await buildTidDelta(data,next,{binding:v2.binding,baseRevision:1});
 const packet=await sealTidLedgerPacket(delta,v2.key,{binding:v2.binding,requestId:'a'.repeat(32),kind:'delta',expectedRevision:1});
 assert.equal((await mcall('v2/append','PUT',packet,mphone.token)).status,201);
 await mf.dispose();mf=createRuntime();
 assert.equal((await mcall('v2/head')).revision,2);
 assert.equal((await mcall('snapshot')).status,409);
 const oldConfirm={...confirm,expectedRevision:1};assert.equal((await mcall('v2/rollback','POST',oldConfirm)).status,409);
 bindings.TEACHAPP_TID_V2_LAB_ENABLED='false';await mf.dispose();mf=createRuntime();
 assert.equal((await mcall('v2/head')).status,404);assert.equal((await mcall('snapshot')).status,409,'disabling flag must not reopen v1 writes');
 bindings.TEACHAPP_TID_V2_LAB_ENABLED='true';await mf.dispose();mf=createRuntime();
 assert.equal((await mcall('v2/rollback','POST',{...confirm,expectedRevision:2,expectedDigest:await tidDataDigest(next)})).status,200);
 assert.equal((await mcall('v2/append','PUT',packet)).status,409);
 assert.equal((await mcall('v2/status')).mode,'rolled-back');
 const rolled=await mcall('snapshot');assert.equal(rolled.revision,2);
 assert.equal(await tidDataDigest((await decryptBackup(rolled.envelope,oldKey.key)).data),await tidDataDigest(next));
 assert.equal((await mcall('v2/migrate','POST',confirm)).status,409);
 const peerRolled=await mcall('snapshot','GET',undefined,mphone.token);assert.equal(peerRolled.revision,2);
 assert.equal(await tidDataDigest((await decryptBackup(peerRolled.envelope,oldKey.key)).data),await tidDataDigest(next));
 if(closedMigrationHttps){
  closedMigrationHttps.close();closedMigrationHttps=null;
  console.log('EXTERNAL HTTPS MIGRATION PASS: isolated synthetic workspace, two device sessions, legacy encryption, durable restart and rollback.');
 }

 console.log('TID V2 MIGRATION LAB PASS: real bundled Worker, atomic fence, backup, delta, restart, disable fail-closed, forward rollback with latest data.');
 if(process.env.TEACHAPP_QA_MIGRATION_ONLY==='1'){
  assert.ok(process.env.TEACHAPP_QA_CLOUDFLARED,'Migration-only mode requires the external test gate');
 }else{
 // Actual browser modules, independent persistent IndexedDB contexts, HTTP
 // routed into this exact bundled worker. All requests intercepted.
 const browserOwner=await call('tid-ui','identity/setup',await firebaseToken('firebase-owner'),'POST',{credential:root,name:'Synthetic TID UI',recoveryHash:await digestToken(random())});assert.equal(browserOwner.status,201);
 const uiPC=await call('tid-ui','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'UI PC'}),uiPhone=await call('tid-ui','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'UI phone'});assert.equal(uiPC.status,201);assert.equal(uiPhone.status,201);
 const uiKey=await call('tid-ui','account-sync/key',uiPC.token),uiEnvelope=await encryptBackup({app:'teachapp-tid-sync',version:1,backupVersion:BACKUP_VERSION,binding:uiKey.binding,revision:1,data},uiKey.key);
 assert.equal((await call('tid-ui','account-sync/snapshot',uiPC.token,'PUT',{expectedRevision:0,envelope:uiEnvelope})).revision,1);
 const executablePath=['google-chrome','google-chrome-stable','chromium','chromium-browser'].map(x=>spawnSync('which',[x],{encoding:'utf8'})).find(r=>r.status===0)?.stdout.trim();assert.ok(executablePath,'Chromium required');
 const browser=await chromium.launch({executablePath,args:['--no-sandbox']});
 try{
  const errors=[],trace=[];
  async function uiPage(name,secret,ip,viewport){
   const context=await browser.newContext({viewport});
   await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===origin&&/^\/(?:tools|server|js)\/[A-Za-z0-9_./-]+\.(?:mjs|js|html)$/.test(url.pathname)&&!url.pathname.includes('..')){
     const bytes=await readFile(resolve('.'+url.pathname));return route.fulfill({status:200,contentType:url.pathname.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8',body:bytes});
    }
    if(url.origin===apiOrigin&&url.pathname.startsWith('/v1/workspaces/tid-ui/account-sync/')){
     const headers=new Headers(await req.allHeaders());headers.set('Origin',origin);headers.set('CF-Connecting-IP',ip);headers.delete('content-length');headers.delete('host');
     const res=await mf.dispatchFetch(req.url(),{method:req.method(),headers:Object.fromEntries(headers.entries()),...(req.postData()===null?{}:{body:req.postData()})});
     trace.push([req.method(),url.pathname,res.status]);
     return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers.entries()),body:Buffer.from(await res.arrayBuffer())});
    }
    return route.abort();
   });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='warning'||m.type()==='error')trace.push([m.type(),m.text().slice(0,200)]);});page.on('requestfailed',r=>trace.push(['requestfailed',new URL(r.url()).pathname,r.failure()?.errorText]));
    await page.goto(origin+'/tools/tid-ui-lab.html');await page.locator('#device').fill(name);await page.locator('#credential').fill(secret);
    return {context,page};
   }
   const idle=page=>page.waitForFunction(()=>document.body.dataset.busy==='false');
   const click=async(page,id)=>{await idle(page);await page.locator('#'+id).click();await idle(page);};
   const status=async(page,value)=>{try{await page.waitForFunction(v=>document.querySelector('#status').textContent.includes(v),value,{timeout:10000});await idle(page);}catch(e){throw Error('Expected '+value+'; actual '+await page.locator('#status').textContent()+'; browser '+JSON.stringify({errors,trace:trace.slice(-24)}));}};
   const preflight=await call('tid-ui','account-sync/v2/status',uiPC.token);assert.equal(preflight.status,200,JSON.stringify({status:preflight.status,error:preflight.error}));assert.equal(preflight.mode,'v1');
   const a=await uiPage('pc',uiPC.token,'192.0.2.21',{width:1280,height:900}),b=await uiPage('phone',uiPhone.token,'192.0.2.22',{width:390,height:844});
   await click(a.page,'connect');await status(a.page,'Протокол: v1');await click(a.page,'migration-review');await status(a.page,'Проверен снимок 8.1');
   await a.page.locator('#backup-confirm').check();await click(a.page,'migrate');await a.page.locator('#records').getByText('Synthetic class · one').waitFor();await idle(a.page);
   await click(b.page,'connect');await b.page.locator('#records').getByText('Synthetic class · one').waitFor();await idle(b.page);
   await a.page.locator('#record-id').fill('new');await a.page.locator('#record-name').fill('Synthetic browser edit');await click(a.page,'add');await click(a.page,'sync');await status(a.page,'synced');
   await click(b.page,'sync');await b.page.locator('#records').getByText('Synthetic browser edit · new').waitFor();await idle(b.page);
   await a.page.locator('#records li').filter({hasText:'Synthetic class · one'}).getByRole('button',{name:'Удалить'}).click();await idle(a.page);
   await click(a.page,'sync');await status(a.page,'deletion');await click(a.page,'review');await status(a.page,'review-ready');await a.page.locator('#delete-confirm').check();await click(a.page,'resolve');await status(a.page,'synced');
   await a.page.locator('#restore-id').fill('one');await click(a.page,'restore-review');await status(a.page,'review');await click(a.page,'restore');await status(a.page,'restored');await click(a.page,'sync');await status(a.page,'synced');
   await click(a.page,'backup');await status(a.page,'verified');await click(a.page,'compact');await status(a.page,'compacted');
   await click(b.page,'sync');await status(b.page,'synced');assert.equal(await b.page.locator('#records li').count(),2);
   await b.page.reload();await b.page.locator('#device').fill('phone');await b.page.locator('#credential').fill(uiPhone.token);await click(b.page,'connect');await status(b.page,'synced');assert.equal(await b.page.locator('#records li').count(),2);
   assert.equal(await b.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   assert.equal(await a.page.locator('#credential').inputValue(),'');assert.deepEqual(errors,[]);
   console.log('TID V2 BROWSER LAB PASS: real HTTP Worker, migration, independent PC and phone IndexedDB, delete review, selected restore, backup and compaction, reconnect and mobile layout.');
   // Actual main PWA, protected v11, normal TID sign-in and the same real
   // bundled Worker. A separate browser context and workspace contain no user data.
   await a.context.close();await b.context.close();
   bindings.TEACHAPP_TID_WATCH_SYNTHETIC='true';await mf.dispose();mf=createRuntime();
   const mainOwner=await call('tid-main','identity/setup',await firebaseToken('firebase-owner'),'POST',{credential:root,name:'Main protected UI',recoveryHash:await digestToken(random())});assert.equal(mainOwner.status,201);
   let mainDevice=await call('tid-main','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'Synthetic source'});assert.equal(mainDevice.status,201);
   const mainCall=(path,method='GET',body)=>call('tid-main','account-sync/'+path,mainDevice.token,method,body);
   const mainData=structuredClone(data),qaPupil='qa-pupil',qaLesson='qa-lesson',qaMark='qa-mark';
   if(gradeReviewQa){
    mainData.students.push({id:qaPupil,classId:'one',fullName:'Синтетический ученик'});
    mainData.lessons.push({id:qaLesson,classId:'one',date:'2026-09-10'});
    mainData.marks.push({id:qaMark,studentId:qaPupil,lessonId:qaLesson,value:'3',source:'manual',flag:null});
   }
   const mainKey=await mainCall('key'),mainEnvelope=await encryptBackup({app:'teachapp-tid-sync',version:1,backupVersion:BACKUP_VERSION,binding:mainKey.binding,revision:1,data:mainData},mainKey.key);
   assert.equal((await mainCall('snapshot','PUT',{expectedRevision:0,envelope:mainEnvelope})).revision,1);
   assert.equal((await mainCall('v2/migrate','POST',{...confirm,expectedDigest:await tidDataDigest(mainData)})).status,201);
   const main=await browser.newContext({viewport:{width:390,height:844},locale:'ru-RU',serviceWorkers:'block'});
   const peer=await browser.newContext({viewport:{width:1250,height:850},locale:'ru-RU',serviceWorkers:'block'});
   const pendingRoutes=new Set();let closingProtected=false,dropRollbackAck=false,lostRollbackRevision=null;
   try{
    const mainErrors=[],recentSessionStatus=[],mainWatchReceipts=[],recentBrowserRequests=new Map(),counters={requests:0,bytes:0,renews:0,refreshes:0,passwords:0,mainRequests:0},config={origin,apiOrigin,appPath:'/',workspace:'tid-main',tidSync:true,tidV2Lab:true,tidWatchSynthetic:true,tidRestoreSynthetic:true,...(gradeReviewQa?{tidConflictSynthetic:true,tidGradeFenceSynthetic:true,tidGradePartialSynthetic:true}:{}),firebase:{projectId:firebaseProject,apiKey:'synthetic_public_key'}};
    const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
    const routeProtected=(context,ip)=>context.route('**/*',async route=>{
     const req=route.request(),u=new URL(req.url()),headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Content-Type':'application/json'};
     if(u.origin===origin){
      if(u.pathname==='/__qa/native-migration')return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Synthetic migration driver</title>'});
      if(u.pathname==='/js/teachapp-id-config.js')return route.fulfill({status:200,contentType:'text/javascript',body:'export const teachappIdConfig = '+JSON.stringify(config)+';'});
      const name=u.pathname==='/'?'/index.html':u.pathname;
      if(!/^\/[A-Za-z0-9_./-]+$/.test(name)||name.includes('..'))return route.abort();
      try{return route.fulfill({status:200,contentType:mime[name.slice(name.lastIndexOf('.'))]??'application/octet-stream',body:await readFile(resolve('.'+name))});}catch{return route.fulfill({status:404,body:''});}
     }
     if(u.origin==='https://identitytoolkit.googleapis.com'){
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
      if(u.pathname==='/v1/accounts:signInWithPassword'){counters.passwords++;return route.fulfill({status:200,headers,body:JSON.stringify({localId:'firebase-owner',idToken:await firebaseToken('firebase-owner'),refreshToken:'synthetic-refresh',expiresIn:'3600'})});}
      return route.abort();
     }
     if(u.origin==='https://securetoken.googleapis.com'&&u.pathname==='/v1/token'){
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
      assert.equal(req.method(),'POST');
      const body=new URLSearchParams(req.postData());
      assert.equal(body.get('grant_type'),'refresh_token');assert.equal(body.get('refresh_token'),'synthetic-refresh');
      counters.refreshes++;
      return route.fulfill({status:200,headers,body:JSON.stringify({user_id:'firebase-owner',id_token:await firebaseToken('firebase-owner'),refresh_token:'synthetic-refresh',expires_in:'3600'})});
     }
     if(u.origin===apiOrigin&&u.pathname.startsWith('/v1/workspaces/tid-main/')){
      counters.requests++;if(ip==='192.0.2.31')counters.mainRequests++;
      const received=Date.now(),recent=(recentBrowserRequests.get(ip)??[]).filter(ts=>received-ts<60000);
      recent.push(received);recentBrowserRequests.set(ip,recent.slice(-241));
      if(u.pathname.endsWith('/identity/device-renew')&&req.method()==='POST')counters.renews++;
      counters.bytes+=Buffer.byteLength(req.postData()??'');
      const h=new Headers(await req.allHeaders());h.set('Origin',origin);h.set('CF-Connecting-IP',ip);h.delete('content-length');h.delete('host');
      const routed=(async()=>{
       const res=await mf.dispatchFetch(req.url(),{method:req.method(),headers:Object.fromEntries(h.entries()),...(req.postData()===null?{}:{body:req.postData()})});
       const body=Buffer.from(await res.arrayBuffer());counters.bytes+=body.length;
       if(dropRollbackAck&&ip==='192.0.2.32'&&u.pathname.endsWith('/account-sync/v2/append')&&req.method()==='PUT'&&res.status===201){
        dropRollbackAck=false;
        await peer.setOffline(true);
        await route.abort('failed');
        lostRollbackRevision=(await mainCall('v2/head')).revision;
        return;
       }
       if(u.pathname.endsWith('/session/revoke')||u.pathname.endsWith('/identity/device-renew')){
        recentSessionStatus.push({operation:u.pathname.split('/').slice(-2).join('/'),status:res.status,retryAfter:res.headers.get('Retry-After'),browserRequests60s:recent.length});
        if(recentSessionStatus.length>10)recentSessionStatus.shift();
       }

       if(!closingProtected){
        await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers.entries()),body});
        if(ip==='192.0.2.31'&&req.method()==='GET'&&res.status===200&&/\/account-sync\/v2\/watch\/\d+$/.test(u.pathname)){
         mainWatchReceipts.push({url:req.url(),revision:JSON.parse(body).revision});
         if(mainWatchReceipts.length>16)mainWatchReceipts.shift();
        }
       }
      })();
      pendingRoutes.add(routed);
      try{await routed;}catch(error){if(!closingProtected)throw error;}finally{pendingRoutes.delete(routed);}
      return;
     }
     return route.abort();
    });
    await routeProtected(main,'192.0.2.31');await routeProtected(peer,'192.0.2.32');
    const openProtected=async(context,deviceName)=>{
    const page=await context.newPage();page.on('pageerror',e=>mainErrors.push(e.message));
    await page.goto(origin+'/index.html');await page.locator('.workspace-nav').waitFor({timeout:90000});
    const passwords={school:'synthetic-school-ui',coach:'synthetic-coach-ui',workspace:'synthetic-workspace-ui'},backupPassword='synthetic-independent-ui';
    // The app must reload when its native connection is fenced. Drive the
    // migration from a same-origin test document with no app reload listener,
    // so its transaction result remains observable without swallowing errors.
    const migration=await context.newPage();
    try{
     await migration.goto(origin+'/__qa/native-migration');
     assert.equal(await migration.evaluate(async({passwords,backupPassword})=>{
      const D=await import('/js/db.js'),M=await import('/js/model.js'),E=await import('/js/encrypted-storage.js');
      await D.replaceAll(Object.fromEntries(Object.keys(D.SCHEMA).map(n=>[n,n==='meta'?[M.defaultSettings()]:[]])));
      const file=await E.prepareNativeEncryptionCopy({backupPassword});
      return E.activateNativeEncryption({passwords,backupPassword,file,confirmed:true});
     },{passwords,backupPassword}),true);
    }finally{await migration.close();}
    await page.bringToFront();
    await page.getByRole('heading',{name:'Защищённый TeachApp'}).waitFor({timeout:90000});
    assert.equal(await page.evaluate(async()=>(await import('/js/encrypted-storage.js')).probeStorageMode()),'encrypted');
    for(const [scope,password] of Object.entries(passwords))await page.locator('input[name='+scope+']').fill(password);
    await page.getByRole('button',{name:'Войти',exact:true}).click();await page.locator('.workspace-nav').waitFor({timeout:90000});
    await page.evaluate(async()=>{(await import('/js/screens/teachapp-id.js')).openTeachAppId();});
    await page.getByLabel('Почта TeachApp ID').fill('synthetic@example.invalid');await page.getByLabel('Пароль TeachApp ID').fill('synthetic-password');await page.getByLabel('Название устройства').fill(deviceName);
    await page.getByRole('button',{name:'Войти',exact:true}).click();await page.getByText('TeachApp ID подключён',{exact:true}).waitFor({timeout:90000});
    return page;
   };
   const closeAccount=async page=>{
    await page.evaluate(async()=>{(await import('/js/ui.js')).closeSheet();});
    await page.locator('.sheet.show, .foreground-sync-notice').waitFor({state:'hidden'});
   };
   const eventually=async(read,expected,timeout,label)=>{
    const deadline=performance.now()+timeout;
    let actual;
    do{
     actual=await read();
     if(actual===expected)return;
     await sleep(350);
    }while(performance.now()<deadline);
    assert.equal(actual,expected,label);
   };
   const valueOn=page=>page.evaluate(async()=>{
    const D=await import('/js/db.js');return (await D.get('classes','one'))?.name;
   });
   const classOn=(page,name,timeout=75000)=>eventually(()=>valueOn(page),name,timeout,'class must reach the protected vault');
   const page=await openProtected(main,'Protected phone');
   const startedJoin=performance.now();
   await closeAccount(page);
   await classOn(page,data.classes[0].name,20000);
   console.log('Protected first login automatic load ms:',Math.round(performance.now()-startedJoin));
   const revisionOn=page=>page.evaluate(async()=>{
    const D=await import('/js/db.js');return (await D.get('meta','sync-checkpoint-tid-v2'))?.checkpoint?.revision;
   });
   assert.equal(await revisionOn(page),1,'blank encrypted device must adopt without pairing');
   await page.evaluate(async()=>{(await import('/js/screens/teachapp-id.js')).openTeachAppId();});
   await page.getByText('Устройство использует TID v2.',{exact:true}).waitFor();
   await page.getByText('Резервные копии и история',{exact:true}).click();
   await page.getByRole('button',{name:'Обновить историю',exact:true}).click();await page.getByText(/Копии: 1\/8/).waitFor();
   await page.getByRole('button',{name:'Проверить выбранную копию',exact:true}).click();await page.getByText('Копия проверена · ревизия 1',{exact:true}).waitFor();
   assert.ok(await page.getByLabel('Запись для восстановления').locator('option').count()>0);
   assert.equal(await page.evaluate(async()=>{const d=await (await import('/js/db.js')).dumpAll();return d.classes.some(r=>r.id==='one');}),true);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.equal((await mainCall('v2/head')).revision,1);
   assert.equal((await call('tid-main','account-sync/v2/watch/0','f'.repeat(64))).status,401);
   assert.deepEqual(await mainCall('v2/watch/0'),{status:200,revision:1});
   await closeAccount(page);
   if(!soakMs){
    await page.locator('.workspace-nav [aria-label="Ещё"]').click();
    await page.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('button',{name:'Настройки',exact:true}).click();
    await page.getByRole('button',{name:'Безопасность',exact:true}).click();
    await page.getByRole('button',{name:'Сверить сохранённую копию v11',exact:true}).waitFor();
    await main.setOffline(true);
    try{
     const fixtures=await page.evaluate(async()=>{
      const D=await import('/js/db.js'),E=await import('/js/encrypted-storage.js');
      const data=await D.dumpAll(),backupPassword='synthetic-v11-copy-check-password',before=JSON.stringify(data);
      const older=structuredClone(data);older.classes[0].name='Synthetic earlier copy';
      return {backupPassword,before,matching:await E.exportEncryptedRecoveryCopy({data,backupPassword}),older:await E.exportEncryptedRecoveryCopy({data:older,backupPassword})};
     });
     const file=page.locator('input[aria-label="Файл независимой копии v11"]');
     for(const [text,expected] of [[fixtures.matching,/Копия совпала со снимком устройства/],[fixtures.older,/Независимая копия устройства устарела/]]){
      await file.setInputFiles({name:'synthetic-v11-copy.json',mimeType:'application/json',buffer:Buffer.from(text)});
      const dialog=page.locator('.dialog-backdrop.show .dialog');
      await dialog.getByRole('heading',{name:'Независимый пароль копии',exact:true}).waitFor();
      await dialog.locator('input[type=password]').fill(fixtures.backupPassword);
      await dialog.getByRole('button',{name:'Сверить',exact:true}).click();
      await page.getByText(expected).waitFor();
     }
     assert.equal(await page.evaluate(async()=>JSON.stringify(await (await import('/js/db.js')).dumpAll())),fixtures.before);
     await page.locator('.dialog-backdrop.show').waitFor({state:'hidden'});
     console.log('V11 LOCAL COPY CHECK PASS: offline Settings UI compares current and older files, with no writes.');
    }finally{await main.setOffline(false);}
   }
   const otherPage=await openProtected(peer,'Protected desktop');
   await closeAccount(otherPage);
   await classOn(otherPage,data.classes[0].name,20000);
   assert.equal(await revisionOn(otherPage),1);
   console.log('Both independent protected vaults joined at revision 1.');
   await page.bringToFront();
   const changedClass={...data.classes[0],name:'Synthetic automatically synced class'};
   const started=performance.now();
   const [append]=await Promise.all([
    page.waitForResponse(r=>r.url()===apiOrigin+'/v1/workspaces/tid-main/account-sync/v2/append'&&r.request().method()==='PUT',{timeout:25000}),
    page.evaluate(async row=>{const D=await import('/js/db.js');await D.put('classes',row);},changedClass)
   ]);
   assert.equal(append.status(),201,'protected local save must append without a manual sync');
   const {binding,key}=await mainCall('v2/key');
   const verified=await recoverTidLedger({binding,key,getHead:async()=>{
    const {status,...head}=await mainCall('v2/head');assert.equal(status,200);return head;
   },getEntry:async r=>{
    const {status,...body}=await mainCall('v2/entry/'+r);return {status,body};
   }});
   assert.equal(verified.revision,2);
   assert.deepEqual(verified.data.classes,[changedClass]);
   console.log('Protected phone write acknowledged and reconstructed at revision 2.');
   await otherPage.bringToFront();
   await classOn(otherPage,changedClass.name,15000);
   assert.equal(await revisionOn(otherPage),2);
   await otherPage.locator('.foreground-sync-notice').waitFor({state:'hidden'});
   console.log('Protected phone to desktop automatic load ms:',Math.round(performance.now()-started));
   await peer.setOffline(true);
   await otherPage.waitForFunction(()=>navigator.onLine===false);
   const offlineClass={...changedClass,name:'Synthetic desktop offline class'};
   await otherPage.evaluate(async row=>{const D=await import('/js/db.js');await D.put('classes',row);},offlineClass);
   await classOn(otherPage,offlineClass.name,5000);
   assert.equal((await mainCall('v2/head')).revision,2,'offline write must stay local');
   const recovered=performance.now();
   await peer.setOffline(false);
   await otherPage.waitForFunction(()=>navigator.onLine===true);
   await eventually(()=>revisionOn(otherPage),3,25000,'reconnection must acknowledge the queued write');
   assert.equal((await mainCall('v2/head')).revision,3);
   await page.bringToFront();
   await classOn(page,offlineClass.name,15000);
   assert.equal(await revisionOn(page),3);
   console.log('Protected desktop reconnect to phone automatic load ms:',Math.round(performance.now()-recovered));
   if(soakMs){
    const begun=performance.now(),cadence=soakMs===30000?15000:120000;
    const before={...counters},latencies=[];let rounds=0,sourceRenewed=begun;
    const cdp=await Promise.all([page,otherPage].map(p=>p.context().newCDPSession(p)));
    const heaps=async()=>Promise.all(cdp.map(async s=>(await s.send('Runtime.getHeapUsage')).usedSize));
    const baselineHeap=await heaps(),maxHeap=[...baselineHeap];
    while(performance.now()-begun<soakMs){
     const due=begun+rounds*cadence;
     if(performance.now()<due)await sleep(Math.ceil(due-performance.now()));
     if(performance.now()-begun>=soakMs)break;
     if(performance.now()-sourceRenewed>480000){
      const renewal=await call('tid-main','identity/device-renew',await firebaseToken('firebase-owner'),'POST',{credential:mainDevice.token});
      assert.equal(renewal.status,200);mainDevice=renewal;sourceRenewed=performance.now();
     }
     const [from,to,ctx]=rounds%2?[otherPage,page,peer]:[page,otherPage,main];
     // This is an active user soak, not a bypass of the five-minute
     // vault lock. Playwright emits trusted input instead of a DOM event.
     await page.keyboard.press('Shift');await otherPage.keyboard.press('Shift');
     await from.bringToFront();
     const offline=rounds%3===0,expected=4+rounds;
     if(offline){await ctx.setOffline(true);await from.waitForFunction(()=>navigator.onLine===false);}
     const record={...changedClass,name:'Synthetic soak '+expected};
     const sentAt=performance.now();
     await from.evaluate(async row=>(await import('/js/db.js')).put('classes',row),record);
     if(offline){
      assert.equal(await valueOn(from),record.name);
      assert.equal((await mainCall('v2/head')).revision,expected-1);
      await ctx.setOffline(false);await from.waitForFunction(()=>navigator.onLine===true);
     }
     await eventually(()=>revisionOn(from),expected,30000,'queued write must be acknowledged exactly once');
     assert.equal((await mainCall('v2/head')).revision,expected);
     await to.bringToFront();await classOn(to,record.name,30000);
     assert.equal(await revisionOn(to),expected);
     latencies.push(Math.round(performance.now()-sentAt));rounds++;
     (await heaps()).forEach((value,i)=>{maxHeap[i]=Math.max(maxHeap[i],value);});
     assert.deepEqual(mainErrors,[]);
     console.log('PROTECTED SOAK CHECKPOINT',JSON.stringify({rounds,revision:expected,elapsedMs:Math.round(performance.now()-begun),offline,latencyMs:latencies.at(-1),requests:counters.requests-before.requests,payloadBytes:counters.bytes-before.bytes,maxHeap}));
    }
    const final=await recoverTidLedger({binding,key,getHead:async()=>{const {status,...head}=await mainCall('v2/head');assert.equal(status,200);return head;},getEntry:async r=>{const {status,...body}=await mainCall('v2/entry/'+r);return {status,body};}});
    assert.equal(final.revision,3+rounds);assert.deepEqual(final.data.classes,[{...changedClass,name:'Synthetic soak '+final.revision}]);
    if(soakMs===3600000){assert.ok(rounds>=25);assert.ok(counters.renews-before.renews>=2,'both active sessions must renew within the observation window');}
    console.log('PROTECTED SOAK PASS',JSON.stringify({durationMs:Math.round(performance.now()-begun),rounds,revision:final.revision,latencies,requests:counters.requests-before.requests,payloadBytes:counters.bytes-before.bytes,deviceRenewals:counters.renews-before.renews,providerRefreshes:counters.refreshes-before.refreshes,baselineHeap,maxHeap,finalHeap:await heaps()}));
   }
   const observer=await call('tid-main','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'Revocation watch fixture'});
   assert.equal(observer.status,201);
   const waiting=call('tid-main','account-sync/v2/watch/'+(await mainCall('v2/head')).revision,observer.token);
   await sleep(350);
   const revoked=await call('tid-main','devices/revoke',mainDevice.token,'POST',{deviceId:observer.device.id});
   assert.equal(revoked.status,200);
   assert.deepEqual(await waiting,{status:401,error:'unauthorized'},'a removed device cannot receive a pending revision hint');
   if(rollbackQa){
    const putClass=(p,row)=>p.evaluate(async row=>(await import('/js/db.js')).put('classes',row),row);
    const markerOn=p=>p.evaluate(async()=>{
     const D=await import('/js/db.js');
     const v1=await D.get('meta','sync-checkpoint-tid-v1'),v2=await D.get('meta','sync-checkpoint-tid-v2');
     return {v1:v1?.revision??null,v2:v2?.checkpoint?.revision??null,pending:Boolean(v2?.pending)};
    });
    const classIds=p=>p.evaluate(async()=>((await (await import('/js/db.js')).dumpAll()).classes.map(x=>x.id).sort()).join(','));
    const acknowledged={...changedClass,id:'rollback-ack',name:'Synthetic committed point of recovery'};
    const queued={...changedClass,id:'rollback-local',name:'Synthetic unsent edit before rollback'};
    await otherPage.bringToFront();
    dropRollbackAck=true;
    await putClass(otherPage,acknowledged);
    await eventually(()=>lostRollbackRevision,4,25000,'worker must commit the update before discarding its response');
    assert.deepEqual(await markerOn(otherPage),{v1:null,v2:3,pending:true});
    await putClass(otherPage,queued);
    assert.equal(await classIds(otherPage),'one,rollback-ack,rollback-local');
    await page.bringToFront();
    await eventually(()=>revisionOn(page),4,25000,'operator must receive the latest confirmed journal');
    const attempt=p=>p.evaluate(async()=>{
     const D=await import('/js/db.js'),E=await import('/js/encrypted-storage.js');
     const {protectedTidV2Maintenance}=await import('/js/tid-v2-runtime.js');
     const {accountRuntime}=await import('/js/account-runtime.js'),{withSyncSession}=await import('/js/auto-sync.js');
     const current=await D.dumpAll(),older=structuredClone(current),backupPassword='synthetic-rollback-independent';
     older.classes.find(r=>r.id==='one').name='Synthetic earlier revision';
     const run=async data=>{
      const backupFile=await E.exportEncryptedRecoveryCopy({data,backupPassword});
      return withSyncSession(()=>protectedTidV2Maintenance({runtime:accountRuntime(),enabled:true},{action:'rollback',backupFile,backupPassword,confirmed:true}));
     };
     let staleFailed=false;
     try{await run(older);}catch(e){if(!/устарела/.test(e.message))throw e;staleFailed=true;}
     if(!staleFailed)throw Error('Earlier local copy was not rejected');
     return run(current);
    });
    // v1 and v2 have independent revision sequences. The fence retains
    // v2 revision 4 while the v1 source advances from revision 1 to 2.
    assert.deepEqual(await attempt(page),{status:'rolled-back',revision:2});
    const fence=await mainCall('v2/status');
    assert.equal(fence.revision,4);assert.equal(fence.rollbackRevision,2);
    const rolled=await mainCall('snapshot');assert.equal(rolled.revision,2);
    const committed=await decryptBackup(rolled.envelope,mainKey.key);
    assert.deepEqual(committed.data.classes.map(x=>x.id).sort(),['one','rollback-ack']);
    assert.deepEqual(await markerOn(page),{v1:null,v2:4,pending:false},'server rollback cannot switch the local profile automatically');
    await peer.setOffline(false);
    await otherPage.bringToFront();
    await eventually(async()=>(await markerOn(otherPage)).pending,false,25000,'settle the exact receipt without writing the operation again');
    assert.deepEqual(await markerOn(otherPage),{v1:null,v2:4,pending:false});
    assert.equal(await classIds(otherPage),'one,rollback-ack,rollback-local');
    const returnUi=async (p,pending=false)=>{
     await p.bringToFront();await p.locator('.foreground-sync-notice').waitFor({state:'hidden'});
     await p.evaluate(async()=>{(await import('/js/screens/teachapp-id.js')).openTeachAppId();});
     await p.getByRole('button',{name:'Проверить возврат',exact:true}).click();
     await p.getByRole('button',{name:'Проверить и применить',exact:true}).click();
     await p.getByRole('alertdialog').getByRole('button',{name:'Применить',exact:true}).click();
     await eventually(async()=>(await markerOn(p)).v2,null,20000,'explicit device reconciliation must remove the v2 marker');
     if(pending){
      await p.locator('.sheet.show').getByText('Есть изменения на устройстве · ждут отправки',{exact:true}).waitFor();
      assert.equal((await mainCall('snapshot')).revision,2,'local confirmation must not claim a cloud write');
     }
     await closeAccount(p);
    };
    await returnUi(page);
    await returnUi(otherPage,true);
    const reconnect=async (ctx,p)=>{
     await ctx.setOffline(true);await p.waitForFunction(()=>navigator.onLine===false);
     await ctx.setOffline(false);await p.waitForFunction(()=>navigator.onLine===true);
    };
    await otherPage.bringToFront();
    await reconnect(peer,otherPage);
    await eventually(async()=>{
     const row=await mainCall('snapshot');
     if(row.revision!==3)return null;
     return (await decryptBackup(row.envelope,mainKey.key)).data.classes.map(x=>x.id).sort().join(',');
    },'one,rollback-ack,rollback-local',30000,'pending local data must reach v1 only after explicit reconciliation');
    await page.bringToFront();
    await reconnect(main,page);
    await eventually(()=>classIds(page),'one,rollback-ack,rollback-local',30000,'operator must load the reconciled v1 revision');
    assert.deepEqual(await markerOn(otherPage),{v1:3,v2:null,pending:false});
    assert.deepEqual(await markerOn(page),{v1:3,v2:null,pending:false});
    console.log('PROTECTED TID V2 ROLLBACK PASS: stale local copy refused, committed lost ACK recovered, unsent local record retained, both protected profiles explicitly returned to v1.');
   }else if(!soakMs){
    await page.bringToFront();await page.locator('.foreground-sync-notice').waitFor({state:'hidden'});
    const runtimeStatus=p=>p.evaluate(async()=>(await import('/js/account-runtime.js')).accountRuntime().status()?.deviceId??null);
    const logout=p=>p.evaluate(async()=>(await import('/js/account-runtime.js')).accountRuntime().logout());
    assert.deepEqual(await logout(page),{revoked:true,forgotten:true});
    const connectRemembered=async (target,name)=>{
     await target.evaluate(async()=>{(await import('/js/screens/teachapp-id.js')).openTeachAppId();});
     const remember=target.getByLabel('Запомнить вход',{exact:true});assert.equal(await remember.isChecked(),false);
     await target.getByLabel('Почта TeachApp ID').fill('synthetic@example.invalid');
     await target.getByLabel('Пароль TeachApp ID').fill('synthetic-password');
     await target.getByLabel('Название устройства').fill(name);await remember.check();
     await target.getByRole('button',{name:'Войти',exact:true}).click();
     await target.getByText('Вход запомнен на этом устройстве',{exact:true}).waitFor();
     const device=await runtimeStatus(target);assert.ok(device);await closeAccount(target);return device;
    };
    const device=await connectRemembered(page,'Protected restored device');
    const signIns=counters.passwords,requests=counters.mainRequests;
    const unlock=async(target=page)=>{
     await target.getByRole('heading',{name:'Защищённый TeachApp'}).waitFor();
     for(const [scope,password] of Object.entries({school:'synthetic-school-ui',coach:'synthetic-coach-ui',workspace:'synthetic-workspace-ui'}))await target.locator('input[name='+scope+']').fill(password);
     await target.getByRole('button',{name:'Войти',exact:true}).click();await target.locator('.workspace-nav').waitFor();
    };
    await page.reload();await page.getByRole('heading',{name:'Защищённый TeachApp'}).waitFor();
    assert.equal(counters.mainRequests,requests,'locked page must not contact TeachID');
    await main.setOffline(true);await unlock();assert.equal(await runtimeStatus(page),null);
    assert.equal(await valueOn(page),offlineClass.name,'offline unlock must preserve the local journal');
    await main.setOffline(false);
    await eventually(()=>runtimeStatus(page),device,20000,'unlock must recover the same grant after network returns');
    assert.equal(counters.passwords,signIns,'restoring an authorized grant must not send a password');
    // Two genuinely separate protected profiles, both restored from their
    // own local credential after a reload. Only the server broadcasts a hint.
    await otherPage.bringToFront();
    assert.deepEqual(await logout(otherPage),{revoked:true,forgotten:true});
    const peerRemembered=await connectRemembered(otherPage,'Protected remembered desktop');
    const passwordBaseline=counters.passwords;
    await otherPage.reload();await unlock(otherPage);
    await eventually(()=>runtimeStatus(otherPage),peerRemembered,20000,'desktop must restore its own grant');
    await page.bringToFront();
    const known=(await mainCall('v2/head')).revision,watchUrl=apiOrigin+'/v1/workspaces/tid-main/account-sync/v2/watch/'+known;
    const fresh={...offlineClass,name:'Synthetic edit across restarted remembered profiles'};
    // Retain the actual routed watch receipt before the browser discards its
    // response body during navigation. Polling alone cannot satisfy this check.
    mainWatchReceipts.length=0;
    const append=otherPage.waitForResponse(r=>r.url()===apiOrigin+'/v1/workspaces/tid-main/account-sync/v2/append'&&r.status()===201,{timeout:20000});
    assert.equal(await page.evaluate(()=>document.visibilityState),'visible');
    assert.equal(await otherPage.evaluate(()=>document.visibilityState),'visible');
    const started=performance.now();
    await otherPage.evaluate(async row=>(await import('/js/db.js')).put('classes',row),fresh);
    await append;
    await eventually(()=>mainWatchReceipts.some(r=>r.url===watchUrl&&r.revision===known+1),true,25000,'browser must receive the new revision from its watch request');
    await classOn(page,fresh.name,6000);
    assert.equal(await revisionOn(page),known+1);assert.equal(counters.passwords,passwordBaseline);
    console.log('PROTECTED REMEMBERED WATCH PASS: separate reloaded sessions; automatic delivery ms:',Math.round(performance.now()-started));
    if(gradeReviewQa){
     const readGrade=p=>p.evaluate(async id=>(await (await import('/js/db.js')).get('marks',id))?.value,qaMark);
     const editGrade=(p,value)=>p.evaluate(async({id,studentId,lessonId,value})=>{
      const db=await import('/js/db.js'),{appendGradeHistory,gradeState}=await import('/js/grade-history.js');
      await db.transaction(['marks','workRecords'],'readwrite',async stores=>{
       const before=await stores.marks.get(id),after={...before,value};
       await stores.marks.put(after);await appendGradeHistory(stores.workRecords,{scope:'lesson',studentId,lessonId},gradeState(before),gradeState(after));
      });
     },{id:qaMark,studentId:qaPupil,lessonId:qaLesson,value});
     const peerGrade=async value=>{
      await otherPage.bringToFront();
      const prior=(await mainCall('v2/head')).revision;
      await editGrade(otherPage,value);
      await eventually(()=>revisionOn(otherPage),prior+1,20000,'peer grade must reach the isolated worker');
     };
     const openArchive=()=>page.evaluate(async()=>Boolean((await (await import('/js/db.js')).get('meta','sync-checkpoint-tid-grade-conflicts'))?.open));
     assert.equal(await readGrade(page),'3');assert.equal(await readGrade(otherPage),'3');
     await main.setOffline(true);await editGrade(page,'4');await peerGrade('5');await main.setOffline(false);
     await page.bringToFront();await eventually(openArchive,true,20000,'initial conflict must open without changing either grade');
     await peerGrade('2');
     await page.bringToFront();
     await page.evaluate(async()=>{(await import('/js/screens/teachapp-id.js')).openTeachAppId();});
     const review=page.getByRole('button',{name:'Проверить расхождения и удаления',exact:true});
     await review.click();
     const entry=page.locator('[data-sync-grade-review]');await entry.waitFor();
     assert.equal(await entry.count(),1);
     assert.match(await entry.innerText(),/На этом устройстве: 4/);
     assert.match(await entry.innerText(),/В облаке: 2/);
     const select=entry.getByRole('combobox');assert.equal(await select.count(),1);assert.equal(await select.inputValue(),'');
     const apply=page.getByRole('button',{name:'Проверить и применить',exact:true});
     await apply.click();await page.getByText('Выберите версию каждой записи',{exact:true}).waitFor();
     assert.equal(await readGrade(page),'4');
     await select.selectOption('remote');
     await peerGrade('1');await page.bringToFront();
     await apply.click();await page.getByText('Данные изменились или выбор не согласован. Проверьте заново.',{exact:true}).waitFor();
     assert.equal(await readGrade(page),'4');
     await review.click();await entry.getByText(/В облаке: 1/).waitFor();
     assert.equal(await select.inputValue(),'');await select.selectOption('remote');
     const revision=(await mainCall('v2/head')).revision;
     await apply.click();
     await page.getByRole('alertdialog').getByRole('button',{name:'Применить',exact:true}).click();
     await eventually(()=>readGrade(page),'1',10000,'confirmed cloud grade must be applied locally');
     await eventually(openArchive,false,10000,'explicit choice closes the open dispute');
     assert.equal((await mainCall('v2/head')).revision,revision,'choice of cloud copy must not create another write');
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
     await closeAccount(page);
     console.log('PROTECTED TEACHID GRADE UI PASS: paired choice, no default, stale review refusal, refreshed confirmation and no extra revision.');
    }
    await page.bringToFront();
    assert.equal(await page.evaluate(()=>document.visibilityState),'visible');
    assert.equal(await runtimeStatus(page),device,'account must still be connected after closing the review');
    const logoutAfterReview=await logout(page);
    assert.deepEqual(logoutAfterReview,{revoked:true,forgotten:true},
      'Connected logout must revoke the server session: '+JSON.stringify(recentSessionStatus));
    await page.reload();await unlock();assert.equal(await runtimeStatus(page),null);
    assert.equal(counters.passwords,passwordBaseline);
    console.log('PROTECTED TEACHID RESUME PASS: opt-in, no TeachID calls before unlock, offline journal opens, same grant after reconnect without password, logout clears grant.');
    const revokedDevice=await connectRemembered(page,'Protected revoked offline device');
    const beforeRevocation=(await mainCall('v2/head')).revision, passwordCount=counters.passwords;
    const queued={...offlineClass,name:'Synthetic edit on revoked device'};
    await main.setOffline(true);await page.waitForFunction(()=>navigator.onLine===false);
    await page.evaluate(async row=>(await import('/js/db.js')).put('classes',row),queued);
    assert.equal(await valueOn(page),queued.name);
    assert.equal((await call('tid-main','devices/revoke',mainDevice.token,'POST',{deviceId:revokedDevice})).status,200);
    await main.setOffline(false);
    // The device is already revoked. Reopen locked first, then unlock the
    // local journal while offline and only then allow the server check.
    await page.reload();await page.getByRole('heading',{name:'Защищённый TeachApp'}).waitFor();
    await main.setOffline(true);await unlock();assert.equal(await valueOn(page),queued.name);
    assert.equal(await runtimeStatus(page),null);
    const denied=page.waitForResponse(r=>r.url()===apiOrigin+'/v1/workspaces/tid-main/identity/device-renew'&&r.status()===401,{timeout:20000});
    await main.setOffline(false);await denied;
    assert.equal(await runtimeStatus(page),null);assert.equal(counters.passwords,passwordCount);
    assert.equal(await valueOn(page),queued.name);
    assert.equal((await mainCall('v2/head')).revision,beforeRevocation,'revoked local edit must not reach the server');
    assert.deepEqual(await logout(page),{revoked:false,forgotten:true});
    assert.equal(await valueOn(page),queued.name,'forgetting denied grant must not delete queued local data');
    console.log('PROTECTED TEACHID REVOKED RESTART PASS: the server denies the revoked grant after unlock, no new sign-in, offline edit stays durable and unuploaded.');
   }
   assert.deepEqual(mainErrors,[]);
   console.log('TID V2 PROTECTED MAIN PWA PASS: actual encrypted vault, account login, blank-device adoption, history and verified backup UI against bundled Worker.');
  }finally{
   closingProtected=true;
   await Promise.all([main.close(),peer.close()]);
   // Let held synthetic requests finish before a later step replaces workerd.
   await Promise.allSettled([...pendingRoutes]);
  }

 }finally{await browser.close();}


 if(!soakMs){
 const pcMe=await call('firebase-w','me',pc.token),phoneMe=await call('firebase-w','me',phone.token);
 assert.equal(pcMe.member.id,phoneMe.member.id);assert.notEqual(pcMe.deviceId,phoneMe.deviceId);assert.equal((await call('firebase-w','members',phone.token)).members.length,1);
 assert.equal((await call('firebase-w','devices',pc.token)).devices.length,2);
 assert.equal((await call('firebase-w','teams',pc.token,'POST',{id:'device-team',name:'Team',players:[{id:'p',name:'Player',number:1}]})).status,201);
 assert.equal((await call('firebase-w','matches',pc.token,'POST',{id:'device-match',teamId:'device-team',opponent:'Opponent',bestOf:3,target:25,decider:15})).status,201);
 const lease=await call('firebase-w','matches/device-match/acquire',pc.token,'POST',{expectedRevision:0});assert.equal(lease.status,200);
 assert.equal(lease.match.lease.holderDeviceId,pc.device.id);
 assert.equal((await call('firebase-w','matches/device-match/acquire',phone.token,'POST',{expectedRevision:0})).status,409);
 assert.equal((await call('firebase-w','matches/device-match/score',phone.token,'POST',{generation:lease.match.generation,expectedRevision:0,opId:'phone-blocked',side:'ours'})).status,409);
 const pcScore={generation:lease.match.generation,expectedRevision:0,opId:'pc-score',side:'ours'};
 const scored=await call('firebase-w','matches/device-match/score',pc.token,'POST',pcScore);
 assert.equal(scored.status,200);assert.equal(scored.appliedRevision,1);assert.equal(scored.replayed,false);
 const wrongDevice=await call('firebase-w','matches/device-match/score',phone.token,'POST',pcScore);
 assert.equal(wrongDevice.status,409);assert.equal(wrongDevice.error,'op-conflict');
 const renewedPC=await call('firebase-w','identity/device-renew',await firebaseToken('firebase-owner'),'POST',{credential:pc.token});assert.equal(renewedPC.status,200);assert.equal(renewedPC.device.id,pc.device.id);
 assert.equal((await call('firebase-w','me',pc.token)).status,401);assert.equal((await call('firebase-w','me',phone.token)).status,200);
 assert.equal((await call('firebase-w','identity/device-renew',await firebaseToken('firebase-owner'),'POST',{credential:pc.token})).status,401);
 const replay=await call('firebase-w','matches/device-match/score',renewedPC.token,'POST',pcScore);
 assert.equal(replay.status,200);assert.equal(replay.replayed,true);assert.equal(replay.appliedRevision,1);assert.equal(replay.match.score.ours,1);
 const accountApi=secret=>({async request(path,method='GET',body){const result=await call('firebase-w',path,secret,method,body);if(result.status>=400)throw Object.assign(Error(result.error),{status:result.status});return result;}});
 const source=accountApi(renewedPC.token),target=accountApi(phone.token);
 const localPair=await createPairingRequest(target,'firebase-w',phone.device.id,pc.device.id);
 const pairInvite='TAD2.'+Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url');
 assert.equal((await call('firebase-w','sync-pairing',renewed.token)).status,403);
 await approvePairing(source,'firebase-w',localPair.row,localPair.fingerprint,pairInvite);
 await assert.rejects(receivePairing(source,'firebase-w',localPair),e=>e.status===403);
 assert.deepEqual(await receivePairing(target,'firebase-w',localPair),{kind:'device',code:pairInvite});
 await assert.rejects(receivePairing(target,'firebase-w',localPair),e=>e.status===404);
 const revokedPair=await createPairingRequest(target,'firebase-w',phone.device.id,pc.device.id);
 assert.equal((await call('firebase-w','devices/revoke',phone.token,'POST',{deviceId:pc.device.id})).status,200);
 assert.equal((await target.request('sync-pairing')).requests.length,0);
 assert.equal((await call('firebase-w','account-sync/snapshot',renewedPC.token)).status,401);
 assert.equal((await call('firebase-w','account-sync/snapshot',phone.token)).revision,1);
 await assert.rejects(receivePairing(target,'firebase-w',revokedPair),e=>e.status===404);
 console.log('TEACHAPP ID PAIRING PASS: selected device ECDH ciphertext, wrong recipient denied, single-use receive, revoked source invalidation.');

 assert.equal((await call('firebase-w','identity/device-renew',await firebaseToken('firebase-owner'),'POST',{credential:renewedPC.token})).status,401);
 assert.equal((await call('firebase-w','me',renewedPC.token)).status,401);
 const handoff=await call('firebase-w','matches/device-match/acquire',phone.token,'POST',{expectedRevision:1});assert.equal(handoff.status,200);assert.equal(handoff.match.lease.holderDeviceId,phone.device.id);
 await mf.dispose();mf=createRuntime();
 assert.equal((await call('firebase-w','me',phone.token)).status,200);
 const previousDeviceReceipt=await call('firebase-w','matches/device-match/score',phone.token,'POST',pcScore);
 assert.equal(previousDeviceReceipt.status,409);assert.equal(previousDeviceReceipt.error,'op-conflict');
 const nextScore=await call('firebase-w','matches/device-match/score',phone.token,'POST',{generation:handoff.match.generation,expectedRevision:1,opId:'phone-score',side:'ours'});
 assert.equal(nextScore.status,200);assert.equal(nextScore.match.score.ours,2);
 assert.equal((await call('firebase-w','me',renewedPC.token)).status,401);
 assert.equal((await call('firebase-w','session/revoke',phone.token,'POST',{})).status,200);
 assert.equal((await call('firebase-w','identity/device-renew',await firebaseToken('firebase-owner'),'POST',{credential:phone.token})).status,401);
 assert.equal((await call('firebase-w','me',renewed.token)).status,200);
 revokedSince=Math.floor(Date.now()/1000);assert.equal((await call('firebase-w','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'Revoked'})).status,401);revokedSince=0;
 disabledUid='firebase-owner';assert.equal((await call('firebase-w','identity/device',await firebaseToken('firebase-owner'),'POST',{name:'Disabled'})).status,401);disabledUid=null;
 console.log('TEACHAPP ID ACCOUNT STATUS PASS: revoked authentication and disabled account rejected by Firebase lookup.');
 console.log('TEACHAPP ID DEVICES PASS: simultaneous PC and phone, same member, independent renewal/revocation, fenced LIVE handoff, restart.');
 // Pilot exact-origin and single-workspace fence in the actual bundled Worker.
 // Fresh secrets and a synthetic signed token; no deployed identity or data.
 await mf.dispose();const pilotRoot=random(),pilotIssuer='https://securetoken.google.com/'+pilot.projectId;
 Object.assign(bindings,{TEACHAPP_PLATFORM_ORIGIN:pilot.origin,TEACHAPP_PLATFORM_API_ORIGIN:pilot.apiOrigin,TEACHAPP_PLATFORM_ROOT_HASH:await digestToken(pilotRoot),TEACHAPP_PLATFORM_BACKUP_KEY:random(),TEACHAPP_TID_SYNC_KEY:random(),TEACHAPP_PLATFORM_IDENTITY:JSON.stringify({provider:'firebase',projectId:pilot.projectId,epoch:random(),apiKey:'synthetic_public_key'}),TEACHAPP_PLATFORM_OPERATOR_IDENTITY:await digestToken(JSON.stringify([pilotIssuer,'firebase-owner'])),TEACHAPP_TID_V2_LAB_ENABLED:'false',TEACHAPP_TID_V2_PILOT_ENABLED:'true'});
 mf=createRuntime();
 const pilotCall=async(path,{workspace=pilot.workspace,from=pilot.origin,secret,method='GET',body}={})=>{
  const res=await mf.dispatchFetch(pilot.apiOrigin+'/v1/workspaces/'+workspace+'/'+path,{method,headers:{Origin:from,'CF-Connecting-IP':'192.0.2.41',...(secret?{Authorization:'Bearer '+secret}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:res.status,...await res.json()};
 };
 assert.equal((await pilotCall('account-sync/v2/status')).status,401);
 assert.equal((await pilotCall('account-sync/v2/status',{workspace:'teachapp'})).error,'pilot-workspace');
 assert.equal((await pilotCall('account-sync/v2/status',{from:'https://forz1k.github.io'})).status,403);
 const pilotToken=()=>firebaseToken('firebase-owner',{iss:pilotIssuer,aud:pilot.projectId});
 const pilotOwner=await pilotCall('identity/setup',{secret:await pilotToken(),method:'POST',body:{credential:pilotRoot,name:'Synthetic pilot',recoveryHash:await digestToken(random())}});assert.equal(pilotOwner.status,201);
 const pilotDevice=await pilotCall('identity/device',{secret:await pilotToken(),method:'POST',body:{name:'Pilot PC'}});assert.equal(pilotDevice.status,201);
 const pilotRead=(path,method='GET',body)=>pilotCall('account-sync/'+path,{secret:pilotDevice.token,method,body});
 const pilotKey=await pilotRead('key');assert.equal(pilotKey.revision,0);
 const pilotEnvelope=await encryptBackup({app:'teachapp-tid-sync',version:1,backupVersion:BACKUP_VERSION,binding:pilotKey.binding,revision:1,data},pilotKey.key);
 assert.equal((await pilotRead('snapshot','PUT',{expectedRevision:0,envelope:pilotEnvelope})).status,200);
 assert.equal((await pilotRead('v2/migrate','POST',confirm)).status,201);
 assert.equal((await pilotRead('v2/status')).mode,'v2');
 assert.equal((await pilotRead('snapshot')).status,409);
 bindings.TEACHAPP_TID_V2_PILOT_ENABLED='false';await mf.dispose();mf=createRuntime();
 assert.equal((await pilotRead('v2/status')).status,404);assert.equal((await pilotRead('snapshot')).status,409);
 assert.equal((await pilotCall('me',{workspace:'teachapp',secret:pilotDevice.token})).error,'pilot-workspace');
 console.log('TID 8.2 PILOT BOUNDARY PASS: exact isolated workspace, separate identity, old origin rejected, durable v1 fence after disabling pilot.');
 // Production pins are rehearsed against local workerd only. Separate
 // operator digest is required; the pilot flag cannot activate production.
 await mf.dispose();Object.assign(bindings,{TEACHAPP_PLATFORM_ORIGIN:production.origin,TEACHAPP_PLATFORM_API_ORIGIN:production.apiOrigin,TEACHAPP_PLATFORM_PREVIEW_ORIGIN:'https://teachapp-id-preview.pages.dev',TEACHAPP_TID_V2_PILOT_ENABLED:'true',TEACHAPP_TID_V2_PRODUCTION_ENABLED:'true'});delete bindings.TEACHAPP_TID_V2_REVIEW_DIGEST;mf=createRuntime();
 const prodCall=async(workspace=production.workspace,from=production.origin,path='account-sync/v2/status')=>{
  const res=await mf.dispatchFetch(production.apiOrigin+'/v1/workspaces/'+workspace+'/'+path,{headers:{Origin:from,'CF-Connecting-IP':'192.0.2.42'}});
  return {status:res.status,...await res.json()};
 };
 assert.equal((await prodCall()).error,'tid-v2-disabled');
 assert.equal((await prodCall(production.workspace,production.origin,'account-sync/key')).error,'unauthorized');
 bindings.TEACHAPP_TID_V2_REVIEW_DIGEST='f'.repeat(64);await mf.dispose();mf=createRuntime();
 assert.equal((await prodCall()).status,401);
 assert.equal((await prodCall('other-workspace')).error,'tid-v2-disabled');
 assert.equal((await prodCall(production.workspace,'https://teachapp-id-preview.pages.dev')).error,'tid-sync-disabled');
 bindings.TEACHAPP_TID_V2_PRODUCTION_ENABLED='false';await mf.dispose();mf=createRuntime();
 assert.equal((await prodCall()).error,'tid-v2-disabled');
 console.log('TID 8.2 PRODUCTION GATE PASS: explicit digest, exact workspace/origin, preview and default-disabled isolation; synthetic Worker only.');

 }

 }
}finally{closedMigrationHttps?.close();await mf.dispose();await rm(dir,{recursive:true,force:true});}
