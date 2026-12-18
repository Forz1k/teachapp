import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyPublishedPackage,validatePublicManifest} from '../tools/pages-public-verify.mjs';
const sha='a'.repeat(40),version='8.0.0-rc.9';
const data={'index.html':'index','live/index.html':'live','js/app.js':'app','js/public-view.js':'public','js/version.js':"export const APP_VERSION = '"+version+"';\n",'vendor/xlsx.full.min.js':'vendor','manifest.webmanifest':'{}','css/app.css':'css','.nojekyll':''};
data['sw.js']="const VERSION = 'v"+version+"';\nconst PRECACHE = ["+["./",...Object.keys(data).filter(x=>x!=='.nojekyll').map(x=>'./'+x)].map(x=>"'"+x+"'").join(',')+"];";
const manifest={format:1,sha,version,files:Object.entries(data).map(([path,v])=>({path,bytes:Buffer.byteLength(v),sha256:createHash('sha256').update(v).digest('hex')}))};
const fetcher=async(url,opts)=>{const u=new URL(url);assert.equal(u.origin,'https://forz1k.github.io');assert.equal(opts.redirect,'error');assert.equal(opts.method,'GET');assert.match(u.searchParams.get('release-check'),/^a{40}-0$/);const path=u.pathname.slice('/teachapp/'.length);assert.notEqual(path,'.nojekyll');return new Response(data[path]);};
test('RC9 public Pages verifier checks version, worker, and all served bytes, without authorizing release',async()=>{
 const result=await verifyPublishedPackage(manifest,sha,{fetcher});assert.deepEqual(result,{sha,version,files:9,origin:'https://forz1k.github.io/teachapp/',releaseAuthorized:false});
});
test('RC9 public Pages verifier refuses stale/foreign, duplicate, missing and altered public files',async()=>{
 assert.throws(()=>validatePublicManifest(manifest,'b'.repeat(40)),/identity/);
 const bad=structuredClone(manifest);bad.files[0].path='https://other.invalid/';assert.throws(()=>validatePublicManifest(bad,sha),/record/);
 const duplicate=structuredClone(manifest);duplicate.files.push(duplicate.files[0]);assert.throws(()=>validatePublicManifest(duplicate,sha),/paths/);
 await assert.rejects(verifyPublishedPackage(manifest,sha,{fetcher:async url=>new Response(new URL(url).pathname.endsWith('/js/version.js')?'old':'wrong')}),/mismatch/);
 await assert.rejects(verifyPublishedPackage(manifest,sha,{fetcher:async(url,opts)=>new URL(url).pathname.endsWith('/css/app.css')?new Response('missing',{status:404}):fetcher(url,opts)}),/HTTP 404/);
});

test('Approved public patch versions are supported while unrelated versions remain refused',()=>{
 assert.equal(validatePublicManifest({...manifest,version:'8.0.1'},sha).length,manifest.files.length-1);
 assert.equal(validatePublicManifest({...manifest,version:'8.1.0-rc.11'},sha).length,manifest.files.length-1);
 assert.equal(validatePublicManifest({...manifest,version:'8.1.0-rc.12'},sha).length,manifest.files.length-1);
 assert.equal(validatePublicManifest({...manifest,version:'8.1.0-rc.13'},sha).length,manifest.files.length-1);
 assert.equal(validatePublicManifest({...manifest,version:'8.1.0'},sha).length,manifest.files.length-1);
 assert.throws(()=>validatePublicManifest({...manifest,version:'8.1.0-rc.10'},sha),/identity/);
 assert.equal(validatePublicManifest({...manifest,version:'9.0.0'},sha).length,manifest.files.length-1);
 assert.equal(validatePublicManifest({...manifest,version:'9.0.1'},sha).length,manifest.files.length-1);
 assert.equal(validatePublicManifest({...manifest,version:'9.1.0'},sha).length,manifest.files.length-1);
 assert.equal(validatePublicManifest({...manifest,version:'10.0.1'},sha).length,manifest.files.length-1);
 for(const version of ['8.0.2','8.0.1-rc.1','9.0.0-rc.1','9.0.2','9.0.1-rc.1','9.0.10','9.1.0-rc.1','9.1.1','9.2.0-rc.1','9.2.1','9.3.0-rc.1','9.3.1','9.4.0','9.9.0','10.0.0-rc.1','10.0.7','10.1.5','10.2.0-rc.1','10.2.1'])assert.throws(()=>validatePublicManifest({...manifest,version},sha),/identity/);
});

