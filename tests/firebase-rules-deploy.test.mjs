import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {endpoint,digest,prepareTimeoutRules,makePlan,applyTimeout,unsealRules} from '../tools/firebase-rules-deploy.mjs';

const live={rules:{'.read':false,'.write':false,publishers:{'.read':false},publicTeams:{$uid:{$slug:{'.write':"root.child('publishers').child(auth.uid).val() === true",match:{'.validate':'existing'}}}},privateExample:{'.read':false},archiveMigration:{'.write':false}}};
const timeout={'.validate':"newData.parent().child('status').val() === 'live' && newData.child('deadline').val() === newData.child('startedAt').val() + 30000",'$other':{'.validate':false},...Object.fromEntries(['side','startedAt','deadline','remaining','ownStreak'].map(x=>[x,{'.validate':'newData.exists()'}]))};
const reference=structuredClone(live);reference.rules.publicTeams.$uid.$slug.match.timeout=timeout;delete reference.rules.privateExample;
const merged=prepareTimeoutRules(live,reference).document;
const before=digest(live),after=digest(merged);
function server(current=live){
 const calls=[];return {calls,read:()=>current,request:async(url,opts)=>{
  assert.equal(url,endpoint);assert.equal(opts.headers.Authorization,'Bearer test-token');
  assert.equal(opts.redirect,'error');calls.push(opts.method);
  if(opts.method==='PUT'){current=JSON.parse(opts.body);return new Response('{}');}
  assert.equal(opts.method,'GET');return Response.json(current);
 }};
}
test('inserts one audited subtree only; identical is no-op; divergent or permissive is refused',()=>{
 const copy=structuredClone(merged);delete copy.rules.publicTeams.$uid.$slug.match.timeout;
 assert.deepEqual(copy,live);assert.equal(live.rules.publicTeams.$uid.$slug.match.timeout,undefined);
 assert.equal(prepareTimeoutRules(merged,reference).changed,false);
 const diverged=structuredClone(merged);diverged.rules.publicTeams.$uid.$slug.match.timeout.remaining['.validate']='true';
 assert.throws(()=>prepareTimeoutRules(diverged,reference),/differs/);
 const unsafe=structuredClone(reference);unsafe.rules.publicTeams.$uid.$slug.match.timeout.side['.write']=true;
 assert.throws(()=>prepareTimeoutRules(live,unsafe),/Unexpected/);
});

test('plan only reads and creates a decryptable encrypted backup',async()=>{
 const output=await mkdtemp(join(tmpdir(),'teachapp-rules-test-'));
 try{
  const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
  const s=server();
  assert.deepEqual(await makePlan({template:reference,token:'test-token',publicKey,output,request:s.request}),{before,after,changed:true});
  assert.deepEqual(s.calls,['GET']);
  const raw=await readFile(join(output,'rules-backup.encrypted.json'),'utf8');
  assert.equal(raw.includes('privateExample'),false);
  assert.deepEqual(unsealRules(JSON.parse(raw),privateKey),live);
  assert.throws(()=>unsealRules({...JSON.parse(raw),sha256:'0'.repeat(64)},privateKey),/fingerprint/);
 }finally{await rm(output,{recursive:true,force:true});}
});

test('apply rechecks both fingerprints, confirms readback, and never writes changed or identical rules',async()=>{
 const s=server();
 const args={template:reference,token:'test-token',expectedBefore:before,expectedAfter:after,request:s.request};
 await assert.rejects(applyTimeout({...args,expectedBefore:'0'.repeat(64)}),/changed since/);
 await assert.rejects(applyTimeout({...args,expectedAfter:'0'.repeat(64)}),/Candidate/);
 assert.deepEqual(s.calls,['GET','GET']);
 assert.deepEqual(await applyTimeout(args),{changed:true,sha256:after});
 assert.deepEqual(s.calls.slice(-3),['GET','PUT','GET']);assert.deepEqual(s.read(),merged);
 assert.deepEqual(await applyTimeout({...args,expectedBefore:after}),{changed:false,sha256:after});
 assert.deepEqual(s.calls.slice(-1),['GET']);
});

