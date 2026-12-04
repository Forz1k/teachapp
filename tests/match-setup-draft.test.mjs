import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/coach.js';
import * as db from '../js/db.js';
import {todayIso} from '../js/model.js';
import {legacyRegulation} from '../js/match-rules.js';
import {readMatchSetup,writeMatchSetup,clearMatchSetup,setupToss,setupTossAction,readyMatchSetup} from '../js/match-setup-draft.js';

const fixture='fixture-1';
const fields=(lineup=[])=>({step:3,
 values:{date:todayIso(),opponent:'Команда гостей',competition:'',venue:'',best:'1',target:'',decider:'15',scheme:'5-1',substitutions:'simple',subLimit:'6',timeoutLimit:'2',ruleName:'Прежний регламент',winBy:'2',cap:'',interval:'manual',ends:'manual',switchAt:'8'},
 checked:[...lineup],lineup:[...lineup],awayRaw:'7 Игрок\n12 ',awayLineup:['7','','12'],libero:'',libero2:'',colors:{ours:'blue',theirs:'red'},logos:{ours:null,theirs:null}});
const randomByte=value=>({getRandomValues:buffer=>{assert.equal(buffer.length,1);buffer[0]=value;return buffer;}});
test('Uniform byte parity selects exactly 128 possibilities per team and a second draw does not touch randomness',()=>{
 const app=setupTossAction(setupToss(),{type:'mode',mode:'app'});
 const winners={ours:0,theirs:0};
 for(let i=0;i<256;i++){
  const t=setupTossAction(app,{type:'draw'},{random:randomByte(i)});winners[t.winner]++;
  assert.deepEqual(setupTossAction(t,{type:'draw'},{random:{getRandomValues(){throw new Error('Second draw attempted');}}}),t);
 }
 assert.deepEqual(winners,{ours:128,theirs:128});
 assert.throws(()=>setupTossAction(app,{type:'draw'},{random:{getRandomValues(){throw Error('No secure random');}}}),/secure random/);
});
test('Winner chooses serve or field, then opponent decides the remaining item; external toss records both manually',()=>{
 const app=setupTossAction(setupToss(),{type:'mode',mode:'app'});
 const guest=setupTossAction(app,{type:'draw'},{random:randomByte(1)});
 const choose=(t,choice)=>setupTossAction(t,{type:'choice',choice});
 const field=(t,side)=>setupTossAction(t,{type:'field',side});
 const serve=(t,side)=>setupTossAction(t,{type:'serve',side});
 assert.throws(()=>setupTossAction(guest,{type:'mode',mode:'manual'}),/состоялась/);
 assert.equal(readyMatchSetup(choose(guest,'serve')),false);
 assert.deepEqual(field(choose(guest,'serve'),'left'),{mode:'app',winner:'theirs',choice:'serve',ourSide:'left',firstServe:'theirs'});
 assert.deepEqual(serve(field(choose(guest,'field'),'left'),'ours'),{mode:'app',winner:'theirs',choice:'field',ourSide:'right',firstServe:'ours'});
 const manual=setupTossAction(setupToss(),{type:'mode',mode:'manual'});
 assert.equal(readyMatchSetup(field(manual,'right')),false);
 assert.equal(readyMatchSetup(serve(field(manual,'right'),'theirs')),true);
});
test('Routed setup stores incomplete form, same-fixture result survives reopen and rejects stale duplicate actions',async()=>{
 const team='setup-roster-test',input=fields();
 const a=await writeMatchSetup(team,fixture,{expected:null,fields:input,tossAction:{type:'mode',mode:'app'}});
 assert.equal((await readMatchSetup(team,fixture)).awayRaw,'7 Игрок\n12 ');
 assert.equal((await readMatchSetup(team,fixture)).values.target,'');
 assert.equal(await readMatchSetup(team,'other-fixture'),null);
 const b=await writeMatchSetup(team,fixture,{expected:a.revision,fields:input,tossAction:{type:'draw'}});
 const same=await readMatchSetup(team,fixture);
 assert.ok(['ours','theirs'].includes(same.toss.winner));
 await assert.rejects(clearMatchSetup(team,fixture,b.revision),/результат/);
 await assert.rejects(writeMatchSetup(team,fixture,{expected:a.revision,fields:input,tossAction:{type:'draw'}}),/другом окне/);
 const c=await writeMatchSetup(team,fixture,{expected:b.revision,fields:input,tossAction:{type:'draw'}});
 assert.deepEqual(c.toss,same.toss);
});
test('A legacy toss draft can continue to saved lineups only after the external result is known',async()=>{
 const team='setup-final-step';
 const tossPage=fields(['own-1']),lineups={...tossPage,step:4,awayLineup:['12','7']};
 await assert.rejects(writeMatchSetup(team,fixture,{expected:null,fields:lineups}),/черновик/);
 let saved=await writeMatchSetup(team,fixture,{expected:null,fields:tossPage,tossAction:{type:'mode',mode:'manual'}});
 assert.equal((await readMatchSetup(team,fixture)).step,3);
 saved=await writeMatchSetup(team,fixture,{expected:saved.revision,fields:tossPage,tossAction:{type:'field',side:'left'}});
 await assert.rejects(writeMatchSetup(team,fixture,{expected:saved.revision,fields:lineups}),/черновик/);
 saved=await writeMatchSetup(team,fixture,{expected:saved.revision,fields:tossPage,tossAction:{type:'serve',side:'theirs'}});
 await writeMatchSetup(team,fixture,{expected:saved.revision,fields:lineups});
 const reopened=await readMatchSetup(team,fixture);
 assert.equal(reopened.step,4);
 assert.equal(reopened.toss.firstServe,'theirs');
 assert.deepEqual(reopened.lineup,['own-1']);
 assert.deepEqual(reopened.awayLineup,['12','7']);
});
test('Start validates both choices, consumes exactly one saved preparation and does not lose it on a failed launch',async()=>{
 await db.clearAll();
 const team=await C.saveTeam({name:'Демо команда'}),players=[];
 for(let i=0;i<6;i++)players.push(await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i+1,position:'universal'}));
 const roster=players.map(p=>p.id),input=fields(roster);
 let saved=await writeMatchSetup(team.id,fixture,{expected:null,fields:input,tossAction:{type:'mode',mode:'manual'}});
 for(const type of ['field','serve'])saved=await writeMatchSetup(team.id,fixture,{expected:saved.revision,fields:input,tossAction:{type,side:type==='field'?'right':'theirs'}});
 const match={teamId:team.id,teamName:team.name,date:todayIso(),opponent:'Демо соперник',roster,ourPlayers:players,awayPlayers:[],lineup:roster,awayLineup:[],scheme:'5-1',bestOf:1,target:15,decider:15,regulation:legacyRegulation,firstServe:'theirs',ourSide:'right',setup:{fixtureId:fixture,revision:saved.revision}};
 await assert.rejects(C.startDetailedMatch({...match,ourSide:'left'}),/изменена/);
 assert.deepEqual((await readMatchSetup(team.id,fixture)).toss,saved.toss);
 const results=await Promise.allSettled([C.startDetailedMatch(match),C.startDetailedMatch(match)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal((await C.listLiveMatches(team.id)).length,1);
 assert.equal(await readMatchSetup(team.id,fixture),null);
});
