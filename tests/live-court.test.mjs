import {makeRehearsal} from '../tools/volley-lab/fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';

import {detailEvent,visibleCourtLineup,replayDetailed} from '../js/match-protocol.js';
import {COURT_CANDIDATE,COURT_MOTION,readPublicCourtMotion} from '../js/public-court-data.js';
import {readRehearsalPortal,rehearsalProjection} from '../js/public-portal.js';
import {createLiveCourt,liveCourtAdvance,liveCourtPoint} from '../js/public-match-court.js';

const now=Date.parse('2026-12-11T09:00:00Z');
const start=()=>makeRehearsal({now:new Date(now),id:'stage',ourSide:'left',short:true});
const advance=(d,event)=>({...detailEvent(d,event),revision:d.revision+1});
const paint=d=>readRehearsalPortal(rehearsalProjection(d,now,{courtCapability:COURT_CANDIDATE,motionCapability:COURT_MOTION}),d.id).match;
const ownAce={type:'rally',side:'ours',kind:'ace',player:'test-a-1',placement:6};
const slot=(side,n)=>({side,zone:n});
const last=d=>paint(d).courtMotion.moments.at(-1);
const msg=m=>JSON.stringify(m);

test('normal test publishing stays compatible; isolated court feed cannot emit real team data',()=>{
 const d=advance(start(),ownAce);
 assert.equal(rehearsalProjection(d,now).match.court,undefined);
 assert.equal(rehearsalProjection(d,now,{courtCapability:COURT_CANDIDATE}).match.courtMotion,undefined);
 const m=paint(d);
 assert.equal(m.courtMotion.moments.length,1);
 assert.doesNotMatch(msg(m.courtMotion),/test-a-|Игрок А|teamId|observations/);
 assert.equal(readPublicCourtMotion({...m.courtMotion,secret:'synthetic invalid'},m),null);
 assert.equal(readPublicCourtMotion({...m.courtMotion,moments:[{...m.courtMotion.moments[0],number:42}]},m),null);
 assert.equal(readPublicCourtMotion({...m.courtMotion,moments:{0:m.courtMotion.moments[0]}},m).moments.length,1);
});
test('retains the right source and destination and never fabricates unknown endpoints',()=>{
 let d=advance(start(),ownAce);
 assert.deepEqual(last(d).from,slot('ours',1));assert.deepEqual(last(d).to,slot('theirs',6));
 d=advance(d,{type:'rally',side:'ours',kind:'kill',player:'test-a-4',ending:'clean',assist:'test-a-3'});
 assert.equal(last(d).clean,true);assert.equal(last(d).to,null);assert.deepEqual(last(d).assist,slot('ours',3));
 d=advance(d,{type:'rally',side:'ours',kind:'tip',player:'test-a-4',placement:2});
 assert.deepEqual(last(d).to,slot('theirs',2));
 d=advance(d,{type:'rally',side:'theirs',kind:'serveError',player:'test-a-1'});
 assert.equal(last(d).to,null);
 d=advance(d,{type:'rally',side:'ours',kind:'block',player:'test-a-3'});
 assert.equal(last(d).from,null);assert.equal(last(d).to,null);
 assert.deepEqual(last(d).author,slot('ours',3));
});
test('historical court and score stay captured when the current sides or lineup change',()=>{
 const d=advance(start(),ownAce),m=last(d);
 let after=advance(d,{type:'changeEnds'});after=advance(after,{type:'sub',side:'ours',out:'test-a-1',in:'test-a-7'});
 assert.deepEqual(last(after),m);
 assert.equal(paint(after).court.left,'theirs');
 assert.equal(paint(after).court.ours[0],7);
 assert.deepEqual(liveCourtPoint(m.history,'ours',1),{x:40,y:86});
 assert.deepEqual(liveCourtPoint(paint(after).court,'ours',1),{x:160,y:26});
 assert.equal(visibleCourtLineup(replayDetailed(after),'ours')[0],'test-a-7');
});
test('motion fence does not replay duplicates, catch-up, corrections, or undo',()=>{
 const a=advance(start(),ownAce),b=advance(a,{type:'rally',side:'ours',kind:'kill',player:'test-a-4',placement:6});
 const first=paint(a).courtMotion,second=paint(b).courtMotion;
 assert.equal(liveCourtAdvance(first,second),true);
 assert.equal(liveCourtAdvance(second,second),false);
 assert.equal(liveCourtAdvance(second,first),false);
 assert.equal(liveCourtAdvance(first,{...second,revision:second.revision+2}),false);
 assert.equal(liveCourtAdvance(first,{...second,transition:'courtFix'}),false);
});
test('viewer keeps marker identity, replay is historical, and back returns to latest without scoring',()=>{
 const html=new JSDOM('<main/>',{pretendToBeVisual:true});
 const doc=html.window.document,ui=createLiveCourt(doc);
 doc.body.append(ui.node);
 const update=d=>ui.update({match:paint(d),team:'ТЕСТ · Синие',fresh:true,deviceTest:true});
 const a=advance(start(),ownAce),b=advance(a,{type:'changeEnds'});
 const button=name=>[...ui.node.querySelectorAll('button')].find(x=>(x.getAttribute('aria-label')||x.textContent)===name);
 try{
  update(a);
  const marker=ui.node.querySelector('[data-side=ours][data-zone="1"]');
  assert.match(marker.getAttribute('aria-label'),/номер 1, Игрок А 1, Подача/);
  assert.match(ui.node.querySelector('.live-court-event-info').textContent,/P1\u00a0→\u00a0P6/);
  update(b);assert.equal(ui.node.querySelector('[data-side=ours][data-zone="1"]'),marker);
  assert.equal(ui.node.querySelector('.live-court-side').dataset.side,'theirs');
  button('Повтор').click();
  assert.equal(ui.node.dataset.view,'replay');
  assert.equal(ui.node.querySelector('.live-court-side').dataset.side,'ours');
  const c=advance(b,{type:'rally',side:'ours',kind:'kill',player:'test-a-4'});
  update(c);assert.equal(ui.node.dataset.view,'replay');
  const displayedScore=[...ui.node.querySelectorAll('.live-score-pair .live-court-points')];
  assert.deepEqual(displayedScore.map(n=>n.textContent),['2','0']);
  assert.match(displayedScore[0].getAttribute('aria-label'),/Синие · очков 2$/);
  assert.equal(ui.node.querySelector('.live-court-stage').textContent,'Счёт сейчас · партия 1');
  assert.match(ui.node.querySelector('.live-court-event-score').textContent,/0:0 → 1:0/);
  button('Вернуться к LIVE').click();
  assert.match(ui.node.querySelector('.live-court-event-score').textContent,/1:0 → 2:0/);
  assert.equal(ui.node.querySelector('.live-court-trail').getAttribute('d'),'');
  assert.equal(ui.node.querySelector('.live-court-side').dataset.side,'theirs');
  assert.equal(ui.update({match:null}),false);
 }finally{ui.suspend();html.window.close();}
});

