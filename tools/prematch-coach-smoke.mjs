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
   for(let i=1;i<=8;i++)await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'universal'});
  }
  const players=(await C.loadCoachTeamScope(team.id,'setup')).data.coachPlayers;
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
 assert.deepEqual(errors,[]);
 console.log('PREMATCH MOBILE '+(chrome?'CHROMIUM':'WEBKIT')+' PASS: tap-through, saved incomplete input and wizard step, locked 50/50 draw, explicit toss and ready hints, one-click start, atomic draft consumption, publication settings round trip and confirmation details, opted-in offline announcement without duplicates; only a separate public tournament label goes to a compatible server; coach court at 320px, direct substitution and recorded side switch.');
}finally{try{await b?.close();}finally{await new Promise(resolve=>server.close(resolve));}}
