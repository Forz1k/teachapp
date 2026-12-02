import assert from 'node:assert/strict';
const account=async()=>{
 const user={email:crypto.randomUUID()+'@example.test',password:crypto.randomUUID(),returnSecureToken:true};
 const call=async op=>{const res=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:'+op+'?key=demo',{method:'POST',body:JSON.stringify(user),headers:{'Content-Type':'application/json'}});assert.equal(res.status,200);return res.json()};
 await call('signUp');return call('signInWithPassword');
};
const coach=await account(),other=await account(),page='publicTeams/'+coach.localId+'/team';
async function check(method,path,body,token,expected){
 const url=new URL('http://127.0.0.1:9000/'+path+'.json');url.searchParams.set('ns','demo-teachapp-default-rtdb');if(token&&token!=='owner')url.searchParams.set('auth',token);
 const r=await fetch(url,{method,headers:token==='owner'?{Authorization:'Bearer owner'}:{},body:JSON.stringify(body)});assert.equal(r.status,expected,path+' '+method);return r.json();
}
const s={schema:1,team:'Synthetic',updatedAt:1};
await check('PUT',page,s,coach.idToken,401);
await check('PUT','publishers/'+coach.localId,true,'owner',200);
await check('PUT',page,s,coach.idToken,200);
assert.deepEqual(await check('GET',page,undefined,null,200),s);
for(const token of [null,other.idToken])await check('PUT',page,s,token,401);
for(const path of ['','publicTeams','publishers'])await check('GET',path,undefined,null,401);
for(const patch of [{medical:'private'},{schedule:'private'},{match:{notes:'private'}}])await check('PATCH',page,patch,coach.idToken,401);
const event={set:1,score:'1:0',side:'ours',kind:'kill',actor:'ours',cleanAttack:true},match={id:'synthetic-match',opponent:'Synthetic B',startedAt:1,status:'live',set:1,score:{ours:1,theirs:0},setsWon:{ours:0,theirs:0},serve:'ours',colors:{ours:'blue',theirs:'red'},events:[event]};
await check('PUT',page,{...s,match},coach.idToken,200);assert.equal((await check('GET',page,undefined,null,200)).match.events[0].cleanAttack,true);
for(const bad of [{...event,kind:'ace'},{...event,cleanAttack:false},{...event,cleanAttack:'true'}])await check('PUT',page,{...s,match:{...match,events:[bad]}},coach.idToken,401);
await check('PUT',page,{...s,match},other.idToken,401);
console.log('PASS: clean attack only on kill, public read, unauthorized writes denied');
const startedAt=Date.now(),timeout={side:'theirs',startedAt,deadline:startedAt+30000,remaining:1,ownStreak:1};
const timed={...s,updatedAt:startedAt,match:{...match,timeout}};
await check('PUT',page,timed,coach.idToken,200);
assert.deepEqual((await check('GET',page,undefined,null,200)).match.timeout,timeout);
for(const bad of [{side:'other'},{deadline:startedAt+50000},{remaining:5},{remaining:0.5},{ownStreak:2},{privateRoster:'private'}])
 await check('PUT',page,{...timed,match:{...match,timeout:{...timeout,...bad}}},coach.idToken,401);
await check('PUT',page,{...timed,match:{...match,status:'finished',timeout}},coach.idToken,401);
await check('PUT',page,timed,other.idToken,401);
await check('PUT',page,{...s,match},coach.idToken,200);
assert.equal((await check('GET',page,undefined,null,200)).match.timeout,undefined);
console.log('PASS: timeout start/end, exact timing, allowlist, published fields and ownership');
await check('DELETE',page,undefined,coach.idToken,200);
assert.equal(await check('GET',page,undefined,null,200),null);
console.log('PASS: authenticated allowlisted owner, guest reads, unauthorized writes denied, schema, deletion');

