import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {fanResults,resultSummary} from '../js/public-portal.js';
test('Страница зрителя переключается по опубликованным данным, не интерпретирует HTML',async()=>{
 const dom=new JSDOM('<meta name="theme-color" content="#171517"><header id="connection"></header><p id="score-announcement" role="status"></p><a class="brand"><img id="fan-brand-mark" alt="" src="../icons/fan-crest.svg"><strong id="brand-team"></strong></a><span id="footer-team"></span><nav id="portal-nav"></nav><button id="theme"></button><button id="fan-motion"></button><main id="portal"></main>',{url:'https://example.com/teachapp/live/?db=https%3A%2F%2Fdemo.firebaseio.com&owner=uid&team=slug'});
 const w=dom.window;Object.assign(globalThis,{document:w.document,window:w,location:w.location});
 const animations=[];w.Element.prototype.animate=function(frames,options){animations.push({side:this.dataset.scoreSide||null,cls:this.className,frames,options});return {};};
 let stream;class FakeEventSource{constructor(url){this.url=url;this.listeners={};stream=this;}addEventListener(type,fn){this.listeners[type]=fn;}close(){this.closed=true;}emit(type,data){this.listeners[type]?.({type,data:JSON.stringify({path:'/',data})});}}
 globalThis.EventSource=FakeEventSource;
 try{
  await import('../js/public-view.js');
  stream.onopen();const payload={schema:1,team:'<img src=x>',updatedAt:Date.now(),schedule:[{id:'a',opponent:'Гости',startAt:Date.now()+60000}],archive:[]};
  stream.emit('put',payload);assert.match(document.body.textContent,/Следующий матч/);assert.equal(document.querySelector('img[src=x]'),null);assert.match(document.querySelector('#fan-brand-mark').src,/fan-brand\.svg$/);assert.equal(document.querySelector('#brand-team').textContent,'<img src=x>');assert.equal(document.querySelector('.brand').getAttribute('aria-label'),'<img src=x> — матч-центр');assert.equal(document.title,'<img src=x> — волейбольный матч-центр');assert.equal(document.querySelector('#footer-team').textContent,'<img src=x>');assert.equal(document.querySelectorAll('.clock strong').length,4);document.querySelector('#portal-nav [data-tab=matches]').click();document.querySelector('#portal [data-tab=schedule]').click();assert.match(document.body.textContent,/Расписание/);assert.equal(document.querySelector('[data-tab=schedule]').getAttribute('aria-current'),'page');assert.equal(document.querySelector('[data-tab=overview]').hasAttribute('aria-current'),false);assert.equal(document.querySelector('#portal h1').textContent,'Расписание');assert.equal(document.querySelector('.clock'),null);document.querySelector('[data-tab=overview]').click();assert.ok(document.querySelector('.clock'));document.querySelector('#theme').click();assert.equal(document.documentElement.dataset.theme,'light');assert.equal(document.querySelector('meta[name="theme-color"]').content,'#f5f2ef');
  stream.emit('put',{...payload,schedule:[{id:'a',opponent:'Гости',startAt:Date.now()-1000}]});assert.match(document.body.textContent,/Ожидаем начала/);
  const match={id:'m',opponent:'Гости',startedAt:Date.now(),status:'live',set:1,score:{ours:4,theirs:3},setsWon:{ours:0,theirs:0},sets:[],serve:'ours',colors:{ours:'blue',theirs:'red'},events:[{set:1,score:'4:3',side:'ours',kind:'tip',actor:'ours',number:8}],stats:[],scheduledId:'a'};
  stream.emit('put',{...payload,match});assert.match(document.body.textContent,/LIVE/);assert.match(document.querySelector('#score-announcement').textContent,/Партия 1: .* 4, Гости 3/);assert.match(document.body.textContent,/№8/);assert.match(document.body.textContent,/Скидка/);assert.match(document.querySelector('.fan-commentary').textContent,/Результативная скидка/);const old=document.querySelector('.hero');stream.listeners.patch({type:'patch',data:JSON.stringify({path:'/',data:{updatedAt:Date.now()+1000}})});assert.equal(document.querySelector('.hero'),old,'heartbeat should not replace scoreboard');assert.match(document.querySelector('.portal-updated').textContent,/Последнее обновление/);animations.length=0;stream.listeners.patch({type:'patch',data:JSON.stringify({path:'/match/score',data:{ours:5}})});assert.match(document.querySelector('.team-score').textContent,/5/);assert.match(document.querySelector('#score-announcement').textContent,/ 5, Гости 3/);assert.deepEqual(animations.filter(x=>x.side).map(x=>x.side),['ours']);document.querySelector('#fan-motion').click();document.querySelector('#fan-motion').click();assert.equal(document.documentElement.dataset.motion,'off');animations.length=0;stream.listeners.patch({type:'patch',data:JSON.stringify({path:'/match/score',data:{ours:6}})});assert.equal(animations.length,0);assert.match(document.querySelector('.team-score').textContent,/6/);stream.onerror();assert.match(document.body.textContent,/Соединение восстанавливается/);assert.equal(document.querySelector('.status-pill').textContent,'ПОСЛЕДНИЙ СЧЁТ');assert.equal(document.querySelector('.status-pill.live'),null);assert.equal(document.querySelector('#score-announcement').textContent,'');stream.onopen();assert.equal(document.querySelector('.status-pill').textContent,'ПОСЛЕДНИЙ СЧЁТ');stream.emit('put',{...payload,updatedAt:Date.now(),match});assert.equal(document.querySelector('.status-pill').textContent,'LIVE');stream.emit('put',{...payload,updatedAt:Date.now()-120000,match});assert.equal(document.querySelector('.status-pill').textContent,'ПОСЛЕДНИЙ СЧЁТ');assert.match(document.body.textContent,/Данные давно не обновлялись/);stream.listeners.patch({type:'patch',data:JSON.stringify({path:'/',data:{updatedAt:Date.now()}})});assert.equal(document.querySelector('.status-pill').textContent,'LIVE');
  stream.emit('put',{...payload,updatedAt:Date.now()+1000,match:{...match,status:'finished',setsWon:{ours:2,theirs:0}}});assert.match(document.body.textContent,/Матч завершён/);
  stream.emit('put',{...payload,schedule:[],archive:[{id:'result_demo',opponent:'Архивный соперник',startedAt:Date.now(),setsWon:{ours:2,theirs:0},sets:[{ours:25,theirs:18},{ours:25,theirs:21}]}]});assert.match(document.querySelector('.hero').textContent,/Последний результат/);assert.match(document.querySelector('.hero').textContent,/Архивный соперник/);document.querySelector('#portal-nav [data-tab=matches]').click();document.querySelector('#portal [data-tab=results]').click();assert.match(document.body.textContent,/25:18/);assert.equal(document.querySelectorAll('.result-card.win .trophy').length,1);assert.equal(document.querySelectorAll('.result-card .set-chip').length,2);assert.ok(document.querySelector('.result-date').textContent);
  const archive=[{id:'result_a',opponent:'Победа А',startedAt:Date.parse('2026-11-20T12:00:00Z'),setsWon:{ours:2,theirs:0},sets:[{ours:25,theirs:18},{ours:25,theirs:21}]},{id:'result_b',opponent:'Победа Б',startedAt:Date.parse('2026-11-19T12:00:00Z'),setsWon:{ours:2,theirs:1},sets:[{ours:25,theirs:18},{ours:23,theirs:25},{ours:15,theirs:10}]},{id:'result_c',opponent:'Поражение В',startedAt:Date.parse('2026-11-18T12:00:00Z'),setsWon:{ours:0,theirs:2},sets:[{ours:20,theirs:25},{ours:18,theirs:25}]}];stream.emit('put',{...payload,schedule:[],archive});assert.match(document.querySelector('.record-streak').textContent,/2 подряд/);assert.equal(document.querySelectorAll('.result-card').length,3);document.querySelector('[data-filter=loss]').click();assert.equal(document.querySelectorAll('.result-card').length,1);assert.equal(document.querySelectorAll('.result-card .trophy').length,0);document.querySelector('[data-filter=win]').click();assert.equal(document.querySelectorAll('.result-card').length,2);assert.equal(document.querySelectorAll('.result-card .trophy').length,2);
  const search=document.querySelector('.archive-search');search.focus();search.value='победа б';search.dispatchEvent(new w.Event('input'));assert.equal(document.querySelectorAll('.result-card').length,1);assert.match(document.querySelector('.result-card').textContent,/Победа Б/);assert.match(document.querySelector('.record-streak').textContent,/2 подряд/);
  stream.emit('put',{...payload,updatedAt:Date.now(),schedule:[],archive:[...archive,{...archive[2],id:'new',opponent:'Другой',startedAt:Date.parse('2026-11-17T12:00:00Z')}]});assert.equal(document.activeElement.className,'archive-search');assert.equal(document.querySelector('.archive-search').value,'победа б');
  [...document.querySelectorAll('button')].find(n=>n.textContent==='Очистить поиск').click();assert.equal(document.querySelectorAll('.result-card').length,2);
  document.querySelector('[data-tab=overview]').click();assert.ok([...document.querySelectorAll('button')].some(n=>n.textContent==='Скачать карточку PNG'));
 }finally{w.dispatchEvent(new w.Event('pagehide'));w.close();}
 assert.equal(stream.closed,true);
});

