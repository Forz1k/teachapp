import {withRehearsal} from './volley-lab/harness.mjs';
/* Real WebKit smoke; only synthetic records in an isolated browser context. */
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRelay} from '../server/sync-relay.mjs';
import {createPersonalCode,personalCredentials} from '../js/personal-sync.js';
import {resolve,sep,extname} from 'node:path';
import {webkit,devices} from 'playwright';
import {checkMobileJournal} from './mobile-journal-smoke.mjs';
import {checkLiveBroadcast108} from './live-broadcast-108-smoke.mjs';
import {checkMatchCentre102} from './match-centre-102-smoke.mjs';
import {checkArenaMotion} from './arena-motion-smoke.mjs';
import {timingRows,timingPdf} from '../tests/fixtures/volleypoint-timing-fixture.mjs';

execFileSync(process.execPath,['tools/viewer-pwa-smoke.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['tools/coach-portrait-profile-smoke.mjs'],{stdio:'inherit'});
const root=process.cwd();
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  const path=resolve(root,'.'+decodeURIComponent(url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname));
  if(!path.startsWith(root+sep))throw Error('Invalid path');
  const bytes=await readFile(path);
  res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-cache'});
  res.end(withRehearsal(path,bytes));
 }catch{res.writeHead(404);res.end();}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const origin='http://127.0.0.1:'+server.address().port;
let browser,relay,relayDirectory;
try{
 browser=await webkit.launch();
 const context=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'allow'});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(origin+'/index.html');
 await page.locator('.workspace-nav').waitFor();
 // The same mobile journal route as the standalone trusted-touch browser check.
 const journalContext=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 try{await checkMobileJournal(journalContext,origin);}finally{await journalContext.close();}
 const live108Coach=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 const live108Viewer=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 try{await checkLiveBroadcast108(live108Coach,live108Viewer,origin);}finally{await live108Coach.close();await live108Viewer.close();}

 const viewerContext=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 try{await checkMatchCentre102(viewerContext,origin);}finally{await viewerContext.close();}
 const arenaContext=await browser.newContext({locale:'ru-RU',serviceWorkers:'block'});
 try{await checkArenaMotion(arenaContext,origin);}finally{await arenaContext.close();}

 // Local player preview is opened via the actual coach portal, with no external requests.
 const profileContext=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'block'});
 try{
  const pp=await profileContext.newPage(),outbound=[];
  await pp.route(url=>url.origin!==origin,route=>{outbound.push(route.request().url());return route.abort();});
  await pp.goto(origin+'/index.html');await pp.locator('.workspace-nav').waitFor();
  await pp.evaluate(async()=>{
   const Coach=await import('./js/coach.js'),Portal=await import('./js/screens/public-portal.js');
   const team=await Coach.saveTeam({name:'Synthetic Example'});
   await Coach.savePlayer({teamId:team.id,name:'Private Synthetic A',number:12,position:'setter',restrictions:[]});
   await Coach.savePlayer({teamId:team.id,name:'Private Synthetic B',number:8,position:'libero',restrictions:[]});
   Portal.openPublicPortal(team);
  });
  const sheet=pp.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');
  await sheet.getByRole('button',{name:'Предпросмотр профилей',exact:true}).click();
  const view=sheet.getByRole('region',{name:'Что увидит зритель',exact:true});
  await view.getByText('Карточка скрыта.',{exact:true}).waitFor();
  const picker=sheet.getByLabel('Игрок (видно только тренеру)',{exact:true});
  await picker.selectOption({label:'№ 12 · Private Synthetic A'});
  await sheet.getByLabel('Видимость для выбранного игрока',{exact:true}).selectOption('number');
  await sheet.getByRole('checkbox').check();
  await view.getByRole('heading',{name:'Игрок № 12',exact:true}).waitFor();
  assert.doesNotMatch(await view.innerText(),/Private/);
  await picker.selectOption({label:'№ 8 · Private Synthetic B'});
  await view.getByText('Карточка скрыта.',{exact:true}).waitFor();
  await sheet.getByRole('button',{name:'Назад',exact:true}).click();
  await sheet.getByRole('button',{name:'Предпросмотр профилей',exact:true}).waitFor();
  assert.deepEqual(outbound,[]);
  console.log('WEBKIT PROFILE PREVIEW PASS: selected team, explicit visibility, no private text or network');
 }finally{await profileContext.close();}

 // Manual in-progress tournament, isolated synthetic data and real mobile UI.
 const tourContext=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'block'});
 try{
  const tp=await tourContext.newPage();await tp.goto(origin+'/index.html');await tp.locator('.workspace-nav').waitFor();
  await tp.evaluate(async()=>{await (await import('./js/screens/tournaments.js')).openTournaments();});
  const sheet=tp.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');await sheet.getByRole('button',{name:'+ Создать соревнование',exact:true}).click();
  await sheet.getByRole('button',{name:'Турнир уже начался',exact:true}).click();
  await sheet.getByLabel('Название',{exact:true}).fill('Synthetic group table');
  const groupA=sheet.locator('.coach-card').filter({has:tp.getByRole('heading',{name:'Группа А',exact:true})});
  const groupB=sheet.locator('.coach-card').filter({has:tp.getByRole('heading',{name:'Группа Б',exact:true})});
  await groupA.getByLabel('Команда 1',{exact:true}).fill('Synthetic A');await groupA.getByLabel('Очки',{exact:true}).fill('8');
  await groupB.getByLabel('Команда 1',{exact:true}).fill('Synthetic B');await groupB.getByLabel('Очки',{exact:true}).fill('12');
  await groupB.getByRole('button',{name:'+ Команда',exact:true}).click();await groupB.getByLabel('Команда 2',{exact:true}).fill('Synthetic C');await groupB.getByLabel('Очки',{exact:true}).nth(1).fill('15');
  await sheet.getByRole('button',{name:'Создать турнир',exact:true}).click();
  const standings=sheet.locator('[data-tournament-group]'),tableB=standings.filter({has:tp.getByRole('heading',{name:'Группа Б',exact:true})});
  const teamB=tableB.getByRole('row').filter({has:tp.getByRole('rowheader',{name:'Synthetic B',exact:true})});
  const teamC=tableB.getByRole('row').filter({has:tp.getByRole('rowheader',{name:'Synthetic C',exact:true})});
  async function standing(row,rank,points){
   await row.getByRole('rowheader').waitFor();
   await row.locator('.cs-v5-table-rank').filter({hasText:new RegExp('^'+rank+'$')}).waitFor();
   await row.locator('.standing-points').filter({hasText:new RegExp('^'+points+'$')}).waitFor();
  }
  await standing(teamB,2,12);await standing(teamC,1,15);
  assert.deepEqual(await standings.locator('h3').allTextContents(),['Группа Б','Группа А']);
  await tableB.getByText('Изменить очки',{exact:true}).click();
  const editor=tableB.locator('.cs-v5-tournament-editor').filter({has:tp.getByRole('spinbutton',{name:'Очки Synthetic B',exact:true})});
  await editor.getByRole('button',{name:'+3',exact:true}).click();
  await standing(teamB,1,15);await standing(teamC,1,15);
  assert.ok(await tp.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3));
  const result=await tp.evaluate(async()=>{const W=await import('./js/workbench.js'),T=await import('./js/tournaments.js');const t=(await W.listWork('tournament')).find(x=>x.manual);return {points:t.teams.find(x=>x.name==='Synthetic B').points,games:T.gamesOf(t).length};});
  assert.deepEqual(result,{points:15,games:0});console.log('WEBKIT MANUAL TOURNAMENT PASS: groups, starting points, +3, equal places, persisted without fake games');
 }finally{await tourContext.close();}
 // Reproduce Cloudflare Pages HTML redirects using a real HTTP server and
 // service worker (Playwright request routing cannot exercise SW fetch).
 const pagesServer=createServer(async(req,res)=>{
  try{
   const u=new URL(req.url,'http://localhost');
   if(u.pathname==='/index.html'||u.pathname==='/live/index.html'){
    res.writeHead(308,{Location:u.pathname.replace(/index\.html$/,'')+u.search});res.end();return;
   }
   const name=u.pathname==='/'?'/index.html':u.pathname==='/live/'?'/live/index.html':u.pathname;
   const path=resolve(root,'.'+decodeURIComponent(name));assert.ok(path.startsWith(root+sep));
   const body=await readFile(path);
   res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-cache','Content-Security-Policy':"connect-src 'self'; frame-ancestors 'none'"});res.end(body);
  }catch{res.writeHead(404);res.end();}
 });
 await new Promise((resolve,reject)=>{pagesServer.once('error',reject);pagesServer.listen(0,'127.0.0.1',resolve);});
 const pagesOrigin='http://127.0.0.1:'+pagesServer.address().port,pagesContext=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'allow'});
 try{
  const pp=await pagesContext.newPage();await pp.goto(pagesOrigin+'/');await pp.locator('.workspace-nav').waitFor();
  await pp.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:45000});
  const cached=await pp.evaluate(async()=>{
   const cache=await caches.open((await caches.keys()).find(k=>k.includes('teachapp:')));
   const r=await cache.match(new URL('index.html',location.href).href);
   return {redirected:r.redirected,url:r.url};
  });
  assert.deepEqual(cached,{redirected:true,url:pagesOrigin+'/'});
  for(const path of ['/','/index.html#coach','/live/','/live/index.html','/']){
   const response=await pp.goto(pagesOrigin+path);assert.equal(response.status(),200);
   assert.equal(response.headers()['content-security-policy'],"connect-src 'self'; frame-ancestors 'none'");
   if(!path.startsWith('/live/'))await pp.locator('.workspace-nav').waitFor();
   else{
    // Visiting the viewer under the teacher worker must not implicitly start
    // a narrower worker before the existing offline transition is complete.
    await pp.locator('#fan-install').waitFor();
    assert.equal(await pp.evaluate(async()=> (await navigator.serviceWorker.getRegistration(location.href)).scope),pagesOrigin+'/');
   }
  }
  await pagesContext.setOffline(true);
  for(const path of ['/','/index.html#journal','/live/','/']){
   const response=await pp.goto(pagesOrigin+path);assert.equal(response.status(),200);
   if(!path.startsWith('/live/'))await pp.locator('.workspace-nav').waitFor();
  }
  await pagesContext.setOffline(false);
  await pp.goto(pagesOrigin+'/live/');
  await pp.getByRole('button',{name:'Установить матч-центр',exact:true}).click();
  await pp.waitForFunction(async()=> (await navigator.serviceWorker.getRegistration(location.href))?.active?.scriptURL.endsWith('/live/fan-sw.js'));
  // Installed launch creates its own client; the already open teacher-root
  // client is intentionally not claimed by the newly activated worker.
  const viewerLaunch=await pagesContext.newPage();
  await viewerLaunch.goto(pagesOrigin+'/live/');
  await viewerLaunch.waitForFunction(url=>navigator.serviceWorker.controller?.scriptURL===url,pagesOrigin+'/live/fan-sw.js');
  await pagesContext.setOffline(true);
  const installed=await viewerLaunch.reload();
  assert.equal(installed.status(),200);
  assert.equal(await viewerLaunch.evaluate(()=>navigator.serviceWorker.controller?.scriptURL),pagesOrigin+'/live/fan-sw.js');
  console.log('WEBKIT PAGES REDIRECT PASS: actual redirected precache, both PWA scopes offline, explicit viewer installation, CSP preserved.');
 }finally{await pagesContext.close();await new Promise(resolve=>pagesServer.close(resolve));}
 // Real WebKit reload with synthetic REST responses, isolated from Firebase.
 const authContext=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block'});
 try{
  const url=origin+'/portal-auth-smoke.html',id='webkit-remembered-login';
  await authContext.route(url,route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Portal session smoke</title>'}));
  const tab=await authContext.newPage();await tab.goto(url);
  const initial=await tab.evaluate(async id=>{
   const P=await import('/js/public-publisher.js');
   const opts={origin:'https://synthetic.firebaseio.com',apiKey:'synthetic_api_key',email:'synthetic@example.test',password:'SYNTHETIC_PASSWORD',slug:'demo',team:'Synthetic',remember:true};
   const fake=async url=>url.includes('identitytoolkit.googleapis.com')?new Response(JSON.stringify({localId:'synthetic-owner',idToken:'SYNTHETIC_ACCESS',refreshToken:'SYNTHETIC_REFRESH',expiresIn:'3600'})):new Response('null',{headers:{ETag:'null_etag'}});
   await P.connectPortal(id,opts,fake);
   return {connected:P.portalInfo(id).connected,remember:P.portalInfo(id).data.rememberLogin,leaked:Object.values(localStorage).some(x=>/SYNTHETIC_PASSWORD|SYNTHETIC_ACCESS|SYNTHETIC_REFRESH/.test(x))};
  },id);
  assert.deepEqual(initial,{connected:true,remember:true,leaked:false});
  await tab.reload();
  const restored=await tab.evaluate(async id=>{
   const P=await import('/js/public-publisher.js'),S=await import('/js/portal-session-storage.js');
   const before=P.portalInfo(id).connected;
   let exchanged=false,wrong=false;
   const fake=async(url,options={})=>{
    if(url.includes('identitytoolkit.googleapis.com')){wrong=true;throw Error('Unexpected password login');}
    if(url.includes('securetoken.googleapis.com')){exchanged=options.body.get('refresh_token')==='SYNTHETIC_REFRESH';return new Response(JSON.stringify({user_id:'synthetic-owner',id_token:'ROTATED_ACCESS',refresh_token:'ROTATED_REFRESH',expires_in:'3600'}));}
    return new Response('null',{headers:{ETag:'null_etag'}});
   };
   const offline=await P.restorePortal(id,async()=>{throw Error('Synthetic network outage');});
   const retained=P.portalInfo(id).data.rememberLogin;
   const ok=await P.restorePortal(id,fake);
   const binding={id,origin:'https://synthetic.firebaseio.com',apiKey:'synthetic_api_key',uid:'synthetic-owner',slug:'demo'};
   const rotated=(await S.portalSessionStorage().load(binding))?.refreshToken==='ROTATED_REFRESH';
   await P.disconnectPortal(id);
   return {before,offline,retained,ok,exchanged,wrong,rotated,forgotten:await S.portalSessionStorage().load(binding)===null};
  },id);
  assert.deepEqual(restored,{before:false,offline:false,retained:true,ok:true,exchanged:true,wrong:false,rotated:true,forgotten:true});
  await tab.reload();assert.equal(await tab.evaluate(async id=>(await import('/js/public-publisher.js')).restorePortal(id,()=>{throw Error('Unexpected login');}),id),false);
 }finally{await authContext.close();}
 console.log('WEBKIT PORTAL SESSION PASS: real IndexedDB CryptoKey, reload, offline retry, token rotation and logout; synthetic REST only.');
 const accountContext=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'block'});
 try{
  const accountPage=await accountContext.newPage(),outbound=[];
  await accountContext.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){outbound.push(route.request().url());return route.abort();}return route.continue();});
  await accountPage.goto(origin+'/index.html');await accountPage.locator('.workspace-nav').waitFor();
  const snapshot=await accountPage.evaluate(async()=>{await (await import('./js/coach.js')).saveTeam({name:'Synthetic account team'});return JSON.stringify(await (await import('./js/db.js')).dumpAll());});
  await accountPage.locator('.workspace-nav [aria-label="Ещё"]').click();await accountPage.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('button',{name:'Настройки',exact:true}).click();
  const sections=accountPage.locator('.settings-group:visible');
  assert.equal(await sections.count(),1);
  await accountPage.getByRole('button',{name:'Безопасность',exact:true}).click();
  await accountPage.locator('.settings-group[data-group="security"]').waitFor();
  assert.equal(await sections.count(),1);
  const search=accountPage.getByRole('searchbox',{name:'Найти настройку'});
  await search.fill('Резервная копия');
  await accountPage.locator('.settings-group[data-group="data"]').waitFor();
  assert.equal(await accountPage.locator('.settings-group[data-group="security"]').isVisible(),false);
  await search.fill('zzzz-no-setting-123');
  await accountPage.getByText('Настройки не найдены',{exact:true}).waitFor();
  assert.equal(await sections.count(),0);
  await accountPage.getByRole('button',{name:'Очистить поиск',exact:true}).click();
  await accountPage.locator('.settings-group[data-group="security"]').waitFor();
  await accountPage.getByRole('button',{name:'Аккаунт',exact:true}).click();
  await accountPage.getByRole('button',{name:'Открыть аккаунт и устройства',exact:true}).click();
  const account=accountPage.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');await account.getByRole('heading',{name:'Синхронизация данных',exact:true}).waitFor();
  assert.match(await account.textContent(),/Нет подключения/);assert.match(await account.textContent(),/Synthetic account team/);assert.match(await account.textContent(),/Не подключено/);
  assert.equal(await accountPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.equal(await accountPage.evaluate(async()=>JSON.stringify(await (await import('./js/db.js')).dumpAll())),snapshot);
  assert.deepEqual(outbound,[]);
  await account.getByRole('button',{name:'Управление публикацией',exact:true}).click();
  await account.getByRole('heading',{name:'Публичная страница · Synthetic account team',exact:true}).waitFor();
  await account.getByRole('button',{name:'Назад',exact:true}).click();
  await account.getByRole('heading',{name:'Аккаунт и устройства',exact:true}).waitFor();
  await account.getByRole('button',{name:'Подключить синхронизацию',exact:true}).click();
  await account.getByRole('heading',{name:'Синхронизация устройств · бета',exact:true}).waitFor();
  assert.deepEqual(outbound,[]);
 }finally{await accountContext.close();}
 console.log('WEBKIT ACCOUNT CENTER PASS: settings entry, local-only overview, portal and sync navigation, no record writes or outbound requests.');
 // Run the actual HTTPS-candidate UI in WebKit with an isolated, synthetic
 // config and intercepted Firebase/Worker calls. No real network or account.
 const idContext=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'block'});
 try{
  const uiOrigin='https://teachapp-id-ui.example.invalid',apiOrigin='https://teachapp-id-api.example.invalid',cfg={origin:uiOrigin,apiOrigin,firebase:{projectId:'synthetic-project',apiKey:'synthetic_public_key'}};
  const bearer1='a'.repeat(64),bearer2='b'.repeat(64),firebaseToken='synthetic.header.signature',member={id:'owner-id',role:'owner',expiresAt:Date.now()+86400000};
  let issued=0,renewed=0,passwords=0,refreshes=0,revokes=0,expired=false,current=bearer1;
  await idContext.route('**/*',async route=>{
   const request=route.request(),u=new URL(request.url()),headers={'Access-Control-Allow-Origin':uiOrigin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Content-Type':'application/json'};
   const reply=(status,body)=>route.fulfill({status,headers,body:JSON.stringify(body)});
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(u.origin===uiOrigin){
    if(u.pathname==='/platform-candidate/config.js')return route.fulfill({status:200,contentType:'text/javascript',body:'export const candidateConfig = '+JSON.stringify(cfg)+';'});
    const pathname=u.pathname==='/platform-candidate/'?'/platform-candidate/index.html':u.pathname;
    const local=resolve(root,'.'+pathname);assert.ok(local.startsWith(root+sep));
    return route.fulfill({status:200,contentType:mime[extname(local)]||'application/octet-stream',body:await readFile(local)});
   }
   if(u.origin==='https://identitytoolkit.googleapis.com'){
    passwords++;const body=request.postDataJSON();assert.equal(body.password,'synthetic-password');return reply(200,{localId:'owner',idToken:firebaseToken,refreshToken:'synthetic-refresh-1',expiresIn:'3600'});
   }
   if(u.origin==='https://securetoken.googleapis.com'){
    refreshes++;assert.match(request.postData(),/synthetic-refresh-1/);return reply(200,{user_id:'owner',id_token:firebaseToken,refresh_token:'synthetic-refresh-2',expires_in:'3600'});
   }
   if(u.origin===apiOrigin){
    const p=u.pathname.split('/').slice(4).join('/');
    if(p==='identity/device'){issued++;assert.deepEqual(request.postDataJSON(),{name:'WebKit iPhone'});return reply(201,{workspaceId:'demo',token:bearer1,device:{id:'iphone'}});}
    if(p==='identity/device-renew'){renewed++;assert.equal(request.postDataJSON().credential,bearer1);current=bearer2;expired=false;return reply(200,{workspaceId:'demo',token:bearer2,device:{id:'iphone'}});}
    if(p==='me'){if(expired||request.headers().authorization!=='Bearer '+current)return reply(401,{error:'unauthorized'});return reply(200,{workspaceId:'demo',name:'Synthetic ID',member,deviceId:'iphone',deviceExpiresAt:Date.now()+600000,deviceGrantUntil:Date.now()+86400000});}
    if(p==='session/revoke'){revokes++;assert.equal(request.headers().authorization,'Bearer '+bearer2);return reply(200,{revoked:true});}
    if(p==='devices')return reply(200,{devices:[{id:'iphone',name:'WebKit iPhone',current:true,expiresAt:Date.now()+600000}]});
   }
   throw Error('Unexpected synthetic ID request: '+u.origin+u.pathname);
  });
  const idPage=await idContext.newPage();await idPage.goto(uiOrigin+'/platform-candidate/');
  await idPage.getByRole('textbox',{name:'Почта TeachApp ID'}).fill('synthetic@example.invalid');await idPage.getByLabel('Пароль TeachApp ID').fill('synthetic-password');
  await idPage.getByLabel('Название устройства').fill('WebKit iPhone');await idPage.getByLabel('Запомнить это устройство').check();
  await idPage.getByRole('button',{name:'Войти в TeachApp ID',exact:true}).click();await idPage.getByRole('heading',{name:'Synthetic ID',exact:true}).waitFor();
  assert.equal(issued,1);assert.equal(passwords,1);
  assert.equal(await idPage.evaluate(()=>Object.values(localStorage).some(v=>/synthetic-password|synthetic-refresh|a{64}/.test(v))),false);
  await idPage.reload();await idPage.getByRole('heading',{name:'Synthetic ID',exact:true}).waitFor();assert.equal(issued,1);assert.equal(passwords,1);assert.equal(refreshes,0);
  expired=true;await idPage.reload();await idPage.getByRole('heading',{name:'Synthetic ID',exact:true}).waitFor();assert.equal(renewed,1);assert.equal(refreshes,1);assert.equal(issued,1);
  await idPage.getByRole('button',{name:'Обновить устройства',exact:true}).click();await idPage.getByText('WebKit iPhone · это устройство',{exact:false}).waitFor();
  await idPage.getByRole('button',{name:'Выйти',exact:true}).click();await idPage.getByRole('button',{name:'Войти в TeachApp ID',exact:true}).waitFor();assert.equal(revokes,1);
  const forgotten=await idPage.evaluate(async cfg=>!(await (await import('/platform-candidate/firebase-login.js')).firebaseDeviceVault(cfg,'demo').load()),cfg);assert.equal(forgotten,true);
  await idPage.reload();await idPage.getByRole('button',{name:'Войти в TeachApp ID',exact:true}).waitFor();assert.equal(issued,1);
 }finally{await idContext.close();}
 console.log('WEBKIT TEACHAPP ID PASS: actual configured candidate UI, encrypted remembered device, reload, renew, list and logout; intercepted HTTPS only.');

 // Main PWA on an approved synthetic HTTPS origin, not the candidate page.
 const unified=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'block'});
 try{
  const uiOrigin='https://unified-app.example.invalid',apiOrigin='https://unified-id.example.invalid',cfg={origin:uiOrigin,apiOrigin,appPath:'/',workspace:'demo',firebase:{projectId:'synthetic-project',apiKey:'synthetic_public_key'}};
  const bearer='d'.repeat(64),idToken='synthetic.header.signature',member={id:'owner',role:'owner'},teamId='unified-team',portalOrigin='https://unified-demo.firebaseio.com';
  let passwords=0,refreshes=0,issued=0,writes=0,grantReads=0,publishingGrant=undefined,revoked=false,remote=null,etag='null_etag';
  await unified.route('**/*',async route=>{
   const request=route.request(),u=new URL(request.url()),headers={'Access-Control-Allow-Origin':uiOrigin,'Access-Control-Allow-Methods':'GET, POST, PUT, DELETE, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type, X-Firebase-ETag, If-Match','Access-Control-Expose-Headers':'ETag','Content-Type':'application/json'};
   const reply=(status,body,extra={})=>route.fulfill({status,headers:{...headers,...extra},body:JSON.stringify(body)});
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(u.origin===uiOrigin){
    if(u.pathname==='/js/teachapp-id-config.js')return route.fulfill({status:200,contentType:'text/javascript',body:'export const teachappIdConfig = '+JSON.stringify(cfg)+';'});
    const local=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));assert.ok(local.startsWith(root+sep));
    try{return route.fulfill({status:200,contentType:mime[extname(local)]||'application/octet-stream',body:await readFile(local)});}catch{return route.fulfill({status:404,body:''});}
   }
   if(u.origin==='https://identitytoolkit.googleapis.com'){passwords++;return reply(200,{localId:'unified-owner',idToken,refreshToken:'unified-refresh',expiresIn:'3600'});}
   if(u.origin==='https://securetoken.googleapis.com'){refreshes++;return reply(200,{user_id:'unified-owner',id_token:idToken,refresh_token:'unified-rotated',expires_in:'3600'});}
   if(u.origin===apiOrigin){
    const path=u.pathname.split('/').slice(4).join('/');
    if(path==='identity/device'){issued++;assert.equal(request.headers().authorization,'Bearer '+idToken);return reply(201,{workspaceId:'demo',token:bearer,device:{id:'iphone'}});}
    if(revoked||request.headers().authorization!=='Bearer '+bearer)return reply(401,{error:'unauthorized'});
    if(path==='me')return reply(200,{workspaceId:'demo',name:'Unified account',member,deviceId:'iphone',deviceExpiresAt:Date.now()+600000});
    if(path==='devices')return reply(200,{devices:[{id:'iphone',name:'iPhone',current:true,expiresAt:Date.now()+600000}]});
    if(path==='sync-pairing')return reply(200,{requests:[]});
    if(path==='session/revoke'){revoked=true;return reply(200,{revoked:true});}
   }
   if(u.origin===portalOrigin){
    if(u.pathname.startsWith('/publishers/')){
     assert.equal(request.method(),'GET');
     assert.equal(u.pathname,'/publishers/unified-owner.json');
     assert.equal(u.searchParams.get('auth'),idToken);
     grantReads++;
     return publishingGrant===undefined?reply(403,{error:'Permission denied'}):reply(200,publishingGrant);
    }
    if(request.method()==='GET')return reply(200,remote,{ETag:etag});
    if(request.method()==='PUT'){assert.equal(u.searchParams.get('auth'),idToken);assert.equal(request.headers()['if-match'],etag);writes++;remote=request.postDataJSON();remote.updatedAt=Date.now();etag='write_'+writes;return reply(200,remote);}
   }
   throw Error('Unexpected unified account request '+u.origin+u.pathname);
  });
  const unifiedPage=await unified.newPage();await unifiedPage.goto(uiOrigin+'/index.html');await unifiedPage.locator('.workspace-nav').waitFor();
  const before=await unifiedPage.evaluate(async ({teamId,portalOrigin})=>{
   localStorage.setItem('teachapp:public-portal:'+teamId,JSON.stringify({origin:portalOrigin,apiKey:'synthetic_public_key',owner:'unified-owner',slug:'demo',team:'Unified team',enabled:false}));
   await (await import('/js/coach.js')).saveTeam({id:teamId,name:'Unified team'});
   (await import('/js/screens/account.js')).openAccount();return JSON.stringify(await (await import('/js/db.js')).dumpAll());
  },{teamId,portalOrigin});
  await unifiedPage.getByRole('button',{name:'Подключить компьютер или телефон',exact:true}).click();
  await unifiedPage.getByLabel('Почта TeachApp ID').fill('unified@example.invalid');await unifiedPage.getByLabel('Пароль TeachApp ID').fill('synthetic-password');await unifiedPage.getByLabel('Название устройства').fill('iPhone');
  const canRemember=await unifiedPage.evaluate(async()=> (await import('/js/account-runtime.js')).accountRuntime().canRemember());assert.equal(canRemember,true);
  await unifiedPage.getByLabel('Запомнить вход').check();await unifiedPage.getByRole('button',{name:'Войти',exact:true}).click();await unifiedPage.getByText('TeachApp ID подключён',{exact:true}).waitFor();
  assert.equal(passwords,1);assert.equal(issued,1);
  await unifiedPage.getByText('Войдите в тот же аккаунт на устройстве с данными, затем обновите список устройств.',{exact:true}).waitFor();
  assert.equal(await unifiedPage.getByRole('button',{name:'Запросить подключение к данным',exact:true}).count(),0);
  await unifiedPage.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('button',{name:'Назад',exact:true}).click();
  await unifiedPage.getByRole('button',{name:'Использовать вход TeachApp ID',exact:true}).waitFor();
  await unifiedPage.getByRole('button',{name:'Использовать вход TeachApp ID',exact:true}).click();
  await unifiedPage.getByRole('button',{name:'Связать',exact:true}).click();
  await unifiedPage.getByRole('button',{name:'Отвязать TeachApp ID',exact:true}).waitFor();assert.equal(writes,0);
  assert.equal(await unifiedPage.evaluate(async id=>(await import('/js/public-publisher.js')).portalInfo(id).connected,teamId),true);
  assert.equal(await unifiedPage.evaluate(async()=>JSON.stringify(await (await import('/js/db.js')).dumpAll())),before);
  await unifiedPage.bringToFront();await unifiedPage.reload();await unifiedPage.locator('.workspace-nav').waitFor();
  // Do not use an async predicate in waitForFunction: WebKit may observe the Promise rather than its resolved boolean.
  // Poll read-only state, without invoking restorePortal; startup must reconnect by itself.
  let autoConnected=false;
  for(let i=0;i<100&&!autoConnected;i++){autoConnected=await unifiedPage.evaluate(async id=>(await import('/js/public-publisher.js')).portalInfo(id).connected,teamId);if(!autoConnected)await unifiedPage.waitForTimeout(200);}
  assert.equal(autoConnected,true,'startup TID must reattach LIVE without manual login');
  assert.equal(writes,0);assert.equal(passwords,1);assert.equal(issued,1);
  await unifiedPage.evaluate(async id=>{const P=await import('/js/public-publisher.js');P.setPortalEnabled(id,true,'Unified team');},teamId);
  await unifiedPage.waitForFunction(id=>JSON.parse(localStorage.getItem('teachapp:public-portal:'+id)||'null')?.confirmedEtag==='write_1',teamId);
  assert.equal(passwords,1);assert.equal(issued,1);assert.equal(writes,1);assert.ok(refreshes>=1);
  await unifiedPage.evaluate(async()=>{(await import('/js/screens/account.js')).openAccount();});
  const readiness=unifiedPage.getByRole('button',{name:'Проверить готовность к LIVE',exact:true});
  await readiness.click();
  await unifiedPage.getByText('Связь с сайтом есть. Сервер не подтвердил право записи без публикации; начало эфира подтвердится после отправки счёта.',{exact:true}).waitFor();
  publishingGrant=true;
  await readiness.click();
  await unifiedPage.getByText('Связь с сайтом есть, право публикации подтверждено. Начало эфира подтверждается после отправки счёта.',{exact:true}).waitFor();
  publishingGrant=null;
  await readiness.click();
  await unifiedPage.getByText('У аккаунта нет права публикации. Матч можно вести локально.',{exact:true}).waitFor();
  assert.equal(grantReads,3);assert.equal(writes,1);
  await unifiedPage.getByRole('button',{name:'Аккаунт и устройства',exact:true}).click();
   await unifiedPage.getByText('TeachApp ID подключён',{exact:true}).waitFor();
   await unifiedPage.getByText('iPhone · это устройство',{exact:true}).waitFor();
   revoked=true;await unifiedPage.getByRole('button',{name:'Обновить устройства',exact:true}).click();
   await unifiedPage.getByText('Сервер отклонил сессию. Устройство не подключено. Восстановите вход или отключите сохранённое устройство.',{exact:true}).waitFor();
   assert.equal(await unifiedPage.getByText('TeachApp ID подключён',{exact:true}).count(),0);
   await unifiedPage.getByRole('button',{name:'Восстановить вход',exact:true}).waitFor();
   assert.equal(await unifiedPage.evaluate(async()=> (await import('/js/account-runtime.js')).accountRuntime().status()),null);
   await unifiedPage.getByRole('button',{name:'Забыть / отключить сохранённое устройство',exact:true}).click();
   await unifiedPage.getByRole('button',{name:'Войти',exact:true}).waitFor();
   await unifiedPage.getByRole('button',{name:'Забыть / отключить сохранённое устройство',exact:true}).waitFor({state:'detached'});
  const disconnected=await unifiedPage.evaluate(async id=>{const P=await import('/js/public-publisher.js');return {connected:P.portalInfo(id).connected,linked:P.portalInfo(id).data.accountLinked,restored:await P.restorePortal(id)};},teamId);
  assert.deepEqual(disconnected,{connected:false,linked:true,restored:false});assert.equal(writes,1);assert.equal(revoked,true);
 }finally{await unified.close();}
 console.log('WEBKIT UNIFIED PWA PASS: actual main account UI, exact owner portal link, no initial writes, remembered restore, explicit publication, remote revocation UI and logout fence.');
 // Native account sync: actual PWA, two independent browser stores and synthetic authenticated cloud.
 const tidPC=await browser.newContext({viewport:{width:1280,height:800},locale:'ru-RU',serviceWorkers:'block'}),tidPhone=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'block'});
 try{
  const uiOrigin='https://tid-app.example.invalid',apiOrigin='https://tid-api.example.invalid',cfg={origin:uiOrigin,apiOrigin,appPath:'/',workspace:'demo',tidSync:true,firebase:{projectId:'synthetic-project',apiKey:'synthetic_public_key'}};
  const idToken='synthetic.header.signature',member={id:'owner',role:'owner'},binding='a'.repeat(64),key='b'.repeat(64);
  let revision=0,envelope=null,writes=0,issued=0,stallPhone=null;
  for(const [ctx,id,token] of [[tidPC,'pc','c'.repeat(64)],[tidPhone,'phone','d'.repeat(64)]]){
   await ctx.route('**/*',async route=>{
    const request=route.request(),u=new URL(request.url()),headers={'Access-Control-Allow-Origin':uiOrigin,'Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Content-Type':'application/json'};
    const reply=(status,body)=>route.fulfill({status,headers,body:JSON.stringify(body)});
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(u.origin===uiOrigin){
     if(u.pathname==='/js/teachapp-id-config.js')return route.fulfill({status:200,contentType:'text/javascript',body:'export const teachappIdConfig = '+JSON.stringify(cfg)+';'});
     const local=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));assert.ok(local.startsWith(root+sep));try{return route.fulfill({status:200,contentType:mime[extname(local)]||'application/octet-stream',body:await readFile(local)});}catch{return route.fulfill({status:404,body:''});}
    }
    if(u.origin==='https://identitytoolkit.googleapis.com')return reply(200,{localId:'tid-owner',idToken,refreshToken:'tid-refresh-'+id,expiresIn:'3600'});
    if(u.origin==='https://securetoken.googleapis.com')return reply(200,{user_id:'tid-owner',id_token:idToken,refresh_token:'tid-refresh-'+id,expires_in:'3600'});
    if(u.origin===apiOrigin){
     const path=u.pathname.split('/').slice(4).join('/');
     if(path==='identity/device'){issued++;return reply(201,{workspaceId:'demo',token,device:{id}});}
     if(request.headers().authorization!=='Bearer '+token)return reply(401,{error:'unauthorized'});
     if(path==='me')return reply(200,{workspaceId:'demo',name:'TID sync',member,deviceId:id,deviceExpiresAt:Date.now()+600000});
     if(path==='devices')return reply(200,{devices:[{id,name:id,current:true,expiresAt:Date.now()+600000}]});
     if(path==='account-sync/key')return reply(200,{binding,key,revision});
     if(path==='account-sync/snapshot'){
      if(id==='phone'&&request.method()==='GET'&&stallPhone){
       const stall=stallPhone;stallPhone=null;stall.enter();await stall.release;
       return reply(200,{revision,envelope}).catch(()=>{});
      }
      if(request.method()==='PUT'){const body=request.postDataJSON();if(body.expectedRevision!==revision)return reply(409,{error:'revision'});envelope=body.envelope;revision++;writes++;}
      return reply(200,{revision,envelope});
     }
    }
    throw Error('Unexpected TID sync request '+u.origin+u.pathname);
   });
  }
  const pc=await tidPC.newPage(),phone=await tidPhone.newPage();
  async function login(p,id){
   await p.bringToFront();await p.goto(uiOrigin+'/index.html');await p.locator('.workspace-nav').waitFor();
   await p.evaluate(async()=>{(await import('/js/screens/teachapp-id.js')).openTeachAppId();});
   await p.getByLabel('Почта TeachApp ID').fill('tid@example.invalid');await p.getByLabel('Пароль TeachApp ID').fill('synthetic-password');await p.getByLabel('Название устройства').fill(id);
   await p.getByLabel('Запомнить вход').check();await p.getByRole('button',{name:'Войти',exact:true}).click();
   await p.getByRole('button',{name:'Начать / перенести данные',exact:true}).waitFor();
   assert.equal(await p.getByRole('button',{name:'Запросить подключение к данным',exact:true}).count(),0);
  }
  async function waitForRecord(p,id){
   let value;for(let i=0;i<100&&!value;i++){value=await p.evaluate(async id=>(await (await import('/js/db.js')).get('coachTeams',id))?.name,id);if(!value)await p.waitForTimeout(200);}
   assert.ok(value,'TID record must arrive automatically: '+id);return value;
  }
  await login(pc,'PC');
  await pc.evaluate(async()=>{await (await import('/js/coach.js')).saveTeam({id:'tid-team-pc',name:'TID PC'});});
  await pc.getByRole('button',{name:'Начать / перенести данные',exact:true}).click();
  const confirmUnion=pc.getByRole('button',{name:'Подтвердить объединение',exact:true});
  await confirmUnion.waitFor();
  assert.equal(writes,0,'first-union preview must not write');
  await confirmUnion.click();
  const applyUnion=pc.getByRole('button',{name:'Применить',exact:true});
  await applyUnion.waitFor();
  assert.equal(writes,0,'first-union confirmation must precede writes');
  await applyUnion.click();
  await pc.getByText(/Синхронизировано ·/).first().waitFor();assert.equal(revision,1);assert.equal(writes,1);
  await pc.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('button',{name:'Назад',exact:true}).click();
  await login(phone,'iPhone');await phone.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('button',{name:'Назад',exact:true}).click();
  await phone.bringToFront();await phone.reload();await phone.locator('.workspace-nav').waitFor();
  assert.equal(await waitForRecord(phone,'tid-team-pc'),'TID PC');assert.equal(revision,1);
  await phone.evaluate(async()=>{await (await import('/js/coach.js')).saveTeam({id:'tid-team-phone',name:'TID phone'});});
  await phone.locator('.personal-sync-action').click();
  for(let i=0;i<100&&revision<2;i++)await phone.waitForTimeout(200);
  assert.equal(revision,2,'manual header button must push immediately');
  await pc.bringToFront();await pc.reload();await pc.locator('.workspace-nav').waitFor();
  assert.equal(await waitForRecord(pc,'tid-team-phone'),'TID phone');assert.equal(writes,2);assert.equal(issued,2);
  console.log('WEBKIT TID SYNC PASS: independent PC/iPhone stores, one login per device, no pairing codes, explicit first import, automatic reload pull and manual header push.');
  // Exercise the real iPhone-layout UI with an unresponsive authenticated read.
  // Never unlock the UI until abort has unwound the sync's protected transaction.
  await phone.bringToFront();
  await phone.waitForFunction(()=>document.querySelector('#app')?.inert===false);
  let release,entered;
  const started=new Promise(resolve=>{entered=resolve;}),releaseGate=new Promise(resolve=>{release=resolve;});
  stallPhone={enter:entered,release:releaseGate};
  try{
   await phone.locator('.personal-sync-action').click();
   await Promise.race([started,phone.waitForTimeout(6000).then(()=>{throw Error('Synthetic stalled sync did not start');})]);
   assert.equal(await phone.locator('#app').evaluate(n=>n.inert),true);
   await phone.evaluate(()=>{
    let visibility='hidden';
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>visibility});
    document.dispatchEvent(new Event('visibilitychange'));
    visibility='visible';
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.visibilityState;
   });
   await phone.waitForFunction(()=>document.querySelector('#app')?.inert===false,null,{timeout:3500});
   await phone.locator('.workspace-nav [aria-label="Классы"]').click();
   assert.equal(await phone.locator('.workspace-nav [aria-label="Классы"]').getAttribute('aria-current'),'page');
   assert.equal(writes,2,'stalled read on backgrounding must not write or change revision');
  }finally{release();stallPhone=null;}
  console.log('WEBKIT TID RESUME PASS: foreground taps work while the interrupted network response is still withheld.');

 }finally{await tidPC.close();await tidPhone.close();}




 const vault=await page.evaluate(async()=>{
  const V=await import('/tools/prototypes/local-vault.mjs'),password='synthetic-webkit-password',data={students:[{id:'synthetic',name:'Synthetic'}]},db=await V.openVaultLab('teachapp-vault-lab-webkit'),dest=await V.openVaultLab('teachapp-vault-lab-webkit-restore');
  try{await V.stageVaultLab(db,{scope:'school',password,data});const old=await V.readVaultLab(db,{scope:'school',password});const update=await V.replaceVaultLab(db,{scope:'school',password,expectedRevision:old.revision,data:{students:[{id:'synthetic',name:'Changed'}]}});const file=await V.exportVaultLab(db,{scope:'school',password});await V.restoreVaultLab(dest,{scope:'school',password,file});const restored=await V.readVaultLab(dest,{scope:'school',password});return {changed:update.revision!==old.revision,independent:restored.revision!==update.revision,name:restored.data.students[0].name,plaintext:file.includes('Changed')};}
  finally{db.close();dest.close();}
 });assert.deepEqual(vault,{changed:true,independent:true,name:'Changed',plaintext:false});
 console.log('WEBKIT VAULT LAB PASS: independent encrypted snapshot update and recovery using real IndexedDB and WebCrypto.');
 const oldFence=await page.evaluate(async()=>{
  const F=await import('/tools/prototypes/vault-version-fence-lab.mjs'),D=await import('./js/db.js'),id='webkit-fence',data=Object.fromEntries(Object.keys(D.SCHEMA).map(n=>[n,[]]));
  data.meta=[{id:'synthetic-fence',value:42}];const old=await F.openLegacyFenceLab(id);
  await new Promise((resolve,reject)=>{const tx=old.transaction('meta','readwrite');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.objectStore('meta').put(data.meta[0]);});
  const result=await F.fenceLegacyLab(id,data);let rejected=null,closed=null;
  try{const unexpected=await F.openLegacyFenceLab(id);unexpected.close();}catch(e){rejected=e.name;}
  try{old.transaction('meta','readwrite');}catch(e){closed=e.name;}
  return {fenced:result.fenced,rejected,closed};
 });assert.deepEqual(oldFence,{fenced:true,rejected:'VersionError',closed:'InvalidStateError'});
 console.log('WEBKIT OLD CLIENT FENCE LAB PASS: native versionchange closes old connection and explicit v10 reopen is refused.');
 const routedFacade=await page.evaluate(async()=>{
  const R=await import('/tools/prototypes/vault-router-lab.mjs'),D=await import('./js/db.js'),id='webkit-facade',password='synthetic-facade-webkit';
  if(!navigator.locks?.request)return {supported:false};
  const router=R.vaultRouterLab(id);await router.initialize();const source=R.routedDataAccessLab(router,{expectedGeneration:1});
  await source.put('meta',{id:'synthetic-facade',value:1});await router.stage({password});await router.activate({password});
  let stale=false;try{await source.put('meta',{id:'synthetic-facade',value:99});}catch{stale=true;}
  const vault=R.routedDataAccessLab(router,{expectedGeneration:2,password});await vault.put('meta',{id:'synthetic-facade',value:2});
  const row=await vault.get('meta','synthetic-facade');vault.close();let closed=false;try{await vault.getAll('meta');}catch{closed=true;}
  const live=await D.get('meta','synthetic-facade');return {supported:true,stale,closed,value:row.value,isolated:live===undefined};
 });if(routedFacade.supported)assert.deepEqual(routedFacade,{supported:true,stale:true,closed:true,value:2,isolated:true});
 console.log('WEBKIT SHARED DATA FACADE LAB '+(routedFacade.supported?'PASS: native app remains isolated; stale handle rejected.':'SKIPPED: Web Locks unavailable.'));
 const writableContext=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block'});
 try{
  const url=origin+'/vault-writable-smoke.html';
  await writableContext.route(url,route=>route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<!doctype html><title>Writable vault lifecycle LAB</title>'}));
  const writableTab=await writableContext.newPage();await writableTab.goto(url);await writableTab.bringToFront();
  const writableLifecycle=await writableTab.evaluate(async()=>{
  const R=await import('/tools/prototypes/vault-router-lab.mjs'),L=await import('/tools/prototypes/vault-routed-lifecycle-lab.mjs'),id='webkit-writable-life',password='synthetic-writable-webkit';
  if(!navigator.locks?.request||!globalThis.BroadcastChannel)return {supported:false};
  const router=R.vaultRouterLab(id);await router.initialize();await router.put('meta',{id:'x',value:1});await router.stage({password});await router.activate({password});
  const lifecycle=L.routedVaultLifecycleLab(router,{id});try{
   const a=await lifecycle.unlock(password);await a.put('meta',{id:'x',value:2});
   const V=await import('/tools/prototypes/local-vault.mjs'),raw=await V.openVaultLab('teachapp-vault-lab-routing-'+id);let compatible;
   try{compatible=(await V.readVaultLab(raw,{scope:'workspace',password})).data.meta[0].value===2;}finally{raw.close();}
   let blocked=false;try{await a.transaction('meta','readwrite',async s=>{await s.meta.put({id:'x',value:9});lifecycle.lock();});}catch{blocked=true;}
   const b=await lifecycle.unlock(password);const row=await b.get('meta','x');
   window.dispatchEvent(new Event('pagehide'));let hidden=false;try{await b.getAll('meta');}catch{hidden=true;}
   return {supported:true,blocked,hidden,value:row.value,locked:!lifecycle.isUnlocked(),compatible};
  }finally{lifecycle.dispose();}
 });if(writableLifecycle.supported)assert.deepEqual(writableLifecycle,{supported:true,blocked:true,hidden:true,value:2,locked:true,compatible:true});
 console.log('WEBKIT WRITABLE LIFECYCLE LAB '+(writableLifecycle.supported?'PASS: guarded write rollback and pagehide lock.':'SKIPPED: browser capabilities unavailable.'));

 const coachSession=await writableTab.evaluate(async()=>{
  const R=await import('/tools/prototypes/vault-router-lab.mjs'),L=await import('/tools/prototypes/vault-routed-lifecycle-lab.mjs'),C=await import('/js/coach.js');
  if(!navigator.locks?.request||!globalThis.BroadcastChannel)return {supported:false};
  const id='webkit-coach-session',password='synthetic-coach-webkit',router=R.vaultRouterLab(id);
  await router.initialize();await router.stage({password});await router.activate({password});
  let session;const lifecycle=L.routedVaultLifecycleLab(router,{id,onLock:()=>session?.close()});
  try{
   session=C.createCoachSession(await lifecycle.unlock(password));
   const team=await session.saveTeam({name:'Synthetic WebKit team'}),p=await session.savePlayer({teamId:team.id,name:'Synthetic WebKit player',number:1,position:'setter'});
   await session.saveTraining({teamId:team.id,date:'2025-09-01',time:'16:00',title:'Synthetic',minutes:60,exercises:[],roster:[p.id],held:true,attendance:{[p.id]:'present'}});
   await session.saveMatch({teamId:team.id,date:'2025-09-01',opponent:'Synthetic',competition:'Cup',sets:[{ours:25,theirs:20}],roster:[p.id],stats:{}});
   const view=await session.loadCoachForView(team.id);const counts=[view.data.coachPlayers.length,view.data.coachTrainings.length,view.data.coachMatches.length];
   window.dispatchEvent(new Event('pagehide'));let blocked=false;try{await session.loadCoach();}catch{blocked=true;}
   const cleared=view.selectedTeamId===null&&Object.values(view.data).every(rows=>rows.length===0)&&session.isClosed();
   session=C.createCoachSession(await lifecycle.unlock(password));const restored=await session.loadCoachForView(team.id);
   return {supported:true,counts,blocked,cleared,reopened:restored.data.coachMatches.length};
  }finally{lifecycle.dispose();}
 });if(coachSession.supported)assert.deepEqual(coachSession,{supported:true,counts:[1,1,1],blocked:true,cleared:true,reopened:1});
 console.log('WEBKIT COACH SESSION LAB '+(coachSession.supported?'PASS: native commands, encrypted team view, lifecycle revocation and reopen.':'SKIPPED: browser capabilities unavailable.'));
 const workSession=await writableTab.evaluate(async()=>{
  const R=await import('/tools/prototypes/vault-router-lab.mjs'),L=await import('/tools/prototypes/vault-routed-lifecycle-lab.mjs'),W=await import('/js/workbench.js');
  if(!navigator.locks?.request||!globalThis.BroadcastChannel)return {supported:false};
  const id='webkit-work-session',password='synthetic-work-webkit',router=R.vaultRouterLab(id);
  await router.initialize();await router.stage({password});await router.activate({password});
  let session;const lifecycle=L.routedVaultLifecycleLab(router,{id,onLock:()=>session?.close()});
  try{
   session=W.createWorkSession(await lifecycle.unlock(password),'workspace');
   const event=await session.saveWork({kind:'event',name:'Synthetic',date:'2025-09-01',time:'16:00',minutes:30,eventType:'meeting',note:'',remind:15,done:false});
   const count=(await session.listWork('event')).length;
   window.dispatchEvent(new Event('pagehide'));let blocked=false;try{await session.listWork('event');}catch{blocked=true;}
   session=W.createWorkSession(await lifecycle.unlock(password),'school');
   const hidden=(await session.listWork('event')).length===0;
   let denied=false;try{await session.deleteWork(event.id,'event');}catch{denied=true;}
   const still=(await router.snapshot({password})).workRecords.some(r=>r.id===event.id);
   return {supported:true,count,blocked,hidden,denied,still,closed:session.isClosed()};
  }finally{lifecycle.dispose();}
 });if(workSession.supported)assert.deepEqual(workSession,{supported:true,count:1,blocked:true,hidden:true,denied:true,still:true,closed:true});
 console.log('WEBKIT WORK SESSION LAB '+(workSession.supported?'PASS: encrypted event, cross-scope denial, lifecycle revocation.':'SKIPPED: browser capabilities unavailable.'));
 const partitioned=await writableTab.evaluate(async()=>{
  const P=await import('/tools/prototypes/vault-partitioned-lab.mjs'),D=await import('/js/db.js'),W=await import('/js/workbench.js'),C=await import('/js/coach.js');
  const lab=P.partitionedVaultLab('webkit-scope-write'),passwords={school:'synthetic-school-webkit',coach:'synthetic-coach-webkit',workspace:'synthetic-owner-webkit'};
  const data=Object.fromEntries(Object.keys(D.SCHEMA).map(n=>[n,[]]));data.classes=[{id:'c',name:'Synthetic class',gradeLevel:7}];data.students=[{id:'p',classId:'c',fullName:'Synthetic pupil',number:1,normGroup:'girls'}];
  const before=await lab.stage({data,passwords}),open=scope=>lab.openScope({scope,password:passwords[scope]});
  const school=W.createWorkSession(await open('school'),'school'),coach=C.createCoachSession(await open('coach')),stale=await open('coach');
  try{
   await Promise.all([school.saveBriefing({classId:'c',participantIds:['p'],date:'2025-09-01',category:'lesson',topic:'Synthetic safety',note:''},true),coach.saveTeam({name:'Synthetic team'})]);
   const next=await lab.status(),changed=next.revisions.school!==before.revisions.school&&next.revisions.coach!==before.revisions.coach&&next.revisions.workspace===before.revisions.workspace;
   let denied=false;try{await stale.getAll('coachTeams');}catch(e){denied=String(e.message).includes('Ревизия');}
   const failing=await open('school'),proto=IDBObjectStore.prototype,put=proto.put;let rolled=false;
   proto.put=function(...args){if(this.transaction.db.name==='teachapp-vault-mutable-lab-webkit-scope-write'&&this.name==='state')throw new DOMException('Synthetic pointer quota','QuotaExceededError');return put.apply(this,args);};
   try{await failing.put('classes',{id:'bad',name:'Uncommitted'});}catch(e){rolled=e.name==='QuotaExceededError';}finally{proto.put=put;failing.close();}
   const restored=await lab.snapshot({passwords}),latest=await lab.status();
   const backupPasswords={school:'synthetic-backup-school',coach:'synthetic-backup-coach',workspace:'synthetic-backup-owner'},newPasswords={school:'synthetic-new-school',coach:'synthetic-new-coach',workspace:'synthetic-new-owner'},restorePasswords={school:'synthetic-restore-school',coach:'synthetic-restore-coach',workspace:'synthetic-restore-owner'};
   const copy=await lab.prepareRecoveryCopy({passwords,backupPasswords});
   const rotation=await lab.rotatePasswords({passwords,newPasswords,backupPasswords,backupFile:copy.file,saved:true});
   const rotated=Object.keys(passwords).every(s=>rotation.revisions[s]!==latest.revisions[s]);
   let oldDenied=false;try{await lab.snapshot({passwords});}catch(e){oldDenied=String(e.message).includes('неверный пароль');}
   const target=P.partitionedVaultLab('webkit-scope-recovery');await target.restoreRecoveryCopy({file:copy.file,backupPasswords,newPasswords:restorePasswords,confirmed:true});
   const recovered=await target.snapshot({passwords:restorePasswords}),after=await lab.snapshot({passwords:newPasswords});
   const recovery=JSON.stringify(recovered)===JSON.stringify(after)&&JSON.stringify(after)===JSON.stringify(restored);
   return {changed,denied,rolled,school:restored.classes.length,coach:restored.coachTeams.length,records:restored.workRecords.length,stable:JSON.stringify(latest)===JSON.stringify(next),rotated,oldDenied,recovery,private:!copy.file.includes('Synthetic pupil')};
  }finally{school.close();coach.close();stale.close();}
 });assert.deepEqual(partitioned,{changed:true,denied:true,rolled:true,school:1,coach:1,records:1,stable:true,rotated:true,oldDenied:true,recovery:true,private:true});
 console.log('WEBKIT PARTITIONED VAULT PASS: independent writable keys, native pointer/ciphertext CAS, rollback, full-key rotation and independent recovery.');
 const schoolLayout=await writableTab.evaluate(async()=>{
  const P=await import('/tools/prototypes/vault-partitioned-lab.mjs'),D=await import('/js/db.js'),S=await import('/js/store.js');
  const lab=P.partitionedVaultLab('webkit-school-layout',{layout:'school-v2'}),passwords={school:'synthetic-school-webkit',coach:'synthetic-coach-webkit',workspace:'synthetic-owner-webkit'};
  const data=Object.fromEntries(Object.keys(D.SCHEMA).map(n=>[n,[]]));data.meta=[{id:'settings',year:{from:'2025-09-01',to:'2026-08-31'},theme:'dark',ownerField:'Synthetic owner only'}];
  await lab.stage({data,passwords});
  const school=S.createSchoolSession(await lab.openScope({scope:'school',password:passwords.school}));
  try{
   await school.load();const hidden=school.state.settings.ownerField===undefined&&school.state.settings.theme===undefined;
   const cls=await school.addClass('7А'),p=await school.addStudent(cls.id,'Synthetic pupil',1,'girls'),l=await school.addLesson(cls.id,'2025-10-01',null,'',{slot:1,time:'09:00'});
   await school.setMark(p.id,l.id,{value:'5'});await school.setRules({capAt3OnBad:true});
   const saved=await lab.snapshot({passwords}),settings=saved.meta.find(r=>r.id==='settings');
   return {hidden,grade:saved.marks[0]?.value,history:saved.workRecords.filter(r=>r.kind==='gradeHistory').length,owner:settings.ownerField,theme:settings.theme,rule:settings.rules.capAt3OnBad};
  }finally{school.close();}
 });assert.deepEqual(schoolLayout,{hidden:true,grade:'5',history:1,owner:'Synthetic owner only',theme:'dark',rule:true});
 console.log('WEBKIT SCHOOL PARTITION PASS: real school store and journal, isolated school settings, owner metadata preserved.');
 const migrated=await writableTab.evaluate(async()=>{
  const M=await import('/tools/prototypes/vault-partition-migration-lab.mjs'),P=await import('/tools/prototypes/vault-partitioned-lab.mjs'),S=await import('/js/store.js');
  const id='webkit-atomic-migration',passwords={school:'synthetic-school-key',coach:'synthetic-coach-key',workspace:'synthetic-owner-key'},backupPasswords={school:'synthetic-backup-school',coach:'synthetic-backup-coach',workspace:'synthetic-backup-owner'};
  const old=await M.openPartitionLegacyLab(id);
  await new Promise((resolve,reject)=>{const tx=old.transaction(['classes','students'],'readwrite');tx.objectStore('classes').add({id:'c',name:'Synthetic class',gradeLevel:7});tx.objectStore('students').add({id:'p',classId:'c',fullName:'Synthetic pupil',number:1,normGroup:'girls'});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
  const copy=await M.preparePartitionLegacyMigrationLab(id,{backupPasswords});
  await M.migratePartitionLegacyLab(id,{passwords,backupPasswords,backupFile:copy.file,saved:true,confirmed:true});old.close();
  let fenced=false;try{const bad=await M.openPartitionLegacyLab(id);bad.close();}catch(e){fenced=e.name==='VersionError';}
  const lab=P.partitionedVaultLab(id,{layout:'school-v2-migrated'}),school=S.createSchoolSession(await lab.openScope({scope:'school',password:passwords.school}));
  try{
   await school.load();const l=await school.addLesson('c','2025-10-01',null,'',{slot:1,time:'09:00'});await school.setMark('p',l.id,{value:'5'});
   const latest=await lab.prepareRecoveryCopy({passwords,backupPasswords}),recovered=await M.restorePartitionLegacyCopyLab('webkit-atomic-rollback',{file:latest.file,backupPasswords,confirmed:true});
   const raw=await new Promise((resolve,reject)=>{const q=indexedDB.open(M.partitionMigrationNameLab(id),11);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
   const names=Array.from(raw.objectStoreNames).sort();raw.close();
   return {fenced,grade:(await lab.snapshot({passwords})).marks[0].value,rollback:recovered.verified,names,private:!latest.file.includes('Synthetic pupil')};
  }finally{school.close();}
 });assert.deepEqual(migrated,{fenced:true,grade:'5',rollback:true,names:['coach','school','state','workspace'],private:true});
 console.log('WEBKIT ATOMIC MIGRATION PASS: native schema upgrade, old-client version fence, encrypted journal write and independent legacy rollback.');


 }finally{await writableContext.close();await page.bringToFront();}
 const schemaVault=await page.evaluate(async()=>{
  const V=await import('/tools/prototypes/local-vault.mjs'),A=await import('/tools/prototypes/vault-schema-adapter.mjs'),D=await import('./js/db.js'),B=await import('./js/backup.js'),password='synthetic-schema-webkit',data=Object.fromEntries(Object.keys(D.SCHEMA).map(n=>[n,[]]));
  data.classes=[{id:'c',name:'Synthetic class',gradeLevel:7}];data.students=[{id:'p',classId:'c',fullName:'Synthetic pupil',number:1,normGroup:'girls'}];data.lessons=[{id:'l',classId:'c',date:'2026-11-24',slot:1,time:'09:00'}];data.marks=[{id:'m',studentId:'p',lessonId:'l',value:'4',source:'manual'}];
  const db=await V.openVaultLab('teachapp-vault-lab-schema-webkit');try{await A.stageSchemaVault(db,{backup:{app:'teachapp',version:B.BACKUP_VERSION,data},password});const a=A.schemaVaultAdapter(db,{password});const before=await a.transaction('marks','readonly',s=>s.marks.index('lessonId_studentId').get(['l','p']));await a.transaction('marks','readwrite',s=>s.marks.put({...before,value:'5'}));const after=await a.snapshot();return {before:before.value,after:after.marks[0].value,private: (await V.exportVaultLab(db,{scope:'workspace',password})).includes('Synthetic pupil')};}finally{db.close();}
 });assert.deepEqual(schemaVault,{before:'4',after:'5',private:false});
 console.log('WEBKIT FULL SCHEMA VAULT PASS: validated synthetic school snapshot, compound index, atomic encrypted update.');
 const atomicVault=await page.evaluate(async()=>{
  const V=await import('/tools/prototypes/local-vault.mjs'),A=await import('/tools/prototypes/vault-schema-adapter.mjs'),D=await import('./js/db.js'),B=await import('./js/backup.js');
  const password='synthetic-webkit-atomic',data=Object.fromEntries(Object.keys(D.SCHEMA).map(n=>[n,[]]));data.meta=[{id:'fixture',value:1}];
  const db=await V.openVaultLab('teachapp-vault-lab-webkit-atomic');let adapter;
  try{
   await A.stageSchemaVault(db,{backup:{app:'teachapp',version:B.BACKUP_VERSION,data},password});
   adapter=A.schemaVaultAdapter(db,{password});
   const before=await V.readVaultLab(db,{scope:'workspace',password}),errors=[];
   for(const ignored of [false,true]){
    try{
     await adapter.transaction(['meta','classes'],'readwrite',async stores=>{
      await stores.meta.put({id:'new',value:2});
      await stores.classes.put({id:'c',name:'Synthetic class',gradeLevel:7});
      const request=stores.meta.add({id:'fixture',value:3});
      if(!ignored)try{await request;}catch{}
     });
     errors.push('unexpected success');
    }catch(e){errors.push(e.name);}
   }
   const after=await V.readVaultLab(db,{scope:'workspace',password});
   await adapter.transaction(['meta','classes'],'readwrite',async stores=>{
    await stores.meta.put({id:'new',value:2});await stores.classes.put({id:'c',name:'Synthetic class',gradeLevel:7});
   });
   const committed=await V.readVaultLab(db,{scope:'workspace',password});
   return {errors,unchangedRevision:before.revision===after.revision,unchangedData:JSON.stringify(before.data)===JSON.stringify(after.data),newRevision:committed.revision!==before.revision,records:[committed.data.meta.length,committed.data.classes.length]};
  }finally{adapter?.close();db.close();}
 });
 assert.deepEqual(atomicVault,{errors:['ConstraintError','ConstraintError'],unchangedRevision:true,unchangedData:true,newRevision:true,records:[2,1]});
 console.log('WEBKIT VAULT ATOMICITY PASS: caught and ignored request failures preserve encrypted revision and both stores; valid commit succeeds.');


 const keyContext=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block'});
 try{
  const url=origin+'/vault-session-smoke.html';
  await keyContext.route(url,route=>route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<!doctype html><title>Vault key session LAB</title>'}));
  const tab=await keyContext.newPage();await tab.goto(url);await tab.bringToFront();
  const keyTest=await tab.evaluate(async()=>{
   const {openVaultLab,stageVaultLab,openVaultReadSessionLab}=await import('/tools/prototypes/local-vault.mjs');
   const {vaultSessionLifecycleLab}=await import('/tools/prototypes/vault-session-lifecycle-lab.mjs');
   const db=await openVaultLab('teachapp-vault-lab-webkit-key'),password='synthetic-webkit-key-session';
   let lifecycle;
   try{
    await stageVaultLab(db,{scope:'school',password,data:{students:[{id:'p',name:'Synthetic pupil'}]}});
    lifecycle=vaultSessionLifecycleLab({openScopeSession:options=>openVaultReadSessionLab(db,options)});
    await lifecycle.unlock('school',password);
    const before=(await lifecycle.read('school')).data.students[0].id;
    const pending=lifecycle.read('school').then(()=>false,e=>/заблокирован/.test(e.message));
    window.dispatchEvent(new Event('pagehide'));
    const invalidated=await pending,locked=!lifecycle.isUnlocked('school');
    await lifecycle.unlock('school',password);
    const after=(await lifecycle.read('school')).data.students[0].id;
    return {before,after,locked,invalidated};
   }finally{lifecycle?.dispose();db.close();}
  });assert.deepEqual(keyTest,{before:'p',after:'p',locked:true,invalidated:true});
  console.log('WEBKIT VAULT KEY SESSION PASS: native WebCrypto key, pagehide event, pending read blocked, explicit reopen.');
 }finally{await keyContext.close();}

 const vaultUiContext=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block'});
 try{
  const tab=await vaultUiContext.newPage(),errors=[];tab.on('pageerror',e=>errors.push(e.message));
  await tab.goto(origin+'/tools/prototypes/vault-ui/index.html?id=webkit-ui');await tab.bringToFront();
  if(await tab.evaluate(()=>typeof navigator.locks?.request==='function'&&typeof BroadcastChannel==='function')){
   await tab.getByRole('button',{name:'Создать демо-набор'}).click();
   await tab.getByText('Демо-набор активен. Откройте нужную область.').waitFor();
   const school=tab.locator('[data-scope=school]'),coach=tab.locator('[data-scope=coach]');
   await school.getByLabel('Пароль').fill('incorrect-demo');
   await school.getByRole('button',{name:'Открыть',exact:true}).click();
   await school.getByText('Введите указанный демо-пароль.').waitFor();
   assert.equal(await school.locator('.result').textContent(),'');
   await school.getByLabel('Пароль').fill('teachapp-school-demo');
   await school.getByRole('button',{name:'Открыть',exact:true}).click();
   await school.locator('.result').filter({hasText:'Записей: 1'}).waitFor();
   assert.equal(await school.getByLabel('Пароль').inputValue(),'');
   assert.equal(await coach.locator('.state').textContent(),'Заблокировано');
   await tab.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
   assert.equal(await school.locator('.result').textContent(),'');
   assert.equal(await school.locator('.state').textContent(),'Заблокировано');
   await tab.reload();await tab.getByText('Демо-набор активен. Откройте нужную область.').waitFor();
   assert.equal(await school.locator('.result').textContent(),'');
   await school.getByLabel('Пароль').fill('teachapp-school-demo');
   await school.getByRole('button',{name:'Открыть',exact:true}).click();
   await school.locator('.result').filter({hasText:'Записей: 1'}).waitFor();
   // A second real tab sends only the lock control message, never fixture data.
   const sender=await vaultUiContext.newPage();
   try{
    await sender.goto(origin+'/tools/prototypes/vault-ui/index.html?id=webkit-ui');
    await tab.bringToFront();await tab.waitForFunction(()=>document.visibilityState==='visible');
    if(await school.getByRole('button',{name:'Открыть',exact:true}).isEnabled()){
     await school.getByLabel('Пароль').fill('teachapp-school-demo');await school.getByRole('button',{name:'Открыть',exact:true}).click();
    }
    await school.locator('.result').filter({hasText:'Записей: 1'}).waitFor();
    await sender.evaluate(()=>{window.labLockSender=new BroadcastChannel('teachapp-vault-lock-lab-webkit-ui');window.labLockSender.postMessage({kind:'lock-all',version:1});});
    await tab.getByText('Получена блокировка всех вкладок демо-набора.').waitFor();
    assert.equal(await school.locator('.result').textContent(),'');
   }finally{await sender.close();}
   await tab.bringToFront();await tab.waitForFunction(()=>document.visibilityState==='visible');
   await school.getByLabel('Пароль').fill('teachapp-school-demo');
   await school.getByRole('button',{name:'Открыть',exact:true}).click();
   await school.locator('.result').filter({hasText:'Записей: 1'}).waitFor();
   await tab.getByRole('button',{name:'Заблокировать все вкладки',exact:true}).click();
   assert.equal(await school.locator('.result').textContent(),'');
   assert.ok(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   console.log('WEBKIT VAULT UI LAB PASS: synthetic setup, scoped unlock, wrong demo password, pagehide, reload, manual lock and mobile layout.');
  }else{
   await tab.getByText(/Неверный ID набора или Web Locks недоступен|Межвкладочная блокировка LAB недоступна/).waitFor();
   assert.equal(await tab.locator('#scopes').isVisible(),false);
   console.log('WEBKIT VAULT UI LAB: Web Locks unavailable, fail-closed confirmed.');
  }
  assert.deepEqual(errors,[]);
 }finally{await vaultUiContext.close();}



 const writableUiContext=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block'});
 try{
  const tab=await writableUiContext.newPage(),errors=[];tab.on('pageerror',e=>errors.push(e.message));
  const url=origin+'/tools/prototypes/vault-ui/writable.html?id=webkit';
  await tab.goto(url);await tab.bringToFront();
  if(await tab.evaluate(()=>typeof navigator.locks?.request==='function'&&typeof BroadcastChannel==='function')){
   await tab.getByRole('button',{name:'Создать синтетический журнал'}).click();
   await tab.getByText('Журнал активен. Разблокируйте сеанс.').waitFor();
   await tab.getByLabel('Демо-пароль',{exact:true}).fill('incorrect-demo');await tab.getByRole('button',{name:'Разблокировать'}).click();
   await tab.getByText('Введите указанный демо-пароль.').waitFor();assert.equal(await tab.locator('#record').textContent(),'');
   const unlock=async()=>{await tab.getByLabel('Демо-пароль',{exact:true}).fill('teachapp-writable-demo');await tab.getByRole('button',{name:'Разблокировать'}).click();};
   await unlock();await tab.getByText('Демо-оценка: 4 · Ревизия: 1').waitFor();
   await tab.getByLabel('Демо-оценка',{exact:true}).selectOption('5');await tab.getByRole('button',{name:'Сохранить оценку'}).click();
   await tab.getByText('Демо-оценка: 5 · Ревизия: 2').waitFor();
   // An independent cooperative writer changes the encrypted grade before the UI saves.
   await tab.evaluate(async()=>{const {vaultRouterLab,routedDataAccessLab}=await import('/tools/prototypes/vault-router-lab.mjs'),J=await import('/js/journal-commands.js');const r=vaultRouterLab('ui-write-webkit'),a=routedDataAccessLab(r,{expectedGeneration:2,password:'teachapp-writable-demo'});try{const [m,p,l]=await Promise.all([a.get('marks','demo-mark'),a.get('students','demo-pupil'),a.get('lessons','demo-lesson')]);await J.writeJournalPaste(a,p.classId,[{studentId:p.id,studentName:p.fullName,lessonId:l.id,date:l.date,slot:l.slot,time:l.time,value:'3',expectedMark:J.journalMarkSnapshot(m),expectedLesson:J.journalLessonSnapshot(l)}],true,{replace:true,requireLessonSnapshot:true});}finally{a.close();}});
   await tab.getByLabel('Демо-оценка',{exact:true}).selectOption('2');await tab.getByRole('button',{name:'Сохранить оценку'}).click();await tab.getByText('Журнал заблокирован.',{exact:true}).waitFor();
   assert.equal(await tab.locator('#record').textContent(),'');assert.equal(await tab.locator('#grade').inputValue(),'');
   await unlock();await tab.getByText('Демо-оценка: 3 · Ревизия: 3').waitFor();
   await tab.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
   assert.equal(await tab.locator('#record').textContent(),'');assert.equal(await tab.locator('#grade').inputValue(),'');
   await tab.reload();await tab.getByText('Журнал активен. Разблокируйте сеанс.').waitFor();await unlock();await tab.getByText('Демо-оценка: 3 · Ревизия: 3').waitFor();
   await tab.getByRole('button',{name:'Заблокировать',exact:true}).click();assert.equal(await tab.locator('#record').textContent(),'');
   assert.ok(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   console.log('WEBKIT WRITABLE UI LAB PASS: encrypted grade edit, stale write rejection, screen clearing, reload and mobile layout.');
  }else{await tab.getByText('Web Locks или BroadcastChannel недоступны. Журнал закрыт.').waitFor();assert.equal(await tab.locator('#session').isVisible(),false);}
  assert.deepEqual(errors,[]);
 }finally{await writableUiContext.close();await page.bringToFront();}


 const partitionUiContext=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block',acceptDownloads:true});
 try{
  const tab=await partitionUiContext.newPage(),errors=[];tab.on('pageerror',e=>errors.push(e.message));
  const url=origin+'/tools/prototypes/vault-ui/partitioned.html?id=webkit';
  await tab.goto(url);await tab.bringToFront();
  if(await tab.evaluate(()=>typeof BroadcastChannel==='function')){
   await tab.getByRole('button',{name:'Подготовить демо-копию'}).click();
   await tab.getByText('Сохраните файл отдельно, затем выберите сохранённую копию.').waitFor({timeout:60000});
   const [download]=await Promise.all([tab.waitForEvent('download'),tab.getByRole('link',{name:'Скачать демо-копию'}).click()]);
   const bytes=await readFile(await download.path());assert.doesNotMatch(bytes.toString('utf8'),/Демо-ученик/);
   await tab.locator('#copy').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')});await tab.locator('#confirm').check();
   await tab.getByRole('button',{name:'Проверить файл и перенести'}).click();await tab.getByText('Перенос не подтверждён. Исходник не заменяется при ошибке.').waitFor();
   assert.equal(await tab.locator('#scopes').isVisible(),false);
   await tab.locator('#copy').setInputFiles({name:'teachapp-demo-recovery.json',mimeType:'application/json',buffer:bytes});
   await tab.getByRole('button',{name:'Проверить файл и перенести'}).click();await tab.getByText('Перенос завершён. Откройте нужную область.').waitFor({timeout:60000});
   const row=scope=>tab.locator('[data-scope="'+scope+'"]'),open=async(scope,password)=>{await row(scope).getByLabel('Демо-пароль',{exact:true}).fill(password);await row(scope).getByRole('button',{name:'Открыть',exact:true}).click();};
   await open('school','incorrect-demo');await tab.getByText('Введите указанный демо-пароль.').waitFor();
   await open('school','teachapp-school-demo');await row('school').getByText('Демо-оценка: 4').waitFor();
   await open('coach','teachapp-coach-demo');await row('coach').locator('.result').filter({hasText:'Демо-команда'}).waitFor();
   await open('workspace','teachapp-owner-demo');await row('workspace').getByText('Демо-событие · Запланировано').waitFor();
   await row('school').getByLabel('Демо-оценка',{exact:true}).selectOption('5');await row('school').getByRole('button',{name:'Сохранить оценку'}).click();await row('school').getByText('Демо-оценка: 5').waitFor();
   await row('coach').getByRole('button',{name:'Изменить демо-команду'}).click();await row('coach').getByText('Демо-команда 2',{exact:true}).waitFor();
   await row('workspace').getByRole('button',{name:'Изменить статус события'}).click();await row('workspace').getByText('Демо-событие · Выполнено').waitFor();
   await row('school').getByRole('button',{name:'Заблокировать',exact:true}).click();assert.equal(await row('school').locator('.result').textContent(),'');assert.equal(await row('coach').locator('.result').textContent(),'Демо-команда 2');
   await tab.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
   for(const scope of ['school','coach','workspace'])assert.equal(await row(scope).locator('.result').textContent(),'');
   await tab.reload();await tab.getByText('Перенос завершён. Откройте нужную область.').waitFor();
   await open('school','teachapp-school-demo');await row('school').getByText('Демо-оценка: 5').waitFor();
   const sender=await partitionUiContext.newPage();try{
    await sender.goto(url);await tab.bringToFront();await tab.waitForFunction(()=>document.visibilityState==='visible');
    if(await row('school').getByRole('button',{name:'Открыть',exact:true}).isVisible())await open('school','teachapp-school-demo');
    await row('school').getByText('Демо-оценка: 5').waitFor();
    await sender.evaluate(()=>{window.partitionSender=new BroadcastChannel('teachapp-vault-partition-lock-lab-school-v2-migrated-ui-part-webkit');window.partitionSender.postMessage({kind:'lock-all',version:1});});
    await row('school').locator('.state').filter({hasText:'Заблокировано'}).waitFor();assert.equal(await row('school').locator('.result').textContent(),'');
   }finally{await sender.close();}
   assert.ok(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   console.log('WEBKIT PARTITION UI PASS: actual saved file, invalid copy rejected, migrated school/coach/owner writes, independent lock, reload and cross-tab revoke.');
  }else{await tab.getByText('Межвкладочная блокировка недоступна. Доступ закрыт.').waitFor();assert.equal(await tab.locator('#scopes').isVisible(),false);}
  assert.deepEqual(errors,[]);
 }finally{await partitionUiContext.close();await page.bringToFront();}

 // A separate same-origin context with two actual tabs, no application boot
 // or service worker; all records and keys below are synthetic.
 const routingContext=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block'});
 try{
  const fixtureUrl=origin+'/vault-routing-smoke.html';
  await routingContext.route(fixtureUrl,route=>route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<!doctype html><title>Vault routing LAB smoke</title>'}));
  const a=await routingContext.newPage(),b=await routingContext.newPage();
  await Promise.all([a.goto(fixtureUrl),b.goto(fixtureUrl)]);
  const supported=await a.evaluate(()=>typeof navigator.locks?.request==='function');
  if(!supported){
   assert.equal(await a.evaluate(async()=>{const {vaultRouterLab}=await import('/tools/prototypes/vault-router-lab.mjs');try{vaultRouterLab('webkit-tabs');return false;}catch(e){return /Web Locks/.test(e.message);}}),true);
   console.log('WEBKIT VAULT ROUTER: Web Locks unavailable; verified fail-closed, cross-tab test not supported.');
  }else{
   const init=async()=>{const {vaultRouterLab}=await import('/tools/prototypes/vault-router-lab.mjs');window.labRouter=vaultRouterLab('webkit-tabs');};
   await Promise.all([a.evaluate(init),b.evaluate(init)]);
   const password='synthetic-webkit-router-password',lock='teachapp-vault-routing-lab-webkit-tabs';
   await a.evaluate(async password=>{await labRouter.initialize();await labRouter.put('meta',{id:'fixture',value:1});await labRouter.stage({password});},password);
   await a.evaluate(lock=>{window.holding=navigator.locks.request(lock,{mode:'exclusive'},()=>new Promise(resolve=>{window.releaseRoutingLock=resolve;}));},lock);
   await a.waitForFunction(()=>typeof window.releaseRoutingLock==='function');
   await a.evaluate(password=>{window.activation=labRouter.activate({password}).then(s=>({generation:s.generation}),e=>({error:e.message}));},password);
   await a.waitForFunction(async lock=>(await navigator.locks.query()).pending.filter(x=>x.name===lock).length===1,lock);
   await b.evaluate(password=>{window.queuedWrite=labRouter.put('meta',{id:'fixture',value:2},{password}).then(()=>({ok:true}),e=>({error:e.message}));},password);
   await a.waitForFunction(async lock=>(await navigator.locks.query()).pending.filter(x=>x.name===lock).length===2,lock);
   await a.evaluate(()=>window.releaseRoutingLock());
   assert.deepEqual(await a.evaluate(()=>window.activation),{generation:2});
   assert.deepEqual(await b.evaluate(()=>window.queuedWrite),{ok:true});
   assert.equal(await b.evaluate(async password=>(await labRouter.snapshot({password})).meta[0].value,password),2);
   const original=await a.evaluate(async()=>{const {openPlainSchemaLab,readPlainSchemaLab}=await import('/tools/prototypes/vault-migration-rehearsal.mjs');const db=await openPlainSchemaLab('teachapp-plain-lab-source-webkit-tabs');try{return (await readPlainSchemaLab(db)).meta[0].value;}finally{db.close();}});
   assert.equal(original,1);
   assert.equal(await b.evaluate(async()=>{try{await labRouter.snapshot({password:'incorrect-webkit-key'});return false;}catch(e){return /неверный пароль/.test(e.message);}}),true);
   await b.evaluate(password=>labRouter.rollback({password}),password);
   assert.equal(await a.evaluate(async()=>(await labRouter.snapshot()).meta[0].value),2);
   console.log('WEBKIT VAULT ROUTER PASS: real two-tab Web Locks, queued encrypted write, no plaintext fallback, explicit rollback.');
  }
 }finally{await routingContext.close();}


 const fixture=await page.evaluate(async()=>{
  const S=await import('./js/store.js'),M=await import('./js/model.js');
  const cls=await S.addClass('7А'),p=await S.addStudent(cls.id,'Тестовый ученик',1,'girls');
  const l=await S.addLesson(cls.id,M.todayIso());
  await S.setMark(p.id,l.id,{value:'5'});
  return {classId:cls.id,studentId:p.id,lessonId:l.id};
 });
 await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller),{},{timeout:45000});
 for(const label of ['Классы','Главная']){
  await page.locator('.workspace-nav [aria-label="'+label+'"]').click();
  await page.locator('.screen').waitFor();
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  assert.ok(overflow<=3,label+' viewport overflow: '+overflow);
 }
 // Teacher preparation and all-class period review on a real mobile viewport.
 await page.getByRole('button',{name:'Подготовить следующий урок',exact:true}).click();
 await page.getByRole('heading',{name:'Подготовка к уроку',exact:true}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'preparation overflow');
 await page.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('button',{name:'Закрыть',exact:true}).click();
 await page.getByRole('button',{name:'Закрытие периода',exact:true}).click();
 await page.locator('.period-class-summary').waitFor();assert.equal(await page.locator('.period-class-summary').count(),1);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'period overview overflow');
 await page.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('button',{name:'Закрыть',exact:true}).click();
 // KTP checkpoint, replacement and independent copy in the real mobile UI.
 const ktpId=await page.evaluate(async()=>{const S=await import('./js/store.js'),H=await import('./js/ktp-history.js');const k=await S.addKtp({name:'Синтетическое КТП',classIds:[]});await S.appendKtpTopics(k.id,[{name:'Бег'},{name:'Прыжок'}]);await H.saveKtpVersion(k.id,'Первая редакция');await S.replaceKtpTopics(k.id,[{name:'Новая тема'}]);await (await import('./js/screens/ktp.js')).openKtpHistory(k.id);return k.id;});
 await page.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('heading',{name:'История версий КТП',exact:true}).waitFor();
 await page.waitForFunction(()=>[...document.querySelectorAll(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button')].filter(n=>n.textContent==='Создать новый КТП из версии').length===2);
 assert.equal(await page.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('button',{name:'Создать новый КТП из версии',exact:true}).count(),2);
 const firstVersion=page.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) .coach-card').filter({has:page.getByRole('heading',{name:'Первая редакция',exact:true})});
 await firstVersion.locator('summary').click();
 await firstVersion.getByText('Удалено: Бег',{exact:true}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'KTP history overflow');
 await firstVersion.getByRole('button',{name:'Создать новый КТП из версии',exact:true}).click();
 await page.locator('.dialog-backdrop.show .dialog input[type=text]').fill('Восстановленная редакция');
 await page.locator('.dialog-backdrop.show .dialog').getByRole('button',{name:'Сохранить',exact:true}).click();
 await page.locator('.dialog-backdrop.show .dialog').getByRole('heading',{name:'Создать независимую копию?',exact:true}).waitFor();
 await page.locator('.dialog-backdrop.show .dialog').getByRole('button',{name:'Создать',exact:true}).click();
 await page.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('heading',{name:'Восстановленная редакция',exact:true}).waitFor();
 const restoredKtp=await page.evaluate(async id=>{const S=await import('./js/store.js');const copy=S.state.ktp.find(k=>k.name==='Восстановленная редакция');return {source:S.topicsOfKtp(id).map(t=>t.name),copy:S.topicsOfKtp(copy.id).map(t=>({name:t.name,confirmed:t.activitiesConfirmed})),classes:copy.classIds};},ktpId);
 assert.deepEqual(restoredKtp,{source:['Новая тема'],copy:[{name:'Бег',confirmed:false},{name:'Прыжок',confirmed:false}],classes:[]});
 await page.evaluate(async()=>{const ui=await import('./js/ui.js');if(ui.coachWorkspaceId()&&!ui.isSheetOpen())ui.closeCoachWorkspace();else ui.closeSheet();});
 console.log('WEBKIT KTP HISTORY PASS: actual history sheet, comparison, confirmed independent copy, original untouched, unreviewed load tags, mobile viewport.');
 // All four 5.3 school tools through real controls.
 const schoolFixture=await page.evaluate(async f=>{
  const S=await import('./js/store.js'),M=await import('./js/model.js'),P=await import('./js/teacher-portfolio.js'),d=M.todayIso();
  const student=S.state.students.find(s=>s.id===f.studentId),r=await P.saveSchoolCompetition({name:'Синтетическая олимпиада',eventType:'olympiad',stage:'school',date:d,time:'',venue:'',status:'completed',note:'',participants:[{studentId:student.lineageId||student.id,className:'',status:'participated',result:'10 баллов',place:1}]});
  await (await import('./js/screens/teacher-portfolio.js')).openSchoolCompetitions();return {id:r.id,date:d};
 },fixture);
 const shown=page.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))'),dialog=page.locator('.dialog-backdrop.show .dialog');
 await shown.getByRole('heading',{name:'Олимпиады и школьные мероприятия',exact:true}).waitFor();
 await shown.getByRole('button',{name:'Подготовить следующий этап',exact:true}).click();
 await shown.getByRole('heading',{name:'Следующий этап · Муниципальный',exact:true}).waitFor();
 await shown.getByRole('checkbox').check();
 // Reproduce the update notification while a long form is open; do not force-click through it.
 await page.evaluate(()=>{if(!document.querySelector('.update-banner')){const b=document.createElement('div');b.className='update-banner';b.dataset.testBanner='yes';b.textContent='Доступна новая версия TeachApp';document.body.append(b);}});
 assert.equal(await page.locator('.update-banner').first().evaluate(n=>getComputedStyle(n).visibility),'hidden');
 await shown.getByLabel('Срок заявки',{exact:true}).fill(schoolFixture.date);
 await shown.getByRole('button',{name:'Создать следующий этап',exact:true}).click();
 await dialog.getByRole('button',{name:'Создать',exact:true}).click();
 await shown.getByText('Предыдущий этап: Школьный',{exact:true}).waitFor();
 await page.evaluate(()=>document.querySelector('.update-banner[data-test-banner]')?.remove());
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'olympiad overflow');
 await page.evaluate(async f=>{const S=await import('./js/store.js');(await import('./js/screens/health.js')).openLessonRestrictions(S.state.lessons.find(l=>l.id===f.lessonId));},fixture);
 await shown.getByRole('button',{name:'Альтернативные задания урока',exact:true}).click();
 await shown.getByRole('heading',{name:'Альтернативные задания урока',exact:true}).waitFor();
 await shown.getByRole('button',{name:'Подобрать задание',exact:true}).click();
 await shown.getByRole('button',{name:'Своё теоретическое задание',exact:true}).click();
 await shown.getByLabel('Задание',{exact:true}).fill('Синтетическое теоретическое задание');
 await shown.getByRole('button',{name:'Сохранить задание',exact:true}).click();
 await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
 await shown.getByText('Сохранённое задание · Запланировано',{exact:true}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'alternatives overflow');
 await page.evaluate(async()=>{const S=await import('./js/store.js');await S.saveNorm({name:'Синтетический прыжок',activityId:'standing',unit:'см',direction:'max',scale:[100,120,140,160,180]});await (await import('./js/screens/school-tools.js')).openNormAssignments();});
 await shown.getByRole('button',{name:'+ Назначить норматив',exact:true}).click();
 await shown.getByRole('heading',{name:'Назначить норматив классу',exact:true}).waitFor().catch(async e=>{throw Error('Norm form: '+JSON.stringify({errors,sheet:await shown.textContent()})+' '+e.message);});
 await shown.getByLabel('Кому назначено',{exact:true}).selectOption('selected');
 await shown.getByRole('checkbox').check();
 await shown.getByLabel('Минимум результатов по критерию',{exact:true}).fill('2');
 await shown.getByRole('button',{name:'Сохранить назначение',exact:true}).click();
 await shown.getByText(/минимум 2 · выбранные ученики: 1/).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'assignment overflow');
 await page.evaluate(async()=>{await (await import('./js/screens/library.js')).openCircuitBuilder();});
 await shown.getByRole('heading',{name:'Конструктор круговой тренировки',exact:true}).waitFor();
 await shown.getByRole('button',{name:'Сохранить станцию в библиотеку',exact:true}).first().click();
 await dialog.locator('input[type=text]').fill('Синтетическая станция');
 await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
 await shown.locator('select[aria-label="Библиотека станций"] option').filter({hasText:'Синтетическая станция'}).waitFor({state:'attached'});
 await shown.getByLabel('Библиотека станций',{exact:true}).selectOption({label:'Синтетическая станция'});
 await shown.getByRole('button',{name:'Добавить станцию из библиотеки',exact:true}).click();
 await shown.getByRole('heading',{name:'Станция 3',exact:true}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'station overflow');
 const schoolRecords=await page.evaluate(async()=>{const W=await import('./js/workbench.js');return {events:(await W.listWork('schoolCompetition')).length,alternatives:(await W.listWork('lessonAlternative')).length,assignments:(await W.listWork('normAssignment')).map(a=>a.minAttempts),stations:(await W.listWork('stationTemplate')).length};});
 assert.deepEqual(schoolRecords,{events:2,alternatives:1,assignments:[2],stations:1});
 await page.evaluate(async()=>{const ui=await import('./js/ui.js');if(ui.coachWorkspaceId()&&!ui.isSheetOpen())ui.closeCoachWorkspace();else ui.closeSheet();});
 console.log('WEBKIT SCHOOL NEXT PASS: linked olympiad and deadline, persisted lesson task, targeted norm criteria and saved/reused station, no viewport overflow.');
 // Actual mobile live clock, persistence, pause/resume and private player-time view.
 const timedId=await page.evaluate(async()=>{const C=await import('./js/coach.js'),M=await import('./js/model.js'),team=await C.saveTeam({name:'Тест времени'}),players=[];for(let i=0;i<7;i++)players.push(await C.savePlayer({teamId:team.id,name:'Спортсменка '+i,number:i,position:'universal'}));const ids=players.map(p=>p.id),d=await C.startDetailedMatch({teamId:team.id,date:M.todayIso(),teamName:team.name,opponent:'Гости',competition:'',venue:'',roster:ids,ourPlayers:players,awayPlayers:[],lineup:ids.slice(0,6),awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',ourSide:'right',liveTiming:true});(await import('./js/screens/match-protocol.js')).openDetailedMatch(d,()=>{},async()=>{});return d.id;});
 assert.equal(await shown.locator('.vp-board-score .vp-score-side').first().evaluate(n=>n.classList.contains('theirs')),true);
 await shown.getByRole('button',{name:'Пауза времени',exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelector('.court-time-panel [data-court-time]')?.textContent==='0:01'||Number(document.querySelector('.court-time-panel [data-court-time]')?.textContent.split(':').at(-1))>=2);
 await shown.getByRole('button',{name:'Тайм-аут Тест времени',exact:true}).click();
 const coachTimeout=page.getByRole('dialog',{name:'Тайм-аут',exact:true}),endTimeout=coachTimeout.getByRole('button',{name:'Закончить тайм-аут',exact:true});
 await coachTimeout.locator('[data-timeout-remaining]').waitFor();assert.equal(await shown.locator('.vp-points .vp-ours').isDisabled(),true);
 assert.equal(await shown.locator('.vp-live').evaluate(n=>n.inert),true);
 assert.ok(await coachTimeout.evaluate(n=>{const r=n.getBoundingClientRect();return Math.abs(r.width-innerWidth)<2&&Math.abs(r.height-innerHeight)<2;}),'coach timeout must cover the viewport');
 assert.ok(await endTimeout.evaluate(n=>n.getBoundingClientRect().bottom<=innerHeight+1),'early end button below viewport');
 await page.keyboard.press('Escape');assert.equal(await coachTimeout.isVisible(),true);
 await page.keyboard.press('Tab');assert.equal(await endTimeout.evaluate(n=>n===document.activeElement),true);
 const beforeClock=await shown.locator('.court-time-panel [data-court-time]').first().textContent(),beforeTimeout=await coachTimeout.locator('[data-timeout-remaining]').textContent();
 await page.waitForFunction(previous=>{const shown=document.querySelector('.vp-timeout-screen [data-timeout-remaining]')?.textContent;return !!shown&&shown!==previous;},beforeTimeout,{timeout:6000});
 assert.equal(await shown.locator('.court-time-panel [data-court-time]').first().textContent(),beforeClock);
 await endTimeout.click();await coachTimeout.waitFor({state:'detached'});
 assert.equal(await shown.locator('.vp-live').evaluate(n=>n.inert),false);
 await page.waitForFunction(()=>{const button=document.querySelector('.vp-live button[data-timeout-side="ours"]');
  return button?.getAttribute('aria-label')==='Тайм-аут Тест времени'&&button===document.activeElement;
 },null,{timeout:3000});
 await shown.getByRole('button',{name:'Пауза времени',exact:true}).waitFor();
 await shown.getByRole('button',{name:'Пауза времени',exact:true}).click();await shown.getByRole('button',{name:'Возобновить время',exact:true}).waitFor();
 await shown.getByRole('button',{name:'Статистика',exact:true}).click();await shown.getByRole('heading',{name:'Игровое время',exact:true}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'court time overflow');
 const persistedClock=await page.evaluate(async id=>{const C=await import('./js/coach.js'),V=await import('./js/match-protocol.js'),d=(await C.loadCoach()).coachLive.find(x=>x.id===id),t=V.courtTime(V.replayDetailed(d));return {running:t.running,measured:t.measured,elapsed:t.elapsedMs,events:d.events.map(e=>e.type),players:Object.keys(t.players.ours).length};},timedId);
 assert.equal(persistedClock.running,false);assert.equal(persistedClock.measured,true);assert.ok(persistedClock.elapsed>=1000);assert.equal(persistedClock.players,6);assert.deepEqual(persistedClock.events,['timeout','timeoutEnd','clock']);
 await page.evaluate(async id=>{const C=await import('./js/coach.js'),d=(await C.loadCoach()).coachLive.find(x=>x.id===id);(await import('./js/screens/match-protocol.js')).openDetailedMatch(d,()=>{},async()=>{});},timedId);
 await shown.getByRole('button',{name:'Возобновить время',exact:true}).waitFor();assert.equal(await shown.locator('.court-time-panel [data-court-time]').first().textContent(),(await page.evaluate(async id=>{const C=await import('./js/coach.js'),V=await import('./js/match-protocol.js'),T=await import('./js/court-time.js');return T.courtTimeLabel(V.courtTime(V.replayDetailed((await C.loadCoach()).coachLive.find(x=>x.id===id))).elapsedMs);},timedId)));
 await page.evaluate(async()=>{const ui=await import('./js/ui.js');if(ui.coachWorkspaceId()&&!ui.isSheetOpen())ui.closeCoachWorkspace();else ui.closeSheet();});
 console.log('WEBKIT COURT TIME PASS: live tick, timeout pause, explicit resume, persisted exact clock and six players, reopen and mobile stats.');
 // Isolated rehearsal: no real coach records or public publishing, even when offline.
 const rehearsalContext=await browser.newContext({...devices['iPhone 13'],viewport:{width:402,height:874},locale:'ru-RU',serviceWorkers:'allow'});
 try{
  const rp=await rehearsalContext.newPage(),requests=[];
  rp.on('request',req=>{if(!req.url().startsWith(origin+'/'))requests.push(req.url());});
  await rp.goto(origin+'/index.html');await rp.locator('.workspace-nav').waitFor();
  const before=await rp.evaluate(async()=>JSON.stringify(await (await import('./js/coach.js')).loadCoach()));
  const open=()=>rp.evaluate(async()=>{(await import('./js/screens/match-protocol.js')).openRehearsal();});
  await open();await rp.getByRole('button',{name:'Быстрый тест · до 5 очков',exact:true}).click();
  await rp.locator('.vp-board-points').waitFor();
  assert.match(await rp.locator('.match-live-label').textContent(),/ТЕСТ/);
  assert.equal(await rp.locator('.vp-mini-player').count(),12);
  assert.equal(await rp.locator('.vp-live-studio .vp-tabs button').count(),4);
  await rp.getByRole('button',{name:'Эфир',exact:true}).click();await rp.locator('.vp-broadcast-intro').waitFor();
  assert.equal(await rp.locator('.vp-board-points').count(),0);assert.match(await rp.locator('.vp-broadcast-intro').textContent(),/Тестовый матч/);
  await rp.getByRole('button',{name:'Матч',exact:true}).click();await rp.locator('.vp-board-points').waitFor();
  assert.ok(await rp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+3));
  await rehearsalContext.setOffline(true);
  await rp.locator('.vp-points .vp-ours').click();await rp.locator('[data-reason="tip"]').click();await rp.locator('.vp-author-grid [data-player]').first().click();await rp.locator('[data-assist-player="test-a-2"]').click();await rp.locator('[data-ending="clean"]').click();await rp.getByRole('button',{name:'Начислить очко',exact:true}).click();
  await rp.waitForFunction(()=>document.querySelector('.vp-score-side.ours strong')?.textContent==='1');
  // iPhone 17 geometry and genuine WebKit touch hit-testing of long capture dialogs.
  await rp.locator('.vp-points .vp-ours').tap();await rp.locator('[data-reason="ace"]').tap();
  await rp.locator('[data-ending="error"]').tap();
  const assertCaptureBounds=async()=>{
   await rp.waitForTimeout(220);
   const v=await rp.evaluate(()=>{
    const modal=document.querySelector('.cs-capture-dialog'),head=modal?.querySelector('.cs-capture-header'),body=modal?.querySelector('.cs-capture-content'),footer=modal?.querySelector('.cs-capture-footer');
    if(!head||!body||!footer)return {ok:false,missing:true};
    const h=head.getBoundingClientRect(),c=body.getBoundingClientRect(),f=footer.getBoundingClientRect(),buttons=[...footer.querySelectorAll('button')];
    const hit=buttons.every(n=>{const b=n.getBoundingClientRect();return b.height>=43&&b.top>=0&&b.bottom<=innerHeight+1&&n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));});
    return {ok:h.top>=-1&&h.bottom<=c.top+1&&c.bottom<=f.top+1&&f.bottom<=innerHeight+1&&hit,height:innerHeight,footer:f.bottom,hit};
   });assert.ok(v.ok,'WebKit mobile capture bounds '+JSON.stringify(v));
  };
  await assertCaptureBounds();await rp.setViewportSize({width:320,height:568});await assertCaptureBounds();
  await rp.setViewportSize({width:874,height:402});await assertCaptureBounds();
  await rp.setViewportSize({width:402,height:874});await assertCaptureBounds();
  await rp.getByRole('button',{name:'Отмена',exact:true}).tap();await rp.locator('.cs-capture-dialog').waitFor({state:'detached'});
  assert.equal(await rp.locator('.vp-score-side.ours strong').textContent(),'1');
  assert.match(await rp.locator('[data-live-save-status]').textContent(),/Сохранено/);
  assert.equal(await rp.evaluate(()=>JSON.parse(localStorage.getItem('teachapp.live.rehearsal.v1')).events[0].assist),'test-a-2');
  await rp.getByRole('button',{name:'Статистика',exact:true}).click();
  await rp.getByRole('heading',{name:'Результативные связки (ассисты)',exact:true}).waitFor();
  assert.match(await rp.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').textContent(),/Отмеченные ассисты: 1 из 1/);
  assert.match(await rp.locator('.vp-live-overview').textContent(),/Детализация 1\/1/);
  await rp.getByRole('heading',{name:/Фактический порядок P1–P6/}).waitFor();
  await rp.getByRole('heading',{name:'Серии набранных и потерянных очков',exact:true}).waitFor();
  await rp.getByRole('button',{name:'Матч',exact:true}).click();
  await rehearsalContext.setOffline(false);
  await rp.reload();await rp.locator('.workspace-nav').waitFor();
  await rp.locator('.vp-board-points').waitFor(); // same-tab automatic recovery
  await rp.waitForFunction(()=>document.querySelector('.vp-score-side.ours strong')?.textContent==='1');
  assert.equal(await rp.evaluate(()=>JSON.parse(localStorage.getItem('teachapp.live.rehearsal.v1')).events[0].assist),'test-a-2');
  await rp.locator('.vp-undo').click();await rp.waitForFunction(()=>document.querySelector('.vp-score-side.ours strong')?.textContent==='0');
  assert.equal(await rp.evaluate(async()=>JSON.stringify(await (await import('./js/coach.js')).loadCoach())),before);
  assert.equal(await rp.evaluate(()=>JSON.parse(localStorage.getItem('teachapp.live.rehearsal.v1')).events.length),0);
  // Rehearsal resumed outside the coach workspace: the actual fallback sheet
  // must still expose the bench entry point to touch, not just keep it in DOM.
  assert.equal(await rp.locator('.sheet.show.sheet-match .vp-bench-open').count(),1);
  const bench=rp.getByRole('button',{name:'Замены / либеро',exact:true});
  await bench.waitFor({state:'visible'});
  assert.ok((await bench.boundingBox())?.height>=44,'fallback bench tap target');
  await bench.tap();await rp.locator('[data-sub-out="test-a-1"]').click();
  await rp.locator('[data-sub-in="test-a-7"]').click();await rp.getByRole('button',{name:'Подтвердить замену',exact:true}).click();await rp.waitForFunction(()=>JSON.parse(localStorage.getItem('teachapp.live.rehearsal.v1')).events[0]?.in==='test-a-7');
  await rp.locator('.vp-bench-open').click();await rp.locator('[data-sub-out="test-a-7"]').click();await rp.locator('[data-sub-in="test-a-1"]').click();await rp.getByRole('button',{name:'Подтвердить замену',exact:true}).click();
  await rp.waitForFunction(()=>JSON.parse(localStorage.getItem('teachapp.live.rehearsal.v1')).events.length===2);
  await rp.locator('.vp-bench-open').click();await rp.locator('[data-libero-action="test-a-9"][data-libero-for="test-a-5"]').click();
  await rp.waitForFunction(()=>JSON.parse(localStorage.getItem('teachapp.live.rehearsal.v1')).events.length===3);
  await rp.getByRole('button',{name:'Быстрый',exact:true}).click();
  await rp.locator('.vp-points .vp-ours').click();await rp.waitForFunction(()=>document.querySelector('.vp-score-side.ours strong')?.textContent==='1');
  await rp.locator('.vp-bench-open').click();await rp.locator('[data-libero-action="return"]').click();
  await rp.waitForFunction(()=>JSON.parse(localStorage.getItem('teachapp.live.rehearsal.v1')).events.length===5);
  await rp.getByRole('button',{name:'События',exact:true}).click();await rp.locator('[data-event-index="3"] button').click();
  await rp.getByText('Исправить команду, получившую очко',{exact:true}).click();
  await rp.getByRole('button',{name:/Предпросмотр: очко/}).click();
  await rp.getByRole('button',{name:'Подтвердить исправление счёта',exact:true}).click();
  await rp.waitForFunction(()=>document.querySelector('.vp-score-side.theirs strong')?.textContent==='1');
  assert.equal(await rp.evaluate(()=>JSON.parse(localStorage.getItem('teachapp.live.rehearsal.v1')).events.length),5);
  assert.equal(await rp.evaluate(async()=>JSON.stringify(await (await import('./js/coach.js')).loadCoach())),before);
  assert.deepEqual(requests,[]);
  console.log('WEBKIT LIVE CONTROLS PASS: paired substitute and return, libero entry/return, historical score correction, no real records.');
  // Use real IndexedDB in the isolated test browser. A concurrent writer must not
  // be overwritten by the old screen. Recovery reopens the latest persisted score.
  await rp.evaluate(async()=>{const ui=await import('./js/ui.js');if(ui.coachWorkspaceId()&&!ui.isSheetOpen())ui.closeCoachWorkspace();else ui.closeSheet();});
  await rp.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').waitFor({state:'hidden'});
  const liveId=await rp.evaluate(async()=>{
   const C=await import('./js/coach.js'),V=await import('./js/screens/match-protocol.js'),M=await import('./js/model.js'),team=await C.saveTeam({name:'Synthetic recovery'}),players=[];
   for(let i=0;i<6;i++)players.push(await C.savePlayer({teamId:team.id,name:'Synthetic '+i,number:i+1,position:'universal'}));
   const roster=players.map(p=>p.id),d=await C.startDetailedMatch({teamId:team.id,date:M.todayIso(),teamName:team.name,opponent:'Synthetic opponent',roster,ourPlayers:players,awayPlayers:[],lineup:roster,awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours'});
   V.openDetailedMatch(d,()=>{},async()=>{});return d.id;
  });
  await rp.getByRole('button',{name:'Быстрый',exact:true}).click();
  await rp.evaluate(()=>{const b=document.querySelector('.vp-points .vp-ours');b.click();b.click();});
  await rp.waitForFunction(()=>document.querySelector('.vp-score-side.ours strong')?.textContent==='1');
  assert.equal(await rp.evaluate(async id=>(await (await import('./js/coach.js')).readLiveMatch(id)).events.length,liveId),1);
  await rp.evaluate(async id=>{const C=await import('./js/coach.js'),d=await C.readLiveMatch(id);await C.changeLiveMatch(id,d.revision,{type:'rally',side:'ours',kind:'point'});},liveId);
  await rp.waitForTimeout(400);await rp.locator('.vp-points .vp-ours').click();
  await rp.getByText(/Запись не подтверждена; ввод остановлен/).waitFor();
  assert.equal(await rp.locator('.vp-points .vp-ours').isDisabled(),true);
  await rp.getByRole('button',{name:'Восстановить сохранённый черновик',exact:true}).click();
  await rp.waitForFunction(()=>document.querySelector('.vp-score-side.ours strong')?.textContent==='2');
  assert.equal(await rp.evaluate(async id=>(await (await import('./js/coach.js')).readLiveMatch(id)).events.length,liveId),2);
  await rp.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await rehearsalContext.setOffline(true);await rp.reload();
  await rp.waitForFunction(()=>document.querySelector('.vp-score-side.ours strong')?.textContent==='2');
  assert.match(await rp.locator('[data-live-network]').textContent(),/Нет сети/);
  await rehearsalContext.setOffline(false);
  await rp.evaluate(async()=>{await (await import('./js/privacy-shield.js')).changeScreenLock({next:'384729'});});
  await rp.reload();await rp.locator('.privacy-cover').waitFor();await rp.locator('.workspace-nav').waitFor({state:'attached'});
  assert.equal(await rp.locator('#app').evaluate(el=>el.inert),true);
  assert.equal(await rp.locator('.vp-board-points').count(),0);
  await rp.getByLabel('PIN или пароль разблокировки').fill('384729');await rp.getByRole('button',{name:'Разблокировать',exact:true}).click();
  await rp.waitForFunction(()=>document.querySelector('.vp-score-side.ours strong')?.textContent==='2');
  assert.deepEqual(requests,[]);
 }finally{await rehearsalContext.close();}
 console.log('WEBKIT LIVE REHEARSAL PASS: offline score, automatic reload, undo, untouched coach data, real draft duplicate guard, stale revision recovery and locked startup.');

 const vpFixture=await page.evaluate(async rows=>{const C=await import('./js/coach.js'),V=await import('./js/volleypoint-import.js'),U=await import('./js/screens/volleypoint-import.js');const report=V.parseVolleyRows(rows),team=await C.saveTeam({name:'История VolleyPoint'}),mapping={};for(const p of report.teams[0].players){const r=await C.savePlayer({teamId:team.id,name:p.name,number:p.number,position:'universal'});mapping[p.number]=r.id;}const input={...V.buildVolleyImport(report,0,mapping),teamId:team.id};delete input.imported.timing;input.opponent='Старое имя соперника';const m=await C.saveVolleyImport(input),view=C.teamView(await C.loadCoach(),team.id);U.openImportedReport(m,view,()=>U.openVolleyImport(team,view,async()=>{},{matchId:m.id}));return {teamId:team.id,matchId:m.id,playerId:mapping[1]};},timingRows);
 await shown.getByRole('heading',{name:'Игровое время по PDF',exact:true}).waitFor();await shown.getByRole('button',{name:'Дополнить из исходного PDF',exact:true}).click();
 await shown.getByLabel('PDF VolleyPoint',{exact:true}).setInputFiles({name:'synthetic-volley.pdf',mimeType:'application/pdf',buffer:timingPdf()});
 const timingPreview=shown.locator('[aria-label="Предварительный расчёт времени"]');await timingPreview.waitFor();await shown.getByRole('button',{name:'Дополнить существующий матч',exact:true}).waitFor();
 assert.match(await timingPreview.textContent(),/7:00/);assert.match(await timingPreview.textContent(),/0:00–4:00/);
 await shown.getByLabel('Подтверждаю прежние сопоставления и дополнение матча',{exact:true}).check();await shown.getByRole('button',{name:'Дополнить существующий матч',exact:true}).click();
 await page.waitForFunction(async f=>{const C=await import('./js/coach.js'),matches=(await C.loadCoach()).coachMatches.filter(m=>m.teamId===f.teamId);return matches.length===1&&matches[0].id===f.matchId&&!!matches[0].imported.timing;},vpFixture);
 await page.evaluate(async f=>{const C=await import('./js/coach.js'),S=await import('./js/screens/coach.js');S.openCoachSearchResult(await C.loadCoach(),{kind:'player',teamId:f.teamId,id:f.playerId},async()=>{});},vpFixture);
 await shown.getByRole('group',{name:'Профиль игрока',exact:true}).getByRole('button',{name:'Матчи',exact:true}).click();
 await shown.getByRole('heading',{name:'VolleyPoint · восстановлено по PDF',exact:true}).waitFor();
 const profilePeriod=shown.locator('.player-profile details').filter({has:page.getByText('Период статистики',{exact:true})});
 await profilePeriod.locator('summary').click();
 const profileDates=profilePeriod.locator('input[type=date]');
 assert.equal(await profileDates.count(),2);
 await profilePeriod.getByRole('button',{name:'Весь архив',exact:true}).click();
 assert.deepEqual(await profileDates.evaluateAll(inputs=>inputs.map(input=>input.value)),['','']);
 assert.match(await shown.textContent(),/По длительности партий: 7:00/);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'historical time overflow');
 await page.evaluate(async()=>{const ui=await import('./js/ui.js');if(ui.coachWorkspaceId()&&!ui.isSheetOpen())ui.closeCoachWorkspace();else ui.closeSheet();});
 console.log('WEBKIT VOLLEYPOINT TIME PASS: actual synthetic PDF upload, timing preview, re-import same ID with preserved record, historical player profile and mobile layout.');
 await page.evaluate(async f=>{const C=await import('./js/coach.js'),A=await import('./js/screens/teach-ai.js'),data=await C.loadCoach(),view=C.teamView(data,f.teamId);A.openTeachAIHub(view);},vpFixture);
 await shown.getByRole('heading',{name:'TeachAI · Анализ матчей',exact:true}).waitFor();
 await shown.getByRole('button',{name:'Сравнение матчей',exact:true}).click();await shown.getByRole('heading',{name:'TeachAI · Сравнение матчей',exact:true}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'TeachAI comparison overflow');await shown.getByRole('button',{name:'Назад',exact:true}).click();
 await shown.getByRole('button',{name:'Тактическая разведка',exact:true}).click();await shown.getByRole('heading',{name:'TeachAI · Тактическая разведка',exact:true}).waitFor();assert.match(await shown.textContent(),/Подготовка к следующей игре/);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'TeachAI scouting overflow');await shown.getByRole('button',{name:'Назад',exact:true}).click();if(!await shown.locator('.cs-v5-ai-history').evaluate(n=>n.open))await shown.locator('.cs-v5-ai-history > summary').click();await shown.getByLabel('Источник',{exact:true}).selectOption('volleypoint');
 await shown.locator('.teach-ai button').filter({hasText:'Старое имя соперника'}).click();await shown.locator('.teach-ai-score').waitFor();
 assert.match(await shown.textContent(),/VolleyPoint PDF/);assert.match(await shown.textContent(),/Известные причины/);
 await shown.getByLabel('Партия',{exact:true}).selectOption('1');await shown.getByLabel('Вопрос по матчу',{exact:true}).fill('Что показали замены?');await shown.getByRole('button',{name:'Спросить',exact:true}).click();
 assert.match(await shown.locator('.teach-ai-answer').textContent(),/контекст недоступен/);
 await shown.getByLabel('Игрок для индивидуального вопроса',{exact:true}).selectOption(vpFixture.playerId);assert.match(await shown.locator('.teach-ai-answer').textContent(),/Индивидуальный разбор/);
 await shown.getByLabel('Вопрос по матчу',{exact:true}).fill('Расскажи о погоде');await shown.getByRole('button',{name:'Спросить',exact:true}).click();assert.match(await shown.locator('.teach-ai-answer').textContent(),/вне доступного анализа/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'TeachAI viewport overflow');
 await page.evaluate(async()=>{const ui=await import('./js/ui.js');if(ui.coachWorkspaceId()&&!ui.isSheetOpen())ui.closeCoachWorkspace();else ui.closeSheet();});
 console.log('WEBKIT TEACHAI PASS: persisted VolleyPoint source, party filter, grounded questions, individual player, unsupported question, mobile layout.');
 // Real mobile lineup screen using a persisted imported match and a completed
 // detailed synthetic match. No real names/data in the fixture.
 const lineupFixture=await page.evaluate(async f=>{
  const C=await import('./js/coach.js'),V=await import('./js/match-protocol.js'),D=await import('./js/db.js'),M=await import('./js/model.js');
  const data=await C.loadCoach(),team=data.coachTeams.find(t=>t.id===f.teamId),players=data.coachPlayers.filter(p=>p.teamId===team.id),ordered=[players.find(p=>p.id===f.playerId),...players.filter(p=>p.id!==f.playerId)].slice(0,6).map(p=>p.id);
  let d=await C.startDetailedMatch({teamId:team.id,date:M.todayIso(),teamName:team.name,opponent:'Синтетический LIVE',competition:'',venue:'',roster:players.map(p=>p.id),ourPlayers:players,awayPlayers:[],lineup:ordered,awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours'});
  const start=Date.parse(d.startedAt),add=(e,t)=>{d=V.detailEvent(d,e,new Date(start+t*1000).toISOString());d.revision++;};add({type:'clock',running:true},0);
  for(let i=1;i<=15;i++)add({type:'rally',side:'ours',kind:'kill',player:ordered[0]},i*60);
  add({type:'next',lineup:ordered,awayLineup:[],serve:'ours'},1000);add({type:'clock',running:true},1000);
  for(let i=1;i<=15;i++)add({type:'rally',side:'ours',kind:'point'},1000+i*60);
  await D.put('coachLive',d);const m=await C.finishLiveMatch(d.id,d.revision),view=C.teamView(await C.loadCoach(),team.id);
  (await import('./js/screens/lineup-analysis.js')).openLineupAnalysis(view,{initial:{from:'',to:''}});
  return {matchId:m.id,playerId:f.playerId,teamId:team.id};
 },vpFixture);
 await shown.getByRole('heading',{name:'Аналитика игровых составов',exact:true}).waitFor();
 assert.match(await shown.textContent(),/LIVE-розыгрыши: 30/);
 assert.match(await shown.textContent(),/Совместное время LIVE: 30:00/);
 await shown.getByLabel('Источник составов',{exact:true}).selectOption('imported');assert.match(await shown.textContent(),/LIVE-розыгрыши: 0/);
 await shown.getByLabel('Вид состава',{exact:true}).selectOption('orderedStarts');assert.match(await shown.textContent(),/P1/);assert.match(await shown.textContent(),/Выиграно партий/);
 await shown.getByLabel('Вид состава',{exact:true}).selectOption('pairs');await shown.getByLabel('Игрок в составе',{exact:true}).selectOption(lineupFixture.playerId);
 assert.match(await shown.textContent(),/На подаче \(break-point\): нет данных/);assert.match(await shown.textContent(),/Длительность подтверждённых полных партий PDF: 7:00/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'lineup analysis overflow');
 await page.evaluate(async f=>{const C=await import('./js/coach.js'),S=await import('./js/screens/coach.js');S.openCoachSearchResult(await C.loadCoach(),{kind:'player',teamId:f.teamId,id:f.playerId},async()=>{});},lineupFixture);
 await shown.getByRole('group',{name:'Профиль игрока',exact:true}).getByRole('button',{name:'Матчи',exact:true}).click();
 await shown.getByRole('heading',{name:'Результативность за 10 минут LIVE',exact:true}).waitFor();assert.match(await shown.textContent(),/Отмеченные личные очки за 10 минут: 5/);
 await page.evaluate(async()=>{const ui=await import('./js/ui.js');if(ui.coachWorkspaceId()&&!ui.isSheetOpen())ui.closeCoachWorkspace();else ui.closeSheet();});
 console.log('WEBKIT LINEUP ANALYSIS PASS: actual persisted LIVE and VolleyPoint, measured joint time, source and player filters, starting positions and player points per 10 minutes.');
 await page.evaluate(async f=>{const C=await import('./js/coach.js'),A=await import('./js/screens/teach-ai.js'),view=C.teamView(await C.loadCoach(),f.teamId);A.openTeachAI(view.matches.find(m=>m.id===f.matchId),view);},lineupFixture);
 await shown.locator('.teach-ai-score').waitFor();assert.equal(await shown.locator('.teach-ai-score').textContent(),'2:0');assert.match(await shown.textContent(),/Известные причины: 15\/30/);
 await shown.getByLabel('Партия',{exact:true}).selectOption('2');assert.equal(await shown.locator('.teach-ai-score').textContent(),'1:0');assert.match(await shown.textContent(),/Известные причины: 0\/15/);
 await shown.getByLabel('Вопрос по матчу',{exact:true}).fill('Эффективность атаки');await shown.getByRole('button',{name:'Спросить',exact:true}).click();assert.match(await shown.locator('.teach-ai-answer').textContent(),/нет достаточной полной выборки/);
 assert.equal(await shown.getByText('Тестовый контур языковой модели',{exact:true}).count(),0);
 await page.evaluate(async()=>{const ui=await import('./js/ui.js');if(ui.coachWorkspaceId()&&!ui.isSheetOpen())ui.closeCoachWorkspace();else ui.closeSheet();});
 console.log('WEBKIT TEACHAI LIVE PASS: actual completed match, whole/party coverage, no invented PRO or enabled cloud route.');
 // Actual weekly dynamics: two weeks with different effort coverage, plus the
 // persisted match time. The test uses a synthetic training date range.
 const trainingFixture=await page.evaluate(async f=>{
  const C=await import('./js/coach.js'),M=await import('./js/model.js'),U=await import('./js/screens/training-dynamics.js'),today=M.todayIso(),week=M.addDays(today,1-M.weekdayOf(today)),prev=M.addDays(week,-7);
  const training={teamId:f.teamId,time:'12:00',title:'Синтетическая тренировка',minutes:60,exercises:[],roster:[f.playerId],held:true,attendance:{[f.playerId]:'present'}};
  await C.saveTraining({...training,date:prev,effort:{[f.playerId]:{minutes:50,rpe:4}}});
  await C.saveTraining({...training,date:week});
  U.openTrainingDynamics(C.teamView(await C.loadCoach(),f.teamId),{playerId:f.playerId,initial:{from:prev,to:today}});
  return {week,prev};
 },lineupFixture);
 await shown.getByRole('heading',{name:'Недельная динамика подготовки',exact:true}).waitFor();
 assert.match(await shown.textContent(),/sRPE: 200/);assert.match(await shown.textContent(),/Фактические замеры: 0\/1/);
 assert.match(await shown.textContent(),/LIVE 30:00/);
 await shown.getByLabel('Спортсменка для нагрузки',{exact:true}).selectOption('');assert.match(await shown.textContent(),/сумма записей спортсменка × занятие/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'weekly dynamics overflow');
 await page.evaluate(async()=>{const ui=await import('./js/ui.js');if(ui.coachWorkspaceId()&&!ui.isSheetOpen())ui.closeCoachWorkspace();else ui.closeSheet();});
 console.log('WEBKIT TRAINING DYNAMICS PASS: persisted training, missing effort coverage, match exposure, player filter and mobile layout.');
 // Historical PDF video journal is usable without a file for notes; no guessed timestamps.
 await page.evaluate(async f=>{const C=await import('./js/coach.js'),W=await import('./js/workbench.js'),U=await import('./js/screens/video-review.js'),data=await C.loadCoach(),m=data.coachMatches.find(m=>m.id===f.matchId);await W.saveWork({kind:'videoReview',matchId:m.id,anchors:[{index:1,seconds:5},{index:4,seconds:90}],notes:[]});await U.openVideoReview(m,{players:data.coachPlayers.filter(p=>p.teamId===f.teamId)});},vpFixture);
 await shown.getByRole('heading',{name:'Видеоразбор · Старое имя соперника',exact:true}).waitFor();
 const unlinked=shown.locator('[data-review-rally="2"]');assert.match(await unlinked.textContent(),/Без привязки/);assert.equal(await unlinked.getByRole('button',{name:/Без привязки/}).isDisabled(),true);
 assert.match(await shown.locator('[data-review-rally="1"]').textContent(),/0:05/);
 await shown.getByLabel('Только привязанные события',{exact:true}).check();assert.equal(await shown.locator('[data-review-rally]').count(),2);
 await shown.getByLabel('Только привязанные события',{exact:true}).uncheck();
 await shown.locator('[data-review-rally="2"]').getByRole('button',{name:'☆ Добавить в подборку',exact:true}).click();await shown.locator('[data-review-rally="2"]').getByRole('button',{name:'★ Убрать из подборки',exact:true}).waitFor();
 await shown.getByLabel('Только подборка',{exact:true}).check();assert.equal(await shown.locator('[data-review-rally]').count(),1);assert.match(await shown.textContent(),/Без привязки/);
 await shown.getByRole('heading',{name:'Отчёт по видеоразбору',exact:true}).waitFor();
 assert.match(await shown.textContent(),/Розыгрышей: 1 · ручных: 0 · оценочных: 0 · без привязки: 1/);
 assert.equal(await shown.getByRole('checkbox',{name:'Включить имена игроков и приватные заметки',exact:true}).isChecked(),false);
 assert.equal(await shown.getByRole('button',{name:'Сохранить отчёт CSV',exact:true}).isEnabled(),true);
 await shown.getByLabel('Только привязанные события',{exact:true}).check();
 assert.equal(await shown.getByRole('button',{name:'Сохранить отчёт CSV',exact:true}).isDisabled(),true);
 await shown.getByLabel('Только привязанные события',{exact:true}).uncheck();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'historical video review overflow');
 await shown.getByRole('button',{name:'Закрыть',exact:true}).click();
 console.log('WEBKIT HISTORICAL VIDEO PASS: imported journal, manually saved anchors, unlinked seek disabled, favorite and linked filters, local-only UI.');

 await page.evaluate(async()=>{
  const {openTeamSkillMap}=await import('./js/screens/coach-tests.js'),{testPresets}=await import('./js/coach-tests.js'),{todayIso}=await import('./js/model.js');
  const team={id:'synthetic-skill-team',name:'Синтетическая команда'},players=[{id:'p',teamId:team.id,name:'Демо Полное',number:1},{id:'q',teamId:team.id,name:'Демо Малое',number:2},{id:'r',teamId:team.id,name:'Демо Без записи',number:3}];
  const result=(attempts,success)=>({status:'done',attempts,success,errors:attempts-success,target:null,value:null,adapted:false,note:''});
  openTeamSkillMap(team,{players,tests:[{id:'synthetic-skill-test',teamId:team.id,date:todayIso(),definition:testPresets.serve,results:{p:result(15,10),q:result(2,1)}}]});
 });
 await shown.getByRole('heading',{name:'Покрытие наблюдений',exact:true}).waitFor();
 assert.match(await shown.textContent(),/Показано спортсменок: 3 из 3/);
 await shown.getByLabel('Только неполные наблюдения',{exact:true}).check();
 assert.match(await shown.textContent(),/Показано спортсменок: 2 из 3/);
 assert.doesNotMatch(await shown.textContent(),/Демо Полное/);
 assert.match(await shown.textContent(),/Демо Малое/);assert.match(await shown.textContent(),/Демо Без записи/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'skill coverage overflow');
 await shown.getByRole('button',{name:'Закрыть',exact:true}).click();
 console.log('WEBKIT SKILL COVERAGE PASS: synthetic coverage counts, incomplete filter and mobile layout.');



 await page.evaluate(async()=>{(await import('./js/screens/studio.js')).openStudio({scope:'test',template:'result',team:'Демо',opponent:'Гости',score:'2:1'});});
 await page.locator('.studio-editor canvas').waitFor();assert.equal(await page.locator('.studio-editor textarea[aria-label="Текст публикации"]').inputValue(),'Итоговый результат\n\nДемо — Гости\n\n2:1');
 await page.getByRole('button',{name:'Сохранить фирменный стиль',exact:true}).click();
 assert.match(await page.locator('.studio-status').textContent(),/сохранено/);
 await page.getByLabel('Дизайн',{exact:true}).selectOption('arena');await page.getByLabel('Положение фотографии',{exact:true}).selectOption('top');await page.locator('summary').filter({hasText:'Пресеты оформления'}).click();await page.getByRole('textbox',{name:'Название оформления',exact:true}).fill('Арена');await page.getByRole('button',{name:'Сохранить как пресет',exact:true}).click();assert.equal(await page.getByRole('combobox',{name:'Сохранённое оформление',exact:true}).inputValue(),'Арена');await page.getByLabel('Дизайн',{exact:true}).selectOption('editorial');await page.getByRole('button',{name:'Применить оформление',exact:true}).click();assert.equal(await page.getByLabel('Дизайн',{exact:true}).inputValue(),'arena');assert.equal(await page.getByLabel('Положение фотографии',{exact:true}).inputValue(),'top');
 assert.equal(await page.locator('.studio-editor textarea[aria-label="Текст публикации"]').inputValue(),'Итоговый результат\n\nДемо — Гости\n\n2:1');
 await page.getByRole('textbox',{name:'Дата, время и место встречи',exact:true}).fill('12 декабря · зал');assert.match(await page.locator('.studio-kit-summary').textContent(),/8 PNG \+ 2 TXT/);assert.equal(await page.getByRole('button',{name:'Скачать комплект матча ZIP',exact:true}).isEnabled(),true);
 await page.getByLabel('Масштаб фотографии',{exact:true}).fill('150');
 assert.equal(await page.getByLabel('Масштаб фотографии',{exact:true}).inputValue(),'150');
 await page.getByRole('button',{name:'Сохранить фирменный стиль',exact:true}).click();
 assert.equal(await page.evaluate(async()=> (await import('./js/media-studio.js')).readStudioStyle('test').photoZoom),150);
 await page.getByLabel('Положение фотографии',{exact:true}).selectOption('custom');
 await page.getByLabel('Горизонтальное положение фото',{exact:true}).fill('25');await page.getByLabel('Вертикальное положение фото',{exact:true}).fill('75');
 await page.getByRole('button',{name:'Сохранить фирменный стиль',exact:true}).click();
 assert.deepEqual(await page.evaluate(async()=>{const d=(await import('./js/media-studio.js')).readStudioStyle('test');return [d.focus,d.photoX,d.photoY];}),['custom',25,75]);
 await page.getByLabel('Положение фотографии',{exact:true}).selectOption('center');
 assert.equal(await page.getByLabel('Горизонтальное положение фото',{exact:true}).isVisible(),false);
 await page.getByLabel('Положение фотографии',{exact:true}).selectOption('custom');assert.equal(await page.getByLabel('Горизонтальное положение фото',{exact:true}).inputValue(),'25');
 await page.getByRole('button',{name:'+ Текстовый слой',exact:true}).click();
 await page.getByLabel('Текст слоя 1',{exact:true}).fill('Синтетический слой');
 await page.getByLabel('Выравнивание текста слоя 1',{exact:true}).selectOption('center');
 await page.getByLabel('Вертикальное выравнивание слоя 1',{exact:true}).selectOption('bottom');
 await page.locator('.studio-editor fieldset').getByRole('button',{name:'Дублировать слой',exact:true}).first().click();
 assert.equal(await page.getByLabel('Текст слоя 2',{exact:true}).inputValue(),'Синтетический слой');
 assert.equal(await page.getByLabel('Выравнивание текста слоя 2',{exact:true}).inputValue(),'center');
 assert.equal(await page.getByLabel('Вертикальное выравнивание слоя 2',{exact:true}).inputValue(),'bottom');
 assert.equal(await page.getByLabel('X (%) слоя 2',{exact:true}).inputValue(),'13');
 await page.locator('.studio-editor fieldset').getByRole('button',{name:'Удалить слой',exact:true}).last().click();
 await page.getByRole('button',{name:'+ Прямоугольник',exact:true}).click();
 await page.getByLabel('X (%) слоя 2',{exact:true}).fill('20');
 await page.getByLabel('X (%) слоя 2',{exact:true}).press('Tab');
 await page.locator('.studio-editor fieldset').getByRole('button',{name:'Переместить ниже',exact:true}).last().click();
 assert.equal(await page.getByLabel('Текст слоя 2',{exact:true}).inputValue(),'Синтетический слой');
 assert.doesNotMatch(await page.getByLabel('Текст публикации',{exact:true}).inputValue(),/Синтетический слой/);
 await page.locator('.studio-editor fieldset').getByRole('button',{name:'Удалить слой',exact:true}).first().click();
 assert.equal(await page.getByLabel('Текст слоя 1',{exact:true}).inputValue(),'Синтетический слой');
 await page.getByRole('button',{name:'+ Эллипс',exact:true}).click();
 await page.locator('.studio-editor fieldset').getByRole('heading',{name:'2 · Эллипс',exact:true}).waitFor();
 await page.getByLabel('Непрозрачность (%) слоя 2',{exact:true}).fill('40');await page.getByLabel('Непрозрачность (%) слоя 2',{exact:true}).press('Tab');
 assert.equal(await page.getByLabel('Непрозрачность (%) слоя 2',{exact:true}).inputValue(),'40');
 await page.locator('.studio-editor fieldset').getByRole('button',{name:'Удалить слой',exact:true}).last().click();
 const portrait=await page.evaluate(async()=>{const {postMatchMaterials}=await import('./js/public-media-drafts.js');const {paintStudio}=await import('./js/media-studio.js');const card=postMatchMaterials({teamId:'test',date:'2026-01-02',opponent:'Гости',sets:[{ours:25,theirs:18}]},'Дом')[1];const canvas=document.createElement('canvas');paintStudio(canvas,{...card,format:'portrait'});return [canvas.width,canvas.height,card.score];});assert.deepEqual(portrait,[1080,1350,'1:0']);
 const kitFiles=await page.evaluate(async()=>{const m=await import('./js/media-studio.js'),b=await m.studioMatchPackage(document.createElement('canvas'),{team:'Демо',opponent:'Гости',score:'2:1'},['square'],{eventDetails:'Зал',includeText:true});const v=new DataView(await b.arrayBuffer());return v.getUint16(v.byteLength-12,true);});assert.equal(kitFiles,4);
 const studioBatch=await page.evaluate(async()=>{const m=await import('./js/media-studio.js'),b=await m.studioBatch(document.createElement('canvas'),{team:'Демо'},['square','story','wide'],{text:'Демо'});const v=new DataView(await b.arrayBuffer());return {signature:v.getUint32(0,true),count:v.getUint16(v.byteLength-12,true)};});assert.deepEqual(studioBatch,{signature:0x04034b50,count:4});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'studio overflow');await page.locator('.studio-editor').getByRole('button',{name:'Назад',exact:true}).click();
 await page.evaluate(async()=>{await (await import('./js/screens/documents.js')).openDocuments('schoolYearReport');});
 await shown.getByRole('heading',{name:'Генератор документов',exact:true}).waitFor();
 await shown.getByLabel('Добавить сводку по классам',{exact:true}).check();
 await shown.getByLabel('Режим сравнения',{exact:true}).selectOption('elapsed');
 await shown.getByRole('button',{name:'Предпросмотр',exact:true}).click();
 await shown.getByRole('heading',{name:'Сравнение учебных лет',exact:true}).waitFor();
 await shown.getByRole('heading',{name:'По классам',exact:true}).waitFor();assert.match(await shown.textContent(),/Содержит персональные данные/);assert.doesNotMatch(await shown.locator('.document-preview').textContent(),/Тестовый ученик/);
 assert.match(await shown.locator('.document-preview').textContent(),/одинаковый календарный срок/);assert.match(await shown.locator('.document-preview').textContent(),/Дней в срезе/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'year document overflow');
 await page.evaluate(async f=>{const M=await import('./js/model.js'),P=await import('./js/season-plan.js'),date=M.todayIso();await P.saveSeasonPlan({teamId:f.teamId,name:'Синтетический план сезона',from:date,to:M.addDays(date,14),revision:0,phases:[{name:'Техника',kind:'technical',from:date,to:M.addDays(date,7),goal:'PRIVATE PHASE NOTE',sessions:2,minutes:120}]});await (await import('./js/screens/documents.js')).openDocuments('seasonPlanReport');},vpFixture);
 await shown.getByRole('heading',{name:'Генератор документов',exact:true}).waitFor().catch(async e=>{throw Error('Season document form: '+JSON.stringify({errors,sheet:await shown.textContent().catch(()=>null),toast:await page.locator('.toast').textContent().catch(()=>null)})+' '+e.message);});
 await shown.getByLabel('Команда',{exact:true}).selectOption(vpFixture.teamId);
 await shown.getByLabel('План сезона',{exact:true}).selectOption({label:await shown.getByLabel('План сезона',{exact:true}).locator('option').first().textContent()});
 await shown.getByRole('button',{name:'Предпросмотр',exact:true}).click();
 await shown.getByRole('heading',{name:'Недельные циклы',exact:true}).waitFor();await shown.getByRole('heading',{name:'Вне этапов',exact:true}).waitFor();assert.doesNotMatch(await shown.locator('.document-preview').textContent(),/PRIVATE PHASE NOTE/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'season document overflow');
 await page.evaluate(async()=>{const ui=await import('./js/ui.js');if(ui.coachWorkspaceId()&&!ui.isSheetOpen())ui.closeCoachWorkspace();else ui.closeSheet();});
 console.log('WEBKIT DOCUMENTS PASS: actual school-year and season plan selectors, preview, privacy and mobile layout.');
 // Browser-level reminder UI and app-wide dispatch; mock only the operating
 // system notification transport. Real PWA permission UI requires a device.
 await page.evaluate(async()=>{
  const W=await import('./js/workbench.js'),M=await import('./js/model.js'),R=await import('./js/reminder-controller.js');
  const desc=Object.getOwnPropertyDescriptor(window,'Notification'),proto=navigator.serviceWorker,old=Object.getOwnPropertyDescriptor(proto,'getRegistration');
  window.__reminderTest={sent:[],restore(){if(desc)Object.defineProperty(window,'Notification',desc);else delete window.Notification;if(old)Object.defineProperty(proto,'getRegistration',old);else delete proto.getRegistration;}};
  class MockNotification{static permission='granted';static async requestPermission(){return 'granted';}}
  Object.defineProperty(window,'Notification',{configurable:true,value:MockNotification});
  Object.defineProperty(proto,'getRegistration',{configurable:true,value:async()=>({showNotification:async(title,opts)=>window.__reminderTest.sent.push({title,...opts})})});
  R.saveReminderPreferences({enabled:false,sources:['custom']});
  await W.saveWork({kind:'event',name:'PRIVATE TEST EVENT',date:M.todayIso(),time:'00:00',minutes:0,eventType:'task',note:'PRIVATE NOTE',remind:0,done:false});
  await (await import('./js/screens/work-calendar.js')).openWorkCalendar();
 });
 await shown.getByRole('heading',{name:'Рабочий календарь',exact:true}).waitFor();
 await shown.getByRole('button',{name:'Включить / выключить системные напоминания',exact:true}).click();
 await page.waitForFunction(()=>window.__reminderTest.sent.length===1);
 await page.evaluate(async()=>{const ui=await import('./js/ui.js');if(ui.coachWorkspaceId()&&!ui.isSheetOpen())ui.closeCoachWorkspace();else ui.closeSheet();const W=await import('./js/workbench.js'),M=await import('./js/model.js');await W.saveWork({kind:'event',name:'PRIVATE SECOND EVENT',date:M.todayIso(),time:'00:00',minutes:0,eventType:'task',note:'',remind:0,done:false});window.dispatchEvent(new Event('focus'));});
 await page.waitForFunction(()=>window.__reminderTest.sent.length===2);
 assert.doesNotMatch(JSON.stringify(await page.evaluate(()=>window.__reminderTest.sent)),/PRIVATE/);
 await page.evaluate(async()=>{const R=await import('./js/reminder-controller.js');R.saveReminderPreferences({enabled:false,sources:['custom']});window.__reminderTest.restore();delete window.__reminderTest;});
 console.log('WEBKIT REMINDERS PASS: opt-in, generic notification, app-wide foreground after closing calendar; simulated OS transport.');


 // Public viewer uses a synthetic stream; no production Firebase access.
 const fan=await context.newPage();fan.on('pageerror',error=>errors.push(error.message));
 await fan.addInitScript(()=>{window.EventSource=class{constructor(){this.handlers={};window.__fanPush=data=>this.handlers.put?.({type:'put',data:JSON.stringify({path:'/',data})});window.__fanPatch=(path,data)=>this.handlers.put?.({type:'put',data:JSON.stringify({path,data})});window.__fanError=()=>this.onerror?.();window.__fanOpen=()=>this.onopen?.();setTimeout(()=>this.onopen?.(),0);}addEventListener(k,f){this.handlers[k]=f;}close(){}};});
 await fan.goto(origin+'/live/index.html');
 await fan.waitForFunction(()=>typeof window.__fanPush==='function');
 const future={schema:1,team:'Тестовая команда',updatedAt:Date.now(),schedule:[{id:'fixture1',opponent:'Гости',startAt:Date.now()+3600000,competition:'Синтетический кубок'}],archive:[]};
 await fan.evaluate(x=>window.__fanPush(x),future);await fan.locator('.clock').waitFor();
 assert.equal(await fan.locator('[data-tab=overview]').getAttribute('aria-current'),'page');
 // Primary viewers use one canonical origin for anonymous browser identity.
 const voteLink=await fan.getByRole('link',{name:'Проголосовать на основном сайте'}).getAttribute('href');
 assert.equal(voteLink,'https://live.myteachapp.ru/?fixture=fixture1');
 const votes=new Map();let predictionPosts=0,predictionClosed=false;
 await fan.route('https://live.myteachapp.ru/**',async route=>{
  const u=new URL(route.request().url()),req=route.request();
  if(u.pathname==='/api/predictions/fixture1'){
   const device=req.headers()['x-prediction-device'];
   if(req.method()==='POST'){assert.match(device,/^[a-f0-9]{64}$/);assert.deepEqual(req.postDataJSON(),{choice:'ours',token:'synthetic-challenge'});predictionPosts++;if(!votes.has(device))votes.set(device,'ours');}
   const state={counts:[votes.size,0],total:votes.size,closesAt:future.schedule[0].startAt,open:!predictionClosed,selected:predictionClosed?null:votes.get(device)||null,siteKey:predictionClosed?'':'synthetic-site'};
   return route.fulfill({status:200,json:state});
  }
  const response=await route.fetch({url:origin+(u.pathname==='/'?'/live/index.html':u.pathname)});return route.fulfill({response});
 });
 await fan.addInitScript(()=>{if(location.hostname==='live.myteachapp.ru')window.turnstile={render(container,options){if(options.action!=='prediction'||options.cData!=='fixture1')throw Error('wrong challenge scope');setTimeout(()=>options.callback('synthetic-challenge'),0);return 'synthetic-widget';},remove(){}};});
 await fan.goto(voteLink);await fan.waitForFunction(()=>typeof window.__fanPush==='function');await fan.evaluate(x=>window.__fanPush(x),future);
 await fan.getByRole('heading',{name:'Кто победит?'}).waitFor();await fan.waitForFunction(()=>document.querySelector('.prediction-card .fan-choice-status')?.textContent==='Голосов: 0');
 assert.equal(await fan.evaluate(()=>localStorage.getItem('teachapp_prediction_device')),null);
 await fan.locator('.prediction-option').first().click();await fan.getByText('Голосов: 1 · Ваш голос учтён',{exact:true}).waitFor();assert.equal(predictionPosts,1);
 assert.equal(await fan.locator('.prediction-option').first().getAttribute('aria-pressed'),'true');assert.equal(await fan.locator('.prediction-option').first().isDisabled(),true);
 assert.equal(await fan.locator('.prediction-percent').first().textContent(),'100%');assert.ok(await fan.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'prediction viewport overflow');
 await fan.reload();await fan.waitForFunction(()=>typeof window.__fanPush==='function');await fan.evaluate(x=>window.__fanPush(x),future);await fan.getByText('Голосов: 1 · Ваш голос учтён',{exact:true}).waitFor();assert.equal(predictionPosts,1);
 predictionClosed=true;await fan.locator('.prediction-card').getByRole('button',{name:'Обновить',exact:true}).click();await fan.getByText('Голосов: 1 · Голосование закрыто',{exact:true}).waitFor();assert.equal(await fan.locator('.prediction-option').last().isDisabled(),true);
 console.log('WEBKIT PUBLIC PREDICTION PASS: canonical link, first-party identity after click, challenge, aggregate, reload and closure');
 await fan.goto(origin+'/live/index.html');await fan.waitForFunction(()=>typeof window.__fanPush==='function');await fan.evaluate(x=>window.__fanPush(x),future);await fan.locator('.clock').waitFor();
 await fan.evaluate(payload=>{const baseFetch=window.fetch.bind(window);window.__fanMediaReads=0;window.fetch=(input,opts)=>{const u=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.href);if(u.pathname.startsWith('/publicMedia/')){window.__fanMediaReads++;return Promise.resolve(new Response(JSON.stringify(payload),{headers:{'Content-Type':'application/json'}}));}return baseFetch(input,opts);};},{schema:1,news:[{publicId:'n1',type:'announcement',title:'Турнир завтра',body:'Анонс',date:'2026-12-01'}],tournament:{name:'Кубок',system:'league',format:'volleyball',rows:[{name:'Гимназия №26',place:1,group:0,played:1,won:1,draw:0,lost:0,points:3},{name:'Гости',place:2,group:0,played:1,won:0,draw:0,lost:1,points:0}],games:[{round:1,group:0,a:'Гимназия №26',b:'Гости',date:'2026-12-01',time:'13:00',venue:'Зал',status:'finished',score:'3:1'}]}});
 const openViewerMenu=async()=>{
  const menu=fan.locator('#volley26-menu');
  assert.equal(await menu.isVisible(),true,'mobile viewer menu is available');
  assert.equal(await menu.getAttribute('aria-expanded'),'false');
  await menu.click();
  assert.equal(await menu.getAttribute('aria-expanded'),'true');
 };
 await openViewerMenu();
 await fan.locator('[data-tab=tournaments]').click();assert.equal(await fan.locator('[data-tab=tournaments]').getAttribute('aria-current'),'page');await fan.locator('.tournament-public-table').waitFor();assert.equal(await fan.locator('.tournament-public-game').count(),1);await fan.locator('[aria-label="Статус игры"]').selectOption('scheduled');assert.equal(await fan.locator('.tournament-public-game').count(),0);assert.ok(await fan.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'tournament viewport overflow');await fan.setViewportSize({width:320,height:740});assert.ok(await fan.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'320px tournament nav overflow');await fan.setViewportSize({width:390,height:844});await fan.locator('#fan-open-news').click();await fan.locator('.media-news').waitFor();assert.match(await fan.locator('.media-news').textContent(),/Турнир завтра/);assert.ok(await fan.evaluate(()=>window.__fanMediaReads>0),'synthetic public media read');console.log('WEBKIT FAN MEDIA PASS');await openViewerMenu();await fan.locator('[data-tab=overview]').click();
 assert.equal(await fan.locator('.credit a').count(),0);assert.ok((await fan.locator('.credit').textContent()).includes('Дочерний проект TeachApp'));
 await openViewerMenu();await fan.getByRole('navigation',{name:'Разделы портала'}).getByRole('button',{name:'Матчи',exact:true}).click();
 await fan.getByRole('navigation',{name:'Разделы матчей'}).getByRole('button',{name:'Предстоящие',exact:true}).click();
 await fan.locator('.fixture').waitFor();await fan.locator('.fixture').getByText('Синтетический кубок',{exact:true}).waitFor();
 const fixtureHref=await fan.locator('.fixture a').getAttribute('href');assert.equal(new URL(fixtureHref).searchParams.get('fixture'),'fixture1');await fan.goto(fixtureHref);await fan.waitForFunction(()=>typeof window.__fanPush==='function');await fan.evaluate(x=>window.__fanPush(x),future);await fan.locator('.clock').waitFor();await fan.locator('.hero').getByText('Синтетический кубок',{exact:true}).waitFor();await fan.locator('.scoreboard-toggle').click();assert.equal(await fan.locator('.scoreboard-toggle').getAttribute('aria-pressed'),'true');await fan.locator('.match-scoreboard-exit').click();await fan.goto(origin+'/live/index.html');await fan.waitForFunction(()=>typeof window.__fanPush==='function');await fan.evaluate(x=>window.__fanPush(x),future);await fan.locator('.clock').waitFor();
 const live={id:'viewer-live',opponent:'Гости',startedAt:Date.now(),status:'live',set:1,score:{ours:8,theirs:6},setsWon:{ours:0,theirs:0},sets:[],serve:'ours',colors:{ours:'blue',theirs:'red'},events:[],stats:[{side:'ours',number:1,points:5,attack:4,tip:0,ace:1,block:0},{side:'ours',number:2,points:3,attack:0,tip:0,ace:3,block:0}]};
 await fan.evaluate(x=>window.__fanPush(x),{...future,match:live,updatedAt:Date.now()-95000});await fan.getByText('Счёт не обновляется',{exact:true}).waitFor();assert.equal(await fan.locator('.status-pill').textContent(),'ПОСЛЕДНИЙ СЧЁТ');
 await fan.getByRole('button',{name:'Обновить соединение',exact:true}).click();await fan.evaluate(()=>window.__fanOpen());await fan.evaluate(()=>window.__fanPatch('/match/score/ours',99));assert.equal(await fan.locator('[data-score-side=ours]').textContent(),'8');
 await fan.evaluate(x=>window.__fanPush(x),{...future,match:live,updatedAt:Date.now()});await fan.getByText('LIVE',{exact:true}).waitFor();assert.match(await fan.locator('#score-announcement').textContent(),/Партия 1: .* 8, Гости 6/);await fan.getByRole('tab',{name:'Статистика',exact:true}).click();await fan.locator('.fan-stat-sort').selectOption('ace');assert.equal(await fan.locator('.fan-stat-lead').textContent(),'Эйсы: 3 · №2');
 await fan.evaluate(()=>window.__fanError());await fan.getByText('Нет актуальной связи',{exact:true}).waitFor();assert.equal(await fan.locator('.status-pill').textContent(),'ПОСЛЕДНИЙ СЧЁТ');
 await fan.evaluate(x=>{window.__fanOpen();window.__fanPush(x);},{...future,match:live,updatedAt:Date.now()});await fan.getByText('LIVE',{exact:true}).waitFor();assert.equal(await fan.locator('.fan-stat-sort').inputValue(),'ace');
 await fan.evaluate(x=>window.__fanPush(x),future);await fan.locator('.clock').waitFor();
 console.log('WEBKIT VIEWER RECONNECT PASS: stale heartbeat, patch before root ignored, fresh snapshot, player sort and offline status.');
 await fan.locator('#theme').evaluate(button=>button.click());assert.equal(await fan.locator('html').getAttribute('data-theme'),'light');assert.equal(await fan.locator('meta[name=theme-color]').getAttribute('content'),'#f5f2ef');
 assert.ok(await fan.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'public viewport overflow');
 // The redesigned brand is a static SVG. Verify actual motion on the live
 // status indicator, with a positive control before testing both opt-outs.
 const crest=fan.locator('.brand img.brand-mark');
 assert.equal(await crest.count(),1);
 assert.match(await crest.getAttribute('src'),/fan-crest\.svg$/);
 await crest.evaluate(img=>img.decode());
 assert.equal(await fan.locator('#brand-team').textContent(),'VOLLEY26');
 assert.match(await fan.locator('#brand-context').textContent(),/Гимнази[яи] №26|Челябинск/iu);
 assert.equal(await fan.locator('#footer-team').textContent(),'Гимназия №26');
 assert.equal(await fan.locator('footer a[href*="github.com"]').count(),0);
 assert.ok((await fan.locator('footer').textContent()).includes('Дочерний проект TeachApp'));
 assert.ok(await fan.locator('#connection').evaluate(n=>parseFloat(getComputedStyle(n).fontSize)>=14));
 await fan.emulateMedia({reducedMotion:'no-preference'});
 assert.equal(await fan.locator('html').getAttribute('data-motion'),'full');
 const pulseLive={...live,events:[{set:1,score:'7:6',side:'theirs',kind:'point',actor:'theirs'},{set:1,score:'8:6',side:'ours',kind:'tip',actor:'ours',number:8}]};
 await fan.evaluate(x=>window.__fanPush(x),{...future,match:pulseLive,updatedAt:Date.now()});
 const liveStatus=fan.locator('.status-pill.live');
 await liveStatus.waitFor();
 const indicatorAnimation=()=>liveStatus.evaluate(n=>getComputedStyle(n,'::before').animationName);
 assert.equal(await indicatorAnimation(),'on-air');
 await fan.getByRole('tab',{name:'Ход матча',exact:true}).click();
 await fan.locator('.rally-slider').waitFor();
 assert.equal(await fan.locator('.rally-score').textContent(),'8:6');
 await fan.locator('.rally-slider').press('ArrowLeft');
 assert.equal(await fan.locator('.rally-score').textContent(),'7:6');
 await fan.evaluate(x=>window.__fanPush(x),{...future,match:{...pulseLive,score:{ours:9,theirs:6},events:[...pulseLive.events,{set:1,score:'9:6',side:'ours',kind:'point',actor:'ours'}]},updatedAt:Date.now()});
 await fan.waitForFunction(()=>document.querySelector('[data-score-side=ours]')?.textContent==='9');
 assert.equal(await fan.locator('.rally-score').textContent(),'7:6');
 await fan.locator('.rally-latest').click();
 assert.equal(await fan.locator('.rally-score').textContent(),'9:6');
 const highlights=[{kind:'ace',label:'Эйс!'},{kind:'block',label:'Блок!'},{kind:'kill',cleanAttack:true,label:'Атака в чистое поле!'}];
 let highlightMatch={...pulseLive,score:{ours:9,theirs:6},events:[...pulseLive.events,{set:1,score:'9:6',side:'ours',kind:'point',actor:'ours'}]};
 const banner=fan.locator('.fan-rally-banner');
 for(const {label,...event} of highlights){
  const score=highlightMatch.score.ours+1;highlightMatch={...highlightMatch,score:{ours:score,theirs:6},events:[...highlightMatch.events,{set:1,score:score+':6',side:'ours',actor:'ours',...event}]};
  await fan.evaluate(x=>window.__fanPush(x),{...future,match:highlightMatch,updatedAt:Date.now()});
  await banner.getByText(label,{exact:true}).waitFor();assert.equal(await banner.count(),1);
  assert.equal(await banner.locator('.rally-fx-score').textContent(),score+':6');
  assert.equal(await banner.getAttribute('data-rally'),event.kind==='kill'?'attack':event.kind);
  assert.equal(await banner.evaluate(n=>getComputedStyle(n).animationName),'rally-curtain');
  assert.ok(await banner.evaluate(n=>{const r=n.getBoundingClientRect();return Math.abs(r.width-innerWidth)<2&&Math.abs(r.height-innerHeight)<2&&getComputedStyle(n).pointerEvents==='none';}));
 }
 await fan.emulateMedia({reducedMotion:'reduce'});
 assert.equal(await banner.evaluate(n=>getComputedStyle(n).animationName),'none');
 assert.ok(await banner.evaluate(n=>n.getBoundingClientRect().height<innerHeight/2));
 await fan.emulateMedia({reducedMotion:'no-preference'});
 await banner.waitFor({state:'detached',timeout:4500});
 await fan.evaluate(x=>window.__fanPush(x),{...future,match:highlightMatch,updatedAt:Date.now()});
 assert.equal(await banner.count(),0);
 console.log('WEBKIT RALLY HIGHLIGHTS PASS: fullscreen ace, block, clean attack; compact with reduced motion, timeout and no duplicate');
 // The backdated timeout must still have started after the synthetic match.
 const timeoutMatch={...highlightMatch,startedAt:Date.now()-60000};
 const beginPublicTimeout=async(age=0)=>{
  const startedAt=Date.now()-age,timeout={side:'theirs',startedAt,deadline:startedAt+30000,remaining:1,ownStreak:5};
  await fan.evaluate(x=>window.__fanPush(x),{...future,match:{...timeoutMatch,timeout},updatedAt:Date.now()});
 };
 const viewerTimeout=fan.locator('.fan-timeout'),countdownTimeout=viewerTimeout.getByRole('timer');
 await beginPublicTimeout();await viewerTimeout.getByRole('heading',{name:'Тайм-аут',exact:true}).waitFor();
 assert.equal(await viewerTimeout.locator('p').textContent(),'Гости');
 assert.match(await fan.locator('.fan-commentary[data-kind=timeout]').textContent(),/Гости.*1 тайм-аут.*5 очков/);
 assert.equal(await viewerTimeout.evaluate(n=>getComputedStyle(n).animationName),'fan-timeout-reveal');
 await fan.waitForFunction(()=>/^0:(2[0-9])$/.test(document.querySelector('.fan-timeout-clock')?.textContent||''));
 assert.match(await countdownTimeout.textContent(),/^0:2[0-9]$/);
 await fan.evaluate(x=>window.__fanPush(x),{...future,match:timeoutMatch,updatedAt:Date.now()});
 await viewerTimeout.waitFor({state:'detached'});
 assert.equal(await fan.locator('.fan-commentary[data-kind=timeout]').count(),0);
 await fan.emulateMedia({reducedMotion:'reduce'});await beginPublicTimeout(27500);
 await viewerTimeout.waitFor();assert.equal(await viewerTimeout.evaluate(n=>getComputedStyle(n).animationName),'none');
 await viewerTimeout.waitFor({state:'detached',timeout:4500});await fan.emulateMedia({reducedMotion:'no-preference'});
 console.log('WEBKIT VIEWER TIMEOUT PASS: synchronized countdown, team-first commentary, early end, natural expiry, reduced motion');

 await fan.locator('#fan-motion').evaluate(button=>button.click());await fan.locator('#fan-motion').evaluate(button=>button.click());
 assert.equal(await fan.locator('html').getAttribute('data-motion'),'off');
 assert.equal(await indicatorAnimation(),'none');
 await fan.locator('#fan-motion').evaluate(button=>button.click());
 assert.equal(await fan.locator('html').getAttribute('data-motion'),'full');
 assert.equal(await indicatorAnimation(),'on-air');
 await fan.emulateMedia({reducedMotion:'reduce'});
 assert.equal(await indicatorAnimation(),'none');
 await fan.locator('#fan-motion').evaluate(button=>button.click());await fan.locator('#fan-motion').evaluate(button=>button.click());
 assert.equal(await fan.locator('html').getAttribute('data-motion'),'off');
 await fan.evaluate(x=>window.__fanPush(x),future);await fan.locator('.clock').waitFor();
 console.log('WEBKIT MATCH CENTRE PASS: SVG brand, live animation positive control, both motion opt-outs, historical rally selection and live score update.');
 assert.equal(await fan.locator('#brand-team').textContent(),'VOLLEY26');
 const archive=[0,1,2].map(i=>({id:'result_'+i,opponent:'Тест '+i,startedAt:Date.now()-i*86400000,setsWon:i===2?{ours:0,theirs:2}:{ours:2,theirs:0},sets:i===2?[{ours:19,theirs:25},{ours:22,theirs:25}]:[{ours:25,theirs:18},{ours:25,theirs:20}]}));
 await fan.evaluate(x=>window.__fanPush(x),{...future,schedule:[],archive});
 await fan.locator('.record-streak').waitFor();assert.match(await fan.locator('.record-streak').textContent(),/2 подряд/);
 assert.equal(await fan.locator('.record-streak .flame').evaluate(n=>getComputedStyle(n).animationName),'none');
 await openViewerMenu();await fan.locator('#portal-nav [data-tab=matches]').click();await fan.locator('#portal [data-tab=results]').click();await fan.getByRole('heading',{name:'Центр сезона',exact:true}).waitFor();assert.ok(await fan.getByRole('table',{name:'Сравнение загруженных сезонов'}).isVisible());await fan.locator('[data-filter=loss]').click();assert.equal(await fan.locator('.result-card').count(),1);
 await fan.locator('[data-filter=win]').click();assert.equal(await fan.locator('.result-card .trophy').count(),2);
 await fan.locator('.archive-search').fill('Тест 1');assert.equal(await fan.locator('.result-card').count(),1);await fan.getByRole('button',{name:'Очистить поиск',exact:true}).click();assert.equal(await fan.locator('.result-card').count(),2);
 assert.ok(await fan.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'public result cards overflow');
 // 5.5: real mobile viewport, historical protocol and an evicted legacy link.
 await fan.getByRole('combobox',{name:'Соперник для сравнения'}).selectOption('тест 1');
 assert.match(await fan.locator('.opponent-details').textContent(),/Партии: 2:0 · очки: 50:38/);
 const old={id:'result_older',opponent:'Архивная команда с длинным названием',startedAt:Date.UTC(2023,9,1),setsWon:{ours:2,theirs:1},sets:[{ours:25,theirs:20},{ours:21,theirs:25},{ours:15,theirs:10}]},oldKey=String(old.startedAt).padStart(16,'0')+'_'+old.id;
 // Stub only the archive fetch API, like the synthetic EventSource above.
 // The real Firebase emulator independently verifies the REST queries/rules.
 const mockArchive=({old,oldKey})=>{
  const original=window.fetch.bind(window);window.__archiveRequests=[];
  window.fetch=async(input,options)=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href);
   if(url.pathname.includes('/archiveMigration/'))return new Response('null');
   if(!url.pathname.includes('/publicMatchArchive/'))return original(input,options);
   window.__archiveRequests.push(url.href);
   const value=url.pathname.endsWith('/'+oldKey+'.json')?old:url.searchParams.get('equalTo')===JSON.stringify(old.id)?{[oldKey]:old}:url.searchParams.has('startAt')?{[oldKey]:old}:null;
   return new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
  };
 };
 await fan.addInitScript(mockArchive,{old,oldKey});await fan.evaluate(mockArchive,{old,oldKey});
 await fan.locator('.archive-season-year').fill('2023');await fan.getByRole('button',{name:'Загрузить сезон',exact:true}).click();
 await fan.waitForFunction(()=>window.__archiveRequests.length>0);try{await fan.locator('.result-card').filter({hasText:old.opponent}).waitFor({timeout:5000});}catch(e){console.error('Archive request diagnostic',await fan.evaluate(()=>({urls:window.__archiveRequests,text:document.getElementById('portal').innerText})));throw e;}assert.equal(await fan.locator('.season-filter').first().inputValue(),'2023');
 const oldHref=await fan.locator('.result-card').filter({hasText:old.opponent}).locator('a').getAttribute('href');assert.equal(new URL(oldHref).searchParams.get('archive'),oldKey);
 await fan.goto(oldHref);await fan.waitForFunction(()=>typeof window.__fanPush==='function');await fan.evaluate(x=>window.__fanPush(x),{...future,schedule:[],archive});
 await fan.locator('.historical-score').waitFor();assert.match(await fan.locator('.historical-totals').textContent(),/61 : 55/);
 assert.equal(await fan.locator('.historical-set').count(),3);assert.ok(await fan.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'historical page overflow');
 const legacy=new URL(oldHref);legacy.searchParams.delete('archive');legacy.searchParams.set('match',old.id);
 await fan.goto(legacy.href);await fan.waitForFunction(()=>typeof window.__fanPush==='function');await fan.evaluate(x=>window.__fanPush(x),{...future,schedule:[],archive});
 await fan.locator('.historical-score').waitFor();assert.match(await fan.locator('.historical-score').textContent(),/Архивная команда/);
 await fan.close();
 await context.setOffline(true);
 await page.reload();
 await page.locator('.workspace-nav').waitFor({timeout:45000});
 const mark=await page.evaluate(async({studentId,lessonId})=>{
  const db=await import('./js/db.js');
  return (await db.getAll('marks')).find(m=>m.studentId===studentId&&m.lessonId===lessonId);
 },fixture);
 assert.equal(mark?.value,'5','persisted mark must survive offline reload');
 await context.setOffline(false);
 // Opening the optional sync UI must not contact any relay.
 let relayRequests=0;page.on('request',r=>{if(r.url().includes('/v1/snapshot/'))relayRequests++;});
 await page.locator('.workspace-nav [aria-label="Ещё"]').click();
 await page.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('button',{name:'Настройки',exact:true}).click();
 await page.getByRole('button',{name:'Данные',exact:true}).click();
 // Verify a selected encrypted file through the actual settings UI offline,
 // rather than only invoking the helper. No restore or backup timestamp write.
 await page.bringToFront();
 const savedCopy=await page.evaluate(async()=>{
  const S=await import('./js/store.js'),P=await import('./js/privacy.js'),payload=await S.makeBackup(),before=JSON.stringify(payload.data),password='synthetic-webkit-copy-password';
  const matching=JSON.stringify(await P.encryptBackup(payload,password));
  const stale=structuredClone(payload);stale.data.meta.push({id:'synthetic-backup-verification-only',value:'Synthetic changed copy'});
  return {before,matching,different:JSON.stringify(await P.encryptBackup(stale,password))};
 });
 await context.setOffline(true);
 const verifyField=page.locator('input[type=file][aria-label="Файл для проверки копии"]'),verifyBtn=page.getByRole('button',{name:'Проверить сохранённую защищённую копию',exact:true});
 async function verifySaved(text,password,expected){
  await verifyField.setInputFiles({name:'synthetic-backup.json',mimeType:'application/json',buffer:Buffer.from(text)});
  const dialog=page.locator('.dialog-backdrop.show .dialog');
  await dialog.getByRole('heading',{name:'Пароль сохранённой копии',exact:true}).waitFor();
  await dialog.locator('input[type=password]').fill(password);
  await dialog.getByRole('button',{name:'Проверить',exact:true}).click();
  await page.getByText(expected).waitFor({timeout:30000});
  await verifyBtn.waitFor({state:'visible'});
  assert.equal(await verifyBtn.isEnabled(),true);
 }
 await verifySaved(savedCopy.matching,'incorrect-webkit-password',/Не удалось подтвердить копию/);
 await verifySaved(savedCopy.matching,'synthetic-webkit-copy-password',/Переносимые записи совпадают с текущим снимком/);
 await verifySaved(savedCopy.different,'synthetic-webkit-copy-password',/Отличаются разделы: 1/);
 assert.equal(await page.evaluate(async()=>JSON.stringify((await (await import('./js/store.js')).makeBackup()).data)),savedCopy.before);
 await context.setOffline(false);
 console.log('WEBKIT BACKUP VERIFY PASS: selected encrypted file, wrong password, current and different snapshot, offline UI and unchanged data.');
 await page.getByRole('button',{name:'Синхронизация устройств · бета',exact:true}).click();
 await page.getByText('Расширенные настройки',{exact:true}).click();
 await page.locator('select[aria-label="Контур синхронизации"]').waitFor();
 assert.equal(relayRequests,0);
 relayDirectory=await mkdtemp(join(tmpdir(),'teachapp-webkit-relay-'));
 const tokenA='X'.repeat(43),tokenB='Y'.repeat(43),password='webkit-synthetic-test-password';
 const personalEndpoint='https://synthetic-sync.example',personalCode=createPersonalCode(personalEndpoint);
 const personalCoach=await personalCredentials(personalCode,'coach');
 relay=await createRelay({directory:relayDirectory,tokens:{school:[tokenA,tokenB],coach:[personalCoach.token]},allowedOrigin:origin});
 await new Promise(resolve=>relay.listen(0,'127.0.0.1',resolve));
 const endpoint='http://127.0.0.1:'+relay.address().port;
 const sync=async(p,token)=>p.evaluate(async({endpoint,token,password})=>{
  const {relayClient,prepareSync,executeSync}=await import('./js/sync.js');
  const client=relayClient(endpoint,'school',token);
  const plan=await prepareSync({area:'school',endpoint,password,client});
  return executeSync({plan,choices:{},password,client,confirmed:true});
 },{endpoint,token,password});
 assert.equal((await sync(page,tokenA)).revision,1);
 const second=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'allow'});
 const otherPage=await second.newPage();otherPage.on('pageerror',error=>errors.push(error.message));
 await otherPage.goto(origin+'/index.html');
 await otherPage.locator('.workspace-nav').waitFor();
 assert.equal((await sync(otherPage,tokenB)).revision,2);
 const imported=await otherPage.evaluate(async({studentId,lessonId})=>{
  const db=await import('./js/db.js');return (await db.getAll('marks')).find(m=>m.studentId===studentId&&m.lessonId===lessonId);
 },fixture);
 assert.equal(imported?.value,'5','encrypted sync between two WebKit contexts');
 const importedSchool=await otherPage.evaluate(async()=>{const W=await import('./js/workbench.js');return {events:(await W.listWork('schoolCompetition')).length,alternatives:(await W.listWork('lessonAlternative')).length,assignments:(await W.listWork('normAssignment')).map(a=>a.minAttempts),stations:(await W.listWork('stationTemplate')).length};});
 assert.deepEqual(importedSchool,schoolRecords,'new school tools must survive encrypted synchronization into another independent browser context');
 await second.close();
 // Only in this synthetic browser test: map the personal code's HTTPS endpoint to the real loopback relay.
 // Use native browser fetch, including CORS/preflight, rather than WebKit's unreliable request interception.
 const personalMobile=await browser.newContext({...devices['iPhone 13'],locale:'ru-RU',serviceWorkers:'allow'});
 const personalDesktop=await browser.newContext({viewport:{width:1440,height:900},locale:'ru-RU',serviceWorkers:'allow'});
 async function routePersonal(ctx){
  await ctx.addInitScript(({personalEndpoint,endpoint})=>{
   const nativeFetch=window.fetch.bind(window);
   window.fetch=(input,init)=>{
    if(typeof input==='string'&&input.startsWith(personalEndpoint+'/v1/snapshot/')){
     return nativeFetch(endpoint+input.slice(personalEndpoint.length),init);
    }
    return nativeFetch(input,init);
   };
  },{personalEndpoint,endpoint});
 }
 await routePersonal(personalMobile);await routePersonal(personalDesktop);
 const phone=await personalMobile.newPage(),pc=await personalDesktop.newPage();
 for(const p of [phone,pc])p.on('pageerror',error=>errors.push(error.message));
 async function connect(p){
  await p.goto(origin+'/index.html');await p.locator('.workspace-nav').waitFor();
  await p.evaluate(async()=>{(await import('./js/screens/sync.js')).openSync();});
  await p.getByRole('button',{name:'Ввести личный код',exact:true}).click();
  await p.locator('.dialog input[type=password]').fill(personalCode);
  await p.getByRole('button',{name:'Продолжить',exact:true}).click();
  await p.getByRole('button',{name:'Сохранить',exact:true}).click();
  await p.getByText('Личный код сохранён на этом устройстве.',{exact:true}).waitFor();
  await p.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('button',{name:'Закрыть',exact:true}).click();
  await p.locator('.personal-sync-action').waitFor();
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3),'personal sync header overflow');
  assert.equal(await p.evaluate(async()=>Boolean((await import('./js/personal-sync.js')).readPersonalCode())),true);
 }
 await connect(phone);await connect(pc);
 const initial=async p=>p.evaluate(async()=>{
  const {readPersonalCode,personalCredentials}=await import('./js/personal-sync.js');
  const {relayClient,prepareSync,executeSync}=await import('./js/sync.js');
  const credentials=await personalCredentials(readPersonalCode(),'coach');
  const client=relayClient(credentials.endpoint,credentials.area,credentials.token);
  const plan=await prepareSync({...credentials,client});
  return executeSync({plan,choices:{},password:credentials.password,client,confirmed:true,reuseRemote:true});
 });
 await phone.evaluate(async()=>{await (await import('./js/db.js')).put('coachTeams',{id:'personal-team-1',name:'Synthetic personal team',archived:false});});
 assert.equal((await initial(phone)).revision,1);
 assert.equal((await initial(pc)).revision,1);
 await personalMobile.setOffline(true);
 await phone.evaluate(async()=>{await (await import('./js/db.js')).put('coachTeams',{id:'personal-team-2',name:'Synthetic offline team',archived:false});});
 await personalMobile.setOffline(false);
 await phone.bringToFront();await phone.reload();await phone.locator('.workspace-nav').waitFor();
 if(await phone.evaluate(()=>Boolean(navigator.locks?.request))){
  await phone.waitForFunction(async()=> (await (await import('./js/sync.js')).syncStatus('coach'))?.revision===2,undefined,{timeout:25000}).catch(async error=>{const info=await phone.evaluate(async()=>({visibility:document.visibilityState,online:navigator.onLine,report:(await import('./js/auto-sync.js')).autoSyncStatus(),lockState:await navigator.locks.query()}));throw Error('Phone foreground sync: '+JSON.stringify(info)+' '+error.message);});
  const phoneRevision=await phone.evaluate(async()=> (await (await import('./js/sync.js')).syncStatus('coach')).revision);
  assert.equal(phoneRevision,2,'foreground personal sync must push offline edit');
  await pc.bringToFront();await pc.reload();await pc.locator('.workspace-nav').waitFor();
  const team=await pc.evaluate(async()=> (await import('./js/db.js')).get('coachTeams','personal-team-2'));
  assert.equal(team?.name,'Synthetic offline team','desktop must receive edit automatically');
  assert.equal(await pc.evaluate(async()=> (await (await import('./js/sync.js')).syncStatus('coach')).revision),2,'pull should not create a revision');
 }else{
  assert.equal((await initial(phone)).revision,2);
  assert.equal((await initial(pc)).revision,2);
 }
 // A desktop edit must also reach the phone.
 await pc.evaluate(async()=>{await (await import('./js/db.js')).put('coachTeams',{id:'personal-team-3',name:'Synthetic desktop team',archived:false});});
 if(await pc.evaluate(()=>Boolean(navigator.locks?.request))){
  await pc.bringToFront();await pc.reload();await pc.locator('.workspace-nav').waitFor();
 }else assert.equal((await initial(pc)).revision,3);
 if(await phone.evaluate(()=>Boolean(navigator.locks?.request))){
  await phone.bringToFront();await phone.reload();await phone.locator('.workspace-nav').waitFor();
 }else assert.equal((await initial(phone)).revision,3);
 assert.equal(await phone.evaluate(async()=> (await (await import('./js/db.js')).get('coachTeams','personal-team-3'))?.name),'Synthetic desktop team','phone must receive desktop edit');
 await personalMobile.close();await personalDesktop.close();
 console.log('WEBKIT PERSONAL PASS: saved code on mobile and desktop, offline edit, bidirectional sync and no duplicate revision');
 console.log('WEBKIT SYNC PASS: no implicit transfer, two independent browser contexts, Web Crypto, CORS and IndexedDB');
 assert.deepEqual(errors,[],'uncaught WebKit errors');
 console.log('WEBKIT PASS: mobile viewport, IndexedDB write, service worker and offline reload');
 await context.close();
}finally{
 if(browser)await browser.close();
 if(relay)await new Promise(resolve=>relay.close(resolve));
 if(relayDirectory)await rm(relayDirectory,{recursive:true,force:true});
 await new Promise(resolve=>server.close(resolve));
}
