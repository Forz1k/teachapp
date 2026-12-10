import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {COURT_CANDIDATE,COURT_ANONYMOUS,readPublicCourt} from '../js/public-court-data.js';
import {mountPublicMatchCourt} from '../js/public-match-court.js';
import {courtCorrectionPlan,courtDisplayZones,detailEvent,replayDetailed,scoutSummary,visibleCourtLineup} from '../js/match-protocol.js';
import {archiveMatch,buildPortal,projectMatch,readPortal,rehearsalProjection,readRehearsalPortal} from '../js/public-portal.js';
import {withCourtCandidate} from '../tools/prepare-court-candidate.mjs';
import {courtLayerValues} from '../js/match-tactics.js';

const ourPlayers=Array.from({length:8},(_,i)=>({id:'private_ours_'+i,number:i+1,name:'Private Name '+i}));
const awayPlayers=Array.from({length:6},(_,i)=>({id:'private_theirs_'+i,number:21+i,name:'Other Private Name '+i}));
const draft={id:'private_draft',teamId:'private_team',date:'2026-11-24',mode:'dual',teamName:'Наши',opponent:'Гости',competition:'',venue:'PRIVATE VENUE',startedAt:'2026-11-24T12:00:00Z',ourPlayers,awayPlayers,roster:ourPlayers.map(p=>p.id),lineup:ourPlayers.slice(0,6).map(p=>p.id),awayLineup:awayPlayers.map(p=>p.id),libero:ourPlayers[6].id,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'theirs',ourSide:'right',events:[]};
const capability={courtCapability:COURT_CANDIDATE,numbers:true};
const stamp=Date.parse(draft.startedAt)+2000;
const wire=(match,option=capability)=>buildPortal('Наши',[],match,[],stamp,option);

test('current court follows real serve rotation, substitution, libero and change of ends',()=>{
 const first=projectMatch(draft,capability);
 assert.deepEqual(first.court,{version:1,left:'theirs',ours:[1,2,3,4,5,6],theirs:[21,22,23,24,25,26]});
 let m=detailEvent(draft,{type:'rally',side:'ours',kind:'point'});
 assert.deepEqual(projectMatch(m,capability).court.ours,[2,3,4,5,6,1]);
 assert.equal(projectMatch(m,capability).serve,'ours');
 m=detailEvent(m,{type:'sub',side:'ours',out:ourPlayers[3].id,in:ourPlayers[7].id});
 m=detailEvent(m,{type:'libero',for:ourPlayers[5].id});
 m=detailEvent(m,{type:'changeEnds'});
 const result=readPortal(wire(projectMatch(m,capability)));
 assert.deepEqual(result.match.court.ours,[2,3,8,5,7,1]);
 assert.equal(result.match.court.left,'ours');
 assert.doesNotMatch(JSON.stringify(result),/private_|Private Name|PRIVATE VENUE/);
 assert.equal(archiveMatch(result.match).court,undefined);
});

