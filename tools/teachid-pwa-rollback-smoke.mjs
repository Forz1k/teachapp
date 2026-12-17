/* Isolated loopback, actual Service Worker and Chromium IndexedDB; never deploys. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
const args=process.argv.slice(2);
assert.equal(args.length,3,'Usage: node tools/teachid-pwa-rollback-smoke.mjs OLD UNSTAMPED CANDIDATE');
const [base,exact,stamped]=args.map(p=>resolve(p));
assert.deepEqual(await readFile(base+'/sw.js'),await readFile(exact+'/sw.js'));
const cacheVersion=async folder=>{
 const version=(await readFile(folder+'/sw.js','utf8')).match(/^const VERSION = '(v[\d.]+(?:-rc\.\d+)?)';$/m)?.[1];
 assert.ok(version,'Published service worker declaration required');
 return version;
};
const previousVersion=await cacheVersion(base),candidateVersion=await cacheVersion(stamped);
assert.notEqual(previousVersion,candidateVersion,'Candidate must not share the previous active cache');

const hash=code=>createHash('sha256').update(code).digest('hex');
const fingerprint=async folder=>hash(await readFile(folder+'/js/encrypted-storage.js'));
const oldHash=await fingerprint(base),unchangedWorkerHash=await fingerprint(exact),newHash=await fingerprint(stamped);
assert.notEqual(oldHash,unchangedWorkerHash);assert.notEqual(oldHash,newHash);
let release=base;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path==='/__qa/setup'){res.setHeader('content-type','text/html');return res.end('<!doctype html><title>Synthetic vault setup</title>');}
  const file=resolve(release,'.'+(path==='/'?'/index.html':decodeURIComponent(path)));
  assert.ok(file.startsWith(release+'/'));
  const body=await readFile(file);
  res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'});res.end(body);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const passwords={school:'qa-synthetic-school',coach:'qa-synthetic-coach',workspace:'qa-synthetic-owner'};
const binding={id:'synthetic',origin:'https://synthetic.example.invalid',apiKey:'synthetic',uid:'synthetic',slug:'rollback'},backupPassword='qa-independent-recovery';
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined,args:['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 const context=await browser.newContext({locale:'ru-RU',serviceWorkers:'allow'});
 await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const page=await context.newPage();page.setDefaultTimeout(20000);
 const pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));
 const unlock=async()=>{
  await page.getByRole('heading',{name:'Защищённый TeachApp'}).waitFor();
  for(const [scope,password] of Object.entries(passwords))await page.locator('input[name='+scope+']').fill(password);
  await page.getByRole('button',{name:'Войти',exact:true}).click();
 };
 const ready=()=>page.locator('.workspace-nav').waitFor();
 const observed=async()=>hash(Buffer.from(await page.evaluate(async()=>Array.from(new Uint8Array(await (await fetch('/js/encrypted-storage.js')).arrayBuffer())))));
 const dump=()=>page.evaluate(async()=>(await import('/js/db.js')).dumpAll());
 const controller=()=>page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
 const update=async()=>{await page.evaluate(async()=>{await (await navigator.serviceWorker.getRegistration()).update();});};
 const switchTo=async(folder,expected)=>{
  release=folder;
  await update();
  const b=page.locator('.update-banner').getByRole('button',{name:'Обновить',exact:true});
  await b.waitFor();
  await Promise.all([page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame()}),b.click()]);
  await controller();
  assert.equal(await observed(),expected);
 };
 await page.goto(origin+'/__qa/setup');
 assert.equal(await page.evaluate(async({passwords,backupPassword})=>{
  const D=await import('/js/db.js'),E=await import('/js/encrypted-storage.js'),M=await import('/js/model.js');
  const data=Object.fromEntries(Object.keys(D.SCHEMA).map(n=>[n,[]]));
  data.meta=[M.defaultSettings()];data.classes=[{id:'one',name:'Synthetic baseline',gradeLevel:7}];
  await D.replaceAll(data);const file=await E.prepareNativeEncryptionCopy({backupPassword});
  return E.activateNativeEncryption({passwords,backupPassword,file,confirmed:true});
 },{passwords,backupPassword}),true);
 await page.goto(origin+'/index.html');await unlock();await ready();await controller();
 assert.equal(await observed(),oldHash);
 const baseline=await dump();
 release=exact;await update();
 assert.equal(await page.evaluate(async()=>Boolean((await navigator.serviceWorker.getRegistration()).waiting)),false);
 await page.reload();await unlock();await ready();
 assert.equal(await observed(),oldHash,'Unchanged sw.js does not update installed cached assets');
 console.log('EXACT UPDATE BLOCKER: identical sw.js leaves previous asset live after update() and reload.');
 await switchTo(stamped,newHash);
 await unlock();await ready();assert.deepEqual(await dump(),baseline);
 const generation=await page.evaluate(async binding=>{
  const D=await import('/js/db.js'),store=D.protectedAccountStorage();
  const gen=await store.remember(binding,'synthetic-slot-only');
  return gen;
 },binding);
 assert.ok(generation);
 await context.setOffline(true);
 await page.evaluate(async()=>{const D=await import('/js/db.js');const row=await D.get('classes','one');await D.put('classes',{...row,name:'Unsynced synthetic offline change'});});
 const expected=await dump();assert.equal(expected.classes[0].name,'Unsynced synthetic offline change');
 await context.setOffline(false);
 await switchTo(base,oldHash);
 await unlock();await page.getByText('Неверный пароль или повреждение хранилища. Данные не изменены.',{exact:true}).waitFor();assert.equal(await page.locator('.workspace-nav').count(),0);
 console.log('REAL PWA: rollback with slot still present blocks old client unlock instead of losing records.');
 // The locked bootstrap does not register updates; ask the existing browser
 // registration to install the distinctly versioned live recovery build.
 release=stamped;
 await update();
 const cacheReady=()=>page.evaluate(async({previousVersion,candidateVersion})=>{
  const reg=await navigator.serviceWorker.getRegistration();
  reg?.waiting?.postMessage('skipWaiting');
  const keys=await caches.keys();
  return keys.some(k=>k.endsWith(':'+candidateVersion))&&!keys.some(k=>k.endsWith(':'+previousVersion));
 },{previousVersion,candidateVersion});
 let switched=false;for(let i=0;i<60&&!switched;i++){switched=await cacheReady();if(!switched)await new Promise(r=>setTimeout(r,200));}
 assert.ok(switched,'recovery worker must replace old cache');
 await page.reload();await controller();assert.equal(await observed(),newHash);await unlock();await ready();
 assert.deepEqual(await dump(),expected);
 const cleaned=await page.evaluate(async({binding,generation})=>{
  const storage=(await import('/js/db.js')).protectedAccountStorage();
  const previous=await storage.load(binding);
  if(previous?.generation!==generation)return false;
  return await storage.forget(binding.id,generation,binding)&&await storage.load(binding)===null;
 },{binding,generation});assert.equal(cleaned,true);
 await switchTo(base,oldHash);await unlock();await ready();assert.deepEqual(await dump(),expected);
 await context.setOffline(true);await page.reload();await unlock();await ready();assert.equal(await observed(),oldHash);assert.deepEqual(await dump(),expected);
 assert.deepEqual(pageErrors,[]);
 console.log('REAL PWA UPDATE/ROLLBACK PASS: active versions verified by SW-cached module fingerprint; UI unlock and verified cleanup preserve all logical tables including unsynced edit on real IndexedDB, also when reopening offline. Server revocation tested separately in the isolated Worker suite.');
}finally{
 await browser?.close();
 server.closeAllConnections();
 await new Promise(r=>server.close(r));
}
