/* Browser proof against the production entry, with isolated synthetic fixtures. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {extname,join,resolve,sep} from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';

const root=resolve(process.argv[2]||process.cwd());
const output=resolve(process.env.TA_VOLLEY26_SHOTS||'artifacts/volley26-redesign');
const pw=await import(process.env.SPECTATOR_PLAYWRIGHT_PATH||'playwright');
const kind=process.env.SPECTATOR_BROWSER||'chromium';
// V1 and V2 use the same page assertions, fixture model and viewport framing.
const sizes=[[2560,1440],[1920,1080],[1672,941],[1440,900],[1280,800],[1024,768],[701,800],[700,800],[390,844],[360,800],[320,568]];
const selected=process.env.TA_VOLLEY26_SIZE?.split(',');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
 '.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.webmanifest':'application/manifest+json','.woff2':'font/woff2'};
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
const teamNames=['Команда «Вектор»','Команда «Рубеж»','Команда «Высота»','Команда «Орион»','Команда «Маяк»','Команда «Север»'];
const schedule=teamNames.slice(0,4).map((opponent,i)=>({
 id:'qa-fixture-v26-'+i,opponent,startAt:now+(8+168*i)*3600000,competition:'Проверочный турнир · Группа Б'
}));
const archive=[0,1,2,3,4,5].map(i=>({id:'qa-archive-v26-'+i,opponent:teamNames[(i+1)%teamNames.length],
 startedAt:now-(i+1)*86400000,setsWon:{ours:i%2?1:3,theirs:i%2?3:0},sets:i%2?
  [{ours:25,theirs:16},{ours:18,theirs:25},{ours:19,theirs:25},{ours:23,theirs:25}]:
  [{ours:25,theirs:16},{ours:25,theirs:18},{ours:25,theirs:17}]}));
const data={schema:1,team:'Гимназия №26',updatedAt:now,schedule,archive};
const groups=[[...teamNames.slice(3),'Команда «Линия»'],[data.team,...teamNames.slice(0,3)]];
const media={schema:1,news:[
 ['announcement','Неделя волейбола: расписание игр','Закрытая синтетическая проверка главной публикации.'],
 ['news','Тренировочная неделя','Материал только для визуального контроля карточек.'],
 ['result','Результаты тура','Синтетическая запись для проверки типа публикации.'],
 ['achievement','Итоги командной работы','Синтетическая запись, не относящаяся к реальной команде.']
].map(([type,title,body],i)=>({publicId:'qa-post-'+i,type,title,body,date:iso})),
 tournament:{name:'Проверочный турнир',system:'groups',format:'volleyball',
 rows:groups.flatMap((group,g)=>group.map((name,i)=>({name,...(name===data.team?{own:true}:{}),
  place:i+1,group:g+1,played:3,won:3-i,draw:0,lost:i,points:(3-i)*3}))),
 games:groups.flatMap((group,g)=>group.slice(1).map((b,i)=>({round:i+1,group:g+1,a:group[0],b,date:iso,
  time:'13:00',venue:'Тестовая площадка',status:i<2?'finished':'scheduled',...(i<2?{score:'3:'+i}:{})})))
 }};
const court={version:1,left:'ours',ours:[7,11,1,13,9,4],theirs:[6,5,2,8,3,12]};
const moments=[];
let score={ours:13,theirs:11};
for(const [i,[side,kind,zone]] of [['theirs','kill',4],['ours','kill',4],['theirs','block',3],['ours','ace',1],['theirs','block',3],['ours','kill',4],
 ['ours','tip',2],['theirs','kill',4],['ours','ace',1]].entries()){
 const number=court[side][zone-1],before=score,after={...score,[side]:score[side]+1};score=after;
 moments.push({seq:i+26,set:1,kind,actor:side,winner:side,history:court,serve:side,before,after,clean:false,number,
  from:kind==='ace'?{side,zone}:null,to:kind==='ace'?{side:'theirs',zone:6}:null,author:{side,zone}});
}
const events=moments.map(m=>({set:m.set,score:m.after.ours+':'+m.after.theirs,side:m.winner,actor:m.actor,kind:m.kind,number:m.number}));
const stats=[...court.ours,2,6,8,10].map((number,i)=>({side:'ours',number,points:i===0?5:1,attack:i===0?3:1,tip:0,ace:i===0?2:0,block:0}))
 .concat([...court.theirs,1,4,7,9].map(number=>({side:'theirs',number,points:1,attack:1,tip:0,ace:0,block:0})));
const match={id:'qa-live-v26',opponent:schedule[0].opponent,competition:schedule[0].competition,startedAt:now,
 status:'live',set:1,score,setsWon:{ours:0,theirs:0},sets:[],serve:'ours',court,stats,events,
 courtMotion:{version:1,revision:35,transition:'rally',moments:moments.slice(-8)}};
const squadPlayers=[...court.ours,2,6,8,10].map(number=>({number}));
squadPlayers[0]={number:7,name:'Тестовая спортсменка',position:'setter',profile,photo,stats:{points:5}};
const checks=[];
try{
 for(const [width,height] of sizes.filter(([w,h])=>!selected||selected.includes(w+'x'+h))){
  const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block',isMobile:width<500,hasTouch:width<500,locale:'ru-RU',reducedMotion:'reduce'});
  page.setDefaultTimeout(7500);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  let revoked=false;
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin===club){
    if(url.pathname==='/api/player-publication/roster')return route.fulfill({status:200,json:{authoritative:true,players:revoked?[{number:7},...squadPlayers.slice(1)]:squadPlayers}});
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
  const push=payload=>page.evaluate(value=>window.pushVolley26(value),{...payload,updatedAt:Date.now()});
  async function shot(key,{full=false}={}){
   await page.evaluate(()=>document.fonts.ready);
   const state=await page.evaluate(()=>({width:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,wrong:/ESPORTS/i.test(document.body.innerText)}));
   assert.ok(state.width<=state.client+1,`${key} ${width}: ${JSON.stringify(state)}`);
   assert.equal(state.wrong,false);
   await page.locator('img[loading=lazy]').evaluateAll(nodes=>nodes.forEach(n=>n.loading='eager'));
   await page.evaluate(async()=>{await Promise.all([...document.images].filter(n=>n.getBoundingClientRect().top<innerHeight*2).map(n=>n.decode().catch(()=>{})));});
   await page.screenshot({path:join(output,`${key}-${width}x${height}.png`),animations:'disabled',fullPage:full});
   checks.push({width,height,screen:key,overflow:false});
  }
  await page.goto(club+'/live/');await page.waitForFunction(()=>window.volleyStreamReady===true);
  await push(data);await page.locator('.v26-design-next,.day-stage').first().waitFor();
  await shot('home-upcoming');
  const menu=page.locator('#volley26-menu'),nav=page.locator('#portal-nav');
  const mobileMenu=await menu.isVisible();
  const openMenu=async()=>{
   if(!mobileMenu)return;
   assert.equal(await menu.getAttribute('aria-expanded'),'false');
   await menu.click();
   assert.equal(await menu.getAttribute('aria-expanded'),'true');
   await nav.waitFor();
  };
  if(mobileMenu){
   assert.ok(width<=700);
   assert.equal(await nav.isVisible(),false);
   await openMenu();
   await nav.getByRole('button',{name:'Главная',exact:true}).focus();
   await page.keyboard.press('Escape');
   assert.equal(await nav.isVisible(),false);
   assert.equal(await menu.getAttribute('aria-expanded'),'false');
   assert.equal(await menu.evaluate(n=>n===document.activeElement),true);
  }
  async function headerGeometry(phase){
   const overlap=await page.evaluate(()=>{
    const elements=['.top .brand','#connection','#volley26-menu','#volley26-support','#share'].flatMap(selector=>{
     const node=document.querySelector(selector);
     if(!node||node.hidden||getComputedStyle(node).visibility==='hidden'||!node.getClientRects().length)return [];
     const r=node.getBoundingClientRect();
     return [{selector,left:r.left,right:r.right,top:r.top,bottom:r.bottom}];
    });
    return elements.flatMap((a,i)=>elements.slice(i+1).flatMap(b=>{
     const w=Math.min(a.right,b.right)-Math.max(a.left,b.left),h=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
     return w>1&&h>1?[{a:a.selector,b:b.selector,w:Math.round(w),h:Math.round(h)}]:[];
    }));
   });
   checks.push({width,height,screen:'header-'+phase,overlap});
   if(process.env.TA_VOLLEY26_REQUIRE_FOLD==='1')assert.deepEqual(overlap,[],width+'px '+phase+' header controls overlap');
  }
  await headerGeometry('upcoming');
  {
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
    const button=page.locator('#portal-nav').getByRole('button',{name:label,exact:true,includeHidden:true});
    if(width===1672&&key==='matches'){
     await button.hover();await shot('nav-hover');
    }
    await openMenu();
    await button.click();await page.locator(selector).first().waitFor();
    await page.evaluate(()=>window.scrollTo(0,0));
    assert.equal(await button.getAttribute('aria-current'),'page');
    if(key==='team'){
     const squad=page.locator('#volley-published-roster');
     await squad.locator('.squad-caption').filter({hasText:'Тестовая спортсменка'}).waitFor();
     assert.equal(await squad.locator('img').count(),1);
     assert.equal(await squad.locator('.squad-card').count(),squadPlayers.length);
     await shot(key);
     revoked=true;
     await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
     await squad.locator('.squad-caption').filter({hasText:'Тестовая спортсменка'}).waitFor({state:'detached'});
     assert.equal(await squad.locator('img').count(),0);
    }else{
     await shot(key);
     if(key==='tournament'){
      assert.ok(await page.locator('.tournament-jumps button').count()>=2);
      assert.ok(await page.locator('.tournament-public-table').count()>=2);
      assert.equal(await page.locator('.tournament-group[data-club] .tournament-standings-wrap .tournament-public-table .own-team').count(),1);
      if(width===1672||width===390){
       const link=page.locator('.tournament-jumps button').first();
       await link.click();
       assert.equal(await page.locator('.tournament-group-heading h3').first().evaluate(n=>n===document.activeElement),true);
       await shot('tournament-group-switch');
      }
     }
     if(key==='media'){
      const search=page.getByRole('searchbox',{name:'Поиск новостей',exact:true});
      await search.fill('Тренировочная неделя');
      await page.getByText('Найдено: 1',{exact:true}).waitFor();
      assert.equal(await page.getByText('Тренировочная неделя',{exact:true}).isVisible(),true);
     }
    }
   }
   await openMenu();
   await page.locator('#portal-nav').getByRole('button',{name:'Главная',exact:true}).click();
   await page.getByRole('button',{name:'Матч-центр',exact:false}).first().click();
   assert.equal(await page.locator('#volley26-home-match').evaluate(node=>node===document.activeElement),true);
   await page.evaluate(()=>window.scrollTo(0,0));
  }
  if(width===1672||width===390){
   await push({...data,match:{...match,events:[],courtMotion:undefined}});
   await page.locator('.live-court[data-view=live]').waitFor();
   assert.equal(await page.locator('.live-studio-feed .live-feed-action').count(),0);
   if(await page.locator('.live-v26-history-empty').count()){
    await page.getByText('Розыгрыши ещё не опубликованы.',{exact:true}).waitFor();
   }
   await shot('home-live-no-events');
  }
  await push({...data,match});await page.locator('.live-court[data-view=live]').waitFor();
  await page.locator('.live-studio-feed .live-feed-action').first().waitFor();
  const hasFullHistory=await page.locator('.live-v26-history-all').count()>0;
  assert.equal(await page.locator('.live-studio-feed .live-feed-action').count(),hasFullHistory?events.length:8);
  await shot('home-live');
  await headerGeometry('live');
  if(width===1672||width===390)await shot('home-live-full',{full:true});
  {
   const host=page.locator('.live-court[data-view=live]');
   const center=host.locator('.live-studio-center');
   if(width>=1280){
    const [left,court,right,feed]=await Promise.all([host.locator('.live-lineup').first(),center,host.locator('.live-lineup').last(),host.locator('.live-studio-feed')].map(n=>n.boundingBox()));
    assert.ok(left&&right&&left.x<court.x&&right.x>court.x);
    const courtGeometry=await host.locator('.live-court-ground').boundingBox();
    if(courtGeometry){
     const bottom=Math.round(courtGeometry.y+courtGeometry.height);
     checks.push({width,height,screen:'live-court-fold',bottom,fullyVisible:bottom<=height});
     if(process.env.TA_VOLLEY26_REQUIRE_FOLD==='1'&&width===1672)assert.ok(bottom<=height,'площадка не помещается на 1672×941: '+bottom);
    }
    assert.ok(feed.width>=court.width);
   }
   assert.equal(await center.count(),1);
   if(width===1672||width===390){
    const history=host.getByRole('button',{name:'Вся история',exact:true});
    if(await history.isVisible()){
     assert.equal(await history.getAttribute('aria-expanded'),'false');
     await history.click();
     const collapse=host.getByRole('button',{name:'Свернуть историю',exact:true});
     assert.equal(await collapse.getAttribute('aria-expanded'),'true');
     await shot('home-live-history');
     await collapse.click();
     assert.equal(await history.getAttribute('aria-expanded'),'false');
    }
    await host.locator('.live-studio-feed .live-court-history button').nth(1).click();
    const back=page.locator('.live-court[data-view=replay]').getByRole('button',{name:'Вернуться к LIVE',exact:true});
    await back.waitFor();
    await shot('home-live-replay');
    await back.click();
    const timeoutAt=Date.now();
    await push({...data,match:{...match,timeout:{side:'theirs',startedAt:timeoutAt,deadline:timeoutAt+30000,remaining:1,ownStreak:0}}});
    await page.locator('.fan-timeout').getByRole('timer').first().waitFor();
    await page.evaluate(()=>window.scrollTo(0,0));await shot('home-live-timeout');
    await push({...data,match});
    await page.locator('.fan-timeout').getByRole('timer').first().waitFor({state:'detached'});
   }
   await host.evaluate(el=>window.watchedVolleyCourt=el);
   await push({...data,match:{...match,score:{ours:19,theirs:15}}});
   await page.waitForFunction(()=>document.querySelector('.live-court')?.textContent?.includes('19'));
   assert.equal(await host.evaluate(el=>window.watchedVolleyCourt===el),true);
   const finish={...match,courtMotion:undefined,events:[],status:'finished',score:{ours:25,theirs:17},set:3,setsWon:{ours:3,theirs:0},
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
 console.log(`VOLLEY26 REDESIGN ${kind}: ${checks.filter(row=>row.overflow===false).length} screenshots`);
}finally{
 await browser.close();await new Promise(ok=>server.close(ok));
}