test('one court model covers all six rotations, same-serve points and historical ends',()=>{
 assert.deepEqual(courtDisplayZones(0),[5,4,6,3,1,2]);
 assert.deepEqual(courtDisplayZones(1),[2,1,3,6,4,5]);
 const numbers={ours:new Map(ourPlayers.map(p=>[p.id,p.number])),theirs:new Map(awayPlayers.map(p=>[p.id,p.number]))};
 let d=draft;
 const original=replayDetailed(d),initial={ours:visibleCourtLineup(original,'ours'),theirs:visibleCourtLineup(original,'theirs')};
 for(let i=0;i<6;i++)for(const side of ['ours','theirs']){
  const old=replayDetailed(d),prev=visibleCourtLineup(old,side),opposite=side==='ours'?'theirs':'ours';
  assert.equal(old.serve,opposite);
  d=detailEvent(d,{type:'rally',side,kind:'point'});
  const next=replayDetailed(d),shift=[...prev.slice(1),prev[0]],previous=next.timeline.at(-1).before;
  assert.equal(next.serve,side);
  assert.deepEqual(visibleCourtLineup(next,side),shift);
  assert.deepEqual(visibleCourtLineup(next,opposite),visibleCourtLineup(old,opposite));
  assert.deepEqual(previous.lineups[side],prev);assert.equal(previous.serve,opposite);assert.equal(previous.left,'theirs');
  const wireMatch=readPortal(wire(projectMatch(d,capability))).match;
  assert.deepEqual(wireMatch.court[side],shift.map(id=>numbers[side].get(id)));
  d=detailEvent(d,{type:'rally',side,kind:'point'});
  assert.deepEqual(visibleCourtLineup(replayDetailed(d),side),shift,'same-serve point does not rotate');
 }
 assert.deepEqual(visibleCourtLineup(replayDetailed(d),'ours'),initial.ours);
 assert.deepEqual(visibleCourtLineup(replayDetailed(d),'theirs'),initial.theirs);
 d=detailEvent(d,{type:'changeEnds'});d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});
 const shifted=replayDetailed(d);
 assert.equal(shifted.timeline[0].before.left,'theirs');
 assert.equal(shifted.timeline.at(-1).before.left,'ours');
 assert.equal(projectMatch(d,capability).court.left,'ours');
 const undone=detailEvent(d,null),restored=replayDetailed(undone);
 assert.equal(restored.serve,'theirs');
 assert.deepEqual(visibleCourtLineup(restored,'ours'),initial.ours);
 assert.equal(projectMatch(undone,capability).court.left,'ours');
 const unknown=replayDetailed(detailEvent({...draft,ourSide:undefined},{type:'rally',side:'ours',kind:'point'}));
 assert.equal(unknown.timeline[0].before.left,null);
});

test('court correction preserves IDs, historical errors, score, serve, and substitution limits',()=>{
 let m=draft;
 const player=ourPlayers[3].id;
 for(let i=0;i<3;i++)m=detailEvent(m,{type:'rally',side:'theirs',kind:'defenseError',player,placement:4});
 const old=replayDetailed(m),line=[...old.lineup];
 [line[3],line[5]]=[line[5],line[3]];
 assert.deepEqual(courtCorrectionPlan(old,'ours',line).moved.map(x=>x.zone),[4,6]);
 let fixed=detailEvent(m,{type:'courtFix',side:'ours',lineup:line});
 line[3]='untrusted later mutation';
 const corrected=replayDetailed(fixed),latest=corrected.timeline.at(-1);
 assert.equal(latest.type,'courtFix');assert.equal(latest.fromLineup[3],player);assert.equal(latest.toLineup[5],player);
 assert.equal(corrected.timeline[0].before.lineups.ours[3],player);
 assert.deepEqual(corrected.score,old.score);assert.equal(corrected.serve,old.serve);
 assert.deepEqual(corrected.rotations,old.rotations);assert.deepEqual(corrected.subCounts,old.subCounts);
 assert.equal(corrected.sides.ours.stats[player].errors,3);
 const radar=scoutSummary(corrected.timeline,'ours',{active:visibleCourtLineup(corrected,'ours')});
 assert.equal(radar.rows.find(r=>r.id===player).zone,6);
 assert.equal(radar.rows.find(r=>r.id===player).misses,3);
 assert.deepEqual(courtLayerValues(corrected,'errors').values.ours,[null,null,null,null,null,3]);
 assert.deepEqual(courtLayerValues(corrected,'heat',{set:1}).values.ours,[null,null,null,3,null,null]);
 assert.equal(courtLayerValues(corrected,'weakness',{set:1}).values.ours[5],null,'small and one-sided sample is not a vulnerability rating');
 const publicScore=readPortal(wire(projectMatch(fixed,capability))).match;
 assert.equal(publicScore.court.ours[5],4);
 assert.equal(publicScore.events.length,3);assert.doesNotMatch(JSON.stringify(publicScore),/courtFix|private_|fromLineup|toLineup/);
 const restored=replayDetailed(JSON.parse(JSON.stringify(fixed)));
 assert.deepEqual(restored.lineup,corrected.lineup);
 assert.deepEqual(replayDetailed(detailEvent(fixed,null)).lineup,old.lineup);
 fixed=detailEvent(fixed,{type:'sub',side:'ours',out:player,in:ourPlayers[7].id});
 const replaced=replayDetailed(fixed);
 const current=scoutSummary(replaced.timeline,'ours',{active:visibleCourtLineup(replaced,'ours')});
 assert.equal(current.rows.find(r=>r.id===ourPlayers[7].id).misses,0);
 assert.equal(current.former.find(r=>r.id===player).misses,3);
});

