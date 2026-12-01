/* Local exact HTTPS preview bundle, synthetic source, intercepted push transport. */
import assert from 'node:assert/strict';
import {Miniflare,Response,convertV4MiniflareOptions} from 'miniflare';
import {readdir,readFile,mkdtemp,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {digest} from '../server/fan-poll.mjs';
const [bundle]=process.argv.slice(2),entries=(await readdir(bundle)).filter(n=>/\.(m?js)$/.test(n));assert.equal(entries.length,1);
const script=await readFile(resolve(bundle,entries[0]),'utf8'),dir=await mkdtemp(join(tmpdir(),'teachapp-cloud-preview-'));
const origin='https://preview.example.invalid',source='https://synthetic-demo.firebaseio.com/publicTeams/test/club.json',endpoint='https://fcm.googleapis.com/fcm/send/synthetic-preview',random=()=>Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),owner=random(),joinCode=random(),pollToken=random(),noticeToken=random(),aiToken=random(),device=random(),storage=random(),b64=v=>Buffer.from(v).toString('base64url');
const vapid=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),j=await crypto.subtle.exportKey('jwk',vapid.privateKey),receiver=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
const subscription={endpoint,p256dh:b64(await crypto.subtle.exportKey('raw',receiver.publicKey)),auth:b64(crypto.getRandomValues(new Uint8Array(16))),expirationTime:null};
const bindings={PREVIEW_MODE:'synthetic',PREVIEW_ORIGIN:origin,PREVIEW_SHA:'a'.repeat(40),PREVIEW_EXPIRES_AT:String(Date.now()+3600000),PREVIEW_OWNER_HASH:await digest(owner),TEACH_AI_MODE:'candidate',TEACH_AI_ORIGIN:origin,AI_OWNER_TOKEN:aiToken,TEACH_AI_TOKEN_HASH:await digest(aiToken),FAN_POLL_MODE:'candidate',FAN_POLL_ORIGIN:origin,FAN_POLL_SCOPE:'synthetic',FAN_POLL_SOURCE_URL:source,POLL_OWNER_TOKEN:pollToken,FAN_POLL_OWNER_HASH:await digest(pollToken),FAN_NOTIFY_MODE:'candidate',FAN_NOTIFY_AUTOMATION:'candidate',FAN_NOTIFY_ORIGIN:origin,FAN_NOTIFY_SCOPE:'synthetic',FAN_NOTIFY_SOURCE_URL:source,NOTICE_OWNER_TOKEN:noticeToken,FAN_NOTIFY_OWNER_HASH:await digest(noticeToken),FAN_NOTIFY_JOIN_HASH:await digest(joinCode),FAN_NOTIFY_STORAGE_KEY:storage,FAN_NOTIFY_CONTACT:'mailto:test@example.invalid',FAN_NOTIFY_PROVIDERS:JSON.stringify([{origin:'https://fcm.googleapis.com',prefix:'/fcm/send/'}]),FAN_NOTIFY_VAPID_PRIVATE_JWK:JSON.stringify(Object.fromEntries(['kty','crv','x','y','d'].map(k=>[k,j[k]])))};
let delivered=0,unexpected=0,mf=null;
function create(){return new Miniflare(convertV4MiniflareOptions({name:'teachapp-99-acceptance',modules:true,script,compatibilityDate:'2026-11-01',bindings,durableObjects:{SOURCE:{className:'PreviewSource',useSQLite:true},POLLS:{className:'FanPolls',useSQLite:true},NOTICES:{className:'FanNotices',useSQLite:true},AI_BUDGET:{className:'TeachAiBudget',useSQLite:true}},ratelimits:{RATE_LIMIT:{namespace_id:'9909001',simple:{limit:5,period:60}},POLL_RATE:{namespace_id:'9909002',simple:{limit:120,period:60}},NOTICE_RATE:{namespace_id:'9909003',simple:{limit:60,period:60}}},resourcePersistencePath:dir,enableDevRegistry:false,cf:{colo:'TST',country:'GB'},upstream:origin,verbose:false,outboundService:async req=>{
 if(req.url===endpoint&&req.method==='POST'){assert.equal(req.headers.get('Content-Encoding'),'aes128gcm');assert.equal(req.headers.get('Topic'),'teachapp-fan-update');assert.match(req.headers.get('Authorization'),/^vapid t=/);assert.ok((await req.arrayBuffer()).byteLength>86);delivered++;return new Response(null,{status:201});}
 unexpected++;return new Response(null,{status:403});
}}));}
async function call(path,body,credential,from=origin){const r=await mf.dispatchFetch(origin+path,{method:body===undefined?'GET':'POST',headers:{...(from?{Origin:from}:{}),...(credential?{Authorization:'Bearer '+credential}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,...await r.json()};}
const action=(a,key=owner)=>call('/api/owner',{action:a},key);
try{
 mf=create();await mf.ready;
 assert.equal((await call('/healthz')).status,200);assert.equal((await call('/healthz')).production,false);
 assert.equal((await mf.dispatchFetch(origin+'/')).status,200);
 assert.equal((await mf.dispatchFetch(origin+'/fan-notify-candidate/manifest.webmanifest')).status,200);
 assert.equal((await call('/api/owner',{action:'start'},owner,'https://evil.invalid')).status,403);
 assert.equal((await action('prediction','bad')).status,401);
 assert.equal((await call('/api/state')).stage,'planned');
 assert.equal((await call('/v1/config',undefined,null,null)).status,200);
 assert.equal((await call('/v1/subscribe',{join:joinCode,subscription},device)).status,200);
 const p=await action('prediction');assert.equal(p.status,201,JSON.stringify(p));assert.equal(p.codes.length,6);
 const vote=code=>call('/api/vote',{kind:'prediction',round:'1',choice:'ours',code});
 assert.equal((await vote(p.codes[0])).status,200);assert.equal((await vote(p.codes[0])).status,409);
 await mf.dispose();mf=create();await mf.ready;assert.equal((await call('/api/state')).prediction.total,1);
 const start=await action('start');assert.equal(start.status,200,JSON.stringify(start));assert.equal(start.notice.accepted,1,JSON.stringify(start));assert.equal(delivered,1);
 assert.equal((await vote(p.codes[1])).status,409);assert.equal((await call('/api/state')).prediction.open,false);
 assert.equal((await action('mvp')).status,409);
 assert.equal((await call('/v1/unsubscribe',{},device)).status,200);
 const finish=await action('finish');assert.equal(finish.status,200);assert.equal(finish.notice.attempted,0);assert.equal(delivered,1);
 const mvp=await action('mvp');assert.equal(mvp.status,201,JSON.stringify(mvp));
 assert.equal((await call('/api/vote',{kind:'mvp',round:'1',choice:8,code:mvp.codes[0]})).status,200);
 assert.equal((await call('/api/state')).mvp.total,1);
 assert.equal((await action('model')).status,404,'No actual AI binding in CI');
 assert.equal((await action('reset')).status,200);assert.equal((await call('/api/state')).round,'2');
 assert.equal(unexpected,0,'No external Firebase or unknown egress');
 await mf.dispose();mf=null;bindings.PREVIEW_EXPIRES_AT='1';mf=create();await mf.ready;assert.equal((await call('/healthz')).status,404);
 console.log('CLOUD HTTPS PREVIEW PASS: real SQLite, synthetic match, votes, restart, encrypted push, unsubscribe, expiry, no external Firebase or AI');
}finally{await mf?.dispose();await rm(dir,{recursive:true,force:true});}
