import test from 'node:test';
import assert from 'node:assert/strict';
import {accountActivationPlan,prepareAccountActivation} from '../tools/prepare-account-activation.mjs';
import {primaryPortal} from '../js/public-portal.js';
import {candidatePlatformConfig} from '../server/platform-config.mjs';
import {accountConfiguration} from '../js/account-runtime.js';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
const apiOrigin='https://teachapp-platform-https-candidate.example-synthetic.workers.dev',sourceSha='a'.repeat(40),workspace='demo';
const args={apiOrigin,sourceSha,workspace,rootCode:'b'.repeat(64),backupKey:'c'.repeat(64),epoch:'d'.repeat(64)};
const hash=v=>createHash('sha256').update(v).digest('hex');
test('Activation packet pins existing portal owner and project; dedicated Worker and public config contain no root or backup secret',()=>{
 const p=accountActivationPlan(args);
 assert.equal(p.client.firebase.apiKey,primaryPortal.apiKey);
 assert.ok(primaryPortal.origin.includes(p.client.firebase.projectId+'-default-rtdb'));
 assert.equal(p.vars.TEACHAPP_PLATFORM_OPERATOR_IDENTITY,hash(JSON.stringify(['https://securetoken.google.com/'+p.client.firebase.projectId,primaryPortal.owner])));
 assert.equal(p.secrets.TEACHAPP_PLATFORM_ROOT_HASH,hash(args.rootCode));
 assert.equal(p.secrets.TEACHAPP_PLATFORM_BACKUP_KEY,args.backupKey);
 assert.ok(!JSON.stringify(p.client).includes(args.rootCode));assert.ok(!JSON.stringify(p.client).includes(args.backupKey));assert.ok(!JSON.stringify(p.vars).includes(args.rootCode));
 assert.equal(p.review.deployed,false);assert.equal(p.review.releaseAuthorized,false);
 assert.equal(accountConfiguration(p.client,new URL(p.client.origin+p.client.appPath)),p.client);
 const env={...p.vars,...p.secrets,EDGE_LIMIT:{limit(){}},INGRESS:{idFromName(){}},WORKSPACES:{idFromName(){}}};
 assert.ok(candidatePlatformConfig(env,apiOrigin+'/healthz'));
 assert.equal(candidatePlatformConfig(env,'https://teachapp-sync-beta.forzik.workers.dev/healthz'),null);
 for(const bad of [{apiOrigin:'https://teachapp-sync-beta.forzik.workers.dev'},{apiOrigin:apiOrigin+'/foo'},{apiOrigin:'http://teachapp-platform-https-candidate.example-synthetic.workers.dev'},{workspace:'bad/workspace'},{rootCode:args.backupKey},{sourceSha:'short'},{portal:{...primaryPortal,origin:'https://unrelated.example.invalid'}}]){
  assert.throws(()=>accountActivationPlan({...args,...bad}));
 }
});
test('Activation writes only a new private directory outside source and never overwrites prior credentials',t=>{
 const root=process.cwd(),sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),temp=mkdtempSync(join(tmpdir(),'teachapp-activation-'));
 t.after(()=>rmSync(temp,{recursive:true,force:true}));
 const output=join(temp,'packet'),options={root,output,apiOrigin,workspace,sourceSha:sha};
 assert.throws(()=>prepareAccountActivation({...options,sourceSha:'0'.repeat(40)}),/exact reviewed SHA/);
 const review=prepareAccountActivation(options);
 const client=readFileSync(join(output,'client-config.js'),'utf8'),worker=JSON.parse(readFileSync(join(output,'worker-config.json'),'utf8')),secrets=JSON.parse(readFileSync(join(output,'worker-secrets.json'),'utf8')),rootCode=readFileSync(join(output,'operator-setup-code.txt'),'utf8').trim();
 assert.equal(review.deployed,false);assert.equal(worker.name,'teachapp-platform-https-candidate');assert.equal(worker.workers_dev,true);assert.equal(worker.preview_urls,false);
 assert.equal(secrets.TEACHAPP_PLATFORM_ROOT_HASH,hash(rootCode));
 assert.ok(!client.includes(rootCode));assert.ok(!client.includes(secrets.TEACHAPP_PLATFORM_BACKUP_KEY));
 assert.ok(!JSON.stringify(worker).includes(rootCode));assert.ok(!JSON.stringify(worker).includes(secrets.TEACHAPP_PLATFORM_BACKUP_KEY));
 assert.equal(statSync(output).mode&0o777,0o700);assert.equal(statSync(join(output,'worker-secrets.json')).mode&0o777,0o600);
 assert.throws(()=>prepareAccountActivation(options),/new private output/);
});
