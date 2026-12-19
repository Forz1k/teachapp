import test from 'node:test';
import assert from 'node:assert/strict';
import {detailEvent, replayDetailed} from '../js/match-protocol.js';
import {buildPlayerMatchReview} from '../js/player-match-review.js';

export function sampleReviewMatch(){
 const roster=(prefix,label)=>Array.from({length:7},(_,i)=>({id:prefix+i,name:label+' '+i,number:i+1}));
 const ours=roster('a','Тестовая игрокиня'), theirs=roster('b','Гости');
 const lineup=ours.slice(0,6).map(p=>p.id),awayLineup=theirs.slice(0,6).map(p=>p.id);
 let detail={mode:'dual',teamName:'Тестовая команда',opponent:'Тестовый соперник',date:'2026-01-01',competition:'',venue:'',libero:null,startedAt:'2026-01-01T10:00:00Z',
  ourPlayers:ours,awayPlayers:theirs,roster:ours.map(p=>p.id),lineup,awayLineup,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',events:[]};
 const at=()=>new Date(Date.parse(detail.startedAt)+detail.events.length*1000).toISOString();
 const write=event=>{detail=detailEvent(detail,event,at());};
 const rally=(side,kind,player=null,extra={})=>write({type:'rally',side,kind,player,...extra});
 const touch=(side,player,action,result)=>({side,player,action,result,quality:'unknown',zone:null});
 rally('ours','ace','a0');
 rally('theirs','serveError','a0');
 rally('theirs','ace','b1',{secondary:{kind:'receiveError',player:'a2'},ending:'error'});
 rally('ours','tip','a2',{assist:'a3',captureMode:'pro',captureComplete:true,touches:[touch('theirs','b1','serve','continue'),touch('ours','a2','attack','continue'),touch('ours','a2','attack','point')]});
 rally('theirs','attackError','a2');
 rally('theirs','attackError','a2'); write(null);
 rally('theirs','otherError');
 while(!replayDetailed(detail).setEnded)rally('ours','point');
 write({type:'next',lineup,awayLineup,serve:'ours'});
 while(!replayDetailed(detail).finished)rally('ours','point');
 return detail;
}

test('Персональная статистика из итогового журнала: эйс, ошибки, скидка, ассист и PRO без двойного подсчёта',()=>{
 const detail=sampleReviewMatch(),before=JSON.stringify(detail);
 const review=buildPlayerMatchReview(detail),[server,,attacker,setter]=review.players;
 assert.equal(review.score,'2:0');
 assert.equal(review.detailed,6);
 assert.equal(server.aces,1);assert.equal(server.errorCount,1);
 assert.deepEqual(attacker.errors.map(({kind,count})=>[kind,count]),[['receiveError',1],['attackError',1]]);
 assert.deepEqual(attacker.errors[0].examples,[{set:1,score:'1:2'}]);
 assert.equal(attacker.errorCount,2);assert.equal(attacker.attackEnds,2);
 assert.equal(attacker.attackKills,1);assert.equal(attacker.tipKills,1);assert.equal(attacker.points,1);
 assert.equal(attacker.proAttacks,2);assert.equal(attacker.proRallies,1);
 assert.equal(attacker.focus.length,2);assert.equal(setter.assists,1);
 assert.equal(review.players.at(-1).played,false);
 assert.deepEqual(review.unknownErrors,[{label:'Другая ошибка',count:1}]);
 assert.ok(review.players.every(x=>x.id.startsWith('a')));
 assert.equal(JSON.stringify(detail),before);
});

test('Отчёт не создаётся до окончания; неполные данные не становятся персональной рекомендацией',()=>{
 const detail=sampleReviewMatch();
 assert.equal(buildPlayerMatchReview({...detail,events:detail.events.slice(0,1)}),null);
 const quick=buildPlayerMatchReview({...detail,events:detail.events.map(({touches,captureComplete,captureMode,...event})=>event)});
 assert.equal(quick.players[2].proRallies,0);
 assert.equal(quick.players[1].focus.length,0);
 assert.equal(quick.players[1].errorCount,0);
});
