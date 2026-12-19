import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import gateway from '../server/public-domain-gateway.mjs';

const origin='https://live.myteachapp.ru';
const handle=(path,init)=>gateway.fetch(new Request(origin+path,init));
const pages='https://forz1k.github.io/teachapp';

test('public domain exposes only viewer root PWA assets with the original content type and bytes',async t=>{
 const records=new Map([
  ['/fan-sw.js',{type:'application/javascript; charset=utf-8'}],
  ['/fan-viewer.webmanifest',{type:'application/manifest+json; charset=utf-8'}],
  ['/icons/fan-pwa-192.png',{type:'image/png'}],
  ['/icons/fan-pwa-512.png',{type:'image/png'}],
 ]);
 for(const [path,r] of records)r.body=await readFile(new URL('..'+path,import.meta.url));
 const mock=t.mock.method(globalThis,'fetch',async(url,init)=>{
  const path=url.slice(pages.length),row=records.get(path);
  assert.ok(url.startsWith(pages+'/')&&row,'only expected origin and explicit PWA paths');
  assert.equal(init.redirect,'manual');
  assert.equal(init.headers.has('authorization'),false);
  assert.equal(init.headers.has('cookie'),false);
  const headers={'Content-Type':row.type,'Service-Worker-Allowed':'/private/','Set-Cookie':'untrusted=1','ETag':'"a"'};
  if(init.headers.get('if-none-match')==='"a"')return new Response(null,{status:304,headers});
  return new Response(init.method==='HEAD'?null:row.body,{headers});
 });
 for(const [path,r] of records){
  const res=await handle(path+'?cache-bust=2',{headers:{authorization:'Bearer test',cookie:'must-not-forward=1'}});
  assert.equal(res.status,200);
  assert.equal(res.headers.get('content-type'),r.type);
  assert.equal(res.headers.get('cache-control'),'no-cache');
  assert.equal(res.headers.get('x-content-type-options'),'nosniff');
  assert.equal(res.headers.get('service-worker-allowed'),null);
  assert.equal(res.headers.get('set-cookie'),null);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()),r.body);
 }
 const manifest=JSON.parse(records.get('/fan-viewer.webmanifest').body);
 for(const key of ['scope','id','start_url'])assert.equal(new URL(manifest[key],origin+'/fan-viewer.webmanifest').href,origin+'/');
 for(const icon of manifest.icons)assert.ok(records.get(new URL(icon.src,origin+'/fan-viewer.webmanifest').pathname));
 const head=await handle('/fan-sw.js',{method:'HEAD'});
 assert.equal(head.status,200);assert.equal(await head.text(),'');
 const cached=await handle('/fan-viewer.webmanifest',{headers:{'if-none-match':'"a"'}});
 assert.equal(cached.status,304);assert.equal(cached.headers.get('etag'),'"a"');assert.equal(await cached.text(),'');
 assert.equal(mock.mock.callCount(),6);
});

test('wrong PWA MIME or an upstream redirect is not served as an install asset',async t=>{
 const replies=[
  ()=>new Response('<!doctype html>',{headers:{'Content-Type':'text/html'}}),
  ()=>new Response('{}',{headers:{'Content-Type':'text/plain'}}),
  ()=>new Response(null,{status:302,headers:{Location:pages+'/live/'}}),
  ()=>new Response('Not found',{status:404,headers:{'Content-Type':'text/plain'}}),
 ];
 t.mock.method(globalThis,'fetch',async()=>replies.shift()());
 for(const path of ['/fan-sw.js','/fan-viewer.webmanifest','/fan-sw.js']){
  const res=await handle(path);
  assert.equal(res.status,502);assert.equal(res.headers.get('cache-control'),'no-store');
 }
 assert.equal((await handle('/fan-sw.js')).status,404);
});

test('existing public page and aliases work; teacher PWA and prediction path are not routed by this gateway',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async()=>new Response('viewer shell',{headers:{'Content-Type':'text/html'}}));
 const shell=await handle('/?fixture=fixture1');
 assert.equal(await shell.text(),'viewer shell');
 assert.equal(mock.mock.calls[0].arguments[0],pages+'/live/');
 for(const path of ['/live','/live/','/live/index.html','/index.html']){
  const res=await handle(path+'?fixture=fixture1');
  assert.equal(res.status,302);assert.equal(res.headers.get('location'),origin+'/?fixture=fixture1');
 }
 assert.equal((await gateway.fetch(new Request('https://app.myteachapp.ru/fan-sw.js'))).headers.get('location'),pages+'/');
 assert.equal((await gateway.fetch(new Request('https://www.myteachapp.ru/?fixture=x'))).headers.get('location'),origin+'/?fixture=x');
 for(const path of ['/sw.js','/manifest.webmanifest','/live/fan-sw.js','/fan-sw.js/','/api/predictions/fixture1']){
  assert.equal((await handle(path)).status,404);
 }
 assert.equal((await handle('/fan-sw.js',{method:'POST'})).status,405);
 assert.equal(mock.mock.callCount(),1);
});

