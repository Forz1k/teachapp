import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createPublicLiveVoice,publicMomentum,publicMomentumPanel,publicBeginnerPanel} from '../js/public-live-insight.js';

const known={fresh:true};
function game(winners,{ours=0,theirs=0,set=1,id='demo',status='live'}={}){
 const events=winners.map(side=>{
  if(side==='ours')ours++;else theirs++;
  return {set,score:ours+':'+theirs,side,actor:side,kind:'point'};
 });
 return {id,status,set,score:{ours,theirs},sets:[],setsWon:{ours:0,theirs:0},opponent:'<img src=x>',events};
}
const split=s=>[...s].map(c=>c==='a'?'ours':'theirs');

test('momentum uses scoreboard-anchored recent rally weights with explanatory evidence only',()=>{
 const match=game(split('ababaaaa'),{ours:7,theirs:6,set:2});
 assert.deepEqual(publicMomentum(match,known),{
  total:8,points:{ours:6,theirs:2},weight:{ours:30,theirs:6},share:{ours:83,theirs:17},trend:'ours',
  from:{ours:7,theirs:6},to:{ours:13,theirs:8},marginShift:4,streak:{side:'ours',length:4}
 });
 assert.deepEqual(publicMomentum(game(split('bababaaaa')),known).share,{ours:83,theirs:17});
 assert.equal(publicMomentum(game(split('abbababa')),known).streak.length,1);
});

test('missing, old, malformed, contradictory or stale rally tails do not produce percentages',()=>{
 const match=game(split('abababab'));
 for(const events of [
  match.events.slice(0,-1),
  match.events.filter((_,i)=>i!==4),
  [...match.events,{...match.events.at(-1),side:'void'}],
  [...match.events,{...match.events.at(-1),score:'0:0'}],
  [...match.events.slice(0,5),{...match.events[5],set:2},...match.events.slice(6)],
  [...match.events.slice(0,5),{...match.events[5],side:'ours'},...match.events.slice(6)]
 ])assert.equal(publicMomentum({...match,events},known),null);
 assert.equal(publicMomentum(game(split('ababa')),known),null);
 assert.equal(publicMomentum({...match,status:'finished'},known),null);
 assert.equal(publicMomentum(match,{fresh:false}),null);
 const usable={...match,events:[...match.events.slice(0,1),...match.events.slice(2)]};
 assert.equal(publicMomentum(usable,known).total,6);
});

test('viewer UI shows the formula but never interprets published markup or prints fake percent',()=>{
 const {window}=new JSDOM('');
 try{
  const {document}=window;
  const panel=publicMomentumPanel(document,game(split('abababab')),'Наши',{fresh:true,rehearsal:true});
  assert.match(panel.textContent,/Тестовый матч/);
  assert.match(panel.textContent,/Это не вероятность победы/);
  assert.match(panel.textContent,/<img src=x>/);
  assert.equal(panel.querySelector('img'),null);
  const sparse=publicMomentumPanel(document,game(split('ab')),'Наши',known);
  assert.match(sparse.textContent,/Недостаточно данных/);
  assert.doesNotMatch(sparse.textContent,/%/);
  assert.equal(publicMomentumPanel(document,game(split('ab')),'Наши',{fresh:false}),null);
  const terms=publicBeginnerPanel(document);
  assert.equal(terms.tagName,'DETAILS');
  assert.match(terms.textContent,/Либеро/);
 }finally{window.close();}
});

