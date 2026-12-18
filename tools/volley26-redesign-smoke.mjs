/* Browser proof against the production entry, with isolated synthetic fixtures. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {extname,join,resolve,sep} from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';

const root=resolve(process.argv[2]||process.cwd());
const output=resolve(process.env.TA_VOLLEY26_SHOTS||'artifacts/volley26-redesign');
const pw=await import(process.env.SPECTATOR_PLAYWRIGHT_PATH||'playwright');
const kind=process.env.SPECTATOR_BROWSER||'chromium';
const baseline=process.env.TA_VOLLEY26_BASELINE==='1';
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
 '.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const file=resolve(root,'.'+decodeURIComponent(path.endsWith('/')?path+'index.html':path));
  if(!file.startsWith(root+sep))throw Error('Path');
  res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
  res.end(await readFile(file));
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
const browser=await pw[kind].launch(kind==='chromium'?{executablePath:process.env.CHROME_BIN,args:['--no-sandbox','--disable-dev-shm-usage']}:undefined);
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
const club='https://live.myteachapp.ru';
const profile='qaPublicProfile26',photo='/api/player-publication/qaSyntheticClub26/qaPublicProfile26/portrait/1/qaSyntheticAsset26';
const portrait=await readFile(join(root,'icons','fan-pwa-192.png'));
await mkdir(output,{recursive:true});
const now=Date.now(),iso=new Date(now).toISOString().slice(0,10);
const data={schema:1,team:'Гимназия №26',updatedAt:now,
 schedule:[{id:'qa-fixture-v26',opponent:'Команда «Вектор»',startAt:now+8*3600000,competition:'Проверочный турнир · Группа Б'}],
 archive:[{id:'qa-archive-v26',opponent:'Команда «Рубеж»',startedAt:now-86400000,setsWon:{ours:3,theirs:0},
  sets:[{ours:25,theirs:16},{ours:25,theirs:18},{ours:25,theirs:17}]}]};
const media={schema:1,news:[{publicId:'qa-post',type:'announcement',title:'Материалы закрытой проверки',body:'Проверка отображения опубликованного текста.',date:iso}],
 tournament:{name:'Проверочный турнир',system:'groups',format:'volleyball',rows:[
  {name:'Гимназия №26',own:true,place:1,group:2,played:1,won:1,draw:0,lost:0,points:3},
  {name:'Команда «Вектор»',place:2,group:2,played:1,won:0,draw:0,lost:1,points:0}
 ],games:[]}};
const match={id:'qa-live-v26',opponent:data.schedule[0].opponent,startedAt:now,status:'live',set:1,
 score:{ours:18,theirs:15},setsWon:{ours:0,theirs:0},sets:[],serve:'ours',
 court:{version:1,left:'ours',ours:[7,11,1,13,9,4],theirs:[6,5,2,8,3,12]},
 stats:[{side:'ours',number:7,points:5,attack:4,tip:0,ace:1,block:0}]};
const checks=[];
try{
 for(const [width,height] of [[1672,941],[1440,900],[1280,800],[1024,768],[390,844],[360,800]]){
  const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block',isMobile:width<500,hasTouch:width<500,locale:'ru-RU',reducedMotion:'reduce'});
  page.setDefaultTimeout(7500);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  let revoked=false;
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin===club){
    if(url.pathname==='/api/player-publication/roster')return route.fulfill({status:200,json:{authoritative:true,players:[revoked?{number:7}:{number:7,name:'Тестовая спортсменка',position:'setter',profile,photo,stats:{points:5}},{number:11}]}});
    if(url.pathname===photo)return revoked?route.fulfill({status:404}):route.fulfill({status:200,contentType:'image/png',body:portrait});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:404});
    const asset=await fetch(origin+url.pathname);
    return route.fulfill({status:asset.status,body:Buffer.from(await asset.arrayBuffer()),contentType:asset.headers.get('content-type')||'application/octet-stream'});
   }
   if(/^\/publicMedia\//.test(url.pathname))return route.fulfill({status:200,json:media,headers:{'Access-Control-Allow-Origin':club}});
   return route.abort();
  });
  await page.addInitScript(()=>{
   window.EventSource=class {
    listeners={};
    constructor(){window.pushVolley26=payload=>this.listeners.put?.({type:'put',data:JSON.stringify({path:'/',data:payload})});setTimeout(()=>{this.onopen?.();window.volleyStreamReady=true;},0);}
    addEventListener(name,fn){this.listeners[name]=fn;}
    close(){}
   };
  });
  const push=payload=>page.evaluate(value=>window.pushVolley26(value),payload);
  async function shot(key,{full=false}={}){
   await page.evaluate(()=>document.fonts.ready);
   const state=await page.evaluate(()=>({width:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,wrong:/ESPORTS/i.test(document.body.innerText)}));
   assert.ok(state.width<=state.client+1,`${key} ${width}: ${JSON.stringify(state)}`);
   assert.equal(state.wrong,false);
   await page.screenshot({path:join(output,`${key}-${width}x${height}.png`),animations:'disabled',fullPage:full});
   checks.push({width,height,screen:key,overflow:false});
  }
  await page.goto(club+'/live/');await page.waitForFunction(()=>window.volleyStreamReady===true);
  await push(data);await page.locator('.day-stage').waitFor();
  await shot('home-upcoming');
  if(!baseline){
   assert.equal(await page.locator('#brand-team').textContent(),'VOLLEY26');
   assert.match(await page.locator('#brand-context').textContent(),/Челябинск/);
   assert.match(await page.locator('#fan-brand-mark').getAttribute('src'),/fan-crest\.svg$/);
   const screens=[
    ['matches','Матчи','.v26-page-columns'],
    ['team','Команда','.v26-design-banner[data-art=teams]'],
    ['tournament','Турнир','.tournament-public-table'],
    ['media','Медиа','.media-news'],
    ['about','О команде','.v26-about-identity']
   ];
   for(const [key,label,selector] of screens){
    const button=page.locator('#portal-nav').getByRole('button',{name:label,exact:true});
    if(width===1672&&key==='matches'){
     await button.hover();await shot('nav-hover');
    }
    await button.click();await page.locator(selector).first().waitFor();
    assert.equal(await button.getAttribute('aria-current'),'page');
    if(key==='team'){
     const squad=page.locator('#volley-published-roster');
     await squad.locator('.squad-caption').filter({hasText:'Тестовая спортсменка'}).waitFor();
     assert.equal(await squad.locator('img').count(),1);
     assert.equal(await squad.locator('.squad-card').count(),2);
     await shot(key);
     revoked=true;
     await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
     await squad.locator('.squad-caption').filter({hasText:'Тестовая спортсменка'}).waitFor({state:'detached'});
     assert.equal(await squad.locator('img').count(),0);
    }else await shot(key);
   }
   await page.locator('#portal-nav').getByRole('button',{name:'Главная',exact:true}).click();
   await page.getByRole('button',{name:'Матч-центр',exact:false}).first().click();
   assert.equal(await page.locator('#volley26-home-match').evaluate(node=>node===document.activeElement),true);
   await page.evaluate(()=>window.scrollTo(0,0));
  }
  await push({...data,match});await page.locator('.live-court[data-view=live]').waitFor();
  await shot('home-live',{full:width===1672});
  if(!baseline){
   const host=page.locator('.live-court[data-view=live]');
   const center=host.locator('.live-studio-center');
   if(width>=1280){
    const [left,court,right,feed]=await Promise.all(['.live-lineup:first-of-type','.live-studio-center','.live-lineup:last-of-type','.live-studio-feed'].map(s=>host.locator(s).boundingBox()));
    if(left&&right)assert.ok(left.x<court.x&&right.x>court.x);
    assert.ok(feed.width>=court.width);
   }
   assert.equal(await center.count(),1);
   await host.evaluate(el=>window.watchedVolleyCourt=el);
   await push({...data,match:{...match,score:{ours:19,theirs:15}}});
   await page.waitForFunction(()=>document.querySelector('.live-court')?.textContent?.includes('19'));
   assert.equal(await host.evaluate(el=>window.watchedVolleyCourt===el),true);
   const finish={...match,status:'finished',score:{ours:25,theirs:17},set:3,setsWon:{ours:3,theirs:0},
    sets:[{ours:25,theirs:16},{ours:25,theirs:18},{ours:25,theirs:17}]};
   await push({...data,match:finish,schedule:[]});
   await page.getByText('Матч завершён',{exact:true}).first().waitFor();
   await page.evaluate(()=>window.scrollTo(0,0));await shot('home-final');
   await push({...data,match:null,schedule:[],archive:[]});
   await page.getByText('Предстоящих матчей пока нет.',{exact:true}).first().waitFor();
   await shot('home-empty');
  }
  assert.deepEqual(errors,[]);
  await page.close();
 }
 await writeFile(join(output,'checks.json'),JSON.stringify(checks,null,2));
 console.log(`VOLLEY26 REDESIGN ${kind}: ${checks.length} screenshots; ${baseline?'baseline':'candidate'}`);
}finally{
 await browser.close();await new Promise(ok=>server.close(ok));
}
