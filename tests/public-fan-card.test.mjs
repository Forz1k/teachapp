import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createLocalFanCard,localFanCardPanel} from '../js/public-fan-card.js';

const start=1_900_000_000_000;
const fixture={id:'planned_1',startAt:start,opponent:'Команда гостей'};
const opens=fixture=>({schedule:[fixture]});
const closed=(fixture,extras={})=>({schedule:[],match:{id:'actual_'+fixture.id,scheduledId:fixture.id,status:'finished',opponent:fixture.opponent,startedAt:fixture.startAt,setsWon:{ours:3,theirs:1},...extras}});
const authorized={confirmed:true};
function mock(){
 const rows=new Map(),storage={getItem:key=>rows.get(key)??null,setItem:(key,val)=>rows.set(key,val),removeItem:key=>rows.delete(key)};
 let t=start-60_000;
 const clock=()=>t,set=value=>{t=value;};
 const card=createLocalFanCard({storage,scope:'demo',clock});
 return {rows,storage,clock,set,card};
}
test('device-only card is voluntary, scoped, persists one latest prediction and deletes completely',()=>{
 const {card,rows,storage,clock}=mock();
 assert.equal(card.enabled(),false);
 assert.throws(()=>card.predict(opens(fixture),fixture.id,{winner:'ours'},authorized),/карточку/);
 assert.equal(rows.size,0);
 card.enable();
 card.predict(opens(fixture),fixture.id,{winner:'ours'},authorized);
 card.predict(opens(fixture),fixture.id,{winner:'theirs',score:{ours:2,theirs:3}},authorized);
 assert.equal(card.summary().entries.length,1);
 assert.equal(card.summary().entries[0].winner,'theirs');
 assert.deepEqual(card.summary().badges,['Первый прогноз']);
 assert.equal(createLocalFanCard({storage,scope:'other',clock}).enabled(),false);
 assert.equal(createLocalFanCard({storage,scope:'demo',clock}).summary().entries.length,1);
 card.remove();
 assert.equal(rows.size,0);
 assert.equal(card.enabled(),false);
});
test('refuses late, duplicate fixtures, untrusted or rehearsal prediction and scores inconsistent with the winner',()=>{
 const {card,set}=mock();card.enable();
 const pick={winner:'ours'};
 assert.throws(()=>card.predict(opens(fixture),fixture.id,pick),/свежие/);
 assert.throws(()=>card.predict(opens(fixture),fixture.id,pick,{...authorized,rehearsal:true}),/свежие/);
 assert.throws(()=>card.predict({schedule:[fixture,{...fixture}]},fixture.id,pick,authorized),/закрыт/);
 assert.throws(()=>card.predict({...opens(fixture),match:closed(fixture,{status:'live'}).match},fixture.id,pick,authorized),/закрыт/);
 assert.throws(()=>card.predict(opens(fixture),fixture.id,{winner:'ours',score:{ours:1,theirs:3}},authorized),/счёт/);
 set(start);assert.throws(()=>card.predict(opens(fixture),fixture.id,pick,authorized),/закрыт/);
 assert.equal(card.summary().entries.length,0);
});
test('awards only an exact fixture with a confirmed final; correction reverses points, revocation clears facts',()=>{
 const {card,set}=mock();card.enable();
 card.predict(opens(fixture),fixture.id,{winner:'ours',score:{ours:3,theirs:1}},authorized);
 set(start+60000);
 for(const [sample,options] of [
  [closed(fixture,{scheduledId:'unrelated'}),authorized],
  [closed(fixture,{status:'live'}),authorized],
  [closed(fixture,{opponent:'Другая команда'}),authorized],
  [closed(fixture,{startedAt:start-60001}),authorized],
  [closed(fixture,{setsWon:{ours:2,theirs:2}}),authorized],
  [closed(fixture),{...authorized,rehearsal:true}],
  [closed(fixture),{confirmed:false}]
 ])assert.equal(card.observe(sample,options),false);
 assert.equal(card.summary().points,0);
 assert.equal(card.observe(closed(fixture),authorized),true);
 assert.equal(card.observe(closed(fixture),authorized),false);
 assert.equal(card.summary().points,3);
 assert.deepEqual(card.summary().badges,['Первый прогноз','Точный счёт']);
 card.observe(closed(fixture,{setsWon:{ours:3,theirs:2}}),authorized);
 assert.equal(card.summary().points,1);
 card.observe(closed(fixture,{setsWon:{ours:0,theirs:3}}),authorized);
 assert.equal(card.summary().points,0);
 assert.equal(card.summary().settled,1);
 card.observe(null,authorized);
 assert.equal(card.summary().settled,0);assert.equal(card.enabled(),true);
});
test('invalidates a changed or removed fixture during verified schedule updates',()=>{
 const {card}=mock();card.enable();
 card.predict(opens(fixture),fixture.id,{winner:'ours'},authorized);
 assert.equal(card.observe(opens({...fixture,startAt:start+120000}),authorized),true);
 assert.equal(card.summary().entries.length,0);
 card.predict(opens(fixture),fixture.id,{winner:'ours'},authorized);
 assert.equal(card.observe({schedule:[]},authorized),true);
 assert.equal(card.summary().entries.length,0);
});
test('actual fan card DOM shows consent, exact prediction and local deletion without network or HTML injection',()=>{
 const {card,set}=mock();const dom=new JSDOM('',{url:'https://synthetic.example'});
 const {document}=dom.window,malicious={...fixture,opponent:'<img src=x>'};
 const opts={snapshot:opens(malicious),fixtureId:fixture.id,team:'Гимназия №26',...authorized};
 const root=localFanCardPanel(document,card,opts);document.body.append(root);
 const btn=text=>[...root.querySelectorAll('button')].find(x=>x.textContent===text);
 assert.match(root.textContent,/Только в этом браузере/);
 assert.equal(root.querySelector('select'),null);
 btn('Включить локальную карточку').click();
 assert.equal(root.querySelector('img'),null);
 root.querySelectorAll('select')[1].value='3:1';
 btn('Сохранить прогноз').click();
 assert.match(root.textContent,/Первый прогноз/);
 set(start+60000);card.observe(closed(malicious),authorized);
 const stats=localFanCardPanel(document,card,{...opts,snapshot:closed(malicious)});
 assert.match(stats.textContent,/Угадан точный счёт/);
 assert.match(stats.textContent,/Очки: 3/);
 assert.equal(stats.querySelector('img'),null);
 assert.equal(stats.querySelector('select'),null);
 assert.equal(localFanCardPanel(document,card,{...opts,rehearsal:true}),null);
 btn('Удалить локальную карточку').click();assert.equal(card.enabled(),false);
 dom.window.close();
});

