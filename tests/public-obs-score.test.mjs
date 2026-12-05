import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {obsDisplay,mountObsScore} from '../js/public-obs-score.js';
import {primaryPortal,portalAddress,readPortal} from '../js/public-portal.js';

const html=readFileSync(new URL('../live/obs.html',import.meta.url),'utf8');
const now=Date.now();
const match={id:'match',opponent:'<img src=x>',startedAt:now-120000,status:'live',set:2,setsWon:{ours:1,theirs:0},score:{ours:17,theirs:13},serve:'ours'};
const snapshot={schema:1,team:'Школа',updatedAt:now,match};
function make(search=''){
 const win=new JSDOM(html,{url:'https://example.com/teachapp/live/obs.html'+search}).window,sources=[];
 const connect=url=>{
  const events=new Map(),s={url,close(){this.closed=true;},addEventListener(k,f){events.set(k,f);},
   notify(k,path='/',data=null){events.get(k)?.({type:k,data:JSON.stringify({path,data})});}};
  sources.push(s);return s;
 };
 const app=mountObsScore({win,connect,clock:()=>now});
 const text=sel=>win.document.querySelector(sel).textContent;
 return {win,sources,text,close(){app.stop();win.close();}};
}

test('published scores are projected without false LIVE, timer and media capabilities',()=>{
 const data=readPortal(snapshot);
 assert.deepEqual(obsDisplay(data,{online:true,confirmed:true,now}).scores,[17,13]);
 assert.equal(obsDisplay(data,{online:true,confirmed:true,now}).status,'LIVE');
 assert.equal(obsDisplay(data,{online:true,confirmed:false,now}).status,'НЕТ СВЯЗИ');
 assert.equal(obsDisplay(data,{online:true,confirmed:true,now:now+91_000}).status,'СЧЁТ НЕ ОБНОВЛЯЕТСЯ');
 assert.equal(obsDisplay(data,{online:true,confirmed:true,now:now-61_000}).state,'stale');
 assert.deepEqual(obsDisplay(readPortal({...snapshot,match:{...match,status:'finished',setsWon:{ours:3,theirs:1}}}),{online:true,confirmed:true,now}).scores,[3,1]);
 assert.equal(obsDisplay(readPortal({...snapshot,match:null}),{online:true,confirmed:true,now}).status,'ОЖИДАНИЕ МАТЧА');
});

test('stream reads one known public portal, ignores reconnect patches and clears on revocation',()=>{
 const {win,sources,text,close}=make();
 try{
  assert.equal(sources[0].url,portalAddress(primaryPortal.origin,primaryPortal.owner,primaryPortal.slug));
  assert.equal(new URL(sources[0].url).search,'');
  const source=sources[0];source.onopen();
  source.notify('patch','/match/score',{ours:15});assert.equal(text('[data-score=ours]'),'—');
  source.notify('put','/',snapshot);
  assert.equal(text('[data-status]'),'LIVE');assert.equal(text('[data-score=ours]'),'17');
  assert.equal(text('[data-name=theirs]'),'<img src=x>');assert.equal(win.document.querySelectorAll('img').length,1);
  source.notify('patch','/',{'match/score/ours':18,'updatedAt':now+100});
  assert.equal(text('[data-score=ours]'),'18');
  source.notify('put','/match/__proto__/polluted',true);assert.equal(Object.prototype.polluted,undefined);
  source.onerror();assert.equal(text('[data-status]'),'НЕТ СВЯЗИ');
  source.onopen();source.notify('patch','/match/score',{ours:20});
  assert.equal(text('[data-score=ours]'),'18');assert.equal(text('[data-status]'),'НЕТ СВЯЗИ');
  source.notify('put','/',{...snapshot,updatedAt:now+200});assert.equal(text('[data-status]'),'LIVE');
  source.notify('put','/',null);assert.equal(text('[data-score=ours]'),'—');
  source.notify('put','/',snapshot);source.notify('auth_revoked');
  assert.equal(text('[data-score=ours]'),'—');assert.equal(text('[data-status]'),'ЭФИР НЕДОСТУПЕН');assert.ok(source.closed);
  assert.equal(win.localStorage.length,0);
 }finally{close();}
});

test('bogus query or hash performs zero connections and the shell forbids embedded media',()=>{
 for(const bad of ['?db=https://evil.example/','?match=unreviewed','#match']){
  const {sources,text,close}=make(bad);
  try{assert.deepEqual(sources,[]);assert.equal(text('[data-status]'),'НЕКОРРЕКТНАЯ ССЫЛКА');}finally{close();}
 }
 assert.match(html,/default-src 'none'/);
 assert.match(html,/media-src 'none'/);
 assert.match(html,/connect-src https:\/\/teachapp-96626-default-rtdb\.europe-west1\.firebasedatabase\.app;/);
 assert.doesNotMatch(html,/<(?:video|audio|iframe|form)\b/i);
});
