/* Run the installed viewer shell, not the teacher PWA, against synthetic SSE. */
import assert from 'node:assert/strict';
import {createServer as createHttp} from 'node:http';
import {createServer as createHttps} from 'node:https';
import {connect} from 'node:net';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {extname,join,resolve,sep} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import gateway from '../server/public-domain-gateway.mjs';
const root=process.cwd(),prefix='/teachapp/',custom=process.argv.includes('--custom-domain');
const viewerHost='live.myteachapp.ru',viewerOrigin='https://'+viewerHost;
const engine=custom||process.argv.includes('--chromium')?'chromium':'webkit';
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp'};
const upstream='https://forz1k.github.io';
async function pages(request,method='GET'){
 try{
  const path=request.pathname;
  if(!path.startsWith(prefix))return new Response(null,{status:404});
  if(path===prefix+'live/index.html')return new Response(null,{status:308,headers:{Location:prefix+'live/'+request.search}});
  const file=resolve(root,decodeURIComponent(path.slice(prefix.length))+(path.endsWith('/')?'index.html':''));
  if(!file.startsWith(root+sep))throw Error();
  const bytes=await readFile(file);
  return new Response(method==='HEAD'?null:bytes,{headers:{'Content-Type':types[extname(file)]||'application/octet-stream'}});
 }catch{return new Response(null,{status:404});}
}
const originalFetch=globalThis.fetch;
if(custom)globalThis.fetch=async (input,opts)=>{
 const request=new URL(input);
 assert.equal(request.origin,upstream,'Synthetic gateway must not contact a production origin');
 return pages(request,opts.method);
};
const handler=async(req,res)=>{
 try{
  const url=new URL(req.url,custom?viewerOrigin:'http://localhost');
  const response=custom?await gateway.fetch(new Request(url,{method:req.method,headers:req.headers})):await pages(url,req.method);
  res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
 }catch{if(!res.headersSent)res.writeHead(500);res.end();}
};
let certDir,server;
if(custom){
 certDir=await mkdtemp(join(tmpdir(),'teachapp-viewer-tls-'));
 const key=join(certDir,'local-key.pem'),cert=join(certDir,'local-cert.pem');
 try{
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN='+viewerHost,'-addext','subjectAltName=DNS:'+viewerHost,'-keyout',key,'-out',cert],{stdio:'ignore'});
  server=createHttps({key:await readFile(key),cert:await readFile(cert)},handler);
 }catch(e){globalThis.fetch=originalFetch;await rm(certDir,{recursive:true,force:true});throw e;}
}else server=createHttp(handler);
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const port=server.address().port,base=custom?viewerOrigin+'/':'http://127.0.0.1:'+port+prefix;
// Map only the real viewer hostname to our loopback HTTPS fixture. Never
// access a real public match, authentication, or publication from this test.
const proxy=custom?createHttp((req,res)=>res.writeHead(502).end()):null;
if(proxy){
 proxy.on('connect',(req,client,head)=>{
  if(req.url!==viewerHost+':443'){client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');return;}
  const backend=connect(port,'127.0.0.1',()=>{
   client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
   if(head.length)backend.write(head);
   backend.pipe(client).pipe(backend);
  });
  backend.on('error',()=>client.destroy());client.on('error',()=>backend.destroy());
  client.on('close',()=>backend.destroy());backend.on('close',()=>client.destroy());
 });
 await new Promise(r=>proxy.listen(0,'127.0.0.1',r));
}
let browser,context;
try{
 const executable=process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{};
 const localDomain=proxy?{args:['--ignore-certificate-errors'],proxy:{server:'http://127.0.0.1:'+proxy.address().port}}:{};
 browser=engine==='chromium'?await chromium.launch({...executable,...localDomain}):await webkit.launch();
 context=await browser.newContext({...devices[engine==='webkit'?'iPhone 13':'Pixel 7'],locale:'ru-RU',serviceWorkers:'allow',reducedMotion:'reduce'});
 await context.addInitScript(()=>{
  window.EventSource=class{
   constructor(){window.viewerStream=this;this.events=new Map();setTimeout(()=>this.onopen?.(),0);}
   addEventListener(name,fn){this.events.set(name,fn);}
   close(){}
   feed(data){this.events.get('put')?.({type:'put',data:JSON.stringify({path:'/',data})});}
  };
 });
 const page=await context.newPage(),errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 const url=custom?base:base+'live/';
 const wait=()=>page.waitForFunction(()=>!!window.viewerStream);
 const now=Date.now(),next={id:'fresh',opponent:'Команда гостей',startAt:now+7200000};
 const match={id:'synthetic',opponent:'Вымышленный соперник',startedAt:now-120000,status:'live',set:1,score:{ours:22,theirs:18},setsWon:{ours:0,theirs:0},serve:'ours'};
 const snap=(m,t)=>({schema:1,team:'Гимназия №26',updatedAt:now+t,schedule:[next],match:m});
 const feed=v=>page.evaluate(value=>window.viewerStream.feed(value),v);
 const saved=page.getByText('Сохранённые данные · не LIVE',{exact:true});
 await page.goto(url);await wait();
 await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration(location.href))?.active,null,{timeout:20000});
 const sw=await page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;return {scope:r.scope,script:r.active.scriptURL};});
 assert.deepEqual(sw,{scope:url,script:url+'fan-sw.js'});
 const manifest=await page.locator('link[rel=manifest]').getAttribute('href');
 assert.equal(manifest,url+'fan-viewer.webmanifest');
 const fetchPage=source=>page.evaluate(async source=>{
  const r=await fetch(source,{cache:'no-store'});return {status:r.status,type:r.headers.get('Content-Type'),data:r.headers.get('Content-Type')?.includes('manifest')?await r.json():null};
 },source);
 const installManifest=await fetchPage(manifest);
 assert.equal(installManifest.status,200);assert.match(installManifest.type,/^application\/manifest\+json/);
 for(const key of ['scope','id','start_url'])assert.equal(new URL(installManifest.data[key],manifest).href,url);
 for(const icon of installManifest.data.icons)assert.deepEqual(await fetchPage(new URL(icon.src,manifest).href),{status:200,type:'image/png',data:null});
 assert.match((await fetchPage(url+'fan-sw.js')).type,/^(?:application|text)\/javascript/);
 assert.equal(await page.locator('#fan-install a[href^="https://forz1k.github.io"]').count(),0);
 // A newly activated worker does not claim an already open first visit.
 await page.reload();
 await page.waitForFunction(script=>navigator.serviceWorker.controller?.scriptURL===script,url+'fan-sw.js');
 if(custom){
  assert.equal((await fetchPage(url+'sw.js')).status,404);
  assert.equal((await fetchPage(url+'manifest.webmanifest')).status,404);
  const cdp=await context.newCDPSession(page);
  try{
   assert.deepEqual((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors,[]);
  }finally{await cdp.detach();}
 }
 await wait();
 const scheduled={...next,startAt:now+60_000};
 const prep=(state,fixture=scheduled)=>({...snap(null,0),schedule:[fixture],preMatch:{state,opponent:fixture.opponent,scheduledId:fixture.id,expiresAt:now+120_000}});
 await feed(prep('toss'));await page.getByRole('heading',{name:'Идёт жеребьёвка'}).waitFor();
 await page.getByText('До времени по расписанию',{exact:true}).waitFor();
 assert.equal(await page.locator('[data-score-side],.status-pill.live').count(),0);
 await feed(prep('ready',{...scheduled,startAt:now-1000}));await page.getByRole('heading',{name:'Матч подготовлен'}).waitFor();
 assert.equal(await page.getByText('До времени по расписанию',{exact:true}).count(),0);
 assert.equal(await page.locator('[data-score-side],.status-pill.live').count(),0);
 await feed(snap(match,0));await page.locator('[data-score-side="ours"]').first().waitFor();
 await page.locator('#fan-notices summary').click();await page.getByLabel('Завершение партии',{exact:true}).check();
 const setEnd=snap({...match,status:'break',setsWon:{ours:1,theirs:0},score:{ours:25,theirs:19}},100);
 await feed(setEnd);await page.locator('#fan-notice').filter({hasText:'Партия 1 завершена'}).waitFor();
 const menu=page.locator('#volley26-menu');
 if(await menu.isVisible()){
  assert.equal(await menu.getAttribute('aria-expanded'),'false');
  await menu.click();
  assert.equal(await menu.getAttribute('aria-expanded'),'true');
 }
 await page.getByRole('navigation',{name:'Разделы портала'}).getByRole('button',{name:'Матчи',exact:true}).click();
 await page.getByRole('navigation',{name:'Разделы матчей'}).getByRole('button',{name:'Предстоящие',exact:true}).click();
 await page.getByRole('button',{name:'Скачать расписание (.ics)',exact:true}).waitFor();
 const tooWide=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2);assert.equal(tooWide,false);
 if(process.env.VIEWER_PROOF)await page.screenshot({path:process.env.VIEWER_PROOF,fullPage:true});
 // Both a warm loss and a cold offline launch must use the reduced snapshot.
 await context.setOffline(true);
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await saved.waitFor();await page.getByText('25:19',{exact:true}).waitFor();
 if(process.env.VIEWER_OFFLINE_PROOF)await page.screenshot({path:process.env.VIEWER_OFFLINE_PROOF,fullPage:true});
 await page.reload({waitUntil:'domcontentloaded'});await saved.waitFor();
 await page.goto(url+'index.html?fixture=fresh',{waitUntil:'domcontentloaded'});await saved.waitFor();
 assert.equal(await page.locator('[data-score-side]').count(),0);
 assert.equal(await page.locator('#fan-notice').isVisible(),false);
 await context.setOffline(false);await page.evaluate(()=>window.dispatchEvent(new Event('online')));await wait();
 await saved.waitFor(); // Opening a socket alone does not confirm the saved score.
 await feed(setEnd);await saved.waitFor({state:'hidden'});
 assert.equal(await page.locator('#fan-notice').isVisible(),false,'reconnect does not replay a set');
 await feed(null);await page.getByText('Страница пока не опубликована',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>localStorage.getItem('teachapp:viewer-public-summary:v1')),null);
 if(custom)assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL),url+'fan-sw.js');
 else assert.equal(await page.evaluate(async (base)=>!!await navigator.serviceWorker.getRegistration(base),base),false);
 assert.deepEqual(errors,[]);
 console.log(engine.toUpperCase()+(custom?' CUSTOM DOMAIN':' PAGES')+' VIEWER PWA PASS: separate scope, branded manifest, notices, mobile layout, offline reload, reconnection and revocation');
}finally{await context?.close();await browser?.close();if(proxy)await new Promise(r=>proxy.close(r));await new Promise(r=>server.close(r));globalThis.fetch=originalFetch;if(certDir)await rm(certDir,{recursive:true,force:true});}
