import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../js/tournaments.js';
import * as S from '../js/store.js';
import * as W from '../js/workbench.js';
import * as db from '../js/db.js';
const base={name:'Кубок',system:'league',format:'volleyball',bestOf:3,target:25,decider:15,names:['А','Б','В','Г','Д']};
test('Турнир: нечётный круговой состав, партии и турнирные очки',()=>{
 let t=T.makeTournament(base);const games=T.gamesOf(t);assert.equal(games.length,10);assert.equal(new Set(games.map(g=>[g.a,g.b].sort().join('/'))).size,10);
 const g=games[0],r=T.resultOf(t,g,{sets:[{a:25,b:20},{a:20,b:25},{a:15,b:13}]});
 t=T.applyGame(t,g.id,{result:r,date:'2026-11-25',time:'10:00',venue:'Зал'});const rows=T.standings(t);
 assert.equal(rows.find(x=>x.id===g.a).points,2);assert.equal(rows.find(x=>x.id===g.b).points,1);
 assert.throws(()=>T.resultOf(t,g,{sets:[{a:25,b:24},{a:25,b:10}]}));
 assert.equal(T.tournamentCalendar([t],'2026-11-25','2026-11-25').length,1);
 assert.match(T.tournamentCsv(t,'standings'),/Место/);
});
test('Турнир: проход без соперника, финал и защита зависимых результатов',()=>{
 let t=T.makeTournament({...base,system:'knockout',format:'score',names:['А','Б','В']});
 const first=T.gamesOf(t);assert.equal(first.filter(g=>g.bye).length,1);assert.equal(first.filter(g=>g.ready&&!g.bye).length,1);
 const g=first.find(g=>g.ready&&!g.bye);
 t=T.applyGame(t,g.id,{result:T.resultOf(t,g,{a:2,b:1})});const final=T.gamesOf(t).at(-1);assert.equal(final.ready,true);
 t=T.applyGame(t,final.id,{result:T.resultOf(t,final,{a:3,b:1})});assert.ok(T.tournamentChampion(t));
 assert.throws(()=>T.applyGame(t,g.id,{result:T.resultOf(t,g,{a:0,b:2})}));
 assert.throws(()=>T.applyGame(t,g.id,{result:null}));
});
test('Турнир: запись, защита ревизии и резервная копия',async()=>{
 await db.clearAll();await S.load();const t=await T.createTournament(base),g=T.gamesOf(t)[0];
 const next=await T.saveGame(t.id,t.revision,g.id,{date:'2026-11-25',time:'10:00',venue:'Зал'});
 await assert.rejects(T.saveGame(t.id,t.revision,g.id,{date:'2026-11-26'}),/изменился/);
 const b=await S.makeBackup();await S.restoreBackup(b);assert.equal((await W.listWork('tournament'))[0].revision,next.revision);
 const bad=structuredClone(b);delete bad.data.workRecords[0].games[g.id];await assert.rejects(S.restoreBackup(bad));assert.equal((await W.listWork('tournament')).length,1);
});

test('Две группы + плей-офф: квалификация, равенство, зависимые результаты',()=>{
 let t=T.makeTournament({...base,system:'groups',format:'score',names:['А','Б','В','Г']});
 assert.equal(T.gamesOf(t).length,5);assert.equal(T.gamesOf(t).filter(g=>g.ready).length,2);
 for(const g of T.gamesOf(t).filter(x=>x.group))t=T.applyGame(t,g.id,{result:T.resultOf(t,g,{a:2,b:2})});
 assert.equal(T.groupStandings(t).every(g=>g.complete&&g.tied&&g.seeds===null),true);
 assert.equal(T.gamesOf(t).filter(g=>g.playoff&&g.ready).length,0);
 for(const g of T.groupStandings(t))t=T.applyGroupSeeds(t,g.group,g.rows.map(r=>r.id));
 for(const g of T.gamesOf(t).filter(g=>g.playoff&&g.ready))t=T.applyGame(t,g.id,{result:T.resultOf(t,g,{a:3,b:1})});
 const final=T.gamesOf(t).at(-1);assert.equal(final.ready,true);assert.throws(()=>T.resultOf(t,final,{a:1,b:1}));
 t=T.applyGame(t,final.id,{result:T.resultOf(t,final,{a:3,b:2})});assert.ok(T.tournamentChampion(t));
 assert.throws(()=>T.applyGame(t,T.gamesOf(t)[0].id,{result:null}));
});

