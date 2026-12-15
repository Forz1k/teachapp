import {makeRehearsal} from '../tools/volley-lab/fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import {detailEvent} from '../js/match-protocol.js';
import {projectMatch} from '../js/public-portal.js';
import {COURT_PUBLIC} from '../js/public-court-data.js';
import {privateMatchIdentityFrame,publicIdentityFrameKey} from '../js/public-match-identity.js';

const team='club-private-id';
const source=()=>({...makeRehearsal({short:true,ourSide:'left',now:new Date('2026-10-10T12:00:00Z')}),teamId:team});
const wire=d=>projectMatch(d,{numbers:true,courtCapability:COURT_PUBLIC});
const rally=(d,player)=>({...detailEvent(d,{type:'rally',side:'ours',kind:'kill',player}),revision:d.revision+1});
const binding=(d,m=wire(d))=>privateMatchIdentityFrame({detail:d,publication:m,privateTeam:team});
test('match frame keeps persisted private IDs across side switch and jersey edits, not a global lookup',()=>{
 const initial=source(),won=rally(initial,initial.ourPlayers[3].id);
 const frame=binding(won);
 assert.deepEqual(frame.starting,initial.lineup);
 assert.deepEqual(frame.onCourt,initial.lineup);
 assert.equal(frame.actor.player,initial.ourPlayers[3].id);
 assert.equal(frame.actor.seq,1);
 assert.equal(frame.mvp,null);
 const renamed={...won,ourPlayers:won.ourPlayers.map((p,i)=>i===3?{...p,number:43}:p)};
 assert.equal(binding(renamed).actor.player,frame.actor.player);
 assert.notEqual(binding(renamed).key,frame.key,'changed court geometry produces a different frame');
 const ends={...detailEvent(won,{type:'changeEnds'}),revision:won.revision+1};
 assert.notEqual(binding(ends).key,frame.key);
 assert.equal(binding(ends).actor.player,frame.actor.player);
});
test('foreign, test, changed result and unverifiable actor fail closed',()=>{
 const initial=source(),won=rally(initial,initial.ourPlayers[3].id),m=wire(won);
 assert.equal(binding({...won,teamId:'foreign'},m),null);
 assert.equal(binding({...won,imported:true},m),null);
 assert.equal(binding({...won,test:true},m),null);
 assert.equal(binding(won,{...m,score:{ours:2,theirs:0}}),null);
 assert.equal(binding(won,{...m,courtMotion:{...m.courtMotion,revision:0}}).actor,null);
 assert.equal(binding(won,{...m,events:[{...m.events[0],kind:'ace'}]}),null);
 assert.equal(publicIdentityFrameKey({...m,updatedAt:123}),publicIdentityFrameKey(m));
});

test('sidecar renders only the authorized club slot and removes all personal fields on revoke',async()=>{
 const {readPrivateMatchIdentity,resolveMatchIdentityView}=await import('../server/public-match-identity-service.mjs');
 const start=source(),d=rally(start,start.ourPlayers[3].id),f=binding(d);
 const athlete=d.ourPlayers[3],now=Date.now(),scope='club-scope-test-001';
 let allowed=true,teamId=team;
 const slot=()=>({publicTeam:scope,publicSlot:'opaque-athlete-public-001',teamId,active:true,number:athlete.number,
  consent:{allowed,playerId:athlete.id,teamId,revision:1,grantedAt:now-1,expiresAt:now+1000},
  athlete:{id:athlete.id,teamId,number:athlete.number,name:'Независимый тестовый профиль',archived:false},
  portrait:{playerId:athlete.id,teamId,assetKey:'opaque-asset-public-001',version:'opaque-revision-public-001'}});
 const view=()=>resolveMatchIdentityView(f,{scope,privateTeam:team,now,readByPrivateId:async key=>key===athlete.id?slot():null});
 assert.ok(readPrivateMatchIdentity(f));
 const before=await view();
 assert.equal(before.actor.card.profile,'opaque-athlete-public-001');
 assert.equal(before.onCourt[3].name,'Независимый тестовый профиль');
 assert.ok(before.starting[3].photo);
 assert.ok(!JSON.stringify(before).includes(athlete.id));
 const rawKey=JSON.parse(f.key);rawKey[9][0][4]=athlete.id;
 assert.equal(readPrivateMatchIdentity({...f,key:JSON.stringify(rawKey)}),null);
 allowed=false;
 const revoked=await view();
 assert.equal(revoked.actor,null);assert.equal(revoked.onCourt[3],null);assert.deepEqual(revoked.roster,[]);
 allowed=true;teamId='another-private-team';
 assert.equal((await view()).actor,null);
});

test('viewer rejects revoked/outdated identity, wrong origin and a cross-profile portrait',async()=>{
 const {readMatchIdentityView,playerPublicationOrigin}=await import('../js/player-publication-client.js');
 const d=rally(source(),'test-a-4'),match=wire(d),frame=binding(d);
 const card={name:'Тестовый профиль',number:4,profile:'opaque-athlete-public-001',
  photo:'/api/player-publication/club-scope-test-001/different-athlete-public/portrait/1/opaque-photo-public-001'};
 let raw={schema:1,match:frame.match,key:frame.key,starting:[null,null,null,card,null,null],onCourt:[null,null,null,card,null,null],
  roster:[card],actor:{seq:1,card},mvp:null};
 let reads=0;
 const fetcher=async(url,options)=>{
  reads++;assert.equal(url,playerPublicationOrigin+'/api/player-publication/match/'+frame.match);
  assert.equal(options.cache,'no-store');assert.equal(options.credentials,'omit');
  return raw?Response.json(raw):new Response(null,{status:404});
 };
 const context={origin:playerPublicationOrigin,primary:true,fresh:true,fetcher};
 assert.equal(await readMatchIdentityView(match,{...context,primary:false}),null);
 assert.equal(await readMatchIdentityView(match,{...context,origin:'https://demo.example'}),null);
 assert.equal(reads,0);
 const view=await readMatchIdentityView(match,context);
 assert.equal(view.actor.name,'Тестовый профиль');assert.equal(view.actor.photo,undefined);
 raw={...raw,key:'older'};assert.equal(await readMatchIdentityView(match,context),null);
 raw=null;assert.equal(await readMatchIdentityView(match,context),null);
});

test('in-memory portrait lease clears on a new score, network loss and expiry',async()=>{
 const {createMatchIdentityLease}=await import('../js/player-publication-client.js');
 let now=1000,release,view;
 const match=wire(rally(source(),'test-a-4')),newer={...match,score:{ours:2,theirs:0}};
 const lease=createMatchIdentityLease({now:()=>now,clock:()=>now,read:()=>new Promise(r=>{release=r;}),onChange:v=>{view=v;}});
 const incoming=lease.refresh(match,true);
 lease.select(newer,true);
 release({key:publicIdentityFrameKey(match),actor:{name:'Прежний кадр'}});
 assert.equal(await incoming,null);assert.equal(view,undefined);
 const allowed=lease.refresh(newer,true);
 release({key:publicIdentityFrameKey(newer),actor:{name:'Тестовый профиль'}});
 assert.equal((await allowed).actor.name,'Тестовый профиль');
 assert.equal(lease.select(newer,false),null);assert.equal(view,null);
 const renewed=lease.refresh(newer,true);
 release({key:publicIdentityFrameKey(newer),actor:{name:'Тестовый профиль'}});
 await renewed;now+=4501;assert.equal(lease.select(newer,true),null);assert.equal(view,null);
});
