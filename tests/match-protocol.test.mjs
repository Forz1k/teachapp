import {legacyRegulation} from '../js/match-rules.js';
import {BACKUP_VERSION} from '../js/backup.js';
import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {matchMvpOptions,confirmedMatchMvp,matchPressure,replayDetailed,detailEvent,reportData,placementSummary,rallyReasonOptions,rallyCandidates,setMomentum,validBoardColors,opponentHistory,rallySummary,scoutSummary,spectatorSnapshot,validBoardLogos} from '../js/match-protocol.js';
import * as C from '../js/coach.js';
import * as S from '../js/store.js';
import * as db from '../js/db.js';
const players=Array.from({length:7},(_,i)=>({id:'a'+i,name:'Игрок '+i,number:i}));
const away=Array.from({length:7},(_,i)=>({id:'b'+i,name:'Игрок '+i,number:i}));
const base={mode:'dual',teamName:'Наши',opponent:'Гости',competition:'',venue:'',startedAt:'2026-01-01T12:00:00Z',ourPlayers:players,awayPlayers:away,roster:players.map(p=>p.id),lineup:players.slice(0,6).map(p=>p.id),awayLineup:away.slice(0,6).map(p=>p.id),libero:'a6',scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'theirs',events:[]};
test('Очко фиксируется первым, автор выбирается до перехода, без второго очка',()=>{
 let d=detailEvent(base,{type:'rally',side:'ours',kind:'point'});let s=replayDetailed(d);assert.equal(s.ours,1);assert.equal(s.lineup[0],'a1');
 d=detailEvent(d,{type:'attribute',kind:'serveError',player:'b0'});s=replayDetailed(d);
 assert.equal(s.ours,1);assert.equal(d.events.length,1);assert.equal(s.sides.theirs.stats.b0.errors,1);assert.equal(s.sides.ours.opponentErrors,1);
 assert.equal(s.timeline[0].before.lineups.ours[0],'a0');
 assert.throws(()=>detailEvent(d,{type:'attribute',kind:'ace',player:'a1'}),/подающей/);
 d=detailEvent(d,{type:'rally',side:'theirs',kind:'point'});s=replayDetailed(d);assert.equal(s.awayLineup[0],'b1');
 d=detailEvent(d,null);assert.equal(replayDetailed(d).theirs,0);
});
test('Расстановки и серии учитывают розыгрыш до перехода, неизвестные очки отдельно',()=>{
 let d=detailEvent(base,{type:'rally',side:'ours',kind:'point'});
 d=detailEvent(d,{type:'rally',side:'ours',kind:'ace',player:'a1'});
 d=detailEvent(d,{type:'rally',side:'theirs',kind:'receiveError',player:'a2'});
 const s=replayDetailed(d);assert.equal(s.sides.ours.onServe,1);assert.equal(s.sides.ours.rotations[0].won,1);
 assert.equal(s.sides.ours.rotations[1].rallies,2);assert.equal(s.sides.ours.runs[0].won,1);
 assert.equal(s.sides.ours.unknown,1);assert.equal(s.stats.a1.aces,1);
 assert.equal(s.sides.theirs.opponentErrors,1);
});
test('Подробный матч переносит историю и обе команды в копию, последний розыгрыш уточняется и после окончания',async()=>{
 await db.clearAll();await S.load();const team=await C.saveTeam({name:'Наши'}),ps=[];
 for(let i=0;i<6;i++)ps.push(await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'universal'}));
 const roster=ps.map(p=>p.id),lineup=[...roster];
 let d=await C.startDetailedMatch({...base,teamId:team.id,date:'2026-01-01',ourPlayers:ps,roster,lineup,libero:null});
 for(let i=0;i<15;i++)d=await C.changeLiveMatch(d.id,d.revision,{type:'rally',side:'ours',kind:'point'});
 d=await C.changeLiveMatch(d.id,d.revision,{type:'next',lineup,awayLineup:base.awayLineup,serve:'ours'});
 for(let i=0;i<15;i++)d=await C.changeLiveMatch(d.id,d.revision,{type:'rally',side:'ours',kind:'point'});
 d=await C.changeLiveMatch(d.id,d.revision,{type:'attribute',kind:'kill',player:lineup[0],assist:lineup[1]});
 const beforeColors=d.events;d=await C.changeLiveColors(d.id,d.revision,{ours:'green',theirs:'purple'});assert.deepEqual(d.events,beforeColors);assert.equal(d.boardColors.ours,'green');
 await assert.rejects(C.finishLiveMatch(d.id,d.revision-1,{ours:null,theirs:null}),/Матч изменился/);
 await assert.rejects(C.finishLiveMatch(d.id,d.revision,{ours:{playerId:'b0'},theirs:null}),/выбранную команду/);
 assert.equal((await C.listLiveMatches(team.id)).length,1);
 const selection={ours:{playerId:lineup[1]},theirs:{playerId:'b0'}};
 const m=await C.finishLiveMatch(d.id,d.revision,selection);
 assert.deepEqual(m.detail.mvp,selection);assert.equal((await C.listLiveMatches(team.id)).length,0);
 assert.equal(m.detail.boardColors.theirs,'purple');assert.equal(m.detail.events.length,31);assert.equal(reportData(m.detail).sets.length,2);
 assert.equal(m.stats[lineup[0]].attackKills,1);assert.equal(C.matchAssistCounts(m).get(lineup[1]),1);assert.equal(m.stats[lineup[1]],undefined);
 const b=await S.makeBackup();assert.equal(b.version,BACKUP_VERSION);await S.restoreBackup(b);
 const restored=(await C.loadCoach()).coachMatches[0];assert.equal(restored.detail.awayPlayers.length,7);assert.deepEqual(restored.detail.mvp,selection);assert.equal(C.matchAssistCounts(restored).get(lineup[1]),1);
 await assert.rejects(C.saveMatch(m),/нельзя редактировать/);
});

