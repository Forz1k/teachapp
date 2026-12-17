import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchWorkspace} from '../server/platform-api.mjs';

// Exercise the existing server transition and its persisted state contract,
// not RTDB or a synthetic replacement scorer. Dropping replies is intentional.
test('LIVE lost ACK survives restart and takeover without rebasing stale queued points',()=>{
  let saved=null, now=10_000_000, sequence=0;
  const root='a'.repeat(64), workspaceId='synthetic-live';
  const request=(method,path,auth,body={})=>{
    const secret=(++sequence).toString(16).padStart(64,'0');
    const result=dispatchWorkspace(JSON.parse(saved),{workspaceId,method,path,auth,
      rootHash:root,body,now,issued:{id:'session-'+sequence,secret,hash:secret}});
    if(result.changed) saved=JSON.stringify(result.state);
    return result;
  };
  const owner=request('POST','bootstrap',root,{name:'Synthetic'}).body.token;
  assert.equal(request('POST','teams',owner,{id:'t',name:'Synthetic',players:[]}).status,201);
  assert.equal(request('POST','matches',owner,{id:'m',teamId:'t',opponent:'Away',bestOf:3,target:15,decider:15}).status,201);
  const issue=()=>{
    const invite=request('POST','invite',owner,{role:'assistant',teamId:'t',athleteId:null,matchId:'m'}).body.invite;
    return request('POST','redeem',invite).body;
  };
  const a=issue(),b=issue(),match='matches/m',send=(who,op,p)=>request('POST',match+'/'+op,who.token,p);
  const read=()=>request('GET',match,owner).body.match;
  const old=send(a,'acquire',{expectedRevision:0}).body.match;
  const committed={opId:'point-a1',generation:old.generation,expectedRevision:0,side:'ours'};
  const queued={opId:'point-a2',generation:old.generation,expectedRevision:1,side:'ours'};
  send(a,'score',committed); // commit by A; ACK lost before device received it
  assert.equal(read().revision,1);
  now+=46_000;
  const current=send(b,'acquire',{expectedRevision:1}).body.match;
  assert.ok(current.generation>old.generation);
  assert.equal(send(b,'score',{opId:'point-b1',generation:current.generation,expectedRevision:1,side:'theirs'}).status,200);

  const checkpoint=saved;
  const replay=send(a,'score',committed); // persisted state reloaded by every request
  assert.equal(replay.status,200);
  assert.equal(replay.body.appliedRevision,1);
  assert.equal(replay.body.replayed,true);
  assert.equal(replay.body.match.revision,2);
  assert.equal(send(a,'score',queued).status,409);
  assert.equal(send(a,'score',{...queued,expectedRevision:2}).status,409);
  assert.equal(send(a,'score',{...committed,side:'theirs'}).status,409);
  assert.equal(saved,checkpoint);
  assert.deepEqual(read().score,{ours:1,theirs:1});

  assert.equal(request('POST','revoke',owner,{memberId:a.member.id}).status,200);
  assert.equal(send(a,'score',committed).status,401);
  assert.equal(read().lease.holderId,b.member.id);
  assert.equal(read().revision,2);
});

test('two durable coachLive histories remain separate across handoff and when an offline correction rewrites the prefix',async()=>{
 const {makeRehearsal}=await import('../tools/volley-lab/fixtures.mjs');
 const {IDBFactory}=await import('fake-indexeddb');
 const {reviewLiveBranches}=await import('../tools/connected-live-branch-lab.mjs');
 const {detailEvent}=await import('../js/match-protocol.js');
 const draft=makeRehearsal({id:'handoff'});
 function branch(d,event){
  const next=detailEvent(d,event);
  return {...next,revision:d.revision+1};
 }
 const first=branch(draft,{type:'rally',side:'ours',kind:'kill',player:draft.lineup[0]});
 const {createCoachSession}=await import('../js/coach.js');
 const requestValue=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 });
 const devices=await Promise.all([new IDBFactory(),new IDBFactory()].map(async factory=>{
  const req=factory.open('synthetic-live-review',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('coachLive',{keyPath:'id'});
  const database=await requestValue(req);
  const transaction=(names,mode,apply)=>new Promise((resolve,reject)=>{
   const tx=database.transaction(names,mode),table=tx.objectStore('coachLive');
   let result;
   tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error??Error('Device transaction aborted'));
   Promise.resolve(apply({coachLive:{get:id=>requestValue(table.get(id)),put:row=>requestValue(table.put(row))}})).then(v=>{result=v;},e=>{reject(e);try{tx.abort();}catch{}});
  });
  const session=()=>createCoachSession({transaction,close(){},readSnapshot(){assert.fail('Must use ordinary coachLive transaction');},del(){assert.fail('Must not delete histories');}});
  await transaction(['coachLive'],'readwrite',s=>s.coachLive.put(first));
  return {database,session};
 }));
 try{
 const left=devices[0].session(),right=devices[1].session();
 const local=await left.changeLiveMatch(draft.id,first.revision,{type:'rally',side:'ours',kind:'kill',player:draft.lineup[1]});
 const active=await right.changeLiveMatch(draft.id,first.revision,{type:'rally',side:'theirs',kind:'kill',player:draft.awayLineup[0]});
 left.close();right.close();
 const reopened=devices.map(({session})=>session());
 const read=i=>reopened[i].readLiveMatch(draft.id);
 const branches={confirmed:first,local:await read(0),active:await read(1),localGeneration:1,activeGeneration:3};
 assert.equal(branches.local.revision,branches.active.revision);
 const review=reviewLiveBranches(branches);
 assert.equal(review.status,'review-required');assert.equal(review.reason,'controller-changed');
 assert.deepEqual(review.left.score,{ours:2,theirs:0});assert.deepEqual(review.right.score,{ours:1,theirs:1});
 assert.deepEqual(await read(0),local);assert.deepEqual(await read(1),active);
 const undone=await reopened[0].changeLiveMatch(draft.id,local.revision,null);
 const removedPrefix=await reopened[0].changeLiveMatch(draft.id,undone.revision,null);
 const corrected=await reopened[0].changeLiveMatch(draft.id,removedPrefix.revision,{type:'rally',side:'theirs',kind:'kill',player:draft.awayLineup[0]});
 assert.equal(reviewLiveBranches({...branches,local:await read(0)}).reason,'corrected-confirmed-history');
 assert.deepEqual(await read(0),corrected);assert.deepEqual(await read(1),active);
 assert.throws(()=>reviewLiveBranches({...branches,active:{...active,id:'other'}}),/разных матчей/);
 assert.equal(reviewLiveBranches({...branches,local:first,active:first}).status,'identical');
 }finally{for(const {database} of devices)database.close();}
});
