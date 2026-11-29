import test from 'node:test';
import assert from 'node:assert/strict';
import {FIREBASE_JWKS,firebaseKeySource,verifyFirebaseAssertion,firebaseAccountCurrent} from '../server/platform-firebase-identity.mjs';
import {identityConfig,identitySessionEpoch,identityPlan} from '../server/platform-identity.mjs';
import {digestToken} from '../server/cloudflare-protocol.mjs';
const now=1800000000000,t=now/1000,projectId='teachapp-synthetic',epoch='a'.repeat(64);
const config=identityConfig(JSON.stringify({provider:'firebase',projectId,epoch,apiKey:'synthetic_public_key'}));
const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const pub=await crypto.subtle.exportKey('jwk',pair.publicKey),jwk={kid:'key1',kty:'RSA',alg:'RS256',use:'sig',e:pub.e,n:pub.n};
const claims={iss:config.issuer,aud:projectId,sub:'owner',user_id:'owner',iat:t,exp:t+3600,auth_time:t-20,firebase:{sign_in_provider:'password'}};
const header={alg:'RS256',typ:'JWT',kid:jwk.kid};
const b64=x=>Buffer.from(x).toString('base64url'),json=x=>b64(JSON.stringify(x));
const sign=async(p=claims,h=header,key=pair.privateKey)=>{const text=json(h)+'.'+json(p);return text+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(text)));};
const check=async(p,h,key)=>verifyFirebaseAssertion(config,await sign(p,h,key),now,async()=>jwk,async()=>true);
test('Firebase identity verifies signed UID and exact project, ignores client role, and scopes one-use exchange',async()=>{
 const one=await check(),two=await check({...claims,email:'changed@example.invalid',role:'owner',workspaceId:'foreign'});
 assert.equal(one.identityHash,await digestToken(JSON.stringify([config.issuer,'owner'])));assert.equal(one.identityHash,two.identityHash);assert.notEqual(one.assertionHash,two.assertionHash);assert.equal(one.expiresAt,(t+3600)*1000);assert.deepEqual(await check(),one);
 assert.ok(await check({...claims,firebase:{sign_in_provider:'google.com'}}));
 for(const p of [{...claims,aud:'other-project'},{...claims,iss:'https://other.invalid'},{...claims,sub:''},{...claims,user_id:'different'},{...claims,iat:t+1},{...claims,exp:t},{...claims,exp:t+3601},{...claims,auth_time:t+1},{...claims,nbf:t+1},{...claims,firebase:{sign_in_provider:'anonymous'}},{...claims,firebase:{sign_in_provider:'custom'}},{...claims,firebase:{sign_in_provider:'password',tenant:'tenant'}}])assert.equal(await check(p),null);
 for(const h of [{...header,alg:'none'},{...header,kid:'unknown'},{...header,jku:'https://evil.invalid/'}])assert.equal(await check(claims,h),null);
 const foreign=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},false,['sign','verify']);assert.equal(await check(claims,header,foreign.privateKey),null);
 const ownerHash=one.identityHash;
 assert.equal(identityPlan(null,{identityHash:ownerHash,path:'identity/bootstrap',method:'POST',body:{credentialHash:'b'.repeat(64),name:'Synthetic'},now,candidate:true,identityExpiresAt:one.expiresAt,operatorIdentity:'c'.repeat(64),workspaceId:'w'}).error.status,401);
});
test('Google key cache uses only fixed HTTPS endpoint; coalesces refresh, denies unknown kid and stale keys',async()=>{
 let clock=now,calls=0,fail=false;
 const getKey=firebaseKeySource({clock:()=>clock,fetcher:async(url,opts)=>{calls++;assert.equal(url,FIREBASE_JWKS);assert.equal(opts.redirect,'manual');assert.equal(opts.credentials,'omit');return fail?new Response('',{status:503}):new Response(JSON.stringify({keys:[jwk]}),{headers:{'Cache-Control':'public, max-age=30','Age':'5'}});}});
 assert.deepEqual(await Promise.all([getKey('key1'),getKey('key1')]),[jwk,jwk]);assert.equal(calls,1);
 assert.equal(await getKey('unknown'),null);assert.equal(calls,1);
 clock+=24999;assert.deepEqual(await getKey('key1'),jwk);assert.equal(calls,1);
 clock+=1;fail=true;assert.equal(await getKey('key1'),null);assert.equal(await getKey('key1'),null);assert.equal(calls,2);
 clock+=10000;fail=false;assert.deepEqual(await getKey('key1'),jwk);assert.equal(calls,3);
 const redirected=firebaseKeySource({clock:()=>now,fetcher:async()=>new Response(null,{status:302,headers:{Location:'https://foreign.invalid/keys'}})});assert.equal(await redirected('key1'),null);
});
test('Firebase configuration is explicit; session epoch invalidates prior bearers without key pin change',async()=>{
 assert.ok(config);for(const c of [{provider:'firebase',projectId,epoch,issuer:'https://evil.invalid'},{provider:'firebase',projectId:'https://evil.invalid',epoch},{provider:'firebase',projectId,epoch:'bad'}])assert.equal(identityConfig(JSON.stringify(c)),null);
 const id='c'.repeat(64),base=await identitySessionEpoch(config,id);
 assert.notEqual(base,await identitySessionEpoch({...config,epoch:'d'.repeat(64)},id));assert.notEqual(base,await identitySessionEpoch(config,'e'.repeat(64)));
});

test('Firebase lookup requires matching enabled user and non-revoked authentication time',async()=>{
 const lookup=async(user,status=200)=>firebaseAccountCurrent(config,'signed.token.value','owner',t,{fetcher:async(url,opts)=>{
  assert.equal(url,'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=synthetic_public_key');assert.equal(opts.redirect,'manual');assert.equal(opts.credentials,'omit');assert.deepEqual(JSON.parse(opts.body),{idToken:'signed.token.value'});return new Response(JSON.stringify({users:[user]}),{status});
 }});
 const valid={localId:'owner',validSince:String(t)};
 assert.equal(await lookup(valid),true);for(const u of [{...valid,disabled:true},{...valid,localId:'other'},{...valid,validSince:String(t+1)},{...valid,validSince:undefined}])assert.equal(await lookup(u),false);
 assert.equal(await lookup(valid,503),false);
 const signed=await sign();assert.equal(await verifyFirebaseAssertion(config,signed,now,async()=>jwk,async()=>false),null);
});


test('Production key cache has request-local in-flight fetches and reuses only completed public data',async()=>{
 let calls=0,release;
 const wait=new Promise(resolve=>{release=resolve;});
 const getKey=firebaseKeySource({coalesce:false,clock:()=>now,fetcher:async()=>{
  calls++;await wait;return new Response(JSON.stringify({keys:[jwk]}),{headers:{'Cache-Control':'public, max-age=30'}});
 }});
 const requests=Array.from({length:5},()=>getKey('key1'));
 assert.equal(calls,4);release();
 const results=await Promise.all(requests);assert.deepEqual(results.slice(0,4),[jwk,jwk,jwk,jwk]);assert.equal(results[4],null);
 assert.deepEqual(await getKey('key1'),jwk);assert.equal(calls,4);
});