test('terminal placements are optional metadata, never another point or inferred location',()=>{
 let d=detailEvent(base,{type:'rally',side:'theirs',kind:'ace',player:'b0'});
 d=detailEvent(d,{type:'placement',zone:5});let s=replayDetailed(d);
 assert.equal(s.theirs,1);assert.equal(d.events.length,1);assert.equal(s.timeline[0].placement,5);
 assert.throws(()=>detailEvent(d,{type:'placement',zone:7}),/зону/);
 d=detailEvent(d,{type:'rally',side:'theirs',kind:'ace',player:'b0'});s=replayDetailed(d);
 assert.deepEqual(placementSummary(s.timeline,'theirs','ace'),{zones:[0,0,0,0,1,0],total:2,known:1,unknown:1});
 d=detailEvent(d,{type:'placement',zone:2});d=detailEvent(d,{type:'attribute',kind:'point',player:null});
 assert.equal(d.events.at(-1).placement,undefined);assert.equal(replayDetailed(d).theirs,2);
 assert.throws(()=>detailEvent(d,{type:'placement',zone:1}),/направление/);
 d=detailEvent(d,null);assert.equal(replayDetailed(d).theirs,1);
});

test('Скидка — одна результативная атака и одно очко, ошибка защиты — игрок проигравшей команды',()=>{
 let d=detailEvent(base,{type:'rally',side:'ours',kind:'tip',player:'a2',placement:4});
 let s=replayDetailed(d);
 assert.equal(s.ours,1);assert.equal(s.stats.a2.attackKills,1);assert.equal(s.stats.a2.attacks,1);assert.equal(s.stats.a2.points,1);
 assert.equal(s.sides.ours.stats.a2.tipKills,1);assert.equal(placementSummary(s.timeline,'ours','kill').zones[3],1);
 d=detailEvent(d,{type:'rally',side:'ours',kind:'defenseError',player:'b2'});
 s=replayDetailed(d);assert.equal(s.ours,2);assert.equal(s.sides.theirs.stats.b2.defenseErrors,1);assert.equal(s.sides.theirs.stats.b2.otherErrors,1);assert.equal(s.sides.ours.opponentErrors,1);
 assert.throws(()=>detailEvent(d,{type:'rally',side:'ours',kind:'defenseError',player:'a2'}),/до перехода/);
 assert.equal(replayDetailed(detailEvent(d,null)).ours,1);
});
test('Причины и авторы фильтруются по подаче, стороне, зоне и либеро до начисления',()=>{
 const lineups={ours:base.lineup,theirs:base.awayLineup};
 assert.ok(rallyReasonOptions('ours','theirs').includes('serveError'));
 assert.ok(!rallyReasonOptions('ours','theirs').includes('ace'));
 assert.ok(!rallyReasonOptions('ours','theirs').includes('receiveError'));
 assert.ok(rallyReasonOptions('theirs','theirs').includes('receiveError'));
 assert.deepEqual(rallyCandidates(base,lineups,'theirs','ours','serveError').map(p=>p.id),['b0']);
 assert.deepEqual(rallyCandidates(base,lineups,'theirs','ours','block').map(p=>p.id),['a1','a2','a3']);
 assert.deepEqual(rallyCandidates(base,lineups,'theirs','ours','defenseError').map(p=>p.id),base.awayLineup);
 assert.deepEqual(rallyCandidates({...base,awayPlayers:[]},{...lineups,theirs:[]},'theirs','ours','serveError'),[]);
});

