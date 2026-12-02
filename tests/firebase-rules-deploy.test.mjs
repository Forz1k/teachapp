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
