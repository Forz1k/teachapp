import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spectatorTeam,spectatorOverview,spectatorAwards,confirmedSpectatorAwards,spectatorLineup,createSpectatorLineups} from '../js/public-spectator.js';
import {mountPublishedRoster,renderPublicRoster} from '../js/player-publication-client.js';
import {JSDOM} from 'jsdom';

test('awards only reflect a finished, coach-confirmed public projection',()=>{
 const base={opponent:'Команда B',status:'live',stats:[{side:'ours',number:8,points:17}],spotlight:{kind:'mvp',ours:8,theirs:5}};
 assert.deepEqual(confirmedSpectatorAwards(base,'Команда A'),[]);
 assert.deepEqual(confirmedSpectatorAwards({...base,status:'finished',spotlight:null},'Команда A'),[]);
 assert.deepEqual(confirmedSpectatorAwards({...base,status:'finished'},'Команда A').map(x=>[x.side,x.number,x.stats?.points]),[['ours',8,17],['theirs',5,undefined]]);
 assert.equal(confirmedSpectatorAwards({...base,status:'finished',spotlight:{kind:'mvp',ours:'<img>',theirs:0}},'A')[0].number,0);
});
test('rotation uses only public jersey numbers and match-local stats',()=>{
 const stats=[{side:'ours',number:0,points:1},{side:'theirs',number:0,points:6},{side:'ours',number:17,points:2}];
 const model=spectatorLineup([0,-1,3,4,5,6],stats,'ours');
 assert.equal(model.active.length,6);assert.equal(model.active[0].number,0);assert.equal(model.active[0].stats.points,1);
 assert.equal(model.active[1].number,null);assert.deepEqual(model.other.map(x=>x.number),[17]);
 assert.equal(spectatorLineup(null,stats,'ours'),null);
});
test('lineup never requests photos, keeps active side on update and flips court sides without swapping identities',()=>{
 const {window:{document}}=new JSDOM();
 const a=createSpectatorLineups(document);
 const match={id:'match-demo',set:2,opponent:'Команда B',stats:[{side:'ours',number:0,points:4,attack:3,ace:1,block:0,photoUrl:'https://private.invalid/a'}]};
 const view={left:'ours',ours:[0,-1,3,4,5,6],theirs:[0,2,3,4,5,6]};
 document.body.append(a.toolbar,a.left,a.right);
 a.update({match,team:'Команда A',view,serving:'ours'});
 assert.equal(document.images.length,0);
 assert.equal(a.left.querySelector('.live-lineup-name').textContent,'Команда A');
 assert.match(a.left.querySelector('[data-serving]')?.textContent,/Подача/);
 const n=a.left.querySelector('summary');n.focus();
 const stable=a.left.querySelector('[data-lineup-key="ours:zone1"]');
 a.update({match:{...match,score:{ours:7,theirs:4}},team:'Команда A',view,serving:'ours'});
 assert.equal(a.left.querySelector('[data-lineup-key="ours:zone1"]'),stable);
 a.toolbar.querySelector('[data-side=theirs]').click();
 a.update({match,team:'Команда A',view:{...view,left:'theirs'},serving:null});
 assert.equal(a.left.dataset.mobileActive,'true');assert.equal(a.left.querySelector('.live-lineup-name').textContent,'Команда B');
 assert.equal(a.right.querySelector('.live-lineup-name').textContent,'Команда A');
 assert.doesNotMatch(document.body.innerHTML,/private\.invalid|photoUrl/);
});
test('lineup never animates catch-up, repeated snapshots or corrections',()=>{
 const {window:{document}}=new JSDOM();
 const a=createSpectatorLineups(document),match={id:'synthetic-rallies',set:2,opponent:'Команда B',stats:[]};
 const view={left:'ours',ours:[7,1,2,3,4,5],theirs:[1,2,3,4,5,6]};
 const state={match,team:'Команда A',view,showMoment:true},event={kind:'ace',actor:'ours',number:7,author:{zone:1}};
 a.update({...state,moment:{...event,seq:4}});
 assert.equal(a.left.querySelector('[data-action]'),null);
 a.update({...state,moment:{...event,seq:5},animateEvent:true});
 assert.equal(a.left.querySelector('[data-action=ace]')?.dataset.lineupKey,'ours:zone1');
 a.update({...state,moment:{...event,seq:4},animateEvent:false});
 assert.equal(a.left.querySelector('[data-action]'),null);
});