test('Дополнительная ошибка защиты не меняет счёт, основную причину и сумму очков на ошибках',()=>{
 let d=detailEvent(base,{type:'rally',side:'ours',kind:'tip',player:'a2'});
 d=detailEvent(d,{type:'secondary',player:'b3'});
 let s=replayDetailed(d);
 assert.equal(s.ours,1);assert.equal(d.events.length,1);assert.equal(s.stats.a2.attackKills,1);
 assert.equal(s.sides.theirs.stats.b3.defenseErrors,1);assert.equal(s.sides.ours.opponentErrors,0);
 assert.throws(()=>detailEvent(d,{type:'secondary',player:'a1'}),/до розыгрыша/);
 d=detailEvent(d,{type:'secondary',player:null});assert.equal(replayDetailed(d).sides.theirs.stats.b3,undefined);
 d=detailEvent(d,{type:'secondary',player:'b3'});d=detailEvent(d,{type:'attribute',kind:'point'});assert.equal(d.events[0].secondary,undefined);
});
test('Ход партии учитывает только розыгрыши выбранного сета, серии и смену лидера',()=>{
 let d=base;for(const side of ['ours','ours','theirs','theirs','theirs','ours','ours'])d=detailEvent(d,{type:'rally',side,kind:'point'});
 d=detailEvent(d,{type:'timeout',side:'theirs'});const a=setMomentum(replayDetailed(d).timeline,1);
 assert.deepEqual(a.points.at(-1),{ours:4,theirs:3});assert.deepEqual(a.maxRun,{ours:2,theirs:3});assert.deepEqual(a.maxLead,{ours:2,theirs:1});assert.equal(a.ties,2);assert.equal(a.changes,2);
 assert.equal(setMomentum(replayDetailed(d).timeline,2).points.length,1);
});

test('Цвета проверяются, старый матч остаётся допустим, история соперника берёт последнюю встречу',()=>{
 assert.equal(validBoardColors({ours:'green',theirs:'purple'}),true);assert.equal(validBoardColors({ours:'green',theirs:'green'}),false);
 assert.throws(()=>replayDetailed({...base,boardColors:{ours:'invalid',theirs:'red'}}),/параметры/);
 assert.equal(replayDetailed(base).ours,0);assert.equal(replayDetailed({...base,boardColors:{ours:'green',theirs:'purple'}}).ours,0);
 const matches=[{id:'old',teamId:'t',date:'2026-01-01',opponent:'Гости',detail:base},{id:'new',teamId:'t',date:'2026-02-01',opponent:' гости ',detail:base},{id:'other',teamId:'x',date:'2026-03-01',opponent:'Гости',detail:base}];
 assert.deepEqual(opponentHistory(matches,'t').map(m=>m.id),['new']);
});

