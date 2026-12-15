import {makeRehearsal} from '../tools/volley-lab/fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlayerPublicationService} from '../server/player-publication-service.mjs';
import {createPrimaryCoachAuthorizer} from '../server/player-publication-worker.mjs';
import gateway from '../server/public-domain-gateway.mjs';
import {createCoachPublicationBinding,publicRosterRows} from '../js/player-publication-client.js';
import {privateMatchIdentityFrame} from '../js/public-match-identity.js';

import {detailEvent} from '../js/match-protocol.js';
import {COURT_PUBLIC} from '../js/public-court-data.js';
import {projectMatch,primaryPortal} from '../js/public-portal.js';

const origin='https://viewer.example',coach='https://coach.example',base='/api/player-publication/';
const scope='demo-scope-public1',privateTeam='team-fixture';
const record='player-fixture';
const photo='UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
function fixture({matchIdentityEnabled=false,clock=Date.now,onGet=async()=>{}}={}){
 const map=new Map();let seq=0,tail=Promise.resolve(),owner=true;
 const get=async k=>{const value=structuredClone(map.get(k));await onGet(k);return value;};
 const storage={get,put:async(k,v)=>map.set(k,structuredClone(v)),delete:async k=>map.delete(k)};
 storage.transaction=fn=>{const job=tail.then(()=>fn(storage));tail=job.catch(()=>null);return job;};
 const service=createPlayerPublicationService({origin,scope,privateTeam,coachOrigins:[coach],storage,matchIdentityEnabled,clock,authorize:async token=>owner&&token==='trusted-coach',
  identifier:()=>('unique-public-id-'+ ++seq)});
 const command=async(body,token='trusted-coach',src=coach)=>service(new Request(origin+base+'coach',{method:'POST',
  headers:{Origin:src,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}));
 const read=path=>service(new Request(origin+path));
 return {service,command,read,map,revokeOwner:()=>{owner=false;}};
}
const data={action:'set',teamId:privateTeam,playerId:record,expected:0,allowed:true,confirmed:true,expiresAt:Date.now()+86400000,number:7,name:'Тестовая спортсменка',position:'outside',
 stats:{points:8,birthDate:'PRIVATE',errors:12},photo};
test('coach switch binds to persisted server CAS; public roster and old photo turn to number-only on revoke',async()=>{
 const f=fixture(),local={read:async()=>{throw Error('must not fall back');},set:async()=>{throw Error('must not fall back');}};
 const client=createCoachPublicationBinding({drafts:local,available:async()=>true,describe:async()=>data,
  command:async(_team,body)=>{const r=await f.command(body);if(!r.ok)throw Error('status '+r.status);return r.json();}});
 assert.equal(await client.read(privateTeam,record),false);
 assert.equal(await client.set(privateTeam,record,true,true,data.expiresAt),true);
 const roster=await (await f.read(base+'roster')).json(),view=publicRosterRows(roster);
 assert.deepEqual(view.map(({photo,profile,...v})=>v),[{number:7,name:'Тестовая спортсменка',position:'Доигровщица',stats:{points:8}}]);
 assert.match(view[0].profile,/^[\w-]{16,80}$/);
 assert.doesNotMatch(JSON.stringify(roster),/PRIVATE|player-fixture|team-fixture/);
 const photoPath=view[0].photo;assert.equal((await f.read(photoPath)).status,200);
 assert.equal((await f.command({...data,allowed:false})).status,409,'stale tab cannot change the current grant');
 assert.equal(await client.set(privateTeam,record,false,false),false);
 assert.deepEqual(await (await f.read(base+'roster')).json(),{players:[{number:7}]});
 assert.equal((await f.read(photoPath)).status,404);
 assert.doesNotMatch(JSON.stringify([...f.map]),/Тестовая спортсменка|portrait:|PRIVATE/);
});
test('one opaque public profile keeps identity across jersey changes but drops the match history on revoke',async()=>{
 const f=fixture(),history=[{date:'2026-12-01',opponent:'Команда макета',score:'3:2',mvp:true,stats:{points:7,aces:2,privateMetric:42},notes:'PRIVATE'}];
 assert.equal((await f.command({...data,history})).status,200);
 const roster=await (await f.read(base+'roster')).json(),id=roster.players[0].profile,href=base+'profile/'+id;
 const before=await f.read(href);
 assert.equal(before.status,200);assert.match(before.headers.get('Cache-Control'),/no-store/);
 assert.deepEqual((await before.json()).history,[{date:'2026-12-01',opponent:'Команда макета',score:'3:2',stats:{points:7,aces:2},mvp:true}]);
 assert.equal((await f.command({...data,expected:1,number:8,history})).status,200);
 const changed=await (await f.read(href)).json();
 assert.equal(changed.number,8);assert.equal(changed.profile,id);
 assert.equal((await f.command({...data,expected:2,number:8,allowed:false})).status,200);
 assert.equal((await f.read(href)).status,404);
 assert.deepEqual(await (await f.read(base+'roster')).json(),{players:[{number:8}]});
 assert.doesNotMatch(JSON.stringify([...f.map]),/Команда макета|PRIVATE/);
});
test('rejects outsider, cross-origin and cross-team writes, unconfirmed consent and raw image types',async()=>{
 const f=fixture();
 assert.equal((await f.command(data,'other')).status,403);
 assert.equal((await f.command(data,'trusted-coach','https://other.example')).status,403);
 assert.equal((await f.command({...data,teamId:'other'})).status,404);
 assert.equal((await f.command({...data,confirmed:false})).status,400);
 assert.equal((await f.command({...data,photo:'aGVsbG8='})).status,400);
 assert.deepEqual(await (await f.read(base+'roster')).json(),{players:[]});
 assert.ok((await f.command(data)).ok);
 f.revokeOwner();assert.equal((await f.command({...data,allowed:false,expected:1})).status,403);
});
test('production gateway exposes nothing without the explicit private service binding',async()=>{
 const request=new Request('https://live.myteachapp.ru'+base+'roster');
 assert.equal((await gateway.fetch(request)).status,404);
 let called=false;
 const proxy=await gateway.fetch(request,{PLAYER_PUBLICATION:{fetch:async r=>{
  called=true;assert.equal(r.url,request.url);return new Response('[]');
 }}});
 assert.equal(proxy.status,200);assert.equal(called,true);
});
test('worker authorizer requires verified identity of the exact owner and a current publisher grant',async()=>{
 const cfg={issuer:'https://securetoken.google.com/example'},bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([cfg.issuer,primaryPortal.owner])));
 const identityHash=Buffer.from(bytes).toString('hex');let grant=true,owner=true;
 const verify=async()=>({identityHash:owner?identityHash:'another'});
 const auth=createPrimaryCoachAuthorizer(cfg,{verify,fetcher:async(url,opts)=>{
  assert.equal(url.origin,primaryPortal.origin);assert.equal(url.pathname,'/publishers/'+primaryPortal.owner+'.json');
  assert.equal(opts.redirect,'manual');return new Response(JSON.stringify(grant));
 }});
 assert.equal(await auth('synthetic'),true);
 grant=false;assert.equal(await auth('synthetic'),false);
 owner=false;grant=true;assert.equal(await auth('synthetic'),false);
});

