import {withRehearsal} from './volley-lab/harness.mjs';
import {viewerTarget} from '../js/public-portal.js';
import {mediaTarget} from '../js/public-media.js';
/* One unchanged, synthetic LIVE feed for a responsive first-screen comparison. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve,sep,extname,join} from 'node:path';
const {chromium,webkit}=await import(process.env.SPECTATOR_PLAYWRIGHT_PATH||'playwright');
const root=resolve(process.argv[2]||process.cwd());
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const file=resolve(root,'.'+decodeURIComponent(path.endsWith('/')?path+'index.html':path));
  if(!file.startsWith(root+sep))throw Error('Path');
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(withRehearsal(file,bytes));
 }catch{res.writeHead(404);res.end();}
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port,observe=process.env.TA_LIVE_OBSERVE==='1',screens=process.env.TA_LIVE_SHOTS;
if(screens)await mkdir(screens,{recursive:true});
let browser;
try{
 const chrome=process.env.PREMATCH_CHROME_BIN;
 browser=chrome?await chromium.launch({executablePath:chrome}):await webkit.launch();
 for(const [width,height] of [[320,568],[390,844],[1440,900],[2560,1440]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
  try{
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   // The default synthetic LIVE feed replaces EventSource, not fetch. Serve
   // the corresponding empty media document locally instead of relying on
   // which engine reports the intentionally blocked network request.
   const defaultMedia=mediaTarget(viewerTarget(origin+'/live/').address);
   const noticeMedia='https://notices-demo.firebaseio.com/publicMedia/demo/team.json';
   const defaultFixture=origin+'/__qa/default-media',noticeFixture=origin+'/__qa/notice-media';
   await ctx.route(defaultFixture,r=>{
    assert.equal(r.request().method(),'GET');
    assert.equal(r.request().headers().authorization,undefined);
    return r.fulfill({json:null,headers:{'Access-Control-Allow-Origin':origin}});
   });
   const page=await ctx.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(({defaultMedia,noticeMedia,defaultFixture,noticeFixture})=>{
    const route=new Map([[defaultMedia,defaultFixture],[noticeMedia,noticeFixture]]),fetch=window.fetch.bind(window);
    window.fetch=(input,init)=>fetch(typeof input==='string'&&route.has(input)?route.get(input):input,init);
    window.EventSource=class {
    constructor(){this.handlers={};window.__feedScore=data=>this.handlers.put?.({type:'put',data:JSON.stringify({path:'/',data})});window.__dropScore=()=>this.onerror?.();window.__openScore=()=>this.onopen?.();setTimeout(()=>this.onopen?.(),0);}
    addEventListener(type,fn){this.handlers[type]=fn;}
    close(){}
   };},{defaultMedia,noticeMedia,defaultFixture,noticeFixture});
   const now=Date.now();
   await page.clock.setFixedTime(new Date(now));
   await page.goto(origin+'/live/');
   await page.waitForFunction(()=>typeof window.__feedScore==='function');
   const data={schema:1,team:'Гимназия с длинным названием',updatedAt:now,schedule:[],archive:[],
    match:{id:'fold_live',opponent:'Команда соперника с длинным названием',startedAt:now-600000,status:'live',set:2,sets:[{ours:25,theirs:18}],setsWon:{ours:1,theirs:0},score:{ours:8,theirs:7},serve:'ours'}};
   const feed=value=>page.evaluate(x=>window.__feedScore(x),value);
   await feed(data);
   await page.getByText('LIVE',{exact:true}).waitFor();
   const geometry=()=>page.evaluate(()=>{
    const box=n=>n.getBoundingClientRect();
    const [left,right]=document.querySelectorAll('.team-score');
    return {hero:Math.round(box(document.querySelector('.hero')).height),top:Math.round(box(left).top),bottom:Math.round(Math.max(box(left).bottom,box(right).bottom)),overflow:document.documentElement.scrollWidth-innerWidth,aligned:Math.abs(box(left).top-box(right).top)};
   });
   const first=await geometry();
   if(screens)await page.screenshot({path:join(screens,width+'x'+height+'.png')});
   if(!observe){
    assert.ok(first.overflow<=1,'horizontal overflow at '+width);
    assert.ok(first.bottom<height,'score must fit on the first screen at '+width);
    assert.ok(first.aligned<=1,'scores align at '+width);
    if(width===320)assert.ok(first.bottom<=455,'leave space for names and current serve below the score');
    assert.equal(await page.locator('.day-stage .sets .current').count(),0,'do not repeat the current score below the board');
   }
   // Instrument the same 20 score-only snapshots in either a baseline or
   // candidate build. Track stable node identity, not browser-dependent FPS.
   const work=await page.evaluate(initial=>{
    let n=0,score=0;const start=performance.now();
    const hero=document.querySelector('.hero'),crest=hero.querySelector('.team-icon img'),button=hero.querySelector('.scoreboard-toggle');
    let lastHero=hero;
    for(let i=0;i<20;i++){
     window.__feedScore({...initial,match:{...initial.match,score:{ours:i%2?10:9,theirs:7}}});
     const current=document.querySelector('.hero');
     if(current!==lastHero)n++;
     lastHero=current;
     if(current.querySelector('[data-score-side=ours]').textContent===String(i%2?10:9))score++;
    }
    const last=document.querySelector('.hero');
    return {heroSwaps:n,correctScores:score,crestStable:last.querySelector('.team-icon img')===crest,buttonStable:last.querySelector('.scoreboard-toggle')===button,ms:Math.round(performance.now()-start)};
   },data);
   assert.equal(work.correctScores,20);
   if(!observe){assert.equal(work.heroSwaps,0);assert.equal(work.crestStable,true);assert.equal(work.buttonStable,true);}
   await page.locator('.team.ours .team-score').getByText('10',{exact:true}).waitFor();
   const scored=await geometry();
   if(!observe)assert.ok(Math.abs(first.top-scored.top)<=1,'score position must not jump at '+width);
   if(!observe&&width===320){
    await page.locator('.scoreboard-toggle').click();
    const onBoard=page.locator('.match-scoreboard-team[data-side=ours] .match-scoreboard-points');
    assert.equal(await onBoard.innerText(),'10','reused control opens the latest score');
    await feed({...data,match:{...data.match,score:{ours:11,theirs:7}}});
    assert.equal(await onBoard.innerText(),'11','opened scoreboard still updates');
    await page.locator('.match-scoreboard-exit').click();
    await feed({...data,match:{...data.match,score:{ours:10,theirs:7},serve:'theirs'}});
    assert.match(await page.locator('.team.theirs .serve-mark.active').innerText(),/Подача/);
    await feed({...data,match:{...data.match,score:{ours:10,theirs:7},timeout:{side:'theirs',startedAt:now,deadline:now+30000,remaining:1,ownStreak:0}}});
    await page.locator('.hero .status-pill').getByText('ТАЙМ-АУТ',{exact:true}).waitFor();
    assert.equal(await page.locator('.fan-timeout').getByRole('timer').innerText(),'0:30');
    const onTimeout=await geometry();
    assert.ok(onTimeout.bottom<height,'score must remain visible during a timeout');
    assert.equal(await page.locator('.hero .serve-mark').count(),0);
   }
   await page.evaluate(()=>window.__dropScore());
   await page.getByText('ПОСЛЕДНИЙ СЧЁТ',{exact:true}).waitFor();
   assert.equal(await page.locator('#portal').getByText('10:7',{exact:true}).isVisible(),true);
   assert.equal(await page.locator('.hero .serve-mark.active').count(),0);

   if(!observe&&width===320){
    // Construct a new viewer session so speech is bound to the fixture before startup.
    await page.addInitScript(()=>{
     const spoken=[];window.__dramaVoices=spoken;
     Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{speak:x=>spoken.push(x.text),cancel(){}}});
     window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
    });
    await page.goto(origin+'/live/?testcache=drama125');
    await page.waitForFunction(()=>typeof window.__feedScore==='function');
    const events=[];
    for(let i=1;i<=5;i++)events.push({set:1,score:'0:'+i,side:'theirs',actor:'theirs',kind:'point'});
    for(let i=1;i<=8;i++)events.push({set:1,score:i+':5',side:'ours',actor:'ours',kind:i>=6?'ace':'point'});
    const story=(ours,spotlight)=>{
     const finish=ours===8;
     return {...data,match:{...data.match,id:'drama_live',set:1,status:finish?'finished':'live',
      sets:finish?[{ours:8,theirs:5}]:[],setsWon:{ours:finish?1:0,theirs:0},score:{ours,theirs:5},
      events:events.slice(0,ours+5),...(spotlight?{spotlight}:{})}};
    };
    const comeback=(phase,n)=>({kind:'comeback',side:'ours',phase,deficit:5,from:5,set:1,at:n+':5'});
    const point={kind:'point',ours:true,set:1,at:'7:5'};
    const speech=()=>page.evaluate(()=>window.__dramaVoices);
    const ribbon=page.locator('.day-moment');
    await feed(story(5,comeback('level',5)));await ribbon.getByText('Сравняли счёт',{exact:true}).waitFor();
    assert.equal(await ribbon.getAttribute('role'),null);
    assert.deepEqual(await speech(),[]);
    await page.getByRole('button',{name:'Включить озвучивание',exact:true}).click();
    await feed(story(6,comeback('ahead',6)));await ribbon.getByText('Камбэк',{exact:true}).waitFor();
    assert.equal(await ribbon.getAttribute('role'),'status');
    assert.equal(await ribbon.evaluate(n=>getComputedStyle(n).animationName),'none');
    assert.equal(await page.locator('.fan-rally-banner').count(),0,'ace cannot supersede the comeback notice');
    assert.match((await speech())[0],/Камбэк/);
    await page.locator('[data-live-match-tab=timeline]').click();
    const comparison=page.locator('.match-flow-comparison');
    assert.match(await comparison.innerText(),/Причина известна для 1 из 11/);
    assert.deepEqual(await comparison.locator('tbody tr td').allTextContents(),['1','—']);
    assert.equal(await comparison.locator('tbody tr').count(),1,'do not list missing metrics as zeroes');
    await page.locator('[data-live-match-tab=overview]').click();
    await feed(story(5,comeback('level',5)));await feed(story(6,comeback('ahead',6)));
    assert.equal(await ribbon.getAttribute('role'),null);
    assert.equal((await speech()).length,1);
    await page.evaluate(()=>{window.__dropScore();window.__openScore();});
    await feed(story(6,comeback('ahead',6)));
    assert.equal(await ribbon.getAttribute('role'),null);
    assert.equal((await speech()).length,1);
    await feed(story(7,point));await ribbon.getByText('Матчбол',{exact:true}).waitFor();
    assert.match((await speech())[1],/Матчбол/);
    await feed(story(8));await page.locator('.fan-final').waitFor();
    assert.match((await speech())[2],/выигрывает матч/);
    assert.equal(await page.locator('.fan-rally-banner').count(),0,'ace cannot supersede final');
    assert.equal(await page.locator('.fan-sparks').count(),0);
    await feed(story(8,{kind:'mvp',ours:6}));await ribbon.getByText('MVP матча',{exact:true}).waitFor();
    assert.equal((await speech()).length,3);
    await page.evaluate(()=>{window.__dropScore();window.__openScore();});await feed(story(8,{kind:'mvp',ours:6}));
    assert.equal(await ribbon.getAttribute('role'),null);
    assert.equal((await speech()).length,3);
    console.log('VIEWER DRAMA PASS: confirmed comeback, undo and reconnect fence, match point and final priority, opt-in speech, reduced motion and confirmed MVP');

    // Both endpoints are fixtures: the EventSource above and one intercepted, read-only media URL.
    const news=(publicId,title)=>({publicId,title,type:'news',date:'2026-12-10',body:'Синтетическая публикация'});
    const old=news('previous','Первая публикация'),added=news('added','Новый обзор встречи');
    let rows=[old],reads=0;
    await ctx.route(noticeFixture,r=>{
     assert.equal(r.request().method(),'GET');
     reads++;
     return r.fulfill({json:{schema:1,news:rows},headers:{'Access-Control-Allow-Origin':origin}});
    });
    await page.goto(origin+'/live/?db=https%3A%2F%2Fnotices-demo.firebaseio.com&owner=demo&team=team');
    await page.waitForFunction(()=>typeof window.__feedScore==='function');
    const idle={...data,match:null};
    await feed(idle);
    await page.locator('#fan-notices > summary').click();
    const optNews=page.getByLabel('Новые публикации',{exact:true}),optSchedule=page.getByLabel('Изменения расписания',{exact:true});
    const notice=page.locator('#fan-notice');
    assert.equal(await optNews.isChecked(),false);
    assert.equal(await optSchedule.isChecked(),false);
    await optNews.check();await optSchedule.check();
    await page.locator('#fan-open-news').click();
    await page.getByText(old.title,{exact:true}).waitFor();
    assert.equal(await notice.isVisible(),false,'opt-in is not a replay of existing news');
    const refresh=async(next,title)=>{
     rows=next;
     const before=reads;
     await page.getByRole('button',{name:'Обновить',exact:true}).click();
     await page.getByText(title,{exact:true}).waitFor();
     assert.ok(reads>before);
    };
    await refresh([old,added],added.title);
    assert.equal(await notice.innerText(),'Новая публикация · '+added.title);
    await optNews.uncheck();await optNews.check();
    assert.equal(await notice.isVisible(),false);
    await refresh([old,{...added,title:'Отредактированный обзор'}],'Отредактированный обзор');
    assert.equal(await notice.isVisible(),false,'edits are not newly published news');
    await refresh([old],old.title);
    await refresh([old,added],added.title);
    assert.equal(await notice.isVisible(),false,'restoring an already seen item does not repeat the notice');

    const fixture={id:'notice_fixture',opponent:'Команда гостей',startAt:now+3600000};
    await feed({...idle,updatedAt:now+1,schedule:[fixture]});
    assert.equal(await notice.innerText(),'Новая встреча в расписании · Команда гостей');
    await optSchedule.uncheck();await optSchedule.check();
    await feed({...idle,updatedAt:now+2,schedule:[fixture]});
    assert.equal(await notice.isVisible(),false,'same fixture does not repeat');
    await feed({...idle,updatedAt:now+3,schedule:[{...fixture,startAt:now+7200000}]});
    assert.equal(await notice.innerText(),'Изменилось время встречи · Команда гостей');
    await optSchedule.uncheck();
    await feed({...idle,updatedAt:now+4,schedule:[]});
    assert.equal(await notice.isVisible(),false,'opting out suppresses later schedule changes');
    console.log('VIEWER NOTICE PASS: real controls, first-news silence, read-only refresh, no repeats, schedule opt-out');

    // Same match moves from schedule to LIVE, final and then the public archive.
    // A withdrawn result must not remain visible on a previously shared link.
    const host='https://notices-demo.firebaseio.com';
    const readJSON=(r,value)=>{
     assert.equal(r.request().method(),'GET');
     return r.fulfill({json:value,headers:{'Access-Control-Allow-Origin':origin}});
    };
    let tournamentCapability=false,tournamentLink=null,tournamentReads=0;
    await ctx.route(host+'/publicPortalCapabilities/archiveTournamentLinks.json',r=>readJSON(r,tournamentCapability));
    await ctx.route(url=>url.origin===host&&url.pathname.startsWith('/publicMatchTournaments/demo/team/'),r=>{
     assert.equal(new URL(r.request().url()).search,'','viewer must not send a token');
     tournamentReads++;
     return readJSON(r,r.request().url().endsWith('/archived_fixture.json')?tournamentLink:null);
    });
    await ctx.route(host+'/archiveMigration/demo/team.json',r=>readJSON(r,null));
    await ctx.route(url=>url.origin===host&&url.pathname==='/publicMatchArchive/demo/team.json',r=>readJSON(r,null));
    const start=now-120000,id='archived_fixture';
    const match={id,scheduledId:fixture.id,opponent:fixture.opponent,startedAt:start,status:'live',set:1,sets:[],setsWon:{ours:0,theirs:0},score:{ours:7,theirs:5},serve:'ours'};
    await page.locator('[data-tab=overview]').click();
    await feed({...idle,updatedAt:now+5,schedule:[fixture]});
    assert.equal(await page.getByText('LIVE',{exact:true}).count(),0,'a fixture alone is not LIVE');
    await feed({...idle,updatedAt:now+6,schedule:[fixture],match});
    await page.getByText('LIVE',{exact:true}).waitFor();
    const result={id,opponent:match.opponent,startedAt:start,setsWon:{ours:1,theirs:0},sets:[{ours:8,theirs:5}]};
    await feed({...idle,updatedAt:now+7,match:{...match,...result,status:'finished',score:result.sets[0]},archive:[result]});
    await page.locator('.fan-final').waitFor();
    const archived={...idle,updatedAt:now+8,archive:[result]};
    await feed(archived);
    await page.locator('#portal-nav [data-tab=matches]').click();await page.locator('#portal [data-tab=results]').click();
    const open=page.locator('.result-card a',{hasText:fixture.opponent});
    const href=await open.getAttribute('href');
    assert.equal(new URL(href,origin).searchParams.get('match'),id);
    await page.goto(href);
    await page.waitForFunction(()=>typeof window.__feedScore==='function');
    await feed(archived);
    await page.locator('.historical-score').waitFor();
    assert.match(await page.locator('.historical-sets').innerText(),/8 : 5/);
    await feed({...idle,updatedAt:now+9});
    await page.getByText('Результат не найден или снят с публикации.',{exact:true}).waitFor();
    assert.equal(await page.locator('.historical-score').count(),0);
    await page.reload();await page.waitForFunction(()=>typeof window.__feedScore==='function');
    await feed({...idle,updatedAt:now+10});
    await page.getByText('Результат не найден или снят с публикации.',{exact:true}).waitFor();
    assert.equal(await page.locator('.historical-score').count(),0);
    console.log('VIEWER ARCHIVE PASS: scheduled → LIVE → final → score-only archive → withdrawn on fresh link');
    assert.equal(tournamentReads,0,'legacy archive makes no link reads');
    tournamentCapability=true;
    tournamentLink={version:1,resultKey:String(start).padStart(16,'0')+'_'+id,tournament:{id:'all',name:'Зимний кубок'}};
    const unrelated={...result,id:'unrelated',opponent:'Другая школа'};
    await page.goto(origin+'/live/?db='+encodeURIComponent(host)+'&owner=demo&team=team');
    await page.waitForFunction(()=>typeof window.__feedScore==='function');
    await feed({...archived,archive:[result,unrelated]});
    await page.locator('#portal-nav [data-tab=matches]').click();await page.locator('#portal [data-tab=results]').click();
    await page.getByRole('button',{name:'Проверить связи с турнирами',exact:true}).click();
    const choose=page.getByRole('combobox',{name:'Турнир',exact:true});
    await choose.selectOption('all');
    assert.equal(await page.locator('.results-panel .result-card').count(),1);
    assert.match(await page.locator('.results-panel .result-card').innerText(),/Команда гостей/);
    const search=page.getByRole('searchbox',{name:'Поиск по сопернику'});
    await search.fill('Другая школа');
    assert.equal(await page.locator('.results-panel .result-card').count(),0);
    await search.fill('');
    await choose.selectOption('');
    assert.equal(await page.locator('.results-panel .result-card').count(),2);
    assert.equal(tournamentReads,2,'only exact loaded records checked');
    tournamentLink=null;
    await page.getByRole('button',{name:'Обновить связи с турнирами',exact:true}).click();
    await page.getByText('Среди проверенных матчей нет подтверждённых связей с турнирами.',{exact:true}).waitFor();
    assert.equal(await choose.count(),0,'removed link cannot leave a stale filter');
    assert.equal(await page.locator('.results-panel .result-card').count(),2,'score archive stays intact');
    console.log('VIEWER TOURNAMENT PASS: legacy no reads, exact filter, combined search, association withdrawal');

    const rehearsalId='test-viewer-parity';
    const testHref=await page.evaluate(async id=>(await import('/js/public-portal.js')).rehearsalLink(location.origin+'/',id),rehearsalId);
    assert.ok((await page.goto(testHref))?.ok(),'public test fixture must load at the actual viewer path');
    await page.waitForFunction(()=>typeof window.__feedScore==='function');
    const example={...data,team:'ТЕСТ · Синие',match:{...data.match,id:rehearsalId,opponent:'ТЕСТ · Красные'}};
    await feed(example);
    await page.getByText('ТЕСТОВЫЙ МАТЧ',{exact:true}).waitFor();
    await page.locator('#fan-open-news').click();
    await page.getByRole('heading',{name:'ТЕСТ · Анонс кубка',exact:true}).waitFor();
    await page.locator('[data-tab=tournaments]').click();
    await page.getByRole('heading',{name:'ТЕСТ · Кубок',exact:true}).waitFor();
    await page.locator('[data-tab=overview]').click();
    await page.locator('[data-live-match-tab=lineup]').click();
    await page.getByText(/Пример на вымышленных номерах/).waitFor();
    await page.locator('.fan-court button[data-zone]').first().waitFor({state:'attached'});
    assert.equal(await page.locator('.fan-court button[data-zone]').count(),12);
    await feed({...example,match:{...example.match,court:{version:1,left:'theirs',ours:[2,3,4,5,6,1],theirs:[1,2,3,4,5,6]}}});
    await page.waitForFunction(()=>document.querySelector('.fan-court-half')?.dataset.side==='theirs');
    const rosterSwitch=page.locator('.fan-court-team-switch');
    if(await rosterSwitch.isVisible()){
     assert.equal(await page.locator('.fan-court-half:visible').getAttribute('data-side'),'ours','changing ends keeps the chosen team');
     await rosterSwitch.locator('[data-side=theirs]').click();
     assert.equal(await page.locator('.fan-court-half:visible').getAttribute('data-side'),'theirs');
     await rosterSwitch.locator('[data-side=ours]').click();
    }
    assert.equal(await page.getByText(/Пример на вымышленных номерах/).count(),0);
    const zone=page.locator('.fan-court-half[data-side=ours] button[data-zone="1"]');
    await zone.click();
    assert.match(await page.locator('.fan-court-detail').innerText(),/зона P1 · задняя линия · №2/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await feed(null);
    await page.getByRole('heading',{name:'ТЕСТ · Эфир не опубликован',exact:true}).waitFor();
    assert.equal(await page.locator('.fan-court').count(),0);
    console.log('TEST VIEWER PARITY PASS: shared sections and marked sample, exact incoming sides, interactive zones, withdrawal');

    const writer=await ctx.newPage();
    try{
     await writer.goto(origin+'/live/');
     const deviceHref=await writer.evaluate(async({now,base})=>{
      const {rehearsalKey}=await import('/js/volleyball.js');
      const {makeRehearsal}=globalThis.__teachappRehearsal;
      const {localRehearsalLink}=await import('/js/public-portal.js');
      const match=makeRehearsal({now:new Date(now),id:'device-browser',liveTiming:true});
      localStorage.setItem(rehearsalKey,JSON.stringify(match));
      return localRehearsalLink(base,match.id);
     },{now,base:origin+'/'});
     assert.ok((await page.goto(deviceHref))?.ok(),'device test fixture must load at the actual viewer path');
     const liveCourt=page.locator('.live-court');
     await liveCourt.waitFor();
     assert.equal(await liveCourt.locator('.live-court-player').count(),12);
     assert.equal(await liveCourt.locator('.live-court-player.is-serving').count(),1);
     const points=side=>liveCourt.locator('.live-score-pair .live-court-points[data-side='+side+']');
     assert.equal(await page.locator('.hero.broadcast,.day-stage').count(),0,'no duplicate LIVE hero when the court is present');
     assert.equal(await liveCourt.locator('.live-court-zone-labels text').count(),12);
     assert.equal(await liveCourt.locator('.live-court-settings').count(),0);
     assert.equal(await liveCourt.locator('#live-court-wood').count(),0);

     assert.deepEqual(await liveCourt.locator('.live-court-zone-labels text').allTextContents(),['5','4','6','3','1','2','2','1','3','6','4','5']);
     assert.equal(await points('ours').innerText(),'0');
     assert.equal(await points('theirs').innerText(),'0');
     assert.ok(await liveCourt.locator('.live-court-board').evaluate(board=>board.getBoundingClientRect().bottom<=innerHeight),'score is visible without scrolling');
     assert.equal(await liveCourt.getByRole('button',{name:'Поделиться матчем',exact:true}).count(),1);
     const expand=liveCourt.getByRole('button',{name:'На весь экран',exact:true});
     await expand.evaluate((button)=>{button.closest('.live-court').requestFullscreen=undefined;});
     await expand.click();
     assert.ok(await liveCourt.evaluate(node=>node.classList.contains('live-court-expanded')));
     const visiblePoints=()=>liveCourt.locator('.live-court-points').evaluateAll(nodes=>nodes.length===2&&nodes.every(n=>{
      const score=n.getBoundingClientRect(),board=n.closest('.live-court-board').getBoundingClientRect();
      return score.width>0&&score.height>0&&score.top>=Math.max(board.top,-.5)&&score.bottom<=Math.min(board.bottom,innerHeight)+.5
       &&n.contains(document.elementFromPoint(score.x+score.width/2,score.y+score.height/2));
     }));
     assert.equal(await points('ours').innerText(),'0','court fullscreen retains the score');
     assert.ok(await visiblePoints(),'both points are painted inside the expanded board');
     await liveCourt.evaluate(node=>{node.scrollTop=node.scrollHeight;});
     assert.ok(await visiblePoints(),'expanded board keeps both points visible when the court scrolls');
     await liveCourt.evaluate(node=>{node.scrollTop=0;});
     await liveCourt.getByRole('button',{name:'Свернуть',exact:true}).click();
     assert.equal(await liveCourt.evaluate(node=>node.classList.contains('live-court-expanded')),false);
     assert.ok(await liveCourt.evaluate(node=>node.getBoundingClientRect().right<=innerWidth),'court fits at 320 px');
     await writer.evaluate(async()=>{
      const {rehearsalKey}=await import('/js/volleyball.js');
      const {detailEvent}=await import('/js/match-protocol.js');
      const match=JSON.parse(localStorage.getItem(rehearsalKey));
      const next=detailEvent(match,{type:'rally',side:'ours',kind:'ace',player:'test-a-1',placement:6});
      localStorage.setItem(rehearsalKey,JSON.stringify({...next,revision:match.revision+1}));
     });
     await liveCourt.getByText('0:0 → 1:0',{exact:true}).waitFor();
     assert.ok(await liveCourt.locator('.live-court-trail').getAttribute('d'),'two recorded endpoints draw a trail');
     assert.equal(await liveCourt.getAttribute('data-motion'),'minimal','reduced motion is respected');
     await page.locator('[data-live-match-tab=lineup]').click();
     const ownP1=page.locator('.fan-court-half[data-side=ours] button[data-zone="1"]');
     assert.match(await ownP1.innerText(),/№1/);
     await writer.evaluate(async()=>{
      const {rehearsalKey}=await import('/js/volleyball.js');
      const {detailEvent}=await import('/js/match-protocol.js');
      const match=JSON.parse(localStorage.getItem(rehearsalKey));
      const next=detailEvent(detailEvent(match,{type:'sub',side:'ours',out:'test-a-1',in:'test-a-7'}),{type:'changeEnds'});
      localStorage.setItem(rehearsalKey,JSON.stringify(next));
     });
     await ownP1.getByText('№7',{exact:true}).waitFor();
     assert.equal(await page.locator('.fan-court-half').first().getAttribute('data-side'),'theirs');
     await liveCourt.getByRole('button',{name:'Повтор',exact:true}).click();
     assert.equal(await liveCourt.getAttribute('data-view'),'replay');
     assert.equal(await liveCourt.locator('.live-court-side').first().getAttribute('data-side'),'ours','replay uses historical ends');
     assert.equal(await points('ours').innerText(),'1');
     await writer.evaluate(async()=>{
      const {rehearsalKey}=await import('/js/volleyball.js');
      const {detailEvent}=await import('/js/match-protocol.js');
      const match=JSON.parse(localStorage.getItem(rehearsalKey));
      localStorage.setItem(rehearsalKey,JSON.stringify(detailEvent(match,{type:'rally',side:'theirs',kind:'point'})));
     });
     await points('theirs').getByText('1',{exact:true}).waitFor();
     assert.equal(await liveCourt.getAttribute('data-view'),'replay','the scoreboard updates without exiting replay');
     assert.equal(await liveCourt.locator('[data-side=ours][data-zone="1"] .live-court-number').innerText(),'1');
     await liveCourt.getByRole('button',{name:'Вернуться к LIVE',exact:true}).click();
     assert.equal(await liveCourt.locator('[data-side=ours][data-zone="1"] .live-court-number').innerText(),'7');
     assert.equal(await liveCourt.locator('.live-court-side').first().getAttribute('data-side'),'theirs');
     if(screens)await page.screenshot({path:join(screens,'court-320.png')});
     await page.setViewportSize({width:1321,height:1050});
     const history=liveCourt.locator('.live-court-history');
     assert.equal(await history.evaluate(panel=>panel.open),true,'recent rallies are visible without an extra tap');
     const ace=history.getByRole('button',{name:'Партия 1 · 1:0 · Эйс',exact:true});
     await page.emulateMedia({reducedMotion:'no-preference'});
     await ace.click();
     assert.equal(await liveCourt.getAttribute('data-effect'),'ace');
     assert.ok(await liveCourt.locator('.live-court-ground.is-celebrating').count(),'a tracked replay has event-specific motion');
     assert.equal(await liveCourt.locator('.live-court-ball').evaluate(ball=>ball.style.visibility),'visible');
     assert.ok(await liveCourt.locator('.live-court-impact-ring').evaluate(ring=>getComputedStyle(ring).animationName.includes('lc-court-hit')));
     await liveCourt.locator('.live-court-ground.is-celebrating').waitFor({state:'detached'});
     await history.locator('summary').click();
     if(screens){
      await liveCourt.evaluate(node=>window.scrollTo(0,node.offsetTop-9));
      await page.screenshot({path:join(screens,'court-1321.png')});
     }
     // The manual replay closes without a second click.
     await page.waitForFunction(()=>document.querySelector('.live-court')?.dataset.view==='live',null,{timeout:5600});
     // Timeout belongs inside the court. Score remains outside the overlay.
     const push=event=>writer.evaluate(async event=>{
      const {rehearsalKey}=await import('/js/volleyball.js');
      const {detailEvent}=await import('/js/match-protocol.js');
      const match=JSON.parse(localStorage.getItem(rehearsalKey));
      const next=detailEvent(match,event);
      localStorage.setItem(rehearsalKey,JSON.stringify({...next,revision:match.revision+1}));
     },event);
     await push({type:'timeout',side:'theirs'});
     const clock=liveCourt.locator('.live-court-ground .fan-timeout-clock');
     await clock.waitFor();
     assert.equal(await liveCourt.locator('.live-court-ground[data-timeout]').count(),1);
     assert.equal(await liveCourt.locator('.live-court-player.is-serving').count(),0);
     assert.equal(await points('ours').innerText(),'1');
     if(screens){await liveCourt.evaluate(node=>window.scrollTo(0,node.offsetTop-8));await page.screenshot({path:join(screens,'court-timeout-1321.png')});}
     await push({type:'timeoutEnd'});
     await clock.waitFor({state:'detached'});
     await push({type:'rally',side:'ours',kind:'kill',player:'test-a-4',placement:3});
     const commentator=liveCourt.locator('.live-court-comment');
     await commentator.waitFor();
     const geometry=await commentator.evaluate(n=>{
      const box=n.getBoundingClientRect(),court=n.closest('.live-court-ground')?.getBoundingClientRect();
      const score=n.closest('.live-court').querySelector('.live-court-board').getBoundingClientRect();
      return court&&{center:Math.abs(box.x+box.width/2-court.x-court.width/2),top:box.top,courtTop:court.top,scoreBottom:score.bottom};
     });
     assert.ok(geometry&&geometry.center<3&&geometry.top>=geometry.courtTop&&geometry.top>=geometry.scoreBottom,
      'commentator is centered on the court and stays below the score');
     await page.waitForFunction(()=>document.querySelector('.live-court')?.dataset.view==='replay');
     await commentator.waitFor({state:'hidden'});
     await page.waitForFunction(()=>document.querySelector('.live-court')?.dataset.view==='live');
     await page.emulateMedia({reducedMotion:'reduce'});
     await page.setViewportSize({width,height});
     await writer.evaluate(async()=>{const {rehearsalKey}=await import('/js/volleyball.js');localStorage.removeItem(rehearsalKey);});
     await page.getByRole('heading',{name:'ТЕСТ · Матч не открыт на этом устройстве',exact:true}).waitFor();
     assert.equal(await page.locator('.fan-court').count(),0);
     console.log('DEVICE TEST PASS: another tab sees exact synthetic substitution, side switch, and local removal');
    }finally{await writer.close();}

   }
   assert.deepEqual(errors,[]);
   console.log(width+'×'+height,JSON.stringify({...first,...work}));
  }finally{await ctx.close();}
 }
 if(!observe){
  const host='https://live.myteachapp.ru',now=Date.now(),id='match_'+now;
  const votes=new Map(),connected=new Set();
  const open=async()=>{
   const ctx=await browser.newContext({viewport:{width:430,height:860},serviceWorkers:'block'});
   await ctx.route('**/*',async r=>{
    const url=new URL(r.request().url());if(url.origin!==host)return r.abort();
    if(url.pathname.startsWith('/api/fan-live/audience/')){
     const body=r.request().postDataJSON();assert.equal(r.request().method(),'POST','spectator UI uses a heartbeat or a vote');
     assert.match(body.token,/^[a-f0-9]{32}$/);connected.add(body.token);
     if(url.pathname.endsWith('/reaction'))votes.set(body.token,body.choice);
     const counts={cheer:0,fire:0,heart:0};for(const choice of votes.values())counts[choice]++;
     return r.fulfill({json:{matchId:id,phase:'live',online:connected.size,average:connected.size,peak:connected.size,
      counts,asOf:now,observedMs:1000,choice:votes.get(body.token)??null}});
    }
    const response=await r.fetch({url:origin+url.pathname});
    return r.fulfill({response});
   });
   const page=await ctx.newPage();
   await page.addInitScript(()=>{window.EventSource=class{
    constructor(){this.handlers={};window.__audienceSeed=value=>this.handlers.put?.({type:'put',data:JSON.stringify({path:'/',data:value})});setTimeout(()=>this.onopen?.(),0);}
    addEventListener(type,fn){this.handlers[type]=fn;}
    close(){}
   };});
   await page.clock.install({time:new Date(now)});
   await page.goto(host+'/live/');
   await page.waitForFunction(()=>window.__audienceSeed);
   await page.evaluate(({now,id})=>window.__audienceSeed({schema:1,team:'Гимназия №26',updatedAt:now,schedule:[],archive:[],
    match:{id,opponent:'Команда гостей',startedAt:now,status:'live',set:1,sets:[],setsWon:{ours:0,theirs:0},score:{ours:1,theirs:0},serve:'ours'}}),{now,id});
   const reactions=page.locator('.fan-reaction-panel');
   try{await reactions.getByText('Счётчики обновляются автоматически.',{exact:true}).waitFor({timeout:4000});}
   catch(e){console.error('AUDIENCE DEBUG',await reactions.count(),await reactions.allTextContents(),await page.evaluate(()=>({hidden:document.hidden,url:location.href,t:Date.now()})),connected.size);throw e;}
   return {page,ctx,reactions};
  };
  const one=await open(),two=await open();
  try{
   assert.equal(connected.size,2,'two browser profiles count separately');
   const count=(view,k)=>view.reactions.locator('[data-reaction="'+k+'"] .arena-reaction-count');
   const vote=(view,k)=>view.reactions.locator('[data-reaction="'+k+'"]');
   await vote(one,'cheer').click();
   await count(one,'cheer').getByText('1',{exact:true}).waitFor();
   await vote(two,'heart').click();
   await count(two,'cheer').getByText('1',{exact:true}).waitFor();
   await count(two,'heart').getByText('1',{exact:true}).waitFor();
   await one.page.clock.fastForward(41000);
   await count(one,'heart').getByText('1',{exact:true}).waitFor();
   await vote(one,'fire').click();
   await count(one,'fire').getByText('1',{exact:true}).waitFor();
   assert.equal(await count(one,'cheer').innerText(),'0');
   assert.equal(await vote(one,'fire').getAttribute('aria-pressed'),'true');
   console.log('AUDIENCE UI PASS: two browser profiles see totals and replacement, with no production requests');
  }finally{await one.ctx.close();await two.ctx.close();}
 }
}finally{try{await browser?.close();}finally{await new Promise(ok=>server.close(ok));}}
