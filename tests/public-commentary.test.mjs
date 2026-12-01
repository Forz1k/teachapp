import test from 'node:test';
import assert from 'node:assert/strict';
import {liveCommentary,liveFeedback} from '../js/public-portal.js';
const e=(score,side='ours',kind='point',set=1,actor=side)=>({score,side,kind,set,actor});
const m=(events,score={ours:4,theirs:2},extra={})=>({id:'m',opponent:'Гости',status:'live',set:1,score,sets:[],setsWon:{ours:0,theirs:0},events,...extra});
test('commentary requires latest published event to agree with scoreboard',()=>{
 assert.equal(liveCommentary(m([e('3:2')]),'Наши'),null);
 assert.equal(liveCommentary(m([]),'Наши'),null);
 const c=liveCommentary(m([e('4:2','ours','ace')]),'Наши');assert.equal(c.kind,'ace');assert.match(c.detail,/Эйс · Наши/);
 const err=liveCommentary(m([e('4:2','ours','serveError',1,'theirs')]),'Наши');assert.match(err.detail,/Ошибка подачи · Гости/);
});
test('initiative uses only continuous suffix and never guesses rules',()=>{
 const c=liveCommentary(m([e('0:1','theirs'),e('2:2'),e('3:2'),e('4:2')]),'Наши');
 assert.deepEqual(c.initiative,{ours:3,theirs:0,total:3});assert.match(c.headline,/серию/);
 const close=liveCommentary(m([e('24:23')],{ours:24,theirs:23}),'Наши');assert.doesNotMatch(close.headline,/сетбол|матчбол/i);
});
test('confirmed set and match ending take priority',()=>{
 const events=[e('25:23','ours','block')],score={ours:25,theirs:23};
 assert.equal(liveCommentary(m(events,score,{sets:[score],status:'break'}),'Наши').kind,'set');
 assert.equal(liveCommentary(m(events,score,{sets:[score],status:'finished',setsWon:{ours:1,theirs:0}}),'Наши').kind,'match');
});
test('effects require exactly one point on same live set, not replay or correction',()=>{
 const a=m([e('3:2')],{ours:3,theirs:2}),b=m([e('3:2'),e('4:2','ours','ace')]);
 assert.equal(liveFeedback(a,b,'Наши').kind,'ace');
 for(const [before,after] of [[null,b],[b,b],[b,a],[m([],{ours:1,theirs:2}),b],[a,{...b,id:'other'}],[a,{...b,set:2}],[{...a,status:'break'},b],[a,m([e('3:2')])]])assert.equal(liveFeedback(before,after,'Наши'),null);
});
