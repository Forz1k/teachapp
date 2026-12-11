import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {COURT_ANONYMOUS,COURT_PUBLIC,restrictPublicCourt} from '../js/public-court-data.js';
import {detailEvent} from '../js/match-protocol.js';
import {buildPortal,projectMatch,readPortal,writeLiveCourtCompatible,archiveMatch} from '../js/public-portal.js';
import {firebasePublisher,samePortalContent} from '../js/firebase-portal.js';
import {prepareLiveCourtRules} from '../tools/prepare-live-court-rules.mjs';

export const all=values=>values.every(n=>n===COURT_ANONYMOUS);
export function syntheticLiveCourt(now=Date.now()){
 const p=Array.from({length:6},(_,i)=>({id:'private_'+i,number:i+20,name:'Private Name '+i}));
 const q=p.map((v,i)=>({...v,id:'private_away_'+i,number:i+31}));
 const start={id:'private_match',revision:0,teamId:'private_team',date:new Date(now).toISOString().slice(0,10),mode:'dual',teamName:'Synthetic',opponent:'Opponents',competition:'',venue:'PRIVATE VENUE',startedAt:new Date(now).toISOString(),ourPlayers:p,awayPlayers:q,roster:p.map(v=>v.id),lineup:p.map(v=>v.id),awayLineup:q.map(v=>v.id),libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',ourSide:'left',events:[]};
 const draft={...detailEvent(start,{type:'rally',side:'ours',kind:'ace',player:p[0].id,placement:6}),revision:1};
 return {start,draft};
}
const wire=(match,option=true)=>buildPortal('Synthetic',[],match,[],Date.now(),option?{courtCapability:COURT_PUBLIC}:{});
const omitNull=v=>Array.isArray(v)?v.length?v.map(omitNull):null:v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,omitNull(x)]).filter(([,x])=>x!==null)):v;

test('real publication projects positions, not names, roster IDs or numbers without consent',()=>{
 const {draft}=syntheticLiveCourt(),projected=projectMatch(draft,{courtCapability:COURT_PUBLIC});
 assert.deepEqual(projected.score,{ours:1,theirs:0});
 assert.equal(projected.court.left,'ours');
 assert.ok(all(projected.court.ours)&&all(projected.court.theirs));
 const recent=projected.courtMotion.moments.at(-1);
 assert.ok(all(recent.history.ours)&&all(recent.history.theirs));
 assert.equal(recent.number,null);
 assert.deepEqual([recent.from,recent.to],[{side:'ours',zone:1},{side:'theirs',zone:6}]);
 assert.doesNotMatch(JSON.stringify(projected),/Private Name|PRIVATE VENUE|private_|teamId/);
 assert.equal(archiveMatch(projected).courtMotion,undefined);
 assert.equal(wire(projected,false).match.court,undefined);
 assert.equal(wire(projected,false).match.courtMotion,undefined);
 const allowed=projectMatch(draft,{courtCapability:COURT_PUBLIC,numbers:true});
 assert.equal(allowed.court.ours[0],20);assert.equal(allowed.courtMotion.moments[0].number,20);
 const revoke=restrictPublicCourt(allowed,{numbers:false});
 assert.ok(all(revoke.court.ours)&&all(revoke.courtMotion.moments[0].history.ours));
 assert.equal(revoke.courtMotion.moments[0].number,null);
 assert.equal(restrictPublicCourt(allowed,{numbers:true,events:false}).courtMotion,undefined);
 assert.equal(projectMatch(draft,{courtCapability:COURT_PUBLIC,events:false}).courtMotion,undefined);
 assert.equal(restrictPublicCourt({...projected,court:{ours:'invalid'}},{}).court,undefined);
});