for (const v of ['9.0.1','10.0.0','10.0.1','10.0.2','10.0.3','10.0.4','10.0.5','10.0.6','10.1.0','10.1.1','10.1.2','10.1.3','10.1.4','10.2.0']) test(v+' full public package requires matching version, worker and every file digest',async()=>{
 const files={...data,'js/version.js':data['js/version.js'].replace(version,v),'sw.js':data['sw.js'].replace(version,v)};
 const m={format:1,sha,version:v,files:Object.entries(files).map(([path,value])=>({path,bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex')}))};
 const serve=async url=>new Response(files[new URL(url).pathname.slice('/teachapp/'.length)]);
 assert.deepEqual(await verifyPublishedPackage(m,sha,{fetcher:serve}),{sha,version:v,files:9,origin:'https://forz1k.github.io/teachapp/',releaseAuthorized:false});
 await assert.rejects(verifyPublishedPackage(m,sha,{fetcher:async url=>new URL(url).pathname.endsWith('/sw.js')?new Response(data['sw.js']):serve(url)}),/mismatch/);
 await assert.rejects(verifyPublishedPackage(m,sha,{fetcher:async url=>new URL(url).pathname.endsWith('/js/app.js')?new Response('old'):serve(url)}),/mismatch/);
});

test('9.1.0 exact public package verifies, refuses stale assets and RC version',async()=>{
 const v='9.1.0',files={...data,'js/version.js':data['js/version.js'].replace(version,v),'sw.js':data['sw.js'].replace(version,v)};
 const m={format:1,sha,version:v,files:Object.entries(files).map(([path,value])=>({path,bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex')}))};
 const serve=async url=>new Response(files[new URL(url).pathname.slice('/teachapp/'.length)]);
 assert.equal((await verifyPublishedPackage(m,sha,{fetcher:serve})).version,v);
 await assert.rejects(verifyPublishedPackage(m,sha,{fetcher:async url=>new URL(url).pathname.endsWith('/live/index.html')?new Response('old'):serve(url)}),/mismatch/);
 assert.throws(()=>validatePublicManifest({...m,version:'9.1.0-rc.1'},sha),/identity/);
});

test('9.2 stable manifest is recognized, unrelated versions refused',()=>{assert.equal(validatePublicManifest({...manifest,version:'9.2.0'},sha).length,manifest.files.length-1);});

test('9.3 stable manifest is recognized, unrelated versions refused',()=>{assert.equal(validatePublicManifest({...manifest,version:'9.3.0'},sha).length,manifest.files.length-1);});

test('current static release manifest passes the same identity gate before deployment',async()=>{const {readFile}=await import('node:fs/promises');const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));assert.ok(validatePublicManifest({...manifest,version},sha));});

test('OBS Pages route is exact and its served bytes are verified',async()=>{
 const path='live/obs.html',html='<main>OBS scoreboard</main>';
 const files={...data,[path]:html,'sw.js':data['sw.js'].replace('];',",'./"+path+"'];")};
 const m={...manifest,files:Object.entries(files).map(([path,value])=>({path,bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex')}))};
 const serve=async url=>new Response(files[new URL(url).pathname.slice('/teachapp/'.length)]);
 assert.equal((await verifyPublishedPackage(m,sha,{fetcher:serve})).files,10);
 await assert.rejects(verifyPublishedPackage(m,sha,{fetcher:async url=>new URL(url).pathname.endsWith('/'+path)?new Response('stale'):serve(url)}),/mismatch: live\/obs\.html/);
 for(const other of ['live/private.html','live/obs/debug.html','live/obs.html?preview','live/../obs.html']){
  const wrong=structuredClone(m);wrong.files.find(f=>f.path===path).path=other;
  assert.throws(()=>validatePublicManifest(wrong,sha),/record/);
 }
});

test('Pages accepts exact match-center WebP and verified lazy arena, not private or arbitrary WebP',async()=>{
 const shell=['css/public-spectator.css','js/public-spectator.js','icons/spectator-court.webp','icons/match-huddle.webp','icons/match-huddle-mobile.webp','js/public-arena-replay.js'];
 const lazy=['css/public-arena-replay.css','js/arena.js','js/arena-model.js','js/arena-render.js'];
 const files={...data,...Object.fromEntries([...shell,...lazy].map(p=>[p,'synthetic '+p]))};
 files['sw.js']=data['sw.js'].replace('];',shell.map(p=>",'./"+p+"'").join('')+'];');
 const m={...manifest,files:Object.entries(files).map(([path,value])=>({path,bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex')}))};
 const serve=async url=>new Response(files[new URL(url).pathname.slice('/teachapp/'.length)]);
 assert.equal((await verifyPublishedPackage(m,sha,{fetcher:serve})).files,19);
 const wrong=structuredClone(m);
 wrong.files.find(x=>x.path.endsWith('.webp')).path='icons/portrait-private.webp';
 assert.throws(()=>validatePublicManifest(wrong,sha),/record/);
 await assert.rejects(verifyPublishedPackage({...m,files:m.files.filter(x=>x.path!=='js/arena-render.js')},sha,{fetcher:serve}),/precache mismatch/);
});

test('the actual static release manifest accepts reviewed viewer artwork, not arbitrary WebP',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {staticReleaseFiles,redesignMedia,gatewayRedesignMedia}=await import('../tools/build-static-release.mjs');
 const worker=await readFile(new URL('../sw.js',import.meta.url),'utf8');
 const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
 const rows=['.nojekyll',...staticReleaseFiles(worker)].map(path=>({path,bytes:0,sha256:'0'.repeat(64)}));
 const candidate={format:1,sha,version,files:rows};
 const published=validatePublicManifest(candidate,sha);
 const artwork=['arena','arena-small','ball','kit'].map(slug=>'icons/volley26-v5-'+slug+'.webp');
 const gatewayFonts=worker.includes('// Viewer font delivery: gateway-icon-path');
 for(const path of [...artwork,...(gatewayFonts?gatewayRedesignMedia:redesignMedia)])assert.ok(published.some(row=>row.path===path));
 if(gatewayFonts)for(const path of redesignMedia.filter(p=>p.endsWith('.woff2')))assert.ok(!published.some(row=>row.path===path));
 const unexpectedFont={...candidate,files:[...rows,{path:'icons/unreviewed-font.woff2',bytes:0,sha256:'0'.repeat(64)}]};
 assert.throws(()=>validatePublicManifest(unexpectedFont,sha),/record/);
 for(const name of ['team','about','media','tournament']){
  const path='icons/volley26-redesign-'+name+'.webp';
  assert.ok(!published.some(row=>row.path===path),'retired raster must not be in the V4 static manifest: '+path);
 }
 for(const name of ['flag','trophy'])assert.ok(published.some(row=>row.path==='icons/volley26-v4-'+name+'.svg'));
 const unexpected={...candidate,files:[...rows,{path:'icons/volley26-v5-private-portrait.webp',bytes:0,sha256:'0'.repeat(64)}]};
 assert.throws(()=>validatePublicManifest(unexpected,sha),/record/);
});
