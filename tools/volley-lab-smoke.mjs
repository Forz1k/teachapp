import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
const {chromium,webkit}=await import(process.env.SPECTATOR_PLAYWRIGHT_PATH||'playwright');
const root=resolve(process.argv[2]||'');
const runner=spawn(process.execPath,['tools/volley-lab/serve.mjs',root,'0'],{stdio:['ignore','pipe','inherit']});
let browser;
try{
 const [,line]=await Promise.race([once(runner.stdout,'data').then(([data])=>['ready',String(data)]),once(runner,'exit').then(x=>['exit',String(x)])]);
 const origin=line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert.ok(origin,line);
 const web=process.env.VOLLEY_LAB_BROWSER==='webkit';
 browser=web?await webkit.launch():await chromium.launch(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN,args:['--no-sandbox','--disable-dev-shm-usage']}:undefined);
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'allow',locale:'ru-RU',reducedMotion:'reduce'});
 const outward=[],errors=[];
 context.on('request',req=>{if(new URL(req.url()).origin!==origin)outward.push(req.url());});
 const page=await context.newPage();page.on('pageerror',err=>errors.push(err.message));
 page.setDefaultTimeout(12000);
 await page.goto(origin+'/live/?lab-view=live');
 await page.locator('.live-court').waitFor();
 assert.equal(await page.locator('.live-court-player').count(),12);
 await page.locator('#portal-nav [data-tab=players]').click();
 await page.getByRole('button',{name:/Профиль.*Спортсменка стенда/}).click();
 await page.getByRole('heading',{name:'Спортсменка стенда',exact:true}).waitFor();
 console.log('LAB roster and profile PASS');
 await page.goto(origin+'/live/?lab-view=upcoming');
 await page.getByRole('button',{name:'Поделиться встречей',exact:true}).waitFor();
 await page.goto(origin+'/live/?lab-view=upcoming&fixture=lab_fixture');
 await page.getByText('Следующий матч',{exact:true}).first().waitFor();
 assert.equal(await page.locator('.brand img').evaluate(img=>img.complete&&img.naturalWidth>0),true);
 await page.goto(origin+'/live/?lab-view=final&match=match_1899999999999');
 await page.getByRole('heading',{name:'MVP матча',exact:true}).waitFor();
 console.log('LAB upcoming and final PASS');
 await page.goto(origin+'/');
 await page.locator('.workspace-nav').waitFor();
 const link=await page.evaluate(async()=>{
  const {rehearsalStore}=await import('/js/volleyball.js');
  const {localRehearsalLink}=await import('/js/public-portal.js');
  const store=rehearsalStore(),d=await store.start({id:'lab-smoke',short:true,ourSide:'left',liveTiming:true});
  return localRehearsalLink(location.origin+'/',d.id);
 });
 const viewer=await context.newPage();
 viewer.on('pageerror',err=>errors.push(err.message));
 await viewer.goto(link);
 await viewer.locator('.live-court').waitFor();
 const points=viewer.locator('.live-court-points[data-side="ours"]');
 assert.equal(await points.innerText(),'0');
 await page.evaluate(async()=>{
  const {rehearsalStore}=await import('/js/volleyball.js');
  const store=rehearsalStore(),d=store.read();
  await store.change(d.id,d.revision,{type:'rally',side:'ours',kind:'ace',player:'test-a-1'});
 });
 await viewer.waitForFunction(()=>document.querySelector('.live-court-points[data-side=ours]')?.textContent==='1');
 assert.equal(outward.length,0,JSON.stringify(outward));
 assert.deepEqual(errors,[]);
 await context.close();

 const packaged=await readFile(resolve(root,'live/index.html'),'utf8');
 assert.doesNotMatch(packaged,/__teachappRehearsal|installRehearsal/);
 const plain=await browser.newContext({serviceWorkers:'block'});
 await plain.route('**/live/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:packaged}));
 const clean=await plain.newPage(),out=[];
 clean.on('request',req=>{if(new URL(req.url()).origin!==origin)out.push(req.url());});
 await clean.goto(link);
 await clean.getByText('Тестовый матч доступен на закрытом стенде',{exact:true}).waitFor();
 assert.deepEqual(out,[]);
 await plain.close();
 const rejected=await fetch(origin+'/live/',{headers:{Origin:'https://example.invalid'}});
 assert.equal(rejected.status,403);
 assert.match((await fetch(origin+'/live/')).headers.get('content-security-policy'),/connect-src 'self'/);
 console.log('VOLLEY LAB ISOLATION PASS: real release UI, lab LIVE/roster/next/final, local rehearsal update, no outward request; raw release refuses test link');
}finally{
 await browser?.close();
 if(runner.exitCode===null){runner.kill();await once(runner,'exit');}
}
