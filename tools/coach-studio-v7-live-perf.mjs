/* Real Chromium smoke: synthetic data in a temporary profile, no external network. */
import {createServer} from 'node:http';
import {readFile,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const root=resolve(process.env.TEACHAPP_QA_ROOT||process.cwd()),dir=resolve(process.env.TEACHAPP_QA_OUT||'artifacts/coach-studio-v7-live');await mkdir(dir,{recursive:true});
const profile=await mkdtemp(join(tmpdir(),'teachapp-browser-'));
const binaries=[process.env.CHROME_BIN,'google-chrome','google-chrome-stable','chromium','chromium-browser','C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].filter(Boolean);
const binary=binaries.find(p=>existsSync(p)||spawnSync(p,['--version'],{stdio:'ignore'}).status===0);
if(!binary)throw Error('Chromium / Chrome not found; set CHROME_BIN');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'};
// Instrument only what the localhost QA server serves; production files and
// browser globals remain unmodified in normal TeachApp. Fail on stale anchors.
const tap=(s,anchor,replacement)=>{
 if(s.split(anchor).length!==2)throw Error('Profiling anchor drift: '+anchor);
 return s.replace(anchor,replacement);
};
function instrument(path,source){
 if(path.endsWith('/js/volleyball.js')){
  source=tap(source,'const locked=fn=>locks?.request?locks.request(rehearsalKey,fn):Promise.resolve().then(fn);',
   'const locked=fn=>{const measured=()=>{globalThis.__v7Bench?.stage("lock-acquired");try{return fn();}finally{globalThis.__v7Bench?.stage("store-finished");}};return locks?.request?locks.request(rehearsalKey,measured):Promise.resolve().then(measured);};');
  source=tap(source,'const d=current(id,revision),next=event===null?undoEvent(d):appendEvent(d,event);return write({...next,revision:d.revision+1});',
   'const d=current(id,revision);globalThis.__v7Bench?.stage("store-read");const next=event===null?undoEvent(d):appendEvent(d,event);globalThis.__v7Bench?.stage("store-model");return write({...next,revision:d.revision+1});');
  source=tap(source,'replayDetailed(d);storage.setItem(rehearsalKey,JSON.stringify(d));return d;',
   'replayDetailed(d);globalThis.__v7Bench?.stage("store-validated");const raw=JSON.stringify(d);globalThis.__v7Bench?.stage("store-serialized");storage.setItem(rehearsalKey,raw);globalThis.__v7Bench?.stage("storage-written");return d;');
 }
 if(path.endsWith('/js/screens/match-protocol.js')){
  source=tap(source,'d=next;saving=false;if(stopped)return;',
   'globalThis.__v7Bench?.stage("controller-write-resolved");d=next;saving=false;if(stopped)return;');
  source=tap(source,"if(event?.type!=='clock')publish();after?.();draw();",
   "globalThis.__v7Bench?.stage('publish-start');if(event?.type!=='clock')publish();globalThis.__v7Bench?.stage('publish-queued');after?.();draw();globalThis.__v7Bench?.stage('draw-return');");
  source=tap(source,'const drawEpoch=++renderEpoch,s=V.replayDetailed(d),last=s.timeline.at(-1),won=s.sets.filter(x=>x.ours>x.theirs).length;',
   'globalThis.__v7Bench?.stage("draw-start");const drawEpoch=++renderEpoch,s=V.replayDetailed(d),last=s.timeline.at(-1),won=s.sets.filter(x=>x.ours>x.theirs).length;globalThis.__v7Bench?.stage("draw-model");');
  source=tap(source,"const layer=active&&!judgeMode?courtLayer:'lineup',layerData=courtLayerValues(s,layer,{set});",
   "const layer=active&&!judgeMode?courtLayer:'lineup';globalThis.__v7Bench?.stage('layer-start');const layerData=courtLayerValues(s,layer,{set});globalThis.__v7Bench?.stage('layer-computed');");
  source=tap(source,"  body.replaceChildren(el('div',{class:'vp-match-head'",
   "  globalThis.__v7Bench?.stage('court-built');body.replaceChildren(el('div',{class:'vp-match-head'");
 }
 return source;
}
const aggregate=values=>{
 if(!values.length)return null;
 const n=values.length,list=[...values].sort((a,b)=>a-b),round=x=>Math.round(x*100)/100;
 return {count:n,median:round((list[Math.floor((n-1)/2)]+list[Math.ceil((n-1)/2)])/2),p95:round(list[Math.ceil(n*.95)-1]),max:round(list.at(-1))};
};
let originUnavailable=false;
const server=createServer(async(req,res)=>{
 if(originUnavailable){res.destroy();return;}
 try{const u=new URL(req.url,'http://localhost'),path=resolve(root,'.'+decodeURIComponent(u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname));
  if(path!==root&&!path.startsWith(root+sep))throw Error('path');
  let data=await readFile(path);if(path.endsWith('/js/volleyball.js')||path.endsWith('/js/screens/match-protocol.js'))data=instrument(path,data.toString('utf8'));res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const proc=spawn(binary,['--headless=new','--lang=ru-RU','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
let ws,closed=false,traceComplete=null;const trace=[];const pending=new Map(),exceptions=[],report=[],registrations=new Map();
const wait=async(fn,label,timeout=20000)=>{const end=Date.now()+timeout;let last;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e.message;}await sleep(100);}throw Error(label+' timed out'+(last?': '+last:''));};
try{
 const port=await wait(async()=>Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]),'Chrome port');
 const page=await wait(async()=>{const a=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());return a.find(x=>x.type==='page');},'CDP target');
 ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
 let id=0;
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Tracing.dataCollected')trace.push(...m.params.value);if(m.method==='Tracing.tracingComplete')traceComplete?.();if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}if(m.method==='ServiceWorker.workerRegistrationUpdated')for(const registration of m.params.registrations)registrations.set(registration.scopeURL,registration);if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception?.description||''));};
 function send(method,params={}){return new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error('CDP timeout '+method));},30000);pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));});}
 async function evalJs(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
 const exists=selector=>evalJs('Boolean(document.querySelector('+JSON.stringify(selector)+'))');
 const ready=selector=>wait(()=>exists(selector),selector);
 const click=selector=>evalJs('(()=>{const n=document.querySelector('+JSON.stringify(selector)+');if(!n)throw Error("Missing selector");n.click();return true})()');
 const clickText=(selector,value)=>wait(()=>evalJs('(()=>{const n=[...document.querySelectorAll('+JSON.stringify(selector)+')].find(n=>n.textContent.trim()==='+JSON.stringify(value)+');if(!n)return false;n.click();return true})()'),value);
 async function closeSheet(){await evalJs('(async()=>{const u=await import("./js/ui.js");if(u.coachWorkspaceId()&&!u.isSheetOpen())u.closeCoachWorkspace();else u.closeSheet();return true})()');await sleep(350);}
 const expandCoach=title=>evalJs(`(()=>{const n=[...document.querySelectorAll('.coach-desk-disclosure > summary strong')].find(n=>n.textContent===${JSON.stringify(title)});if(!n)throw Error('Missing coach tools group');const d=n.closest('details');if(!d.open)d.querySelector('summary').click();return d.open})()`);
 async function nav(label){await click('.workspace-nav [aria-label="'+label+'"]');await sleep(120);}
 async function theme(value){await evalJs('(async()=>{const s=await import("./js/store.js"),v=await import("./js/screens/settings.js");await s.saveSettings({theme:'+JSON.stringify(value)+'});v.applyTheme('+JSON.stringify(value)+');return true})()');await sleep(100);}
 async function viewport(width,height){await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700||height<=520});await sleep(100);}
 async function capture(name){
  const g=await evalJs('(()=>{const w=innerWidth,doc=document.documentElement,nav=document.querySelector(".workspace-nav"),sheet=document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))");return {w,scroll:doc.scrollWidth,nav:nav?nav.getBoundingClientRect().toJSON():null,sheet:sheet?sheet.getBoundingClientRect().toJSON():null,theme:doc.dataset.theme}})()');
  assert.ok(g.scroll<=g.w+3,name+' document overflow '+JSON.stringify(g));
  if(g.nav)assert.ok(g.nav.left>=-2&&g.nav.right<=g.w+2,name+' navigation outside viewport');
  if(g.sheet)assert.ok(g.sheet.left>=-2&&g.sheet.right<=g.w+2,name+' sheet outside viewport');
  const s=await send('Page.captureScreenshot',{format:'png',fromSurface:true});await writeFile(join(dir,name+'.png'),Buffer.from(s.data,'base64'));report.push({name,...g});console.log('UI PASS '+name+' '+g.w+'px '+g.theme);
 }
 await send('Page.enable');await send('Runtime.enable');await send('Network.enable');

 await send('Network.setBlockedURLs',{urls:['https://*']});
 await send('Performance.enable');
 await send('Network.setBypassServiceWorker',{bypass:true});
 const isTrace=process.argv.includes('--trace'),isSoak=process.argv.includes('--soak');
 if(isSoak)await send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
  const live=new Set(),set=window.setInterval.bind(window),clear=window.clearInterval.bind(window);
  window.__v7TimerQA=live;
  window.setInterval=function(...args){
   const id=set(...args);
   if(new Error().stack.includes('/js/screens/match-protocol.js'))live.add(id);
   return id;
  };
  window.clearInterval=function(id){live.delete(id);return clear(id);};
 })()`});
 const cycles=Number(process.env.TEACHAPP_LIVE_TRIALS||3);
 assert.ok(Number.isInteger(cycles)&&cycles>=1&&cycles<=8,'trials 1–8');
 const browser=await send('Browser.getVersion');
 await viewport(390,844);await send('Page.navigate',{url:origin+'/index.html'});await ready('.workspace-nav');
 await clickText('.workspace-option','Тренер');await ready('.coach-desk');await theme('dark');
 await evalJs('(async()=>{const C=await import("./js/coach.js");await C.saveTeam({name:"Синтетическая команда для LIVE QA"});return true;})()');
 await send('Page.reload',{ignoreCache:true});await ready('.coach-desk');await ready('.workspace-nav [aria-label="Матчи"]');
 await evalJs(`(()=>{
  window.__v7Bench={sample:null,tasks:[],turns:0,stage(name){
   const sample=this.sample;if(sample&&!(name in sample))sample[name]=performance.now();
  }};
  const c=window.__v7Bench;
  c.long=new PerformanceObserver(list=>c.tasks.push(...list.getEntries().map(e=>({start:e.startTime,duration:e.duration,name:e.name,attribution:e.attribution.map(a=>a.containerType)}))));
  c.long.observe({type:'longtask',buffered:false});
  return true;
 })()`);
 const results=[];
 async function begin(effects){
  await viewport(390,844);
  try{await nav('Матчи');}catch(e){
   console.error('NAV QA state',await evalJs('({work:document.documentElement.dataset.workspace,page:document.documentElement.dataset.coachPage,labels:[...document.querySelectorAll(".workspace-nav [aria-label]")].map(x=>x.getAttribute("aria-label")),path:location.pathname})'));throw e;
  }await expandCoach('Подготовка и завершение матча');
  await clickText('.coach-desk button','Тестовый LIVE-матч');await ready('.sheet.show');
  if(await evalJs('Boolean([...document.querySelectorAll(".sheet.show button")].find(b=>b.textContent==="Удалить тест и начать заново"))')){
   await clickText('.sheet.show button','Удалить тест и начать заново');await clickText('.dialog-backdrop.show button','Удалить');
  }
  await clickText('.sheet.show button','Начать тест · до 25 очков');await ready('.vp-board-score');
  await click('[data-judge-toggle]');await viewport(844,390);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:effects==='normal'?'no-preference':'reduce'}]});
  await evalJs(`(()=>{
   document.getElementById('qa-extra-effects')?.remove();
   if(${JSON.stringify(effects)}==='flat'){
    const n=document.createElement('style');n.id='qa-extra-effects';
    n.textContent='.cs-live-arena,.cs-live-arena :is(.cs-live-scorecard,.vp-mini-court,.vp-mini-player,.vp-mini-number,.vp-board-points button),.cs-live-arena *::before,.cs-live-arena *::after{box-shadow:none!important;text-shadow:none!important;background-image:none!important;animation:none!important;transition:none!important;filter:none!important;}';
    document.head.append(n);
   }
   const c=window.__v7Bench;c.mo?.disconnect();c.tasks.length=0;c.turns=0;
   const body=document.querySelector('.vp-live-studio');
   c.mo=new MutationObserver(list=>{if(list.some(m=>m.target===body))c.turns++;});
   c.mo.observe(body,{childList:true});
   return true;
  })()`);
 }
 async function takePoints(num){
  const samples=[];
  for(let n=1;n<=num;n++){
   const step=await evalJs(`new Promise((resolve,reject)=>{
    const c=window.__v7Bench,sample={};c.sample=sample;
    const watch=new MutationObserver(()=>{
     if(document.querySelector('.vp-score-side.ours .vp-score-number')?.textContent!==${JSON.stringify(String(n))})return;
     watch.disconnect();clearTimeout(timer);c.stage('dom-commit');
     requestAnimationFrame(()=>{c.stage('next-frame');performance.mark('v7:frame');c.sample=null;resolve(sample);});
    });
    const timer=setTimeout(()=>{watch.disconnect();c.sample=null;reject(Error('point did not update ${n}'));},5000);
    watch.observe(document.querySelector('.vp-live-studio'),{childList:true,subtree:true});
    c.stage('click');performance.mark('v7:click');document.querySelector('.vp-board-points .vp-ours').click();
   })`);
   assert.ok(step['court-built']>=step['draw-model']&&step['storage-written']>=step['store-validated'],JSON.stringify(step));
   samples.push(step);await sleep(360);
  }
  return samples;
 }
 async function run(effects,index){
  await begin(effects);
  const started=await evalJs('performance.now()');
  if(isTrace)await send('Tracing.start',{categories:'devtools.timeline,blink.user_timing,toplevel',options:'record-as-much-as-possible',transferMode:'ReportEvents'});
  const first=await takePoints(25);
  await clickText('.cs-workspace-page button','Начать партию');await ready('.vp-board-points');
  const second=await takePoints(25);await ready('.cs-mvp-selection');
  const ended=await evalJs('performance.now()');
  if(isTrace){const finished=new Promise(r=>{traceComplete=r});await send('Tracing.end');await finished;}
  const points=[...first,...second];
  const metrics={};
  for(const [name,from,to] of [
   ['clickToFrame','click','next-frame'],['clickToDom','click','dom-commit'],['domToFrame','dom-commit','next-frame'],
   ['waitForLocalLockAndController','click','lock-acquired'],['readAndValidateDraft','lock-acquired','store-read'],
   ['applyRallyAndCheck','store-read','store-model'],['validateResultingDraft','store-model','store-validated'],
   ['serializeStorage','store-validated','store-serialized'],['writeLocalStorage','store-serialized','storage-written'],
   ['waitForControllerPromise','store-finished','controller-write-resolved'],['schedulePublishLocalTest','publish-start','publish-queued'],
   ['replayForScreen','draw-start','draw-model'],['courtLayerStats','layer-start','layer-computed'],
   ['scoreAndCourtNodeBuild','layer-computed','court-built'],['attachAndSecondaryUI','court-built','draw-return']
  ])metrics[name]=aggregate(points.map(p=>p[to]-p[from]).filter(Number.isFinite));
  const stats=await evalJs('({tasks:window.__v7Bench.tasks.slice(),turns:window.__v7Bench.turns})');
  stats.tasks=stats.tasks.filter(t=>t.start>=started&&t.start<=ended);
  const current={effects,index,scenarioMs:Math.round(ended-started),metrics,longTasks:stats.tasks,rootUpdates:stats.turns,points};
  results.push(current);
  console.log('TRIAL',effects,index,JSON.stringify({input:metrics.clickToFrame,local:metrics.clickToDom,draw:metrics.replayForScreen,scenarioMs:current.scenarioMs,longTasks:stats.tasks.length,rootUpdates:stats.turns}));
  await closeSheet();
  if(isTrace){
   const marks=trace.filter(x=>x.name==='v7:click'||x.name==='v7:frame').sort((a,b)=>a.ts-b.ts);
   const renderer=marks.find(x=>x.name==='v7:click');
   const windows=marks.filter(x=>x.ph==='I'||x.ph==='i'||x.ph==='R');
   const categories=['Layout','UpdateLayoutTree','Paint','PrePaint','CompositeLayers','RunTask','FunctionCall','EventDispatch'];
   const complete=trace.filter(x=>x.ph==='X'&&x.pid===renderer?.pid&&x.tid===renderer?.tid&&categories.includes(x.name)&&Number.isFinite(x.dur));
   const phase=Object.fromEntries(categories.map(name=>[name,aggregate(complete.filter(x=>x.name===name).map(x=>x.dur/1000))]));
   await writeFile(join(dir,'live-trace.json'),JSON.stringify({
    conditions:'separate diagnostic trace trial, not pooled into main timings',renderer:renderer?{pid:renderer.pid,tid:renderer.tid}:null,
    marks:windows.map(({name,ts})=>({name,ts})),phase,entries:complete.map(({name,ts,dur})=>({name,ts,dur}))
   },null,2));
  }
 }
 if(isSoak){
  await send('HeapProfiler.enable');
  const get=async()=>{
   await send('HeapProfiler.collectGarbage');
   const m=Object.fromEntries((await send('Performance.getMetrics')).metrics.map(({name,value})=>[name,value]));
   return {heap:m.JSHeapUsedSize,nodes:m.Nodes,listeners:m.JSEventListeners,activeLiveIntervals:await evalJs('window.__v7TimerQA.size')};
  };
  const cycles=[];
  for(let i=0;i<3;i++){
   await begin('normal');
   const before=await get();
   assert.equal(before.activeLiveIntervals,2);
   await click('.vp-timeout-button[data-timeout-side=ours]');await ready('[data-timeout-remaining]');
   await clickText('.vp-timeout-screen button','Закончить тайм-аут');
   await wait(()=>evalJs('!document.querySelector("[data-timeout-remaining]")&&document.activeElement?.dataset.timeoutSide==="ours"'),'timeout returns focus');
   const score=await takePoints(5);
   const idleStarted=performance.now();
   await sleep(Number(process.env.TEACHAPP_LIVE_IDLE_MS||30000));
   const idleMs=Math.round(performance.now()-idleStarted);
   assert.equal(await evalJs('document.querySelector(".vp-score-side.ours .vp-score-number")?.textContent'),'5','idle does not mutate score');
   const after=await get();assert.equal(after.activeLiveIntervals,2);
   await closeSheet();const closed=await get();assert.equal(closed.activeLiveIntervals,0);
   cycles.push({before,after,closed,idleMs,actions:score.length+2});console.log('SOAK',i+1,JSON.stringify(cycles.at(-1)));
  }
  assert.deepEqual(exceptions,[]);
  await writeFile(join(dir,'live-soak.json'),JSON.stringify({browser:browser.product,cycles,notes:'Three locally reopened synthetic matches, terminal score not published. Timers tracked from normal match-protocol callsites only. Short idle, not multi-hour qualification.'},null,2));
 }else if(isTrace)await run('normal',1);
 else {
  for(let i=1;i<=cycles;i++)await run(i%2===0?'flat':'normal',i);
  for(let i=1;i<=cycles;i++)await run(i%2===0?'normal':'flat',cycles+i);
 }
 assert.deepEqual(exceptions,[],'no unhandled exceptions');
 if(!isSoak)await writeFile(join(dir,isTrace?'live-trace-profile.json':'live-profile.json'),JSON.stringify({
  browser:browser.product,viewport:'844×390',notes:'Headless Chromium, sequential trials, 50 real UI actions each, fresh synthetic rehearsal, no screenshots during timing; gated no network. Local save is localStorage; public sync disabled. Not field INP. Flat mode is a lab-only CSS/motion ablation.',results
 },null,2));
}finally{
 ws?.close();proc.kill();server.close();server.closeAllConnections?.();
 await sleep(500);await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100}).catch(()=>{});
}
