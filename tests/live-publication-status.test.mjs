import test from 'node:test';
import assert from 'node:assert/strict';
import {livePublicationStatus,liveRecoveryPlan,recoverLivePublication} from '../js/public-publisher.js';
const now=1000000, info={connected:true,conflict:false,running:false,dirty:false,data:{enabled:true,publisherPaused:false,activeId:'live1',pendingWrite:null,confirmedAt:now}};
test('LIVE requires the current match and a recent server acknowledgement',()=>{
 const state=(extra={},data={})=>livePublicationStatus({...info,...extra,data:{...info.data,...data}},'live1',now).state;
 assert.equal(state(),'confirmed');
 assert.equal(state({connected:false}),'auth');
 assert.equal(state({}, {enabled:false}),'local');
 assert.equal(state({}, {activeId:'other'}),'local');
 assert.equal(state({conflict:true}),'blocked');
 assert.equal(state({}, {publisherPaused:true}),'blocked');
 assert.equal(state({running:true}),'pending');
 assert.equal(state({dirty:true}),'pending');
 assert.equal(state({}, {pendingWrite:{}}),'pending');
 assert.equal(state({}, {confirmedAt:null}),'pending');
 assert.equal(state({}, {confirmedAt:now-90001}),'pending');
 assert.equal(state({}, {confirmedAt:now+1}),'pending');
});

test('LIVE recovery never starts, replaces or unpauses another broadcast',async()=>{
 const match={mode:'dual',teamId:'live-recovery-synthetic',id:'live1',revision:4,startedAt:'2026-11-27T12:00:00.000Z'};
 const active={...info,data:{...info.data,match:{id:'match_'+Date.parse(match.startedAt),status:'live'}}};
 assert.equal(liveRecoveryPlan(active,match),'publish');
 assert.equal(liveRecoveryPlan({...active,connected:false},match),'restore');
 assert.equal(liveRecoveryPlan({...active,running:true},match),'pending');
 assert.equal(liveRecoveryPlan(active,match,false),'offline');
 for(const patch of [{publisherPaused:true},{pendingDelete:true},{match:{...active.data.match,id:'match_other'}}])assert.equal(liveRecoveryPlan({...active,data:{...active.data,...patch}},match),'blocked');
 assert.equal(liveRecoveryPlan({...active,conflict:true},match),'blocked');
 assert.equal(liveRecoveryPlan({...active,accessDenied:true},match),'auth');
 assert.equal(liveRecoveryPlan({...active,connected:false,accessDenied:true,data:{...active.data,accountLinked:true}},match),'restore');
 assert.equal(liveRecoveryPlan({...active,connected:false,accessDenied:true,data:{...active.data,accountLinked:true,publisherPaused:true}},match),'blocked');

 const final={...active,data:{...active.data,match:{...active.data.match,status:'finished'}}};
 assert.equal(liveRecoveryPlan(final,match),'finished');assert.equal(liveRecoveryPlan({...final,dirty:true},match),'publish');
 assert.equal(liveRecoveryPlan({...active,data:{...active.data,activeId:'other'}},match),'local');
 assert.equal(liveRecoveryPlan(active,{...match,teamId:'test-rehearsal'}),'local');
 assert.equal(liveRecoveryPlan({...active,data:{...active.data,activeId:active.data.match.id}},match),'publish');
 assert.deepEqual(await recoverLivePublication(match,{permitted:()=>false}),{state:'interrupted'});
 assert.equal(livePublicationStatus({...active,accessDenied:true},match.id,now).state,'auth');
 assert.equal(livePublicationStatus({...active,data:{...active.data,pendingDelete:true}},match.id,now).state,'pending');
});
