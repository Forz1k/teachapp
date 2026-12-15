import {makeRehearsal} from '../tools/volley-lab/fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {replay,appendEvent,undoEvent} from '../js/volleyball.js';
const fixture=()=>makeRehearsal({short:true,id:'ending',now:new Date('2026-11-27T12:00:00Z')});
const ace={type:'rally',side:'ours',kind:'ace',player:'test-a-1'};
test('clean ace and reception error are different endings of one point',()=>{
 for(const extra of [{ending:'clean'},{ending:'error'},{ending:'error',secondary:{kind:'receiveError',player:'test-b-1'}}]){
  const d=appendEvent(fixture(),{...ace,...extra}),s=replay(d);
  assert.equal(s.score.ours,1);assert.equal(s.stats['test-a-1'].aces,1);assert.equal(s.timeline.at(-1).ending,extra.ending);
  assert.equal(s.sides.theirs.stats['test-b-1']?.receiveErrors,extra.secondary?1:undefined);
  assert.equal(replay(undoEvent(d)).score.ours,0);
 }
});
test('attack, assist and defense error are one score event',()=>{
 let d=appendEvent(fixture(),{type:'rally',side:'ours',kind:'kill',player:'test-a-1',assist:'test-a-2',ending:'error',secondary:{kind:'defenseError',player:'test-b-1'}});
 let s=replay(d);assert.equal(s.score.ours,1);assert.equal(s.stats['test-a-1'].attackKills,1);assert.equal(s.sides.ours.stats['test-a-2'].assists,1);assert.equal(s.sides.theirs.stats['test-b-1'].defenseErrors,1);
 d=appendEvent(d,{type:'editRally',index:0,patch:{ending:'clean',secondary:null}});s=replay(d);assert.equal(s.score.ours,1);assert.equal(s.sides.theirs.stats['test-b-1'],undefined);
 d=appendEvent(d,{type:'secondary',player:'test-b-1'});assert.equal(d.events[0].ending,'error');
 d=appendEvent(d,{type:'attribute',kind:'block',player:'test-a-2'});assert.equal(d.events[0].ending,undefined);
});
test('contradictory ending and invalid defender are rejected; legacy events still replay',()=>{
 assert.throws(()=>appendEvent(fixture(),{...ace,ending:'clean',secondary:{kind:'receiveError',player:'test-b-1'}}));
 assert.throws(()=>appendEvent(fixture(),{...ace,ending:'error',secondary:{kind:'receiveError',player:'test-b-7'}}));
 assert.throws(()=>appendEvent(fixture(),{...ace,ending:'wrong'}));
 assert.equal(replay(appendEvent(fixture(),{...ace,secondary:{kind:'receiveError',player:'test-b-1'}})).score.ours,1);
});
