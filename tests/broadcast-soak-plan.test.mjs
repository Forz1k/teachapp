import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeSoakPlan,expectedScore,evaluateSoak} from '../tools/broadcast-lab/soak-plan.mjs';
test('both durations are bounded and event plans fit journal capacity',()=>{
 for(const mins of [60,120]){
 const p=makeSoakPlan(mins);assert.equal(p.duration,mins*60000);assert.equal(p.actions.filter(a=>a.type==='wifi').length,4);assert.equal(p.actions.filter(a=>a.challenge).length,3);assert.ok(p.actions.filter(a=>a.type==='event').length<500);assert.ok(p.actions.every(a=>a.at>0&&a.at<p.duration));assert.ok(p.actions.every((a,i)=>i===0||a.at>=p.actions[i-1].at));
 }
 assert.throws(()=>makeSoakPlan(180));
});
test('expected score independent of server',()=>assert.deepEqual(expectedScore(['ace','block','other']),{ours:2,theirs:1}));
test('release gate refuses short, unhealthy or replay-free runs',()=>{
 const targetMs=3600000,base={durationMs:targetMs,targetMs,samples:Array.from({length:360},()=>({healthy:true,fps:24,gapMs:5000})),events:150,failures:[],passedFaults:4,final:{rtc:{packetsReceived:10000,packetsLost:10},camera:{recording:'recording',bufferBytes:100,replays:{requested:20}},replays:{completed:18,cancelled:2,failed:0}}};
 assert.equal(evaluateSoak(base).pass,true);assert.equal(evaluateSoak({...base,durationMs:600000}).pass,false);assert.equal(evaluateSoak({...base,passedFaults:3}).pass,false);assert.equal(evaluateSoak({...base,final:{...base.final,replays:{completed:0}}}).pass,false);
});
