/* Run the installed viewer shell, not the teacher PWA, against synthetic SSE. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
const root=process.cwd(),prefix='/teachapp/';
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.png':'image/png'};
const server=createServer(async (req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(!path.startsWith(prefix))throw Error();
  if(path===prefix+'live/index.html'){
   res.writeHead(308,{Location:prefix+'live/'+new URL(req.url,'http://localhost').search}).end();return;
  }
  const file=resolve(root,decodeURIComponent(path.slice(prefix.length))+(path.endsWith('/')?'index.html':''));
  if(!file.startsWith(root+sep))throw Error();
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(bytes);
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port,base=origin+prefix,engine=process.argv.includes('--chromium')?'chromium':'webkit';
let browser,context;
try{
 browser=engine==='chromium'?await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}):await webkit.launch();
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
 const url=base+'live/';
 const wait=()=>page.waitForFunction(()=>!!window.viewerStream);
 const now=Date.now(),next={id:'fresh',opponent:'Команда гостей',startAt:now+7200000};
 const match={id:'synthetic',opponent:'Вымышленный соперник',startedAt:now-120000,status:'live',set:1,score:{ours:22,theirs:18},setsWon:{ours:0,theirs:0},serve:'ours'};
 const snap=(m,t)=>({schema:1,team:'Гимназия №26',updatedAt:now+t,schedule:[next],match:m});
 const feed=v=>page.evaluate(value=>window.viewerStream.feed(value),v);
 const saved=page.getByText('Сохранённые данные · не LIVE',{exact:true});
 await page.goto(url);await wait();
 const sw=await page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;return {scope:r.scope,script:r.active.scriptURL};});
 assert.deepEqual(sw,{scope:url,script:url+'fan-sw.js'});
 const manifest=await page.locator('link[rel=manifest]').getAttribute('href');
 assert.equal(manifest,url+'fan-viewer.webmanifest');
 assert.equal((await context.request.get(manifest)).status(),200);
 await feed(snap(match,0));await page.locator('[data-score-side="ours"]').first().waitFor();
 await page.locator('#fan-notices summary').click();await page.getByLabel('Завершение партии',{exact:true}).check();
 const setEnd=snap({...match,status:'break',setsWon:{ours:1,theirs:0},score:{ours:25,theirs:19}},100);
 await feed(setEnd);await page.locator('#fan-notice').filter({hasText:'Партия 1 завершена'}).waitFor();
 await page.getByRole('button',{name:'Расписание',exact:true}).click();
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
 assert.equal(await page.evaluate(async (base)=>!!await navigator.serviceWorker.getRegistration(base),base),false);
 assert.deepEqual(errors,[]);
 console.log(engine.toUpperCase()+' VIEWER PWA PASS: separate scope, branded manifest, notices, mobile layout, offline reload, reconnection and revocation');
}finally{await context?.close();await browser?.close();await new Promise(r=>server.close(r));}
