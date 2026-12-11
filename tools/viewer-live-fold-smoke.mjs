/* One unchanged, synthetic LIVE feed for a responsive first-screen comparison. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve,sep,extname,join} from 'node:path';
import {chromium,webkit} from 'playwright';
import {syntheticPortalRoute} from './candidates/yandex-portal-route-rehearsal.mjs';
import {syntheticPortalApi} from './candidates/yandex-portal-cas-rehearsal.mjs';
import {startSyntheticPortalHttp} from './candidates/yandex-portal-http-rehearsal.mjs';
const root=resolve(process.argv[2]||process.cwd());
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const file=resolve(root,'.'+decodeURIComponent(path.endsWith('/')?path+'index.html':path));
  if(!file.startsWith(root+sep))throw Error('Path');
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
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
   const page=await ctx.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(()=>{window.EventSource=class {
    constructor(){this.handlers={};window.__feedScore=data=>this.handlers.put?.({type:'put',data:JSON.stringify({path:'/',data})});window.__dropScore=()=>this.onerror?.();window.__openScore=()=>this.onopen?.();setTimeout(()=>this.onopen?.(),0);}
    addEventListener(type,fn){this.handlers[type]=fn;}
    close(){}
   };});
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
    await ctx.route('https://notices-demo.firebaseio.com/publicMedia/demo/team.json',r=>{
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
    await page.locator('[data-tab=news]').click();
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
    await page.locator('[data-tab=results]').click();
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
    await page.locator('[data-tab=results]').click();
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

   }

   if(!observe&&width===390){
    // Use real HTTP fixture revisions behind the packaged viewer's existing
    // Firebase read shape; outside origins stay blocked by the test context.
    const host='https://demo-teachapp-migration.firebaseio.com',owner='synthetic_coach',slug='synthetic_team';
    const match={id:'synthetic_match',startedAt:1700000000000,opponent:'Synthetic Guests',setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:21}]};
    const pin=String(match.startedAt).padStart(16,'0')+'_'+match.id,token='fixture:synthetic_bridge_token';
    const bytes=new TextEncoder().encode(JSON.stringify(match));
    const route=syntheticPortalRoute({firebaseHost:host,owner,slug,backupBytes:bytes,candidateBytes:bytes.slice()});
    const api=syntheticPortalApi({route,initial:match,owner,ownerFixtureToken:token});
    const http=await startSyntheticPortalHttp(api);
    try{
     const capture=[];
     const readPin=http.origin+'/viewer?archive='+pin;
     const json=(r,value,status=200)=>r.fulfill({status,json:value,headers:{'Access-Control-Allow-Origin':origin,'Cache-Control':'no-store'}});
     await ctx.route(host+'/archiveMigration/'+owner+'/'+slug+'.json',r=>json(r,null));
     await ctx.route(host+'/publicMatchArchive/'+owner+'/'+slug+'/'+pin+'.json',async r=>{
      assert.equal(r.request().method(),'GET');
      const response=await fetch(readPin);
      capture.push(response.status);
      return json(r,response.ok?await response.json():null);
     });
     const query=new URLSearchParams({db:host,owner,team:slug,archive:pin});
     const url=origin+'/live/?'+query;
     const shell={schema:1,team:'Synthetic Coaches',updatedAt:now,schedule:[],archive:[]};
     const show=async p=>{
      await p.goto(url);await p.waitForFunction(()=>typeof window.__feedScore==='function');
      await p.evaluate(snapshot=>window.__feedScore(snapshot),shell);
     };
     const second=await ctx.newPage();
     await second.addInitScript(()=>{window.EventSource=class {
      constructor(){this.handlers={};window.__feedScore=data=>this.handlers.put?.({type:'put',data:JSON.stringify({path:'/',data})});setTimeout(()=>this.onopen?.(),0);}
      addEventListener(type,fn){this.handlers[type]=fn;}
      close(){}
     };});
     second.on('pageerror',e=>errors.push(e.message));
     await Promise.all([show(page),show(second)]);
     for(const p of [page,second])await p.locator('.historical-sets').getByText(/25 : 21/).waitFor();
     const revision=(await fetch(readPin)).headers.get('ETag'),digest=route.read().sha256;
     api.moveBackend('yandex-candidate',{expectedRevision:0,observedDigest:digest});
     const headers=etag=>({'Authorization':'Bearer '+token,'If-Match':etag,'Content-Type':'application/json'});
     const write=(etag,method='PUT')=>fetch(http.origin+'/viewer',{method,headers:headers(etag),...(method==='PUT'?{body:JSON.stringify({...match,sets:[{ours:25,theirs:22}]})}:{})});
     assert.equal((await write(revision)).status,412);
     assert.equal((await write((await fetch(readPin)).headers.get('ETag'))).status,204);
     await Promise.all([show(page),show(second)]);
     for(const p of [page,second])await p.locator('.historical-sets').getByText(/25 : 22/).waitFor();
     assert.equal((await write((await fetch(readPin)).headers.get('ETag'),'DELETE')).status,204);
     api.restoreRollback(api.captureRollback(),{confirmed:true});
     api.moveBackend('firebase',{expectedRevision:1,observedDigest:digest});
     await Promise.all([show(page),show(second)]);
     for(const p of [page,second]){
      await p.getByText('Результат не найден или снят с публикации.',{exact:true}).waitFor();
      assert.equal(await p.locator('.historical-score').count(),0);
     }
     assert.deepEqual(capture.sort(),[200,200,200,200,404,404]);
     await second.close();
     console.log('VIEWER MIGRATION PASS: two packaged browser tabs, same archive link, correction and safe rollback after withdrawal');
    }finally{await http.close();}
   }
   assert.deepEqual(errors,[]);
   console.log(width+'×'+height,JSON.stringify({...first,...work}));
  }finally{await ctx.close();}
 }
}finally{try{await browser?.close();}finally{await new Promise(ok=>server.close(ok));}}