test('club archive limits links to five but counts all loaded matches, including draws',()=>{
 const {document}=new JSDOM('').window;
 function el(tag,cls,label,...children){
  const node=document.createElement(tag);if(cls)node.className=cls;
  if(label!=null)node.textContent=label;node.append(...children.filter(Boolean));return node;
 }
 const past=[3,0,1,3,3,3].map((ours,i)=>({id:'result_'+i,startedAt:1700000000000-i*86400000,
  opponent:'Соперник '+i,setsWon:{ours,theirs:1},privateName:'PRIVATE'}));
 const hub={team:'Клуб',crest:'crest.svg',past,upcoming:[],resultHref:r=>'#'+r.id,choose:()=>{}};
 const page=el('main','',null,...spectatorTeam(el,hub));
 assert.equal(page.querySelectorAll('.sport-games a').length,5);
 assert.equal(page.querySelector('.sport-games a').getAttribute('href'),'#result_0');
 assert.deepEqual([...page.querySelectorAll('.sport-outcome')].map(n=>n.textContent),['В','П','Н','В','В']);
 assert.deepEqual([...page.querySelectorAll('dd')].map(n=>n.textContent),['6','4','1','1']);
 assert.equal(page.querySelector('.sport-set-total strong').textContent,'13 : 6');
 assert.equal(page.querySelector('.sport-game-sets'),null);
 assert.ok(!page.outerHTML.includes('PRIVATE'));
 const home=spectatorOverview(el,{...hub,mode:'upcoming',upcoming:[{id:'next'}]});
 assert.equal(home.querySelector('.sport-next-line'),null);
 const empty=el('main','',null,...spectatorTeam(el,{...hub,past:[]}));
 assert.equal(empty.querySelector('.sport-balance'),null);
 assert.match(empty.textContent,/Матчи пока не опубликованы/);
});

test('home preserves standings when a confirmed MVP is also available',()=>{
 const {document}=new JSDOM('').window;
 const el=(tag,cls,label,...children)=>{
  const node=document.createElement(tag);if(cls)node.className=cls;
  if(label!=null)node.textContent=label;node.append(...children.filter(Boolean));return node;
 };
 const hub={team:'Клуб',past:[],upcoming:[],choose:()=>{},resultHref:r=>'#'+r.id,mode:'final',
  tournament:[{rows:[{name:'Клуб',own:true,place:2,points:18}]}],
  match:{id:'demo',status:'finished',opponent:'Команда B',spotlight:{kind:'mvp',ours:8},stats:[]}};
 const home=spectatorOverview(el,hub);
 assert.deepEqual([...home.querySelectorAll('.v5-standing-numbers dd')].map(n=>n.textContent),['2','18']);
 assert.equal(home.querySelector('a[href="#demo"]').textContent,'Итоги матча');
 assert.equal(home.querySelectorAll('img').length,0);
 assert.doesNotMatch(spectatorOverview(el,{...hub,match:{...hub.match,status:'live'}}).textContent,/MVP/);
 const match={...hub.match,startedAt:1700000000000};
 const subject={...hub,match,awardIdentity:{matchId:'demo',profile:{number:8,name:'Учебный пример',photo:'/test-portrait.png'}}};
 assert.equal(spectatorOverview(el,subject).querySelector('img')?.getAttribute('src'),'/test-portrait.png');
 const wrong={...subject,awardIdentity:{...subject.awardIdentity,matchId:'different'}};
 assert.equal(spectatorOverview(el,wrong).querySelector('img'),null);
 const newer={id:'result_new',startedAt:match.startedAt+1,opponent:'Команда B',setsWon:{ours:3,theirs:1}};
 assert.equal(spectatorOverview(el,{...subject,past:[newer]}).querySelector('.v5-home-award'),null);
});

