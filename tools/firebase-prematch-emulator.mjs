/* Loopback-only synthetic test for the legacy and opt-in pre-match rules. */
import assert from 'node:assert/strict';
import {PREMATCH_CANDIDATE,buildPortal,fixtureState,portalState,projectMatch,readPortal,localDay} from '../js/public-portal.js';
import * as Publisher from '../js/public-publisher.js';
import {detailEvent} from '../js/match-protocol.js';

assert.ok(process.argv.length===2||process.argv.length===3&&process.argv[2]==='--legacy');
const accept=process.argv.length===2;
const auth=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:crypto.randomUUID()+'@example.test',password:crypto.randomUUID(),returnSecureToken:true})});
assert.equal(auth.status,200);
const {localId,idToken,refreshToken}=await auth.json();
async function request(method,path,value,identity,expected,extra={}){
 const url=new URL('http://127.0.0.1:9000/'+path+'.json');url.searchParams.set('ns','demo-teachapp-default-rtdb');
 if(identity==='publisher')url.searchParams.set('auth',idToken);
 const response=await fetch(url,{method,headers:{...(identity==='admin'?{Authorization:'Bearer owner'}:{}),...extra},...(value!==undefined?{body:JSON.stringify(value)}:{})});
 const data=await response.json();assert.equal(response.status,expected,method+' '+path+' '+JSON.stringify(data).slice(0,200));return {data,etag:response.headers.get('etag')};
}
const now=Date.now(),opponent='Synthetic opponent',stage={state:'toss',opponent,expiresAt:now+60_000,scheduledId:'fixture'},schedule=[{id:'fixture',opponent,startAt:now+1000}];
const path='publicTeams/'+localId+'/synthetic-prematch';
const old=buildPortal('Synthetic',schedule,null,[],now),pre=state=>buildPortal('Synthetic',schedule,null,[],now,{preMatchCapability:PREMATCH_CANDIDATE,preMatch:{...stage,state}});
const owner=(method,value,status=200,extra)=>request(method,path,value,'publisher',status,extra);
await request('PUT','publishers/'+localId,true,'admin',200);
await owner('PUT',old);
const competitionMarker='publicPortalCapabilities/scheduleCompetition';
assert.equal((await request('GET',competitionMarker,undefined,null,accept?200:401)).data===null,accept);
await request('PUT',competitionMarker,true,'publisher',401);
if(accept)await request('PUT',competitionMarker,true,'admin',200);
const named={...old,schedule:[{...schedule[0],competition:'Synthetic public cup'}]};
await owner('PUT',named,accept?200:401);
if(accept){
 assert.equal(readPortal((await request('GET',path,undefined,null,200)).data).schedule[0].competition,'Synthetic public cup');
 for(const competition of ['',42,{},'x'.repeat(101)]){
  // RTDB treats {} as no value, so use a nonempty object to exercise rejection.
  await owner('PUT',{...old,schedule:[{...schedule[0],competition:typeof competition==='object'?{name:'not a string'}:competition}]},401);
 }
 await owner('PUT',old);
}
await request('PUT',path,pre('toss'),null,401); // anonymous viewer is not publisher
await owner('PUT',pre('toss'),accept?200:401);
const read=async()=>request('GET',path,undefined,null,200,{'X-Firebase-ETag':'true'});
assert.equal(portalState(readPortal((await read()).data),now).mode,accept?'toss':'upcoming');

