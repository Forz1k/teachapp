/* Real admin entry, all HTTP intercepted. No authentication or changes to a real Firebase project. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {chromium,webkit} from 'playwright';
import {portalAddress,primaryPortal} from '../js/public-portal.js';

const root=process.cwd();
const live='https://live.myteachapp.ru',pages='https://forz1k.github.io';
const target=portalAddress(primaryPortal.origin,primaryPortal.owner,primaryPortal.slug);
const fixed=Date.parse('2026-12-11T03:00:00Z'),url=live+'/admin/';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.svg':'image/svg+xml'};
let portal={schema:1,team:'Тестовый клуб',updatedAt:fixed,schedule:[{id:'one',opponent:'Команда 1',startAt:fixed+3600000},{id:'two',opponent:'Команда 2',startAt:fixed+7200000}],archive:[]};
let media={schema:1,news:[],tournament:{manual:true,name:'Тестовая лига',system:'groups',format:'volleyball',rows:[{name:'Тестовый клуб',group:2,place:1,played:0,won:0,draw:0,lost:0,points:0,own:true},{name:'Гости',group:2,place:2,played:0,won:0,draw:0,lost:0,points:0},{name:'Другая команда',group:2,place:3,played:0,won:0,draw:0,lost:0,points:0}],games:[]}},tag=1,mediaTag=1,rejectOwner=true,networkWrites=0,unexpected=0;
const json=(route,data,status=200,etag=null)=>route.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':live,'Access-Control-Expose-Headers':'ETag',...(etag?{ETag:'"'+etag+'"'}:{})},body:JSON.stringify(data)});
const browser=process.env.TA_ADMIN_WEBKIT==='1'?await webkit.launch():await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
try {
 const context=await browser.newContext({viewport:{width:320,height:620},serviceWorkers:'block'});
 await context.route('**/*',async route=>{
  const request=route.request(),u=new URL(request.url()),method=request.method();
  if(u.origin===live||u.origin===pages){
   // Approximate an older viewer service worker, which can still satisfy the
   // unversioned exact URL after this page loads from the new deployment.
   if(u.origin===live&&!u.search&&['/js/public-fan.js','/js/public-media.js'].includes(u.pathname))
    return route.fulfill({status:200,contentType:types['.js'],body:'export const staleViewerCache = true;'});
   const path=u.origin===pages?u.pathname.replace('/teachapp',''):u.pathname==='/admin/'?'/live/admin/index.html':u.pathname;
   const file=resolve(root,'.'+path+(path.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+sep)){unexpected++;return route.abort();}
   try{return route.fulfill({status:200,contentType:types[extname(file)]||'application/octet-stream',body:await readFile(file)});}catch{return route.fulfill({status:404});}
  }
  if(u.hostname==='identitytoolkit.googleapis.com')return json(route,{localId:rejectOwner?'other':primaryPortal.owner,idToken:'synthetic',refreshToken:'synthetic',expiresIn:3600});
  if(u.origin===primaryPortal.origin){
   if(u.pathname.startsWith('/publishers/'))return json(route,true);
   const p=u.href.startsWith(target+'?')||u.href===target;
   if(method==='GET')return json(route,p?portal:media,200,p?tag:mediaTag);
   assert.equal(method,'PUT');assert.equal(u.searchParams.get('auth'),'synthetic');assert.equal(request.headers()['if-match'],'"'+(p?tag:mediaTag)+'"');
   networkWrites++;
   if(p){portal=request.postDataJSON();return json(route,portal,200,++tag);}
   media=request.postDataJSON();return json(route,media,200,++mediaTag);
  }
  unexpected++;return route.abort();
 });
 const page=await context.newPage();await page.clock.setFixedTime(new Date(fixed));
 await page.goto(pages+'/teachapp/live/admin/');assert.equal(await page.locator('input').count(),0);
 await page.getByText('Открыть редактор на зрительском сайте').click();
 await page.getByRole('heading',{name:'Вход в редактор'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Турнир',exact:true}).count(),0);
 const login=async()=>{await page.getByLabel('Почта').fill('owner@example.invalid');await page.getByLabel('Пароль').fill('synthetic');await page.getByRole('button',{name:'Войти'}).click();};
 await login();await page.getByText(/не является владельцем основной зрительской страницы/).waitFor();assert.equal(networkWrites,0);
 rejectOwner=false;await login();await page.getByText('Получена текущая версия расписания.').waitFor();
 assert.match(await page.locator('.admin-next').textContent(),/Команда 1/);
 await page.getByRole('button',{name:'Изменить время ближайшей встречи'}).click();
 await page.locator('[name=startAt]').fill('2026-12-11T14:00');
 await page.getByRole('button',{name:'Опубликовать расписание'}).click();
 await page.getByText(/Перед следующим LIVE/).waitFor();
 assert.match(await page.locator('.admin-next').textContent(),/Команда 2/);
 assert.equal(portal.updatedAt,fixed);
 await page.getByRole('button',{name:'Расписание',exact:true}).click();
 await page.getByRole('heading',{name:'Опубликованное расписание'}).waitFor();
 await page.getByText('Получена текущая версия расписания.').waitFor();
 assert.equal(await page.locator('.admin-list-item').count(),2);
 await page.getByLabel('Соперник').fill('Новая команда');
 await page.locator('[name=startAt]').fill('2026-12-11T09:00');
 await page.getByRole('button',{name:'Опубликовать расписание'}).click();
 await page.getByText(/Перед следующим LIVE/).waitFor();
 assert.equal(portal.schedule.length,3);
 await page.getByRole('button',{name:'Главная',exact:true}).click();
 await page.getByText('Получена текущая версия расписания.').waitFor();
 assert.match(await page.locator('.admin-next').textContent(),/Новая команда/);
 await page.getByRole('button',{name:'Новости',exact:true}).click();
 await page.getByText('Получена текущая версия новостей.').waitFor();
 await page.getByLabel('Заголовок').fill('Тестовый анонс');
 await page.getByLabel('Текст новости').fill('Учебный текст.');
 await page.getByRole('button',{name:'Опубликовать новость'}).click();
 await page.getByText('Новость опубликована и подтверждена сервером.').waitFor();
 assert.equal(media.news[0].title,'Тестовый анонс');
 await page.getByLabel('Заголовок').fill('Исправленный анонс');
 await page.getByRole('button',{name:'Опубликовать новость'}).click();
 await page.getByRole('button',{name:/Исправленный анонс ·/}).waitFor();
 assert.equal(media.news[0].title,'Исправленный анонс');assert.equal(media.news.length,1);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'admin fits 320 px');
 await page.getByRole('button',{name:'Турнир',exact:true}).click();
 await page.locator('.tournament-matrix').waitFor();
 assert.match(await page.locator('.tournament-matrix').textContent(),/Гости/);
 await page.getByRole('button',{name:'Тестовый клуб — Гости: нет результата',exact:true}).click();
 const score=page.getByRole('dialog',{name:'Тестовый клуб — Гости'});
 await score.getByLabel('Тестовый клуб',{exact:true}).fill('3');
 await score.getByLabel('Гости',{exact:true}).fill('2');
 await score.getByRole('button',{name:'Опубликовать счёт'}).click();
 await page.getByRole('button',{name:'Гости — Тестовый клуб: 2:3',exact:true}).waitFor();
 assert.equal(media.tournament.rows.find(r=>r.name==='Тестовый клуб').points,2);
 assert.equal(media.tournament.rows.find(r=>r.name==='Гости').points,1);
 await page.getByText('Импорт результатов из файла',{exact:true}).click();
 const payload={schema:1,tournament:'Тестовая лига',rows:[
   {group:2,name:'Тестовый клуб',points:2},{group:2,name:'Гости',points:4},{group:2,name:'Другая команда',points:0},
  ],games:[{group:2,a:'Тестовый клуб',b:'Гости',score:'3:2'},{group:2,a:'Гости',b:'Другая команда',score:'3:1'}]};
 await page.getByLabel('Файл результатов').setInputFiles({name:'test-results.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(payload))});
 await page.getByText(/Матчей в файле: 2.*новых: 1/).waitFor();
 assert.equal(media.tournament.games.length,1);
 await page.getByRole('button',{name:'Опубликовать импорт',exact:true}).click();
 await page.getByText('Импорт опубликован. Счёт, очки и места обновлены.').waitFor();
 assert.equal(media.tournament.games.length,2);
 assert.equal(media.tournament.rows.find(r=>r.name==='Гости').points,4);
 assert.equal(media.tournament.rows.find(r=>r.name==='Тестовый клуб').points,2);
 await page.getByRole('button',{name:'Выйти',exact:true}).click();
 await page.getByRole('heading',{name:'Вход в редактор'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Опубликовать новость'}).count(),0);
 assert.equal(page.url(),url);assert.equal(networkWrites,6);assert.equal(unexpected,0);
 console.log('ADMIN BROWSER PASS: canonical origin, guest/non-owner, official owner, admin time/schedule & news add/edit CAS, stale viewer-cache isolation and tournament score, 320px, sign-out');
}finally{await browser.close();}