test('Зрительская страница: название и город команды в шапке, отдельный favicon и закрытая индексация',()=>{const html=readFileSync(new URL('../live/index.html',import.meta.url),'utf8');const dom=new JSDOM(html);try{const d=dom.window.document;assert.equal(d.querySelector('.brand strong').textContent,'Гимназия №26');assert.equal(d.querySelector('.brand small').textContent,'Волейбол · Челябинск');assert.equal(d.querySelector('.brand').textContent.includes('TeachApp'),false);assert.match(d.querySelector('footer').textContent,/Дочерний проект TeachApp/);assert.equal(d.querySelector('footer a[href*="github.com"]'),null);assert.equal(d.querySelector('link[rel=icon]').getAttribute('href'),'../icons/fan-crest.svg');const crest=d.querySelector('.brand #fan-brand-mark');assert.equal(crest.getAttribute('src'),'../icons/fan-crest.svg');assert.equal(crest.alt,'');assert.equal(d.querySelector('meta[name=robots]').content,'noindex,nofollow');assert.ok(d.querySelector('meta[property="og:title"]'));}finally{dom.window.close();}});

test('Серия побед не включает live, дубли и неизвестный порядок матчей одного дня',()=>{const row=(id,date,ours,theirs)=>({id,startedAt:Date.parse(date),setsWon:{ours,theirs},opponent:'Гости',sets:[]});const a=row('result_a','2026-11-20T12:00:00Z',3,0),b=row('result_b','2026-11-19T12:00:00Z',3,2),c=row('result_c','2026-11-18T12:00:00Z',0,3);assert.deepEqual(resultSummary(fanResults({archive:[c,a,b],match:{...a,status:'finished'}})),{win:2,loss:1,draw:0,total:3,streak:2});assert.equal(resultSummary(fanResults({archive:[a,b,c],match:{...row('m','2026-11-21T12:00:00Z',0,0),status:'live'}})).streak,2);assert.equal(resultSummary(fanResults({archive:[a,{...c,startedAt:a.startedAt},b]})).streak,0);const x=row('match_a','2026-11-22T16:00:00Z',2,0),y=row('match_b','2026-11-22T14:00:00Z',0,2);assert.equal(resultSummary(fanResults({archive:[x,y]})).streak,1);});