test('court correction cannot substitute a reserve, invent a lineup, move an active libero, or interrupt a timeout',()=>{
 const s=replayDetailed(draft),initial=s.lineup;
 const action=lineup=>({type:'courtFix',side:'ours',lineup});
 assert.throws(()=>detailEvent(draft,action(initial)),/не изменилась/);
 assert.throws(()=>detailEvent(draft,action([...initial.slice(0,5),initial[0]])),/шесть текущих/);
 assert.throws(()=>detailEvent(draft,action([...initial.slice(0,5),ourPlayers[7].id])),/оформляются заменой/);
 const awayUnknown={...draft,awayPlayers:[],awayLineup:[]};
 assert.throws(()=>detailEvent(awayUnknown,{type:'courtFix',side:'theirs',lineup:[]}),/известны все шесть/);
 const swap=[...initial];[swap[4],swap[5]]=[swap[5],swap[4]];
 const pause=detailEvent({...draft,liveTiming:true},{type:'timeout',side:'ours'});
 assert.throws(()=>detailEvent(pause,action(swap)),/завершите тайм-аут/);
 const libero=detailEvent(draft,{type:'libero',for:initial[4]});
 assert.throws(()=>detailEvent(libero,action(swap)),/либера|либеро/);
});

test('direction layers plot only marked endings on the receiving half',()=>{
 let m=detailEvent(draft,{type:'rally',side:'theirs',kind:'ace',player:awayPlayers[0].id,placement:2});
 m=detailEvent(m,{type:'rally',side:'ours',kind:'kill',player:ourPlayers[2].id,placement:5});
 const s=replayDetailed(m),serve=courtLayerValues(s,'serve',{set:1}),attack=courtLayerValues(s,'attack',{set:1});
 assert.deepEqual(serve.values.ours,[null,1,null,null,null,null]);assert.deepEqual(serve.values.theirs,Array(6).fill(null));
 assert.deepEqual(attack.values.theirs,[null,null,null,null,1,null]);assert.deepEqual(attack.values.ours,Array(6).fill(null));
 assert.equal(courtLayerValues(s,'points').values.ours[1],1);
 assert.equal(courtLayerValues(s,'lineup'),null);
});

test('court wire fails closed unless explicitly enabled, even if a candidate snapshot is adopted',()=>{
 const published=projectMatch(draft,capability);
 assert.equal(projectMatch(draft,{courtCapability:'isolated TeachApp court candidate',numbers:true}).court,undefined);
 assert.equal(wire(published,{}).match.court,undefined);
 assert.deepEqual(readPortal(wire(published)).match.court,published.court);
 const testDraft={...draft,id:'test-test1',teamId:'test-rehearsal'};
 assert.equal(rehearsalProjection(testDraft,stamp).match.court,undefined);
 const projection=rehearsalProjection(testDraft,stamp,capability);
 assert.deepEqual(readRehearsalPortal(projection,testDraft.id).match.court,published.court);
 let ended=draft;
 for(let i=0;i<15;i++)ended=detailEvent(ended,{type:'rally',side:'ours',kind:'point'});
 assert.equal(projectMatch(ended,capability).status,'break');
 assert.equal(projectMatch(ended,capability).court,undefined);
 assert.equal(readPortal({...wire(published),match:{...published,status:'finished'}}).match.court,undefined);
});

