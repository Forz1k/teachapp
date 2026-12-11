import test from 'node:test';
import assert from 'node:assert/strict';
import {planPublishedGroupImport} from '../js/public-tournament-edit.js';
const raw={name:'Лига',manual:true,system:'groups',format:'volleyball',games:[],rows:[
 {group:2,name:'мы',own:true,place:2,points:12,played:0,won:0,lost:0,draw:0},
 {group:2,name:'гости',place:1,points:18,played:0,won:0,lost:0,draw:0},
 {group:2,name:'вне зачёта',place:0,points:6,played:0,won:0,lost:0,draw:0},
]};
const packet={schema:1,tournament:'Лига',rows:[{group:2,name:'мы',points:2},{group:2,name:'гости',points:4},{group:2,name:'вне зачёта',points:0}],games:[{group:2,a:'мы',b:'гости',score:'3:2'},{group:2,a:'гости',b:'вне зачёта',score:'3:0'}]};
test('import reconciles already partly counted standings, preserves participants and is idempotent',()=>{
 const plan=planPublishedGroupImport(raw,packet);
 assert.equal(plan.newGames,2);
 assert.deepEqual(plan.tournament.rows.map(r=>[r.points,r.place,r.played,r.won,r.lost,!!r.own]),[[2,2,1,1,0,true],[4,1,2,1,1,false],[0,0,1,0,1,false]]);
 assert.equal(raw.rows[0].points,12);
 const repeat=planPublishedGroupImport(plan.tournament,packet);
 assert.equal(repeat.newGames,0);assert.deepEqual(repeat.changes,[]);assert.deepEqual(repeat.tournament,plan.tournament);
});
test('import refuses unknown teams, duplicate or wrong scores, and conflicts with existing games',()=>{
 const mutate=(part,edit,match)=>{const a=structuredClone(packet);edit(a[part]);assert.throws(()=>planPublishedGroupImport(raw,a),match);};
 mutate('games',g=>g.push({group:2,a:'гости',b:'мы',score:'2:3'}),/повтор/);
 mutate('games',g=>{g[0].score='2:0';},/неверный счёт/);
 mutate('games',g=>{g[0].a='неизвестно';},/неизвестная команда/);
 mutate('rows',r=>{r[0].points=99;},/Очки не сходятся/);
 const confirmed=planPublishedGroupImport(raw,packet).tournament;
 const conflicting=structuredClone(packet);conflicting.games[0].score='3:1';
 assert.throws(()=>planPublishedGroupImport(confirmed,conflicting),/уже опубликованный результат/);
});