test('manual-main gate refuses wrong context before contacting Firebase',()=>{
 const env={...process.env,GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'Forz1k/teachapp',GITHUB_REF:'refs/heads/feature',GITHUB_EVENT_NAME:'workflow_dispatch'};
 const result=spawnSync(process.execPath,['tools/firebase-rules-deploy.mjs','plan','should-not-exist'],{env,encoding:'utf8'});
 assert.notEqual(result.status,0);assert.match(result.stderr,/manual main workflow/);
});

test('pre-match workflow plans only the scoped rule and preserves every other rule',async()=>{
 const {preparePreMatchRules}=await import('../tools/prepare-prematch-candidate.mjs');
 const {applyReviewedRules}=await import('../tools/firebase-rules-deploy.mjs');
 const base=JSON.parse(await readFile(new URL('../firebase-portal.rules.json',import.meta.url),'utf8'));
 const reviewed=preparePreMatchRules(base).document;
 const leaf=x=>x.rules.publicTeams.$uid.$slug;
 const stripped=structuredClone(reviewed);
 delete leaf(stripped).preMatch;leaf(stripped)['.validate']=leaf(base)['.validate'];
 assert.deepEqual(stripped,base);
 assert.equal(preparePreMatchRules(reviewed).changed,false);
 const broken=structuredClone(reviewed);leaf(broken).preMatch['.validate']='true';
 assert.throws(()=>preparePreMatchRules(broken));
 const s=server(base),b=digest(base),a=digest(reviewed);
 await assert.rejects(applyReviewedRules({operation:'prematch',token:'test-token',expectedBefore:b,expectedAfter:b,request:s.request}),/Candidate rules changed/);
 assert.deepEqual(s.calls,['GET']);
 assert.deepEqual(await applyReviewedRules({operation:'prematch',token:'test-token',expectedBefore:b,expectedAfter:a,request:s.request}),{changed:true,sha256:a});
 assert.deepEqual(s.calls,['GET','GET','PUT','GET']);
 assert.deepEqual(s.read(),reviewed);
 assert.deepEqual(await applyReviewedRules({operation:'prematch',token:'test-token',expectedBefore:a,expectedAfter:a,request:s.request}),{changed:false,sha256:a});
 assert.deepEqual(s.calls,['GET','GET','PUT','GET','GET']);
});

test('coaching staff apply and rollback touch exact dedicated subtree and refuse unknown drift',async()=>{
 const {prepareCoachingStaffRules}=await import('../tools/firebase-rules-deploy.mjs');
 const reference=JSON.parse(await readFile(new URL("../firebase-portal.rules.json",import.meta.url),"utf8"));
 const current=structuredClone(reference);
 delete current.rules.publicCoachingStaff;
 const plan=prepareCoachingStaffRules(current,reference);
 const candidate=structuredClone(plan.document);
 delete candidate.rules.publicCoachingStaff;
 assert.deepEqual(candidate,current);
 assert.equal(prepareCoachingStaffRules(plan.document,reference).changed,false);
 const legacy=structuredClone(plan.document);
 delete legacy.rules.publicCoachingStaff.$uid.$slug.coaches.$i.photo;
 assert.deepEqual(prepareCoachingStaffRules(legacy,reference).document,plan.document);
 const rolled=prepareCoachingStaffRules(plan.document,reference,{rollback:true});
 assert.deepEqual(rolled.document.rules.publicCoachingStaff,{'.read':false,'.write':false});
 assert.deepEqual(prepareCoachingStaffRules(rolled.document,reference).document,plan.document);
 const drift=structuredClone(plan.document);drift.rules.publicCoachingStaff.$uid.$slug['.read']=true;
 assert.throws(()=>prepareCoachingStaffRules(drift,reference),/differs/);
});
