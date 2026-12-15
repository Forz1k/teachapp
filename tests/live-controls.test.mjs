import {makeRehearsal} from '../tools/volley-lab/fixtures.mjs';
import test from 'node:test';import assert from 'node:assert/strict';

import {detailEvent,replayDetailed,previewRallyCorrection,legalLiberoActions,legalSubstitutions,liveMatchOverview} from '../js/match-protocol.js';
const base=()=>makeRehearsal({short:true,id:'controls',now:new Date('2026-11-27T12:00:00Z')});
const rally=(side='ours',kind='point',player=null,assist)=>({type:'rally',side,kind,player,...(assist?{assist}:{})});
test('historical winner correction replays scores and lineups; only selected rally loses attribution',()=>{
 let d=detailEvent(base(),rally('ours','kill','test-a-1','test-a-2'));d=detailEvent(d,rally('ours'));
 const original=structuredClone(d),{draft,before,after}=previewRallyCorrection(d,0,'theirs');
 assert.deepEqual(d,original);assert.deepEqual(before.score,{ours:2,theirs:0});assert.deepEqual(after.score,{ours:1,theirs:1});
 assert.deepEqual(draft.events[1],d.events[1]);assert.equal(draft.events[0].at,d.events[0].at);assert.equal(draft.events[0].kind,'point');assert.equal(draft.events[0].assist,undefined);assert.equal(after.sides.ours.stats['test-a-2'],undefined);
 const changed=detailEvent(d,{type:'correctRally',index:0,side:'theirs'});assert.deepEqual(changed,draft);assert.notDeepEqual(after.lineup,before.lineup);
});
test('incompatible downstream serve or set boundary rejects correction atomically',()=>{
 let d=detailEvent(base(),rally());d=detailEvent(d,rally('ours','ace','test-a-1'));const old=structuredClone(d);
 assert.throws(()=>previewRallyCorrection(d,0,'theirs'),/несовместимо/);assert.deepEqual(d,old);
 let finished=base();for(let i=0;i<5;i++)finished=detailEvent(finished,rally());finished=detailEvent(finished,{type:'next',lineup:finished.lineup,awayLineup:finished.awayLineup,serve:'theirs'});
 assert.throws(()=>detailEvent(finished,{type:'correctRally',index:0,side:'theirs'}),/несовместимо/);
});
test('libero panel exposes only legal zones and distinct return/switch actions',()=>{
 let d=base(),s=replayDetailed(d);const actions=legalLiberoActions(d,s);
 assert.equal(actions.length,4);assert.ok(actions.every(x=>[5,6].includes(x.zone)&&!x.exception));
 d=detailEvent(d,actions[0].event);s=replayDetailed(d);const active=legalLiberoActions(d,s);
 assert.equal(active.length,2);assert.ok(active.every(x=>x.exception));assert.equal(active[0].event.for,null);
 assert.throws(()=>detailEvent(d,active[0].event),/розыгрыш/);d=detailEvent(d,rally());s=replayDetailed(d);assert.ok(legalLiberoActions(d,s).every(x=>!x.exception));
});
test('quick paired substitutions show return only, never liberos or exhausted starters',()=>{
 let d=base(),s=replayDetailed(d);const out='test-a-1',incoming='test-a-7';assert.deepEqual(legalSubstitutions(d,s,'ours',out).map(x=>x.id),['test-a-7','test-a-8']);
 d=detailEvent(d,{type:'sub',side:'ours',out,in:incoming});s=replayDetailed(d);assert.deepEqual(legalSubstitutions(d,s,'ours',incoming).map(x=>x.id),[out]);
 d=detailEvent(d,{type:'sub',side:'ours',out:incoming,in:out});assert.deepEqual(legalSubstitutions(d,replayDetailed(d),'ours',out),[]);
});

test('LIVE overview derives phase totals, recent form and leaders only from recorded rallies',()=>{
 let d=makeRehearsal({short:false,id:'overview',now:new Date('2026-11-27T12:00:00Z')});
 const initial=liveMatchOverview(replayDetailed(d));assert.equal(initial.rallies,0);assert.equal(initial.teams.ours.serve.percent,null);
 d=detailEvent(d,rally('ours','kill','test-a-1','test-a-2'));
 for(const side of ['ours','theirs','theirs','ours','ours'])d=detailEvent(d,rally(side));
 const s=replayDetailed(d),o=liveMatchOverview(s);
 assert.equal(o.rallies,6);assert.equal(o.detailed,1);assert.equal(o.teams.ours.points,4);assert.equal(o.teams.theirs.points,2);
 assert.deepEqual(o.sequence,['ours','ours','theirs','theirs','ours','ours']);
 assert.equal(o.teams.ours.recent.percent,67);assert.equal(o.teams.theirs.recent.percent,33);
 assert.equal(o.teams.ours.serve.total+o.teams.ours.receive.total,6);
 assert.deepEqual(o.teams.ours.leaders.map(x=>[x.id,x.points,x.assists]),[['test-a-1',1,0],['test-a-2',0,1]]);
 const recent=liveMatchOverview(s,{window:3,min:3});assert.equal(recent.window,3);assert.deepEqual(recent.sequence,['theirs','ours','ours']);
 assert.throws(()=>liveMatchOverview(s,{window:0}),/выборка/);
 const undone=liveMatchOverview(replayDetailed(detailEvent(d,null)));assert.equal(undone.rallies,5);
});

test('attribution preview uses a cloned edit and shows exactly the computed player changes',async()=>{
 const {previewRallyAttribution}=await import('../js/match-protocol.js');
 const draft=detailEvent(base(),rally('ours','kill','test-a-1','test-a-2')),prior=structuredClone(draft);
 const preview=previewRallyAttribution(draft,0,{kind:'kill',player:'test-a-1',assist:null});
 assert.deepEqual(draft,prior);
 assert.deepEqual(preview.score,{ours:1,theirs:0});
 assert.equal(preview.after.assist,undefined);
 assert.deepEqual(preview.changes,[{side:'ours',id:'test-a-2',from:{points:0,assists:1,errors:0},to:{points:0,assists:0,errors:0}}]);
 assert.throws(()=>previewRallyAttribution(draft,0,{player:'no_such_player'}));
 assert.deepEqual(draft,prior);
});
