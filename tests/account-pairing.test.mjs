import test from 'node:test';
import assert from 'node:assert/strict';
import {createPairingRequest,approvePairing,receivePairing,pairingFingerprint} from '../js/account-pairing.js';
import {dispatchAccountPairing} from '../server/platform-pairing.mjs';
import {createPersonalCode} from '../js/personal-sync.js';
import {createDeviceInvite,redeemDeviceInvite} from '../js/device-invite.js';
const workspace='demo',epoch='a'.repeat(64),deviceIds=['trusted','target','other'];
function fixture(){
 let now=Date.now(),seq=0;
 const owner={role:'owner',deviceSessions:deviceIds.map(id=>({id,epoch,grantUntil:now+86400000}))},s={members:[owner]},calls=[];
 function api(id,actor=owner){return {async request(path,method='GET',body){
  calls.push({id,path,body});
  const device=actor.deviceSessions.find(d=>d.id===id),r=dispatchAccountPairing(s,actor,device,{path,method,body,now,epoch,identityProvider:'firebase',issued:{id:'request-'+(++seq)}});
  if(r.status>=400)throw Object.assign(Error(r.body.error),{status:r.status});return structuredClone(r.body);
 }}}
 return {owner,s,api,calls,expire(){now+=600001;},revoke(id){owner.deviceSessions=owner.deviceSessions.filter(x=>x.id!==id);}};
}
test('Account pairing transfers a real legacy relay invitation encrypted to selected target; no credential in account server',async()=>{
 const f=fixture(),source=f.api('trusted'),target=f.api('target'),other=f.api('other');
 const original=createPersonalCode('https://relay.example.invalid'),messages=[];
 let relayPacket=null;
 const relay=async(url,opts)=>{
  messages.push({url,body:opts.body});
  const body=JSON.parse(opts.body);
  if(url.endsWith('/create')){relayPacket=body.envelope;return new Response(JSON.stringify({status:'created'}));}
  if(url.endsWith('/redeem')&&relayPacket){const envelope=relayPacket;relayPacket=null;return new Response(JSON.stringify({envelope}));}
  return new Response(null,{status:410});
 };
 const code=await createDeviceInvite(original,relay),local=await createPairingRequest(target,workspace,'target','trusted');
 assert.equal(local.privateKey.extractable,false);assert.equal(local.fingerprint,await pairingFingerprint(workspace,local.row));
 const row=(await source.request('sync-pairing')).requests[0];
 await assert.rejects(approvePairing(source,workspace,row,'WRONG',code),/не совпал/);
 await assert.rejects(approvePairing(other,workspace,row,local.fingerprint,code),e=>e.status===403);
 await approvePairing(source,workspace,row,local.fingerprint,code);
 await assert.rejects(receivePairing(other,workspace,local),e=>e.status===403);
 const serialized=JSON.stringify(f.owner);assert.ok(!serialized.includes(code));assert.ok(!serialized.includes(original));assert.ok(serialized.includes('ciphertext'));
 const received=await receivePairing(target,workspace,local);assert.deepEqual(received,{kind:'personal',code});
 assert.equal(await redeemDeviceInvite(received.code,relay),original);
 await assert.rejects(receivePairing(target,workspace,local),e=>e.status===404);
 await assert.rejects(redeemDeviceInvite(code,relay));
 assert.equal((await target.request('sync-pairing')).requests.length,0);
});
test('Pairing rejects tampered ciphertext and wrong selected source, expires and disappears when a source grant is revoked',async()=>{
 const f=fixture(),source=f.api('trusted'),target=f.api('target');
 const code='TAD2.'+Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url');
 const local=await createPairingRequest(target,workspace,'target','trusted');
 await approvePairing(source,workspace,local.row,local.fingerprint,code);
 f.owner.syncPairing[0].envelope.ciphertext='A'+f.owner.syncPairing[0].envelope.ciphertext.slice(1);
 // Flip a real character even if it was originally A.
 const c=f.owner.syncPairing[0].envelope.ciphertext;f.owner.syncPairing[0].envelope.ciphertext=(c[0]==='A'?'B':'A')+c.slice(1);
 await assert.rejects(receivePairing(target,workspace,local));
 const fresh=await createPairingRequest(target,workspace,'target','trusted');f.revoke('trusted');
 assert.equal((await target.request('sync-pairing')).requests.length,0);
 await assert.rejects(receivePairing(target,workspace,fresh),e=>e.status===404);
 const another=await createPairingRequest(target,workspace,'target','other');f.expire();
 await assert.rejects(receivePairing(target,workspace,another),e=>e.status===404);
});
