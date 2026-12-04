import test from 'node:test';
import assert from 'node:assert/strict';
import {tournamentScenario,tournamentScenarioSource,tournamentPointAwards} from '../js/public-fan.js';

const row=(name,points,place=1,group=1)=>({name,points,place,group});
const game=(a,b,status='scheduled',group=1)=>({a,b,status,group,round:1});
const manual={system:'groups',format:'volleyball',manual:true,rows:[row('Наши',10),row('Другие',12,2),row('Демо',80,0),row('Другая группа',42,1,2)],games:[]};

test('Manual scenario keeps official table intact, excludes exhibition sides and shows a cutoff tie without declaring qualification',()=>{
 const original=structuredClone(manual);
 const out=tournamentScenario(manual,1,{additions:new Map([[0,2]]),qualifiers:1});
 assert.deepEqual(out.rows.map(({name,min,best,worst,qualification})=>[name,min,best,worst,qualification]),[
  ['Наши',12,1,2,'uncertain'],['Другие',12,1,2,'uncertain'],['Демо',80,null,null,null]
 ]);
 assert.deepEqual(manual,original);
 assert.equal(tournamentScenario(manual,1,{additions:new Map([[2,1]])}),null);
 assert.equal(tournamentScenario(manual,1,{additions:new Map([[0,NaN]])}),null);
 assert.equal(tournamentScenario(manual,1,{qualifiers:3}),null);
 assert.equal(tournamentScenario(manual,1).rows[0].qualification,null);
});

test('Published group fixtures bound unset outcomes; completed and playoff fixtures cannot be double-counted',()=>{
 const t={...manual,manual:false,games:[game('Наши','Другие'),game('Наши','Демо'),game('Наши','Другие','finished'),game('Наши','Другая группа','scheduled',0)]};
 const out=tournamentScenario(t,1,{awards:new Map([[0,'2:1']]),qualifiers:1});
 assert.equal(out.selected,1);assert.equal(out.unselected,1);
 assert.deepEqual(out.rows.map(({name,min,max,best,worst,qualification})=>[name,min,max,best,worst,qualification]),[
  ['Наши',12,15,1,2,'uncertain'],['Другие',13,13,1,2,'uncertain'],['Демо',80,83,null,null,null]
 ]);
 assert.equal(tournamentScenario(t,1,{awards:new Map([[2,'3:0']])}),null);
 assert.equal(tournamentScenario(t,1,{awards:new Map([[3,'3:0']])}),null);
 assert.equal(tournamentScenario(t,1,{awards:new Map([[0,'1:1']])}),null);
 assert.deepEqual(tournamentPointAwards('score'),['3:0','1:1','0:3']);
});

test('Unknown fixture participants and ambiguous normalized row labels fail closed',()=>{
 const t={...manual,manual:false,games:[game('Наши','Неизвестны','waiting')]};
 assert.equal(tournamentScenario(t,1).unresolved,1);
 assert.ok(tournamentScenario(t,1).rows.every(r=>r.best===null&&r.worst===null));
 assert.equal(tournamentScenarioSource({...t,rows:[...t.rows,row(' наши ',10)]},1),null);
 assert.equal(tournamentScenarioSource({...t,system:'knockout'},1),null);
});