test('Pinned fixture follows only its published match and scoreboard survives updates',async()=>{
 const dom=new JSDOM('<header id="connection"></header><nav id="portal-nav"></nav><main id="portal"></main>',{url:'https://example.com/live/?fixture=target'});
 const w=dom.window;Object.assign(globalThis,{document:w.document,window:w,location:w.location});let stream;
 globalThis.EventSource=class{constructor(){this.listeners={};stream=this;}addEventListener(type,fn){this.listeners[type]=fn;}close(){}emit(data){this.listeners.put({type:'put',data:JSON.stringify({path:'/',data})});}};
 try{
  await import('../js/public-view.js?fixture-test=1');stream.onopen();
  const payload={schema:1,team:'Команда',updatedAt:Date.now(),schedule:[{id:'target',opponent:'Цель',startAt:Date.now()+600000},{id:'other',opponent:'Другие',startAt:Date.now()+1000}],archive:[]};
  const match={id:'m',opponent:'Другие',startedAt:Date.now(),status:'live',set:1,score:{ours:4,theirs:3},setsWon:{ours:0,theirs:0},sets:[],serve:'ours',colors:{ours:'blue',theirs:'red'},events:[],stats:[],scheduledId:'other'};
  stream.emit({...payload,match});assert.match(document.querySelector('.hero').textContent,/Цель/);assert.ok(document.querySelector('.clock'));assert.equal(document.querySelector('.team-score'),null);
  document.querySelector('.scoreboard-toggle').click();assert.equal(document.body.classList.contains('fan-fullscreen'),true);
  stream.emit({...payload,match:{...match,opponent:'Цель',scheduledId:'target'}});assert.equal(document.querySelector('.team-score').textContent,'4');assert.equal(document.querySelector('.scoreboard-toggle').getAttribute('aria-pressed'),'true');assert.equal(document.querySelector('.match-scoreboard-exit').textContent,'Выйти из табло');assert.equal(document.querySelector('#match-scoreboard').dataset.state,'live');assert.equal(document.querySelector('#portal').hasAttribute('inert'),true);
  document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}));assert.equal(document.body.classList.contains('fan-fullscreen'),false);
  stream.emit({...payload,schedule:[],match:{...match,opponent:'Цель',scheduledId:'target',status:'finished',setsWon:{ours:2,theirs:0}}});assert.match(document.querySelector('.hero').textContent,/Матч завершён/);
  stream.emit({...payload,schedule:[],match});assert.match(document.body.textContent,/Встреча недоступна/);assert.equal(document.querySelector('.team-score'),null);
 }finally{w.dispatchEvent(new w.Event('pagehide'));w.close();}
});