test('Фильтр карты различает скидки и атаки, автора и партию, неизвестные зоны',()=>{
 const events=[{type:'rally',set:1,side:'ours',kind:'tip',player:'a1',placement:4},{type:'rally',set:1,side:'ours',kind:'kill',player:'a2'},{type:'rally',set:2,side:'ours',kind:'kill',player:'a1',placement:6},{type:'rally',set:1,side:'theirs',kind:'tip',player:'b1',placement:1}];
 assert.equal(placementSummary(events,'ours','kill').total,3);assert.equal(placementSummary(events,'ours','kill',{includeTips:false}).total,2);
 assert.deepEqual(placementSummary(events,'ours','tip',{set:1,player:'a1'}),{zones:[0,0,0,1,0,0],total:1,known:1,unknown:0});
 assert.equal(placementSummary(events,'ours','kill',{set:1,includeTips:false}).unknown,1);
});
test('Статистика партии учитывает дополнительную ошибку, не удваивает очко и соответствует движку',()=>{
 let d=detailEvent(base,{type:'rally',side:'ours',kind:'tip',player:'a2',secondary:{kind:'defenseError',player:'b2'}});
 for(let i=1;i<15;i++)d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});
 d=detailEvent(d,{type:'next',lineup:base.lineup,awayLineup:base.awayLineup,serve:'ours'});
 d=detailEvent(d,{type:'rally',side:'theirs',kind:'kill',player:'b2'});
 const s=replayDetailed(d),a=rallySummary(s.timeline,1),b=rallySummary(s.timeline,2),all=rallySummary(s.timeline);
 assert.equal(a.ours.points,15);assert.equal(a.theirs.points,0);assert.equal(a.ours.stats.a2.tipKills,1);assert.equal(a.theirs.stats.b2.defenseErrors,1);
 assert.equal(b.theirs.points,1);assert.equal(b.theirs.stats.b2.attackKills,1);assert.equal(b.theirs.stats.b2.defenseErrors,undefined);
 assert.equal(all.ours.points,s.sides.ours.points);assert.equal(all.theirs.stats.b2.errors,s.sides.theirs.stats.b2.errors);
 assert.equal(a.ours.serve,14);assert.equal(a.ours.receiveWon,1);
});

test('Разведка разделяет ошибки игроков, зоны и неизвестные данные, учитывает текущую шестёрку',()=>{
 let d=detailEvent(base,{type:'rally',side:'ours',kind:'tip',player:'a2',placement:4,secondary:{kind:'defenseError',player:'b3'}});
 d=detailEvent(d,{type:'rally',side:'ours',kind:'ace',player:'a1',placement:6});
 d=detailEvent(d,{type:'rally',side:'ours',kind:'receiveError',player:'b2',placement:6});
 d=detailEvent(d,{type:'rally',side:'ours',kind:'defenseError',player:'b3'});
 d=detailEvent(d,{type:'sub',side:'theirs',out:'b3',in:'b6'});
 d=detailEvent(d,{type:'rally',side:'theirs',kind:'kill',player:'b1',placement:2,secondary:{kind:'defenseError',player:'a2'}});
 const s=replayDetailed(d),a=scoutSummary(s.timeline,'theirs',{active:s.awayLineup});
 assert.equal(a.total,4);assert.equal(a.knownPlayers,3);assert.equal(a.knownZones,3);assert.equal(a.zones[5],2);
 assert.equal(a.ranked[0].id,'b2');assert.equal(a.ranked[0].serve,1);assert.equal(a.former[0].id,'b3');assert.equal(a.former[0].misses,2);
 assert.equal(a.rows.find(x=>x.id==='b6').misses,0);
 assert.equal(scoutSummary(s.timeline,'theirs',{kind:'tip',active:s.awayLineup}).total,1);
 const ours=scoutSummary(s.timeline,'ours',{active:s.lineup});assert.equal(ours.ranked[0].id,'a2');assert.equal(ours.ranked[0].attack,1);
 assert.equal(scoutSummary(replayDetailed(detailEvent(d,null)).timeline,'ours',{active:s.lineup}).total,0);
});
test('Разведка не приписывает ошибку игроку по позиции мяча, не считает незаписанный состав',()=>{
 let d=detailEvent({...base,awayPlayers:[],awayLineup:[]},{type:'rally',side:'ours',kind:'tip',player:'a2',placement:3});
 const s=replayDetailed(d),a=scoutSummary(s.timeline,'theirs',{active:[]});
 assert.equal(a.total,1);assert.equal(a.knownPlayers,0);assert.equal(a.knownZones,1);assert.equal(a.ranked.length,0);
});

