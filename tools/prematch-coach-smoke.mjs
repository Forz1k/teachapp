/* Isolated coach prematch touch smoke, using generated data and no outside network. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {webkit,chromium,devices} from 'playwright';
const root=resolve(process.argv[2]||process.cwd()),mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{const u=new URL(req.url,'http://localhost'),file=resolve(root,'.'+decodeURIComponent(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(root+sep))throw Error('Path');const data=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(data);}catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const origin='http://127.0.0.1:'+server.address().port;
let b;
try{
 const chrome=process.env.PREMATCH_CHROME_BIN;
 b=chrome?await chromium.launch({executablePath:chrome}):await webkit.launch();
 const ctx=await b.newContext({...devices['iPhone 13'], locale:'ru-RU',serviceWorkers:'block'});
 await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 const p=await ctx.newPage(),errors=[];p.on('pageerror',error=>errors.push(error.message));
 const url=origin+'/index.html';
 const r=()=>p.evaluate(async()=>{
  const C=await import('/js/coach.js'), UI=await import('/js/screens/match-protocol.js'), M=await import('/js/model.js'), profile=await C.loadCoach();
  let team=profile.coachTeams[0];if(!team){
   team=await C.saveTeam({name:'Демо команда'});
   for(let i=1;i<=8;i++)await C.savePlayer({teamId:team.id,name:i===2?'Александрова-Максимова Александра':'Игрок '+i,number:i===3?null:i,position:'universal'});
  }
  const players=(await C.loadCoachTeamScope(team.id,'setup')).data.coachPlayers.sort((a,b)=>(a.number??3)-(b.number??3));
  const base={teamId:team.id,lineup:players.slice(0,6).map(x=>x.id),scheme:'5-1',libero:players[6].id};
  const serve={...base,id:'serve-demo',name:'Подача демо',purpose:'serve'},receive={...base,id:'receive-demo',name:'Приём демо',purpose:'receive',lineup:[...base.lineup].reverse()};
  const fixture={id:'synthetic-fixture',opponent:'Команда гостей',startAt:Date.now()};
  await UI.openDetailedSetup(team,players,()=>{},()=>{},null,{fixture,presets:[serve,receive],onPreMatch:x=>{
   const phases=JSON.parse(sessionStorage.getItem('phases')||'[]');phases.push(x.phase);sessionStorage.setItem('phases',JSON.stringify(phases));
  }});
 });
 async function load(){await p.goto(url);await p.locator('.workspace-nav').waitFor();await r();}
 const step=n=>p.locator('[data-match-setup-step="'+n+'"]');
 const tap=t=>p.getByRole('button',{name:t,exact:true}).tap();
 const disk=()=>p.evaluate(async()=>{const C=await import('/js/coach.js'),D=await import('/js/match-setup-draft.js'), team=(await C.loadCoach()).coachTeams[0];return D.readMatchSetup(team.id,'synthetic-fixture');});
 await load();await step(1).waitFor();
 const network=state=>p.locator('[data-setup-network="'+state+'"]');
 await network('disabled').waitFor();
 assert.equal(await p.locator('[data-setup-network] summary').innerText(),'Локальный матч');
 await ctx.setOffline(true);await network('offline').waitFor();
 await ctx.setOffline(false);await network('disabled').waitFor();
 await p.getByPlaceholder('Турнир').fill('Лига');
 await p.locator('[data-setup-network] summary').tap();
 await p.getByText('На этом устройстве ещё нет подтверждённой отправки.',{exact:true}).waitFor();
 await tap('Настройки публикации');
 await p.getByRole('heading',{name:'Публичная страница · Демо команда',exact:true}).waitFor();
 await tap('Назад');await step(1).waitFor();
 assert.equal(await p.getByPlaceholder('Турнир').inputValue(),'Лига');
 assert.equal(await p.getByPlaceholder('Название соперника').inputValue(),'Команда гостей');
 await tap('Далее');await step(2).waitFor();
 assert.equal(await p.locator('.lineup-picker:visible').count(),0);
 await tap('Далее');await step(3).waitFor();
 assert.equal(await p.locator('.lineup-picker:visible').count(),0);
 await p.locator('.vp-setup textarea').fill('7 Игрок\n12 ');
 await p.waitForFunction(async()=>{const C=await import('/js/coach.js'),D=await import('/js/match-setup-draft.js'), team=(await C.loadCoach()).coachTeams[0];return (await D.readMatchSetup(team.id,'synthetic-fixture'))?.awayRaw==='7 Игрок\n12 ';});
 await load();await step(3).waitFor();
 assert.equal(await p.locator('.vp-setup textarea').inputValue(),'7 Игрок\n12 ');
 await p.locator('.vp-setup textarea').fill('10 Гость А\n11 Гость Б\n12 Гость В\n13 Гость Г\n14 Гость Д\n15 Гость Е');
 await tap('Далее');await step(4).waitFor();
 assert.equal(await p.evaluate(()=>sessionStorage.getItem('phases')),null);
 await tap('Жеребьёвка в TeachApp');await p.locator('[data-match-setup-draw]').waitFor();
 assert.ok((await p.locator('[data-match-setup-draw]').boundingBox()).height>=150);
 assert.equal(await p.evaluate(()=>sessionStorage.getItem('phases')),null);
 await tap('Провести жеребьёвку');await p.getByRole('heading',{name:/Выбирает команда/}).waitFor();
 const winner=(await disk()).toss.winner;
 assert.ok(['ours','theirs'].includes(winner));
 await load();await step(4).waitFor();
 assert.equal((await disk()).toss.winner,winner);
 assert.equal(await p.locator('[data-match-setup-draw]').count(),0);
 await tap('Первую подачу');
 await p.getByLabel('Наша сторона площадки').selectOption('left');
 await p.getByRole('heading',{name:'Жеребьёвка завершена'}).waitFor();
 assert.deepEqual(JSON.parse(await p.evaluate(()=>sessionStorage.getItem('phases'))),['toss','ready']);
 assert.equal(await p.evaluate(async()=>{const C=await import('/js/coach.js');return (await C.listLiveMatches()).length;}),0);
 assert.equal(await p.getByRole('button',{name:'Начать матч',exact:true}).count(),0);
 await tap('К расстановкам');await step(5).waitFor();
 const purpose=winner==='ours'?'serve':'receive';
 assert.equal(await p.getByLabel('Назначение шаблона').inputValue(),purpose);
 const templates=p.getByLabel('Шаблон стартовой расстановки');
 assert.deepEqual(await templates.locator('option').evaluateAll(nodes=>nodes.map(el=>el.value)),['',purpose+'-demo']);
 await templates.selectOption(purpose+'-demo');await tap('Применить шаблон');
 const away=p.locator('.lineup-picker').filter({has:p.locator('.lineup-court.theirs')});
 for(let i=10;i<=15;i++)await away.getByRole('button',{name:'№'+i+' · Гость '+'АБВГДЕ'[i-10],exact:true}).tap();
 await p.waitForFunction(async()=>{const C=await import('/js/coach.js'),D=await import('/js/match-setup-draft.js'), team=(await C.loadCoach()).coachTeams[0];return (await D.readMatchSetup(team.id,'synthetic-fixture'))?.awayLineup.every(Boolean);});
 assert.deepEqual((await disk()).awayLineup,['10','11','12','13','14','15']);
 assert.ok((await disk()).lineup.every(Boolean));
 await load();await step(5).waitFor();
 assert.equal((await disk()).toss.winner,winner);
 assert.equal(await away.getByRole('button',{name:/Зона 1: №10/}).count(),1);
 await ctx.setOffline(true);await network('offline').waitFor();
 await tap('Начать матч');await p.locator('.vp-board-points').waitFor();
 assert.equal(await disk(),null);
 const matches=await p.evaluate(async()=>{const C=await import('/js/coach.js');return C.listLiveMatches();});
 assert.equal(matches.length,1);assert.equal(matches[0].competition,'Лига');assert.equal(matches[0].firstServe,winner);assert.equal(matches[0].ourSide,'left');assert.equal(matches[0].awayLineup.length,6);
 // Coach LIVE: a numbered, named, touch-sized player card still opens
 // ordinary substitution. A side switch moves both cards and score together.
 await p.setViewportSize({width:320,height:740});
 const halves=p.locator('.vp-board-score [data-court-half]');
 const ours=p.locator('.vp-board-score .vp-score-side.ours'), theirs=p.locator('.vp-board-score .vp-score-side.theirs');
 assert.deepEqual(await halves.evaluateAll(nodes=>nodes.map(el=>el.classList.contains('ours'))),[true,false]);
 const hasServe=winner==='ours'?ours:theirs;
 assert.equal(await hasServe.locator('[data-court-zone="1"] .vp-service-ball').innerText(),'🏐');
 assert.deepEqual(await ours.locator('[data-court-zone]').evaluateAll(nodes=>nodes.map(el=>Number(el.dataset.courtZone))),[5,4,6,3,1,2]);
 assert.deepEqual(await theirs.locator('[data-court-zone]').evaluateAll(nodes=>nodes.map(el=>Number(el.dataset.courtZone))),[2,1,3,6,4,5]);
 assert.ok((await ours.boundingBox()).x<(await theirs.boundingBox()).x);
 const starter=ours.getByRole('button',{name:/зона [1-6], №1 · Игрок 1$/});
 assert.equal(await starter.locator('.vp-mini-number').innerText(),'1');
 assert.equal(await starter.locator('.vp-mini-name').innerText(),'Игрок 1');
 assert.ok((await starter.boundingBox()).height>=44);
 assert.equal(await p.locator('.vp-board-score .vp-mini-player').count(),12);
 assert.ok(await p.locator('.vp-board-score').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
 const originalZone=await starter.getAttribute('data-court-zone');
 await starter.tap();
 const playerPanel=p.getByRole('dialog',{name:'Действия игрока',exact:true});
 await playerPanel.getByRole('heading',{name:'#1 Игрок 1',exact:true}).waitFor();
 const reserve=playerPanel.locator('[data-sub-in]').filter({hasText:'Игрок 8'});
 await reserve.tap();
 await playerPanel.getByRole('button',{name:'Отмена',exact:true}).tap();
 assert.equal(await starter.isVisible(),true);
 assert.equal(await p.evaluate(async id=>(await (await import('/js/coach.js')).readLiveMatch(id)).events.length,matches[0].id),0);
 await starter.tap();await reserve.tap();
 await playerPanel.getByRole('button',{name:'Подтвердить замену',exact:true}).tap();
 const replacement=ours.getByRole('button',{name:/зона [1-6], №8 · Игрок 8$/});
 await replacement.waitFor();
 assert.equal(await replacement.getAttribute('data-court-zone'),originalZone);
 await tap('↔ Сменить стороны');
 await p.locator('.vp-board-score .vp-score-side.ours[data-court-half="right"]').waitFor();
 assert.deepEqual(await halves.evaluateAll(nodes=>nodes.map(el=>el.classList.contains('ours'))),[false,true]);
 assert.ok((await theirs.boundingBox()).x<(await ours.boundingBox()).x);
 assert.deepEqual(await p.locator('.vp-board-score .vp-score-number').allTextContents(),['0','0']);
 assert.deepEqual(await p.evaluate(async id=>(await (await import('/js/coach.js')).readLiveMatch(id)).events.map(e=>e.type),matches[0].id),['sub','changeEnds']);
 // Judge view is display-only until a real scoring action. Rapid repeat
 // records once, undo and timeout work, and detailed scoring stays available.
 await tap('Быстрый');
 await tap('Режим судьи');
 const judge=p.getByRole('button',{name:'Режим судьи',exact:true});
 const matchState=()=>p.evaluate(async id=>(await (await import('/js/coach.js')).readLiveMatch(id)),matches[0].id);
 assert.equal(await judge.getAttribute('aria-pressed'),'true');
 assert.equal(await p.getByRole('button',{name:'Статистика',exact:true}).isVisible(),false);
 assert.deepEqual((await matchState()).events.map(e=>e.type),['sub','changeEnds']);
 assert.deepEqual(await p.locator('.vp-board-points button').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('aria-label'))),['Очко Команда гостей','Отменить последнее событие','Очко Демо команда']);
 const judgePoint=p.getByRole('button',{name:'Очко Демо команда',exact:true});
 await judgePoint.evaluate(el=>{el.click();el.click();});
 await p.waitForFunction(()=>document.querySelector('[data-score-side="ours"]')?.textContent==='1');
 assert.equal((await matchState()).events.filter(e=>e.type==='rally').length,1);
 await tap('Отменить последнее событие');
 await p.waitForFunction(()=>document.querySelector('[data-score-side="ours"]')?.textContent==='0');
 await tap('Тайм-аут Команда гостей');
 const timeout=p.getByRole('dialog',{name:'Тайм-аут',exact:true});await timeout.waitFor();
 await timeout.getByRole('button',{name:'Закончить тайм-аут',exact:true}).tap();
 await timeout.waitFor({state:'detached'});
 assert.deepEqual((await matchState()).events.map(e=>e.type),['sub','changeEnds','timeout','timeoutEnd']);
 await p.getByText('Дополнительные действия',{exact:true}).tap();
 await tap('Очко с причиной: Демо команда');
 const rally=p.getByRole('dialog',{name:'Новое очко',exact:true});await rally.waitFor();
 await rally.getByRole('button',{name:'Без детализации',exact:true}).tap();
 await p.waitForFunction(()=>document.querySelector('[data-score-side="ours"]')?.textContent==='1');
 assert.equal((await matchState()).events.at(-1).captureMode,'standard');
 await tap('Режим судьи');
 assert.equal(await judge.getAttribute('aria-pressed'),'false');
 assert.match(await p.getByRole('button',{name:'Быстрый',exact:true}).getAttribute('class'),/primary/);
 assert.equal(await p.getByRole('button',{name:'Статистика',exact:true}).isVisible(),true);
 assert.equal(await ours.locator('[data-score-side="ours"]').innerText(),'1');
 const information=p.locator('.cs-live-information');
 assert.equal(await information.evaluate(node=>node.open),false,'noncritical history starts collapsed');
 await information.locator('summary').tap();
 const recent=p.getByRole('region',{name:'Последние события',exact:true});
 await recent.waitFor({state:'visible'});
 assert.equal(await recent.locator('li').count(),3);
 await recent.getByRole('button',{name:'Уточнить розыгрыш при счёте 1:0',exact:true}).tap();
 await p.getByRole('heading',{name:'Редактирование · сет 1 · 1:0',exact:true}).waitFor();
 await p.getByLabel('Причина розыгрыша',{exact:true}).selectOption('block');
 assert.match(await p.locator('[data-rally-attribution-preview]').innerText(),/Предпросмотр: .*Блок.*Счёт 1 : 0/);
 await tap('Сохранить уточнение');
 await p.waitForFunction(()=>document.querySelector('.vp-history-row[data-event-index="4"]')?.textContent.includes('Блок'));
 assert.deepEqual((await matchState()).events.map(e=>e.type),['sub','changeEnds','timeout','timeoutEnd','rally']);
 assert.equal((await matchState()).events.at(-1).kind,'block');
 await tap('Матч');
 assert.equal(await recent.locator('li').count(),3);
 assert.match(await recent.locator('li').first().innerText(),/Блок/);
 await tap('Отменить последнее событие');
 await p.waitForFunction(()=>document.querySelector('[data-score-side="ours"]')?.textContent==='0');
 assert.equal(await recent.getByRole('button',{name:/Уточнить розыгрыш/}).count(),0);
 await tap('Стандартный');
 const quickReasons=p.locator('.vp-reason-shortcuts');
 assert.equal(await quickReasons.evaluate(n=>n.open),true);
 assert.deepEqual(await quickReasons.locator('.vp-shortcut-side').evaluateAll(nodes=>nodes.map(el=>el.classList.contains('ours'))),[false,true]);
 const serviceTeam=winner==='ours'?'Демо команда':'Команда гостей',receiveTeam=winner==='ours'?'Команда гостей':'Демо команда';
 assert.equal(await quickReasons.getByRole('button',{name:'Эйс · очко '+serviceTeam,exact:true}).isVisible(),true);
 assert.equal(await quickReasons.getByRole('button',{name:'Ошибка приёма · очко '+serviceTeam,exact:true}).isVisible(),true);
 assert.equal(await quickReasons.getByRole('button',{name:'Ошибка подачи · очко '+receiveTeam,exact:true}).isVisible(),true);
 assert.equal(await quickReasons.getByRole('button',{name:'Ошибка подачи · очко '+serviceTeam,exact:true}).count(),0);
 const attack=quickReasons.getByRole('button',{name:'Атака · очко Демо команда',exact:true});
 await attack.focus();await attack.press('Enter');
 await rally.waitFor();
 assert.match(await rally.locator('[data-rally-context]').innerText(),/Партия 1 · до розыгрыша 0 : 0 · подаёт /);
 assert.equal(await playerPanel.count(),0);
 const chosen=rally.locator('[data-player][data-position-zone="'+originalZone+'"]');
 assert.match(await chosen.getAttribute('aria-label'),/№8 · Игрок 8/);
 const modalCourt=rally.locator('.vp-position-picker');
 async function expectHalf(team,side,attribute,zones){
  const half=modalCourt.locator('[data-position-side="'+team+'"]');
  assert.equal(await modalCourt.locator('[data-position-side]').count(),1,'only the selected team appears');
  assert.equal(await modalCourt.getAttribute('data-net-edge'),side);
  assert.deepEqual(await half.locator('[data-position-zone]').evaluateAll(nodes=>nodes.map(el=>Number(el.dataset.positionZone))),zones);
  assert.equal(await half.locator('['+attribute+']').count(),6);
  const priorViewport=p.viewportSize();
  for(const width of [320,768]){
   await p.setViewportSize({width,height:820});
   const [players,net]=await Promise.all([half.boundingBox(),modalCourt.locator('.vp-position-net').boundingBox()]);
   assert.ok(net.height>net.width);
   assert.ok(side==='left'?net.x+net.width<=players.x:players.x+players.width<=net.x,'net must stay on the inner edge');
   assert.ok(Math.max(players.x+players.width,net.x+net.width)<=width);
  }
  await p.setViewportSize(priorViewport);
 }
 await expectHalf('ours','left','data-player',[2,1,3,6,4,5]);
 await chosen.tap();
 await rally.getByRole('button',{name:'Без ассиста',exact:true}).tap();
 await rally.locator('[data-ending="error"]').tap();
 await expectHalf('theirs','right','data-defender',[5,4,6,3,1,2]);
 await rally.getByRole('button',{name:'Отмена',exact:true}).tap();
 assert.equal((await matchState()).events.filter(e=>e.type==='rally').length,0);
 await quickReasons.locator('summary').tap();
 await p.waitForFunction(()=>localStorage.getItem('teachapp:coach-live:reason-shortcuts')==='hidden');
 await tap('Стандартный');
 assert.equal(await quickReasons.evaluate(n=>n.open),false);
 const longCard=ours.getByRole('button',{name:/№2 · Александрова-Максимова Александра$/});
 assert.equal(await longCard.getAttribute('title'),'Александрова-Максимова Александра');
 assert.equal(await ours.getByRole('button',{name:/зона [1-6], Игрок 3$/}).locator('.vp-mini-number').innerText(),'—');
 for(const [width,height] of [[320,740],[768,1024],[1280,900]]){
  await p.setViewportSize({width,height});
  assert.ok((await theirs.boundingBox()).x<(await ours.boundingBox()).x);
  assert.ok(await p.locator('.vp-board-score').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
 }
 await tap('Статистика');
 const replacementContext=p.getByText(/^Контекст · партия 1 · 0:0/);
 await replacementContext.tap();
 await p.getByText(/^До замены: P1 /).waitFor();await p.getByText(/^После замены: P1 /).waitFor();
 await p.getByText('На приёме: 0/0 до → 0/0 после.',{exact:true}).waitFor();
 console.log('SUBSTITUTION CONTEXT PASS: actual lineups and visible incomplete phase denominators');
 await p.getByText('Вклад по действиям · Демо команда',{exact:true}).tap();
 const influence=p.getByLabel('Действие для разбора вклада');
 await influence.selectOption('receive');
 await p.getByText('Полных записей в периоде: 0/0. Доля ошибок только от 10 полных попыток игрока.',{exact:true}).waitFor();
 await p.getByText('Нет данных о выходе игроков в этом периоде.',{exact:true}).waitFor();

 assert.equal(await p.locator('.vp-mini-player').count(),0);
 assert.equal(await playerPanel.count(),0);
 assert.deepEqual((await matchState()).events.map(e=>e.type),['sub','changeEnds','timeout','timeoutEnd']);
 await tap('Матч');
 // Court correction is not a substitution. It can be previewed, cancelled,
 // saved once, read back from disk, and undone with the previous score intact.
 const zone2=ours.locator('[data-court-zone="2"]'),zone5=ours.locator('[data-court-zone="5"]');
 const oldZone2=await zone2.getAttribute('data-motion-player'),oldZone5=await zone5.getAttribute('data-motion-player');
 const correction=p.getByRole('dialog',{name:'Исправление расстановки',exact:true});
 const prepareCorrection=async()=>{
  await tap('Исправить расстановку');await correction.waitFor();
  await correction.getByLabel('Команда для исправления').selectOption('ours');
  const second=correction.getByLabel('Исправление P2',{exact:true}),fifth=correction.getByLabel('Исправление P5',{exact:true});
  await second.selectOption(await fifth.inputValue());
  assert.match(await correction.locator('[data-court-fix-preview]').innerText(),/P2:.+→/);
 };
 await prepareCorrection();await correction.getByRole('button',{name:'Отмена',exact:true}).tap();
 assert.equal(await zone2.getAttribute('data-motion-player'),oldZone2);
 assert.equal((await matchState()).events.at(-1).type,'timeoutEnd');
 await prepareCorrection();await correction.getByRole('button',{name:'Подтвердить расстановку',exact:true}).tap();
 await correction.waitFor({state:'detached'});
 assert.equal(await zone2.getAttribute('data-motion-player'),oldZone5);
 assert.equal(await zone5.getAttribute('data-motion-player'),oldZone2);
 const corrected=await matchState();
 assert.equal(corrected.events.at(-1).type,'courtFix');
 assert.equal(corrected.events.filter(e=>e.type==='sub').length,1);
 assert.match(await recent.locator('li').first().innerText(),/исправление расстановки/);
 assert.deepEqual(await p.locator('.vp-board-score .vp-score-number').allTextContents(),['0','0']);
 await p.evaluate(async id=>{
  const C=await import('/js/coach.js'),UI=await import('/js/screens/match-protocol.js');
  const {closeSheet}=await import('/js/ui.js');closeSheet();
  UI.openDetailedMatch(await C.readLiveMatch(id),()=>{},()=>{});
 },matches[0].id);
 await zone2.waitFor();assert.equal(await zone2.getAttribute('data-motion-player'),oldZone5);
 await tap('Отменить последнее событие');
 await p.waitForFunction(id=>document.querySelector('.vp-score-side.ours [data-court-zone="2"]')?.dataset.motionPlayer===id,oldZone2);
 assert.equal((await matchState()).events.at(-1).type,'timeoutEnd');
 // Layers are read-only and an unobserved action is not shown as zero.
 const layer=p.getByLabel('Слой площадки',{exact:true});
 await layer.selectOption('errors');
 const board=p.locator('.vp-board-score');
 assert.equal(await board.getAttribute('data-court-layer'),'errors');
 assert.equal(await board.locator('[data-court-measure="unknown"]').count(),12);
 assert.equal(await zone2.isDisabled(),true);
 assert.equal(await playerPanel.count(),0);
 await layer.selectOption('lineup');assert.equal(await zone2.isDisabled(),false);
 assert.equal((await matchState()).events.at(-1).type,'timeoutEnd');
 // An enabled key follows displayed sides, reuses score validation, and cannot
 // write a second rally during auto-repeat, text entry or an open dialog.
 const leftScore=p.locator('[data-court-half="left"] [data-score-side]');
 const left=await leftScore.getAttribute('data-score-side');
 await p.keyboard.press('KeyA');assert.equal(await leftScore.innerText(),'0');
 await p.getByText('Горячие клавиши LIVE',{exact:true}).tap();
 const enableKeys=p.getByLabel('Включить горячие клавиши матча');
 const leftKey=p.getByLabel('Клавиша: Очко слева',{exact:true});
 await enableKeys.check();
 await leftKey.selectOption('KeyL');assert.equal(await leftKey.inputValue(),'KeyA');
 await leftKey.selectOption('KeyG');await leftKey.focus();
 await p.keyboard.press('KeyG');assert.equal(await leftScore.innerText(),'0');
 await tap('Быстрый');
 await p.keyboard.down('KeyG');await p.keyboard.down('KeyG');await p.keyboard.up('KeyG');
 await p.waitForFunction(()=>document.querySelector('[data-court-half=left] [data-score-side]')?.textContent==='1');
 assert.equal((await matchState()).events.filter(x=>x.type==='rally').length,1);
 assert.equal((await matchState()).events.at(-1).side,left);
 await p.keyboard.press('KeyZ');await p.waitForFunction(()=>document.querySelector('[data-court-half=left] [data-score-side]')?.textContent==='0');
 await tap('↔ Сменить стороны');
 await p.waitForFunction(side=>document.querySelector('[data-court-half=left] [data-score-side]')?.dataset.scoreSide!==side,left);
 const swappedLeft=await leftScore.getAttribute('data-score-side');
 assert.notEqual(swappedLeft,left);
 await p.waitForTimeout(360); // the identical on-screen quick-score debounce
 await p.keyboard.press('KeyG');await p.waitForFunction(()=>document.querySelector('[data-court-half=left] [data-score-side]')?.textContent==='1');
 assert.equal((await matchState()).events.at(-1).side,swappedLeft);
 await p.keyboard.press('KeyZ');await p.waitForFunction(()=>document.querySelector('[data-court-half=left] [data-score-side]')?.textContent==='0');
 await p.keyboard.press('KeyZ');await p.waitForFunction(side=>document.querySelector('[data-court-half=left] [data-score-side]')?.dataset.scoreSide===side,left);
 await p.keyboard.press('KeyH');await p.getByRole('heading',{name:'История матча',exact:true}).waitFor();
 await p.keyboard.press('KeyH');await p.locator('.vp-board-points').waitFor();
 await tap('Исправить расстановку');await correction.waitFor();
 await p.keyboard.press('KeyG');assert.equal((await matchState()).events.filter(x=>x.type==='rally').length,0);
 await correction.getByRole('button',{name:'Отмена',exact:true}).tap();
 await p.getByText('Горячие клавиши LIVE',{exact:true}).waitFor();
 if(!await enableKeys.isVisible())await p.getByText('Горячие клавиши LIVE',{exact:true}).tap();
 await enableKeys.uncheck();
 assert.equal((await matchState()).events.at(-1).type,'timeoutEnd');
 console.log('LIVE KEYBOARD PASS: displayed left side, opt-in and remap, duplicate protection, edits/dialogs, history and undo');
 // Radar separates a known terminal error from an unmeasured denominator.
 const radarFixture=await p.evaluate(async id=>{
  const C=await import('/js/coach.js'),UI=await import('/js/screens/match-protocol.js'),V=await import('/js/match-protocol.js'),P=await import('/js/public-portal.js');
  const {closeSheet}=await import('/js/ui.js');closeSheet();
  const saved=await C.readLiveMatch(id);
  const state=V.replayDetailed(saved);
  const player=V.visibleCourtLineup(state,'theirs')[2];
  const draft=V.detailEvent(saved,{type:'rally',side:'ours',kind:'attackError',player});
  UI.openDetailedMatch(draft,()=>{},()=>{});
  return {name:draft.awayPlayers.find(x=>x.id===player)?.name,serialized:JSON.stringify(P.projectMatch(draft,{numbers:false}))};
 },matches[0].id);
 assert.ok(radarFixture.name);
 assert.ok(!radarFixture.serialized.includes(radarFixture.name),'private actor name absent from public projection');
 await p.locator('.vp-scout-open').first().tap();
 const radar=p.getByRole('dialog',{name:'Тактическая разведка',exact:true});
 const vulnerability=radar.locator('.vp-vulnerability');
 await vulnerability.locator('summary').tap();
 assert.deepEqual(await vulnerability.getByRole('row',{name:/^Атака /}).locator('td').allTextContents(),['Атака','1','0','—']);
 const actor=vulnerability.getByRole('row').filter({hasText:radarFixture.name});
 assert.equal(await actor.count(),1);
 assert.equal(await actor.locator('td').last().textContent(),'—');
 await tap('Вернуться к матчу');
 // Open a separate local fixture with a fully captured attack and no target zone.
 const flow=await p.evaluate(async id=>{
  const C=await import('/js/coach.js'),UI=await import('/js/screens/match-protocol.js'),V=await import('/js/match-protocol.js'),P=await import('/js/public-portal.js');
  const {closeSheet}=await import('/js/ui.js');closeSheet();
  const saved=await C.readLiveMatch(id),state=V.replayDetailed(saved);
  const own=V.visibleCourtLineup(state,'ours'),away=V.visibleCourtLineup(state,'theirs'),scoring=state.serve;
  const receive=scoring==='ours'?'theirs':'ours';
  const touch=(side,player,action,result,more={})=>({side,player,action,result,quality:'unknown',zone:null,...more});
  const first=scoring==='ours'?own:away,second=receive==='ours'?own:away;
  const touches=[touch(scoring,first[0],'serve','continue'),touch(receive,second[4],'receive','continue')];
  if(receive==='ours')touches.push(touch('ours',own[2],'attack','continue'),touch('theirs',away[4],'defense','continue'));
  const player=away[2];
  touches.push(touch('theirs',player,'attack','error',{direction:'diagonal',originZone:2}));
  const draft=V.detailEvent(saved,{type:'rally',side:'ours',kind:'attackError',player,captureMode:'pro',touches,captureComplete:true});
  UI.openDetailedMatch(draft,()=>{},()=>{});
  return JSON.stringify(P.projectMatch(draft,{numbers:false}));
 },matches[0].id);
 assert.doesNotMatch(flow,/diagonal|originZone|touches/);
 await p.locator('.vp-scout-open').first().tap();
 const directions=radar.getByRole('region',{name:'Тактические направления'});
 await directions.getByLabel('Подаёт или атакует').selectOption('theirs');
 await directions.getByLabel('Элемент',{exact:true}).selectOption('attack');
 assert.deepEqual(await directions.getByRole('row',{name:/^Диагональ /}).locator('td').allTextContents(),['Диагональ','1','0','1','—']);
 assert.match(await directions.textContent(),/Исходная зона: известно 1 из 1/);
 await tap('Вернуться к матчу');
 console.log('TACTICAL RADAR PASS: recorded attack error, explicit direction isolated from destination, and no private details published');
 await p.setViewportSize({width:390,height:844});
 // An enabled synthetic portal can queue a private draft's opted-in ad
 // while offline. No external URL can be reached by this context.
 const synthetic=await p.evaluate(async()=>{
  const C=await import('/js/coach.js'), UI=await import('/js/screens/match-protocol.js'), M=await import('/js/model.js');
  const team=await C.saveTeam({name:'Демо команда анонса'});
  for(let i=1;i<=6;i++)await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'universal'});
  const players=(await C.loadCoachTeamScope(team.id,'setup')).data.coachPlayers;
  localStorage.setItem('teachapp:public-portal:'+team.id,JSON.stringify({enabled:true,owner:'synthetic',origin:'https://synthetic-default-rtdb.europe-west1.firebasedatabase.app',slug:'test-page',team:'Синтетическая команда',confirmedAt:1700000000000}));
  await UI.openDetailedSetup(team,players,()=>{},()=>{});
  return {team:team.id,day:M.addDays(M.todayIso(),1)};
 });
 await network('offline').waitFor();
 await p.locator('[data-setup-network] summary').tap();
 await p.getByText(/^Последнее подтверждение сайта: /).waitFor();
 await p.locator('[data-setup-network] summary').tap();
 await p.getByPlaceholder('Название соперника').fill('Синтетические гости');
 await p.getByLabel('Дата',{exact:true}).fill(synthetic.day);
 await p.locator('summary').filter({hasText:'Анонс на зрительском сайте'}).tap();
 assert.equal(await p.getByLabel('Публичное название турнира (необязательно)').isVisible(),false);
 await p.getByLabel('Время начала матча').fill('12:30');
 await p.getByLabel('Автоматически добавить в расписание при переходе дальше').check();
 await tap('Далее');await step(2).waitFor();
 const state=()=>p.evaluate(async team=>{
  const D=await import('/js/match-setup-draft.js');
  return {draft:await D.readMatchSetup(team),portal:JSON.parse(localStorage.getItem('teachapp:public-portal:'+team))};
 },synthetic.team);
 const pending=await state();
 assert.equal(pending.portal.queued,true);
 assert.equal(pending.portal.schedule.length,1);
 assert.equal(pending.portal.schedule[0].id,pending.draft.announcement.id);
 assert.equal(pending.portal.schedule[0].opponent,'Синтетические гости');
 assert.equal(pending.portal.match??null,null);
 await tap('Назад');await step(1).waitFor();
 assert.equal(await p.getByPlaceholder('Название соперника').getAttribute('readonly'),'');
 await tap('Далее');await step(2).waitFor();
 assert.equal((await state()).portal.schedule.length,1);
 // The schedule row must reopen the original unbound wizard, not fork it.
 await p.evaluate(async id=>{
  const C=await import('/js/coach.js'), UI=await import('/js/screens/volleyball.js');
  const team=(await C.loadCoach()).coachTeams.find(x=>x.id===id);
  await UI.openMatchCenter(team,()=>{});
 },synthetic.team);
 await tap('Подготовить матч · Синтетические гости');await step(2).waitFor();
 const forked=await p.evaluate(async ({team,id})=>{
  const D=await import('/js/match-setup-draft.js');
  return D.readMatchSetup(team,id);
 },{team:synthetic.team,id:pending.draft.announcement.id});
 assert.equal(forked,null);
 assert.equal((await state()).draft.announcement.id,pending.draft.announcement.id);
 await ctx.setOffline(false);
 const publicSetup=await p.evaluate(async()=>{
  const C=await import('/js/coach.js'), UI=await import('/js/screens/match-protocol.js'), M=await import('/js/model.js'),P=await import('/js/public-publisher.js');
  const team=await C.saveTeam({name:'Демо команда кубка'});
  const players=[];
  for(let i=1;i<=6;i++)players.push(await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'universal'}));
  const owner='synthetic-owner',origin='https://synthetic-default-rtdb.firebaseio.com', slug='synthetic-cup';
  let remote=null,etag='"initial"',writes=0;
  const fetcher=async(input,options={})=>{
   const u=new URL(input),response=()=>Response.json(remote,{headers:{ETag:etag}});
   if(u.hostname==='identitytoolkit.googleapis.com')return Response.json({localId:owner,idToken:'synthetic',refreshToken:'synthetic',expiresIn:'3600'});
   if(u.origin!==origin)throw Error('External call blocked in synthetic scenario');
   if(u.pathname==='/publicPortalCapabilities/scheduleCompetition.json')return Response.json(true);
   if(u.pathname==='/publishers/'+owner+'.json')return Response.json(true);
   if(u.pathname!=='/publicTeams/'+owner+'/'+slug+'.json')throw Error('Unexpected public path');
   if(options.method==='PUT'){
    if(options.headers['If-Match']!==etag)return Response.json({}, {status:412});
    remote={...JSON.parse(options.body),updatedAt:Date.now()};etag='"'+(++writes)+'"';
   }
   return response();
  };
  await P.connectPortal(team.id,{origin,apiKey:'synthetic_api_key',email:'synthetic@example.test',password:'synthetic',slug,team:team.name},fetcher);
  P.setPortalEnabled(team.id,true,team.name);
  window.__syntheticCup=()=>remote;
  await UI.openDetailedSetup(team,players,()=>{},()=>{});
  return {day:M.addDays(M.todayIso(),1)};
 });
 await p.getByPlaceholder('Название соперника').fill('Синтетический соперник');
 await p.getByPlaceholder('Турнир').fill('PRIVATE LOCAL TOURNAMENT');
 await p.getByLabel('Дата',{exact:true}).fill(publicSetup.day);
 await p.locator('summary').filter({hasText:'Анонс на зрительском сайте'}).tap();
 await p.getByLabel('Публичное название турнира (необязательно)').fill('Синтетический кубок');
 await p.getByLabel('Время начала матча').fill('12:45');
 await p.getByLabel('Автоматически добавить в расписание при переходе дальше').check();
 await tap('Далее');await step(2).waitFor();
 await p.waitForFunction(()=>window.__syntheticCup()?.schedule?.length===1);
 const cup=await p.evaluate(()=>window.__syntheticCup());
 assert.equal(cup.schedule[0].competition,'Синтетический кубок');
 assert.doesNotMatch(JSON.stringify(cup),/PRIVATE LOCAL TOURNAMENT/);
 assert.equal(cup.match??null,null);
 await p.evaluate(async()=>{
  const C=await import('/js/coach.js'), UI=await import('/js/screens/match-protocol.js'), M=await import('/js/model.js'), R=await import('/js/match-rules.js');
  const team=await C.saveTeam({name:'Демо команда матчбола'}),players=[];
  for(let i=1;i<=6;i++)players.push(await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'universal'}));
  const ids=players.map(x=>x.id);
  let d=await C.startDetailedMatch({teamId:team.id,teamName:team.name,date:M.todayIso(),opponent:'Демо гости',ourPlayers:players,
   awayPlayers:[],roster:ids,lineup:ids,awayLineup:[],libero:null,scheme:'5-1',bestOf:1,target:3,decider:3,firstServe:'ours',regulation:R.legacyRegulation});
  for(const side of ['ours','theirs','ours'])d=await C.changeLiveMatch(d.id,d.revision,{type:'rally',side,kind:'point'});
  UI.openDetailedMatch(d,()=>{},()=>{});
 });
 await p.locator('[data-match-pressure=match]').getByText('Матчбол · Демо команда матчбола',{exact:true}).waitFor();
 await tap('Отменить последнее событие');
 await p.locator('[data-match-pressure]').waitFor({state:'detached'});
 const lossMatch=await p.evaluate(async()=>{
  const C=await import('/js/coach.js'), UI=await import('/js/screens/match-protocol.js'), M=await import('/js/model.js');
  const team=await C.saveTeam({name:'Демо команда камбэка'}),players=[];
  for(let i=1;i<=6;i++)players.push(await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'universal'}));
  const ids=players.map(x=>x.id);
  let d=await C.startDetailedMatch({teamId:team.id,teamName:team.name,date:M.todayIso(),opponent:'Демо гости камбэка',ourPlayers:players,
   awayPlayers:[],roster:ids,lineup:ids,awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:25,decider:15,firstServe:'theirs',liveTiming:true});
  for(let i=0;i<5;i++)d=await C.changeLiveMatch(d.id,d.revision,{type:'rally',side:'theirs',kind:'point'});
  UI.openDetailedMatch(d,()=>{},()=>{});
  return {id:d.id,name:team.name};
 });
 const liveReview=p.locator('.vp-run-note[aria-label="TeachAI Live"]');
 assert.match(await liveReview.innerText(),/5 проигранных подряд.*Без причины: 5/s);
 assert.equal(await liveReview.getAttribute('role'),'status');
 await tap('Режим судьи');assert.equal(await liveReview.count(),0);
 await tap('Режим судьи');assert.equal(await liveReview.getAttribute('role'),null);
 await tap('Тайм-аут '+lossMatch.name);
 const ownTimeout=p.getByRole('dialog',{name:'Тайм-аут',exact:true});await ownTimeout.waitFor();
 assert.match(await ownTimeout.getByRole('region',{name:'Подсказка тренеру'}).innerText(),/Без причины: 5/);
 await ownTimeout.getByRole('button',{name:'Закончить тайм-аут',exact:true}).tap();await ownTimeout.waitFor({state:'detached'});
 assert.equal(await liveReview.getAttribute('role'),null);
 await p.evaluate(async id=>{
  const C=await import('/js/coach.js'), UI=await import('/js/screens/match-protocol.js'),{closeSheet}=await import('/js/ui.js');
  let d=await C.readLiveMatch(id);closeSheet();
  for(let i=0;i<6;i++)d=await C.changeLiveMatch(d.id,d.revision,{type:'rally',side:'ours',kind:'point'});
  UI.openDetailedMatch(d,()=>{},()=>{});
 },lossMatch.id);
 console.log('TEACHAI LIVE PASS: private loss summary, unknowns, no repeated notice and early timeout completion');
 // A fresh match starts with its noncritical story collapsed.
 await information.locator('summary').tap();
 await p.locator('[data-match-story=ahead]').getByText('Демо команда камбэка · Вышли вперёд после −5',{exact:true}).waitFor();
 await p.getByText('Настройки TeachAI Live',{exact:true}).tap();
 const beforeAfter=p.getByRole('region',{name:'До и после тайм-аута'});
 assert.match(await beforeAfter.innerText(),/До: 0 из 5 · после: 5 из 5/);
 const cadence=p.getByLabel('Частота подсказок TeachAI',{exact:true});
 await cadence.selectOption('0');assert.equal(await beforeAfter.count(),0);
 assert.equal(await p.locator('[data-score-side="ours"]').innerText(),'6');
 await cadence.selectOption('4');assert.match(await beforeAfter.innerText(),/Изменение выигранных мячей: \+5/);
 await tap('Статистика');
 const recovered=p.locator('.vp-overview-team.ours .vp-overview-metric').filter({hasText:'Отыграно до выхода вперёд'});
 assert.equal(await recovered.locator('strong').innerText(),'5');
 await tap('Матч');
 await tap('Отменить последнее событие');
 await p.locator('[data-match-story=level]').getByText('Демо команда камбэка · Счёт сравняли после −5',{exact:true}).waitFor();
 const archive=await p.evaluate(async()=>{
  const C=await import('/js/coach.js'),UI=await import('/js/screens/coach-opponents.js'),M=await import('/js/model.js');
  const team=await C.saveTeam({name:'Демо команда досье'}),players=[];
  for(let i=1;i<=6;i++)players.push(await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'universal'}));
  const date=M.addDays(M.todayIso(),-1);
  const old=await C.saveMatch({teamId:team.id,date,opponent:'Раннее название гостей',sets:[{ours:25,theirs:20}],roster:players.map(p=>p.id),stats:{}});
  await UI.openPreMatchDossier(team,undefined,'Текущее название гостей',M.todayIso());
  return old.id;
 });
 await p.getByRole('heading',{name:'Предматчевое досье',exact:true}).waitFor();
 await p.getByLabel('Глубина истории').selectOption('all');
 await p.getByText('Встреч в этой выборке нет.',{exact:true}).waitFor();
 await p.getByText('Сопоставить встречи вручную · 0',{exact:true}).tap();
 await p.getByLabel('Связать встречу соперника').selectOption(archive);
 await tap('Добавить в это досье');
 await p.getByText('Матчей: 1 из 1 · В 1 / П 0 / Н 0 · партии 1:0',{exact:true}).waitFor();
 await p.getByText('Сопоставить встречи вручную · 1',{exact:true}).tap();
 await p.getByLabel('Связать встречу соперника').selectOption(archive);
 await tap('Сбросить правило для встречи');
 await p.getByText('Встреч в этой выборке нет.',{exact:true}).waitFor();
 const identities=await p.evaluate(async()=>{
  const C=await import('/js/coach.js'),UI=await import('/js/screens/coach-opponents.js'),M=await import('/js/model.js'),R=await import('/js/match-rules.js');
  const team=await C.saveTeam({name:'Демо команда двух встреч'}),players=[];
  for(let i=1;i<=6;i++)players.push(await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'universal'}));
  const lineup=players.map(x=>x.id),ids=[];
  for(let m=0;m<2;m++){
   const awayPlayers=Array.from({length:6},(_,i)=>({id:'away'+m+'_'+i,name:i?'Соперник '+i:'Седьмой номер',number:i===0?7:i}));
   const date=M.addDays(M.todayIso(),-m-1);
   let draft=await C.startDetailedMatch({teamId:team.id,teamName:team.name,date,opponent:'Команда со сменой состава',ourPlayers:players,
    awayPlayers,roster:lineup,lineup,awayLineup:awayPlayers.map(x=>x.id),libero:null,scheme:'5-1',bestOf:1,target:3,decider:3,firstServe:'ours',regulation:R.legacyRegulation});
   for(let i=0;i<3;i++)draft=await C.changeLiveMatch(draft.id,draft.revision,{type:'rally',side:'ours',kind:'point'});
   const saved=await C.finishLiveMatch(draft.id,draft.revision);
   const report=(await import('/js/screens/match-protocol.js')).buildMatchReport(saved).textContent;
   if(!report.includes('Ключевые отрезки партий')||!report.includes('Что видно из протокола')||!report.includes('Детализировано 0 из 3'))throw Error('Missing evidence in the coach report');
   ids.push(saved.id);
  }
  await UI.openPreMatchDossier(team,undefined,'Команда со сменой состава',M.todayIso());return ids;
 });
 const manual=p.getByText('Сопоставить игроков вручную',{exact:true});
 const chooseSource=async(i)=>{
  await manual.tap();
  await p.getByLabel('Матч для сопоставления игрока',{exact:true}).selectOption(identities[i]);
  await p.getByLabel('Игрок из записи матча',{exact:true}).selectOption('away'+i+'_0');
 };
 await chooseSource(0);
 await p.getByLabel('Подпись нового игрока',{exact:true}).fill('Игрок досье А');
 await tap('Подтвердить сопоставление');
 await p.getByText('Сопоставление игрока обновлено',{exact:true}).waitFor();
 await chooseSource(1);
 const existing=p.getByLabel('Игрок досье',{exact:true});
 assert.equal(await existing.inputValue(),'','same jersey and name do not preselect a match');
 await existing.selectOption({label:'Игрок досье А'});
 await tap('Подтвердить сопоставление');
 await manual.tap();
 await p.getByText('В выбранном периоде: 2 из 2 связей.',{exact:true}).waitFor();
 console.log('PRIVATE DOSSIER PASS: all-history scope, manual match link and reset, explicit player links without jersey merging');
 await p.evaluate(async()=>{
  const C=await import('/js/coach.js'), UI=await import('/js/screens/match-protocol.js'), M=await import('/js/model.js'), R=await import('/js/match-rules.js');
  const team=await C.saveTeam({name:'Демо команда перерыва'}),players=[];
  for(let i=1;i<=6;i++)players.push(await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'universal'}));
  const ids=players.map(x=>x.id);
  let d=await C.startDetailedMatch({teamId:team.id,teamName:team.name,date:M.todayIso(),opponent:'Гости перерыва',ourPlayers:players,
   awayPlayers:[],roster:ids,lineup:ids,awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:3,decider:3,firstServe:'ours',regulation:R.legacyRegulation});
  for(let i=0;i<3;i++)d=await C.changeLiveMatch(d.id,d.revision,{type:'rally',side:'ours',kind:'point'});
  UI.openDetailedMatch(d,()=>{},()=>{});
 });
 const nextSet=p.getByRole('region',{name:'Итоги партии и следующий старт',exact:true});
 await nextSet.getByRole('heading',{name:'Партия 2 · подготовка',exact:true}).waitFor();
 await nextSet.getByRole('heading',{name:'Демо команда перерыва · победитель партии',exact:true}).waitFor();
 await p.getByText('TeachAI Live · итоги партии',{exact:true}).tap();
 await p.getByText('На подаче: 3/3 · на приёме: 0/0 выигранных мячей.',{exact:true}).waitFor();
 assert.equal(await nextSet.getByRole('button',{name:'Начать партию',exact:true}).isEnabled(),true);
 // Saved match → private report → print only the selected player.
 const reviewPage=await ctx.newPage();reviewPage.on('pageerror',error=>errors.push(error.message));
 await reviewPage.goto(url);
 await reviewPage.evaluate(async()=>{
  const C=await import('/js/coach.js'),UI=await import('/js/screens/match-protocol.js'),R=await import('/js/match-rules.js'),M=await import('/js/model.js');
  const team=await C.saveTeam({name:'Демо команда самоанализа'}),players=[];
  for(let i=1;i<=6;i++)players.push(await C.savePlayer({teamId:team.id,name:'Тестовая спортсменка '+i,number:i,position:'universal'}));
  const ids=players.map(x=>x.id);
  let d=await C.startDetailedMatch({teamId:team.id,teamName:team.name,date:M.todayIso(),opponent:'Демо соперник',ourPlayers:players,
   awayPlayers:[],roster:ids,lineup:ids,awayLineup:[],libero:null,scheme:'5-1',bestOf:1,target:3,decider:3,firstServe:'ours',regulation:R.legacyRegulation});
  for(const [side,kind,player] of [['ours','ace',ids[0]],['theirs','serveError',ids[0]],['ours','kill',ids[2]],['ours','point',null]]) {
   d=await C.changeLiveMatch(d.id,d.revision,{type:'rally',side,kind,player});
  }
  window.print=()=>{};
  UI.openMatchReport(await C.finishLiveMatch(d.id,d.revision));
 });
 await reviewPage.getByRole('button',{name:'Разбор для игроков · PDF',exact:true}).tap();
 const out=reviewPage.locator('.player-review-body');
 await out.getByRole('heading',{name:'Мой разбор матча',exact:true}).waitFor();
 await out.getByText('Ошибка подачи',{exact:true}).first().waitFor();
 assert.equal(await out.getByText(/Тестовая спортсменка 2/).count(),0);
 await reviewPage.getByLabel('Для кого').selectOption('');
 await out.getByRole('heading',{name:'Разбор матча · команда',exact:true}).waitFor();
 assert.equal(await out.getByText(/Тестовая спортсменка 2/).count(),1);
 await reviewPage.getByLabel('Для кого').selectOption('0');
 await reviewPage.getByRole('button',{name:'Печать / сохранить PDF',exact:true}).tap();
 const printable=reviewPage.locator('#teachapp-print-report');
 assert.equal(await printable.count(),1);
 assert.equal(await printable.getByText(/Тестовая спортсменка 2/).count(),0);
 await reviewPage.evaluate(()=>dispatchEvent(new Event('afterprint')));
 assert.equal(await printable.count(),0);
 await reviewPage.getByRole('dialog',{name:'Разбор матча · PDF'}).getByRole('button',{name:'Назад',exact:true}).tap();
 await reviewPage.getByRole('button',{name:'Разбор для игроков · PDF',exact:true}).waitFor();
 await reviewPage.close();
 console.log('PLAYER MATCH REVIEW PASS: saved result, personal and team views, private print output');
 assert.deepEqual(errors,[]);
 console.log('PREMATCH MOBILE '+(chrome?'CHROMIUM':'WEBKIT')+' PASS: tap-through, saved incomplete input and wizard step, locked 50/50 draw, explicit toss and ready hints, one-click start, atomic draft consumption, publication settings round trip and confirmation details, opted-in offline announcement without duplicates; only a separate public tournament label goes to a compatible server; coach court at 320px, direct substitution and recorded side switch; judge mode, single score, undo, timeout, recent-history edit and position-first scoring shortcuts; court correction with cancel, saved reopen, undo and read-only layers; match point, comeback milestones, and undo.');
}finally{try{await b?.close();}finally{await new Promise(resolve=>server.close(resolve));}}