import {drawTournamentNames,tournamentScheduleConflicts} from '../js/tournaments.js';
test('draw preserves names and detects same start referee, venue and team',()=>{const names=['A','B','C','D'];assert.deepEqual(drawTournamentNames(names,()=>0).sort(),names);assert.deepEqual(names,['A','B','C','D']);assert.throws(()=>drawTournamentNames(['A']));let t=T.makeTournament({name:'Test',system:'league',format:'score',bestOf:1,target:25,decider:15,names});const games=T.gamesOf(t);const a=games[0],b=games.find(g=>g.id!==a.id&&[a.a,a.b].includes(g.a));const patch={date:'2026-11-25',time:'10:00',venue:'Hall',referee:'Referee'};t=T.applyGame(t,a.id,patch);t=T.applyGame(t,b.id,patch);assert.deepEqual(tournamentScheduleConflicts(t)[0].reasons,['Площадка','Судья','Команда']);assert.match(T.tournamentCsv(t),/Referee/);});

test('9.2 manual tournament preset, rename preserving IDs/scores, and explicit saved result orientation',()=>{
 let t=T.makeTournament({...base,...T.schoolVolleyballPreset,names:['А','Б']});const g=T.gamesOf(t)[0],a=t.teams.find(x=>x.id===g.a).name,b=t.teams.find(x=>x.id===g.b).name;
 const match={opponent:a,date:'2026-12-05',sets:[{ours:25,theirs:15},{ours:25,theirs:20},{ours:21,theirs:25},{ours:25,theirs:19}]};
 const r=T.tournamentResultFromMatch(t,g,match,b);assert.equal(r.a,1);assert.equal(r.b,3);
 t=T.applyGame(t,g.id,{date:'2026-12-05',result:r});const old=t.teams.map(x=>x.id);const next=T.editTournamentNames(t,{name:'Новый кубок',names:['А1','Б1']});assert.deepEqual(next.teams.map(x=>x.id),old);assert.deepEqual(next.games,t.games);assert.equal(next.revision,t.revision+1);assert.throws(()=>T.editTournamentNames(t,{name:'X',names:['X','X']}));assert.throws(()=>T.tournamentResultFromMatch(t,T.gamesOf(t)[0],{...match,date:'2026-12-06'},b));
});
test('9.2 scoring preset: 3:2 gives 2/1 and 3:1 gives 3/0',()=>{for(const [sets,expected] of [[[{a:25,b:20},{a:20,b:25},{a:25,b:20},{a:20,b:25},{a:15,b:12}],[2,1]],[[{a:25,b:20},{a:20,b:25},{a:25,b:20},{a:25,b:20}],[3,0]]]){let t=T.makeTournament({...base,...T.schoolVolleyballPreset,names:['А','Б']});const g=T.gamesOf(t)[0];t=T.applyGame(t,g.id,{result:T.resultOf(t,g,{sets})});assert.deepEqual([T.standings(t).find(r=>r.id===g.a).points,T.standings(t).find(r=>r.id===g.b).points],expected);}});

