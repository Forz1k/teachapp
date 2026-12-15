/* Real Chromium smoke: synthetic data in a temporary profile, no external network. */
import {createServer} from 'node:http';
import {readFile,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const root=process.cwd(),dir=resolve(process.env.TEACHAPP_QA_OUT||'artifacts/coach-studio-v6-soak');await mkdir(dir,{recursive:true});
const profile=await mkdtemp(join(tmpdir(),'teachapp-browser-'));
const binaries=[process.env.CHROME_BIN,'google-chrome','google-chrome-stable','chromium','chromium-browser','C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].filter(Boolean);
const binary=binaries.find(p=>existsSync(p)||spawnSync(p,['--version'],{stdio:'ignore'}).status===0);
if(!binary)throw Error('Chromium / Chrome not found; set CHROME_BIN');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'};
let originUnavailable=false;
const server=createServer(async(req,res)=>{
 if(originUnavailable){res.destroy();return;}
 try{const u=new URL(req.url,'http://localhost'),path=resolve(root,'.'+decodeURIComponent(u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname));
  if(path!==root&&!path.startsWith(root+sep))throw Error('path');
  const data=await readFile(path);res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const proc=spawn(binary,['--headless=new','--lang=ru-RU','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
let ws,closed=false;const pending=new Map(),exceptions=[],report=[],registrations=new Map();
const wait=async(fn,label,timeout=20000)=>{const end=Date.now()+timeout;let last;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e.message;}await sleep(100);}throw Error(label+' timed out'+(last?': '+last:''));};
try{
 const port=await wait(async()=>Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]),'Chrome port');
 const page=await wait(async()=>{const a=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());return a.find(x=>x.type==='page');},'CDP target');
 ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
 let id=0;
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}if(m.method==='ServiceWorker.workerRegistrationUpdated')for(const registration of m.params.registrations)registrations.set(registration.scopeURL,registration);if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception?.description||''));};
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
 await viewport(844,390);
 await send('Page.navigate',{url:origin+'/index.html'});await ready('.workspace-nav');
 await clickText('.workspace-option','Тренер');await ready('.coach-desk');
 await nav('Матчи');if(await exists('.coach-desk-disclosure'))await expandCoach('Подготовка и завершение матча').catch(()=>{});
 await clickText('.coach-desk button','Тестовый LIVE-матч');await ready('.sheet.show');
 await evalJs(`(()=>{const n=[...document.querySelectorAll('.sheet.show select')].find(x=>[...x.options].some(o=>o.textContent==='До трёх побед'));if(!n)throw Error('format');n.value='5';n.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
 await clickText('.sheet.show button','Начать тест · до 25 очков');await ready('.vp-board-score');
 await click('[data-judge-toggle]');await ready('.coach-live-judge');
 const checkpoints=[];
 const markMetrics=async name=>{
   await send('HeapProfiler.collectGarbage');
   const raw=Object.fromEntries((await send('Performance.getMetrics')).metrics.map(({name,value})=>[name,value]));
   checkpoints.push({name,ms:performance.now(),events:await evalJs('JSON.parse(localStorage.getItem("teachapp.live.rehearsal.v1")).events.length'),nodes:raw.Nodes,jsHeapBytes:raw.JSHeapUsedSize,listeners:raw.JSEventListeners});
   console.log(checkpoints.at(-1));
 };
 let scoreTaps=0;
 const setSize=[25,25,25,25,15];
 for(let set=0;set<setSize.length;set++){
  if(set===4){
   await markMetrics('before 75s idle, active fifth set');
   await sleep(75000);
   await markMetrics('after 75s idle, active fifth set');
   assert.equal(checkpoints.at(-2).events,checkpoints.at(-1).events);
  }
  const side=set%2===0?'ours':'theirs';
  for(let n=1;n<=setSize[set];n++){
   await click('.vp-board-points .vp-'+side);
   await wait(()=>evalJs('document.querySelector(".vp-score-side.'+side+' strong")?.textContent==='+JSON.stringify(String(n))),'confirmed point '+n,5600);
   scoreTaps++;await sleep(390);
  }
  if(set<4){
   await ready('.cs-next-set');await clickText('.cs-workspace-page button','Начать партию');await ready('.vp-board-points');
  }
  if(set===0)await markMetrics('after first set');
 }
 assert.equal(scoreTaps,115);await ready('.cs-mvp-selection');await capture('844-after-115-clicks');
 await evalJs(`(()=>{for(const n of document.querySelectorAll('.cs-mvp-selection select')){n.value='none';n.dispatchEvent(new Event('change'));}return true;})()`);
 await clickText('.cs-workspace-page button','Подтвердить MVP и сохранить матч');await ready('.cs-result-saved');
 assert.ok(await evalJs('document.querySelector(".cs-result-hero").textContent.includes("3 : 2")'));
 await capture('844-finished-five-sets');await markMetrics('after save');
 await writeFile(join(dir,'soak.json'),JSON.stringify({scoreTaps,idleMs:75000,checkpoints},null,2));
 console.log('V6 EXTENDED LIVE PASS · five sets, 115 points, 75 seconds active idle and saved 3:2');
}finally{
 await writeFile(join(dir,'report.json'),JSON.stringify({screens:report,exceptions},null,2));
 ws?.close();proc.kill();if(!closed){server.close();server.closeAllConnections?.();}
 await sleep(500);await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100}).catch(()=>{});
}
