import 'fake-indexeddb/auto';import test from 'node:test';import assert from 'node:assert/strict';import * as db from '../js/db.js';import * as C from '../js/coach.js';import {makeDraftTransfer,openDraftTransfer,importDraftTransfer,draftSummary} from '../js/match-transfer.js';import {todayIso} from '../js/model.js';
const password='synthetic-transfer-password';
test('encrypted draft round trip preserves IDs and events; no overwrite or cross-team import',async()=>{await db.clearAll();const team=await C.saveTeam({name:'Synthetic team'}),players=[];for(let i=0;i<6;i++)players.push(await C.savePlayer({teamId:team.id,name:'PRIVATE player '+i,number:i+1,position:'setter'}));let d=await C.startDetailedMatch({teamId:team.id,date:todayIso(),teamName:team.name,opponent:'Synthetic opponent',roster:players.map(p=>p.id),ourPlayers:players,awayPlayers:[],lineup:players.map(p=>p.id),awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours'});d=await C.changeLiveMatch(d.id,d.revision,{type:'clock',running:true});d=await C.changeLiveMatch(d.id,d.revision,{type:'rally',side:'ours',kind:'kill',player:players[0].id,assist:players[1].id});d=await C.changeLiveMatch(d.id,d.revision,{type:'clock',running:false});const value=await makeDraftTransfer(d.id,d.revision,password);assert.ok(!value.includes('PRIVATE player'));const imported=await openDraftTransfer(value,password);assert.deepEqual(imported,d);assert.equal(draftSummary(imported).score.ours,1);await assert.rejects(openDraftTransfer(value,'wrong-password-1234'));await assert.rejects(importDraftTransfer(imported,team.id),/Подтвердите/);await assert.rejects(importDraftTransfer(imported,'other',{confirmed:true}),/ту же команду/);assert.equal((await importDraftTransfer(imported,team.id,{confirmed:true})).existing,true);await assert.rejects(importDraftTransfer({...imported,revision:imported.revision+1},team.id,{confirmed:true}),/отличающийся/);await C.discardLiveMatch(d.id,d.revision);const restored=await importDraftTransfer(imported,team.id,{confirmed:true});assert.equal(restored.existing,false);assert.deepEqual((await C.loadCoach()).coachLive[0],d);await assert.rejects(makeDraftTransfer(d.id,d.revision-1,password),/изменился/);});

test('6.0.7 court orientation and active timeout survive encrypted transfer, including timeout end',async()=>{await db.clearAll();const team=await C.saveTeam({name:'Synthetic timed team'}),players=[];for(let i=0;i<6;i++)players.push(await C.savePlayer({teamId:team.id,name:'Player '+i,number:i+1,position:'setter'}));const ids=players.map(p=>p.id);let d=await C.startDetailedMatch({teamId:team.id,date:todayIso(),teamName:team.name,opponent:'Away',roster:ids,ourPlayers:players,awayPlayers:[],lineup:ids,awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'theirs',ourSide:'right',liveTiming:true});d=await C.changeLiveMatch(d.id,d.revision,{type:'timeout',side:'theirs'});assert.deepEqual(await openDraftTransfer(await makeDraftTransfer(d.id,d.revision,password),password),d);d=await C.changeLiveMatch(d.id,d.revision,{type:'timeoutEnd'});assert.deepEqual(await openDraftTransfer(await makeDraftTransfer(d.id,d.revision,password),password),d);});

test('encrypted LIVE transfer retains a valid court correction without exposing its participants',async()=>{
 await db.clearAll();
 const team=await C.saveTeam({name:'Synthetic court team'}),players=[];
 for(let i=0;i<6;i++)players.push(await C.savePlayer({teamId:team.id,name:'SYNTHETIC PRIVATE '+i,number:i+1,position:'setter'}));
 const ids=players.map(p=>p.id),lineup=[...ids];
 [lineup[2],lineup[5]]=[lineup[5],lineup[2]];
 let d=await C.startDetailedMatch({teamId:team.id,date:todayIso(),teamName:team.name,opponent:'Away',roster:ids,ourPlayers:players,
  awayPlayers:[],lineup:ids,awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours'});
 d=await C.changeLiveMatch(d.id,d.revision,{type:'courtFix',side:'ours',lineup});
 const value=await makeDraftTransfer(d.id,d.revision,password);
 assert.doesNotMatch(value,/SYNTHETIC PRIVATE|courtFix/);
 const restored=await openDraftTransfer(value,password);
 assert.deepEqual(restored,d);assert.equal(draftSummary(restored).score.ours,0);
 await C.discardLiveMatch(d.id,d.revision);
 await importDraftTransfer(restored,team.id,{confirmed:true});
 assert.deepEqual((await C.readLiveMatch(d.id)).events,d.events);
});
