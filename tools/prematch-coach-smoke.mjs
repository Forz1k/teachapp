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
   for(let i=1;i<=7;i++)await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'universal'});
  }
  const players=(await C.loadCoachTeamScope(team.id,'setup')).data.coachPlayers;
  const preset={lineup:players.slice(0,6).map(x=>x.id),scheme:'5-1',libero:players[6].id}, fixture={id:'synthetic-fixture',opponent:'Команда гостей',startAt:Date.now()};
  await UI.openDetailedSetup(team,players,()=>{},()=>{},preset,{fixture,onPreMatch:x=>{
   const phases=JSON.parse(sessionStorage.getItem('phases')||'[]');phases.push(x.phase);sessionStorage.setItem('phases',JSON.stringify(phases));
  }});
 });
 async function load(){await p.goto(url);await p.locator('.workspace-nav').waitFor();await r();}
 const step=n=>p.locator('[data-match-setup-step="'+n+'"]');
 const tap=t=>p.getByRole('button',{name:t,exact:true}).tap();
 const disk=()=>p.evaluate(async()=>{const C=await import('/js/coach.js'),D=await import('/js/match-setup-draft.js'), team=(await C.loadCoach()).coachTeams[0];return D.readMatchSetup(team.id,'synthetic-fixture');});
 await load();await step(1).waitFor();
 await p.getByPlaceholder('Турнир').fill('Лига');
 await tap('Далее');await step(2).waitFor();
 await tap('Далее');await step(3).waitFor();
 await p.locator('.vp-setup textarea').fill('7 Игрок\n12 ');
 await p.waitForFunction(async()=>{const C=await import('/js/coach.js'),D=await import('/js/match-setup-draft.js'), team=(await C.loadCoach()).coachTeams[0];return (await D.readMatchSetup(team.id,'synthetic-fixture'))?.awayRaw==='7 Игрок\n12 ';});
 await load();await step(3).waitFor();
 assert.equal(await p.locator('.vp-setup textarea').inputValue(),'7 Игрок\n12 ');
 await p.locator('.vp-setup textarea').fill('');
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
 await p.getByRole('heading',{name:'Матч подготовлен'}).waitFor();
 assert.deepEqual(JSON.parse(await p.evaluate(()=>sessionStorage.getItem('phases'))),['toss','ready']);
 assert.equal(await p.evaluate(async()=>{const C=await import('/js/coach.js');return (await C.listLiveMatches()).length;}),0);
 await load();await p.getByRole('heading',{name:'Матч подготовлен'}).waitFor();
 await tap('Начать матч');await p.locator('.vp-board-points').waitFor();
 assert.equal(await disk(),null);
 const matches=await p.evaluate(async()=>{const C=await import('/js/coach.js');return C.listLiveMatches();});
 assert.equal(matches.length,1);assert.equal(matches[0].competition,'Лига');assert.equal(matches[0].firstServe,winner);assert.equal(matches[0].ourSide,'left');
 assert.deepEqual(errors,[]);
 console.log('PREMATCH MOBILE '+(chrome?'CHROMIUM':'WEBKIT')+' PASS: tap-through, saved incomplete input and wizard step, locked 50/50 draw, explicit toss and ready hints, one-click start, atomic draft consumption.');
}finally{try{await b?.close();}finally{await new Promise(resolve=>server.close(resolve));}}