test('Firebase normalization keeps initial and recorded replay, but rejects stale or private wire data',()=>{
 const {start,draft}=syntheticLiveCourt();
 const initial=wire(projectMatch(start,{courtCapability:COURT_PUBLIC}));
 assert.deepEqual(readPortal(omitNull(initial)).match.courtMotion.moments,[]);
 const value=wire(projectMatch(draft,{courtCapability:COURT_PUBLIC}));
 assert.equal(samePortalContent(value,omitNull(value)),true);
 assert.equal(readPortal(omitNull(value)).match.courtMotion.moments[0].number,null);
 const broken=structuredClone(value);
 broken.match.courtMotion.moments[0].history.privateId='forbidden';
 assert.equal(readPortal(broken).match.courtMotion,undefined);
 assert.deepEqual(readPortal(broken).match.score,{ours:1,theirs:0});
 broken.match.courtMotion=value.match.courtMotion;broken.match.score.ours=2;
 assert.equal(readPortal(broken).match.courtMotion,undefined);
});

test('read-only capability probe never authenticates; score fallback retains exact ETag',async()=>{
 const requester=async(url,options)=>{
  assert.match(url,/\/publicPortalCapabilities\/liveCourtV1.json$/);assert.equal(options.redirect,'error');assert.equal(options.method,undefined);assert.equal(options.headers,undefined);
  return new Response('null');
 };
 const probe=firebasePublisher('https://demo.firebaseio.com','scope',{uid:'owner',getToken(){assert.fail('Public marker requires no credential');}},requester);
 assert.equal(await probe.supportsLiveCourt(),true);
 for(const body of ['false','{}','"null"']){
  const client=firebasePublisher('https://demo.firebaseio.com','scope',{uid:'owner'},async()=>new Response(body));
  assert.equal(await client.supportsLiveCourt(),false);
 }
 const denied=firebasePublisher('https://demo.firebaseio.com','scope',{uid:'owner'},async()=>new Response(null,{status:401}));
 assert.equal(await denied.supportsLiveCourt(),false);
 const value=wire(projectMatch(syntheticLiveCourt().draft,{courtCapability:COURT_PUBLIC}));
 const sent=[],checks=[];let unsupported=0;
 const write=async(body,etag)=>{sent.push({body,etag});if(body.match.court)throw Object.assign(Error('unknown field'),{status:401});return {data:body,etag:'v2'};};
 await writeLiveCourtCompatible({write},value,'v1',body=>checks.push(body),()=>unsupported++);
 assert.equal(unsupported,1);assert.equal(sent.length,2);assert.equal(checks.length,1);
 assert.ok(sent.every(x=>x.etag==='v1'));assert.equal(sent[1].body.match.court,undefined);assert.equal(sent[1].body.match.courtMotion,undefined);assert.deepEqual(sent[1].body.match.score,value.match.score);
 const conflict=Object.assign(Error('concurrent writer'),{status:412});
 await assert.rejects(writeLiveCourtCompatible({write:()=>{throw conflict;}},value,'v1',()=>assert.fail('Unrelated write on conflict')),x=>x===conflict);
});

test('reviewed rule plan preserves every other rule and rejects conflicts',()=>{
 for(const basename of ['firebase-portal.rules.json','firebase-portal-v2.rules.json']){
  const base=JSON.parse(readFileSync(new URL('../'+basename,import.meta.url),'utf8'));
  const added=prepareLiveCourtRules(base);
  assert.equal(added.changed,true);assert.equal(prepareLiveCourtRules(added.document).changed,false);
  const addedScope=added.document.rules.publicTeams.$uid.$slug.match;
  assert.equal(addedScope.court.$other['.validate'],false);
  assert.equal(addedScope.courtMotion.moments.$i.$other['.validate'],false);
  assert.deepEqual(added.document.rules.publicPortalCapabilities.liveCourtV1,{'.read':true,'.write':false});
  const bad=structuredClone(added.document);bad.rules.publicPortalCapabilities.liveCourtV1['.write']=true;
  assert.throws(()=>prepareLiveCourtRules(bad),/Conflicting/);
  const copy=structuredClone(added.document);
  delete copy.rules.publicTeams.$uid.$slug.match.court;
  delete copy.rules.publicTeams.$uid.$slug.match.courtMotion;
  delete copy.rules.publicPortalCapabilities;
  assert.deepEqual(copy,base);
 }
});