test('unreachable capability only permits an explicit local draft and never uploads or queues it',async()=>{
 let dial=0,value=false,described=0,commands=0,reachable=false;
 const client=createCoachPublicationBinding({drafts:{
  read:async()=>value,
  set:async(_team,_player,allowed,confirmed)=>{assert.equal(confirmed,true);return value=allowed;}
 },available:async()=>{dial++;if(!reachable)throw new TypeError('Cross-origin capability unavailable');return true;},
 describe:async()=>{described++;return data;},
 command:async(_team,x)=>{commands++;assert.deepEqual(x,{action:'read',teamId:privateTeam,playerId:record});return {allowed:false,revision:0};}});
 assert.equal(await client.read(privateTeam,record),false);
 assert.equal(client.online,false);assert.equal(client.localOnly,true);assert.equal(client.capabilityUnavailable,true);
 await assert.rejects(client.set(privateTeam,'another-player',true,true),/заново/);
 assert.equal(await client.set(privateTeam,record,true,true,data.expiresAt),true);assert.equal(value,true);
 assert.equal(dial,1);assert.equal(described,0);assert.equal(commands,0);
 reachable=true;
 assert.equal(await client.read(privateTeam,record),false,'local draft never becomes a public grant');
 assert.equal(client.online,true);assert.equal(client.localOnly,false);assert.equal(client.capabilityUnavailable,false);
 assert.equal(dial,2);assert.equal(commands,1);assert.equal(described,0);
});

