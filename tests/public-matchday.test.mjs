import test from 'node:test';
import assert from 'node:assert/strict';
import {homeEdition,homeMoment} from '../js/public-matchday.js';
import {readPortal,buildPortal,projectMatch,MATCHDAY_CANDIDATE} from '../js/public-portal.js';

import {detailEvent} from '../js/match-protocol.js';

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

test('New candidate markers require matching live score, strict fields, and a consistent comeback phase',()=>{
 const read=(spotlight,match=game)=>readPortal({schema:1,team:'Наши',updatedAt:now,match:{...match,spotlight}}).match;
 const setPoint={kind:'setPoint',set:3,at:'14:12',ours:true};
 assert.equal(homeMoment(read(setPoint),'Наши').title,'Сетбол');
 assert.equal(read({...setPoint,ours:1}).spotlight,undefined);
 assert.equal(read({...setPoint,theirs:false}).spotlight,undefined);
 assert.equal(read({...setPoint,id:'private'}).spotlight,undefined);
 const comeback={kind:'comeback',set:3,at:'14:12',side:'ours',phase:'ahead',deficit:5,from:11};
 const next={...game,score:{ours:15,theirs:12}};
 assert.equal(homeMoment(read(comeback),'Наши').title,'Камбэк');
 assert.equal(homeMoment(read(comeback),'Наши').key,homeMoment(read({...comeback,at:'15:12'},next),'Наши').key);
 for(const invalid of [{phase:'level'},{from:26},{deficit:2},{side:'theirs'},{name:'private'},{at:'13:12'}]){
  assert.equal(read({...comeback,...invalid}).spotlight,undefined);
 }
 assert.equal(read(comeback,{...game,status:'break'}).spotlight,undefined);
 const tight={kind:'tight',set:3,at:'14:12'};
 assert.equal(homeMoment(read(tight),'Наши').title,'Напряжённая концовка');
 assert.equal(read({...tight,at:'17:12'},{...game,score:{ours:17,theirs:12}}).spotlight,undefined);
});

test('Regulation and complete recorded rallies produce candidate spotlights; production and hidden events do not',()=>{
 const roster=Array.from({length:6},(_,i)=>({id:'private_'+i,name:'Скрытый игрок '+i,number:i+1}));
 const lineup=roster.map(x=>x.id);
 let d={mode:'dual',teamName:'Наши',opponent:'Гости',competition:'',venue:'',startedAt:new Date(now).toISOString(),ourPlayers:roster,
  awayPlayers:[],roster:lineup,lineup,awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'theirs',events:[]};
 const point=side=>{d=detailEvent(d,{type:'rally',kind:'point',side});};
 const opt={matchdayCapability:MATCHDAY_CANDIDATE};
 for(let i=0;i<5;i++)point('theirs');
 for(let i=0;i<6;i++)point('ours');
 const raw=projectMatch(d,opt);
 assert.deepEqual(raw.spotlight,{kind:'comeback',set:1,at:'6:5',side:'ours',phase:'ahead',deficit:5,from:5});
 assert.doesNotMatch(JSON.stringify(raw),/private_|Скрытый игрок/);
 assert.equal(projectMatch(d,{...opt,events:false}).spotlight,undefined);
 assert.equal(projectMatch(d).spotlight,undefined);
 assert.equal(buildPortal('Наши',[],raw,[],now).match.spotlight,undefined);
 for(let i=6;i<14;i++)point('ours');
 assert.equal(projectMatch(d,opt).spotlight.kind,'setPoint');
 d=detailEvent(d,null);
 assert.equal(projectMatch(d,opt).spotlight,undefined);
});

test('Club day and scheduled hour ignore the viewer time zone', async()=>{
 const {portalState,scheduleSections}=await import('../js/public-portal.js');
 const format=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Yekaterinburg',year:'numeric',month:'2-digit',day:'2-digit'});
 const dayOf=t=>format.format(t),night=Date.parse('2026-12-19T20:00:00Z');
 const passed={id:'dec19',startAt:Date.parse('2026-12-19T19:00:00Z')};
 const today={id:'dec20',startAt:Date.parse('2026-12-19T22:00:00Z')};
 const p={schedule:[passed,today],archive:[]};
 assert.deepEqual(scheduleSections(p,night,dayOf),{today:[passed,today],future:[],past:[]});
 assert.equal(portalState(p,night,{dayOf}).next.id,'dec20');
 assert.equal(homeEdition({next:today},night,dayOf),'matchday');
 const yesterday={...game,id:'match_yesterday',startedAt:Date.parse('2026-12-19T18:00:00Z'),status:'finished'};
 assert.equal(homeEdition({match:yesterday},night,dayOf),'club');
});
