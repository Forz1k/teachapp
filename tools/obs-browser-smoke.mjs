/* Actual OBS HTML and teacher-worker navigation, synthetic EventSource, no external network. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {chromium} from 'playwright';
const root=resolve(process.argv[2]||process.cwd()),prefix='/teachapp/';
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(!path.startsWith(prefix))throw Error('invalid path');
  if(path===prefix+'test-install.html'){res.writeHead(200,{'Content-Type':'text/html'}).end('<p>Worker harness</p>');return;}
  const file=resolve(root,'.'+decodeURIComponent(path.slice(prefix.length-1)+(path.endsWith('/')?'index.html':'')));
  if(!file.startsWith(root+sep))throw Error('invalid path');
  res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(await readFile(file));
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
let b;
try{
 b=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 const ctx=await b.newContext({viewport:{width:320,height:240}});
 const outgoing=[];
 await ctx.route('**/*',r=>{
  const url=r.request().url();
  if(new URL(url).origin===origin)return r.continue();
  outgoing.push(url);return r.abort();
 });
 await ctx.addInitScript(()=>{
  window.EventSource=class{
   constructor(url,options){window.obsStream=this;this.url=url;this.options=options;this.events=new Map();setTimeout(()=>this.onopen?.(),0);}
   addEventListener(name,fn){this.events.set(name,fn);}
   close(){}
   feed(data){this.events.get('put')?.({type:'put',data:JSON.stringify({path:'/',data})});}
  };
 });
 const p=await ctx.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(origin+prefix+'test-install.html');
 await p.evaluate(async()=>{await navigator.serviceWorker.register('/teachapp/sw.js');await navigator.serviceWorker.ready;});
 const url=origin+prefix+'live/obs.html';
 await p.goto(url);
 await p.waitForFunction(()=>window.obsStream);
 const source=await p.evaluate(()=>({url:window.obsStream.url,options:window.obsStream.options,controller:navigator.serviceWorker.controller?.scriptURL}));
 assert.equal(source.controller,origin+prefix+'sw.js');
 assert.match(source.url,/^https:\/\/teachapp-96626-default-rtdb\.europe-west1\.firebasedatabase\.app\/publicTeams\/[^/]+\/[^/]+\.json$/);
 assert.equal(source.options.withCredentials,false);
 assert.equal(await p.title(),'Гимназия №26 · Табло OBS');
 const now=Date.now();
 await p.evaluate(data=>window.obsStream.feed(data),{schema:1,team:'Гимназия №26',updatedAt:now,match:{id:'demo',opponent:'Команда гостей с очень длинным названием',startedAt:now-120000,status:'live',set:2,setsWon:{ours:1,theirs:0},score:{ours:27,theirs:25},serve:'ours'}});
 assert.equal(await p.locator('[data-score=ours]').textContent(),'27');
 assert.equal(await p.locator('[data-status]').textContent(),'LIVE');
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
 await p.evaluate(()=>window.obsStream.onerror());
 assert.equal(await p.locator('[data-status]').textContent(),'НЕТ СВЯЗИ');
 assert.equal(await p.locator('[data-score=ours]').textContent(),'27');
 await p.evaluate(()=>window.obsStream.events.get('cancel')());
 assert.equal(await p.locator('[data-score=ours]').textContent(),'—');
 assert.equal(await p.locator('[data-status]').textContent(),'ЭФИР НЕДОСТУПЕН');
 await p.goto(url+'?db=https://evil.example');
 assert.equal(await p.locator('[data-status]').textContent(),'НЕКОРРЕКТНАЯ ССЫЛКА');
 assert.equal(await p.evaluate(()=>Boolean(window.obsStream)),false);
 assert.deepEqual(outgoing,[]);
 assert.deepEqual(errors,[]);
 console.log('OBS CHROMIUM PASS: real narrow transparent scoreboard, teacher worker navigation, score, stale state, revoke, no external network');
}finally{await b?.close();await new Promise(r=>server.close(r));}
