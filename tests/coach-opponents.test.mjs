import 'fake-indexeddb/auto';
import {saveTeam} from '../js/coach.js';
import {clearAll,put,getAll} from '../js/db.js';
import {makeBackup,restoreBackup} from '../js/store.js';
import {validateWorkRecord} from '../js/workbench.js';
import test from 'node:test';import assert from 'node:assert/strict';
import {opponentProfiles,trainingOverview,validateOpponentNote,preMatchDossier,parseOpponentRoster,validateOpponentRoster,savedOpponentRoster,loadSavedOpponentRoster,loadSavedOpponentRosters,saveOpponentProfile,saveOpponentHistoryLink,saveOpponentPlayerLink} from '../js/coach-opponents.js';
import {validMatchLimits,matchLimits} from '../js/match-protocol.js';
test('private opponent profiles are team scoped and group exact normalized names',()=>{
 const matches=[{teamId:'a',opponent:'Тест',date:'2026-02-01',sets:[{ours:25,theirs:20}]},{teamId:'a',opponent:' тест ',date:'2026-01-01',sets:[{ours:20,theirs:25}]},{teamId:'b',opponent:'Тест',date:'2026-02-01',sets:[{ours:25,theirs:10}]}];
 const notes=[{id:'n',kind:'opponentNote',teamId:'a',opponent:'Тест',notes:'Синтетика',updatedAt:'2026-02-01T00:00:00Z'}];
 validateOpponentNote(notes[0]);assert.throws(()=>validateOpponentNote({...notes[0],privateExtra:true}));
 const [r]=opponentProfiles('a',matches,notes);assert.equal(r.matches.length,2);assert.equal(r.wins,1);assert.equal(r.losses,1);assert.equal(r.note.notes,'Синтетика');
 assert.equal(opponentProfiles('b',matches,notes)[0].note,null);
});
test('training overview does not turn missing effort into zero',()=>{
 const v={players:[{id:'p',name:'Тест'}],trainings:[{date:'2026-01-01',title:'Тест',held:true,roster:['p'],attendance:{p:'present'}}]};
 const r=trainingOverview(v,{today:'2026-01-02'});assert.equal(r.players[0].load.total,null);assert.equal(r.players[0].load.unknown,1);
});
test('custom match limits are bounded and legacy defaults remain intact',()=>{
 assert.deepEqual(matchLimits({}),{substitutions:6,timeouts:2});assert.equal(validMatchLimits({substitutions:0,timeouts:0}),true);assert.equal(validMatchLimits({substitutions:21,timeouts:2}),false);assert.equal(validMatchLimits({substitutions:6,timeouts:1.5}),false);
});

test('Pre-match dossier uses exact team/opponent, bounded past history and actual load, not future or foreign data',()=>{
 const teamId='a',player={id:'p',teamId,name:'P',archived:false,restrictions:[{activityId:'jump',dateFrom:'2026-02-02',dateTo:'2026-02-04',type:'avoid'}]},m={teamId,opponent:'Тест',date:'2026-02-01',sets:[{ours:25,theirs:20}]};
 const view={matches:[m,{...m,date:'2026-02-02'},{...m,teamId:'b'},{...m,opponent:'Тест 2'}],players:[player,{...player,id:'x',teamId:'b'},{...player,id:'arch',archived:true}],trainings:[{teamId,date:'2026-02-01',title:'A',held:true,roster:['p'],attendance:{p:'present'},effort:{p:{minutes:30,rpe:5}}},{teamId,date:'2026-02-01',title:'B',held:true,roster:['p'],attendance:{p:'limited'}},{teamId,date:'2026-02-02',title:'future',held:true,roster:['p'],attendance:{p:'present'}}],tests:[]};
 const before=structuredClone(view),notes=[{teamId:'b',opponent:'Тест',notes:'Foreign',updatedAt:'2026-02-01T00:00:00Z'},{teamId,opponent:' тест ',notes:'Private',updatedAt:'2026-02-01T00:00:00Z'}];
 const a=preMatchDossier(teamId,view,{opponent:' тест ',date:'2026-02-02',today:'2026-02-02',notes});
 assert.equal(a.history.length,1);assert.equal(a.totals.wins,1);assert.equal(a.totals.detailed,0);assert.equal(a.totals.rallies,0);assert.equal(a.note.notes,'Private');
 assert.equal(a.roster.length,1);assert.equal(a.roster[0].restrictions.length,1);assert.equal(a.roster[0].load.total,150);assert.equal(a.roster[0].load.unknown,1);
 assert.equal(a.roster[0].attendance.present,1);assert.deepEqual(view,before);
 assert.equal(preMatchDossier(teamId,view,{opponent:'New',date:'2026-02-10',today:'2026-02-02'}).history.length,0);
 assert.throws(()=>preMatchDossier(teamId,view,{opponent:'Test',date:'2026-02-30'}));
});

