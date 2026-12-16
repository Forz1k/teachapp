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