test('Разведка использует реальные позиции после перехода и не переносит ошибки на сменившего игрока',()=>{
 let d=detailEvent(base,{type:'rally',side:'theirs',kind:'ace',player:'b0',secondary:{kind:'receiveError',player:'a3'},placement:4});
 d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});
 let s=replayDetailed(d),a=scoutSummary(s.timeline,'ours',{active:s.lineup,kind:'serve'});
 assert.equal(a.rows.find(x=>x.id==='a3').zone,3);assert.equal(a.rows.find(x=>x.id==='a3').misses,1);
 assert.equal(a.zones[3],1);assert.equal(a.zones[2],0);
});

test('Наблюдения успешных действий не меняют счёт, учитывают сторону приёма и выборку разведки',()=>{
 let d=detailEvent(base,{type:'rally',side:'ours',kind:'point'});
 d=detailEvent(d,{type:'observations',observations:[{side:'ours',kind:'serve',player:'a1'},{side:'ours',kind:'tip',player:'a2'},{side:'theirs',kind:'attack',player:'b2'}]});
 let s=replayDetailed(d);assert.equal(s.ours,1);assert.equal(d.events.length,1);
 assert.equal(scoutSummary(s.timeline,'ours',{kind:'serve',active:s.lineup}).rows.find(r=>r.id==='a1').success,1);
 assert.throws(()=>detailEvent(d,{type:'observations',observations:[{side:'theirs',kind:'serve',player:'b2'}]}),/Успешный приём/);
 assert.throws(()=>detailEvent(d,{type:'observations',observations:[{side:'ours',kind:'tip',player:'b2'}]}),/до розыгрыша/);
 d=detailEvent(d,{type:'rally',side:'ours',kind:'receiveError',player:'b2'});
 s=replayDetailed(d);const a=scoutSummary(s.timeline,'theirs',{active:s.awayLineup}).rows.find(r=>r.id==='b2');assert.equal(a.attempts,2);assert.equal(a.errorRate,.5);
 assert.throws(()=>detailEvent(d,{type:'observations',observations:[{side:'theirs',kind:'serve',player:'b2'}]}),/Успешный приём/);
 assert.equal(replayDetailed(detailEvent(d,null)).ours,1);
});

test('Редактирование старого розыгрыша сохраняет победителя, переходы, хронологию и последующие события',()=>{
 let d=detailEvent(base,{type:'rally',side:'ours',kind:'point'});d=detailEvent(d,{type:'timeout',side:'theirs'});d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});
 const before=replayDetailed(d),old=d.events[0].at;
 d=detailEvent(d,{type:'editRally',index:0,patch:{kind:'tip',player:'a2',placement:4,secondary:{kind:'defenseError',player:'b2'}}});
 const s=replayDetailed(d);assert.deepEqual(s.score,before.score);assert.deepEqual(s.lineup,before.lineup);assert.equal(d.events[0].at,old);assert.equal(d.events[1].type,'timeout');assert.equal(s.sides.ours.stats.a2.tipKills,1);assert.equal(s.sides.theirs.stats.b2.defenseErrors,1);
 assert.throws(()=>detailEvent(d,{type:'editRally',index:0,patch:{side:'theirs'}}),/не меняет/);
 assert.throws(()=>detailEvent(d,{type:'editRally',index:1,patch:{kind:'point'}}),/розыгрыш/);
 assert.throws(()=>detailEvent(d,{type:'editRally',index:0,patch:{kind:'ace',player:'a1'}}),/подающей/);
});

test('Зрительское табло публикует только счёт, цвета, партии и подачу; обновляется после отмены',()=>{
 const d=detailEvent(base,{type:'rally',side:'ours',kind:'tip',player:'a2',secondary:{kind:'defenseError',player:'b2'}});
 const a=spectatorSnapshot(d);assert.deepEqual(a.score,{ours:1,theirs:0});assert.equal(a.serve,'ours');assert.equal(a.status,'live');
 assert.equal(JSON.stringify(a).includes('a2'),false);assert.equal(Object.hasOwn(a,'events'),false);assert.equal(Object.hasOwn(a,'ourPlayers'),false);
 assert.equal(spectatorSnapshot(detailEvent(d,null)).score.ours,0);
});

