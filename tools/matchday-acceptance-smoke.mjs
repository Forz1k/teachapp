/* Complete public Matchday lifecycle through shipped HTML, only synthetic SSE. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {chromium,webkit} from 'playwright';
const root=resolve(process.argv[2]||process.cwd());
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const file=resolve(root,'.'+decodeURIComponent(path)+(path.endsWith('/')?'index.html':''));
  if(!file.startsWith(root+sep))throw Error('path');
  res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(await readFile(file));
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const now=Date.parse('2026-03-14T08:00:00Z');
const team='Гимназия №26',opponent='Вымышленная команда с длинным названием в матче',id='fixture_demo';
const planned={id,opponent,startAt:now+60_000};
const next={id:'fixture_next',opponent:'Следующий соперник',startAt:now+86400_000+60_000};
const snap=extras=>({schema:1,team,updatedAt:now,schedule:[planned,next],...extras});
const match={id:'match_demo',scheduledId:id,opponent,startedAt:now,status:'live',set:1,sets:[],score:{ours:5,theirs:3},setsWon:{ours:0,theirs:0},colors:{ours:'blue',theirs:'red'},serve:'ours'};
const final={...match,status:'finished',set:3,score:{ours:25,theirs:20},sets:[{ours:25,theirs:18},{ours:25,theirs:19},{ours:25,theirs:20}],setsWon:{ours:3,theirs:0},spotlight:{kind:'mvp',ours:6,theirs:11}};
let browser;
try{
 const useWebKit=process.env.MATCHDAY_WEBKIT==='1';
 browser=await (useWebKit?webkit:chromium).launch(process.env.CHROMIUM_PATH&&!useWebKit?{executablePath:process.env.CHROMIUM_PATH}:{});
 for(const width of (useWebKit?[320,1280]:[320,1280,2560])){
  const ctx=await browser.newContext({viewport:{width,height:width===2560?1440:800},timezoneId:'Asia/Yekaterinburg',reducedMotion:'reduce',serviceWorkers:'block'});
  const calls=[];
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(calls.push(r.request().method()),r.abort()));
  await ctx.addInitScript(fixed=>{
   window.auditTime=fixed;
   Date.now=()=>window.auditTime;
   window.EventSource=class{
    constructor(){window.auditStream=this;this.fns=new Map();setTimeout(()=>this.onopen?.(),0);}
    addEventListener(name,fn){this.fns.set(name,fn);}
    close(){}
    feed(data){this.fns.get('put')?.({type:'put',data:JSON.stringify({path:'/',data})});}
   };
  },now);
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/live/');await page.waitForFunction(()=>window.auditStream?.onopen);
  const feed=s=>page.evaluate(value=>window.auditStream.feed(value),s);
  const hero=page.locator('.matchday-home');
  const fit=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2&&document.querySelectorAll('#portal h1').length===1);
  await feed(snap({}));await hero.getByRole('heading',{name:'Гимназия №26',exact:true}).waitFor();
  assert.equal(await hero.locator('.team.theirs .team-name').textContent(),opponent);assert.equal(await fit(),true);
  assert.equal(await page.locator('.countdown-row').count(),1);
  await page.locator('#theme').evaluate(button=>button.click());
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');assert.equal(await fit(),true);
  await page.locator('#theme').evaluate(button=>button.click());
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  const prep={state:'toss',opponent,scheduledId:id,expiresAt:now+200000};
  await feed(snap({preMatch:prep}));await page.getByRole('heading',{name:'Идёт жеребьёвка'}).waitFor();
  assert.equal(await page.locator('.team-score').count(),0);
  await page.evaluate(()=>window.auditTime+=70_000);
  await feed(snap({updatedAt:now+70_000,preMatch:{...prep,state:'ready'}}));
  await page.getByRole('heading',{name:'Матч подготовлен'}).waitFor();
  assert.equal(await page.locator('.countdown-row:visible').count(),0);
  await feed(snap({updatedAt:now+70_000,match}));await hero.locator('.status-pill.live').waitFor();
  assert.equal(await fit(),true);assert.equal(await hero.locator('.team-score').first().textContent(),'5');
  await page.evaluate(()=>window.auditStream.onerror());
  await page.waitForFunction(()=>!document.querySelector('.status-pill.live'));
  await page.evaluate(()=>window.auditStream.onopen());
  assert.equal(await page.locator('.status-pill.live').count(),0);
  await feed(snap({updatedAt:now+70_000,match}));await hero.locator('.status-pill.live').waitFor();
  await feed(snap({updatedAt:now+70_000,match:final}));await page.waitForFunction(()=>document.querySelector('.matchday-home')?.dataset.edition==='final');
  assert.equal(await fit(),true);
  const finalist=page.locator('.matchday-home').getByRole('link',{name:'Протокол матча'});await finalist.waitFor();
  const resultHref=await finalist.getAttribute('href');
  assert.match(resultHref,/[?&]match=match_demo/);
  assert.match(await page.locator('#portal').textContent(),/MVP/);
  await page.locator('#portal-nav [data-tab=matches]').click();await page.locator('#portal [data-tab=results]').focus();await page.keyboard.press('Enter');
  await page.getByRole('heading',{name:'Результаты',exact:true,level:1}).waitFor();assert.equal(await fit(),true);
  await page.locator('[data-tab=overview]').click();
  await page.evaluate(()=>window.auditTime+=86_400_000);
  await feed(snap({updatedAt:now+86_470_000,match:final}));
  await page.getByText('Следующий соперник',{exact:true}).first().waitFor();
  assert.equal(await fit(),true);
  await feed(null);await page.getByRole('heading',{name:'Страница пока не опубликована'}).waitFor();
  assert.deepEqual(errors,[]);assert.ok(calls.every(m=>m==='GET'),'Synthetic spectator never sends writes');
  await ctx.close();
  console.log((useWebKit?'WEBKIT':'CHROMIUM')+' '+width+'px PASS: Matchday, toss, ready, LIVE, reconnect, MVP, archive, next and revoke; both themes, keyboard, reduced motion');
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
