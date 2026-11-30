import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeMatch,analyzePublicResult,aiAnswer,aiReportText,playerAnswer} from '../js/teach-ai.js';
import {detailEvent,replayDetailed} from '../js/match-protocol.js';
import {defaultRegulation} from '../js/match-rules.js';
import {parseVolleyRows,buildVolleyImport} from '../js/volleypoint-import.js';
const people=Array.from({length:7},(_,i)=>({id:'a'+i,name:'Synthetic '+i,number:i}));
const base={mode:'dual',teamName:'Наши',opponent:'Гости',competition:'',venue:'',startedAt:'2026-01-01T12:00:00Z',ourPlayers:people,awayPlayers:[],roster:people.map(p=>p.id),lineup:people.slice(0,6).map(p=>p.id),awayLineup:[],libero:null,scheme:'5-1',bestOf:1,target:15,decider:15,regulation:{...defaultRegulation},firstServe:'ours',events:[]};
function live(){
 let d=base;const add=(side,kind='point',player=null)=>{d=detailEvent(d,{type:'rally',side,kind,player});};
 for(let i=0;i<5;i++){add('theirs','attackError','a0');add('ours','kill','a1');}
 d=detailEvent(d,{type:'sub',side:'ours',out:'a0',in:'a6'});
 for(let i=0;i<5;i++)add('theirs','point');
 for(let i=0;i<10;i++)add('ours','kill','a1');
 const s=replayDetailed(d);assert.ok(s.finished);return {id:'m1',date:'2026-01-01',opponent:'Гости',sets:s.sets,roster:d.roster,stats:s.stats,detail:d};
}
test('TeachAI live: verified terminal scores, actual runs, player attribution and bounded substitution windows',()=>{
 const m=live(),before=JSON.stringify(m),r=analyzeMatch(m,{min:5});
 assert.equal(r.source,'live');assert.deepEqual(r.score,{ours:15,theirs:10,setsOurs:1,setsTheirs:0});assert.equal(r.coverage.total,25);assert.equal(r.coverage.known,20);assert.equal(r.coverage.unknown,5);
 assert.equal(r.ownErrors.find(x=>x.kind==='attackError').count,5);assert.equal(r.ownPositive.find(x=>x.kind==='kill').count,15);
 assert.equal(r.turning.find(x=>x.side==='ours').count,10);assert.equal(r.turning.find(x=>x.side==='theirs').count,5);
 assert.equal(r.subs.length,1);assert.equal(r.subs[0].before.total,5);assert.equal(r.subs[0].after.total,5);assert.equal(r.subs[0].after.won,0);
 assert.equal(r.players.find(p=>p.id==='a1').points,15);assert.equal(r.players.find(p=>p.id==='a0').errors,5);
 assert.equal(r.capture.attackEfficiency.eligible,false);assert.equal(r.recommendations[0].kind,'data');assert.match(aiAnswer(r,'Почему проиграли?').text,/5/);assert.match(aiAnswer(r,'Как сыграл игрок?',{playerId:'a1'}).text,/15/);assert.match(aiAnswer(r,'Расскажи о погоде').title,/вне/);assert.match(aiAnswer(r,'Как играли на приёме?').text,/На своей подаче/);assert.match(aiAnswer(r,'Эффективность атаки').text,/нет достаточной полной выборки/);assert.match(aiAnswer(r,'Ошибки игрока',{playerId:'a0'}).text,/Ошибка атаки — 5/);assert.equal(r.coverage.ownActions,20);
 assert.equal(JSON.stringify(m),before);assert.throws(()=>analyzeMatch({...m,sets:[{ours:15,theirs:9}]}));assert.throws(()=>analyzeMatch({...m,detail:{...m.detail,events:[]}}));
});
test('TeachAI sufficient known losses: actionable recommendation, not inferred rates',()=>{
 let d={...base,firstServe:'ours'};for(let i=0;i<10;i++)d=detailEvent(d,{type:'rally',side:'theirs',kind:'attackError',player:'a0'});for(let i=0;i<15;i++)d=detailEvent(d,{type:'rally',side:'ours',kind:'kill',player:'a1'});
 const s=replayDetailed(d),r=analyzeMatch({sets:s.sets,roster:d.roster,stats:s.stats,detail:d,opponent:'Гости',date:'2026-01-01'});
 assert.ok(r.recommendations.some(x=>x.kind==='attackError'));assert.match(aiAnswer(r,'Что отработать?').text,/10 отмеченных потерь из 10/);assert.equal(r.capture.attackEfficiency.eligible,false);assert.ok(r.strengths.length);
});
const rows=['VolleyPoint Протокол матча','Дата: 01.09.2025','Турнир: Тест','Отпечаток SHA-256: '+'a'.repeat(64),'Результаты сетов','1 2 1 00:01:00','Расстановки','Команда А Выиграно очков: 2','Итого по команде 1 0 1 0','#1 Тестова А - Связующий 1 0 1 0','Серии подач','1 #1 Тестова А 2 1 0','Команда Б Выиграно очков: 1','Итого по команде 1 0 0 0','#2 Тестова Б - Связующий 1 0 0 0','Серии подач','Детали очка','1 1 : 0 Команда А Эйс #1 Тестова А','1 1 : 1 Команда Б Атака #2 Тестова Б','1 2 : 1 Команда А Атака #1 Тестова А','Подписи'];
test('TeachAI imported PDF: only actual rally journal, either orientation, no guessed phases or attempts',()=>{
 const report=parseVolleyRows(rows);
 for(const side of [0,1]){const m=buildVolleyImport(report,side,{[side+1]:'synthetic'}),r=analyzeMatch(m,{set:1});assert.equal(r.source,'volleypoint');assert.equal(r.coverage.recorded,3);assert.equal(r.phase,null);assert.equal(r.capture,null);assert.equal(r.subs.length,0);assert.equal(r.players[0].points,side===0?2:1);assert.equal(r.players[0].assists,null);assert.match(aiAnswer(r,'замены').text,/контекст недоступен/);assert.equal(r.players[0].stats.points,undefined);const broken=structuredClone(m);broken.imported.rallies.pop();assert.throws(()=>analyzeMatch(broken));}
});
test('TeachAI manual/public: score-only, no invented zeros or inferred player or private fields',()=>{
 const m={date:'2026-12-01',opponent:'Гости',sets:[{ours:25,theirs:20},{ours:18,theirs:25}],roster:['p'],stats:{p:{points:8}},private:'SECRET',health:'SECRET'};
 const r=analyzeMatch(m);assert.equal(r.coverage.recorded,0);assert.equal(r.coverage.unknown,88);assert.equal(r.players[0].points,8);assert.equal(r.players[0].errors,null);assert.equal(r.phase,null);assert.equal(r.turning.length,0);assert.equal(analyzeMatch(m,{set:2}).players[0].points,null);
 assert.doesNotMatch(aiReportText(r,{names:{p:'PRIVATE NAME'}}),/PRIVATE NAME|SECRET/);assert.match(aiReportText(r,{players:true,names:{p:'PRIVATE NAME'}}),/PRIVATE NAME/);assert.doesNotMatch(JSON.stringify(r),/SECRET/);assert.match(playerAnswer(r,'other').title,/не найден/);
 const publicRow={id:'m1',opponent:'Гости',startedAt:Date.parse('2026-12-01'),setsWon:{ours:1,theirs:1},sets:m.sets,roster:['p'],stats:{p:{points:8}}};const pub=analyzePublicResult(publicRow);assert.equal(pub.source,'public');assert.deepEqual(pub.players,[]);assert.throws(()=>analyzePublicResult({...publicRow,setsWon:{ours:2,theirs:0}}));
 assert.throws(()=>analyzeMatch(m,{min:0}));assert.throws(()=>analyzeMatch(m,{set:3}));
});
