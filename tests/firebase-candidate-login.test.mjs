import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateFirebaseConfig,exchangeFirebaseCandidate} from '../platform-candidate/firebase-login.js';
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