test('club roster shows the actual six in a separate section without names or photos',()=>{
 const {document}=new JSDOM('').window;
 const el=(tag,cls,label,...children)=>{
  const node=document.createElement(tag);if(cls)node.className=cls;
  if(label!=null)node.textContent=label;node.append(...children.filter(Boolean));return node;
 };
 const hub={team:'Клуб',crest:'crest.svg',isClub:true,past:[],upcoming:[],choose:()=>{},
  tournament:[{rows:[{name:'Клуб',own:true,place:2,points:18}]}],
  match:{id:'demo',status:'live',court:{ours:[7,11,1,13,9,4]},stats:[{side:'ours',number:7,points:5,name:'PRIVATE',photoUrl:'https://private.invalid/a'}]}};
 const page=el('main','',null,...spectatorTeam(el,hub));
 assert.equal(page.querySelector('.sport-club-copy .sport-eyebrow').textContent,'Волейбол · Челябинск');
 assert.equal(page.querySelector('.sport-club-roster h2').textContent,'Состав на площадке');
 assert.deepEqual([...page.querySelectorAll('.sport-club-roster-item strong')].map(n=>n.textContent),[7,11,1,13,9,4].map(n=>'Игрок №'+n));
 assert.equal(page.querySelector('.sport-club-roster-item .sport-club-roster-points').textContent,'5 очк.');
 assert.equal(page.querySelectorAll('.sport-club-roster-points').length,1);
 assert.equal(page.querySelector('.sport-club-table').textContent,'Турнирная таблица');
 assert.doesNotMatch(page.innerHTML,/private\.invalid|PRIVATE/);
});

test('published roster keeps the expanded card on refresh and removes all details on withdrawal',async()=>{
 const {window}=new JSDOM('<main></main>',{pretendToBeVisual:true});
 const doc=window.document;
 function el(tag,cls,label,...children){
  const node=doc.createElement(tag);if(cls)node.className=cls;
  if(label!=null)node.textContent=label;node.append(...children.filter(Boolean));return node;
 }
 const photo='/api/player-publication/public-team-0001/public-slot-0001/portrait/1/public-file-0001';
 let players=[{number:7,name:'Учебный пример',position:'setter',photo,stats:{points:8}},{number:9}];
 const panel=mountPublishedRoster(el,{doc,origin:'https://viewer.example',fallback:[7],
  fetcher:async()=>({ok:true,json:async()=>({players})})});
 const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
 try{
  doc.body.append(panel);await tick();
  assert.equal(panel.querySelectorAll('img').length,1);
  assert.equal(panel.querySelectorAll('.squad-expand').length,1);
  const toggle=panel.querySelector('.squad-expand');toggle.click();
  window.dispatchEvent(new window.Event('online'));await tick();
  assert.ok(toggle.isConnected);assert.equal(toggle.getAttribute('aria-expanded'),'true');
  const currentCard=toggle.closest('.squad-card'),image=currentCard.querySelector('img');
  image.dispatchEvent(new window.Event('error'));
  assert.equal(currentCard.querySelector('img'),null);
  window.dispatchEvent(new window.Event('online'));await tick();
  assert.equal(toggle.closest('.squad-card'),currentCard);
  assert.ok(currentCard.isConnected);assert.equal(toggle.getAttribute('aria-expanded'),'true');
  assert.equal(currentCard.querySelector('img'),null);
  toggle.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'}));
  assert.equal(toggle.getAttribute('aria-expanded'),'false');toggle.click();
  players=[{number:7},{number:9}];
  window.dispatchEvent(new window.Event('online'));await tick();
  assert.equal(panel.querySelector('img,.squad-caption,.squad-stats,.squad-expand'),null);
  assert.doesNotMatch(panel.outerHTML,/Учебный пример|public-file/);
  assert.equal(panel.querySelector('.squad-number').textContent,'№ 7');
 }finally{panel.remove();await tick();window.close();}
});

test('confirmed peers share gold and only the matching scoped award may paint a portrait',()=>{
 const {window}=new JSDOM();
 const el=(tag,cls,label,...children)=>{
  const node=window.document.createElement(tag);if(cls)node.className=cls;
  if(label!=null)node.textContent=label;node.append(...children.filter(Boolean));return node;
 };
 const match={status:'finished',opponent:'Команда B',spotlight:{kind:'mvp',ours:6,theirs:7},stats:[]};
 const section=spectatorAwards(el,match,'Команда A',{identity:{number:6,name:'Тестовый профиль',photo:'/test-portrait.png'}});
 assert.deepEqual([...section.querySelectorAll('.sport-award')].map(n=>n.dataset.awardTone),['gold','gold']);
 assert.equal(section.querySelectorAll('.v4-award-portrait').length,1);
 assert.equal(section.querySelector('.sport-award[data-side=theirs] img'),null);
 const image=section.querySelector('.v4-award-portrait'),art=image.closest('.award-art'),jersey=art.querySelector('.award-jersey');
 image.dispatchEvent(new window.Event('load'));
 assert.equal(art.dataset.portrait,'ready');assert.equal(jersey.hidden,true);
 image.dispatchEvent(new window.Event('error'));
 assert.equal(art.dataset.portrait,undefined);assert.equal(jersey.hidden,false);
 assert.equal(section.querySelector('.v4-award-portrait'),null);
 assert.equal(spectatorAwards(el,match,'Команда A',{identity:{number:7,name:'Неверный номер',photo:'/test-portrait.png'}}).querySelector('img'),null);
 window.close();
});
test('number-only club tiles retain decorative uniform without fake biography',()=>{
 const {window}=new JSDOM();
 const el=(tag,cls,label,...children)=>{
  const node=window.document.createElement(tag);if(cls)node.className=cls;
  if(label!=null)node.textContent=label;node.append(...children.filter(Boolean));return node;
 };
 const grid=renderPublicRoster(el,[{number:8}]);
 const tile=grid.firstElementChild;
 assert.equal(tile.dataset.publicFields,'number');
 assert.equal(tile.querySelector('.v6-squad-jersey').getAttribute('aria-hidden'),'true');
 assert.equal(tile.querySelector('.squad-number').textContent,'№ 8');
 assert.equal(tile.querySelector('img,h3,dl,button'),null);
 window.close();
});

