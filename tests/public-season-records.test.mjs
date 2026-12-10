import test from 'node:test';
import assert from 'node:assert/strict';
import {seasonRecords} from '../js/public-archive.js';
const row=(id,date,ours,theirs)=>({id,opponent:'Гости',startedAt:Date.parse(date),sets:[{ours,theirs}],setsWon:{ours:Number(ours>theirs),theirs:Number(theirs>ours)}});
test('season records deduplicate pages and respect September boundary, rates and partial coverage',()=>{
 const win=row('a','2026-09-01',25,20),loss=row('b','2026-10-15',13,25),old=row('c','2026-08-31',25,19);
 const [s,p]=seasonRecords([win,win,old,loss,row('test_drill','2026-10-12',25,1),row('rehearsal_demo','2026-10-14',25,0)]);assert.equal(s.year,2026);assert.equal(p.year,2025);assert.equal(s.played,2);assert.equal(s.wins,1);assert.equal(s.losses,1);assert.equal(s.setsWon,1);assert.equal(s.bestSet.lead,5);assert.deepEqual(s.months.map(m=>m.wins),[1,0]);
 assert.deepEqual(seasonRecords([]),[]);
});
import {playoffOutlook} from '../js/public-fan.js';
test('manual groups and exhibition teams never receive invented qualification scenarios',()=>{
 const t={system:'groups',format:'volleyball',rows:[{name:'Дом',own:true,group:1,points:5,place:0}],games:[]};
 assert.match(playoffOutlook(t,'Дом'),/вне зачёта/);
 t.rows[0].place=1;t.manual=true;assert.match(playoffOutlook(t,'Дом'),/нужны/);
 delete t.manual;t.games=[{group:1,a:'Дом',b:'Б',status:'scheduled'},{group:0,a:'?',b:'?',status:'waiting'}];assert.match(playoffOutlook(t,'Дом'),/8 очк/);
 t.games[1].a='Дом';assert.match(playoffOutlook(t,'Дом'),/включена/);
});