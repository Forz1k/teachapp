import test from 'node:test';
import assert from 'node:assert/strict';
import {detailEvent,replayDetailed,matchPressure,confirmedMatchMvp,reportData} from '../js/match-protocol.js';
import {defaultRegulation} from '../js/match-rules.js';
import {archiveMatch,projectMatch,readPortal} from '../js/public-portal.js';

const roster=side=>Array.from({length:7},(_,i)=>({id:side+'_private_'+i,name:'Synthetic private '+side+' '+i,number:i+1}));
const ours=roster('our'),theirs=roster('guest'),lineup=ours.slice(0,6).map(x=>x.id),awayLineup=theirs.slice(0,6).map(x=>x.id);
const startedAt='2026-12-10T12:00:00.000Z';
const details={mode:'dual',teamName:'Synthetic Team',opponent:'Synthetic Guests',competition:'',venue:'',startedAt,
 ourPlayers:ours,awayPlayers:theirs,roster:ours.map(x=>x.id),lineup,awayLineup,libero:null,scheme:'5-1',ourSide:'left',firstServe:'ours',
 bestOf:5,target:25,decider:15,liveTiming:true,regulation:{...defaultRegulation,ends:'betweenSetsDecider'},events:[]};
function scorer(initial){
 let draft=structuredClone(initial),tick=0;
 const state=()=>replayDetailed(draft);
 const add=event=>{draft=detailEvent(draft,event,new Date(Date.parse(startedAt)+1000*++tick).toISOString());};
 const points=(side,count)=>{for(let i=0;i<count;i++)add({type:'rally',side,kind:'point'});};
 return {state,add,points,draft:()=>draft,reopen:()=>{draft=JSON.parse(JSON.stringify(draft));}};
}
test('13.0 five-set acceptance uses the real scoring, public projection and private report',()=>{
 const f=scorer(details),{state,add,points}=f;
 add({type:'sub',side:'ours',out:lineup[5],in:ours[6].id});
 add({type:'timeout',side:'ours'});
 assert.equal(+state().activeTimeout.deadline-Date.parse(state().activeTimeout.startedAt),30000);
 assert.throws(()=>points('ours',1),/Сначала завершите/);
 add({type:'timeoutEnd'});
 add({type:'rally',side:'ours',kind:'ace',player:lineup[0]});
 add({type:'rally',side:'ours',kind:'block',player:lineup[1]});
 add({type:'rally',side:'ours',kind:'kill',player:lineup[2],ending:'clean'});
 add({type:'rally',side:'theirs',kind:'attackError',player:lineup[2]});
 add(null);assert.deepEqual(state().score,{ours:3,theirs:0});
 points('theirs',18);points('ours',22);
 assert.equal(projectMatch(f.draft()).status,'break');
 const next=()=>{assert.equal(state().changeDue,true);add({type:'changeEnds'});add({type:'next',lineup,awayLineup,serve:'ours'});};
 next();points('ours',17);points('theirs',25);
 next();points('theirs',20);points('ours',25);
 next();points('ours',22);points('theirs',25);
 next();points('ours',8);
 assert.equal(state().changeDue,true);add({type:'changeEnds'});
 assert.equal(state().deciderEndsChanged,true);
 points('theirs',13);points('ours',6);
 assert.deepEqual(matchPressure(f.draft(),state()).matchPoint,['ours']);
 const before=state().sets;f.reopen();
 assert.deepEqual(state().sets,before);
 assert.deepEqual(state().score,{ours:14,theirs:13});
 points('ours',1);
 const final=state();
 assert.equal(final.finished,true);
 assert.deepEqual(final.sets,[{ours:25,theirs:18},{ours:17,theirs:25},{ours:25,theirs:20},{ours:22,theirs:25},{ours:15,theirs:13}]);
 const picks={ours:{playerId:lineup[2]},theirs:{playerId:awayLineup[0]}};
 assert.deepEqual(confirmedMatchMvp(f.draft(),final,picks),picks);
 assert.equal(reportData(f.draft()).sets.length,5);
 const match=projectMatch({...f.draft(),mvp:picks},{numbers:false,stats:false,events:true});
 assert.equal(match.status,'finished');assert.deepEqual(match.setsWon,{ours:3,theirs:2});
 assert.doesNotMatch(JSON.stringify(match),/private|playerId/);
 assert.equal(readPortal({schema:1,team:details.teamName,updatedAt:Date.parse(startedAt),match,archive:[archiveMatch(match)]}).archive[0].sets.length,5);
});
test('13.0 custom one-set school rules with a point cap survive reopen',()=>{
 const f=scorer({...details,bestOf:1,target:7,decider:5,regulation:{...defaultRegulation,winBy:2,pointCap:8}});
 for(let i=0;i<7;i++){f.points('ours',1);f.points('theirs',1);}
 assert.equal(f.state().finished,false);
 assert.equal(matchPressure(f.draft(),f.state()).target,7);
 f.reopen();
 assert.deepEqual(f.state().score,{ours:7,theirs:7});
 f.points('theirs',1);
 assert.deepEqual(f.state().sets,[{ours:7,theirs:8}]);
 assert.equal(f.state().finished,true);
});
