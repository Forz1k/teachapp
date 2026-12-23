import {makeRehearsal,installRehearsal} from '../tools/volley-lab/fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {rehearsalKey} from '../js/volleyball.js';
import {COURT_CANDIDATE} from '../js/public-court-data.js';
import {primaryPortal,rehearsalLink,localRehearsalLink,localRehearsalSnapshot,rehearsalSlug,rehearsalProjection,readRehearsalPortal,viewerTarget} from '../js/public-portal.js';
import {writeRehearsalSnapshot,syncPortalMatch,setRehearsalPublicEnabled,rehearsalPublicEnabled} from '../js/public-publisher.js';
const d=makeRehearsal({short:true,id:'fixture',now:new Date('2026-12-02T09:00:00Z')});
test('rehearsal route is isolated from main and strips result/fixture targets',()=>{
 const url=rehearsalLink('https://example.com/teachapp/',d.id),route=viewerTarget(url+'&match=real&fixture=real');
 assert.equal(route.testId,d.id);assert.equal(route.primary,false);assert.equal(route.share,url);
 assert.notEqual(route.address,viewerTarget('https://example.com/teachapp/live/').address);
 assert.ok(rehearsalSlug(d.id).startsWith(primaryPortal.slug+'-rehearsal-'));
 assert.throws(()=>rehearsalSlug('../bad'));
});
test('local rehearsal route uses only a matching synthetic draft and tracks its actual current court',async()=>{
 const {detailEvent}=await import('../js/match-protocol.js');
 const local=viewerTarget(localRehearsalLink('https://example.com/teachapp/',d.id));
 assert.equal(local.deviceTest,true);
 assert.equal(viewerTarget(rehearsalLink('https://example.com/teachapp/',d.id)).deviceTest,undefined);
 assert.equal(viewerTarget('https://example.com/teachapp/live/?device-test=1').deviceTest,undefined);
 let state=d;const storage={getItem:key=>{assert.equal(key,rehearsalKey);return JSON.stringify(state);}};
 assert.equal(localRehearsalSnapshot(storage,'test-other'),null);
 assert.deepEqual(localRehearsalSnapshot(storage,d.id).match.court.ours,[1,2,3,4,5,6]);
 state=detailEvent(state,{type:'sub',side:'ours',out:'test-a-1',in:'test-a-7'});
 state=detailEvent(state,{type:'changeEnds'});
 const result=localRehearsalSnapshot(storage,d.id);
 assert.deepEqual(result.match.court.ours,[7,2,3,4,5,6]);
 assert.equal(result.match.court.left,'theirs');
 assert.doesNotMatch(JSON.stringify(result),/Игрок А|test-a-7/);
 state={...state,teamId:'real'};
 assert.equal(localRehearsalSnapshot(storage,d.id),null);
 assert.equal(localRehearsalSnapshot({getItem(){throw Error('disabled');}},d.id),null);
});
test('rehearsal projection only includes synthetic public match, no archive or schedule',()=>{
 const p=rehearsalProjection(d);assert.equal(p.team,'ТЕСТ · Синие');assert.equal(p.match.id,d.id);assert.deepEqual(p.archive,[]);assert.deepEqual(p.schedule,[]);
 assert.equal(readRehearsalPortal(p,d.id).match.id,d.id);assert.equal(readRehearsalPortal(p,'test-other'),null);
 assert.equal(readRehearsalPortal({...p,team:'Real'},d.id),null);
 assert.equal(readRehearsalPortal({...p,archive:[{id:'real'}]},d.id),null);
 assert.throws(()=>rehearsalProjection({...d,teamId:'real'}));
 assert.equal(syncPortalMatch(d,{start:true}),false);
});
test('conditional test publication never replaces unexpected data, clear is scoped',async()=>{
 const p=rehearsalProjection(d);let remote=null,ops=[];
 const client={readVersion:async()=>({data:remote,etag:'v'}),write:async(data,etag)=>{ops.push(['write',etag]);remote=data;return {data};},remove:async etag=>{ops.push(['remove',etag]);remote=null;}};
 await writeRehearsalSnapshot(client,d);assert.equal(remote.match.id,d.id);assert.equal(remote.match.court,undefined);
 await writeRehearsalSnapshot(client,d,{clear:true});assert.deepEqual(ops,[['write','v'],['remove','v']]);
 await writeRehearsalSnapshot(client,d,{clear:true});assert.equal(ops.length,2);
 remote={...p,team:'Real'};await assert.rejects(writeRehearsalSnapshot(client,d),/другие данные/);await assert.rejects(writeRehearsalSnapshot(client,d,{clear:true}),/другие данные/);assert.equal(ops.length,2);
});
test('opt-in is scoped to one draft',()=>{
 const m=new Map(),storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
 assert.equal(rehearsalPublicEnabled(d.id,storage),false);setRehearsalPublicEnabled(d.id,true,storage);assert.equal(rehearsalPublicEnabled(d.id,storage),true);assert.equal(rehearsalPublicEnabled('test-other',storage),false);setRehearsalPublicEnabled(d.id,false,storage);assert.equal(m.size,0);
});

