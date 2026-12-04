import test from 'node:test';
import assert from 'node:assert/strict';
import {homeEdition,homeMoment} from '../js/public-matchday.js';
import {readPortal,buildPortal,MATCHDAY_CANDIDATE} from '../js/public-portal.js';

const now=new Date(2026,11,5,12).getTime();
const game={id:'match_42',opponent:'Гости',startedAt:now,status:'live',score:{ours:14,theirs:12},setsWon:{ours:1,theirs:1},serve:'ours',set:3,sets:[{ours:25,theirs:18},{ours:18,theirs:25}]};

test('The home edition changes at local midnight without a new publication',()=>{
 const tomorrow=new Date(2026,11,6,0).getTime();
 assert.equal(homeEdition({match:game},now),'live');
 assert.equal(homeEdition({next:{startAt:tomorrow}},now),'club');
 assert.equal(homeEdition({next:{startAt:tomorrow}},tomorrow),'matchday');
 const final={...game,status:'finished'};
 assert.equal(homeEdition({match:final},now),'final');
 assert.equal(homeEdition({match:final},tomorrow),'club');
 assert.equal(homeEdition({preMatch:{state:'toss'}},now),'matchday');
});

test('Official moments require an applicable publication; public votes cannot announce MVP',()=>{
 const read=(match)=>readPortal({schema:1,team:'Команда',updatedAt:now,match}).match;
 assert.equal(homeMoment(read(game),'Команда'),null);
 const point={kind:'point',set:3,at:'14:12',ours:true};
 assert.equal(homeMoment(read({...game,spotlight:point}),'Команда').title,'Матчбол');
 assert.equal(homeMoment(read({...game,score:{ours:14,theirs:13},spotlight:point}),'Команда'),null);
 assert.equal(homeMoment(read({...game,spotlight:{kind:'mvp',ours:7}}),'Команда'),null);
 const mvp={...game,status:'finished',spotlight:{kind:'mvp',ours:7,theirs:0}};
 assert.equal(homeMoment(read(mvp),'Команда').detail,'Команда · №7 / Гости · №0');
 assert.equal(homeMoment(read({...mvp,spotlight:{...mvp.spotlight,name:'закрыто'}}),'Команда'),null);
 assert.equal(buildPortal('Команда',[],mvp,[],now).match.spotlight,undefined);
 assert.deepEqual(buildPortal('Команда',[],mvp,[],now,{matchdayCapability:MATCHDAY_CANDIDATE}).match.spotlight,mvp.spotlight);
 const fifth={...game,set:5,setsWon:{ours:2,theirs:2},sets:[...game.sets,...game.sets]};
 assert.equal(homeMoment(read(fifth),'Команда').title,'Решающая партия');
 assert.equal(homeMoment(read({...fifth,sets:[]}),'Команда'),null);
});
