import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {tid82PilotPlan} from '../tools/tid82-pilot.mjs';
import {TID82_PILOT,tidV2PilotClientAllowed,migrationLabAllowed} from '../js/rollout-policy.js';
import {tidV2RuntimeAllowed} from '../js/tid-v2-runtime.js';
const template=JSON.parse(readFileSync(new URL('../wrangler.platform-candidate.jsonc',import.meta.url),'utf8'));
const args={root:process.cwd(),template,sha:'1'.repeat(40),accountId:'2'.repeat(32),rootCode:'3'.repeat(64),backupKey:'4'.repeat(64),epoch:'5'.repeat(64),tidKey:'6'.repeat(64)};
test('8.2 pilot preparation uses a different worker, independent secrets, exact workspace and no production approval',()=>{
 const p=tid82PilotPlan(args);
 assert.equal(p.worker.name,'teachapp-platform-8-2-pilot');
 assert.equal(p.worker.vars.TEACHAPP_PLATFORM_ORIGIN,TID82_PILOT.origin);
 assert.equal(p.worker.vars.TEACHAPP_PLATFORM_API_ORIGIN,TID82_PILOT.apiOrigin);
 assert.equal(p.worker.vars.TEACHAPP_TID_V2_PILOT_ENABLED,'true');
 assert.equal(p.worker.vars.TEACHAPP_PLATFORM_PREVIEW_ORIGIN,undefined);
 assert.equal(p.worker.preview_urls,false);
 assert.equal(p.worker.durable_objects.bindings.some(b=>b.script_name),false);
 assert.equal(p.secrets.TEACHAPP_TID_SYNC_KEY,args.tidKey);
 assert.equal(p.review.workspace,TID82_PILOT.workspace);
 assert.equal(p.review.productionAuthorized,false);
 assert.equal(p.review.deployed,false);
 assert.ok(!p.client.includes(args.rootCode)&&!p.client.includes(args.tidKey)&&!p.client.includes(args.backupKey));
 assert.throws(()=>tid82PilotPlan({...args,tidKey:args.backupKey}),/independent/i);
 assert.throws(()=>tid82PilotPlan({...args,template:{...template,name:'teachapp-sync-beta'}}),/template/i);
 assert.throws(()=>tid82PilotPlan({...args,template:{...template,vars:{TEACHAPP_PLATFORM_ORIGIN:'https://forz1k.github.io'}}}),/template/i);
});
test('8.2 pilot client and native migration accept only exact separate reviewed configuration',()=>{
 const config={...TID82_PILOT,appPath:'/',tidSync:true,tidV2Pilot:true,firebase:{projectId:TID82_PILOT.projectId}};
 const loc=new URL(TID82_PILOT.origin+'/index.html');
 assert.equal(tidV2PilotClientAllowed(config,loc),true);
 assert.equal(tidV2RuntimeAllowed(config,loc),true);
 assert.equal(migrationLabAllowed(new URL(TID82_PILOT.origin+'/?secure-migration=1'),config),true);
 assert.equal(migrationLabAllowed(new URL(TID82_PILOT.origin+'/?secure-recovery=1'),config),true);
 for(const patch of [{workspace:'teachapp'},{tidV2Pilot:false},{apiOrigin:'https://teachapp-platform-https-candidate.forzik.workers.dev'},{firebase:{projectId:'teachapp-synthetic'}}]){
  assert.equal(tidV2PilotClientAllowed({...config,...patch},loc),false);
  assert.equal(migrationLabAllowed(loc,{...config,...patch}),false);
 }
 assert.equal(tidV2PilotClientAllowed(config,new URL('https://forz1k.github.io/teachapp/')),false);
 assert.equal(migrationLabAllowed(new URL('https://forz1k.github.io/teachapp/?secure-migration=1'),config),false);
 assert.equal(migrationLabAllowed(new URL('http://localhost:8099/?secure-migration=1'),config),true);
});
