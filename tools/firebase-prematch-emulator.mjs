/* Loopback-only synthetic test for the legacy and opt-in pre-match rules. */
import assert from 'node:assert/strict';
import {PREMATCH_CANDIDATE,buildPortal,fixtureState,portalState,projectMatch,readPortal} from '../js/public-portal.js';

assert.ok(process.argv.length===2||process.argv.length===3&&process.argv[2]==='--legacy');
const accept=process.argv.length===2;
const auth=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:crypto.randomUUID()+'@example.test',password:crypto.randomUUID(),returnSecureToken:true})});
assert.equal(auth.status,200);
const {localId,idToken}=await auth.json();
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