test('private roster validates real jersey numbers, optional names, and exact records',()=>{
 const rows=parseOpponentRoster(' 07 Иванова  \n12\n#0; Петрова\n99, Сидорова\r\n');
 assert.deepEqual(rows,[{number:7,name:'Иванова'},{number:12,name:''},{number:0,name:'Петрова'},{number:99,name:'Сидорова'}]);
 assert.deepEqual(parseOpponentRoster(''),[]);
 for(const s of ['7 А\n07 Б','100','-1','7А','8.5','14 Имя\u0000','05 '+ 'А'.repeat(101),Array.from({length:31},(_,i)=>String(i)).join('\n')])assert.throws(()=>parseOpponentRoster(s),/Проверьте состав/);
 assert.throws(()=>validateOpponentRoster([{number:7,name:'А',id:'internal'}]));
 assert.throws(()=>validateOpponentRoster([{number:'7',name:'А'}]));
 const old={id:'n',kind:'opponentNote',teamId:'a',opponent:'Команда',notes:'Тактика',updatedAt:'2026-02-01T00:00:00Z'};
 validateOpponentNote(old);validateOpponentNote({...old,roster:rows});
 assert.equal(savedOpponentRoster('a','Команда',[old]),null);
 const notes=[{...old,teamId:'b',opponent:'Команда',roster:[{number:1,name:'Не наша'}]},{...old,opponent:'Команда 2',roster:[{number:2,name:'Другая'}]},{...old,roster:rows}];
 const selected=savedOpponentRoster('a','  комАНДА   ',notes);
 assert.deepEqual(selected,rows);selected[0].number=55;assert.equal(rows[0].number,7);
});

test('private roster reuses existing opponent card and does not erase notes or change other teams',async()=>{
 await clearAll();
 const a=await saveTeam({name:'Родная'}),b=await saveTeam({name:'Другая'});
 const old={id:'legacy',kind:'opponentNote',teamId:a.id,opponent:'Гости',notes:'Старые заметки',updatedAt:'2026-02-01T00:00:00Z'};
 await put('workRecords',old);
 await saveOpponentProfile(b.id,'Гости',{roster:[{number:77,name:''}]});
 const roster=[{number:7,name:'Игрок'},{number:12,name:''}];
 const card=await saveOpponentProfile(a.id,'  гости ',{roster});
 assert.equal(card.id,old.id);assert.equal(card.notes,old.notes);validateWorkRecord(card);
 assert.deepEqual(await loadSavedOpponentRoster(a.id,'Гости'),roster);
 const query=await loadSavedOpponentRosters(a.id);
 assert.deepEqual(query,[{name:'Гости',roster}]);
 await saveOpponentProfile(a.id,'Гости',{notes:'Новые заметки'});
 const stored=(await getAll('workRecords')).find(x=>x.id===old.id);
 assert.deepEqual(stored.roster,roster);assert.equal(stored.notes,'Новые заметки');
 const backup=await makeBackup();await clearAll();await restoreBackup(backup);
 assert.deepEqual(await loadSavedOpponentRoster(a.id,'Гости'),roster);
 const restored=(await getAll('workRecords')).find(x=>x.id===old.id);
 assert.equal(restored.notes,'Новые заметки');
 await saveOpponentProfile(a.id,'Гости',{roster:[]});
 assert.deepEqual(await loadSavedOpponentRoster(a.id,'Гости'),[]);
 assert.deepEqual(await loadSavedOpponentRosters(a.id),[]);
 assert.deepEqual(await loadSavedOpponentRoster(b.id,'Гости'),[{number:77,name:''}]);
 await assert.rejects(saveOpponentProfile('foreign','Гости',{roster}),/недоступна/);
});

