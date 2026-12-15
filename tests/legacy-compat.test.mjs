import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer,get} from 'node:http';
import {inventoryFile,patchHTML,patchWorker,stageHandler,CSP} from '../tools/legacy-compat.mjs';
test('inventory records original line numbers, separates CSS',()=>{
 const hits=inventoryFile('a.js','let x;\nx ??= y;\nObject.hasOwn(x,"p");\nx.at(-1);');
 assert.deepEqual(hits['logical assignment'],{count:1,lines:[2]});
 assert.equal(hits['at()'].lines[0],4);
 assert.ok(inventoryFile('a.css','a:has(b){gap:2px}')['Modern CSS candidates']);
});
test('candidate injection follows relative paths and covers both workers',()=>{
 assert.match(patchHTML('live/index.html','<head></head>'),/src="\.\.\/legacy-prelude\.js"/);
 assert.match(patchHTML('index.html','<head></head>'),/src="\.\/legacy-prelude\.js"/);
 assert.match(patchWorker('sw.js','const PRECACHE = [];'),/importScripts\('\.\/legacy-prelude\.js'\)/);
 assert.match(patchWorker('fan-sw.js','const shellFiles=[];'),/legacy-lite\.css/);
 assert.equal(patchWorker('live/fan-sw.js',"importScripts('../fan-sw.js');"),"importScripts('../fan-sw.js');");
 assert.throws(()=>patchWorker('sw.js','broken'));
});
test('local stand serves read-only files with restricted CSP and rejects other hosts',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'teachapp-legacy-test-'));
 let server;
 try{
  writeFileSync(join(dir,'legacy-build.json'),JSON.stringify({mode:'isolated-local-only'}));
  writeFileSync(join(dir,'index.html'),'<html>test</html>');
  writeFileSync(join(dir,'legacy-audit.json'),'{}');
  mkdirSync(join(dir,'live'));writeFileSync(join(dir,'live','index.html'),'<html>viewer</html>');
  let handler;
  server=createServer((req,res)=>handler(req,res));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port;handler=stageHandler(dir,port);
  const url='http://127.0.0.1:'+port;
  const page=await fetch(url+'/live/');
  assert.equal(page.status,200);assert.equal(page.headers.get('content-security-policy'),CSP);
  assert.match(CSP,/connect-src 'self'/);
  assert.equal((await fetch(url+'/legacy-audit.json')).status,404);
  assert.equal((await fetch(url+'/',{method:'POST'})).status,405);
  // Fetch normalizes the forbidden Host header; use raw HTTP for the negative case.
  const foreign=await new Promise((resolve,reject)=>{
   get(url+'/',{headers:{Host:'untrusted.example'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject);
  });
  assert.equal(foreign,403);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});}
});
