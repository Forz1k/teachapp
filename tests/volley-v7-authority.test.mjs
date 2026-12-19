import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedV7Rally} from '../js/volley26-fx-v7/authority.js';
import {createLiveFeedbackGate,liveFeedback} from '../js/public-portal.js';

const row=(point,kind='ace')=>({set:1,score:point+':0',side:'ours',actor:'ours',kind,number:8});
const motion=(point,kind='ace')=>({seq:point,set:1,kind,actor:'ours',winner:'ours',number:8,before:{ours:point-1,theirs:0},after:{ours:point,theirs:0}});
const match=point=>({id:'m',status:'live',set:1,score:{ours:point,theirs:0},events:Array.from({length:point},(_,i)=>row(i+1)),sets:[],setsWon:{ours:0,theirs:0},
  courtMotion:{version:1,transition:point===0?null:'rally',revision:point,moments:Array.from({length:point},(_,i)=>motion(i+1)).slice(-8)}});
const lift=(a,b)=>verifiedV7Rally(a,b,liveFeedback(a,b,'Контроль'));
test('V7 accepts only an appended canonical point and exact revision',()=>{
 assert.ok(lift(match(0),match(1)));
 assert.ok(lift(match(8),match(9)));
 const a=match(1),b=match(2);
 for(const transform of [
  b=>delete b.courtMotion,b=>b.courtMotion.revision++,
  b=>b.courtMotion.transition='courtFix',b=>b.courtMotion.moments[0].number=11,
  b=>b.courtMotion.moments[1].seq++,b=>b.courtMotion.moments[1].number=11,
  b=>b.courtMotion.moments[0].kind='block',b=>b.events[0].number=11,
  b=>b.courtMotion.moments[1].before.ours=0,
 ]){
  const copy=structuredClone(b);transform(copy);assert.equal(lift(a,copy),false);
 }
 assert.equal(lift(match(1),match(3)),false);
});
test('V7 reconnect and undo have a silent baseline, same score is not repeated',()=>{
 const gate=createLiveFeedbackGate();
 assert.ok(gate(match(2)));
 assert.equal(gate(match(1)),false);
 assert.equal(gate(match(2)),false);
 assert.ok(gate(match(3)));
});
test('final with no court payload is an explicit result, not a guessed award',()=>{
 const a=match(24),b=match(25);delete b.courtMotion;
 b.status='finished';b.setsWon.ours=1;b.sets=[b.score];
 assert.ok(lift(a,b));
 assert.equal(lift({...a,courtMotion:null},b),false);
 assert.equal(lift(a,{...b,sets:[{ours:25,theirs:1}]}),false);
 assert.equal(lift(a,{...b,setsWon:{ours:0,theirs:1}}),false);
});