if(accept){
 const stage1=await read();
 const value=pre('ready');
 for(const patch of [{winner:'ours'},{state:'live'},{expiresAt:now-1},{expiresAt:now+7260000},{expiresAt:now+12345.5},{opponent:''},{scheduledId:'../wrong'},{state:null}]){
  await owner('PUT',{...value,preMatch:{...value.preMatch,...patch}},401);
 }
 await owner('PUT',value,200,{'If-Match':stage1.etag});
 const stage2=await read();assert.equal(fixtureState(readPortal(stage2.data),'fixture',now).mode,'ready');

 const own=Array.from({length:6},(_,i)=>({id:'local_'+i,name:'Synthetic player '+i,number:i}));
 const match=projectMatch({mode:'dual',teamId:'local-team',teamName:'Synthetic',opponent,competition:'',venue:'',startedAt:new Date(now).toISOString(),ourPlayers:own,awayPlayers:[],roster:own.map(p=>p.id),lineup:own.map(p=>p.id),awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',events:[]},{scheduledId:'fixture'});
 const live=buildPortal('Synthetic',schedule,match,[],now);
 await owner('PUT',{...live,preMatch:value.preMatch},401);
 await request('PUT',path+'/match',live.match,'publisher',401);
 await owner('PUT',live,200,{'If-Match':stage2.etag});
 const after=readPortal((await read()).data);
 assert.equal(after.preMatch,undefined);
 assert.equal(fixtureState(after,'fixture',now).mode,'live');
 await owner('PUT',old); // old clients retain normal schema support
}
console.log('PREMATCH RTDB '+(accept?'CANDIDATE':'LEGACY')+' PASS: loopback Firebase emulator, no production writes.');

// Exercise the real client publisher through an adapter that can only dial
// this loopback emulator and this one disposable page. No external Firebase
// endpoint, existing project, browser credential, or production record is used.
const syntheticHost='demo-teachapp-default-rtdb.firebaseio.com',slug='synthetic-reconnect',localTeam='fixture-team',publicPath='publicTeams/'+localId+'/'+slug;
const cache=new Map();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>cache.get(key)??null,setItem:(key,value)=>cache.set(key,value)}});
let online=true,dropAck=false,putCount=0;
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{get onLine(){return online;}}});
const adapter=async(input,options={})=>{
 const u=new URL(input);
 if(u.origin==='https://identitytoolkit.googleapis.com'&&u.pathname==='/v1/accounts:signInWithPassword'){
  return Response.json({localId,idToken,refreshToken,expiresIn:'3600'});
 }
 if(u.origin==='https://securetoken.googleapis.com'&&u.pathname==='/v1/token'){
  return Response.json({user_id:localId,id_token:idToken,refresh_token:refreshToken,expires_in:'3600'});
 }
 assert.equal(u.protocol,'https:');
 assert.equal(u.host,syntheticHost);
 const isSelfGrant=u.pathname==='/publishers/'+localId+'.json';
 const isMarker=u.pathname==='/'+competitionMarker+'.json';
 assert.ok(u.pathname==='/'+publicPath+'.json'||isSelfGrant||isMarker,'Expected one synthetic page or the read-only capability/grant');
 if(isMarker){assert.ok(!options.method||options.method==='GET');assert.ok(!u.searchParams.has('auth'));}

 if(isSelfGrant)assert.ok(!options.method||options.method==='GET');
 if(!online)throw Error('Synthetic connection unavailable');
 const local=new URL('http://127.0.0.1:9000'+u.pathname);
 local.searchParams.set('ns','demo-teachapp-default-rtdb');
 if(u.searchParams.has('auth'))local.searchParams.set('auth',u.searchParams.get('auth'));
 if(options.method==='PUT'){assert.ok(new Headers(options.headers).get('If-Match'));putCount++;}
 const answer=await fetch(local,{...options,redirect:'error'});
 if(options.method==='PUT'&&dropAck&&answer.ok){
  dropAck=false;
  await answer.arrayBuffer();
  throw Error('Synthetic connection lost after emulator accepted the write');
 }
 return answer;
};
async function settled(predicate){
 for(let attempt=0;attempt<120;attempt++){
  const info=Publisher.portalInfo(localTeam);
  if(!info.running&&predicate(info))return info;
  await new Promise(resolve=>setTimeout(resolve,25));
 }
 throw Error('Publisher did not settle on the loopback emulator');
}
const readSynthetic=async()=>readPortal((await request('GET',publicPath,undefined,null,200)).data);
try{
 await Publisher.connectPortal(localTeam,{origin:'https://'+syntheticHost,apiKey:'synthetic_api_key',email:'synthetic@example.test',password:'synthetic',slug,team:'Synthetic club'},adapter);
 Publisher.setPortalEnabled(localTeam,true,'Synthetic club');
 await settled(info=>!info.dirty);
 const readiness=await Publisher.checkLiveReadiness(localTeam);
 assert.equal(readiness.ready,true);
 assert.equal(readiness.permission,accept?'granted':'unknown');
 await request('GET','publishers/'+localId,undefined,null,401);
 await request('GET','publishers',undefined,'publisher',401);
 await request('GET','publishers/another-synthetic-owner',undefined,'publisher',401);
 await request('PUT','publishers/'+localId,true,'publisher',401);
 const fixture={id:'setup_'+crypto.randomUUID().replaceAll('-',''),opponent:'Upcoming synthetic guests',startAt:Date.now()+120000};
 await request('DELETE','publishers/'+localId,undefined,'admin',200);
 // The unauthenticated sight of a public page does not grant permission.
 assert.equal((await readSynthetic()).team,'Synthetic club');
 const readOnlyCount=putCount;
 const afterRevoke=await Publisher.checkLiveReadiness(localTeam);
 assert.equal(afterRevoke.permission,accept?'denied':'unknown');
 assert.equal(afterRevoke.ready,!accept);
 assert.equal(putCount,readOnlyCount);
 assert.equal(Publisher.queueSetupAnnouncement(localTeam,fixture,{consent:true}).state,'queued');
 await settled(info=>info.accessDenied);
 assert.equal((await Publisher.checkLiveReadiness(localTeam)).state,'auth');
 assert.equal((await readSynthetic()).schedule.length,0);
 const deniedCount=putCount;
 assert.deepEqual(await Publisher.recoverQueuedPortals([localTeam],{fetcher:adapter}),[]);
 assert.equal(putCount,deniedCount); // no automatic retries on denied write
 await request('PUT','publishers/'+localId,true,'admin',200);
 assert.equal(Publisher.retryPortal(localTeam),true);
 await settled(info=>!info.dirty);
 assert.deepEqual((await readSynthetic()).schedule,[fixture]);
 assert.equal((await readSynthetic()).match??null,null);
 assert.equal(await Publisher.checkScheduleCompetition(localTeam),accept);
 const another={id:'setup_'+crypto.randomUUID().replaceAll('-',''),opponent:'Second synthetic opponent',startAt:fixture.startAt+60000,competition:'Synthetic public cup',venue:'Never publish this venue'};
 const privateLabel={...another,id:'setup_'+crypto.randomUUID().replaceAll('-',''),startAt:another.startAt+60000,competition:'Never publish this private tournament'};
 assert.equal(Publisher.queueSetupAnnouncement(localTeam,privateLabel,{consent:true}).state,'queued');
 await settled(info=>!info.dirty);
 const queued=Publisher.queueSetupAnnouncement(localTeam,another,{consent:true,competitionConsent:true});
 assert.equal(queued.state,'queued');assert.equal(!!queued.competitionOmitted,!accept);
 await settled(info=>!info.dirty);
 const publicItems=(await readSynthetic()).schedule;
 assert.equal(publicItems.find(x=>x.id===another.id).competition,accept?'Synthetic public cup':undefined);
 assert.equal(publicItems.find(x=>x.id===privateLabel.id).competition,undefined);
 assert.doesNotMatch(JSON.stringify(publicItems),/Never publish/);

 const players=Array.from({length:6},(_,i)=>({id:'local_'+i,name:'Synthetic private player '+i,number:i+1}));
 online=false;
 const startedAt=new Date().toISOString();
 let d={id:'local-match',mode:'dual',teamId:localTeam,date:localDay(fixture.startAt),teamName:'Synthetic club',opponent:fixture.opponent,
  competition:'',venue:'',startedAt,ourPlayers:players,awayPlayers:[],roster:players.map(p=>p.id),lineup:players.map(p=>p.id),awayLineup:[],
  libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',ourSide:'left',events:[],revision:0};
 assert.equal(Publisher.syncPortalMatch(d,{start:true,preMatch:{opponent:fixture.opponent,scheduledId:fixture.id}}),true);
 d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});d.revision++;Publisher.syncPortalMatch(d);
 d=detailEvent(d,{type:'rally',side:'theirs',kind:'point'});d.revision++;Publisher.syncPortalMatch(d);
 assert.equal((await readSynthetic()).match??null,null);
 assert.equal(JSON.parse(cache.get('teachapp:public-portal:'+localTeam)).queued,true);
 online=true;dropAck=true;
 assert.deepEqual(await Publisher.recoverQueuedPortals([localTeam],{fetcher:adapter}),[localTeam]);
 await settled(info=>info.dirty&&!!info.data.pendingWrite);
 const unconfirmed=await readSynthetic();
 assert.equal(unconfirmed.match.scheduledId,fixture.id);
 assert.deepEqual(unconfirmed.match.score,{ours:1,theirs:1});
 assert.deepEqual(await Publisher.recoverQueuedPortals([localTeam],{fetcher:adapter}),[localTeam]);
 await settled(info=>!info.dirty&&!info.data.pendingWrite);
 const final=await readSynthetic();
 assert.equal(final.match.id,unconfirmed.match.id);
 assert.deepEqual(final.match.events,unconfirmed.match.events);
 assert.equal(final.match.events.length,2);
 assert.equal(final.schedule.length,3);
 assert.equal(final.schedule.find(x=>x.id===another.id).competition,accept?'Synthetic public cup':undefined);
 assert.equal(JSON.stringify(final).includes('Synthetic private player'),false);
}finally{
 await Publisher.disconnectPortal(localTeam);
}
console.log('PREMATCH CLIENT PASS: loopback Firebase denies unprivileged publish, then accepts the exact single announcement; offline scoring and lost acknowledgement recover without duplicated rallies.');