test('premium court reuses existing surface and previews published rally history without fake replays',()=>{
 const html=new JSDOM('<main/>',{pretendToBeVisual:true});
 const doc=html.window.document,ui=createLiveCourt(doc);
 doc.body.append(ui.node);
 const m=paint(advance(start(),ownAce)),input={match:m,team:'Гимназия №26',fresh:true,premium:true,competition:'Группа Б'};
 const history=ui.node.querySelector('.live-court-history');
 try{
  ui.update({...input,match:{...m,courtMotion:null,events:[]}});
  const ground=ui.node.querySelector('.live-court-ground');
  assert.equal(history.hidden,false);
  assert.equal(history.querySelector('.live-v26-history-empty').hidden,false);
  assert.match(ui.node.querySelector('.live-v26-studio-header').textContent,/Матч-центрLIVEГруппа Б/);
  const events=[{set:1,score:'0:0',side:'theirs',actor:'ours',kind:'serveError'}].concat(m.events);
  ui.update({...input,match:{...m,events}});
  assert.equal(ui.node.querySelector('.live-court-ground'),ground);
  assert.equal(history.querySelector('.live-v26-history-empty').hidden,true);
  assert.equal(history.querySelectorAll('li').length,2);
  assert.equal(history.querySelectorAll('li button').length,1);
  assert.equal(history.querySelectorAll('li .live-feed-static').length,1);
  history.querySelector('li button').click();
  assert.equal(ui.node.dataset.view,'replay');
  ui.update({...input,fresh:false});
  assert.equal(history.hidden,true);
 }finally{ui.suspend();html.window.close();}
});

