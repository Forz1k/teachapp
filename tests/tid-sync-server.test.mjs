import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchTidSync,tidSyncAllowed,tidSyncKey,tidEnvelopeValid} from '../server/tid-sync.mjs';
const epoch='a'.repeat(64),auth='b'.repeat(64),identity='c'.repeat(64),secret='d'.repeat(64),now=1000;
const member={id:'owner',role:'owner',identityHash:identity,revokedAt:null,expiresAt:999999,deviceSessions:[{id:'pc',tokenHash:auth,epoch,until:999999},{id:'iphone',tokenHash:'e'.repeat(64),epoch,until:999999}]};
const state={id:'demo',members:[member]},input={workspaceId:'demo',candidate:true,accountSync:true,identityProvider:'firebase',operatorIdentity:identity,auth,epoch,path:'account-sync/snapshot',method:'GET'};
const env={TEACHAPP_TID_SYNC_ENABLED:'true',TEACHAPP_TID_SYNC_KEY:secret},settings={candidate:true,identity:{provider:'firebase'},origin:'https://app.example'};
const envelope={app:'teachapp-encrypted',version:1,kdf:'PBKDF2-SHA256',iterations:600000,cipher:'AES-256-GCM',salt:'A'.repeat(22)+'==',iv:'A'.repeat(16),data:'A'.repeat(24)};
function store(){const rows=new Map();return {head:a=>rows.get(a)??null,read:a=>rows.get(a).envelope,write:(a,tag,revision,e)=>rows.set(a,{tag,revision,envelope:e})};}
test('TID sync is opt-in and excludes preview, synthetic and other origins',()=>{
 assert.equal(tidSyncAllowed(env,settings,settings.origin),true);
 for(const [e,s,o] of [[{},settings,settings.origin],[env,{...settings,candidate:false},settings.origin],[env,settings,'https://preview.example'],[env,settings,null]])assert.equal(tidSyncAllowed(e,s,o),false);
});
test('Two active owner devices share private CAS snapshots; wrong scope, revoked grant and rotated key fail closed',async()=>{
 const key=await tidSyncKey(secret,'demo',identity),storage=store();
 assert.notEqual(key.key,(await tidSyncKey(secret,'other',identity)).key);
 assert.notEqual(key.key,(await tidSyncKey(secret,'demo','f'.repeat(64))).key);
 const run=(patch={},s=state,k=key)=>dispatchTidSync(s,{...input,...patch},k,storage,now);
 assert.deepEqual(run().body,{revision:0,envelope:null});
 assert.deepEqual(run({path:'account-sync/key'}).body,{binding:key.tag,key:key.key,revision:0});
 assert.equal(run({auth:'f'.repeat(64)}).status,401);
 assert.equal(run({epoch:'f'.repeat(64)}).status,401);
 assert.equal(run({accountSync:false}).status,404);
 assert.equal(run({}, {...state,members:[{...member,role:'coach'}]}).status,401);
 assert.equal(run({}, {...state,members:[{...member,revokedAt:now}]}).status,401);
 assert.equal(run({auth:'e'.repeat(64)},{...state,members:[{...member,deviceSessions:[member.deviceSessions[0]]}]}).status,401);
 assert.equal(tidEnvelopeValid({...envelope,plaintext:'private'}),false);
 assert.equal(run({method:'PUT',body:{expectedRevision:0,envelope}}).body.revision,1);
 assert.deepEqual(run({auth:'e'.repeat(64)}).body,{revision:1,envelope});
 assert.equal(run({method:'PUT',body:{expectedRevision:0,envelope}}).status,409);
 assert.equal(run({},state,await tidSyncKey('f'.repeat(64),'demo',identity)).status,409);
 assert.equal(run().body.revision,1);
});
