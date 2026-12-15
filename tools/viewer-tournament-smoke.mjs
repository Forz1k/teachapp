/* Real viewer tournament UX with loopback static assets and synthetic data.
 * Run with a local Playwright Chromium (CHROMIUM_PATH supports system Chromium). */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
const pw=await import(process.env.SPECTATOR_PLAYWRIGHT_PATH||'playwright');
const {devices}=pw,engine=process.env.SPECTATOR_BROWSER||'chromium';

const root=process.cwd(),types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=resolve(root,'.'+decodeURIComponent(path)+(path.endsWith('/')?'index.html':''));
  if(!file.startsWith(root+sep))throw Error('path');
  res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(await readFile(file));
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const r=(name,place,points,group,own=false)=>({name,place,points,group,played:0,won:0,draw:0,lost:0,...(own?{own:true}:{})});
const base={name:'Учебный кубок',system:'groups',format:'volleyball',rows:[r('Соперник',1,5,1),r('Гимназия',2,3,1,true),r('ВнезачётнаяКоманда'.repeat(3),0,20,1),r('Другая группа',1,6,2)]};
const schedules=[{a:'Соперник',b:'Гимназия',group:1,round:2,date:'2027-01-30',time:'13:00',venue:'Учебный зал',status:'scheduled'}];
let browser;
try{
 browser=await pw[engine].launch(engine==='chromium'&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{});
 const context=await browser.newContext({...devices['Pixel 7'],viewport:{width:320,height:780},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 await context.addInitScript(()=>{
  window.EventSource=class{
   constructor(){window.viewerStream=this;this.callbacks=new Map();setTimeout(()=>{this.onopen?.();this.opened=true;},0);}
   addEventListener(name,fn){this.callbacks.set(name,fn);}
   close(){}
   feed(data){this.callbacks.get('put')?.({type:'put',data:JSON.stringify({path:'/',data})});}
  };
 });
 const otherGroup=2;
 const manualGame={a:'Соперник',b:'Гимназия',group:otherGroup,round:0,date:'',time:'',venue:'',status:'finished',score:'1:3'};
 let tournament={...base,rows:base.rows.map(row=>({...row,group:3-row.group})),manual:true,games:[manualGame]};const requests=[];
 await context.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.origin===origin)return route.continue();
  if(u.origin==='https://demo.firebaseio.com'&&u.pathname==='/publicMedia/synthetic/club.json'){
   requests.push(route.request().method());
   return route.fulfill({json:{schema:1,tournament},headers:{'Access-Control-Allow-Origin':origin}});
  }
  return route.abort();
 });
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',err=>errors.push(err.message));
 const feed=v=>page.evaluate(data=>window.viewerStream.feed(data),v);
 const url=origin+'/live/?db=https%3A%2F%2Fdemo.firebaseio.com&owner=synthetic&team=club';
 await page.goto(url);await page.waitForFunction(()=>window.viewerStream?.opened===true);
 const now=Date.now();
 await feed({schema:1,team:'Гимназия',updatedAt:now,schedule:[],archive:[{id:'sample1',opponent:'Соперник',startedAt:now-86400000,setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:22}]}]});
 await page.getByRole('button',{name:'Турниры',exact:true}).tap();
 const actual=page.locator('.tournament-group .tournament-public-table .own-team');
 await actual.waitFor();
 await page.getByRole('heading',{name:'Учебный кубок',exact:true}).waitFor();
 assert.equal(await page.locator('.tournament-group h3').first().textContent(),'Группа Б');
 assert.deepEqual(await page.locator('.tournament-hero-stats dd').allTextContents(),['2','3']);
 const jump=page.getByRole('navigation',{name:'Перейти к группе'});
 await jump.getByRole('button',{name:'Группа А',exact:true}).tap();
 assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Группа А');
 assert.equal(await page.locator('.tournament-group').count(),2,'navigation never hides the other group');
 await jump.getByRole('button',{name:'Группа Б',exact:true}).tap();
 assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Группа Б');
 const assertManualPointsVisible=async()=>{
  const geometry=await page.locator('.tournament-public-table--manual').first().evaluate(table=>{
   const wrap=table.parentElement,viewport=wrap.getBoundingClientRect(),tableBox=table.getBoundingClientRect();
   const cells=[...table.rows].map(row=>{
    const shown=[...row.cells].filter(cell=>getComputedStyle(cell).display!=='none');
    const cell=row.cells[row.cells.length-1],range=document.createRange();range.selectNodeContents(cell);
    const box=cell.getBoundingClientRect(),text=range.getBoundingClientRect();
    return {columns:shown.length,boxRight:box.right,textLeft:text.left,textRight:text.right};
   });
   return {left:viewport.left,right:viewport.right,tableRight:tableBox.right,scroll:wrap.scrollWidth,client:wrap.clientWidth,cells};
  });
  // Compare fractional edges with fractional edges; clientWidth rounds to a CSS pixel.
  assert.ok(geometry.tableRight<=geometry.right+.125&&geometry.scroll===geometry.client,JSON.stringify(geometry));
  assert.ok(geometry.cells.every(c=>c.columns===3&&c.textLeft>=geometry.left-.125&&c.textRight<=c.boxRight+.125&&c.boxRight<=geometry.right+.125),JSON.stringify(geometry));
 };
 await assertManualPointsVisible();
 const metrics=page.getByRole('button',{name:'Все показатели',exact:true}).first();
 await metrics.tap();
 const visibleColumns=await page.locator('.tournament-public-table--manual').first().evaluate(table=>[...table.rows[0].cells].filter(cell=>getComputedStyle(cell).display!=='none').map(c=>c.textContent));
 assert.deepEqual(visibleColumns,['Место','Команда','И','В','П','Партии','Очки']);
 await page.getByRole('button',{name:'Краткая таблица',exact:true}).first().tap();
 await assertManualPointsVisible();
 assert.equal(await page.locator('.tournament-matrix-panel').first().getAttribute('open'),'');
 const matrix=page.getByRole('table',{name:'Счёт встреч · Группа Б'});
 assert.equal(await matrix.locator('tbody .own-team .matrix-win').textContent(),'3:1+2');
 assert.equal(await matrix.locator('tbody .matrix-loss').textContent(),'1:3−2');
 assert.ok(await matrix.locator('tbody .matrix-missing').count()>0);
 const shots=process.env.TA_TOURNAMENT_SHOTS;
 if(shots){
  await mkdir(shots,{recursive:true});
  await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:resolve(shots,'tournament-320.png'),animations:'disabled'});
  await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>window.scrollTo(0,0));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'tournament fits wide screens');
  await page.screenshot({path:resolve(shots,'tournament-1440.png'),animations:'disabled'});
  await page.setViewportSize({width:390,height:844});await page.evaluate(()=>window.scrollTo(0,0));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'tournament fits phone');
  await page.screenshot({path:resolve(shots,'tournament-390.png'),animations:'disabled'});
  await page.setViewportSize({width:320,height:780});
 }
 assert.equal((await actual.locator('td').last().textContent()).trim(),'3');
 await page.getByText('Симулятор группы · что если?',{exact:true}).tap();
 const simulator=page.locator('.tournament-scenario');
 await simulator.getByLabel('Проходных мест в сценарии').selectOption('1');
 await simulator.getByLabel('Дополнительные очки · Гимназия').fill('2');
 assert.match(await simulator.locator('.own-team').textContent(),/Гимназия51–2Зависит от итогов и равенства/);
 await simulator.getByLabel('Дополнительные очки · Гимназия').blur();
 const dossierSummary=page.locator('.tournament-dossier > summary');
 await dossierSummary.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
 await dossierSummary.tap();
 await page.getByLabel('Команда для досье').selectOption('Соперник');
 assert.match(await page.locator('.tournament-dossier').textContent(),/По загруженному архиву: 1 побед/);
 assert.equal((await actual.locator('td').last().textContent()).trim(),'3');
 for(const theme of ['dark','light']){
  if(await page.locator('html').getAttribute('data-theme')!==theme&&theme==='light')await page.locator('#theme').evaluate(button=>button.click());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=visualViewport.width),'Unexpected document overflow at 320px');
  await assertManualPointsVisible();
 const metrics=page.getByRole('button',{name:'Все показатели',exact:true}).first();
 await metrics.tap();
 const visibleColumns=await page.locator('.tournament-public-table--manual').first().evaluate(table=>[...table.rows[0].cells].filter(cell=>getComputedStyle(cell).display!=='none').map(c=>c.textContent));
 assert.deepEqual(visibleColumns,['Место','Команда','И','В','П','Партии','Очки']);
 await page.getByRole('button',{name:'Краткая таблица',exact:true}).first().tap();
 await assertManualPointsVisible();
 }
 tournament={...base,games:schedules};
 await page.getByRole('button',{name:'Обновить',exact:true}).tap();
 await page.getByRole('heading',{name:'Расписание и результаты'}).waitFor();
 await page.getByText('Симулятор группы · что если?',{exact:true}).tap();
 await simulator.getByLabel(/Соперник — Гимназия · раунд 2/).selectOption('0:3');
 assert.match(await simulator.locator('.own-team').textContent(),/Гимназия61/);
 assert.equal((await actual.locator('td').last().textContent()).trim(),'3');
 await feed(null);await simulator.waitFor({state:'detached'});
 assert.ok(requests.length>=2&&requests.every(x=>x==='GET'));
 assert.deepEqual(errors,[]);
 console.log('TOURNAMENT MOBILE '+engine.toUpperCase()+' PASS: group B first, matrix scores and differences, manual tie, official points unchanged, dossier, editable fixture scenario, 320px dark/light and revocation');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