test('Spectator can open a previously unknown season and ignores an older pending response',async()=>{
 const dom=new JSDOM('<header id="connection"></header><nav id="portal-nav"></nav><main id="portal"></main>',{url:'https://example.com/live/'});
 const w=dom.window,originalFetch=globalThis.fetch;Object.assign(globalThis,{document:w.document,window:w,location:w.location});let stream;
 globalThis.EventSource=class{constructor(){this.listeners={};stream=this;}addEventListener(type,fn){this.listeners[type]=fn;}close(){}emit(data){this.listeners.put({type:'put',data:JSON.stringify({path:'/',data})});}};
 const pending=[],capabilityRequests=[];
 globalThis.fetch=(url,options)=>{
  if(url.includes('/publicPortalCapabilities/')){
   capabilityRequests.push({url,options});
   return Promise.resolve(new Response('null',{status:401}));
  }
  if(url.includes('/archiveMigration/'))return Promise.resolve(new Response('null'));
  assert.match(new URL(url).pathname,/^\/publicMatchArchive\//);
  return new Promise(resolve=>pending.push({url,resolve}));
 };
 const wait=()=>new Promise(resolve=>setImmediate(resolve));
 const row=(year,id)=>({id,opponent:'Соперник '+year,startedAt:Date.UTC(year,9,1),setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:21}]});
 const reply=(i,r)=>pending[i].resolve(new Response(JSON.stringify({[String(r.startedAt).padStart(16,'0')+'_'+r.id]:r})));
 try{
  await import('../js/public-view.js?season-test=1');stream.onopen();
  stream.emit({schema:1,team:'Команда',updatedAt:Date.now(),schedule:[],archive:[row(2026,'recent')]});
  document.querySelector('#portal-nav [data-tab=matches]').click();document.querySelector('#portal [data-tab=results]').click();
  const choose=year=>{document.querySelector('.archive-season-year').value=String(year);[...document.querySelectorAll('button')].find(n=>n.textContent==='Загрузить сезон').click();};
  choose(2023);await wait();choose(2024);await wait();assert.equal(pending.length,2);
  assert.equal(capabilityRequests.length,1);assert.equal(new URL(capabilityRequests[0].url).search,'');
  assert.equal(capabilityRequests[0].options.method,undefined);
  assert.doesNotMatch(document.querySelector('.results-panel').textContent,/Проверить связи с турнирами/);
  assert.equal(JSON.parse(new URL(pending[1].url).searchParams.get('startAt')),String(Date.UTC(2024,8,1)).padStart(16,'0')+'_');
  reply(1,row(2024,'old24'));await wait();
  assert.match(document.querySelector('.result-card').textContent,/Соперник 2024/);assert.equal(document.querySelector('.season-filter').value,'2024');
  reply(0,row(2023,'old23'));await wait();assert.equal(document.querySelectorAll('.result-card').length,1);assert.match(document.querySelector('.result-card').textContent,/Соперник 2024/);
  assert.match(document.querySelector('.result-card a').href,/archive=/);
 }finally{globalThis.fetch=originalFetch;w.dispatchEvent(new w.Event('pagehide'));w.close();}
});

test('Viewer flags conflicting loaded archive IDs instead of selecting a date silently',async()=>{
 const dom=new JSDOM('<header id="connection"></header><nav id="portal-nav"></nav><main id="portal"></main>',{url:'https://example.com/live/'});
 const w=dom.window,originalFetch=globalThis.fetch;Object.assign(globalThis,{document:w.document,window:w,location:w.location});let stream;
 globalThis.EventSource=class{constructor(){this.listeners={};stream=this;}addEventListener(t,f){this.listeners[t]=f;}close(){}emit(data){this.listeners.put({type:'put',data:JSON.stringify({path:'/',data})});}};
 const a={id:'duplicate',opponent:'Гости',startedAt:Date.UTC(2026,9,1),setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:20}]},b={...a,startedAt:a.startedAt+3600000};
 const key=r=>String(r.startedAt).padStart(16,'0')+'_'+r.id;
 globalThis.fetch=async url=>url.includes('/archiveMigration/')?new Response('null'):new Response(JSON.stringify({[key(a)]:a,[key(b)]:b}));
 try{await import('../js/public-view.js?duplicate-archive=1');stream.onopen();stream.emit({schema:1,team:'Команда',updatedAt:Date.now(),schedule:[],archive:[]});
  document.querySelector('#portal-nav [data-tab=matches]').click();document.querySelector('#portal [data-tab=results]').click();[...document.querySelectorAll('button')].find(n=>n.textContent==='Загрузить расширенный архив').click();
  await new Promise(r=>setImmediate(r));assert.match(document.body.textContent,/противоречивые записи/);assert.equal(document.querySelectorAll('.result-card').length,0);
 }finally{globalThis.fetch=originalFetch;w.dispatchEvent(new w.Event('pagehide'));w.close();}
});

