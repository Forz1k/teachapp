import test from 'node:test';
import assert from 'node:assert/strict';
import {makeTournament,standings} from '../js/tournaments.js';
import {tournamentProjection} from '../js/public-media-drafts.js';
import {tournamentView} from '../js/public-fan.js';

test('ручной турнир сохраняет очки вне зачёта и выделяет выбранную команду',()=>{
 const t=makeTournament({name:'ШВЛ',manual:true,entries:[
  {name:'Гости',group:1,points:21},{name:'Гимназия',group:1,points:15},{name:'Школа',group:2,points:10}
 ]});
 t.teams[0].exhibition=true;
 t.teams[1].own=true;
 const [first,guest]=standings(t);
 assert.equal(first.name,'Гимназия');
 assert.equal(first.place,1);
 assert.equal(guest.place,0);
 assert.equal(guest.points,21);
 const rows=tournamentView(tournamentProjection(t)).groups[0].rows;
 assert.equal(rows[0].own,true);
 assert.equal(rows[1].name,'Гости');
});
