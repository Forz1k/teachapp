import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {servePreview,blobMatches,fileFor,csp} from '../server/ui-acceptance-preview.mjs';
import {files,sourceRevision} from '../server/ui-acceptance-manifest.mjs';
const origin='https://isolated.example.invalid',now=Date.now(),env={UI_PREVIEW_MODE:'isolated',UI_PREVIEW_ORIGIN:origin,UI_PREVIEW_EXPIRES_AT:String(now+60000)};
const request=(path,method='GET',host=origin)=>new Request(host+path,{method});
test('UI preview is exact release package, every local asset matches pinned Git blob identity',async()=>{
 assert.equal(Object.keys(files).length,193);assert.match(sourceRevision,/^[a-f0-9]{40}$/);
 for(const [path,meta] of Object.entries(files)){const bytes=await readFile(new URL('../'+path,import.meta.url));assert.equal(bytes.length,meta.size,path);assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),meta.sha,path);}
 assert.equal(fileFor('/'),'index.html');assert.equal(fileFor('/live/'),'live/index.html');assert.equal(fileFor('/server/fan-poll.mjs'),null);assert.equal(fileFor('/%69ndex.html'),null);
});
test('UI preview verifies static response and refuses unknown origins, mutation and expired preview',async()=>{
 const bytes=await readFile(new URL('../index.html',import.meta.url));let hits=0;
 const source=async(url,opts)=>{hits++;assert.equal(url,'https://raw.githubusercontent.com/Forz1k/teachapp/'+sourceRevision+'/index.html');assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,undefined);return new Response(bytes);};
 const get=(r,e=env,fetcher=source,t=now)=>servePreview(r,e,null,fetcher,null,t);
 const r=await get(request('/?ignored=external'));assert.equal(r.status,200);assert.equal(r.headers.get('Content-Security-Policy'),csp);assert.match(csp,/connect-src 'self'/);assert.equal(r.headers.get('X-TeachApp-Preview-SHA'),sourceRevision);assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes);
 assert.equal((await get(request('/','HEAD'))).status,200);assert.equal((await get(request('/','POST'))).status,405);assert.equal((await get(request('/','GET','https://other.invalid'))).status,404);assert.equal((await get(request('/'),env,source,now+60000)).status,404);assert.equal((await get(request('/.git/config'))).status,404);assert.equal((await get(request('/__health'))).status,200);assert.equal(hits,2);
 assert.equal((await get(request('/'),env,async()=>new Response('wrong'))).status,503);
 const altered=Uint8Array.from(bytes);altered[0]^=1;assert.equal(await blobMatches(altered,files['index.html']),false);assert.equal((await get(request('/'),env,async()=>new Response(altered))).status,503);
});