test('admin only serves its canonical shell, never forwards tokens and disallows framing/cache',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(url,pages+'/live/admin/');
  for(const key of ['authorization','cookie','if-none-match'])assert.equal(init.headers.has(key),false);
  return new Response('admin shell',{headers:{'Content-Type':'text/html; charset=utf-8','Set-Cookie':'untrusted=1'}});
 });
 const redirect=await handle('/admin?token=drop');
 assert.equal(redirect.status,302);
 assert.equal(redirect.headers.get('Location'),origin+'/admin/');
 const shell=await handle('/admin/?token=drop',{headers:{authorization:'Bearer test',cookie:'unsafe=1','if-none-match':'"a"'}});
 assert.equal(shell.status,200);
 assert.equal(shell.headers.get('Cache-Control'),'private, no-store');
 assert.equal(shell.headers.get('Content-Security-Policy'),"frame-ancestors 'none'");
 assert.equal(shell.headers.get('X-Frame-Options'),'DENY');
 assert.equal(shell.headers.get('Set-Cookie'),null);
 assert.equal(await shell.text(),'admin shell');
 assert.equal((await handle('/admin/private')).status,404);
 assert.equal((await handle('/admin/',{method:'POST'})).status,405);
 assert.equal(mock.mock.callCount(),1);
});

test('both exact Volley26 stylesheet fonts load through the production gateway map',async t=>{
 const stylesheet=await readFile(new URL('../css/public-volley26-redesign.css',import.meta.url),'utf8');
 const paths=[...stylesheet.matchAll(/src:url\('\.\.([^']+\.woff2)'\)/g)].map(m=>m[1]);
 assert.deepEqual(paths,['/icons/volley26-condensed-regular.woff2','/icons/volley26-condensed-italic.woff2']);
 const source=new Map();
 for(const path of paths)source.set(pages+path,await readFile(new URL('..'+path,import.meta.url)));
 const fetch=t.mock.method(globalThis,'fetch',async(url)=>{
  const font=source.get(url);assert.ok(font,'fonts must use same-origin Pages upstream only');
  return new Response(font,{headers:{'Content-Type':'font/woff2'}});
 });
 for(const path of paths){
  const res=await handle(path);
  assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'font/woff2');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()),source.get(pages+path));
 }
 assert.equal(fetch.mock.callCount(),2);
});

test('V7 gateway accepts only reviewed art; seeks are forwarded to immutable source paths',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(url,pages+'/icons/volley26-fx-v7/gallery/0.mp4');
  assert.equal(init.redirect,'manual');
  assert.equal(init.headers.get('range'),'bytes=0-8');
  assert.equal(init.headers.get('if-range'),'"scene"');
  assert.equal(init.headers.has('authorization'),false);
  assert.equal(init.headers.has('cookie'),false);
  return new Response('123456789',{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes 0-8/9','Accept-Ranges':'bytes','Set-Cookie':'untrusted=1'}});
 });
 const res=await handle('/icons/volley26-fx-v7/gallery/0.mp4?ignored=1',{headers:{range:'bytes=0-8','if-range':'"scene"',cookie:'not-forwarded',authorization:'not-forwarded'}});
 assert.equal(res.status,206);assert.equal(res.headers.get('content-range'),'bytes 0-8/9');assert.equal(res.headers.get('set-cookie'),null);
 for(const path of ['media/0.mp4','plates/save.mp4','gallery/data.js','models/portrait.png','MVP/Golden_Champion_16x9.mp4','fallback/0.mp4','plates/0.mp4'])assert.equal((await handle('/icons/volley26-fx-v7/'+path)).status,404,path);
 assert.equal((await handle('/icons/volley26-fx-v7/gallery/0.mp4',{headers:{range:'bytes=0-8,20-30'}})).status,416);
 assert.equal(mock.mock.callCount(),1);
});

test('V7 gateway refuses incorrect MIME even when Pages returns a successful response',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response('not binary',{headers:{'Content-Type':'text/html'}}));
 for(const path of ['fallback/tip.v26','models/kit.png','fonts/oswald.woff','plates/tip.mp4']) assert.equal((await handle('/icons/volley26-fx-v7/'+path)).status,502,path);
});
