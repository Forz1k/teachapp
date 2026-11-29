import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {portalSessionStorage} from '../js/portal-session-storage.js';
import {firebaseResume} from '../js/firebase-portal.js';

const origin='https://demo-default-rtdb.europe-west1.firebasedatabase.app',apiKey='public_api_key_demo';
const binding={id:'remember-storage',origin,apiKey,uid:'owner1',slug:'demo'};
test('Device login is encrypted, scoped, rotated and cannot resurrect after logout',async()=>{
 const a=portalSessionStorage(),b=portalSessionStorage(),generation=await a.remember(binding,'SYNTHETIC_REFRESH');
 assert.deepEqual(await b.load(binding),{generation,refreshToken:'SYNTHETIC_REFRESH'});
 assert.equal(await b.load({...binding,uid:'other'}),null);
 assert.equal(await b.load({...binding,slug:'other'}),null);
 const row=await new Promise((resolve,reject)=>{const req=indexedDB.open('teachapp-portal-auth-v1',1);req.onerror=()=>reject(req.error);req.onsuccess=()=>{const db=req.result,read=db.transaction('sessions').objectStore('sessions').get(binding.id);read.onsuccess=()=>{db.close();resolve(read.result);};read.onerror=()=>{db.close();reject(read.error);};};});
 assert.equal(row.key.extractable,false);assert.equal('refreshToken' in row,false);assert.ok(row.cipher.byteLength>0);
 assert.equal(await b.rotate(binding,generation,'ROTATED'),true);
 assert.equal((await a.load(binding)).refreshToken,'ROTATED');
 assert.equal(await a.forget(binding.id,generation),true);
 assert.equal(await b.rotate(binding,generation,'STALE'),false);assert.equal(await a.load(binding),null);
});
test('Refresh rejects a different Firebase owner',async()=>{
 await assert.rejects(()=>firebaseResume(apiKey,'owner1','SYNTHETIC',async()=>new Response(JSON.stringify({user_id:'other',id_token:'x',refresh_token:'y'}))),/недействителен/);
});
test('Remembered portal session restores after reload without password and is forgotten on logout',async()=>{
 const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 const id='remember-integration',calls=[];
 const fake=async(url,options={})=>{
  calls.push(url);
  if(url.includes('identitytoolkit.googleapis.com'))return new Response(JSON.stringify({localId:'owner1',idToken:'SYNTHETIC_ACCESS',refreshToken:'SYNTHETIC_REFRESH',expiresIn:'3600'}));
  if(url.includes('securetoken.googleapis.com')){assert.equal(options.body.get('refresh_token'),'SYNTHETIC_REFRESH');return new Response(JSON.stringify({user_id:'owner1',id_token:'ROTATED_ACCESS',refresh_token:'ROTATED_REFRESH',expires_in:'3600'}));}
  return new Response('null',{headers:{ETag:'null_etag'}});
 };
 const first=await import('../js/public-publisher.js?remember-first');
 await first.connectPortal(id,{origin,apiKey,email:'test@example.org',password:'SYNTHETIC_PASSWORD',slug:'demo',team:'Test',remember:true},fake);
 assert.equal(first.portalInfo(id).data.rememberLogin,true);
 assert.doesNotMatch([...map.values()].join(''),/SYNTHETIC_PASSWORD|SYNTHETIC_ACCESS|SYNTHETIC_REFRESH/);
 const second=await import('../js/public-publisher.js?remember-reload');
 assert.equal(second.portalInfo(id).connected,false);
 assert.equal(await second.restorePortal(id,async()=>{throw Error('offline');}),false);
 assert.equal(second.portalInfo(id).data.rememberLogin,true);
 assert.equal(await second.restorePortal(id,fake),true);
 assert.equal(second.portalInfo(id).connected,true);
 assert.equal(calls.filter(x=>x.includes('identitytoolkit')).length,1);
 assert.equal((await portalSessionStorage().load({...binding,id})).refreshToken,'ROTATED_REFRESH');
 await second.disconnectPortal(id);
 assert.equal(await portalSessionStorage().load({...binding,id}),null);
 const third=await import('../js/public-publisher.js?remember-logout');
 assert.equal(await third.restorePortal(id,fake),false);
});
