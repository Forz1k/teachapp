import test from 'node:test';
import assert from 'node:assert/strict';
import {compareTeachMatches,scoutTeachOpponent} from '../js/teach-ai-scout.js';
const match=(id,date,sets,opponent='Гости')=>({id,date,sets,opponent});
test('comparison: independent sets, signed point-share delta, missing phases not zero',()=>{
 const a=match('a','2026-01-01',[{ours:25,theirs:15},{ours:10,theirs:25}]),b=match('b','2026-01-02',[{ours:25,theirs:25-10}]);
 const r=compareTeachMatches(a,b,{setA:2,setB:1});
 assert.equal(r.rows.find(x=>x.key==='points').delta,33.9);
 assert.equal(r.rows.find(x=>x.key==='serve').delta,null);
 assert.equal(r.rows.find(x=>x.key==='coverage').a.rate,null);
 assert.throws(()=>compareTeachMatches(a,a));
 assert.doesNotThrow(()=>compareTeachMatches(a,a,{setA:1,setB:2}));
});
test('scout: normalized exact names, strict date cutoff, duplicates, malformed records and no fabricated phases',()=>{
 const a=match('a','2026-01-01',[{ours:25,theirs:10}]);
 const b=match('b','2026-01-02',[{ours:10,theirs:25}],' ГОСТИ ');
 const bad=match('bad','2026-01-03',[{ours:1,theirs:1}]);
 const r=scoutTeachOpponent([a,a,b,bad,match('c','2026-01-04',[{ours:25,theirs:10}]),match('d','2026-01-01',[{ours:25,theirs:10}],'Гости 2'),match('e','2026-02-31',[{ours:25,theirs:10}])],{opponent:'гости',before:'2026-01-04'});
 assert.equal(r.matches,2);assert.equal(r.duplicates,1);assert.equal(r.rejected,1);assert.equal(r.undated,1);
 assert.deepEqual(r.summary,{wins:1,losses:1,draws:0,ours:35,theirs:35});
 assert.equal(r.phases[0].rate,null);assert.ok(r.zones.every(z=>z.rows.every(x=>x.rate===null)));
 assert.equal(r.recommendations[0].title,'Собрать дополнительные наблюдения');
 assert.throws(()=>scoutTeachOpponent([],{opponent:'гости',before:'2026-02-31'}));
});