test('Fan form opens public results and the rally reader keeps the selected point across live updates',async()=>{
 const dom=new JSDOM('<header id="connection"></header><nav id="portal-nav"></nav><main id="portal"></main>',{url:'https://example.com/live/?db=https%3A%2F%2Fdemo.firebaseio.com&owner=owner&team=slug'});
 const w=dom.window;
 Object.assign(globalThis,{document:w.document,window:w,location:w.location});
 let push;
 globalThis.EventSource=class{
  addEventListener(type,receive){if(type==='put')push=data=>receive({type,data:JSON.stringify({path:'/',data})});}
  close(){}
 };
 const result=(i)=>({id:'old'+i,opponent:'Гости '+i,startedAt:Date.now()-i*86400000,setsWon:{ours:2,theirs:1},sets:[]});
 const point=(score,side)=>({set:1,score,side,actor:side,kind:'point'});
 const events=[point('1:0','ours'),point('1:1','theirs'),point('2:1','ours')];
 const match={id:'live1',opponent:'Лицей',startedAt:Date.now(),status:'live',set:1,score:{ours:2,theirs:1},setsWon:{ours:0,theirs:0},serve:'ours',events,sets:[]};
 const snapshot={schema:1,team:'Гимназия',updatedAt:Date.now(),match,schedule:[],archive:[6,2,5,3,1,4].map(result)};
 const slider=()=>document.querySelector('.rally-slider'),shown=()=>document.querySelector('.rally-score').textContent;
 try{
  await import('../js/public-view.js?fan-rally-test');
  push({...snapshot,match:null,schedule:[{id:'next-fixture',opponent:'Гости',startAt:Date.now()+3600000}]});
  const form=[...document.querySelectorAll('.form-match')].map(link=>new URL(link.href));
  assert.deepEqual(form.map(u=>u.searchParams.get('match')),['old1','old2','old3','old4','old5']);
  assert.ok(form.every(u=>u.searchParams.get('team')==='slug'));
  push(snapshot);
  assert.equal(document.querySelector('.form-list'),null,'LIVE does not repeat the season content');
  assert.equal(slider(),null);
  const overview=document.querySelector('[data-live-match-tab=overview]');
  overview.focus();overview.dispatchEvent(new w.KeyboardEvent('keydown',{key:'End',bubbles:true}));
  assert.equal(document.activeElement.dataset.liveMatchTab,'timeline');
  assert.equal(document.querySelector('[data-live-match-tab=timeline]').getAttribute('aria-selected'),'true');
  for(let i=0;i<100&&!slider();i++)await new Promise(r=>setTimeout(r,10));
  assert.ok(slider(),'lazy analytics loads in the selected tab');
  assert.equal(shown(),'2:1');
  slider().focus();slider().value='1';slider().dispatchEvent(new w.Event('input'));
  assert.equal(shown(),'1:1');
  assert.match(slider().getAttribute('aria-valuetext'),/Лицей/);
  const next={...match,events:[...events,point('2:2','theirs')],score:{ours:2,theirs:2}};
  push({...snapshot,match:next});
  assert.equal(shown(),'1:1');
  assert.equal(document.activeElement,slider());
  document.querySelector('.rally-latest').click();assert.equal(shown(),'2:2');
  assert.ok(document.querySelector('.rally-latest').hidden);
  slider().value='0';slider().dispatchEvent(new w.Event('input'));
  push({...snapshot,match:{...next,events:next.events.slice(1)}});
  assert.equal(shown(),'2:2','a point removed from the published window returns to the latest');
  push({...snapshot,match:{...next,events:[]},archive:[]});
  assert.equal(slider(),null);assert.equal(document.querySelector('.form-list'),null);
  push(null);assert.equal(document.querySelector('.team-score'),null);
 }finally{w.dispatchEvent(new w.Event('pagehide'));w.close();}
});