test('Эмблемы: только ограниченные PNG data URL, старые матчи совместимы',()=>{
 const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
 assert.equal(validBoardLogos({ours:png,theirs:null}),true);assert.equal(validBoardLogos({ours:'https://example.org/logo.png',theirs:null}),false);assert.equal(validBoardLogos({ours:'data:image/svg+xml;base64,AAAA',theirs:null}),false);assert.equal(validBoardLogos({ours:png+'A'.repeat(120000),theirs:null}),false);
 const d={...base,boardLogos:{ours:png,theirs:null}};assert.equal(replayDetailed(d).ours,0);assert.equal(spectatorSnapshot(d).logos.ours,png);
 assert.throws(()=>replayDetailed({...base,boardLogos:{ours:'bad',theirs:null}}),/параметры/);
});

import {legalSubstitutions,liberoIds} from '../js/match-protocol.js';
import {projectMatch} from '../js/public-portal.js';
test('second libero can replace only active back-row player, legacy event still works',()=>{
 const p2={id:'a7',name:'Либеро 2',number:7},b={...base,ourPlayers:[...base.ourPlayers,p2],roster:[...base.roster,p2.id],libero2:p2.id};
 assert.deepEqual(liberoIds(b),['a6','a7']);let d=detailEvent(b,{type:'libero',for:'a4',player:'a7'});assert.equal(replayDetailed(d).liberoId,'a7');
 assert.throws(()=>detailEvent(d,{type:'libero',for:'a5',player:'a6'}),/один либеро/);d=detailEvent(d,{type:'libero',for:'a4',player:'a6'});assert.equal(replayDetailed(d).liberoId,'a6');assert.equal(replayDetailed(d).subs,0);
 assert.throws(()=>detailEvent(d,{type:'rally',side:'ours',kind:'kill',player:'a6'}));assert.throws(()=>replayDetailed({...b,lineup:['a7',...b.lineup.slice(1)]}));
 d=detailEvent(d,{type:'libero',for:null});assert.equal(replayDetailed(d).liberoId,null);assert.equal(replayDetailed(detailEvent(base,{type:'libero',for:'a4'})).liberoId,'a6');
});
test('custom substitution limit is respected by replay and available choices',()=>{
 const reserve={id:'a7',name:'Запасной',number:7};let d={...base,ourPlayers:[...base.ourPlayers,reserve],roster:[...base.roster,reserve.id],limits:{substitutions:8,timeouts:2}};
 for(let i=0;i<8;i++){const out=i%2?'a7':'a0',incoming=i%2?'a0':'a7';assert.ok(legalSubstitutions(d,replayDetailed(d),'ours',out).some(p=>p.id===incoming));d=detailEvent(d,{type:'sub',side:'ours',out,in:incoming});}
 assert.equal(replayDetailed(d).subs,8);assert.deepEqual(legalSubstitutions(d,replayDetailed(d),'ours','a0'),[]);
});
test('sanctions are private recorded decisions, not inferred scoring or public data',()=>{
 const d=detailEvent(base,{type:'sanction',side:'ours',category:'warning',player:'a1',note:'PRIVATE referee note'}),s=replayDetailed(d);
 assert.deepEqual(s.score,{ours:0,theirs:0});assert.equal(s.timeline[0].type,'sanction');assert.throws(()=>detailEvent(d,{type:'sanction',side:'ours',category:'warning',player:'b1',note:''}));assert.equal(JSON.stringify(projectMatch(d)).includes('PRIVATE'),false);assert.equal(replayDetailed(detailEvent(d,null)).timeline.length,0);
});

