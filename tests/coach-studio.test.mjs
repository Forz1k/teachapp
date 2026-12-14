import test from 'node:test';
import assert from 'node:assert/strict';
import {filterPlayers,timeline,moveExercise,season} from '../js/coach-studio.js';

test('Roster search and sorting preserve source order and missing numbers',()=>{
  const roster=[{name:'Яна',position:'s'},{name:'Алёна',number:8,position:'l'}];
  assert.deepEqual(filterPlayers(roster,'','', 'number'),[roster[1],roster[0]]);
  assert.equal(roster[0].name,'Яна');
  assert.deepEqual(filterPlayers(roster,' ЯН ','s','name'),[roster[0]]);
  assert.deepEqual(filterPlayers(roster,'8','s',''),[]);
});
test('September starts the training year',()=>{
  assert.equal(season('2025-08-31'),'2024/2025');
  assert.equal(season('2025-09-01'),'2025/2026');
});
test('An unknown duration does not invent offsets',()=>{
  assert.deepEqual(timeline([{minutes:5},{minutes:null},{minutes:4}]),{
    total:null,blocks:[{start:0,end:5},{start:5,end:null},{start:null,end:null}]
  });
});
test('Movement respects both ends and keeps exercise data',()=>{
  const a={minutes:7,name:'A'},b={minutes:4,name:'B'},items=[a,b];
  assert.equal(moveExercise(items,0,-1),false);
  assert.equal(moveExercise(items,1,1),false);
  assert.equal(moveExercise(items,1,-1),true);
  assert.deepEqual(items,[b,a]);
  assert.equal(timeline(items).total,11);
});
