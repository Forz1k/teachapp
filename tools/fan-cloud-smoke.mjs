/* Exact candidate bundles in local workerd with real SQLite Durable Objects.
 * All outbound requests intercepted; no real providers, secrets or data. */
import assert from 'node:assert/strict';
import {Miniflare,Response,convertV4MiniflareOptions} from 'miniflare';
import {readdir,readFile,mkdtemp,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {digest} from '../server/fan-poll.mjs';
import {budgetLimits} from '../server/teach-ai-budget.mjs';
const args=process.argv.slice(2);assert.equal(args.length,4,'Expected AI, poll, notification and public prediction bundle directories');
async function bundle(dir){const entries=(await readdir(dir)).filter(n=>/\.(m?js)$/.test(n));assert.equal(entries.length,1);return readFile(resolve(dir,entries[0]),'utf8');}
const [ai,poll,notify,publicPrediction]=await Promise.all(args.map(bundle));
const root=await mkdtemp(join(tmpdir(),'teachapp-fan-cloud-'));
const origin='https://synthetic-ui.example.invalid',api='https://synthetic-api.example.invalid',source='https://synthetic-demo.firebaseio.com/publicTeams/test/club.json',endpoint='https://fcm.googleapis.com/fcm/send/synthetic-fan';
const random=()=>Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),owner=random(),joinCode=random(),device=random(),aiToken=random(),storageKey=random();
const [ownerHash,joinHash,aiHash]=await Promise.all([digest(owner),digest(joinCode),digest(aiToken)]);
const b64=v=>Buffer.from(v).toString('base64url');
const vapid=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),jwk=await crypto.subtle.exportKey('jwk',vapid.privateKey);
const receiver=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
const subscription={endpoint,p256dh:b64(await crypto.subtle.exportKey('raw',receiver.publicKey)),auth:b64(crypto.getRandomValues(new Uint8Array(16))),expirationTime:null};
const t=Date.now(),fixture={id:'fixture',opponent:'Synthetic guests',startAt:t+600000};
const initial={schema:1,team:'Synthetic club',updatedAt:t,schedule:[fixture],archive:[]};
const stat=number=>({side:'ours',number,points:3,attack:3,tip:0,ace:0,block:0});
const match={id:'match',scheduledId:'fixture',opponent:'Synthetic guests',startedAt:t,status:'live',set:1,score:{ours:0,theirs:0},setsWon:{ours:0,theirs:0},sets:[],serve:'ours',stats:[stat(2),stat(8)]};
const live={...initial,updatedAt:t+1,match,schedule:[]},finished={...live,updatedAt:t+2,match:{...match,status:'finished',setsWon:{ours:2,theirs:0},sets:[{ours:25,theirs:20},{ours:25,theirs:19}]}};
let publication=initial,sourceDown=false,reads=0,unexpected=0;const deliveries=[];
async function outbound(req){
 if(req.url===source&&req.method==='GET'){
  reads++;assert.equal(req.headers.get('Authorization'),null);assert.equal(req.headers.get('Cookie'),null);
  return sourceDown?new Response(null,{status:503}):new Response(JSON.stringify(publication),{headers:{'Content-Type':'application/json'}});
 }
 if(req.url==='https://challenges.cloudflare.com/turnstile/v0/siteverify'&&req.method==='POST'){
  const b=JSON.parse(await req.text());assert.equal(b.secret,'synthetic-secret');return new Response(JSON.stringify({success:b.response!=='bad',hostname:new URL(api).hostname,action:'prediction',cdata:'fixture'}),{headers:{'Content-Type':'application/json'}});
 }
 if(req.url===endpoint&&req.method==='POST'){
  const bytes=new Uint8Array(await req.arrayBuffer());
  assert.equal(req.headers.get('Content-Encoding'),'aes128gcm');assert.equal(req.headers.get('Topic'),'teachapp-fan-start');assert.match(req.headers.get('Authorization'),/^vapid t=/);
  assert.ok(bytes.length>86);assert.ok(!Buffer.from(bytes).includes(Buffer.from('Synthetic guests')));deliveries.push(bytes.length);return new Response(null,{status:201});
 }
 unexpected++;return new Response(null,{status:403});
}
let mf=null;
async function start(name,script,bindings,durableObjects,ratelimits){
 assert.equal(mf,null);
 mf=new Miniflare(convertV4MiniflareOptions({name,modules:true,script,compatibilityDate:'2026-11-01',bindings,durableObjects,ratelimits,resourcePersistencePath:join(root,name),enableDevRegistry:false,cf:{colo:'TST',country:'GB'},upstream:api,verbose:false,outboundService:outbound}));
 await mf.ready;
}
async function stop(){if(mf){await mf.dispose();mf=null;}}
async function call(path,body,credential,from=origin){
 const res=await mf.dispatchFetch(api+path,{method:body===undefined?'GET':'POST',headers:{Origin:from,...(credential?{Authorization:'Bearer '+credential}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:res.status,body:await res.json(),cors:res.headers.get('Access-Control-Allow-Origin')};
}
const rate=(name,namespace_id,limit)=>({[name]:{namespace_id,simple:{limit,period:60}}});
const pollBindings={FAN_POLL_MODE:'candidate',FAN_POLL_SOURCE_URL:source,FAN_POLL_ORIGIN:origin,FAN_POLL_SCOPE:'synthetic',FAN_POLL_OWNER_HASH:ownerHash};
const startPoll=bindings=>start('teachapp-fan-poll-candidate',poll,bindings,{POLLS:{className:'FanPolls',useSQLite:true}},rate('EDGE_LIMIT','80000904',120));
const noticeBindings={FAN_NOTIFY_MODE:'candidate',FAN_NOTIFY_AUTOMATION:'candidate',FAN_NOTIFY_SOURCE_URL:source,FAN_NOTIFY_SCOPE:'synthetic',FAN_NOTIFY_ORIGIN:origin,FAN_NOTIFY_OWNER_HASH:ownerHash,FAN_NOTIFY_JOIN_HASH:joinHash,FAN_NOTIFY_STORAGE_KEY:storageKey,FAN_NOTIFY_CONTACT:'mailto:test@example.invalid',FAN_NOTIFY_PROVIDERS:JSON.stringify([{origin:'https://fcm.googleapis.com',prefix:'/fcm/send/'}]),FAN_NOTIFY_VAPID_PRIVATE_JWK:JSON.stringify(Object.fromEntries(['kty','crv','x','y','d'].map(k=>[k,jwk[k]])))};
const startNotify=bindings=>start('teachapp-fan-notify-candidate',notify,bindings,{NOTICES:{className:'FanNotices',useSQLite:true}},rate('EDGE_LIMIT','80000905',60));
try{
 await startPoll({...pollBindings,FAN_POLL_MODE:'off'});
 assert.equal((await call('/v1/polls/prediction/fixture')).status,404);await stop();
 await startPoll(pollBindings);
 const prediction='/v1/polls/prediction/fixture',mvp='/v1/polls/mvp/match',body={options:['ours','theirs'],closesAt:t+300000,ballots:3};
 assert.equal((await call(prediction+'/create',body,owner,'https://wrong.example.invalid')).status,403);
 assert.equal((await call(prediction+'/create',body)).status,401);
 const created=await call(prediction+'/create',body,owner);assert.equal(created.status,201,JSON.stringify(created.body));const codes=created.body.codes;
 assert.equal(created.cors,origin);
 const votes=await Promise.all([call(prediction+'/vote',{choice:'ours',code:codes[0]}),call(prediction+'/vote',{choice:'theirs',code:codes[0]})]);
 assert.equal(votes.filter(v=>v.status===200).length,1);assert.ok(votes.every(v=>[200,409,503].includes(v.status)));
 assert.equal((await call(prediction)).body.total,1);
 await stop();await startPoll(pollBindings);
 assert.equal((await call(prediction)).body.total,1);
 sourceDown=true;assert.equal((await call(prediction+'/vote',{choice:'ours',code:codes[1]})).status,503);sourceDown=false;
 publication=live;assert.equal((await call(prediction+'/vote',{choice:'ours',code:codes[1]})).status,409);
 assert.equal((await call(prediction)).body.open,false);
 assert.equal((await call(mvp+'/create',{...body,options:[2,8]},owner)).status,409);
 const support='/v1/polls/reaction/match',supportOptions=['cheer','fire','heart'];
 const supportPoll=await call(support+'/create',{...body,options:supportOptions},owner);assert.equal(supportPoll.status,201);
 const supportCodes=supportPoll.body.codes;
 assert.equal((await call(support+'/vote',{choice:'heart',code:supportCodes[0]})).status,200);
 assert.equal((await call(support+'/vote',{choice:'fire',code:supportCodes[0]})).status,409);
 assert.deepEqual((await call(support)).body.counts,[0,0,1]);

 publication=finished;const m=await call(mvp+'/create',{...body,options:[2,8]},owner);assert.equal(m.status,201);
 assert.equal((await call(support+'/vote',{choice:'fire',code:supportCodes[1]})).status,409);
 assert.equal((await call(support)).body.open,false);

 assert.equal((await call(mvp+'/vote',{choice:8,code:m.body.codes[0]})).status,200);
 await stop();await startPoll(pollBindings);assert.equal((await call(mvp)).body.total,1);
 publication={...finished,updatedAt:t+3,match:{...finished.match,stats:[stat(2)]}};
 assert.equal((await call(mvp+'/vote',{choice:2,code:m.body.codes[1]})).status,409);
 await stop();console.log('FAN POLL WORKERD PASS: authoritative source, concurrency, restart and irreversible closure');
 publication=initial;await startNotify({...noticeBindings,FAN_NOTIFY_MODE:'off'});assert.equal((await call('/v1/config')).status,404);
 assert.equal((await mf.dispatchFetch(api+'/v1/calendar.ics')).status,404);
 await stop();await startNotify({...noticeBindings,FAN_CALENDAR_MODE:'candidate'});
 const calendar=await mf.dispatchFetch(api+'/v1/calendar.ics');
 assert.equal(calendar.status,200);assert.match(calendar.headers.get('Content-Type'),/^text\/calendar/);
 assert.match(await calendar.text(),/BEGIN:VEVENT/);
 const unchanged=await mf.dispatchFetch(api+'/v1/calendar.ics',{headers:{'If-None-Match':calendar.headers.get('ETag')}});
 assert.equal(unchanged.status,304);
 assert.equal((await call('/v1/subscribe',{join:random(),subscription,kinds:['start','result']},device)).status,403);
 assert.equal((await call('/v1/subscribe',{join:joinCode,subscription,kinds:['start','result']},device)).status,200);
 assert.equal((await call('/v1/status',undefined,device)).body.enabled,true);
 assert.equal((await call('/v1/sync',{},device)).status,401);
 assert.equal((await call('/v1/sync',{},owner)).body.announcements,0);
 publication=live;const first=await call('/v1/sync',{},owner);assert.equal(first.status,200);assert.equal(first.body.accepted,1,'Synthetic provider must accept start signal');assert.equal(deliveries.length,1);
 await stop();await startNotify(noticeBindings);assert.deepEqual((await call('/v1/status',undefined,device)).body.kinds,['start','result']);
 assert.equal((await call('/v1/preferences',{kinds:['start']},device)).status,200);
 assert.equal((await call('/v1/sync',{},owner)).body.announcements,0);
 assert.equal((await call('/v1/unsubscribe',{},device)).status,200);
 publication=finished;const result=await call('/v1/sync',{},owner);assert.equal(result.body.announcements,1);assert.equal(result.body.attempted,0);assert.equal(deliveries.length,1);
 await stop();console.log('FAN NOTIFY WORKERD PASS: encrypted provider request, persistence, deduplication and consent withdrawal');
 publication=initial;
 const startPrediction=()=>start('teachapp-public-prediction',publicPrediction,{PREDICTION_MODE:'public',PREDICTION_TEST:'yes',PREDICTION_ORIGIN:api,PREDICTION_SOURCE_URL:source,PREDICTION_HASH_KEY:randomKey,TURNSTILE_SECRET:'synthetic-secret',TURNSTILE_SITE_KEY:'synthetic-site'},{PREDICTIONS:{className:'PublicPredictions',useSQLite:true}},rate('EDGE_LIMIT','80000906',120));
 const randomKey=random();
 async function cast(device,token,choice='ours',from=api){const r=await mf.dispatchFetch(api+'/api/predictions/fixture',{method:token===undefined?'GET':'POST',headers:{Origin:from,'CF-Connecting-IP':'192.0.2.1','X-Prediction-Device':device,...(token===undefined?{}:{'Content-Type':'application/json'})},...(token===undefined?{}:{body:JSON.stringify({choice,token})})});return {status:r.status,body:await r.json()};}
 await startPrediction();
 const p1=random(),p2=random(),p3=random();
 assert.equal((await cast(p1)).body.total,0);
 const invalid=await cast(p1,'bad');assert.equal(invalid.status,403,JSON.stringify(invalid.body));
 assert.equal((await cast(p1,'first','ours','https://wrong.example.invalid')).status,403);
 const double=await Promise.all([cast(p1,'first'),cast(p1,'second','theirs')]);assert.ok(double.some(r=>r.status===200));assert.equal((await cast(p1)).body.total,1);
 const selected=(await cast(p1)).body.selected;assert.ok(['ours','theirs'].includes(selected));
 assert.equal((await cast(p1,'third')).body.selected,selected);
 assert.equal((await cast(p2,'fresh','theirs')).body.total,2);
 assert.equal((await cast(p3,'fresh')).status,409);
 await stop();await startPrediction();assert.equal((await cast(p1)).body.total,2);
 sourceDown=true;assert.equal((await cast(p3,'fourth')).status,503);sourceDown=false;
 publication=live;assert.equal((await cast(p3,'fourth')).status,409);
 const finalPrediction=await cast(p1);assert.equal(finalPrediction.body.open,false);assert.equal(finalPrediction.body.total,2);assert.equal(finalPrediction.body.selected,null);
 await stop();console.log('PUBLIC PREDICTION WORKERD PASS: same IP, duplicate, Turnstile, persistence and close');
 // AI binding intentionally absent: disabled endpoint and real persistent SQLite budget.
 const startAI=()=>start('teachapp-ai-review-candidate',ai,{TEACH_AI_MODE:'off',TEACH_AI_ORIGIN:origin,TEACH_AI_TOKEN_HASH:aiHash},{AI_BUDGET:{className:'TeachAiBudget',useSQLite:true}},rate('RATE_LIMIT','80000903',5));
 await startAI();assert.equal((await call('/v1/review',{},aiToken)).status,404);
 async function reserve(){const ns=await mf.getDurableObjectNamespace('AI_BUDGET'),stub=ns.get(ns.idFromName('owner-global-v1'));const r=await stub.fetch('https://internal.invalid/reserve',{method:'POST'});return r.status;}
 const reserves=await Promise.all(Array.from({length:budgetLimits.day+1},reserve));assert.equal(reserves.filter(v=>v===204).length,budgetLimits.day);assert.equal(reserves.filter(v=>v===429).length,1);
 await stop();await startAI();assert.equal(await reserve(),429);await stop();console.log('TEACHAI WORKERD PASS: disabled route, global SQLite budget and restart (no inference)');
 assert.ok(reads>0);assert.equal(unexpected,0);console.log('CLOUD CANDIDATES PASS: exact bundled scripts, synthetic outbound only; not deployed');
}finally{await stop();await rm(root,{recursive:true,force:true});}
