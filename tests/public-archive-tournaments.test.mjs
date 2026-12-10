import test from 'node:test';
import assert from 'node:assert/strict';
import {archiveKey} from '../js/public-archive.js';
import {archiveTournamentIndex,archiveTournamentLink,tournamentArchiveView} from '../tools/candidates/public-archive-tournaments.js';

const when=Date.UTC(2026,11,10),tournament={id:'winter_cup',name:'Зимний кубок'};
const match=(id,startedAt=when)=>({id,opponent:'Школа',startedAt,setsWon:{ours:1,theirs:0},
 sets:[{ours:25,theirs:23}],competition:'Закрытая пометка',roster:['PRIVATE']});
const publish=(row,entry=tournament)=>archiveTournamentLink(row,entry,{confirmed:true});
const data=links=>archiveTournamentIndex({version:1,links});

test('association is explicit and emits only exact public archive key and public tournament identity',()=>{
 assert.throws(()=>archiveTournamentLink(match('a'),tournament),/Подтвердите/);
 assert.throws(()=>publish(match('test_1')),/Тестовый/);
 assert.throws(()=>publish(match('a'),{...tournament,coachId:'PRIVATE'}),/Некорректный/);
 const row=match('a');
 assert.deepEqual(publish(row),{resultKey:archiveKey(row),tournament});
 assert.doesNotMatch(JSON.stringify(publish(row)),/PRIVATE|Закрытая|Школа/);
});
test('same date and opponent do not join other results, and corrected date cannot reuse stale metadata',()=>{
 const a=match('a'),b=match('b'),moved=match('a',when+86400000);
 const links=data([publish(a)]);
 assert.deepEqual(tournamentArchiveView([a,b,moved],links,{tournament:tournament.id}).matches,[{row:a,tournament}]);
 assert.deepEqual(tournamentArchiveView([b,moved],links).options,[]);
 assert.equal(tournamentArchiveView([{...b,archiveKey:archiveKey(a)}],links).matches[0].tournament,null);
});
test('same display name can identify two tournaments, duplicate or contradictory records fail closed',()=>{
 const a=match('a'),b=match('b'),other={id:'other_cup',name:tournament.name},one=publish(a),two=publish(b,other);
 assert.deepEqual(tournamentArchiveView([a,b],data([one,two])).options.map(x=>x.id),['other_cup','winter_cup']);
 assert.throws(()=>data([one,one]),/Неоднозначная/);
 assert.throws(()=>data([one,publish(b,{...tournament,name:'Другое название'})]),/Неоднозначное/);
 assert.throws(()=>data([{...one,private:true}]),/Неоднозначная/);
 assert.throws(()=>archiveTournamentIndex({version:2,links:[one]}),/Некорректный/);
});
