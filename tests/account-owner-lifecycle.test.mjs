import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchWorkspace,STATE_LIMIT} from '../server/platform-api.mjs';
import {identityPlan,bindIdentityResult,candidateSessionAllowed} from '../server/platform-identity.mjs';
import {OWNER_MEMBERSHIP_UNTIL,OWNER_DEVICE_IDLE_MS} from '../server/platform-devices.mjs';
const root='a'.repeat(64),recovery='b'.repeat(64),subject='c'.repeat(64),epoch='d'.repeat(64),day=86400000;
function fixture(){
 let state=null,now=1800000000000,seq=0;
 function call(path,{auth=null,body={},who=subject,provider='firebase',operator=subject,method='POST',candidate=true}={}){
  const hash=(++seq).toString(16).padStart(64,'0'),issued={id:'m-'+seq,hash,secret:hash};
  const input={workspaceId:'demo',method,path,auth,rootHash:root,body,issued,now,candidate,identityHash:who,identityExpiresAt:now+3600000,epoch,identityProvider:provider,operatorIdentity:operator};
  const plan=path.startsWith('identity/')?identityPlan(state,input):null;
  if(plan?.error)return plan.error;
  let result=dispatchWorkspace(state,plan?.input??input);
  if(plan&&!plan.device)result=bindIdentityResult(result,who,STATE_LIMIT,{candidate,expiresAt:input.identityExpiresAt,now,bind:plan.bind,epoch});
  if(result.changed)state=result.state;
  return result;
 }
 return {call,get state(){return state;},get now(){return now;},advance:ms=>now+=ms};
}
test('Atomic owner setup requires exact verified operator, independent recovery; never overwrites existing workspace',()=>{
 const f=fixture(),setup={credentialHash:root,name:'TeachApp',recoveryHash:recovery};
 assert.equal(f.call('identity/setup',{body:setup,who:'e'.repeat(64)}).status,401);
 assert.equal(f.call('identity/setup',{body:setup,provider:'pinned'}).status,401);
 assert.equal(f.call('identity/setup',{body:{...setup,recoveryHash:root}}).status,400);
 assert.equal(f.state,null);
 const ready=f.call('identity/setup',{body:setup});assert.equal(ready.status,201);
 assert.equal(f.state.recoveryHash,recovery);assert.equal(f.state.recoveryVersion,1);assert.equal(ready.body.member.expiresAt,OWNER_MEMBERSHIP_UNTIL);
 assert.equal(f.call('identity/setup',{body:setup}).status,409);
 assert.equal(f.call('owner/recovery',{auth:ready.body.token,method:'GET'}).body.configured,true);
 assert.equal(f.call('identity/device',{body:{name:'PC'}}).status,201);
 assert.equal(f.call('identity/device',{who:'e'.repeat(64),body:{name:'Other'}}).status,401);
});
test('Firebase owner stays bound after seven days; rolling grant requires signed identity plus current device, expired grant never returns',()=>{
 const f=fixture();
 const owner=f.call('identity/bootstrap',{body:{credentialHash:root,name:'Legacy'}}).body;
 assert.equal(f.call('owner/recovery',{auth:owner.token,body:{recoveryHash:recovery,expectedVersion:0}}).status,200);
 f.advance(8*day);
 assert.equal(f.call('identity/device-renew',{body:{credentialHash:owner.token}}).status,401);
 assert.equal(f.call('identity/device',{body:{name:'Foreign'},operator:'e'.repeat(64)}).status,401);
 const pc=f.call('identity/device',{body:{name:'PC'}}).body,phone=f.call('identity/device',{body:{name:'Phone'}}).body;
 assert.equal(pc.device.grantUntil,f.now+OWNER_DEVICE_IDLE_MS);
 assert.equal(f.state.members[0].id,owner.member.id);
 assert.equal(f.state.members[0].expiresAt,OWNER_MEMBERSHIP_UNTIL);
 assert.equal(candidateSessionAllowed(f.state,owner.token,f.now,epoch),false);
 f.advance(8*day);
 assert.equal(candidateSessionAllowed(f.state,pc.token,f.now,epoch),false);
 const renewed=f.call('identity/device-renew',{body:{credentialHash:pc.token}}).body;
 assert.equal(renewed.device.id,pc.device.id);assert.equal(renewed.device.grantUntil,f.now+OWNER_DEVICE_IDLE_MS);
 assert.equal(f.call('identity/device-renew',{body:{credentialHash:pc.token}}).status,401);
 assert.equal(f.call('identity/device-renew',{body:{credentialHash:phone.token},who:'e'.repeat(64)}).status,401);
 f.advance(23*day);
 assert.equal(f.call('identity/device-renew',{body:{credentialHash:phone.token}}).status,401);
 const next=f.call('identity/device-renew',{body:{credentialHash:renewed.token}}).body;
 assert.equal(next.device.id,pc.device.id);
 assert.equal(f.call('devices/revoke',{auth:next.token,body:{deviceId:pc.device.id}}).status,200);
 assert.equal(f.call('identity/device-renew',{body:{credentialHash:next.token}}).status,401);
 const newPhone=f.call('identity/device',{body:{name:'Phone again'}}).body;
 assert.notEqual(newPhone.device.id,phone.device.id);
 const recovered=f.call('identity/recover',{body:{credentialHash:recovery}});assert.equal(recovered.status,201);
 assert.equal(candidateSessionAllowed(f.state,newPhone.token,f.now,epoch),false);
 assert.equal(f.call('identity/device-renew',{body:{credentialHash:newPhone.token}}).status,401);
 assert.equal(f.call('identity/device',{body:{name:'Recovered'}}).status,201);
});
test('Coach membership does not gain owner persistence and revoked owner cannot sign in without recovery',()=>{
 const f=fixture(),owner=f.call('identity/setup',{body:{credentialHash:root,name:'Demo',recoveryHash:recovery}}).body;
 assert.equal(f.call('teams',{auth:owner.token,body:{id:'t',name:'Team',players:[]}}).status,201);
 const inv=f.call('invite',{auth:owner.token,body:{role:'coach',teamId:'t',athleteId:null,matchId:null}}).body.invite,coachSubject='e'.repeat(64);
 const coach=f.call('identity/redeem',{who:coachSubject,body:{credentialHash:inv}}).body;
 const device=f.call('identity/device',{who:coachSubject,body:{name:'Coach'}}).body;
 assert.equal(device.device.grantUntil,coach.member.expiresAt);
 f.advance(8*day);
 assert.equal(f.call('identity/device',{who:coachSubject,body:{name:'Coach'}}).status,401);
 const ownerAgain=f.call('identity/session').body;
 assert.equal(f.call('session/revoke',{auth:ownerAgain.token}).status,200);
 assert.equal(f.call('identity/device',{body:{name:'Blocked'}}).status,401);
});