test('club roster preview uses only its first four published slots and clears withdrawn identity',async()=>{
 const {window}=new JSDOM('<main></main>',{pretendToBeVisual:true});
 const doc=window.document;
 const el=(tag,cls,label,...children)=>{
  const node=doc.createElement(tag);if(cls)node.className=cls;
  if(label!=null)node.textContent=label;node.append(...children.filter(Boolean));return node;
 };
 const photo='/api/player-publication/public-team-0001/public-slot-0001/portrait/1/public-file-0001';
 let players=[{number:7,name:'Учебный портрет',photo},{number:9},{number:10},{number:11},
  {number:14,name:'Не показывать в превью',photo:'/api/player-publication/public-team-0001/public-slot-0002/portrait/1/public-file-0002'}];
 let opened=0;
 const panel=mountPublishedRoster(el,{doc,origin:'https://viewer.example',preview:4,onViewAll:()=>{opened++;},
  fetcher:async()=>({ok:true,json:async()=>({players,authoritative:true})})});
 const next=()=>new Promise(resolve=>setTimeout(resolve,0));
 try{
  doc.querySelector('main').append(panel);await next();
  assert.equal(panel.id,'volley-published-roster-preview');
  assert.equal(panel.querySelectorAll('.squad-card').length,4);
  assert.equal(panel.querySelectorAll('img').length,1);
  assert.doesNotMatch(panel.outerHTML,/Не показывать в превью|public-file-0002/);
  panel.querySelector('.sport-section-heading button').click();
  assert.equal(opened,1);
  players=[{number:7},{number:9},{number:10},{number:11}];
  window.dispatchEvent(new window.Event('online'));await next();
  assert.equal(panel.querySelectorAll('.squad-card[data-public-fields=number]').length,4);
  assert.doesNotMatch(panel.outerHTML,/Учебный портрет|public-file-0001/);
 }finally{panel.remove();await next();window.close();}
});

test('premium lineup labels serve and latest, and marks only a unique positive published scorer',()=>{
 const document=new JSDOM('').window.document;
 const ui=createSpectatorLineups(document);
 const court={left:'ours',ours:[1,2,3,4,5,6],theirs:[7,8,9,10,11,12]};
 const state={id:'synthetic-premium-status',set:1,opponent:'Команда B'};
 const update=(stats,premium=true)=>ui.update({match:{...state,stats},view:court,team:'Команда A',serving:'ours',premium,
  showMoment:true,moment:{seq:1,kind:'ace',actor:'ours',number:1,author:{zone:1}}});
 const values=[{number:1,side:'ours',points:4},{number:2,side:'ours',points:2},{number:7,side:'theirs',points:0}];
 update(values);
 const leader=ui.left.querySelector('.live-lineup-row[data-top-scorer]');
 assert.match(leader.querySelector('summary').getAttribute('aria-label'),/Очки: 4 · Лучший результат команды по опубликованным очкам/);
 assert.match(leader.querySelector('.live-lineup-caption').textContent,/Подача · Момент/);
 assert.equal(leader.querySelector('.live-v4-scorer-mark').textContent,'★');
 assert.equal(ui.right.querySelector('.live-v4-scorer-mark'),null);
 update(values.map(row=>({...row,points:4})));
 assert.equal(ui.left.querySelector('.live-v4-scorer-mark'),null);
 update(values,false);
 assert.equal(ui.left.querySelector('.live-v4-scorer-mark'),null);
});