test('speech only emits opted-in, fresh single-rally updates and never replays snapshots or corrections',()=>{
 const {window}=new JSDOM('');
 try{
  const spoken=[];let cancels=0;
  const api=createPublicLiveVoice({document:window.document,synthesis:{speak:x=>spoken.push(x),cancel:()=>cancels++},Utterance:class{constructor(text){this.text=text;}}});
  const update=(s,options={})=>api.update({match:game(split(s)),team:'Наши',fresh:true,incremental:true,...options});
  const btn=api.panel.querySelector('button'), slider=api.panel.querySelector('input');
  assert.equal(api.supported,true);
  assert.equal(btn.getAttribute('aria-pressed'),'false');
  assert.equal(update('a'),false);
  assert.equal(update('ab'),false);
  btn.click();
  slider.value='25';slider.oninput();
  assert.equal(update('aba'),true);
  assert.equal(spoken[0].volume,.25);
  assert.equal(spoken[0].lang,'ru-RU');
  assert.match(spoken[0].text,/Счёт 2 — 1/);
  assert.equal(update('aba'),false);
  assert.equal(update('abaa',{fresh:false}),false);
  assert.equal(cancels,1);
  assert.equal(update('abaaa',{incremental:false}),false);
  assert.equal(update('abaa'),false); // correction
  assert.equal(update('abaaa'),false); // already seen at reconnect
  assert.equal(update('abaaab'),true);
  assert.equal(update('abaaabab'),false); // missed two points
  assert.equal(spoken.length,2);
  slider.value='0';slider.oninput();
  assert.equal(update('abaaababa'),false);
  btn.click();
  assert.equal(slider.disabled,true);
  assert.equal(update('abaaababab'),false);
  assert.equal(spoken.length,2);
  assert.equal(api.panel.querySelector('img'),null);
 }finally{window.close();}
});

test('actual live entry connects voice and momentum to the viewer stream',async()=>{
 const {window}=new JSDOM('<header id="connection"></header><nav id="portal-nav"></nav><main id="portal"></main>',{url:'https://example.com/live/',pretendToBeVisual:true});
 const restore={document:globalThis.document,window:globalThis.window,location:globalThis.location,EventSource:globalThis.EventSource};
 const spoken=[];
 Object.assign(window,{speechSynthesis:{speak:x=>spoken.push(x),cancel:()=>{}},SpeechSynthesisUtterance:class{constructor(text){this.text=text;}}});
 let source;
 Object.assign(globalThis,{document:window.document,window,location:window.location,EventSource:class {
  constructor(){source=this;this.listeners={};}
  addEventListener(name,fn){this.listeners[name]=fn;}
  close(){}
 }});
 const now=Date.now();
 const push=sequence=>{const sample=game(split(sequence));source.listeners.put({type:'put',data:JSON.stringify({path:'/',data:{schema:1,team:'Наши',updatedAt:now,match:{...sample,opponent:'Гости',startedAt:now-6000,setsWon:{ours:0,theirs:0},sets:[],serve:'ours',colors:{ours:'blue',theirs:'red'},events:sample.events.map(x=>({...x,actor:x.side,kind:'ace'}))}}})});};
 const audio=()=>window.document.querySelector('.fan-live-audio button');
 try{
  await import('../js/public-view.js?live-insight-entry');
  source.onopen();push('abaababa');
  window.document.querySelector('[data-live-match-tab=stats]').click();
  assert.match(window.document.querySelector('.fan-momentum').textContent,/игровая инициатива/i);
  assert.match(window.document.querySelector('.fan-momentum').textContent,/%/);
  window.document.querySelector('[data-live-match-tab=overview]').click();
  assert.equal(spoken.length,0);
  audio().click();push('abaababaa');
  assert.equal(spoken.length,1);
  source.onerror();assert.equal(window.document.querySelector('.fan-momentum'),null);
  source.onopen();push('abaababaab');assert.equal(spoken.length,1);
  push('abaababaaba');assert.equal(spoken.length,2);
  window.document.querySelector('#portal-nav [data-tab=matches]').click();window.document.querySelector('#portal [data-tab=schedule]').click();
  push('abaababaabab');assert.equal(spoken.length,2);
 }finally{
  window.dispatchEvent(new window.Event('pagehide'));
  window.close();Object.assign(globalThis,restore);
 }
});
