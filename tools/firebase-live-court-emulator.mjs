/* Only the loopback RTDB/Auth emulators with generated Live Court rules. */
import assert from 'node:assert/strict';
import {COURT_PUBLIC,COURT_ANONYMOUS} from '../js/public-court-data.js';
import {detailEvent} from '../js/match-protocol.js';
import {buildPortal,projectMatch,readPortal,writeLiveCourtCompatible} from '../js/public-portal.js';
import {samePortalContent} from '../js/firebase-portal.js';

assert.equal(process.env.GCLOUD_PROJECT??'demo-teachapp','demo-teachapp');
const endpoint='http://127.0.0.1:9000/';
const createIdentity=async()=>{
 const r=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:crypto.randomUUID()+'@example.test',password:crypto.randomUUID(),returnSecureToken:true})});
 assert.equal(r.status,200);return r.json();
};
const {localId,idToken}=await createIdentity(),other=await createIdentity();
async function request(method,path,value,identity,expected,etag){
 const url=new URL(path+'.json',endpoint);
 url.searchParams.set('ns','demo-teachapp-default-rtdb');
 if(identity==='publisher')url.searchParams.set('auth',idToken);
 if(identity==='other')url.searchParams.set('auth',other.idToken);
 const headers={...(identity==='admin'?{Authorization:'Bearer owner'}:{}),...(etag?{'If-Match':etag}:{}),...(method==='GET'?{'X-Firebase-ETag':'true'}:{})};
 const response=await fetch(url,{method,headers,...(value!==undefined?{body:JSON.stringify(value)}:{})});
 const data=await response.json();
 if(expected===null&&!response.ok)throw Object.assign(Error('Rejected optional write'),{status:response.status});
 assert.equal(response.status,expected??200,method+' '+path+' '+JSON.stringify(data).slice(0,200));
 return {data,etag:response.headers.get('etag')};
}
const prefix='publicPortalCapabilities/liveCourtV1',path='publicTeams/'+localId+'/synthetic-live-court';
const p=Array.from({length:6},(_,i)=>({id:'private_'+i,number:i+20,name:'Private Name '+i}));
const q=p.map((v,i)=>({...v,id:'private_away_'+i,number:i+31}));
const start={revision:0,teamId:'synthetic_private_team',mode:'dual',teamName:'Synthetic',opponent:'Opponents',competition:'',venue:'PRIVATE VENUE',startedAt:new Date().toISOString(),ourPlayers:p,awayPlayers:q,roster:p.map(v=>v.id),lineup:p.map(v=>v.id),awayLineup:q.map(v=>v.id),libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',ourSide:'left',events:[]};
const d={...detailEvent(start,{type:'rally',side:'ours',kind:'ace',player:p[0].id,placement:6}),revision:1};
const wire=draft=>buildPortal('Synthetic',[],projectMatch(draft,{courtCapability:COURT_PUBLIC}),[],Date.now(),{courtCapability:COURT_PUBLIC});
await request('PUT','publishers/'+localId,true,'admin',200);
await request('PUT','publishers/'+other.localId,true,'admin',200);
assert.equal((await request('GET',prefix,undefined,null,200)).data,null,'the new exact public marker is readable without a token');
await request('GET','publicPortalCapabilities',undefined,null,401);
await request('PUT',prefix,true,'publisher',401);
const initial=wire(start),expected=wire(d);
await request('PUT',path,initial,'publisher',200);
assert.deepEqual(readPortal((await request('GET',path,undefined,null,200)).data).match.courtMotion.moments,[]);
await request('PUT',path,expected,'other',401);
await request('PUT',path,expected,'publisher',200);
const {data:raw,etag}=await request('GET',path,undefined,null,200);
assert.equal(samePortalContent(raw,expected),true,'RTDB null normalization does not invalidate CAS acknowledgement');
assert.equal(raw.match.courtMotion.moments[0].number,undefined);
const match=readPortal(raw).match;
assert.deepEqual(match.court.ours,Array(6).fill(COURT_ANONYMOUS));
assert.deepEqual(match.courtMotion.moments[0].to,{side:'theirs',zone:6});
assert.doesNotMatch(JSON.stringify(raw),/Private Name|PRIVATE VENUE|private_|teamId/);
for(const mutate of [
 row=>{row.match.court.ours[0]='private';},
 row=>{row.match.courtMotion.moments[0].history.ours.push(7);},
 row=>{row.match.courtMotion.moments[0].privateId='private';},
 row=>{row.match.courtMotion.moments[0].to.label='private';},
 row=>{row.match.courtMotion.moments[0].after.ours=999;},
 row=>{row.match.courtMotion.moments[0].history.fallback={raw:'private'};},
 row=>{row.match.courtMotion.moments[8]=row.match.courtMotion.moments[0];},
 row=>{row.match.status='finished';},
]){
 const broken=structuredClone(expected);mutate(broken);
 await request('PUT',path,broken,'publisher',401);
}
await request('PUT',prefix,false,'admin',200);
assert.equal((await request('GET',prefix,undefined,null,200)).data,false);
const errors=[];
await writeLiveCourtCompatible({write:async(body,version)=>{
 try{return await request('PUT',path,body,'publisher',null,version);}
 catch(e){errors.push(e.status);throw e;}
}},expected,etag);
assert.deepEqual(errors,[401]);
const scoreOnly=readPortal((await request('GET',path,undefined,null,200)).data).match;
assert.equal(scoreOnly.court,undefined);assert.equal(scoreOnly.courtMotion,undefined);
assert.deepEqual(scoreOnly.score,{ours:1,theirs:0});
console.log('LIVE COURT RTDB PASS: anonymous wire and replay, strict shape, moderator switch, exact ETag score-only fallback.');
