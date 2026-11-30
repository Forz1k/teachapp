import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {tid82PilotPlan,prepareTid82PilotPacket,verifyTid82PilotPacket,probeTid82Pilot} from '../tools/tid82-pilot.mjs';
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

test('8.2 pilot rehearses full exact-source packet, independent keys and rejection of modified deployment files',async t=>{
 const dir=realpathSync(mkdtempSync(join(tmpdir(),'tid82-packet-')));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const output=join(dir,'packet'),options={root:realpathSync(process.cwd()),output,sha:args.sha,accountId:args.accountId,template};
 assert.throws(()=>prepareTid82PilotPacket(options),/Confirm BOTH/);
 const prepared=prepareTid82PilotPacket({...options,confirmed:true});
 assert.ok(prepared.files>100);assert.equal(prepared.version,JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version);
 assert.deepEqual(verifyTid82PilotPacket(options),prepared);
 assert.throws(()=>prepareTid82PilotPacket({...options,confirmed:true}),/never regenerate/);
 const secrets=JSON.parse(readFileSync(join(output,'worker-secrets.json'),'utf8'));
 const config=readFileSync(join(output,'pages','js/teachapp-id-config.js'),'utf8');
 assert.equal(Object.keys(secrets).length,3);
 for(const key of Object.values(secrets))assert.ok(!config.includes(key));
 const manifest=join(output,'static-manifest.json'),original=readFileSync(manifest,'utf8');
 const changed=JSON.parse(original);changed.version='8.1.0';
 writeFileSync(manifest,JSON.stringify(changed));
 assert.throws(()=>verifyTid82PilotPacket(options),/version differs/);
 writeFileSync(manifest,original);
 const html=join(output,'pages','index.html'),body=readFileSync(html);
 writeFileSync(html,Buffer.concat([body,Buffer.from('tampered')]));
 assert.throws(()=>verifyTid82PilotPacket(options),/Pages bytes differ/);
 writeFileSync(html,body);
 const unexpected=join(output,'pages','worker-secrets.json');writeFileSync(unexpected,'{}');
 assert.throws(()=>verifyTid82PilotPacket(options),/Missing or extra/);
 rmSync(unexpected);assert.deepEqual(verifyTid82PilotPacket(options),prepared);
 assert.throws(()=>tid82PilotPlan({...args,template:{...template,migrations:[]}}),/migration/);
 const csp="connect-src 'self' "+TID82_PILOT.apiOrigin+" https://identitytoolkit.googleapis.com https://securetoken.googleapis.com; frame-ancestors 'none'";
 const calls=[];let tamper=false;
 const fake=async(url,init={})=>{
  calls.push({url,method:init.method??'GET',headers:init.headers??{}});
  const u=new URL(url),origin=init.headers?.Origin;
  if(u.origin===TID82_PILOT.apiOrigin){
   if(u.pathname==='/healthz')return Response.json({status:'candidate-ready',tidSync:'enabled'});
   if(init.method==='OPTIONS')return new Response(null,{status:origin===TID82_PILOT.origin?204:403,headers:origin===TID82_PILOT.origin?{'Access-Control-Allow-Origin':origin}:{}});
   if(u.pathname.includes('/teachapp/'))return Response.json({error:'pilot-workspace'},{status:404});
   return Response.json({error:'unauthorized'},{status:401});
  }
  const file=u.pathname==='/'?'index.html':u.pathname.slice(1);
  return new Response(tamper&&file==='sw.js'?'wrong':readFileSync(join(output,'pages',file)),{headers:{'X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':csp}});
 };
 assert.equal(await probeTid82Pilot({output,fetcher:fake}),true);
 assert.ok(calls.every(c=>['GET','OPTIONS'].includes(c.method)&&!c.headers.Authorization));
 tamper=true;await assert.rejects(probeTid82Pilot({output,fetcher:fake}),/Pages bytes/);
});
