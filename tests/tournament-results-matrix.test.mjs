import test from 'node:test';
import assert from 'node:assert/strict';
import {applyManualResult,applyManualGroups,editTournamentNames,makeTournament,standings} from '../js/tournaments.js';
import {readMediaWire,planMediaTournament} from '../js/public-media.js';
import {tournamentProjection} from '../js/public-media-drafts.js';
import {clubTournamentGroups,tournamentCrossTable} from '../js/public-fan.js';

const manual=()=>makeTournament({name:'ШВЛ',manual:true,entries:[
 {name:'А1',group:1,points:8},{name:'А2',group:1,points:0},
 {name:'26',group:2,points:15},{name:'94',group:2,points:15},{name:'73',group:2,points:21}
]});
test('manual official scores mirror sides, update without duplicates and preserve points and places',()=>{
 const t=manual(),[other,,own,rival]=t.teams,n=applyManualResult(t,own.id,rival.id,{a:3,b:1});
 assert.deepEqual(standings(n),standings(t));
 assert.throws(()=>applyManualResult(t,own.id,other.id,{a:3,b:1}),/группы/);
 assert.throws(()=>applyManualResult(t,own.id,rival.id,{a:3,b:3}),/итог/);
 const m=applyManualResult(n,rival.id,own.id,{a:3,b:2});
 assert.equal(m.manualResults.length,1);
 assert.throws(()=>applyManualGroups(m,[1,1,1,2,2]),/результаты/);
 const renamed=editTournamentNames(m,{name:m.name,names:['А1','А2','Гимназия 26','94','73']});
 const p=tournamentProjection(renamed),groups=clubTournamentGroups(p,' гимназия   26 ');
 assert.deepEqual(groups.map(g=>g.group),[2,1]);
 assert.equal(groups[0].own,true);
 const matrix=tournamentCrossTable(p,groups[0]);
 assert.deepEqual(matrix.rows.find(x=>x.own).cells[groups[0].rows.findIndex(x=>x.name==='94')],{kind:'loss',score:'2:3',difference:-1});
 assert.equal(matrix.rows.find(x=>x.name==='73').cells.every(x=>!x.score),true);
 assert.equal(tournamentProjection(applyManualResult(m,rival.id,own.id,null)).games.length,0);
});
test('wire rejects invented pair, duplicates and non-final manual matches',()=>{
 const t=manual(),[,,a,b]=t.teams,n=applyManualResult(t,a.id,b.id,{a:3,b:0});
 const media=planMediaTournament({schema:1},tournamentProjection(n)).next;
 assert.equal(readMediaWire(media).tournament.games.length,1);
 const g=media.tournament.games[0];
 for(const invalid of [[{...g,b:'Не участник'}],[g,{...g,a:g.b,b:g.a,score:g.score.split(':').reverse().join(':')}],[{...g,status:'scheduled',score:undefined}],[{...g,score:'2:0'}]]){
  assert.throws(()=>readMediaWire({...media,tournament:{...media.tournament,games:invalid}}));
 }
});
test('explicit own team overrides name, conflicting finishes and pending scores not shown',()=>{
 const p=tournamentProjection(manual());p.rows.find(r=>r.name==='26').own=true;
 const [g]=clubTournamentGroups(p,'А1');
 const game={a:'26',b:'94',score:'3:2',group:2,status:'finished'};
 p.games=[game,{...game,a:'94',b:'26',score:'3:0'},{...game,b:'73',status:'scheduled'}];
 assert.equal(g.group,2);
 assert.equal(tournamentCrossTable(p,g).played,false);
 assert.equal(clubTournamentGroups(p,'А1').length,2);
});

import {editPublishedGroupScore,leagueMatchPoints} from '../js/public-tournament-edit.js';
test('official point awards, historical entry, correction and computed group places',()=>{
 assert.deepEqual([[3,0],[3,1],[3,2],[2,3],[1,3]].map(x=>leagueMatchPoints(...x)),[[3,0],[3,0],[2,1],[1,2],[0,3]]);
 const t=tournamentProjection(manual());const other=t.rows.filter(r=>r.group===1);
 const data={group:2,home:'26',away:'94'};
 const first=editPublishedGroupScore(t,{...data,score:{a:3,b:2}});
 const rows=(s,n)=>s.rows.find(r=>r.name===n);
 assert.equal(rows(first,'26').points,17);
 assert.equal(rows(first,'94').points,16);
 assert.equal(rows(first,'26').place,2);
 assert.equal(rows(first,'94').place,3);
 assert.deepEqual(first.rows.filter(r=>r.group===1),other);
 const reversed=editPublishedGroupScore(first,{group:2,home:'94',away:'26',score:{a:3,b:1}});
 assert.equal(rows(reversed,'26').points,15);
 assert.equal(rows(reversed,'94').points,18);
 assert.equal(reversed.games.length,1);
 const history=editPublishedGroupScore(t,{...data,score:{a:3,b:2},included:true});
 assert.equal(rows(history,'26').points,15);
 assert.equal(rows(history,'94').points,15);
 assert.equal(rows(history,'26').place,rows(history,'94').place);
 assert.equal(history.games[0].score,'3:2');
});