test('server permission rejection cannot fall back to a local acknowledgement',async()=>{
 let localCalls=0,describeCalls=0;
 const client=createCoachPublicationBinding({
  drafts:{read:async()=>{localCalls++;},set:async()=>{localCalls++;}},available:async()=>true,
  command:async()=>{throw Error('Server rejected permission');},describe:async()=>{describeCalls++;return data;}
 });
 await assert.rejects(client.read(privateTeam,record),/rejected/);
 await assert.rejects(client.set(privateTeam,record,true,true,data.expiresAt),/заново/);
 assert.equal(localCalls,0);assert.equal(describeCalls,0);assert.equal(client.localOnly,false);
});

test('closed match identity resolves by private match ID then rechecks consent on every read',async()=>{
 const initial={...makeRehearsal({short:true,ourSide:'left',now:new Date('2026-10-10T12:00:00Z')}),teamId:privateTeam};
 const detail={...detailEvent(initial,{type:'rally',side:'ours',kind:'kill',player:initial.lineup[3]}),revision:1};
 const match=projectMatch(detail,{numbers:true,courtCapability:COURT_PUBLIC});
 const frame=privateMatchIdentityFrame({detail,publication:match,privateTeam});
 assert.ok(frame.actor);
 const href=base+'match/'+frame.match;
 const payload={action:'match-bind',teamId:privateTeam,expected:0,frame};
 const closed=fixture();
 assert.equal((await closed.command(payload)).status,404);
 assert.equal((await closed.read(href)).status,404);
 assert.deepEqual(await (await closed.read(base+'capability')).json(),{schema:1,rosterSync:1});
 let now=Date.now();
 const f=fixture({matchIdentityEnabled:true,clock:()=>now});
 assert.deepEqual(await (await f.read(base+'capability')).json(),{schema:1,rosterSync:1,matchIdentity:1});
 const consent={...data,playerId:initial.lineup[3],number:4};
 await f.command(consent);
 assert.equal((await f.command(payload,'other')).status,403);
 assert.equal((await f.command(payload)).status,200);
 assert.equal((await f.command(payload)).status,409);
 const first=await f.read(href);
 assert.equal(first.status,200);assert.match(first.headers.get('Cache-Control'),/no-store/);
 const resolved=await first.json();
 assert.equal(resolved.actor.card.number,4);
 assert.ok(resolved.actor.card.photo);
 assert.doesNotMatch(JSON.stringify(resolved),/test-a-4|team-fixture/);
 await f.command({...consent,expected:1,allowed:false});
 assert.equal((await f.read(resolved.actor.card.photo)).status,404);
 const redacted=await (await f.read(href)).json();
 assert.equal(redacted.actor,null);assert.equal(redacted.starting[3],null);assert.equal(redacted.onCourt[3],null);
 assert.deepEqual(redacted.roster,[]);
 now+=15_001;
 assert.equal((await f.read(href)).status,404);
});

