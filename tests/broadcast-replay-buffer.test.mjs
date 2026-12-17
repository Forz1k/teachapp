import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReplayBuffer, createReplayTrigger, startRecorder } from '../tools/broadcast-lab/replay-buffer.mjs';
const blob = (n = 8) => new Blob(['x'.repeat(n)], {type:'video/mp4'});
const at = n => new Date(n).toISOString();
const rally = (n, kind = 'ace', ending) => ({type:'rally', at:at(n), side:'ours', kind, ending});
const trigger = () => createReplayTrigger({toCameraTime:t=>t});
const snap = (events, now = 30000, matchId = 'match1') => ({events,now,matchId});
test('hydration, repeated snapshot and match switch do not trigger', () => {
  const t=trigger(), e=rally(29000);
  assert.equal(t(snap([e])),null); assert.equal(t(snap([e])),null); assert.equal(t(snap([e],30000,'match2')),null);
});
test('fresh committed ace produces the bounded clip request', () => {
  const t=trigger(); t(snap([])); assert.deepEqual(t(snap([rally(29000)])),{matchId:'match1',eventIndex:0,side:'ours',kind:'ace',start:21000,end:30000});
  assert.equal(t(snap([rally(29000)])),null);
});
test('block and clean attack trigger, generic attack and receive error do not', () => {
  for(const [kind,ending,wanted] of [['block',undefined,true],['kill','clean',true],['kill','unknown',false],['receiveError',undefined,false]]) {
    const t=trigger(); t(snap([])); assert.equal(Boolean(t(snap([rally(29000,kind,ending)]))),wanted);
  }
});
test('undo, correction and stale offline batches never replay history', () => {
  const t=trigger(), e=rally(29000); t(snap([e])); assert.equal(t(snap([])),null);
  t(snap([e])); assert.equal(t(snap([rally(29000,'block')],50000)),null);
  assert.equal(t(snap([rally(29000,'block'),rally(30000)],50000)),null);
});
test('cooldown consumes events; only most recent eligible new event is used', () => {
  const t=trigger();t(snap([]));const events=[rally(28000),rally(29000,'block')]; assert.equal(t(snap(events)).eventIndex,1);
  events.push(rally(31000)); assert.equal(t(snap(events,32000)),null); assert.equal(t(snap(events,45000)),null);
});
test('clock mapping is mandatory and used; future timestamp rejected', () => {
  assert.throws(()=>createReplayTrigger()); const t=createReplayTrigger({toCameraTime:n=>n+2000});t(snap([]));assert.equal(t(snap([rally(29000)])),null);
});
test('multi-blob replay returns trim offsets, not invalid concatenation', () => {
  const b=new ReplayBuffer(); b.add({start:10000,end:14000,blob:blob()});b.add({start:14100,end:18000,blob:blob()});
  const result=b.select(12000,17000);assert.equal(result.gapMs,100);assert.deepEqual(result.clips.map(({fromMs,toMs})=>[fromMs,toMs]),[[2000,4000],[0,2900]]);
  assert.equal(b.select(9000,17000),null);assert.equal(b.select(12000,19000),null);
});
test('gap budget is cumulative and rejects incomplete recordings', () => {
  const b=new ReplayBuffer(); for (const [start,end] of [[0,1000],[1100,2000],[2100,3000]]) b.add({start,end,blob:blob()}); assert.equal(b.select(500,2500),null);
});
test('retention and byte budget evict old clips; clear releases references', () => {
  const b=new ReplayBuffer({retainMs:8000,maxBytes:16}); for(let i=0;i<3;i++)b.add({start:i*4000,end:(i+1)*4000,blob:blob()});assert.equal(b.count,2);assert.equal(b.size,16);assert.equal(b.select(0,4000),null);b.clear();assert.equal(b.size,0);
});
test('invalid blob, overlap and oversized segments are rejected', () => {
  const b=new ReplayBuffer({maxBytes:8});b.add({start:0,end:1000,blob:blob()});assert.throws(()=>b.add({start:500,end:1500,blob:blob()}));assert.throws(()=>b.add({start:1000,end:2000,blob:new Blob(['x'])}));assert.equal(b.add({start:1000,end:2000,blob:blob(9)}),false);assert.equal(b.count,0);
});
test('recorder starts single encoder and explicit stop discards pending recording', () => {
  let instances=0; class Fake {constructor(){instances++;this.state='inactive';this.mimeType='video/mp4';}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable({data:blob()});this.onstop();}}
  const b=new ReplayBuffer(), r=startRecorder({stream:{},buffer:b,Recorder:Fake,clock:()=>1000});assert.equal(instances,1);assert.equal(r.active,true);r.stop();assert.equal(r.active,false);assert.equal(b.count,0);
});
test('encoder failure fails closed and clears existing video', () => {
  const b=new ReplayBuffer();b.add({start:0,end:1000,blob:blob()});let error;class Bad {constructor(){throw Error('unsupported');}}
  const r=startRecorder({stream:{},buffer:b,Recorder:Bad,onError:e=>error=e});assert.equal(r.active,false);assert.equal(b.size,0);assert.equal(error.message,'unsupported');
});
test('undo followed by reappend cannot replay the same historical index', () => {
  const t=trigger(), e=rally(29000); t(snap([])); assert.ok(t(snap([e]))); t(snap([],41000)); assert.equal(t(snap([rally(41000)],41000)),null);
  assert.ok(t(snap([rally(41000),rally(42000)],42000)));
});
