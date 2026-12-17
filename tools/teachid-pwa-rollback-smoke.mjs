/* Isolated loopback, actual Service Worker and Chromium IndexedDB; never deploys. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
const args=process.argv.slice(2);
assert.ok([3,4].includes(args.length),'Usage: node tools/teachid-pwa-rollback-smoke.mjs OLD UNSTAMPED CANDIDATE [COMPATIBLE]');
const [base,exact,stamped,compatible]=args.map(p=>resolve(p));
assert.deepEqual(await readFile(base+'/sw.js'),await readFile(exact+'/sw.js'));
const cacheVersion=async folder=>{
 const version=(await readFile(folder+'/sw.js','utf8')).match(/^const VERSION = '(v[\d.]+(?:-rc\.\d+)?)';$/m)?.[1];
 assert.ok(version,'Published service worker declaration required');
 return version;
};
const previousVersion=await cacheVersion(base),candidateVersion=await cacheVersion(stamped);
assert.notEqual(previousVersion,candidateVersion,'Candidate must not share the previous active cache');
const recoveryVersion=compatible?await cacheVersion(compatible):null;
if(compatible){
 assert.notEqual(recoveryVersion,candidateVersion);
 assert.notEqual(recoveryVersion,previousVersion);
 assert.deepEqual(await readFile(stamped+'/js/encrypted-storage.js'),await readFile(compatible+'/js/encrypted-storage.js'));
 assert.match(await readFile(compatible+'/js/teachapp-id-config.js','utf8'),/^export const teachappIdConfig = null;\s*$/);
}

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
 const observedWorker=()=>page.evaluate(async()=>{
  const keys=(await caches.keys()).filter(k=>k.startsWith('teachapp:'));
  return keys.length===1?keys[0].split(':').at(-1):null;
 });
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
 if(compatible){
  const retained=await page.evaluate(async binding=>{
   const D=await import('/js/db.js'),G=await import('/js/grade-history.js'),T=await import('/js/tid-sync.js'),V=await import('/js/tid-v2-delta.js'),W=await import('/js/tid-v2-wire.js');
   const generation=await D.protectedAccountStorage().remember(binding,'synthetic-slot-only');
   const snapshot=await D.dumpAll(),cloud=T.projectTidData(snapshot),tag='a'.repeat(64),entryId='c'.repeat(64),key='b'.repeat(64);
   const student={id:'pupil',classId:'one',fullName:'Synthetic Pupil'},lesson={id:'lesson',classId:'one',date:'2026-09-10'},baseMark={id:'mark',studentId:student.id,lessonId:lesson.id,value:'3',source:'manual'};
   cloud.students=[student];cloud.lessons=[lesson];cloud.marks=[{...baseMark,value:'5'}];
   const digest=await V.tidDataDigest(cloud),target=structuredClone(cloud);
   target.classes.push({id:'separate',name:'Unacknowledged separate class',gradeLevel:7});
   const patch=await V.buildTidDelta(cloud,target,{binding:tag,baseRevision:2});
   const sealed=await W.sealTidLedgerPacket(patch,key,{binding:tag,requestId:'f'.repeat(32),kind:'delta',expectedRevision:2});
   const pending={packet:sealed,source:target,base:cloud,targetDigest:patch.targetHash,acked:false,openGradeBatch:entryId};
   const row={id:'sync-checkpoint-tid-v2',phase:'active',binding:tag,generation:1,source:{kind:'new',binding:tag,revision:1,digest},checkpoint:{binding:tag,revision:2,data:cloud,digest},pending};
   const branch=value=>({grade:G.gradeState({...baseMark,value}),history:null});
   const conflict={id:'sync-checkpoint-tid-grade-conflicts',binding:tag,entries:[{id:entryId,studentId:student.id,lessonId:lesson.id,baseRevision:1,cloudRevision:2,base:branch('3'),local:branch('4'),cloud:branch('5')}],open:{entryId,baseMark}};
   await D.syncTransaction(['meta','students','lessons','marks','classes'],'readwrite',async stores=>{
    await stores.students.put(student);await stores.lessons.put(lesson);await stores.marks.put({...baseMark,value:'4'});
    await stores.classes.put(target.classes.find(c=>c.id==='separate'));
    await stores.meta.put(row);await stores.meta.put(conflict);
   });
   return {generation,archived:conflict,pending};
  },binding);
  assert.ok(retained.generation);
  const expected=await dump();
  assert.deepEqual(expected.meta.find(x=>x.id===retained.archived.id),retained.archived);
  assert.deepEqual(expected.meta.find(x=>x.id==='sync-checkpoint-tid-v2')?.pending,retained.pending);
  assert.equal(expected.marks[0].value,'4');
  await page.reload();await page.getByRole('heading',{name:'Защищённый TeachApp'}).waitFor();
  assert.equal(await page.locator('.workspace-nav').count(),0);
  // No password, direct activation message or storage modification is
  // needed on the locked screen: use the same visible update control.
  await switchTo(compatible,newHash);
  await page.waitForFunction(v=>(navigator.serviceWorker.controller?.state==='activated')&&caches.keys().then(keys=>keys.some(k=>k.startsWith('teachapp:')&&k.endsWith(':'+v))),recoveryVersion);
  assert.equal(await observedWorker(),recoveryVersion);
  await unlock();await ready();assert.deepEqual(await dump(),expected);
  const grant=await page.evaluate(async binding=>(await import('/js/db.js')).protectedAccountStorage().load(binding),binding);
  assert.deepEqual(grant,{generation:retained.generation,refreshToken:'synthetic-slot-only'});
  assert.equal(await page.evaluate(async()=>(await import('/js/account-runtime.js')).accountRuntime().configured),false);
  await context.setOffline(true);
  await page.reload();await unlock();await ready();assert.equal(await observedWorker(),recoveryVersion);assert.deepEqual(await dump(),expected);
  assert.deepEqual(pageErrors,[]);
  console.log('COMPATIBLE RECOVERY PASS: user updated from a locked screen; archive, outstanding exact packet, offline mark and sealed login retained without any cloud connection. Subsequent offline reload passed.');
 }else{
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
 }
}finally{
 await browser?.close();
 server.closeAllConnections();
 await new Promise(r=>server.close(r));
}
