/* Local fixture only: use the real viewer entry point and no external network. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {extname,resolve,sep,join} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';

const root=resolve(process.argv[2]||process.cwd());
const output=resolve(process.env.TA_VOLLEY26_SHOTS||'artifacts/volley26');
const baseline=process.env.TA_VOLLEY26_BASELINE==='1';
const kind=process.env.SPECTATOR_BROWSER||'chromium';
const pw=await import(process.env.SPECTATOR_PLAYWRIGHT_PATH||'playwright');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
 '.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const file=resolve(root,'.'+decodeURIComponent(path.endsWith('/')?path+'index.html':path));
  if(!file.startsWith(root+sep))throw Error('Path');
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
const browser=await pw[kind].launch(kind==='chromium'?{executablePath:process.env.CHROME_BIN,args:['--no-sandbox','--disable-dev-shm-usage']}:{});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
await mkdir(output,{recursive:true});
const results=[];
try{
 for(const width of [320,360,390,768,1024,1280,1440]){
  const page=await browser.newPage({viewport:{width,height:width<500?844:960},serviceWorkers:'block',
   isMobile:width<500,hasTouch:width<500,locale:'ru-RU',reducedMotion:'reduce'});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.addInitScript(()=>{
   window.EventSource=class {
    listeners={};
    constructor(){window.pushVolley26=payload=>this.listeners.put?.({type:'put',data:JSON.stringify({path:'/',data:payload})});setTimeout(()=>{this.onopen?.();window.volleyStreamReady=true;},0);}
    addEventListener(name,fn){this.listeners[name]=fn;}
    close(){}
   };
  });
  const now=Date.now();
  const data={schema:1,team:'Клуб',updatedAt:now,schedule:[{id:'brand-fixture',opponent:'Команда «Вектор»',startAt:now+8*3600000,competition:'Учебный кубок · Группа Б'}],archive:[]};
  const paint=async path=>{
   await page.goto(origin+path);await page.waitForFunction(()=>window.volleyStreamReady===true);
   await page.evaluate(fixture=>window.pushVolley26(fixture),data);
   try{await page.locator('.day-stage,.v26-design-next').first().waitFor();}catch(e){throw Error(path+' '+await page.locator('#portal').innerText()+' '+JSON.stringify(errors),{cause:e});}
   await page.evaluate(()=>document.fonts.ready);
   assert.ok(await page.evaluate(w=>document.documentElement.scrollWidth<=w+1,width));
  };
  await paint('/live/');
  const h=page.locator('.brand');
  assert.match(await h.locator('img').getAttribute('src'),/fan-crest\.svg$/);
  assert.equal(await page.locator('.day-stage .team-name,.v26-design-rivals strong').last().textContent(),'Команда «Вектор»');
  if(!baseline){
   assert.equal(await h.locator('strong').textContent(),'VOLLEY26');
   assert.match(await h.locator('small').textContent(),/гимназии №26 · Челябинск/iu);
   assert.equal(await h.getAttribute('aria-label'),'Гимназия №26 — матч-центр');
   const mark=page.locator('.v26-design-rivals .team-icon.club-crest img');
   await mark.evaluate(m=>m.decode());
   assert.match(await mark.getAttribute('src'),/fan-crest\.svg$/);
   const mobileMenu=page.locator('#volley26-menu');if(await mobileMenu.isVisible())await mobileMenu.click();
   const actions=await page.locator('#portal-nav button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().height));
   assert.ok(actions.length===6&&actions.every(x=>x>=44));
  }
  if(width===390||width===1440)await page.screenshot({path:join(output,`home-${width}.png`),animations:'disabled'});
  const teams=page.locator('#portal-nav').getByRole('button',{name:baseline?'Команды':'Команда',exact:true});
  if(width<500)await teams.tap();else await teams.click();
  const teamBanner=baseline?'.sport-club-banner':'.v26-design-banner[data-art=teams]';
  await page.locator(teamBanner).waitFor();
  assert.equal(await page.locator(teamBanner+' h1').textContent(),baseline?'Гимназия №26':'Состав команды');
  if(width===390||width===1440)await page.screenshot({path:join(output,`team-${width}.png`),animations:'disabled'});
  if(!baseline){
   const match={id:'roster-fixture',opponent:data.schedule[0].opponent,startedAt:now,status:'live',set:1,
    score:{ours:5,theirs:3},setsWon:{ours:0,theirs:0},sets:[],serve:'ours',
    court:{version:1,left:'ours',ours:[7,11,1,13,9,4],theirs:[6,5,2,8,3,12]},
    stats:[{side:'ours',number:7,points:5,attack:4,tip:0,ace:1,block:0}]};
   await page.evaluate(fixture=>window.pushVolley26(fixture),{...data,match});
   await page.locator('.live-court[data-view=live]').waitFor();
   if(await page.locator('#volley26-menu').isVisible())await page.locator('#volley26-menu').click();
   if(width<500)await teams.tap();else await teams.click();
   const roster=page.locator('.sport-club-roster');
   await roster.waitFor();
   assert.equal(await roster.locator('.sport-club-roster-item').count(),6);
   assert.equal(await roster.locator('.sport-club-roster-points').count(),1);
   assert.equal(await roster.locator('img').count(),0);
   assert.ok(await page.evaluate(w=>document.documentElement.scrollWidth<=w+1,width));
   if(width===390||width===1440)await page.screenshot({path:join(output,`team-roster-${width}.png`),animations:'disabled'});
  }
  await paint('/live/?db=https%3A%2F%2Fdemo.firebaseio.com&owner=demo&team=volley');
  assert.match(await h.locator('img').getAttribute('src'),/fan-brand\.svg$/);
  if(!baseline){assert.equal(await h.locator('strong').textContent(),'Клуб');assert.equal(await page.locator('.day-club-mark').count(),0);}
  assert.deepEqual(errors,[]);
  results.push({width,brand:true,club:!baseline,fixture:true,otherTeam:true,overflow:false});
  await page.close();
 }
 await writeFile(join(output,'brand-checks.json'),JSON.stringify(results,null,2));
 console.log(`VOLLEY26 ${kind}: ${results.length}/${results.length} widths`);
} finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