test('Dossier uses stable saved matches for explicit aliases, exclusions and all-history filter',()=>{
 const old={teamId:'a',opponent:'Старое название',date:'2026-02-01',sets:[{ours:25,theirs:20}]};
 const matches=[{...old,id:'linked'},...Array.from({length:12},(_,i)=>({...old,id:'ordinary_'+i,opponent:'Команда'})),
  {...old,id:'wrong',opponent:'Команда'},{...old,id:'future',date:'2026-02-03'},{...old,id:'foreign',teamId:'b'}];
 const card={teamId:'a',opponent:'Команда',updatedAt:'2026-02-02T00:00:00Z',historyLinks:[
  {matchId:'linked',include:true},{matchId:'wrong',include:false},{matchId:'future',include:true},{matchId:'foreign',include:true}]};
 const view={matches,players:[],trainings:[]},args={opponent:'Команда',date:'2026-02-03',today:'2026-02-03',notes:[card]};
 const a=preMatchDossier('a',view,{...args,limit:'all'});
 assert.equal(a.history.length,13);
 assert.equal(a.available,13);
 assert.equal(a.totals.wins,13);
 assert.equal(a.history.filter(x=>x.id==='linked').length,1);
 assert.ok(!a.history.some(x=>['wrong','future','foreign'].includes(x.id)));
 assert.equal(preMatchDossier('a',view,{...args,limit:3}).history.length,3);
 const conflict={...card,opponent:'Другая запись',historyLinks:[{matchId:'linked',include:true}]};
 assert.ok(!preMatchDossier('a',view,{...args,notes:[card,conflict],limit:'all'}).history.some(x=>x.id==='linked'));
 matches[0].opponent='Ещё одно название';
 assert.equal(opponentProfiles('a',matches,[card]).find(g=>g.name==='Команда').matches.filter(x=>x.id==='linked').length,1);
});

test('manual link merges only one private archive decision, rejects cross-team or duplicate assignment',async()=>{
 await clearAll();
 const a=await saveTeam({name:'Дома'}),b=await saveTeam({name:'Другая'});
 await put('coachMatches',{id:'m1',teamId:a.id,date:'2026-02-01',opponent:'Старое название',sets:[{ours:25,theirs:20}]});
 await saveOpponentProfile(a.id,'Гости',{roster:[{number:7,name:'Тест'}]});
 await saveOpponentProfile(a.id,'Гости',{notes:'Приватные заметки'});
 const linked=await saveOpponentHistoryLink(a.id,'Гости','m1',true);
 validateWorkRecord(linked);
 assert.deepEqual(linked.historyLinks,[{matchId:'m1',include:true}]);
 assert.equal(linked.notes,'Приватные заметки');
 await assert.rejects(saveOpponentHistoryLink(b.id,'Гости','m1',true),/не относится/);
 await assert.rejects(saveOpponentHistoryLink(a.id,'Другие гости','m1',true),/уже явно связана/);
 await saveOpponentProfile(a.id,'Гости',{notes:'Заметки изменились'});
 assert.deepEqual((await getAll('workRecords'))[0].historyLinks,linked.historyLinks);
 assert.deepEqual((await saveOpponentHistoryLink(a.id,'Гости','m1',null)).historyLinks,[]);
});

test('opponent identity links use exact match/player pairs, not duplicate jersey numbers',async()=>{
 await clearAll();
 const team=await saveTeam({name:'Дома'}),foreign=await saveTeam({name:'Другая'});
 const first={id:'a',name:'Один',number:7},sameNumber={id:'b',name:'Другой',number:7};
 const fixture=(id,teamId,awayPlayers)=>({id,teamId,date:'2026-02-01',opponent:'Гости',sets:[{ours:25,theirs:20}],detail:{awayPlayers}});
 await put('coachMatches',fixture('m1',team.id,[first,{id:'spare',name:'Запасной',number:8}]));
 await put('coachMatches',fixture('m2',team.id,[sameNumber]));
 await put('coachMatches',fixture('foreign',foreign.id,[sameNumber]));
 const firstLink=await saveOpponentPlayerLink(team.id,'Гости',{matchId:'m1',playerId:'a',label:'Подтверждённый игрок'});
 const [identity]=firstLink.playerIdentities;
 assert.equal(identity.refs.length,1);
 await assert.rejects(saveOpponentPlayerLink(team.id,'Гости',{matchId:'m1',playerId:'spare',identityId:identity.id}),/из одной встречи/);
 await assert.rejects(saveOpponentPlayerLink(team.id,'Гости',{matchId:'foreign',playerId:'b',identityId:identity.id}),/связанной архивной/);
 await assert.rejects(saveOpponentPlayerLink(team.id,'Гости',{matchId:'m2',playerId:'a',identityId:identity.id}),/связанной архивной/);
 const confirmed=await saveOpponentPlayerLink(team.id,'Гости',{matchId:'m2',playerId:'b',identityId:identity.id});
 validateWorkRecord(confirmed);
 assert.deepEqual(confirmed.playerIdentities[0].refs,[{matchId:'m1',playerId:'a'},{matchId:'m2',playerId:'b'}]);
 const removed=await saveOpponentPlayerLink(team.id,'Гости',{matchId:'m2',playerId:'b',remove:true});
 assert.deepEqual(removed.playerIdentities[0].refs,[{matchId:'m1',playerId:'a'}]);
});
