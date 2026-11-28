import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateFirebaseConfig,exchangeFirebaseCandidate,openFirebaseDevice,firebaseDeviceVault} from '../platform-candidate/firebase-login.js';
const config={origin:'https://app.example.invalid',apiOrigin:'https://api.example.invalid',firebase:{projectId:'synthetic-project',apiKey:'synthetic_public_key'}};
const location=new URL(config.origin+'/platform-candidate/'),token='synthetic.header.signature',issued={workspaceId:'demo',token:'a'.repeat(64),member:{id:'m',role:'owner'}};
const params={config,location,workspace:'demo',email:'synthetic@example.invalid',password:'synthetic-only',mode:'identity/session'};
test('TeachApp ID candidate sends password only to Firebase and signed token only to configured Worker',async()=>{
 const calls=[];
 const fetcher=async(url,opts)=>{
  calls.push({url,opts});
  if(url.startsWith('https://identitytoolkit.googleapis.com/'))return new Response(JSON.stringify({localId:'m',idToken:token,refreshToken:'synthetic-refresh',expiresIn:'3600'}));
  return new Response(JSON.stringify(issued));
 };
 assert.deepEqual(await exchangeFirebaseCandidate({...params,fetcher}),issued);assert.equal(calls.length,2);
 assert.deepEqual(JSON.parse(calls[0].opts.body),{email:params.email,password:params.password,returnSecureToken:true});assert.equal(calls[0].opts.redirect,'error');assert.equal(calls[0].opts.credentials,'omit');
 assert.equal(calls[1].url,config.apiOrigin+'/v1/workspaces/demo/identity/session');assert.equal(calls[1].opts.headers.Authorization,'Bearer '+token);assert.deepEqual(JSON.parse(calls[1].opts.body),{});assert.ok(!JSON.stringify(calls[1]).includes(params.password));assert.ok(!JSON.stringify(calls[1]).includes('synthetic-refresh'));
});
test('TeachApp ID cannot run from public app, LAB, malformed config or after cancellation',async()=>{
 assert.ok(candidateFirebaseConfig(config,location));let calls=0;
 const fetcher=async()=>{calls++;throw Error('Unexpected call');};
 for(const value of [new URL(config.origin+'/index.html'),new URL(config.origin+'/platform-candidate/?a=1'),new URL('http://localhost/platform-candidate/'),new URL('https://foreign.invalid/platform-candidate/')])await assert.rejects(exchangeFirebaseCandidate({...params,location:value,fetcher}),/не настроен/);
 await assert.rejects(exchangeFirebaseCandidate({...params,config:{...config,firebase:null},fetcher}),/не настроен/);
 await assert.rejects(exchangeFirebaseCandidate({...params,mode:'identity/bootstrap',fetcher}),/неверный код/);
 await assert.rejects(exchangeFirebaseCandidate({...params,permitted:()=>false,fetcher}),/прерван/);
 assert.equal(calls,0);
 let allowed=true;
 await assert.rejects(exchangeFirebaseCandidate({...params,permitted:()=>allowed,fetcher:async()=>{calls++;allowed=false;return new Response(JSON.stringify({localId:'m',idToken:token,refreshToken:'synthetic-refresh',expiresIn:'3600'}));}}),/прерван/);
 assert.equal(calls,1,'No Worker exchange after cancellation');
});

