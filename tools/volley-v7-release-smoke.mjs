import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile,readdir} from 'node:fs/promises';
const {chromium,webkit}=await import(process.env.SPECTATOR_PLAYWRIGHT_PATH||'playwright');
const root=process.argv[2];assert.ok(root);
const server=spawn(process.execPath,['tools/volley-lab/serve.mjs',root,'0'],{stdio:['ignore','pipe','inherit']});
let browser;
try{
 const [line]=await once(server.stdout,'data');
 const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert.ok(origin);
 const wk=process.env.VOLLEY_LAB_BROWSER==='webkit';
 browser=wk?await webkit.launch():await chromium.launch(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN,args:['--no-sandbox','--disable-dev-shm-usage']}:undefined);
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'allow',locale:'ru-RU',reducedMotion:'no-preference'});
 const errors=[],outward=[],qaMedia=[],gpu=[];
 context.on('request',req=>{
  const u=new URL(req.url());
  if(u.origin!==origin)outward.push(req.url());
  if(/\.(?:mp4|webm|wav)$/.test(u.pathname))qaMedia.push(req.url());
 });
 await context.addInitScript(()=>{
  globalThis.v62GlCount=0;
  const get=HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext=function(context,...args){
   if(/^webgl/.test(context)&&this.hasAttribute('data-volley-fx-v7'))globalThis.v62GlCount++;
   return get.call(this,context,...args);
  };
 });
 const coach=await context.newPage();coach.on('pageerror',err=>errors.push(err.stack));
 await coach.goto(origin+'/');await coach.locator('.workspace-nav').waitFor();
 const link=await coach.evaluate(async()=>{
  const {rehearsalStore}=await import('/js/volleyball.js');
  const {localRehearsalLink}=await import('/js/public-portal.js');
  const store=rehearsalStore(),d=await store.start({id:'lab-v62',short:true,ourSide:'left',liveTiming:true});
  return localRehearsalLink(location.origin+'/',d.id);
 });
 async function watch(){
  const target=await context.newPage();target.on('pageerror',err=>errors.push(err.stack));
  await target.goto(link);await target.locator('[data-volley-fx-v7]').waitFor({state:'attached'});return target;
 }
 const viewer=await watch();viewer.setDefaultTimeout(11500);
 const fx=viewer.locator('[data-volley-fx-v7]');
 const playing=type=>viewer.waitForFunction(t=>document.querySelector('[data-volley-fx-v7]')?.dataset.effect===t,type);
 const score=point=>viewer.waitForFunction(n=>document.querySelector('.live-court-points[data-side=ours]')?.textContent===String(n),point);
 async function send(event){
  return coach.evaluate(async event=>{
   const {rehearsalStore}=await import('/js/volleyball.js');
   const r=rehearsalStore(),d=r.read();
   const next=await r.change(d.id,d.revision,event);
   return next.revision;
  },event);
 }
 const rally=(kind,player=null)=>({type:'rally',side:'ours',kind,player,...(!player?{captureMode:'quick'}:{})});
 await score(0);assert.equal(await fx.isVisible(),false);
 await send(rally('ace','test-a-1'));await score(1);await playing('ace');assert.equal(await fx.isVisible(),true);
 await viewer.waitForFunction(()=>['h264','jpeg'].includes(document.querySelector('[data-volley-fx-v7]')?.dataset.source),null,{timeout:8500});
 const liveFilm=await fx.getAttribute('data-source');
 console.log('ACE visual:',liveFilm);
 if(process.env.VOLLEY_V7_REQUIRE_JPEG==='1')assert.equal(liveFilm,'jpeg');
 const captured=await fx.evaluate(el=>{
  const data=el.getContext('2d').getImageData(Math.floor(el.width/2)-30,Math.floor(el.height/2)-30,60,60).data;
  let nonTransparent=0;for(let i=3;i<data.length;i+=4)if(data[i])nonTransparent++;
  return nonTransparent;
 });
 assert.ok(captured>1000,'Must render a visual, not a status-only fixture');
 await send({type:'timeout',side:'ours'});await score(1);
 await viewer.locator('.fan-timeout-clock').waitFor();
 assert.ok([null,'ace'].includes(await fx.getAttribute('data-effect')),'same-score timeout never starts a different scoring effect');
 await send(null);await score(1);
 await send(null);await score(0);
 await fx.waitFor({state:'hidden'});
 await viewer.reload();await viewer.locator('[data-volley-fx-v7]').waitFor({state:'attached'});await score(0);
 assert.equal(await fx.isVisible(),false,'historical match must not replay on reload');
 await send(rally('kill','test-a-2'));await score(1);await playing('attack');
 await send(rally('block','test-a-3'));await score(2);await playing('block');
 await send(rally('tip','test-a-4'));await score(3);await playing('tip');
 await send(rally('point'));await score(4);await playing('setPoint');
 await send(rally('point'));await playing('setWin');
 await coach.evaluate(async()=>{
  const {rehearsalStore}=await import('/js/volleyball.js');const r=rehearsalStore(),d=r.read();
  await r.change(d.id,d.revision,{type:'next',lineup:d.lineup,awayLineup:d.awayLineup,serve:'ours'});
 });
 await score(0);
 for(let i=1;i<=5;i++){await send(rally('point'));if(i<5)await score(i);}
 await playing('matchWin');
 await viewer.waitForFunction(()=>['h264','jpeg'].includes(document.querySelector('[data-volley-fx-v7]')?.dataset.source),null,{timeout:8500}).catch(async e=>{console.error('Final effect',await fx.evaluate(el=>({...el.dataset})),qaMedia.map(u=>new URL(u).pathname));throw e;});
 assert.equal(await fx.isVisible(),true);
 await coach.evaluate(async()=>{
  const {rehearsalStore,rehearsalKey}=await import('/js/volleyball.js');
  const r=rehearsalStore(),d=r.read();
  const report=await r.finish(d.id,d.revision,{ours:{playerId:'test-a-2'},theirs:{playerId:'test-b-1'}});
  localStorage.setItem(rehearsalKey,JSON.stringify({...report.detail,revision:d.revision+1}));
 });
 await viewer.locator('.sport-award-title').first().waitFor();
 assert.equal(await viewer.locator('.sport-award-title').first().innerText(),'Игрок №2');
 assert.equal(await viewer.locator('.sport-award img[src*="/portrait/"]').count(),0);
 assert.equal(await viewer.evaluate(()=>window.v62GlCount),0);
 await playing('mvp');
 await viewer.waitForFunction(()=>['h264','jpeg'].includes(document.querySelector('[data-volley-fx-v7]')?.dataset.source),null,{timeout:8500});
 assert.deepEqual(errors,[]);assert.ok(qaMedia.length>0&&qaMedia.every(u=>new URL(u).pathname.startsWith('/icons/volley26-fx-v7/')));assert.deepEqual(outward,[]);
 const files=await readdir(root,{recursive:true});
 assert.equal(files.some(f=>/(?:^|\/)(?:tools|__volley_lab)(?:\/|$)|\.(?:wav|webm|mjs)$/i.test(f)),false,'QA artifact present in static release');
 assert.equal(files.filter(f=>f.endsWith('.mp4')).length,15);
 const raw=await readFile(root+'/live/index.html','utf8');assert.doesNotMatch(raw,/__teachappRehearsal|installRehearsal/);
 const plain=await browser.newContext({serviceWorkers:'block'});const rawFetch=[];
 await plain.route('**/live/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:raw}));
 const untouched=await plain.newPage();untouched.on('request',r=>rawFetch.push(r.url()));
 await untouched.goto(link);
 await untouched.getByText('Тестовый матч доступен на закрытом стенде',{exact:true}).waitFor();
 assert.equal(rawFetch.some(u=>u.includes('/icons/volley26-fx-v7/')),false);
 await plain.close();await context.close();
 console.log('PASS '+(wk?'WebKit':'Chromium')+': local scorer to spectator, live ace/timeout/undo/reconnect, attack/block/tip, set point/win, final win, late coach MVP, graphical frame, full V7 plate ('+liveFilm+'), local-only test plates, no external traffic/WebGL/private pictures; raw static refuses rehearsal');
}finally{
 await browser?.close();
 if(server.exitCode===null){server.kill();await once(server,'exit');}
}