test('anonymous slots, absent opponent, and unknown ends stay accurate; no data is guessed',()=>{
 const m=projectMatch({...draft,ourSide:undefined,awayPlayers:[],awayLineup:[]},{courtCapability:COURT_CANDIDATE});
 assert.deepEqual(m.court,{version:1,left:'unknown',ours:Array(6).fill(COURT_ANONYMOUS)});
 assert.deepEqual(readPublicCourt({...m.court,ours:Object.assign({},m.court.ours)}),m.court);
});

test('strict court shape discards extra data without affecting ordinary scoreboard',()=>{
 const projected=projectMatch(draft,capability),raw=wire(projected);
 for(const court of [{...projected.court,privateId:'redacted'},{...projected.court,ours:['Student',1,2,3,4,5]},
  {...projected.court,ours:[-2,1,2,3,4,5]},{...projected.court,ours:[0.5,1,2,3,4,5]},
  {...projected.court,ours:[0,1,2,3,4,5,6]},{...projected.court,theirs:[]}]){
  const decoded=readPortal({...raw,match:{...raw.match,court}}).match;
  assert.equal(decoded.court,undefined);assert.deepEqual(decoded.score,{ours:0,theirs:0});
 }
});

test('spectator can inspect zones, with a privacy label for anonymous slots and no fake away positions',()=>{
 const document=new JSDOM('<div id="view"></div>').window.document,container=document.getElementById('view');
 const match=projectMatch({...draft,ourSide:undefined,awayPlayers:[],awayLineup:[]},{courtCapability:COURT_CANDIDATE});
 const options={match,team:'Наши',fresh:true};
 assert.equal(mountPublicMatchCourt(container,options),true);
 assert.equal(container.querySelectorAll('button.fan-court-zone').length,6);
 assert.match(container.querySelector('.fan-court-unknown').textContent,/не опубликована/);
 const button=container.querySelector('[data-zone="2"]');
 button.click();assert.equal(button.getAttribute('aria-pressed'),'true');
 assert.match(container.querySelector('.fan-court-detail').textContent,/P2 · передняя линия · номер не опубликован/);
 assert.match(container.querySelector('.fan-court-note').textContent,/условный порядок/);
 const mounted={...projectMatch(draft,capability),serve:'ours'};
 assert.equal(mountPublicMatchCourt(container,{...options,match:mounted}),true);
 assert.equal(container.querySelector('.fan-court-serving .fan-court-ball').textContent,'🏐');
 assert.deepEqual([...container.querySelectorAll('.fan-court-half[data-side=theirs] [data-zone]')].map(n=>Number(n.dataset.zone)),courtDisplayZones(0));
 assert.deepEqual([...container.querySelectorAll('.fan-court-half[data-side=ours] [data-zone]')].map(n=>Number(n.dataset.zone)),courtDisplayZones(1));
 assert.equal(mountPublicMatchCourt(container,{...options,fresh:false}),false);
 assert.equal(container.childElementCount,0);
 assert.equal(mountPublicMatchCourt(container,{...options,match:{...match,status:'finished'}}),false);
});

test('isolated candidate rules leave production RTDB unchanged and reject extra children',async()=>{
 const base=JSON.parse(await readFile(new URL('../firebase-portal.rules.json',import.meta.url),'utf8'));
 const baseline=base.rules.publicTeams.$uid.$slug.match,isolated=withCourtCandidate(base);
 const match=isolated.rules.publicTeams.$uid.$slug.match;
 assert.equal(baseline.court,undefined);
 assert.equal(match.$other['.validate'],false);
 assert.equal(match.court.$other['.validate'],false);
 assert.match(match.court.ours.$i['.validate'],/0-5/);
 delete match.court;
 assert.deepEqual(isolated,base);
});