import {defaultRegulation,saveMatchRegulation,validMatchFormat} from '../js/match-rules.js';
test('Custom single set, win-by and cap preserve old match rules',()=>{const regulation={...defaultRegulation,name:'School cup',winBy:2,pointCap:5};let d={...base,bestOf:1,target:4,decider:15,regulation};assert.equal(validMatchFormat(d),true);assert.equal(validMatchFormat({...d,regulation:{...regulation,pointCap:3}}),false);for(const side of ['ours','theirs','ours','theirs','ours','theirs','ours','theirs','ours'])d=detailEvent(d,{type:'rally',side,kind:'point'});const s=replayDetailed(d);assert.equal(s.finished,true);assert.deepEqual(s.sets,[{ours:5,theirs:4}]);assert.equal(replayDetailed(base).finished,false);});
test('Persist real end changes, reminders, undo and optional libero interval',()=>{const regulation={...defaultRegulation,liberoInterval:'oneRally',ends:'betweenSetsDecider',deciderSwitchAt:3};let d={...base,regulation};d=detailEvent(d,{type:'libero',for:'a4',player:'a6'});assert.throws(()=>detailEvent(d,{type:'libero',for:null}),/розыгрыш/);d=detailEvent(d,{type:'libero',for:null,exception:'Судейское исключение'});assert.equal(replayDetailed(d).liberoFor,null);d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});for(let i=1;i<15;i++)d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});assert.equal(replayDetailed(d).changeDue,true);d=detailEvent(d,{type:'changeEnds'});assert.equal(replayDetailed(d).endsSwapped,true);assert.equal(replayDetailed(d).changeDue,false);assert.equal(replayDetailed(detailEvent(d,null)).changeDue,true);d=detailEvent(d,{type:'next',lineup:base.lineup,awayLineup:base.awayLineup,serve:'ours'});assert.equal(replayDetailed(d).endsSwapped,true);});
test('Saved user regulation is validated and stored independently of matches',async()=>{await db.clearAll();const input={bestOf:1,target:11,decider:15,substitutionMode:'simple',limits:{substitutions:3,timeouts:1},regulation:{...defaultRegulation,name:'Кубок школы',winBy:1}};const r=await saveMatchRegulation(input);assert.equal(r.regulation.name,'Кубок школы');assert.equal((await db.get('workRecords',r.id)).target,11);await assert.rejects(saveMatchRegulation(input),/существует/);await assert.rejects(saveMatchRegulation({...input,target:0}));});

test('LIVE: P3 author, P4 historical defender and P6 current are tied to the same player',()=>{
 const first=detailEvent(base,{type:'rally',side:'ours',kind:'kill',player:'a2',placement:2,ending:'error',secondary:{kind:'defenseError',player:'b3'}});
 let d=first;
 // Four side-outs for the visitors move the same opponent from P4 to P6.
 for(let i=0;i<4;i++){d=detailEvent(d,{type:'rally',side:'theirs',kind:'point'});if(i<3)d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});}
 const state=replayDetailed(d),historic=state.timeline.find(e=>e.type==='rally');
 assert.equal(rallyCandidates(base,historic.before.lineups,historic.before.serve,'ours','kill').find(x=>x.zone===3).id,'a2');
 assert.equal(historic.before.lineups.theirs[3],'b3');
 assert.equal(state.awayLineup[5],'b3');
 const scout=scoutSummary(state.timeline,'theirs',{active:state.awayLineup,kind:'attack'});
 assert.deepEqual(scout.ranked.map(({id,zone,misses})=>({id,zone,misses})),[{id:'b3',zone:6,misses:1}]);
 assert.equal(scout.zones[1],1);assert.equal(scout.zones[5],0); // ball direction is separate
 d=detailEvent(d,{type:'sub',side:'theirs',out:'b3',in:'b6'});
 const substitute=replayDetailed(d),after=scoutSummary(substitute.timeline,'theirs',{active:substitute.awayLineup,kind:'attack'});
 assert.equal(after.rows.find(x=>x.zone===6).id,'b6');
 assert.equal(after.rows.find(x=>x.zone===6).misses,0);
 assert.equal(after.former.find(x=>x.id==='b3').misses,1);
 const corrected=detailEvent(d,{type:'editRally',index:0,patch:{secondary:{kind:'defenseError',player:'b3'}}});
 assert.deepEqual(replayDetailed(corrected).score,substitute.score);
});