test('test viewer reuses public sections with isolated samples and clears on delete',async()=>{
 const {JSDOM}=await import('jsdom');
 const {detailEvent}=await import('../js/match-protocol.js');
 const dom=new JSDOM('<a class="brand"><strong id="brand-team"></strong></a><header id="connection"></header><nav id="portal-nav"></nav><button id="fan-notices"></button><button id="fan-open-news"></button><main id="portal"></main>',{url:rehearsalLink('http://127.0.0.1/teachapp/',d.id)});
 const w=dom.window;Object.assign(globalThis,{document:w.document,window:w,location:w.location});installRehearsal();let stream;
 globalThis.EventSource=class{constructor(url){this.url=url;this.listeners={};stream=this;}addEventListener(type,fn){this.listeners[type]=fn;}close(){}emit(data){this.listeners.put({type:'put',data:JSON.stringify({path:'/',data})});}};
 try{
  await import('../js/public-view.js?rehearsal-test=1');stream.onopen();
  const noNetwork=globalThis.fetch;
  let externalRequests=0;
  globalThis.fetch=async()=>{externalRequests++;throw Error('Viewer demo must not contact a production API');};
  stream.emit(rehearsalProjection(d));assert.match(document.querySelector('#portal').textContent,/Расстановка ещё не опубликована/);assert.equal(document.querySelector('.fan-court'),null);
  const nav=key=>{
   if(key==='news'){document.querySelector('#fan-open-news').click();return;}
   if(['schedule','results'].includes(key))document.querySelector('#portal-nav [data-tab=matches]').click();
   document.querySelector('[data-tab="'+key+'"]').click();
  };
  nav('schedule');assert.match(document.querySelector('#portal').textContent,/ТЕСТ · Зелёные/);
  const fixture=document.querySelector('[data-tab="schedule"]');
  assert.equal(fixture.getAttribute('aria-current'),'page');
  assert.match(document.querySelector('.fixture a').href,/fixture=test-fixture-demo-fixture/);
  nav('news');assert.match(document.querySelector('#portal').textContent,/ТЕСТ · Анонс кубка/);
  nav('tournaments');assert.match(document.querySelector('#portal').textContent,/ТЕСТ · Кубок/);
  nav('results');assert.match(document.querySelector('#portal').textContent,/ТЕСТ · Красные/);
  [...document.querySelectorAll('button')].find(x=>x.textContent==='Загрузить расширенный архив').click();
  assert.match(document.querySelector('#portal').textContent,/Загружен вымышленный архив теста/);
  nav('overview');assert.ok(document.querySelector('.fan-reaction-panel'));
  document.querySelector('[data-live-match-tab="lineup"]').click();
  assert.match(document.querySelector('#fan-match-panel').textContent,/Пример на вымышленных номерах/);
  for(let i=0;i<100&&!document.querySelector('.fan-court button[data-zone]');i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(document.querySelectorAll('.fan-court button[data-zone]').length,12);
  assert.equal(externalRequests,0);globalThis.fetch=noNetwork;
  const target=viewerTarget(w.location.href);let wire=null;
  await writeRehearsalSnapshot({readVersion:async()=>({data:null,etag:'fixture'}),write:async data=>{wire=data;return {data};}},d,{courtCapability:COURT_CANDIDATE});
  assert.ok(stream.url.startsWith(target.address));
  assert.deepEqual(Object.keys(wire.match.court).sort(),['left','ours','theirs','version']);
  stream.emit(wire);
  const court=document.querySelector('.fan-court');
  assert.equal(court.querySelectorAll('button[data-zone]').length,12);
  court.querySelector('button[data-zone="1"]').click();
  assert.match(court.querySelector('.fan-court-detail').textContent,/зона P1/);
  assert.doesNotMatch(document.querySelector('#portal').textContent,/Расстановка ещё не опубликована/);
  assert.equal(document.querySelector('#portal-nav').hidden,false);assert.match(document.querySelector('.live-court-tag').textContent,/LIVE/);assert.equal(document.querySelector('.hero'),null);
  const next=detailEvent(d,{type:'rally',side:'ours',kind:'ace',player:'test-a-1'});stream.emit(rehearsalProjection(next));
  assert.match(document.querySelector('.fan-commentary').textContent,/Эйс/);assert.equal(document.querySelector('.team-score').textContent,'1');assert.equal(document.querySelector('.prediction-card'),null);
  assert.equal(document.querySelector('#fan-notices').hidden,false);assert.equal(document.querySelector('.brand').href,'http://127.0.0.1/teachapp/live/');
  stream.emit(null);assert.match(document.querySelector('#portal').textContent,/ТЕСТ · Эфир не опубликован/);assert.equal(document.querySelector('.team-score'),null);
 }finally{delete globalThis.__teachappRehearsal;w.dispatchEvent(new w.Event('pagehide'));w.close();}
});

test('device test viewer retains actual side and substitution changes without the server stream',async()=>{
 const {JSDOM}=await import('jsdom');
 const {detailEvent}=await import('../js/match-protocol.js');
 const w=new JSDOM('<a class="brand"><strong id="brand-team"></strong></a><header id="connection"></header><nav id="portal-nav"></nav><main id="portal"></main>',
  {url:localRehearsalLink('http://127.0.0.1/teachapp/',d.id)}).window;
 Object.assign(globalThis,{document:w.document,window:w,location:w.location});installRehearsal();
 const previousEventSource=globalThis.EventSource,previousFetch=globalThis.fetch;
 let external=0;
 globalThis.EventSource=class{constructor(){external++;throw Error('Network is forbidden in device test');}};
 globalThis.fetch=async()=>{external++;throw Error('Network is forbidden in device test');};
 const store=state=>{
  if(state)w.localStorage.setItem(rehearsalKey,JSON.stringify(state));
  else w.localStorage.removeItem(rehearsalKey);
  w.dispatchEvent(new w.StorageEvent('storage',{key:rehearsalKey,storageArea:w.localStorage}));
 };
 try{
  store(d);
  await import('../js/public-view.js?device-test=1');
  await new Promise(resolve=>setTimeout(resolve,30));
  document.querySelector('[data-live-match-tab="lineup"]').click();
  assert.match(document.querySelector('.fan-court-half[data-side="ours"] button[data-zone="1"]').textContent,/№1/);
  const updated=detailEvent(detailEvent(d,{type:'sub',side:'ours',out:'test-a-1',in:'test-a-7'}),{type:'changeEnds'});
  store(updated);
  assert.equal(document.querySelector('.fan-court-half').dataset.side,'theirs');
  assert.match(document.querySelector('.fan-court-half[data-side="ours"] button[data-zone="1"]').textContent,/№7/);
  store(null);
  assert.equal(document.querySelector('.fan-court'),null);
  assert.match(document.querySelector('#portal').textContent,/Матч не открыт на этом устройстве/);
  assert.equal(external,0);
 }finally{
  globalThis.EventSource=previousEventSource;globalThis.fetch=previousFetch;
  delete globalThis.__teachappRehearsal;w.dispatchEvent(new w.Event('pagehide'));w.close();
 }
});

test('hosted viewer refuses rehearsal URLs before starting a feed, even with an injected provider',async()=>{
 const {JSDOM}=await import('jsdom');
 const w=new JSDOM('<a class="brand"></a><header id="connection"></header><nav id="portal-nav"></nav><main id="portal"></main>',
  {url:rehearsalLink('https://live.myteachapp.ru/',d.id)}).window;
 Object.assign(globalThis,{document:w.document,window:w,location:w.location});
 const old=globalThis.EventSource;let calls=0;
 globalThis.EventSource=class{constructor(){calls++;}};
 globalThis.__teachappRehearsal={makeRehearsal,examples:()=>null,media:()=>null,exampleCourt:()=>null};
 try{
  await import('../js/public-view.js?production-rehearsal-fence');
  assert.match(w.document.querySelector('main').textContent,/доступен на закрытом стенде/);
  assert.equal(calls,0);
 }finally{delete globalThis.__teachappRehearsal;globalThis.EventSource=old;w.close();}
});

test('hosted same-origin test uses only local draft, even without a lab provider',async()=>{
 const {JSDOM}=await import('jsdom');
 const w=new JSDOM('<a class="brand"></a><header id="connection"></header><nav id="portal-nav"></nav><main id="portal"></main>',{url:localRehearsalLink('https://example.com/teachapp/',d.id)}).window;
 Object.assign(globalThis,{document:w.document,window:w,location:w.location});delete globalThis.__teachappRehearsal;
 const oldStream=globalThis.EventSource,oldFetch=globalThis.fetch;let external=0;
 globalThis.EventSource=class{constructor(){external++;throw Error('External feed forbidden');}};
 globalThis.fetch=async()=>{external++;throw Error('External API forbidden');};
 try{
  w.localStorage.setItem(rehearsalKey,JSON.stringify(d));
  await import('../js/public-view.js?hosted-device-rehearsal');
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.match(w.document.querySelector('main').textContent,/ТЕСТОВЫЙ МАТЧ/);
  // The actual court renders live-court-points instead of the legacy hero's team-score.
  const scores=()=>[...w.document.querySelectorAll('.live-court-points,.team-score')].map(n=>n.textContent);
  assert.deepEqual(scores(),['0','0']);
  const {detailEvent}=await import('../js/match-protocol.js');
  const next=detailEvent(d,{type:'rally',side:'ours',kind:'ace',player:'test-a-1'});
  w.localStorage.setItem(rehearsalKey,JSON.stringify(next));
  w.dispatchEvent(new w.StorageEvent('storage',{key:rehearsalKey,storageArea:w.localStorage}));
  assert.deepEqual(scores().sort(),['0','1']);
  w.localStorage.removeItem(rehearsalKey);w.dispatchEvent(new w.StorageEvent('storage',{key:rehearsalKey,storageArea:w.localStorage}));
  assert.match(w.document.querySelector('main').textContent,/Матч не открыт на этом устройстве/);
  assert.equal(external,0);
 }finally{globalThis.EventSource=oldStream;globalThis.fetch=oldFetch;w.dispatchEvent(new w.Event('pagehide'));w.close();}
});