test('owner roster sync projects never-approved jerseys, rejects stale writes and removes old assets on number change/removal',async()=>{
 const f=fixture(),snapshot=(expected,players)=>({teamId:privateTeam,action:'roster-sync',expected,players});
 const first=[{playerId:record,number:7},{playerId:'never-approved',number:8}];
 assert.equal((await f.command(snapshot(0,first),'outsider')).status,403);
 assert.equal((await f.command(snapshot(0,[...first,{playerId:'dup',number:8}]))).status,400);
 assert.equal((await f.command(snapshot(0,[{...first[0],name:'Not permitted'}]))).status,400);
 assert.equal((await f.command(snapshot(0,first))).status,200);
 assert.deepEqual(await (await f.read(base+'roster')).json(),{authoritative:true,players:[{number:7},{number:8}]});
 assert.equal((await f.command({...data,expected:1,rosterExpected:1})).status,200);
 const old=(await (await f.read(base+'roster')).json()).players[0];
 assert.equal((await f.command(snapshot(1,first))).status,409);
 assert.equal((await f.command(snapshot(2,[{playerId:record,number:8},{playerId:'new-athlete',number:7}]))).status,200);
 assert.deepEqual(await (await f.read(base+'roster')).json(),{authoritative:true,players:[{number:7},{number:8}]});
 assert.equal((await f.read(old.photo)).status,404);
 assert.equal((await f.read(base+'profile/'+old.profile)).status,404);
 assert.equal(f.map.has('player:never-approved'),false);
 assert.equal([...f.map.keys()].some(k=>k.startsWith('portrait:')),false);
 assert.equal((await f.command({...data,expected:1,rosterExpected:2})).status,409);
 assert.equal((await f.command(snapshot(3,[]))).status,200);
 assert.deepEqual(await (await f.read(base+'roster')).json(),{authoritative:true,players:[]});
 assert.equal(f.map.has('player:'+record),false);
});
test('refresh cannot grant, renew, move a number or race revocation; old photo URL and storage disappear',async()=>{
 let time=Date.now();const f=fixture({clock:()=>time}),read=async()=>await (await f.command({action:'read',teamId:privateTeam,playerId:record})).json();
 const update=async(fields={})=>{
  const before=await read();
  return f.command({...data,action:'refresh',expected:before.revision,rosterExpected:before.rosterVersion,...fields});
 };
 assert.equal((await update()).status,409);
 assert.equal((await f.command(data)).status,200);
 const old=(await (await f.read(base+'roster')).json()).players[0];
 const grant=f.map.get('slot:'+old.profile).consent;
 time+=1000;
 assert.equal((await update({number:11})).status,409);
 assert.equal((await update({name:'Другая подпись',photo:undefined})).status,200);
 assert.equal((await f.read(old.photo)).status,404);
 assert.equal([...f.map.keys()].some(k=>k.startsWith('portrait:')),false);
 const refreshed=f.map.get('slot:'+old.profile).consent;
 assert.equal(refreshed.grantedAt,grant.grantedAt);assert.equal(refreshed.expiresAt,grant.expiresAt);
 assert.equal((await update({expected:1})).status,409);
 time=grant.expiresAt;
 assert.equal((await update()).status,409);
 assert.deepEqual(await (await f.read(base+'roster')).json(),{players:[{number:7}]});
});
test('expired, absent and overlong grants fail; competing roster CAS and explicit revoke can be recovered by reread',async()=>{
 const f=fixture(),players=[{playerId:record,number:7}];
 const sync=(expected)=>({teamId:privateTeam,action:'roster-sync',expected,players});
 for(const expiresAt of [undefined,Date.now()-1,Date.now()+181*86400000]){
  assert.equal((await f.command({...data,expiresAt})).status,400);
 }
 assert.equal((await f.command(data)).status,200);
 const old=(await (await f.read(base+'roster')).json()).players[0];
 const revoke={action:'set',teamId:privateTeam,playerId:record,expected:1,rosterExpected:1,allowed:false};
 const attempts=await Promise.all([f.command(sync(1)),f.command(revoke),f.command(sync(1))]);
 assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409,409]);
 if(attempts[1].status===409){
  const read=await (await f.command({action:'read',teamId:privateTeam,playerId:record})).json();
  assert.equal(read.allowed,true);
  assert.equal((await f.command({...revoke,expected:read.revision,rosterExpected:read.rosterVersion})).status,200);
 }
 assert.equal((await f.read(old.photo)).status,404);
 assert.equal((await f.read(base+'profile/'+old.profile)).status,404);
 const current=await (await f.command({action:'read',teamId:privateTeam,playerId:record})).json();
 assert.equal(current.allowed,false);
 assert.equal((await f.command({action:'roster-remove',teamId:privateTeam,playerId:record,expected:current.revision,rosterExpected:current.rosterVersion})).status,200);
 assert.equal(f.map.has('player:'+record),false);
 assert.equal([...f.map.keys()].some(k=>k.startsWith('portrait:')),false);
});
function syntheticWebp(width,height,length){
 // Structurally valid RIFF/VP8 frame header; this test asserts byte transport,
 // bounds and storage, not raster decoding.
 const bytes=Buffer.alloc(length);
 bytes.write('RIFF');bytes.writeUInt32LE(length-8,4);bytes.write('WEBPVP8 ',8);bytes.writeUInt32LE(length-20,16);
 bytes.set([0,0,0,157,1,42],20);bytes.writeUInt16LE(width,26);bytes.writeUInt16LE(height,28);
 return bytes.toString('base64');
}
const hq=syntheticWebp(512,640,224*1024);
test('HQ is profile-only; both chunks are reconstructed at exact cap and replaced without affecting legacy thumbs',async()=>{
 const f=fixture();
 for(const input of [{photo:undefined},{profilePhoto:photo},{profilePhoto:syntheticWebp(512,640,224*1024+2)}]){
  assert.equal((await f.command({...data,profilePhoto:hq,...input})).status,400);
 }
 assert.equal((await f.command({...data,profilePhoto:hq})).status,200);
 const row=(await (await f.read(base+'roster')).json()).players[0];
 assert.equal(row.profilePhoto,undefined);
 const href=base+'profile/'+row.profile;
 const direct=(await (await f.read(row.photo.split('/portrait/')[0])).json());
 assert.equal(direct.profilePhoto,undefined);
 const profile=await (await f.read(href)).json();
 assert.notEqual(profile.profilePhoto,row.photo);
 assert.equal(profile.photo,row.photo);
 const picture=await f.read(profile.profilePhoto);
 assert.equal(picture.headers.get('Content-Type'),'image/webp');
 assert.match(picture.headers.get('Cache-Control'),/no-store/);
 assert.equal(Buffer.from(await picture.arrayBuffer()).toString('base64'),hq);
 assert.deepEqual([...f.map].filter(([key])=>key.startsWith('profile-portrait:')).map(([,value])=>value.length),[112*1024,112*1024]);
 assert.equal((await f.command({...data,action:'refresh',expected:1,rosterExpected:1})).status,200);
 assert.equal((await f.read(profile.profilePhoto)).status,404);
 assert.equal((await f.read(row.photo)).status,404);
 const updated=await (await f.read(href)).json();
 assert.equal(updated.profilePhoto,undefined);assert.equal((await f.read(updated.photo)).status,200);
 assert.equal([...f.map.keys()].some(key=>key.startsWith('profile-portrait:')),false);
});
test('revocation beats already read HQ bytes; archive, number change and expired roster cleanup remove all photo data',async()=>{
 let time=Date.now();
 for(const operation of ['revoke','archive','renumber','expire']){
  let wait,release;const blocked=new Promise(resolve=>{wait=resolve;});
  let intercept=true;
  const f=fixture({clock:()=>time,onGet:async key=>{
   if(intercept&&key.startsWith('profile-portrait:')&&key.endsWith(':0')){
    intercept=false;await new Promise(resolve=>{release=resolve;wait();});
   }
  }});
  assert.equal((await f.command({...data,expiresAt:time+1000,profilePhoto:hq})).status,200);
  const old=(await (await f.read(base+'roster')).json()).players[0];
  const profile=await (await f.read(base+'profile/'+old.profile)).json();
  const inFlight=f.read(profile.profilePhoto);
  await blocked;
  try{
   if(operation==='expire')time+=1000;
   const update=operation==='revoke'?{action:'set',allowed:false,expected:1}:operation==='archive'?{action:'roster-remove',expected:1,rosterExpected:1}:
    {action:'roster-sync',expected:1,players:[{playerId:record,number:operation==='renumber'?8:7}]};
   assert.equal((await f.command({teamId:privateTeam,playerId:record,...update})).status,200);
  }finally{release();}
  assert.equal((await inFlight).status,404);
  assert.equal((await f.read(old.photo)).status,404);
  assert.equal([...f.map.keys()].some(k=>k.startsWith('portrait:')||k.startsWith('profile-portrait:')),false);
 }
});
