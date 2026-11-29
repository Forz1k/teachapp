import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {accountActivationPlan} from '../tools/prepare-account-activation.mjs';
import {tidUpgradePlan,probeTidUpgrade} from '../tools/tid-upgrade.mjs';
import {identitySessionEpoch} from '../server/platform-identity.mjs';
const root=process.cwd(),template=JSON.parse(readFileSync('wrangler.platform-candidate.jsonc','utf8'));
const api='https://teachapp-platform-https-candidate.forzik.workers.dev',primary='https://forz1k.github.io',preview='https://teachapp-id-preview.pages.dev';
const rootCode='a'.repeat(64),p=accountActivationPlan({apiOrigin:api,workspace:'teachapp',sourceSha:'0a4abedbf053c1c7746c941d1a633079fef7a482',accountId:'1'.repeat(32),rootCode,backupKey:'b'.repeat(64),epoch:'c'.repeat(64)});
const originalWorker={...template,main:join(root,template.main),account_id:p.review.accountId,workers_dev:true,vars:p.vars};
const currentWorker={...originalWorker,vars:{...p.vars,TEACHAPP_PLATFORM_PREVIEW_ORIGIN:preview}};
const opts={root,template,originalWorker,review:p.review,secretRecord:p.secrets,rootCode,currentWorker,config:{...p.client,tidSync:true}};
test('TID upgrade preserves dedicated Worker, account, identity, origin, migrations and existing bindings',async()=>{
 const w=tidUpgradePlan(opts);
 assert.deepEqual(w,{...currentWorker,vars:{...currentWorker.vars,TEACHAPP_TID_SYNC_ENABLED:'true'}});
 assert.equal(await identitySessionEpoch(JSON.parse(w.vars.TEACHAPP_PLATFORM_IDENTITY),w.vars.TEACHAPP_PLATFORM_OPERATOR_IDENTITY),await identitySessionEpoch(JSON.parse(p.vars.TEACHAPP_PLATFORM_IDENTITY),p.vars.TEACHAPP_PLATFORM_OPERATOR_IDENTITY));
 assert.ok(!JSON.stringify(w).includes(rootCode));assert.ok(!JSON.stringify(w).includes(p.secrets.TEACHAPP_PLATFORM_BACKUP_KEY));
 for(const change of [{currentWorker:{...currentWorker,name:'teachapp-sync-beta'}},{currentWorker:{...currentWorker,vars:{...currentWorker.vars,TEACHAPP_TID_SYNC_ENABLED:'true'}}},{currentWorker:{...currentWorker,account_id:'2'.repeat(32)}},{config:{...opts.config,origin:preview}},{rootCode:'e'.repeat(64)}])assert.throws(()=>tidUpgradePlan({...opts,...change}));
});
test('Activation probe is read-only and rejects disabled, foreign and anonymous access',async()=>{
 let calls=0;
 const fetcher=async(url,init)=>{
  calls++;assert.ok(!init.body&&!init.headers?.Authorization);
  if(url.endsWith('/healthz'))return Response.json({status:'candidate-ready',tidSync:'enabled'});
  const origin=init.headers.Origin;
  if(init.method==='OPTIONS'){const allowed=[primary,preview].includes(origin);return new Response(null,{status:allowed?204:403,headers:allowed?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Authorization, Content-Type'}:{}});}
  return Response.json({error:origin===primary?'unauthorized':'tid-sync-disabled'},{status:origin===primary?401:404});
 };
 assert.equal(await probeTidUpgrade({fetcher}),true);assert.equal(calls,8);
 await assert.rejects(probeTidUpgrade({fetcher,enabled:false}),/expected TID mode/);
 await assert.rejects(probeTidUpgrade({fetcher:async(url,init)=>init.headers?.Origin===preview&&init.method!=='OPTIONS'?Response.json({key:'unexpected'}):fetcher(url,init)}),/Preview must not/);
});