test('MVP лидеры обеих команд считаются только по личным очкам; при равенстве нужен выбор',()=>{
 let d={...base,bestOf:1,target:5,firstServe:'ours',regulation:legacyRegulation};
 const add=(side,kind,player,extra={})=>{d=detailEvent(d,{type:'rally',side,kind,player,...extra});};
 add('ours','kill','a1',{assist:'a0'});add('theirs','kill','b2');add('ours','kill','a2',{assist:'a0'});
 add('theirs','kill','b2');add('ours','point',null);add('ours','receiveError','b1');add('ours','point',null);
 const state=replayDetailed(d),options=matchMvpOptions(d,state);
 assert.equal(state.finished,true);
 assert.equal(options.ours.suggested,null);assert.equal(options.ours.tied,true);
 assert.equal(options.ours.players.find(p=>p.id==='a0').points,0);
 assert.equal(options.ours.players.some(p=>p.id==='a6'),false);
 assert.equal(options.theirs.suggested,'b2');assert.equal(options.theirs.players[0].points,2);
 assert.deepEqual(confirmedMatchMvp(d,state,{ours:{playerId:'a0'},theirs:{playerId:'b3'}}),{ours:{playerId:'a0'},theirs:{playerId:'b3'}});
 assert.throws(()=>confirmedMatchMvp(d,state,{ours:{playerId:'a6'},theirs:null}),/сыграть/);
 assert.throws(()=>confirmedMatchMvp(d,state,{ours:null,theirs:{number:4}}),/номер/);
 assert.throws(()=>confirmedMatchMvp(d,state,{ours:null}),/обеих/);
 assert.throws(()=>confirmedMatchMvp(d,replayDetailed(detailEvent(d,null)),{ours:null,theirs:null}),/обеих/);
});

test('MVP при счёте без авторов не предлагается; соперника без заявки можно указать по номеру',()=>{
 let d={...base,awayPlayers:[],awayLineup:[],bestOf:1,target:2,regulation:legacyRegulation};
 for(let i=0;i<2;i++)d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});
 const state=replayDetailed(d),options=matchMvpOptions(d,state);
 assert.equal(options.ours.suggested,null);assert.equal(options.ours.tied,false);
 assert.deepEqual(options.theirs,{players:[],tied:false,suggested:null});
 assert.deepEqual(confirmedMatchMvp(d,state,{ours:null,theirs:{number:0}}),{ours:null,theirs:{number:0}});
 for(const number of [100,1.5,'7'])assert.throws(()=>confirmedMatchMvp(d,state,{ours:null,theirs:{number}}),/номер/);
 assert.deepEqual(spectatorSnapshot({...d,mvp:{ours:null,theirs:{number:7}}}),spectatorSnapshot(d));
});


test('pressure follows the actual next point, cap, deciding target and undo',()=>{
 const custom={...base,bestOf:1,target:3,decider:3,regulation:legacyRegulation};
 let draft=custom;
 for(const side of ['ours','theirs','ours'])draft=detailEvent(draft,{type:'rally',side,kind:'point'});
 const before=replayDetailed(draft);
 assert.deepEqual(matchPressure(draft,before).matchPoint,['ours']);
 assert.equal(replayDetailed(detailEvent(draft,{type:'rally',side:'ours',kind:'point'})).finished,true);
 const undone=detailEvent(draft,null);
 assert.deepEqual(matchPressure(undone,replayDetailed(undone)).matchPoint,[]);
 const state=(ours,theirs,sets=[])=>({score:{ours,theirs},sets});
 assert.deepEqual(matchPressure({...base,regulation:{...legacyRegulation,winBy:3}},state(14,13)).setPoint,[]);
 assert.equal(matchPressure(base,state(13,13)).closeFinish,true);
 assert.equal(matchPressure(base,state(14,9)).closeFinish,false);
 const capped={...base,regulation:{...legacyRegulation,pointCap:16}};
 assert.deepEqual(matchPressure(capped,state(15,15)).setPoint,['ours','theirs']);
 const mixed=matchPressure(capped,state(15,15,[{ours:15,theirs:12}]));
 assert.deepEqual(mixed.setPoint,['ours','theirs']);assert.deepEqual(mixed.matchPoint,['ours']);
 const fifth={...base,bestOf:5,target:25,decider:15};
 const deciding=matchPressure(fifth,state(14,13,[{ours:25,theirs:20},{ours:10,theirs:25},{ours:25,theirs:21},{ours:21,theirs:25}]));
 assert.equal(deciding.target,15);assert.equal(deciding.decider,true);
 assert.deepEqual(deciding.matchPoint,['ours']);
 assert.equal(matchPressure(fifth,{...state(15,13),setEnded:true}),null);
});
