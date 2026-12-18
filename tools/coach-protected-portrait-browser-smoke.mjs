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
  const make=(i,width,height)=>({width,height,blob:new Blob([Uint8Array.from(atob(frames[i]),c=>c.charCodeAt(0))],{type:'image/webp'})});
  const variants=[96,256,512,1024].map((width,i)=>make(i,width,width*5/4));
  const frameCrops={profile:{x:51,y:30,zoom:110},chip:{x:9,y:35,zoom:125},action:{x:75,y:61,zoom:132},award:{x:88,y:53,zoom:140}};
  return coachProtectedPortraitLab({indexedDB,permitted:()=>true}).save({...opts,expectedGeneration:null,
   portrait:{crop:frameCrops.profile,variants,frameCrops,frames:{chip:make(4,320,200),action:make(5,512,320),award:make(6,1024,1280)}}});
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
 const backupPassword='independent synthetic browser backup';
 const file=await page.evaluate(async({opts,write,backupPassword})=>{
  const {coachProtectedPortraitLab}=await import('/tools/coach-protected-portrait-lab.mjs');
  return coachProtectedPortraitLab({indexedDB,permitted:()=>true}).exportBackup({...opts,expectedGeneration:write,backupPassword});
 },{opts,write,backupPassword});
 assert.ok(file);assert.ok(!file.includes(opts.player));
 const second=await browser.newContext();await second.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const other=await second.newPage();await other.goto(origin);
 const target={...opts,slot:crypto.randomUUID(),password:'independent synthetic destination'};
 const transferred=await other.evaluate(async({target,backupPassword,file,write})=>{
  if((await indexedDB.databases()).length)throw Error('Destination must be independent and initially empty');
  const {coachProtectedPortraitLab}=await import('/tools/coach-protected-portrait-lab.mjs');
  const lab=coachProtectedPortraitLab({indexedDB,permitted:()=>true,canRestore:scope=>scope.owner===target.owner&&scope.sourceGeneration===write});
  const generation=await lab.restoreBackup({...target,file,backupPassword,confirmed:true});
  if(!generation||generation===write)throw Error('Destination must use an independent local generation');
  return generation;
 },{target,backupPassword,file,write});
 await other.reload();
 const decoded=await other.evaluate(async target=>{
  const {coachProtectedPortraitLab}=await import('/tools/coach-protected-portrait-lab.mjs');
  const opened=await coachProtectedPortraitLab({indexedDB,permitted:()=>true}).load(target);
  const pictures=await Promise.all([...opened.portrait.variants,...Object.values(opened.portrait.frames)].map(async x=>{
   const bmp=await createImageBitmap(x.blob);try{return [bmp.width,bmp.height];}finally{bmp.close();}
  }));
  return {pictures,frameCrops:opened.portrait.frameCrops,generation:opened.generation};
 },target);
 assert.deepEqual(decoded,{pictures:[[96,120],[256,320],[512,640],[1024,1280],[320,200],[512,320],[1024,1280]],
  frameCrops:{profile:{x:51,y:30,zoom:110},chip:{x:9,y:35,zoom:125},action:{x:75,y:61,zoom:132},award:{x:88,y:53,zoom:140}},generation:transferred});
 console.log('CHROMIUM PORTRAIT AT REST PASS: ciphertext persisted and independent profile restored seven exact derivatives and four frame crops from a password-protected backup. No app, publishing, or network integration.');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
