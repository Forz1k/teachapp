import test from 'node:test';
import assert from 'node:assert/strict';
import {createPersonalCode,personalCredentials} from '../js/personal-sync.js';
import {auditRetiredLegacyRelays,validateLegacyAuditInput} from '../tools/tid82-legacy-audit.mjs';
const endpoint='https://relay.example.invalid',origin='https://app.example.invalid',admin='a'.repeat(43),device='b'.repeat(43);
async function setup(){
 const code=createPersonalCode(endpoint);
 const input={app:'teachapp-legacy-audit',version:1,inventoryConfirmed:true,relays:[{endpoint,origin,adminToken:admin,tap1:[code],devices:[{area:'school',token:device}],sharedHashesRetired:true}]};
 const school=(await personalCredentials(code,'school')).token,coach=(await personalCredentials(code,'coach')).token;
 const calls=[];let active=false,sharedActive=false,disabled=false;
 const fetcher=async(url,opts)=>{
  const p=new URL(url);assert.equal(p.origin,endpoint);assert.equal(opts.headers.Origin,origin);assert.equal(opts.redirect,'error');
  assert.ok(['GET','OPTIONS'].includes(opts.method));calls.push({path:p.pathname,method:opts.method,authorized:!!opts.headers.Authorization});
  const bearer=opts.headers.Authorization?.slice(7);
  if(p.pathname==='/healthz')return Response.json({status:'ready'});
  if(opts.method==='OPTIONS')return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':origin}});
  if(p.pathname.startsWith('/v2/')&&disabled)return Response.json({error:'route'},{status:404});
  if(p.pathname.startsWith('/v2/devices/')){
   assert.equal(bearer,admin);return Response.json({devices:[{id:'c'.repeat(32),name:'Synthetic',createdAt:1,lastSeen:null,revokedAt:active?null:2}]});
  }
  if(sharedActive&&[school,coach].includes(bearer))return Response.json({revision:1,envelope:'must-not-read'});
  return Response.json({error:'unauthorized'},{status:401});
 };
 return {input,fetcher,calls,code,active:v=>{active=v;},sharedActive:v=>{sharedActive=v;},disable:v=>{disabled=v;}};
}
test('Legacy relay retirement audit verifies two contours and emits no credentials or data',async()=>{
 const f=await setup(),r=await auditRetiredLegacyRelays(f.input,{fetcher:f.fetcher});
 assert.equal(r.productionAuthorized,false);assert.equal(r.relays[0].areas.school.registeredRevoked,1);assert.equal(r.relays[0].areas.coach.registeredRevoked,1);
 assert.equal(f.calls.filter(c=>c.path.startsWith('/v1/snapshot/')&&c.authorized).length,2);
 assert.equal(f.calls.filter(c=>c.path.startsWith('/v2/snapshot/')&&c.authorized).length,1);
 assert.doesNotMatch(JSON.stringify(r),new RegExp([admin,device,'Synthetic','c'.repeat(32),'TAP1'].join('|')));
 f.active(true);await assert.rejects(auditRetiredLegacyRelays(f.input,{fetcher:f.fetcher}),/Active individual/);
 f.active(false);f.sharedActive(true);await assert.rejects(auditRetiredLegacyRelays(f.input,{fetcher:f.fetcher}),/not confirmed retired/);
});
test('Legacy audit rejects incomplete or cross-origin inventory and distinguishes disabled v2 routes',async()=>{
 const f=await setup();
 assert.throws(()=>validateLegacyAuditInput({...f.input,inventoryConfirmed:false}),/inventory/);
 assert.throws(()=>validateLegacyAuditInput({...f.input,relays:[{...f.input.relays[0],sharedHashesRetired:false}]}),/retirement/);
 assert.throws(()=>validateLegacyAuditInput({...f.input,relays:[{...f.input.relays[0],tap1:[createPersonalCode('https://wrong.example.invalid')]}]}),/TAP1/);
 f.input.relays[0].adminToken=null;f.disable(true);
 const r=await auditRetiredLegacyRelays(f.input,{fetcher:f.fetcher});
 assert.equal(r.relays[0].areas.school.adminMode,'disabled');
});
