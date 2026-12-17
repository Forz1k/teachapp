import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {portraitDerivatives as frames} from './portrait-derivative-fixtures.mjs';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url));
const server=createServer(async(req,res)=>{
 if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});return res.end('<!doctype html><title>Synthetic private portraits</title>');}
 if(!/^\/(js|tools)\/[a-zA-Z0-9._/-]+$/.test(req.url)||req.url.includes('..')){res.writeHead(404);return res.end();}
 try{const source=await readFile(resolve(root,'.'+req.url));res.writeHead(200,{'Content-Type':'text/javascript'});res.end(source);}catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM,args:['--no-sandbox','--disable-background-networking']});
try{
 const ctx=await browser.newContext();await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const page=await ctx.newPage();await page.goto(origin);
 const opts={slot:crypto.randomUUID(),team:'synthetic-team',player:'synthetic-person',owner:'synthetic-coach',password:'isolated test passphrase'};
 const write=await page.evaluate(async({opts,frames})=>{
  const {coachProtectedPortraitLab}=await import('/tools/coach-protected-portrait-lab.mjs');
  const variants=[];
  for(const [i,width] of [96,256,512,1024].entries())variants.push({width,height:width*5/4,blob:new Blob([Uint8Array.from(atob(frames[i]),c=>c.charCodeAt(0))],{type:'image/webp'})});
  return coachProtectedPortraitLab({indexedDB,permitted:()=>true}).save({...opts,expectedGeneration:null,portrait:{crop:{x:51,y:30,zoom:110},variants}});
 },{opts,frames});assert.ok(write);
 await page.reload();
 const got=await page.evaluate(async opts=>{
  const {coachProtectedPortraitLab}=await import('/tools/coach-protected-portrait-lab.mjs');
  const lab=coachProtectedPortraitLab({indexedDB,permitted:()=>true}),opened=await lab.load(opts);
  const pictures=await Promise.all(opened.portrait.variants.map(async x=>{const bmp=await createImageBitmap(x.blob);try{return [bmp.width,bmp.height];}finally{bmp.close();}}));
  const raw=await new Promise((ok,fail)=>{const rq=indexedDB.open('teachapp-portrait-at-rest-lab');rq.onerror=()=>fail(rq.error);rq.onsuccess=()=>{const db=rq.result,t=db.transaction('encrypted'),item=t.objectStore('encrypted').get(opts.slot);t.oncomplete=()=>{db.close();ok(item.result);};};});
  const noPlain=Object.keys(raw).length===1&&!/synthetic-(team|person|coach)/.test(raw.sealed);
  return {pictures,noPlain,crop:opened.portrait.crop,generation:opened.generation};
 },opts);
 assert.deepEqual(got,{pictures:[[96,120],[256,320],[512,640],[1024,1280]],noPlain:true,crop:{x:51,y:30,zoom:110},generation:write});
 console.log('CHROMIUM PORTRAIT AT REST PASS: actual IndexedDB persisted ciphertext across page reload; four restored WebP derivatives decode to exact sizes; no consent, app, or network integration.');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