test('Зрительская страница различает загрузку, ошибку подключения, отсутствие публикации и отзыв',async()=>{
 const html=readFileSync(new URL('../live/index.html',import.meta.url),'utf8');const dom=new JSDOM(html,{url:'https://example.com/live/'});const w=dom.window;Object.assign(globalThis,{document:w.document,window:w,location:w.location});let stream;
 globalThis.EventSource=class{constructor(){stream=this;this.listeners={};}addEventListener(k,f){this.listeners[k]=f;}close(){}emit(data){this.listeners.put({type:'put',data:JSON.stringify({path:'/',data})});}};
 try{await import('../js/public-view.js?states-91');const heading=()=>document.querySelector('#portal h1').textContent;assert.equal(heading(),'Матч-центр');stream.onerror();assert.equal(heading(),'Страница недоступна');assert.ok(document.querySelector('.board-actions button'));stream.onopen();assert.equal(heading(),'Матч-центр');stream.emit(null);assert.equal(heading(),'Страница пока не опубликована');assert.equal(document.querySelector('#connection').textContent,'На связи');stream.emit({schema:1,team:'Команда',updatedAt:Date.now(),schedule:[],archive:[]});assert.equal(heading(),'Болей за своих');assert.equal(document.getElementById('brand-team').textContent,'VOLLEY26');assert.equal(document.querySelectorAll('#portal h1').length,1);stream.listeners.auth_revoked();assert.equal(heading(),'Страница недоступна');assert.match(document.querySelector('#portal').textContent,/Доступ отозван/);assert.equal(document.querySelector('#portal-nav').hidden,true);}finally{w.dispatchEvent(new w.Event('pagehide'));w.close();}
});
test('Главная Volley26 показывает одно предматчевое табло, не теряя календарь и обратный отсчёт',async()=>{
 const html=readFileSync(new URL('../live/index.html',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://example.com/live/'}),w=dom.window;
 Object.assign(globalThis,{document:w.document,window:w,location:w.location});let stream;
 globalThis.EventSource=class{constructor(){stream=this;this.listeners={};}addEventListener(k,f){this.listeners[k]=f;}close(){}};
 try{
  await import('../js/public-view.js?single-volley-ticket');stream.onopen();
  const now=Date.now();
  stream.listeners.put({type:'put',data:JSON.stringify({path:'/',data:{schema:1,team:'Команда',updatedAt:now,schedule:[{id:'one-ticket',startAt:now+3600000,opponent:'Команда Рубеж'}],archive:[]}})});
  const ticket=document.querySelector('.v26-design-next');
  assert.match(ticket.textContent,/Команда Рубеж/);
  assert.equal(document.querySelectorAll('.countdown-row').length,1);
  assert.equal(ticket.querySelectorAll('.clock strong').length,4);
  assert.match(ticket.querySelector('.board-actions').textContent,/календарь/iu);
  assert.equal(new URL(ticket.querySelector('.v26-design-cta').href).searchParams.get('fixture'),'one-ticket');
  const menu=document.getElementById('volley26-menu');menu.click();
  assert.equal(menu.getAttribute('aria-expanded'),'true');
  document.querySelector('#portal-nav [data-tab=matches]').click();
  assert.equal(menu.getAttribute('aria-expanded'),'false');
 }finally{w.dispatchEvent(new w.Event('pagehide'));w.close();}
});

test('Некорректная ссылка не выдаёт себя за неопубликованный матч и не копируется',async()=>{
 const html=readFileSync(new URL('../live/index.html',import.meta.url),'utf8');const dom=new JSDOM(html,{url:'https://example.com/live/?db=invalid&private=do-not-share'});const w=dom.window;Object.assign(globalThis,{document:w.document,window:w,location:w.location});
 try{await import('../js/public-view.js?invalid-91');assert.equal(document.querySelector('#portal h1').textContent,'Неверная ссылка');assert.equal(document.querySelector('#share').disabled,true);assert.equal(document.querySelector('.brand').getAttribute('href'),'./');}finally{w.dispatchEvent(new w.Event('pagehide'));w.close();}
});

test('Spectator tournament has its own tab; news and prediction work on public data only',async()=>{
 const html=readFileSync(new URL('../live/index.html',import.meta.url),'utf8');const dom=new JSDOM(html,{url:'https://example.com/live/?db=https%3A%2F%2Fdemo.firebaseio.com&owner=u&team=s'}),w=dom.window;Object.assign(globalThis,{document:w.document,window:w,location:w.location});let stream;const oldFetch=globalThis.fetch;
 globalThis.EventSource=class{constructor(){stream=this;this.listeners={};}addEventListener(k,f){this.listeners[k]=f;}close(){}emit(data){this.listeners.put({type:'put',data:JSON.stringify({path:'/',data})});}};
 const news={publicId:'n1',type:'announcement',title:'Матч в субботу',body:'Анонс',date:'2026-12-01'},tournament={name:'Кубок',system:'league',format:'volleyball',rows:[{name:'Команда',place:1,group:0,played:1,won:1,draw:0,lost:0,points:3},{name:'Гости',place:2,group:0,played:1,won:0,draw:0,lost:1,points:0}],games:[{round:1,group:0,a:'Команда',b:'Гости',date:'2026-12-01',time:'13:00',venue:'Зал',status:'finished',score:'3:1'}]};
 globalThis.fetch=async url=>{assert.match(String(url),/\/publicMedia\//);return new Response(JSON.stringify({schema:1,news:[news],tournament}));};
 const wait=async fn=>{for(let i=0;i<50;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}throw Error('render timeout');};
 try{await import('../js/public-view.js?fan-92');stream.onopen();const snapshot={schema:1,team:'Команда',updatedAt:Date.now(),schedule:[{id:'f1',opponent:'Гости',startAt:Date.now()+600000}],archive:[]};stream.emit(snapshot);assert.equal(document.querySelectorAll('#portal-nav button').length,5);const choices=document.querySelectorAll('.fan-choice-row button');assert.equal(choices.length,2);choices[0].click();assert.match(document.querySelector('.fan-choice-status').textContent,/Ваш выбор: Команда/);document.querySelector('#portal-nav [data-tab=matches]').click();document.querySelector('#portal [data-tab=schedule]').click();assert.ok(document.querySelector('.fixture'));assert.equal(document.querySelector('.tournament-public-table'),null);document.querySelector('[data-tab=tournaments]').click();await wait(()=>document.querySelector('.tournament-public-table'));assert.equal(document.querySelector('[data-tab=tournaments]').getAttribute('aria-current'),'page');assert.equal(document.querySelectorAll('.tournament-public-game').length,1);const status=document.querySelector('[aria-label="Статус игры"]');status.value='scheduled';status.dispatchEvent(new w.Event('change'));assert.equal(document.querySelectorAll('.tournament-public-game').length,0);document.querySelector('#fan-open-news').click();await wait(()=>document.querySelector('.media-news'));assert.match(document.querySelector('.media-news').textContent,/Матч в субботу/);const search=document.querySelector('.news-search');search.value='нет такого';search.dispatchEvent(new w.Event('input'));assert.equal(document.querySelectorAll('.media-news').length,0);stream.emit(null);assert.equal(document.querySelector('.media-news'),null);assert.equal(document.querySelector('.tournament-public-table'),null);}finally{globalThis.fetch=oldFetch;w.dispatchEvent(new w.Event('pagehide'));w.close();}
});

test('the spectator sees toss then ready, and only an explicit live snapshot shows score',async()=>{
 const dom=new JSDOM('<header id="connection"></header><p id="score-announcement"></p><nav id="portal-nav"></nav><main id="portal"></main>',{url:'https://example.com/live/?fixture=a'});
 const w=dom.window;Object.assign(globalThis,{document:w.document,window:w,location:w.location});let stream;
 globalThis.EventSource=class{constructor(){stream=this;this.listeners={};}addEventListener(k,f){this.listeners[k]=f;}close(){}emit(data){this.listeners.put({type:'put',data:JSON.stringify({path:'/',data})});}};
 const now=Date.now(),opponent='Гости',stage={state:'toss',opponent,scheduledId:'a',expiresAt:now+60_000};
 const base={schema:1,team:'Наши',updatedAt:now,schedule:[{id:'a',opponent,startAt:now+50000}],archive:[]};
 try{
  await import('../js/public-view.js?prematch-toss-ready-live');
  stream.onopen();
  const hero=()=>document.querySelector('.hero');
  stream.emit({...base,preMatch:stage});
  assert.equal(hero().querySelector('h1').textContent,'Идёт жеребьёвка');
  assert.equal(hero().querySelector('.team-score'),null);
  assert.match(hero().textContent,/Предматчевая разминка/);
  assert.match(hero().querySelector('.countdown-row').textContent,/До времени по расписанию/);
  assert.equal(document.querySelector('#score-announcement').textContent,'Идёт жеребьёвка');
  stream.emit({...base,preMatch:{...stage,state:'ready'}});
  assert.equal(hero().querySelector('h1').textContent,'Матч подготовлен');
  assert.match(hero().textContent,/Ожидаем начала матча/);
  assert.equal(hero().querySelector('.status-pill.live'),null);
  stream.emit({...base,schedule:[{id:'a',opponent,startAt:now-1}],preMatch:{...stage,state:'ready'}});
  assert.equal(hero().querySelector('.countdown-row'),null);
  assert.equal(hero().querySelector('.team-score'),null);
  assert.match(hero().textContent,/Ожидаем начала матча/);
  stream.onerror();assert.doesNotMatch(document.querySelector('#portal').textContent,/Матч подготовлен/);
  stream.onopen();assert.doesNotMatch(document.querySelector('#portal').textContent,/Матч подготовлен/);
  stream.emit({...base,preMatch:{...stage,state:'ready',expiresAt:now-1}});assert.doesNotMatch(hero().textContent,/Матч подготовлен/);
  stream.emit({...base,match:{id:'match1',opponent,startedAt:now,status:'live',set:1,score:{ours:0,theirs:0},setsWon:{ours:0,theirs:0},serve:'ours',scheduledId:'a'}});
  assert.equal(hero().querySelector('.status-pill.live').textContent,'LIVE');
  assert.equal(hero().querySelector('.team-score').textContent,'0');
  stream.emit(null);assert.equal(document.querySelector('.team-score'),null);assert.match(document.querySelector('#portal').textContent,/пока не опубликована/);
 }finally{w.dispatchEvent(new w.Event('pagehide'));w.close();}
});

test('Tournament what-if on actual viewer is separate from the published table; dossier uses published history and handles revocation',async()=>{
 const html=readFileSync(new URL('../live/index.html',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://example.com/live/?db=https%3A%2F%2Fdemo.firebaseio.com&owner=u&team=s'}),w=dom.window;
 const oldFetch=globalThis.fetch;Object.assign(globalThis,{document:w.document,window:w,location:w.location});let stream;
 globalThis.EventSource=class{constructor(){stream=this;this.listeners={};}addEventListener(k,f){this.listeners[k]=f;}close(){}emit(data){this.listeners.put({type:'put',data:JSON.stringify({path:'/',data})});}};
 const r=(name,place,points,group,own=false)=>({name,place,points,group,played:0,won:0,draw:0,lost:0,...(own?{own:true}:{})});
 const tournament={name:'ШВЛ · демо',manual:true,system:'groups',format:'volleyball',rows:[r('Соперник',1,5,1),r('Гимназия',2,3,1,true),r('Вне зачёта',0,20,1),r('Другая группа',1,6,2)]};
 let reads=0;
 globalThis.fetch=async (url,options)=>{assert.match(String(url),/\/publicMedia\//);assert.equal(options.method,undefined);reads++;return new Response(JSON.stringify({schema:1,tournament}));};
 const wait=async fn=>{for(let i=0;i<60;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}throw Error('render timeout');};
 try{
  await import('../js/public-view.js?tournament-what-if');
  stream.onopen();
  stream.emit({schema:1,team:'Гимназия',updatedAt:Date.now(),schedule:[],archive:[{id:'old',opponent:'Соперник',startedAt:Date.now()-86400000,setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:20}]}]});
  document.querySelector('[data-tab=tournaments]').click();
  await wait(()=>document.querySelector('.tournament-scenario'));
  const assertOfficialStanding=()=>{
   const row=document.querySelector('.tournament-group .own-team');
   assert.ok(row,'the official table highlights our team');
   assert.equal(row.querySelector('.tournament-rank-number').textContent,'2');
   assert.equal(row.querySelector('.tournament-team-cell strong').textContent,'Гимназия');
   assert.equal(row.querySelector('.tournament-own-tag').textContent,'Наша команда');
   assert.equal(row.querySelector('.tournament-standing-points').textContent,'3');
  };
  assertOfficialStanding();
  const sim=document.querySelector('.tournament-scenario');
  sim.open=true;
  const choose=(node,value,type='change')=>{node.value=value;node.dispatchEvent(new w.Event(type));};
  choose(sim.querySelector('[aria-label="Проходных мест в сценарии"]'),'1');
  const deltas=sim.querySelectorAll('input');
  assert.equal(deltas.length,2);
  choose(deltas[1],'2','input');
  const projected=sim.querySelector('[aria-label="Условная таблица группы"] .own-team');
  assert.match(projected.textContent,/Гимназия51–2Зависит от итогов и равенства/);
  assertOfficialStanding();
  choose(deltas[1],'-1','input');
  assert.equal(deltas[1].getAttribute('aria-invalid'),'true');
  assert.match(sim.textContent,/Проверьте параметры сценария/);
  const dossier=document.querySelector('.tournament-dossier');dossier.open=true;
  choose(dossier.querySelector('select'),'Соперник');
  assert.match(dossier.textContent,/По загруженному архиву: 1 побед/);
  assert.match(dossier.textContent,/Нет опубликованных предстоящих игр/);
  assert.equal(reads,1);
  stream.emit(null);
  assert.equal(document.querySelector('.tournament-scenario'),null);
  assert.equal(document.querySelector('.tournament-dossier'),null);
 }finally{globalThis.fetch=oldFetch;w.dispatchEvent(new w.Event('pagehide'));w.close();}
});