test('keeps at most 60 current predictions and does not award an invalid or future match result',()=>{
 const {card,rows}=mock();card.enable();
 for(let i=0;i<61;i++){
  const f={...fixture,id:'match_'+i};
  card.predict(opens(f),f.id,{winner:'ours'},authorized);
 }
 const entries=card.summary().entries;
 assert.equal(entries.length,60);assert.equal(entries[0].id,'match_60');
 const f={...fixture,id:entries[0].id};
 assert.equal(card.observe({...closed(f),schedule:entries.map(x=>({id:x.id,opponent:x.opponent,startAt:x.startAt}))},authorized),false);
 assert.equal(card.summary().points,0);
 rows.set([...rows.keys()][0],'{"schema":1,"entries":[{}]}');
 assert.deepEqual(card.summary(),{enabled:false,points:0,badges:[],settled:0,entries:[]});
});

test('primary viewer opts in, closes first serve forecast at preparation, settles exact result and forgets on revoke',async()=>{
 const dom=new JSDOM('<header id="connection"></header><nav id="portal-nav"></nav><main id="portal"></main>',{url:'https://example.com/live/'});
 const win=dom.window,{document}=win,saved={window:globalThis.window,document:globalThis.document,location:globalThis.location,EventSource:globalThis.EventSource};
 const clock=Date.now,realNow=clock();let now=realNow,source;
 Date.now=()=>now;
 Object.assign(globalThis,{window:win,document,location:win.location,EventSource:class{
  constructor(){source=this;this.handlers={};}
  addEventListener(key,fn){this.handlers[key]=fn;}
  close(){}
 }});
 const slot={id:'planned_1',opponent:'Команда гостей',startAt:realNow+60_000};
 const base=()=>({schema:1,team:'Наши',updatedAt:now,schedule:[slot]});
 const feed=x=>source.handlers.put({type:'put',data:JSON.stringify({path:'/',data:x})});
 const panel=()=>document.querySelector('.fan-local-card');
 const btn=name=>[...panel().querySelectorAll('button')].find(x=>x.textContent===name);
 try{
  await import('../js/public-view.js?local-fan-card-entry');
  source.onopen();feed(base());
  assert.equal(panel().querySelector('select'),null);
  assert.equal([...Array(win.localStorage.length)].map((_,i)=>win.localStorage.key(i)).filter(k=>k.includes('fan-card')).length,0);
  btn('Включить локальную карточку').click();
  panel().querySelectorAll('select')[1].value='3:1';
  btn('Сохранить прогноз').click();
  assert.match(panel().textContent,/Первый прогноз/);
  feed({...base(),preMatch:{state:'toss',opponent:slot.opponent,scheduledId:slot.id,expiresAt:now+120_000}});
  assert.equal(btn('Сохранить прогноз'),undefined);
  now=slot.startAt+100;
  const final={...closed(slot).match,set:4,score:{ours:25,theirs:18},serve:'ours'};
  feed({...base(),schedule:[],match:final});
  assert.match(panel().textContent,/Очки: 3/);
  source.handlers.cancel();
  assert.equal(panel(),null);
  assert.equal(createLocalFanCard({storage:win.localStorage,scope:'gym26-primary'}).summary().entries.length,0);
 }finally{
  win.dispatchEvent(new win.Event('pagehide'));
  win.close();Date.now=clock;Object.assign(globalThis,saved);
 }
});