test('court only renders the exact current public name; revoke, stale, replay, rotation and suspension erase it',async()=>{
 const {publicIdentityFrameKey}=await import('../js/public-match-identity.js');
 const html=new JSDOM('<main/>',{pretendToBeVisual:true});
 const doc=html.window.document,ui=createLiveCourt(doc);
 doc.body.append(ui.node);
 const authName='Тестовая Фамилия',otherName='Неподтверждённое Имя',card=n=>({number:n,name:authName,profile:'fixture_public_profile'});
 const a=advance(start(),ownAce),m=paint(a),input={match:m,team:'Гимназия №26',clubIdentity:true,premium:true,fresh:true};
 const frame=(match,row)=>({key:publicIdentityFrameKey(match),onCourt:row,roster:[],starting:[]});
 const button=(side='ours',zone=1)=>ui.node.querySelector('.live-court-player[data-side="'+side+'"][data-zone="'+zone+'"]:not([disabled])');
 const label=(btn=button())=>btn.querySelector('.live-court-name');
 const noName=()=>{
  assert.equal(label().textContent,'');assert.equal(label().hasAttribute('data-compact'),false);
  assert.doesNotMatch(button().getAttribute('aria-label'),new RegExp(authName));
  assert.doesNotMatch(ui.node.querySelector('.live-court-player-info').textContent,new RegExp(authName));
 };
 try{
  ui.setIdentities(frame(m,[card(1),{...card(99),name:otherName},null,null,null,null]));ui.update(input);
  assert.equal(label().textContent,authName);assert.equal(label().dataset.compact,'Тестовая Ф.');
  assert.match(button().getAttribute('aria-label'),/Тестовая Фамилия/);
  assert.equal(label(button('theirs')).textContent,'');
  assert.equal(label(button('ours',2)).textContent,'');
  assert.doesNotMatch(ui.node.textContent,new RegExp(otherName));
  button().click();assert.match(ui.node.querySelector('.live-court-player-info').textContent,/Тестовая Фамилия/);
  ui.node.querySelector('.live-court-history button[aria-label]').click();
  assert.equal(ui.node.dataset.view,'replay');noName();
  [...ui.node.querySelectorAll('button')].find(x=>x.textContent==='Вернуться к LIVE').click();
  assert.equal(label().textContent,authName);
  ui.setIdentities(frame(m,[null,null,null,null,null,null]));noName();
  ui.setIdentities(frame(m,[card(1),null,null,null,null,null]));ui.update({...input,fresh:false});noName();
  ui.update(input);assert.equal(label().textContent,authName);
  const turned=paint(advance(a,{type:'changeEnds'}));ui.update({...input,match:turned});noName();
  assert.equal(button().dataset.screenHalf,'right');assert.equal(button().hasAttribute('data-back-row-screen'),false);
  ui.setIdentities(frame(turned,[card(1),null,null,null,null,null]));
  assert.equal(label().textContent,authName);
  // Real browsers can paint the retired button while WAAPI fades it out.
  // Keep the mock node around and prove identity is erased synchronously.
  html.window.HTMLElement.prototype.animate=()=>({cancel(){}});
  const outgoing=button();
  const sub=paint(advance(advance(a,{type:'changeEnds'}),{type:'sub',side:'ours',out:'test-a-1',in:'test-a-7'}));
  ui.update({...input,match:sub});
  assert.equal(outgoing.isConnected,true);assert.equal(outgoing.disabled,true);
  assert.equal(outgoing.querySelector('.live-court-name').textContent,'');
  assert.equal(outgoing.querySelector('.live-court-name').hasAttribute('data-compact'),false);
  assert.doesNotMatch(outgoing.getAttribute('aria-label'),new RegExp(authName));
  ui.setIdentities(frame(sub,[card(7),null,null,null,null,null]));assert.equal(label().textContent,authName);
  ui.suspend();noName();
  const final={...sub,status:'finished',setsWon:{ours:3,theirs:0}};
  ui.setIdentities(frame(final,[]));ui.update({...input,match:final});noName();
 }finally{ui.suspend();html.window.close();}
});

test('event portrait and commentator name disappear immediately when the exact frame is revoked or suspended',async()=>{
 const {publicIdentityFrameKey}=await import('../js/public-match-identity.js');
 const html=new JSDOM('<main/>',{pretendToBeVisual:true});
 const doc=html.window.document,ui=createLiveCourt(doc);
 doc.body.append(ui.node);
 const a=advance(start(),ownAce),m=paint(advance(a,ownAce)),input={team:'Гимназия №26',clubIdentity:true,premium:true,fresh:true};
 const name='Условная Публичная',photo='/api/player-publication/synthetic_team_1/synthetic_card_1/1/synthetic_portrait_1';
 const frame={key:publicIdentityFrameKey(m),onCourt:[],roster:[],starting:[],actorSeq:m.courtMotion.moments.at(-1).seq,
  actor:{name,number:1,profile:'synthetic_card_1',photo}};
 const comment=()=>ui.node.querySelector('.live-comment-copy');
 const portrait=()=>ui.node.querySelector('.v4-event-portrait');
 try{
  ui.update({...input,match:paint(a)});ui.setIdentities(frame);ui.update({...input,match:m});
  assert.match(comment().textContent,new RegExp(name));assert.equal(portrait().getAttribute('src'),photo);
  ui.setIdentities(null);
  assert.doesNotMatch(comment().textContent,new RegExp(name));assert.equal(portrait().hasAttribute('src'),false);
  ui.setIdentities(frame);
  assert.match(comment().textContent,new RegExp(name));
  ui.suspend();
  assert.doesNotMatch(comment().textContent,new RegExp(name));assert.equal(portrait().hasAttribute('src'),false);
 }finally{ui.suspend();html.window.close();}
});
