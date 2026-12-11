import {test} from 'node:test';import assert from 'node:assert/strict';
import {validateCapture,captureSummary,captureZoneSummary} from '../js/match-capture.js';
const before={serve:'ours',lineups:{ours:['a'],theirs:['b']}},touch=(side,player,action,result,quality='unknown',zone=null)=>({side,player,action,result,quality,zone});
const full={type:'rally',set:1,side:'ours',kind:'kill',player:'a',before,rotation:{ours:0,theirs:0},captureMode:'pro',captureComplete:true,touches:[touch('ours','a','serve','continue'),touch('theirs','b','receive','continue','perfect'),touch('theirs','b','attack','continue'),touch('ours','a','defense','continue'),touch('ours','a','attack','point','positive',4)]};
test('capture validates complete sequence without changing point log',()=>{assert.equal(validateCapture(full,before,'ours').length,5);assert.throws(()=>validateCapture({...full,touches:full.touches.slice(1)},before,'ours'));assert.throws(()=>validateCapture({...full,side:'theirs'},before,'ours'));assert.throws(()=>validateCapture({...full,touches:[touch('ours','x','serve','point')]},before,'ours'));assert.deepEqual(validateCapture({side:'ours'},before,'ours'),[]);});
test('only complete rallies form denominator and unknown quality stays null',()=>{const partial={...full,captureComplete:false},legacy={type:'rally',set:1,side:'ours',kind:'point',before};const a=captureSummary([full,partial,legacy]);assert.equal(a.rallies,3);assert.equal(a.complete,1);assert.equal(a.attackEfficiency.value,100);assert.equal(a.defenseConversion.value,100);assert.equal(a.positiveReceive.value,null);assert.equal(captureSummary([full],{side:'theirs'}).perfectReceive.value,100);assert.equal(captureSummary([partial]).attackEfficiency.value,null);assert.equal(captureSummary([full],{player:'missing'}).rallies,0);});
test('zones include recorded partial actions and rotation filter',()=>{const a=captureZoneSummary([full,{...full,captureComplete:false}],{action:'attack',rotation:0});assert.equal(a.total,2);assert.equal(a.known,2);assert.equal(a.zones[3].point,2);assert.equal(captureZoneSummary([full],{action:'attack',rotation:1}).total,0);});

import {seasonCapture} from '../js/match-capture.js';
test('season capture aggregates actual counts and excludes other rotations',()=>{const e={type:'rally',set:1,side:'ours',kind:'point',before:{lineups:{ours:['a'],theirs:['b']}},rotation:{ours:0,theirs:0},captureComplete:true,touches:[{side:'ours',player:'a',action:'attack',result:'point',quality:'positive',zone:4}]};const e2={...e,side:'theirs',rotation:{ours:1,theirs:1},touches:[{...e.touches[0],result:'error',zone:null}]};const r=seasonCapture([[e],[e,e2]],{action:'attack'});assert.equal(r.summary.attackEfficiency.total,3);assert.equal(r.summary.attackEfficiency.n,1);assert.equal(r.zones.known,2);assert.equal(r.recordedMatches,2);assert.equal(seasonCapture([[e,e2]],{action:'attack',rotation:1}).summary.attackEfficiency.value,-100);assert.throws(()=>seasonCapture([[e]],{side:'theirs',player:'b'}));});

import {captureIssue,combineCaptureSummaries} from '../js/match-capture.js';
test('Contradictory complete records stay readable but do not affect percentages',()=>{const bad={...full,kind:'block'},wrong={...full,player:'other'},extra={...full,touches:[full.touches[0],...full.touches]};assert.ok(captureIssue(bad));assert.ok(captureIssue(wrong));assert.ok(captureIssue(extra));const a=captureSummary([full,bad,wrong,extra]);assert.equal(a.complete,1);assert.equal(a.conflicting,3);assert.equal(a.attackEfficiency.total,1);assert.equal(a.attackEfficiency.value,100);assert.equal(captureSummary([bad]).attackEfficiency.value,null);assert.equal(captureZoneSummary([bad],{action:'attack'}).known,1);});
test('Combined capture weights attempts, not match percentages, and keeps unknown quality',()=>{const loss={...full,kind:'attackError',side:'theirs',touches:full.touches.map((x,i)=>i===4?{...x,result:'error'}:x)};const r=combineCaptureSummaries([captureSummary([full,full]),captureSummary([loss]),captureSummary([{...full,kind:'block'}])]);assert.equal(r.attackEfficiency.total,3);assert.equal(r.attackEfficiency.n,1);assert.equal(r.conflicting,1);assert.equal(r.complete,3);assert.equal(r.positiveReceive.value,null);assert.deepEqual(r,captureSummary([full,full,loss,{...full,kind:'block'}]));});

test('attack origin and direction are explicit, bounded and backward compatible',()=>{
 const known={...full,touches:full.touches.map((t,i)=>i===4?{...t,zone:null,direction:'diagonal',originZone:4}:t)};
 assert.deepEqual(validateCapture(known,before,'ours').at(-1),known.touches.at(-1));
 assert.equal(validateCapture(full,before,'ours').at(-1).direction,undefined);
 for(const change of [{direction:'arbitrary'},{direction:'constructor'},{originZone:7},{originZone:'4'}]){
  assert.throws(()=>validateCapture({...known,touches:[...known.touches.slice(0,-1),{...known.touches.at(-1),...change}]},before,'ours'));
 }
 assert.throws(()=>validateCapture({...known,touches:[{...known.touches[0],direction:'line'},...known.touches.slice(1)]},before,'ours'));
});

test('Radar never infers direction or attack origin from the target zone, roster, or partial recording',async()=>{
 const {tacticalIntelligence}=await import('../js/match-tactics.js');
 const rows=Array.from({length:6},(_,i)=>({...full,
  touches:full.touches.map((t,n)=>n===4?(i===5?{...t,zone:4}:{...t,zone:null,direction:'diagonal',originZone:2}):t)}));
 const r=tacticalIntelligence([rows,[{...rows[0],captureComplete:false}]],{side:'theirs',kind:'attack'});
 assert.equal(r.source,'ours');
 assert.equal(r.attempts,6);
 assert.equal(r.unknown,5);
 assert.equal(r.unknownDirection,1);
 assert.equal(r.unknownOrigin,1);
 assert.deepEqual(r.directions.find(x=>x.key==='diagonal'),{key:'diagonal',attempts:5,points:5,errors:0,continued:0,resultUnknown:0,rate:100});
 assert.equal(r.origins[1].attempts,5);
 assert.equal(r.origins[3].attempts,0);
 assert.equal(r.rows[3].attempts,1);
 assert.equal(tacticalIntelligence([rows],{set:2,kind:'attack'}).attempts,0);
});

test('defensive direction tip requires at least five observations and includes untagged attacks in its sample',async()=>{
 const {tacticalIntelligence}=await import('../js/match-tactics.js');
 const row=tag=>({...full,touches:full.touches.map(t=>t.side==='theirs'&&t.action==='attack'?{...t,...(tag?{direction:'line'}:{})}:t)});
 const tip=(known,unknown)=>tacticalIntelligence([[...Array.from({length:known},()=>row(true)),...Array.from({length:unknown},()=>row(false))]],{side:'ours',kind:'attack'}).suggestions.find(x=>x.type==='directionDefense');
 assert.equal(tip(4,0),undefined);
 assert.equal(tip(5,5),undefined);
 assert.equal(tip(5,3)?.direction,'line');
 assert.equal(tip(5,3)?.total,8);
});