test('9.2 group stage: four qualifiers, manual ties, cross-group quarters and safe final',()=>{
 let t=T.makeTournament({...base,system:'groups',format:'score',qualifiers:4,tieBreak:'manual',names:['A1','B1','A2','B2','A3','B3','A4','B4','A5','B5']});
 assert.equal(T.qualificationCount(t),4);assert.equal(T.gamesOf(t).filter(g=>g.playoff).length,7);
 assert.throws(()=>T.makeTournament({...base,system:'groups',qualifiers:4,names:['A','B','C','D']}));
 for(const g of T.gamesOf(t).filter(x=>x.group))t=T.applyGame(t,g.id,{result:T.resultOf(t,g,{a:1,b:1})});
 assert.ok(T.groupStandings(t).every(g=>g.tied&&g.seeds===null));
 assert.ok(T.gamesOf(t).filter(g=>g.playoff).every(g=>!g.ready));
 for(const g of T.groupStandings(t)){assert.throws(()=>T.applyGroupSeeds(t,g.group,[g.rows[0].id,g.rows[0].id,g.rows[2].id,g.rows[3].id]));t=T.applyGroupSeeds(t,g.group,g.rows.slice(0,4).map(r=>r.id));}
 const [a,b]=T.groupStandings(t).map(g=>g.seeds);const quarters=T.gamesOf(t).filter(g=>g.id.startsWith('quarter'));assert.equal(quarters.length,4);assert.deepEqual([quarters[0].a,quarters[0].b],[a[0],b[3]]);assert.ok(quarters.every(g=>g.ready));assert.equal(new Set(quarters.flatMap(g=>[g.a,g.b])).size,8);
 for(const id of ['quarter1','quarter2','quarter3','quarter4','semi1','semi2','final']){const g=T.gamesOf(t).find(x=>x.id===id);assert.ok(g.ready);t=T.applyGame(t,id,{result:T.resultOf(t,g,{a:3,b:1})});}
 assert.equal(T.tournamentChampion(t).id,a[0]);assert.throws(()=>T.applyGame(t,'quarter1',{result:null}));assert.match(T.tournamentCsv(t,'entries'),/Группа;|Группа"/);
});
test('9.2 ranking options never guess an official SHVL tie-break',()=>{let t=T.makeTournament({...base,system:'league',format:'score',tieBreak:'manual',names:['A','B','C']});for(const g of T.gamesOf(t)){const a=t.teams.find(x=>x.id===g.a).name,b=t.teams.find(x=>x.id===g.b).name;const wins={A:'B',B:'C',C:'A'};t=T.applyGame(t,g.id,{result:T.resultOf(t,g,{a:wins[a]===b?3:0,b:wins[a]===b?0:3})});}assert.ok(T.standings(t).every(r=>r.place===1&&r.points===3));});

import {tournamentProjection} from '../js/public-media-drafts.js';
import {readMediaWire} from '../js/public-media.js';
test('Started tournament: explicit unequal groups, points correction, no fabricated games, public roundtrip and stale revision',async()=>{await db.clearAll();await S.load();const t=await T.createTournament({name:'Synthetic',manual:true,entries:[{name:'A',group:1,points:8},{name:'B',group:2,points:12},{name:'C',group:2,points:15}]});assert.equal(T.gamesOf(t).length,0);assert.deepEqual(T.groupStandings(t).map(g=>g.rows.map(r=>r.name)),[['A'],['C','B']]);const next=await T.saveManualPoints(t.id,t.revision,t.teams[1].id,15);assert.deepEqual(T.groupStandings(next)[1].rows.map(r=>r.place),[1,1]);await assert.rejects(T.saveManualPoints(t.id,t.revision,t.teams[1].id,16),/изменился/);assert.throws(()=>T.applyManualPoints(next,t.teams[1].id,-1));assert.throws(()=>T.applyManualPoints(next,t.teams[1].id,1.5));const pub=tournamentProjection(next);assert.equal(pub.manual,true);assert.deepEqual(pub.games,[]);const {games,...wire}=pub;assert.deepEqual(readMediaWire({schema:1,tournament:wire}).tournament,pub);const backup=await S.makeBackup();await S.restoreBackup(backup);assert.equal((await W.listWork('tournament'))[0].teams[1].points,15);assert.match(T.tournamentCsv(next,'standings'),/Очки/);assert.throws(()=>T.makeTournament({name:'Bad',manual:true,entries:[{name:'A',group:1,points:0},{name:'B',group:1,points:0}]}));});

test('Manual tournament groups can move members without resetting points, IDs or roles',async()=>{
 const entries=[{name:'А',group:1,points:9},{name:'Б',group:1,points:1},{name:'В',group:2,points:3}];
 const seed=await T.createTournament({name:'Ручной перенос',manual:true,entries});
 const t=await T.saveTeamRoles(seed.id,seed.revision,seed.teams[0].id,[seed.teams[1].id]);
 assert.throws(()=>T.applyManualGroups(t,[1,1,1]),/группы/i);
 assert.throws(()=>T.applyManualGroups(t,[1,2,3]),/группы/i);
 const next=await T.saveManualGroups(t.id,t.revision,[2,1,1]);
 assert.deepEqual(next.teams,t.teams.map((x,i)=>({...x,group:i===0?2:1})));
 assert.deepEqual(next.games,{});
 await assert.rejects(T.saveManualGroups(t.id,t.revision,[2,1,2]),/изменился/);
 assert.equal(T.standings(next).find(x=>x.exhibition).place,0);
});
