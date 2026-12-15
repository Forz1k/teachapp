import {makeRehearsal} from '../tools/volley-lab/fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as coach from '../js/public-publisher.js';
import {primaryPortal} from '../js/public-portal.js';

import {detailEvent} from '../js/match-protocol.js';
import {readMatchIdentityView,playerPublicationOrigin} from '../js/player-publication-client.js';
import {createPlayerPublicationService} from '../server/player-publication-service.mjs';

const team='synthetic-integration-team',token='test-token',coachOrigin='https://coach.test';
const base='/api/player-publication/';
const waitFor=async(fn,why)=>{
 for(let i=0;i<100;i++){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,10));}
 assert.fail(why);
};
test('confirmed score CAS drives the closed sidecar and the real client redacts after revoke or undo',async()=>{
 const state=new Map(),initial={...makeRehearsal({short:true,ourSide:'left',now:new Date()}),teamId:team};
 const athlete=initial.ourPlayers[3],writes=[];
 const previous=globalThis.localStorage;
 globalThis.localStorage={getItem:k=>state.get(k)??null,setItem:(k,v)=>state.set(k,v),removeItem:k=>state.delete(k)};
 const slots=new Map(),storage={
  get:async k=>structuredClone(slots.get(k)),put:async(k,v)=>slots.set(k,structuredClone(v)),
  delete:async k=>slots.delete(k),transaction:async f=>f(storage),
 };
 const service=createPlayerPublicationService({origin:playerPublicationOrigin,coachOrigins:[coachOrigin],scope:'synthetic-scope-001',privateTeam:team,storage,matchIdentityEnabled:true,authorize:async x=>x===token});
 const command=async(body,auth=token)=>{
  const result=await service(new Request(playerPublicationOrigin+base+'coach',{method:'POST',
   headers:{Origin:coachOrigin,Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)}));
  assert.equal(result.status,200,body.action);
  if(body.action==='match-bind')writes.push(body.frame);
  return result.json();
 };
 let version=0,raw=null,hold=false,release;
 const etag=()=>'"r'+version+'"';
 const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json',ETag:etag()}});
 const fetcher=async(input,opts={})=>{
  const url=new URL(input);
  if(url.hostname==='identitytoolkit.googleapis.com')return response({localId:primaryPortal.owner,idToken:token,refreshToken:'test-refresh',expiresIn:'3600'});
  assert.equal(url.origin,primaryPortal.origin);
  if(url.pathname==='/publicPortalCapabilities/liveCourtV1.json')return response(true);
  if(opts.method==='PUT'){
   assert.equal(opts.headers['If-Match'],etag());
   raw={...JSON.parse(opts.body),updatedAt:Date.now()};version++;
  }
  return response(raw);
 };
 const view=()=>readMatchIdentityView(raw?.match,{origin:playerPublicationOrigin,primary:true,fresh:true,fetcher:async url=>service(new Request(url))});
 try{
  await command({action:'set',teamId:team,playerId:athlete.id,expected:0,allowed:true,confirmed:true,expiresAt:Date.now()+86400000,number:athlete.number,
   name:'Тестовая спортсменка',position:'outside',photo:'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA'});
  await coach.connectPortal(team,{origin:primaryPortal.origin,apiKey:'test_key_public',email:'coach@example.org',password:'test-password',slug:primaryPortal.slug,team:'Гимназия №26'},fetcher);
  coach.setPortalSettings(team,{numbers:true});
  coach.setPortalEnabled(team,true,'Гимназия №26');
  await waitFor(()=>raw?.team&&!coach.portalInfo(team).running,'initial score setup');
  const stop=coach.configureClosedMatchIdentityPublisher(team,{capability:async()=>{if(!hold)return true;hold=false;return new Promise(ok=>{release=ok;});},command:async(body,auth)=>{
   assert.ok(raw?.match,'score must commit first');
   assert.doesNotMatch(JSON.stringify(raw),/Тестовая спортсменка|test-a-4|test-token/);
   return command(body,auth);
  }});
  const play={...detailEvent(initial,{type:'rally',side:'ours',kind:'kill',player:athlete.id}),revision:1};
  assert.equal(coach.syncPortalMatch(play,{start:true}),true);
  const projected=await waitFor(async()=>{const v=await view();return v?.actor?v:null;},'projected sidecar for committed score');
  assert.equal(projected.actor.name,'Тестовая спортсменка');
  assert.equal(projected.actor.number,athlete.number);
  assert.equal((await service(new Request(playerPublicationOrigin+projected.actor.photo))).status,200);
  assert.equal(writes.length,1);
  hold=true;
  const second={...detailEvent(play,{type:'rally',side:'theirs',kind:'point'}),revision:2};
  assert.equal(coach.syncPortalMatch(second),true);
  await waitFor(()=>release&&raw?.match?.score.theirs===1,'optional request remains pending without blocking score');
  const undo={...detailEvent(play,null),revision:3};
  assert.equal(coach.syncPortalMatch(undo),true);
  await waitFor(()=>raw?.match?.score.ours===0&&raw?.match?.score.theirs===0&&!coach.portalInfo(team).running,'undo score committed');
  release(true);
  await waitFor(()=>writes.length===2,'only the most recent acknowledged frame is written after undo');
  assert.equal((await view())?.actor,null);
  await command({action:'set',teamId:team,playerId:athlete.id,expected:1,allowed:false});
  assert.equal((await service(new Request(playerPublicationOrigin+projected.actor.photo))).status,404);
  assert.deepEqual((await view())?.roster,[]);
  stop();
 }finally{coach.disconnectPortal(team);if(previous===undefined)delete globalThis.localStorage;else globalThis.localStorage=previous;}
});
