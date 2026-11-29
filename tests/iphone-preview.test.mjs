import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,realpathSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {accountActivationPlan} from '../tools/prepare-account-activation.mjs';
import {previewWorkerPlan,probeIphonePreview,syncPreviewOrigin} from '../tools/iphone-preview.mjs';
import {teachappIdConfig} from '../js/teachapp-id-config.js';
import {identitySessionEpoch} from '../server/platform-identity.mjs';
import {candidatePlatformConfig,platformOriginAllowed} from '../server/platform-config.mjs';
const root=realpathSync(process.cwd());
const template=JSON.parse(readFileSync('wrangler.platform-candidate.jsonc','utf8'));
const args={apiOrigin:'https://teachapp-platform-https-candidate.forzik.workers.dev',workspace:'teachapp',sourceSha:'0a4abedbf053c1c7746c941d1a633079fef7a482',accountId:'1'.repeat(32),rootCode:'a'.repeat(64),backupKey:'b'.repeat(64),epoch:'c'.repeat(64)};
const p=accountActivationPlan(args),originalWorker={...template,main:join(root,template.main),account_id:args.accountId,workers_dev:true,vars:p.vars},opts={root,template,originalWorker,review:p.review,secretRecord:p.secrets,rootCode:args.rootCode};
test('iPhone preview pins exact additional origin without changing old identity or secrets',async()=>{
 const w=previewWorkerPlan(opts);
 assert.deepEqual(w,{...originalWorker,vars:{...p.vars,TEACHAPP_PLATFORM_PREVIEW_ORIGIN:teachappIdConfig.origin}});
 assert.ok(!JSON.stringify(w).includes(args.rootCode));assert.ok(!JSON.stringify(w).includes(args.backupKey));
 const bindings={...p.secrets,EDGE_LIMIT:{limit(){}},INGRESS:{idFromName(){}},WORKSPACES:{idFromName(){}}},url=args.apiOrigin+'/healthz';
 const old=candidatePlatformConfig({...originalWorker.vars,...bindings},url),next=candidatePlatformConfig({...w.vars,...bindings},url);
 assert.equal(await identitySessionEpoch(old.identity,old.operatorIdentity),await identitySessionEpoch(next.identity,next.operatorIdentity));
 assert.ok(platformOriginAllowed(next,p.client.origin));assert.ok(platformOriginAllowed(next,teachappIdConfig.origin));assert.ok(!platformOriginAllowed(next,'https://hash.teachapp-id-preview.pages.dev'));
 for(const change of [{rootCode:'d'.repeat(64)},{originalWorker:{...originalWorker,name:'wrong'}},{review:{...p.review,workspace:'other'}},{config:{...teachappIdConfig,origin:'https://foreign.invalid'}}])assert.throws(()=>previewWorkerPlan({...opts,...change}));
});
test('exact checkout prepares only reviewed Pages static assets and separate Worker config; read-only probe checks both origins',async t=>{
 const dir=realpathSync(mkdtempSync(join(tmpdir(),'teachapp-iphone-preview-')));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const packet=join(dir,'packet'),output=join(dir,'output');mkdirSync(packet);
 for(const [name,value] of Object.entries({'worker-config.json':originalWorker,'review.json':p.review,'worker-secrets.json':p.secrets}))writeFileSync(join(packet,name),JSON.stringify(value));
 writeFileSync(join(packet,'operator-setup-code.txt'),args.rootCode+'\n');
 const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 const result=execFileSync(process.execPath,['tools/iphone-preview.mjs','--prepare',packet,output,sha],{encoding:'utf8'});
 assert.match(result,/IPHONE PREVIEW PREPARED/);assert.deepEqual(readdirSync(output).sort(),['pages','static-manifest.json','worker-config.json']);
 const pages=join(output,'pages'),manifest=JSON.parse(readFileSync(join(output,'static-manifest.json'),'utf8'));
 assert.equal(manifest.version,'8.1.0-rc.10');assert.equal(manifest.sha,sha);assert.ok(manifest.files.every(f=>!f.path.includes('worker-config')&&!f.path.includes('secret')));
 const headers=readFileSync(join(pages,'_headers'),'utf8');assert.match(headers,/noindex/);assert.match(headers,/connect-src/);assert.ok(!headers.includes('firebaseio.com'));assert.ok(headers.includes(syncPreviewOrigin));assert.ok(!headers.includes('teachapp-sync-beta.forzik.workers.dev'));
 let calls=0;
 const fetcher=async(url,init)=>{
  calls++;assert.ok(['GET','OPTIONS'].includes(init.method||'GET'));assert.equal(init.body,undefined);
  if(url.endsWith('/healthz'))return new Response(JSON.stringify({status:'candidate-ready'}));
  if(init.method==='OPTIONS'){const allowed=[p.client.origin,teachappIdConfig.origin].includes(init.headers.Origin);return new Response(null,{status:allowed?204:403,headers:allowed?{'Access-Control-Allow-Origin':init.headers.Origin,'Access-Control-Allow-Headers':'Authorization, Content-Type'}:{}});}
  const name=new URL(url).pathname.slice(1);
  return new Response(readFileSync(join(pages,name===''?'index.html':name==='live/'?'live/index.html':name)),{headers:{'X-Robots-Tag':'noindex','Content-Security-Policy':"connect-src 'self' "+syncPreviewOrigin}});
 };
 assert.equal(await probeIphonePreview({output,sha,fetcher}),true);assert.equal(calls,10);
 await assert.rejects(probeIphonePreview({output,sha,fetcher:async(url,init)=>init.method==='OPTIONS'?new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':init.headers.Origin,'Access-Control-Allow-Headers':'Authorization'}}):fetcher(url,init)}),/Foreign CORS/);
});