test('Remembered device uses same bearer on reload, renews only with previous credential, and stops after revocation',async()=>{
 let row=null,calls=[],expired=false,revoked=false,current='b'.repeat(64);
 const storageFactory=()=>({
  async load(){return row;},
  async remember(binding,value){row={generation:'g',refreshToken:value,binding};return 'g';},
  async rotate(binding,generation,value){if(row?.generation!==generation)return false;row={generation,refreshToken:value,binding};return true;},
  async forget(){row=null;return true;}
 });
 const me={workspaceId:'demo',deviceId:'pc',member:issued.member},response=(v,status=200)=>new Response(JSON.stringify(v),{status});
 const fetcher=async(url,opts)=>{
  calls.push({url,opts});
  if(url.startsWith('https://identitytoolkit.googleapis.com/'))return response({localId:'m',idToken:token,refreshToken:'refresh1',expiresIn:'3600'});
  if(url.startsWith('https://securetoken.googleapis.com/'))return response({user_id:'m',id_token:token,refresh_token:'refresh2',expires_in:'3600'});
  if(url.endsWith('/me'))return expired||revoked?response({error:'unauthorized'},401):response(me);
  if(url.endsWith('/identity/device'))return response({workspaceId:'demo',token:current,device:{id:'pc'}},201);
  if(url.endsWith('/identity/device-renew')){
   assert.equal(JSON.parse(opts.body).credential,current);if(revoked)return response({error:'unauthorized'},401);
   current='c'.repeat(64);expired=false;return response({workspaceId:'demo',token:current,device:{id:'pc'}});
  }
  throw Error('Unexpected URL');
 };
 const args={...params,deviceName:'PC',remember:true,storageFactory,fetcher};
 const first=await openFirebaseDevice(args);assert.equal(first.deviceId,'pc');assert.equal(first.remembered,true);
 assert.equal(JSON.parse(row.refreshToken).refreshToken,'refresh1');
 calls=[];const second=await openFirebaseDevice({...args,restore:true});assert.equal(second.token,first.token);assert.equal(calls.length,1);assert.ok(calls[0].url.endsWith('/me'));
 calls=[];expired=true;const renewed=await openFirebaseDevice({...args,restore:true});assert.equal(renewed.deviceId,'pc');assert.equal(renewed.token,'c'.repeat(64));assert.equal(JSON.parse(row.refreshToken).refreshToken,'refresh2');assert.ok(calls.some(x=>x.url.endsWith('/identity/device-renew')));
 calls=[];revoked=true;await assert.rejects(openFirebaseDevice({...args,restore:true}),/401/);assert.ok(!calls.some(x=>x.url.endsWith('/identity/device')));
 await firebaseDeviceVault(config,'demo',{location,storageFactory}).forget();assert.equal(row,null);
});

test('Configured Google login sends Google credential only to Firebase and receives server-authorized device',async()=>{
 const googleClientId='12345-synthetic.apps.googleusercontent.com',cfg={...config,firebase:{...config.firebase,googleClientId}};
 const googleCredential='synthetic.google.credential',calls=[];
 const fetcher=async(url,opts)=>{
  calls.push({url,opts});
  if(url.startsWith('https://identitytoolkit.googleapis.com/')){
   assert.ok(url.includes('accounts:signInWithIdp'));const body=JSON.parse(opts.body),p=new URLSearchParams(body.postBody);
   assert.equal(p.get('id_token'),googleCredential);assert.equal(p.get('providerId'),'google.com');assert.equal(body.requestUri,cfg.origin+'/platform-candidate/');
   return new Response(JSON.stringify({localId:'m',idToken:token,refreshToken:'synthetic-refresh',expiresIn:'3600'}));
  }
  if(url.endsWith('/identity/device')){assert.equal(opts.headers.Authorization,'Bearer '+token);assert.ok(!JSON.stringify(opts).includes(googleCredential));return new Response(JSON.stringify({workspaceId:'demo',token:'b'.repeat(64),device:{id:'pc'}}));}
  return new Response(JSON.stringify({workspaceId:'demo',deviceId:'pc',member:issued.member}));
 };
 const opened=await openFirebaseDevice({...params,config:cfg,googleCredential,deviceName:'PC',fetcher});assert.equal(opened.deviceId,'pc');assert.equal(calls.length,3);
 await assert.rejects(openFirebaseDevice({...params,googleCredential,deviceName:'PC',fetcher}),/Google вход не настроен/);
 assert.equal(calls.length,3);
});


test('Atomic owner setup hashes independent recovery locally; only root credential reaches the signed Worker',async()=>{
 const root='a'.repeat(64),recoveryCode='b'.repeat(64),calls=[];
 const fetcher=async(url,opts)=>{
  calls.push({url,opts});
  if(url.startsWith('https://identitytoolkit.googleapis.com/'))return new Response(JSON.stringify({localId:'m',idToken:token,refreshToken:'refresh',expiresIn:'3600'}));
  return new Response(JSON.stringify(issued));
 };
 await exchangeFirebaseCandidate({...params,mode:'identity/setup',credential:root,recoveryCode,name:'TeachApp',fetcher});
 assert.equal(calls.length,2);assert.ok(calls[1].url.endsWith('/identity/setup'));
 const packet=JSON.parse(calls[1].opts.body),expected=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(recoveryCode))).toString('hex');
 assert.deepEqual(packet,{credential:root,name:'TeachApp',recoveryHash:expected});assert.ok(!JSON.stringify(calls).includes(recoveryCode));
 await assert.rejects(exchangeFirebaseCandidate({...params,mode:'identity/setup',credential:root,recoveryCode:root,name:'TeachApp',fetcher}),/неверный код/);
 assert.equal(calls.length,2);
});
