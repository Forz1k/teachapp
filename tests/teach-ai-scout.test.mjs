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

import {detailEvent,replayDetailed} from '../js/match-protocol.js';
import {defaultRegulation} from '../js/match-rules.js';
function detailed(id,date){
 const people=side=>Array.from({length:6},(_,i)=>({id:side+i,name:'Synthetic '+side+i,number:i+1}));
 const ours=people('a'),theirs=people('b');
 let d={mode:'dual',teamName:'Наши',opponent:'Гости',competition:'',venue:'',startedAt:date+'T12:00:00Z',ourPlayers:ours,awayPlayers:theirs,roster:ours.map(p=>p.id),lineup:ours.map(p=>p.id),awayLineup:theirs.map(p=>p.id),libero:null,scheme:'5-1',bestOf:1,target:15,decider:15,regulation:{...defaultRegulation},firstServe:'theirs',events:[]};
 const ace=(side,zone)=>{const s=replayDetailed(d),player=(side==='ours'?s.lineup:s.awayLineup)[0];d=detailEvent(d,{type:'rally',side,kind:'ace',player,placement:zone,captureMode:'pro',captureComplete:true,touches:[{side,player,action:'serve',quality:'positive',result:'point',zone}]});};
 for(let i=0;i<5;i++)ace('theirs',3);
 d=detailEvent(d,{type:'rally',side:'ours',kind:'kill',player:'a1'});
 for(let i=0;i<14;i++)ace('ours',i%2?1:2);
 const s=replayDetailed(d);return {id,date,opponent:'Гости',sets:s.sets,roster:d.roster,stats:s.stats,detail:d};
}
test('scout LIVE: phase and directional populations, two-match requirement, no identity leakage or mutation',()=>{
 const a=detailed('a','2026-01-01'),b=detailed('b','2026-01-02'),copy=JSON.stringify([a,b]);
 const single=scoutTeachOpponent([a],{opponent:'Гости',min:5});
 assert.ok(single.phases.every(x=>x.rate===null));assert.ok(single.zones.every(z=>z.rows.every(x=>x.rate===null)));
 const r=scoutTeachOpponent([a,b],{opponent:'Гости',min:5});
 assert.equal(r.liveMatches,2);assert.equal(r.phases.find(x=>x.key==='serve').won,10);assert.equal(r.phases.find(x=>x.key==='receive').won,0);
 assert.equal(r.zones.find(z=>z.side==='theirs'&&z.kind==='serve').rows[0].attempts,14);
 assert.equal(r.zones.find(z=>z.side==='ours'&&z.kind==='serve').rows[2].attempts,10);
 assert.ok(r.recommendations.some(x=>x.title==='Проверить приём соперника'));
 assert.doesNotMatch(JSON.stringify(r),/Synthetic/);assert.equal(JSON.stringify([a,b]),copy);
 const compare=compareTeachMatches(a,b,{min:5});assert.equal(compare.rows.find(x=>x.key==='serveEfficiency').delta,0);
 assert.match(scoutTeachOpponent([a,b,detailed('c','2026-01-03')],{opponent:'Гости',min:5}).outlook.text,/не вероятность/);
});
