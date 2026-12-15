/* Open only a local server and inject a synthetic spectator stream. No backend writes.
 * Optional: SPECTATOR_PLAYWRIGHT_PATH=/absolute/path/to/playwright/index.mjs
 * CHROME_BIN=/absolute/path/to/chromium, SPECTATOR_BROWSER=webkit/firefox/chromium.
 */
import {createServer} from 'node:http';
import {extname,resolve,sep,join} from 'node:path';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const output=resolve(process.env.TA_SPECTATOR_SHOTS||'artifacts/spectator');
if(process.env.TA_SPECTATOR_SHOTS)await mkdir(output,{recursive:true});
const root=resolve(process.argv[2]||process.cwd());
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const file=resolve(root,'.'+decodeURIComponent(path.endsWith('/')?path+'index.html':path));
  if(!file.startsWith(root+sep))throw Error('Path');
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
const pw=await import(process.env.SPECTATOR_PLAYWRIGHT_PATH||'playwright');
const engine=process.env.SPECTATOR_BROWSER||'chromium';
const browser=await pw[engine].launch({executablePath:engine==='chromium'?process.env.CHROME_BIN:undefined,args:engine==='chromium'?['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader']:[]});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
const errors=[],checks=[];
try {
 for(const [width,height] of [[320,740],[360,780],[390,844],[430,932],[768,1024],[1440,960],[2560,1440]]){
  const reduced=width!==1440;
  const page=await browser.newPage({viewport:{width,height},isMobile:engine!=='firefox'&&width<=430,hasTouch:width<=430,locale:'ru-RU',serviceWorkers:'block',reducedMotion:reduced?'reduce':'no-preference'});
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.addInitScript(()=>{
   // Hold only presentation timers during screenshots. The separate folded
   // LIVE smoke verifies the real cadence without substituting a clock.
   const schedule=window.setTimeout.bind(window),clear=window.clearTimeout.bind(window);
   const held=new Map();let handle=-1;
   window.setTimeout=(fn,ms,...args)=>{
    if(!window.__holdPresentation||![2200,2500,2600].includes(ms))return schedule(fn,ms,...args);
    const id=handle--;held.set(id,{fn,ms,args});return id;
   };
   window.clearTimeout=id=>{if(held.has(id))held.delete(id);else clear(id);};
   window.__hasHeld=ms=>[...held.values()].some(t=>t.ms===ms);
   window.__fireHeld=ms=>{
    const row=[...held].find(([,t])=>t.ms===ms);if(!row)return false;
    const [id,t]=row;held.delete(id);t.fn(...t.args);return true;
   };
   window.EventSource=class {
   constructor(){this.handlers={};window.__push=payload=>this.handlers.put?.({type:'put',data:JSON.stringify({path:'/',data:payload})});window.__drop=()=>this.onerror?.();window.__open=()=>this.onopen?.();setTimeout(()=>{this.onopen?.();window.__matchStreamReady=true;},0);}
   addEventListener(type,fn){this.handlers[type]=fn;}
   close(){}
  };});
  const now=Date.now();
  await page.goto(origin+'/live/?db=https%3A%2F%2Fdemo.firebaseio.com&owner=demo&team=volley');
  await page.waitForFunction(()=>window.__matchStreamReady===true);
  const scheduled={id:'fixture_demo',opponent:'Команда «Вектор»',startAt:now+8*3600000,competition:'Учебный кубок · Группа Б'};
  const archive={id:'result_demo',opponent:'Команда «Зенит»',startedAt:now-86400000,setsWon:{ours:3,theirs:1},sets:[{ours:25,theirs:18},{ours:25,theirs:16},{ours:20,theirs:25},{ours:25,theirs:17}]};
  const base={schema:1,team:'Команда «Импульс»',updatedAt:now,schedule:[scheduled],archive:[archive]};
  // Each emitted fixture is an actual new publication; keep its heartbeat
  // fresh even while software WebGL or screenshot encoding slows this agent.
  const feed=s=>page.evaluate(x=>window.__push({...x,updatedAt:Date.now()}),s);
  const screenshot=async (name,target)=>{if(process.env.TA_SPECTATOR_SHOTS&&[390,1440].includes(width)){
   if(target)await page.locator(target).evaluate(node=>node.scrollIntoView({block:'start',behavior:'instant'}));
   else await page.evaluate(()=>window.scrollTo(0,0));
   await page.screenshot({path:join(output,name+'-'+width+'.png'),animations:'disabled'});
  }};
  const noOverflow=async()=>assert.ok(await page.evaluate(expected=>document.documentElement.scrollWidth<=expected+1,width),'width '+width);
  const navFits=async()=>assert.ok(await page.locator('#portal-nav button').evaluateAll(nodes=>nodes.length===5&&nodes.every(button=>{
   const range=document.createRange();range.selectNodeContents(button);
   const box=button.getBoundingClientRect(),text=range.getBoundingClientRect();
   return range.getClientRects().length===1&&text.left>=box.left-1&&text.right<=box.right+1&&text.top>=box.top-1&&text.bottom<=box.bottom+1;
  })),'navigation labels fit at '+width);
  if(width<=768){
   const longName='Волейбольная команда '+('Сверхдлинноеназвание'.repeat(3));
   await feed({...base,team:longName,schedule:[{...scheduled,opponent:longName}],archive:[{...archive,opponent:longName}]});
   await page.locator('.sport-dashboard').waitFor();
   await noOverflow();await navFits();
  }
  await feed(base); await page.locator('.sport-dashboard').waitFor(); await noOverflow(); await screenshot('home');
  await page.getByRole('button',{name:'Матчи',exact:true}).click();
  await page.getByRole('button',{name:'Предстоящие',exact:true}).click();
  await page.locator('.fixture').waitFor(); await noOverflow(); await screenshot('schedule');
  await page.getByRole('button',{name:'Завершённые',exact:true}).click(); await page.locator('.result-card').waitFor(); await noOverflow(); await screenshot('archive');
  await page.getByRole('button',{name:'Команды',exact:true}).click(); await page.locator('.sport-club-banner').waitFor();
  await noOverflow();
  assert.equal(await page.locator('.sport-games .sport-result').count(),1);
  assert.equal(await page.locator('.sport-game-sets span').count(),4);
  await screenshot('team');
  await page.getByRole('button',{name:'Главная',exact:true}).click();
  const court={version:1,left:'ours',ours:[7,8,2,6,9,10],theirs:[1,3,4,5,11,12]};
  const moment={seq:9,set:3,kind:'ace',actor:'ours',winner:'ours',history:court,serve:'ours',before:{ours:15,theirs:12},after:{ours:16,theirs:12},clean:false,number:7,from:{side:'ours',zone:1},to:{side:'theirs',zone:5},author:{side:'ours',zone:1}};
  const match={id:'match_demo',scheduledId:'fixture_demo',opponent:scheduled.opponent,startedAt:now-480000,status:'live',set:3,score:moment.after,setsWon:{ours:1,theirs:1},sets:[{ours:25,theirs:19},{ours:22,theirs:25}],serve:'ours',
   court,courtMotion:{version:1,revision:10,transition:'rally',moments:[moment]},stats:[{side:'ours',number:7,points:8,attack:5,tip:1,ace:2,block:1},{side:'theirs',number:1,points:5,attack:4,tip:0,ace:0,block:1}],
   events:[{set:3,score:'16:12',side:'ours',kind:'ace',actor:'ours',number:7}]};
  await feed({...base,match});
  await page.locator('.live-studio-center').waitFor(); await noOverflow();
  assert.equal(await page.locator('.live-court-player').count(),12);
  assert.equal(await page.locator('.live-lineup:visible').count(),width<900?1:2);
  assert.ok(await page.locator('.live-court-points').last().evaluate(n=>n.getBoundingClientRect().bottom)<height);
  const currentNavRow=await page.locator('#portal-nav button').evaluateAll(nodes=>new Set(nodes.map(n=>Math.round(n.getBoundingClientRect().top))).size);
  assert.equal(currentNavRow,1,'compact one-row navigation');
  assert.equal(await page.getByText('null',{exact:true}).count(),0,'no text tokens in placeholder');
  assert.ok(await page.evaluate(()=>['ours','theirs'].every(side=>{
   const read=selector=>getComputedStyle(document.querySelector(selector+'[data-side="'+side+'"]')).getPropertyValue('--kit').trim();
   const color=read('.live-court-side');
   return color&&color===read('.live-lineup')&&color===read('.live-court-player');
  })),'consistent team colours');
  assert.equal(await page.locator('.lineup-kit').first().textContent(),'7');
  assert.deepEqual(await page.locator('.live-score-pair .live-court-points').allTextContents(),['16','12']);
  assert.equal(await page.locator('.live-set-chip.is-current').textContent(),'П3');
  await screenshot('live');
  const matchTabs=page.getByRole('tablist',{name:'Разделы матча'});
  assert.equal(await matchTabs.evaluate(n=>getComputedStyle(n).position),width<=700?'fixed':'static');
  for(const tab of await matchTabs.getByRole('tab').all())assert.ok((await tab.boundingBox()).height>=44);
  await matchTabs.getByRole('tab',{name:'Статистика'}).click();
  await page.getByRole('tabpanel',{name:'Статистика'}).locator('.details-grid').waitFor();
  await noOverflow();await screenshot('stats','#fan-match-panel');
  await matchTabs.getByRole('tab',{name:'Составы',exact:true}).click();
  const lineup=page.locator('#fan-match-panel .fan-court');
  await lineup.waitFor();
  if(width<=700){
   assert.equal(await lineup.locator('.fan-court-half:visible').getAttribute('data-side'),'ours');
   await lineup.locator('.fan-court-team-switch [data-side=theirs]').click();
   assert.equal(await lineup.locator('.fan-court-half:visible').getAttribute('data-side'),'theirs');
  }
  await noOverflow();await screenshot('lineup','#fan-match-panel');
  await matchTabs.getByRole('tab',{name:width<=700?'Матч':'Обзор',exact:true}).click();
  await page.getByRole('button',{name:'Игроки',exact:true}).click();
  await page.getByRole('button',{name:/Игрок №7 · Команда «Импульс»/}).click();
  await page.locator('.sport-player-detail').waitFor();
  assert.equal(await page.locator('.sport-player-detail img').count(),0);
  await noOverflow();await screenshot('player');
  await page.getByRole('button',{name:'Главная',exact:true}).click();
  if(width===390||width===1440){
   await page.evaluate(()=>{window.__holdPresentation=true;});
   const next={...moment,seq:10,before:moment.after,after:{ours:17,theirs:12}};
   await feed({...base,match:{...match,score:next.after,courtMotion:{...match.courtMotion,revision:11,moments:[moment,next]}}});
   const card=page.locator('.live-court-ground .live-court-comment[data-kind=ace]:visible');
   await card.waitFor({timeout:3000});
   assert.equal(await card.locator('.live-event-number').textContent(),'№7');
   assert.match(await card.evaluate(node=>getComputedStyle(node,'::after').backgroundImage),/volley26-ace-frame\.svg/);
   assert.ok(await card.evaluate(node=>{
    const ground=node.parentElement.getBoundingClientRect(),card=node.getBoundingClientRect();
    const board=document.querySelector('.live-court-board').getBoundingClientRect();
    return card.top>=ground.top&&card.bottom<=ground.bottom&&card.top>board.bottom;
   }),'event card stays on court below the score');
   assert.deepEqual(await page.locator('.live-score-pair .live-court-points').allTextContents(),['17','12']);
   assert.ok(await page.evaluate(()=>window.__hasHeld(2600)));
   await screenshot('event-ace');
   const close=card.getByRole('button',{name:'Закрыть игровую плашку',exact:true});
   const box=await close.boundingBox();
   assert.ok(box.width>=44&&box.height>=44);
   if(reduced){
    assert.equal(await card.evaluate(node=>getComputedStyle(node).animationName),'none');
    await close.tap();
    await card.waitFor({state:'hidden'});
    assert.equal(await page.locator('.live-court').getAttribute('data-view'),'live');
   }else{
    assert.ok(await page.evaluate(()=>window.__fireHeld(2200)));
    await page.locator('.live-court-comment[data-leaving]').waitFor();
    assert.ok(await page.evaluate(()=>window.__fireHeld(2600)));
    await page.locator('.live-court[data-view=replay]').waitFor({timeout:4000});
    assert.ok(await page.evaluate(()=>window.__hasHeld(2500)));
   }
   const third={...next,seq:11,before:next.after,after:{ours:18,theirs:12}};
   await feed({...base,match:{...match,score:third.after,courtMotion:{...match.courtMotion,revision:12,moments:[moment,next,third]}}});
   const streak=page.locator('.live-court-ground .live-court-comment[data-kind=streak]:visible');
   await streak.waitFor({timeout:2500});
   assert.equal(await page.locator('.live-court').getAttribute('data-view'),'live','new rally interrupts automated replay');
   assert.deepEqual(await page.locator('.live-score-pair .live-court-points').allTextContents(),['18','12']);
   assert.match(await streak.textContent(),/3 подряд/);
   assert.equal(await streak.locator('.live-comment-point').textContent(),'','a streak does not add another point');
   await screenshot('event-streak');
   await page.keyboard.press('Escape');
   await streak.waitFor({state:'hidden'});
   assert.equal(await page.locator('.live-court').getAttribute('data-view'),'live');
   assert.equal(await page.evaluate(()=>window.__hasHeld(2600)||window.__hasHeld(2500)),false);
   await page.evaluate(()=>{window.__holdPresentation=false;});
   await feed({...base,match:{...match,courtMotion:{...match.courtMotion,revision:13,transition:'courtFix'}}});
  }
  await page.locator('[data-live-match-tab=stats]').click();
  await page.locator('.flow-map').waitFor({timeout:4000});
  assert.equal(await page.locator('.flow-map-cell').count(),12);
  await noOverflow();
  await page.locator('[data-live-match-tab=overview]').click();
  await page.evaluate(()=>window.scrollTo(0,0));
  if(width===1440&&engine==='chromium'){
   await page.locator('.v3-live-more>summary').click();
   const arena=page.getByRole('button',{name:'3D-повтор',exact:true});await arena.click();
   await page.locator('.arena-root canvas').waitFor();
   assert.equal(await page.locator('.live-court-ground').isVisible(),false);
   await screenshot('replay-3d');
   await page.locator('.arena-root').waitFor({state:'hidden',timeout:12000});
   assert.ok(await page.locator('.live-court-ground').isVisible());
  }
  const lineupKey='.live-lineup[data-side=ours] details[data-lineup-key="ours:zone1"]';
  await page.locator(lineupKey+' summary').click();
  assert.ok(await page.locator(lineupKey).evaluate(d=>d.open));
  await feed({...base,match:{...match,stats:[...match.stats]}});
  assert.ok(await page.locator(lineupKey).evaluate(d=>d.open));
  const stable=await page.locator('.live-court-board').elementHandle();
  await page.evaluate(()=>window.__drop());
  await page.locator('.live-court[data-view=stale]').waitFor();
  await page.evaluate(()=>window.__open());await feed({...base,match});
  await page.locator('.live-court[data-view=live]').waitFor();
  assert.ok(await stable.evaluate(n=>n.isConnected));
  const replay=page.getByRole('button',{name:'Повтор',exact:true});
  await replay.click();await page.locator('.live-court[data-view=replay]').waitFor();
  await page.getByRole('button',{name:'Вернуться к LIVE',exact:true}).click();
  await page.locator('.live-court[data-view=live]').waitFor();
  const timeoutStart=await page.evaluate(()=>Date.now());
  const timeout={side:'ours',startedAt:timeoutStart,deadline:timeoutStart+30000,remaining:1,ownStreak:2};
  await feed({...base,updatedAt:timeoutStart,match:{...match,timeout}});
  const timeoutGraphic=page.locator('.live-court-ground[data-timeout] .fan-timeout');
  await timeoutGraphic.waitFor();
  assert.match(await timeoutGraphic.locator('.fan-timeout-remaining').textContent(),/: 1$/);
  assert.ok(await timeoutGraphic.evaluate(node=>node.getBoundingClientRect().width/node.closest('.live-court-ground').getBoundingClientRect().width>.96));
  assert.equal(await timeoutGraphic.locator('.fan-timeout-brand').count(),1);
  assert.equal(await page.getByRole('button',{name:'Повтор',exact:true}).isVisible(),false);
  await feed({...base,match});
  const substituted={...match,court:{...court,ours:[7,14,2,6,9,10]},courtMotion:{...match.courtMotion,revision:11,transition:'sub'}};
  await feed({...base,match:substituted});
  assert.ok(await page.locator('.live-court-number').getByText('14',{exact:true}).count());
  await feed({...base,match:{...match,courtMotion:{...match.courtMotion,revision:12,transition:'courtFix'}}});
  await page.locator('.live-court-player:not([aria-hidden=true]) .live-court-number').getByText('14',{exact:true}).waitFor({state:'hidden'});
  const switched={...match,court:{...court,left:'theirs'},courtMotion:{...match.courtMotion,revision:13,transition:'changeEnds'}};
  await feed({...base,match:switched});
  assert.equal(await page.locator('.live-court-side').first().getAttribute('data-side'),'theirs');
  assert.deepEqual(await page.locator('.live-score-pair .live-court-points').allTextContents(),['12','16']);
  if(width<900){await page.locator('.live-lineup-switch [data-side=theirs]').click();assert.equal(await page.locator('.live-lineup:visible').getAttribute('data-side'),'theirs');}
  const final={...match,status:'finished',court:undefined,courtMotion:undefined,setsWon:{ours:3,theirs:2},sets:[{ours:25,theirs:19},{ours:22,theirs:25},{ours:25,theirs:20},{ours:20,theirs:25},{ours:15,theirs:13}],spotlight:{kind:'mvp',ours:7,theirs:1}};
  await feed({...base,schedule:[],match:final});
  const awards=page.locator('.sport-award');
  await awards.first().waitFor();assert.equal(await awards.count(),2);await noOverflow();
  assert.deepEqual(await awards.locator('.sport-award-title').allTextContents(),['Игрок №7','Игрок №1']);
  assert.deepEqual(await awards.first().locator('.award-stat-plate dd').allTextContents(),['8','5','2','1']);
  assert.equal(await awards.locator('.award-jersey svg').count(),2);
  assert.equal(await page.locator('.award-stage-caption').textContent(),'Подтверждено тренером');
  assert.match(await awards.first().locator('.award-stat-plate').evaluate(n=>getComputedStyle(n,'::before').backgroundImage),/volley26-mvp-frame\.svg/);
  assert.equal(await awards.locator('img:not(.award-team-mark)').count(),0,'jersey alone never authorizes an identity photo');
  if(reduced)assert.equal(await awards.first().evaluate(n=>getComputedStyle(n).animationName),'none');
  const panel=await page.locator('.sport-award-section').elementHandle();
  await feed({...base,updatedAt:Date.now(),schedule:[],match:final});
  assert.equal(await panel.evaluate(n=>n.isConnected),true,'identical snapshot does not replay the award');
  const totals=await page.locator('.day-stage .team-score').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));
  assert.equal(totals.length,2);
  assert.ok(Math.abs(totals[0]-totals[1])<2,'aligned final score at '+width);
  await screenshot('final');
  if(process.env.TA_SPECTATOR_SHOTS&&[390,1440].includes(width))await page.locator('.sport-award-section').screenshot({path:join(output,'mvp-'+width+'.png'),animations:'disabled'});
  const single={...final,stats:[],spotlight:{kind:'mvp',theirs:1}};
  await feed({...base,schedule:[],match:single});
  assert.equal(await awards.count(),1);
  assert.equal(await awards.locator('.award-stat-plate').count(),0,'missing metrics do not become zeroes');
  await awards.getByText('Индивидуальная статистика не опубликована.').waitFor();
  await noOverflow();
  const sweep={...final,setsWon:{ours:3,theirs:0},sets:[{ours:25,theirs:19},{ours:25,theirs:20},{ours:25,theirs:16}],spotlight:undefined};
  await feed({...base,schedule:[],match:sweep});
  assert.equal(await awards.count(),0);await noOverflow();
  await page.getByRole('button',{name:'Игроки',exact:true}).click();await page.getByRole('heading',{name:'Игроки',exact:true}).waitFor();await noOverflow();
  assert.equal(await page.locator('a[href*="photo"],img[src*="photo"]').count(),0);
  const passed={width,height,layout:'ok',live:true,replay:true,timeout:true,undo:true,stale:true,sideSwitch:true,doubleMvp:true};
  checks.push(passed);console.log('SPECTATOR '+width+' PASS');
  await page.close();
 }
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({checks,errors},null,2));if(process.env.TA_SPECTATOR_SHOTS)await writeFile(join(output,'checks.json'),JSON.stringify({checks,errors},null,2));
}finally{await browser.close();await new Promise(r=>server.close(r));}
