/* Only synthetic loopback data. Run with tools/prepare-court-candidate.mjs config
 * and --project demo-teachapp, or with the unchanged firebase.json and --legacy. */
import assert from 'node:assert/strict';
import {COURT_CANDIDATE} from '../js/public-court-data.js';
import {buildPortal,projectMatch,readPortal} from '../js/public-portal.js';

const mode=process.argv.slice(2);
assert.ok(mode.length===0||mode.length===1&&mode[0]==='--legacy');
const accept=mode.length===0;
const auth=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:crypto.randomUUID()+'@example.test',password:crypto.randomUUID(),returnSecureToken:true})});
assert.equal(auth.status,200);
const {localId,idToken}=await auth.json();
async function request(method,path,value,identity,expected){
 const url=new URL('http://127.0.0.1:9000/'+path+'.json');url.searchParams.set('ns','demo-teachapp-default-rtdb');
 if(identity==='publisher')url.searchParams.set('auth',idToken);
 const response=await fetch(url,{method,headers:identity==='admin'?{Authorization:'Bearer owner'}:{},...(value!==undefined?{body:JSON.stringify(value)}:{})});
 const data=await response.json();assert.equal(response.status,expected,method+' '+path+' '+JSON.stringify(data).slice(0,200));return data;
}
const a=Array.from({length:6},(_,i)=>({id:'private_'+i,number:i,name:'Synthetic player '+i})),b=a.map(p=>({...p,id:'away_'+p.number,number:20+p.number}));
const d={mode:'dual',teamId:'synthetic_internal',teamName:'Synthetic',opponent:'Fixture',competition:'',venue:'',startedAt:new Date().toISOString(),ourPlayers:a,awayPlayers:b,roster:a.map(x=>x.id),lineup:a.map(x=>x.id),awayLineup:b.map(x=>x.id),libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',ourSide:'left',events:[]};
const capability={courtCapability:COURT_CANDIDATE,numbers:true},m=projectMatch(d,capability);
const path='publicTeams/'+localId+'/synthetic-court';
const old=buildPortal(d.teamName,[],m,[]),value=buildPortal(d.teamName,[],m,[],Date.now(),capability);
assert.equal(old.match.court,undefined);
await request('PUT','publishers/'+localId,true,'admin',200);
await request('PUT',path,old,'publisher',200);
await request('PUT',path,value,'publisher',accept?200:401);
assert.equal(await request('GET',path,undefined,null,200).then(x=>Boolean(readPortal(x).match.court)),accept);
if(accept){
 await request('PUT',path,{...value,match:{...value.match,court:{...value.match.court,privateId:'redacted'}}},'publisher',401);
 await request('PUT',path,{...value,match:{...value.match,court:{...value.match.court,ours:[0,1,2,3,4,5,6]}}},'publisher',401);
 await request('PUT',path,{...value,match:{...value.match,court:{...value.match.court,ours:[-1,1,2,3,4,5]}}},'publisher',200);
 await request('PUT',path,{...value,match:{...value.match,status:'finished'}},'publisher',401);
 await request('PUT',path,old,'publisher',200);
 assert.equal(readPortal(await request('GET',path,undefined,null,200)).match.court,undefined);
}
console.log('COURT RTDB '+(accept?'CANDIDATE':'LEGACY')+' PASS: loopback Firebase emulator, no production writes.');
