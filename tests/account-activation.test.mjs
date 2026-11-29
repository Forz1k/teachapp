import test from 'node:test';
import assert from 'node:assert/strict';
import {accountActivationPlan,prepareAccountActivation,verifyAccountActivation,probeAccountActivation,checkCloudflareAccount} from '../tools/prepare-account-activation.mjs';
import {primaryPortal} from '../js/public-portal.js';
import {candidatePlatformConfig} from '../server/platform-config.mjs';
import {accountConfiguration} from '../js/account-runtime.js';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync,chmodSync,symlinkSync,unlinkSync,mkdirSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
const apiOrigin='https://teachapp-platform-https-candidate.example-synthetic.workers.dev',sourceSha='a'.repeat(40),workspace='demo';
const accountId='1'.repeat(32);
const args={apiOrigin,sourceSha,workspace,accountId,rootCode:'b'.repeat(64),backupKey:'c'.repeat(64),epoch:'d'.repeat(64)};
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
 for(const bad of [{accountId:'wrong'},{apiOrigin:'https://teachapp-sync-beta.forzik.workers.dev'},{apiOrigin:apiOrigin+'/foo'},{apiOrigin:'http://teachapp-platform-https-candidate.example-synthetic.workers.dev'},{workspace:'bad/workspace'},{rootCode:args.backupKey},{sourceSha:'short'},{portal:{...primaryPortal,origin:'https://unrelated.example.invalid'}}]){
  assert.throws(()=>accountActivationPlan({...args,...bad}));
 }
});
test('Activation writes only a new private directory outside source and never overwrites prior credentials',t=>{
 const temp=realpathSync(mkdtempSync(join(tmpdir(),'teachapp-activation-')));
 t.after(()=>rmSync(temp,{recursive:true,force:true}));
 const root=join(temp,'source');mkdirSync(root);mkdirSync(join(root,'js'));
 const cfg=readFileSync('wrangler.platform-candidate.jsonc','utf8');
 writeFileSync(join(root,'wrangler.platform-candidate.jsonc'),cfg);
 writeFileSync(join(root,'js','teachapp-id-config.js'),'export const teachappIdConfig=null;\n');
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 git(['init']);git(['add','.']);git(['-c','user.name=TeachApp test','-c','user.email=synthetic@example.invalid','-c','commit.gpgsign=false','commit','-m','disabled activation fixture']);
 const sha=git(['rev-parse','HEAD']);
 const output=join(temp,'packet'),options={root,output,apiOrigin,workspace,sourceSha:sha,accountId};
 assert.throws(()=>prepareAccountActivation({...options,sourceSha:'0'.repeat(40)}),/exact reviewed SHA/);
 const review=prepareAccountActivation(options);
 const client=readFileSync(join(output,'client-config.js'),'utf8'),worker=JSON.parse(readFileSync(join(output,'worker-config.json'),'utf8')),secrets=JSON.parse(readFileSync(join(output,'worker-secrets.json'),'utf8')),rootCode=readFileSync(join(output,'operator-setup-code.txt'),'utf8').trim();
 assert.equal(review.deployed,false);assert.equal(worker.name,'teachapp-platform-https-candidate');assert.equal(worker.workers_dev,true);assert.equal(worker.account_id,accountId);assert.equal(worker.preview_urls,false);
 assert.equal(secrets.TEACHAPP_PLATFORM_ROOT_HASH,hash(rootCode));
 assert.ok(!client.includes(rootCode));assert.ok(!client.includes(secrets.TEACHAPP_PLATFORM_BACKUP_KEY));
 assert.ok(!JSON.stringify(worker).includes(rootCode));assert.ok(!JSON.stringify(worker).includes(secrets.TEACHAPP_PLATFORM_BACKUP_KEY));
 assert.equal(statSync(output).mode&0o777,0o700);assert.equal(statSync(join(output,'worker-secrets.json')).mode&0o777,0o600);
 assert.throws(()=>prepareAccountActivation(options),/new private output/);
 const verified=verifyAccountActivation(options);assert.equal(verified.packetVerified,true);assert.equal(verified.remoteVerified,false);assert.equal(verified.releaseAuthorized,false);
 assert.throws(()=>verifyAccountActivation({...options,accountId:'2'.repeat(32)}),/Packet mismatch/);
 assert.throws(()=>verifyAccountActivation({...options,workspace:'other'}),/Packet mismatch/);
 const clientPath=join(output,'client-config.js'),original=readFileSync(clientPath,'utf8');
 writeFileSync(clientPath,original+'\n// changed');assert.throws(()=>verifyAccountActivation(options),/Packet mismatch/);
 writeFileSync(clientPath,original);
 const configPath=join(output,'worker-config.json'),originalWorker=readFileSync(configPath,'utf8');
 writeFileSync(configPath,JSON.stringify({...worker,account_id:'2'.repeat(32)}));assert.throws(()=>verifyAccountActivation(options),/Packet mismatch/);
 writeFileSync(configPath,originalWorker);
 const secretPath=join(output,'worker-secrets.json'),originalSecret=readFileSync(secretPath,'utf8');
 writeFileSync(secretPath,JSON.stringify({...secrets,TEACHAPP_PLATFORM_ROOT_HASH:'0'.repeat(64)}));assert.throws(()=>verifyAccountActivation(options),/Packet mismatch/);
 writeFileSync(secretPath,originalSecret);
 if(process.platform!=='win32'){chmodSync(secretPath,0o644);assert.throws(()=>verifyAccountActivation(options),/Unsafe packet file/);chmodSync(secretPath,0o600);}
 unlinkSync(clientPath);symlinkSync(configPath,clientPath);assert.throws(()=>verifyAccountActivation(options),/Unsafe packet file/);
 unlinkSync(clientPath);writeFileSync(clientPath,original,{mode:0o600});
 writeFileSync(join(output,'extra.txt'),'unexpected');assert.throws(()=>verifyAccountActivation(options),/Unexpected packet files/);
 unlinkSync(join(output,'extra.txt'));assert.equal(verifyAccountActivation(options).packetVerified,true);
 writeFileSync(join(root,'js','teachapp-id-config.js'),original);
 git(['add','.']);git(['-c','user.name=TeachApp test','-c','user.email=synthetic@example.invalid','-c','commit.gpgsign=false','commit','-m','configured fixture']);
 assert.throws(()=>prepareAccountActivation({...options,output:join(temp,'new-packet'),sourceSha:git(['rev-parse','HEAD'])}),/must remain disabled/);
});

test('Explicit activation health probe checks only dedicated GET and allowed/denied OPTIONS; no credentials or writes',async()=>{
 const review={...accountActivationPlan(args).review,packetVerified:true,remoteVerified:false},calls=[];
 const fake=async(url,init)=>{
  calls.push({url,method:init.method,headers:init.headers});
  assert.equal(init.redirect,'error');assert.ok(init.signal);assert.ok(!init.headers.Authorization);
  if(init.method==='GET')return new Response(JSON.stringify({status:'candidate-ready'}),{headers:{'Content-Type':'application/json'}});
  if(init.headers.Origin===review.origin)return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':review.origin,'Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'}});
  return new Response(null,{status:403});
 };
 const result=await probeAccountActivation(review,{fetcher:fake});
 assert.equal(result.remoteVerified,true);assert.equal(result.authenticationVerified,false);assert.equal(result.releaseAuthorized,false);
 assert.deepEqual(calls.map(c=>[c.method,c.url]),[['GET',apiOrigin+'/healthz'],['OPTIONS',apiOrigin+'/v1/workspaces/demo/me'],['OPTIONS',apiOrigin+'/v1/workspaces/demo/me']]);
 await assert.rejects(probeAccountActivation({...review,apiOrigin:'https://teachapp-sync-beta.example.workers.dev'},{fetcher:fake}),/Verify the local packet/);
 await assert.rejects(probeAccountActivation({...review,packetVerified:false},{fetcher:fake}),/Verify the local packet/);
 await assert.rejects(probeAccountActivation(review,{fetcher:async()=>new Response(JSON.stringify({status:'disabled'}),{status:503,headers:{'Content-Type':'application/json'}})}),/health check failed/);
 await assert.rejects(probeAccountActivation(review,{fetcher:async()=>new Response('x'.repeat(2049),{headers:{'Content-Type':'application/json'}})}),/Oversized/);
 await assert.rejects(probeAccountActivation(review,{fetcher:async(url,init)=>init.method==='GET'?fake(url,init):new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':review.origin,'Access-Control-Allow-Methods':'GET','Access-Control-Allow-Headers':'Authorization, Content-Type'}})}),/Unapproved origin/);
});

test('Cloudflare preflight reads the exact account only, never creates or deploys a Worker',async()=>{
 const token='synthetic-read-token-123456789',calls=[],namespace='example-synthetic';
 const reply=(result,extra={})=>new Response(JSON.stringify({success:true,errors:[],result,...extra}),{headers:{'Content-Type':'application/json'}});
 const fake=async(url,opts)=>{
  calls.push(url);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,'Bearer '+token);assert.equal(opts.body,undefined);assert.ok(opts.signal);
  return url.endsWith('/subdomain')?reply({subdomain:namespace}):reply([{id:'teachapp-sync-beta'}]);
 };
 const result=await checkCloudflareAccount({accountId,apiOrigin,token,fetcher:fake});
 assert.equal(result.accountReadVerified,true);assert.equal(result.workerListed,false);assert.equal(result.dashboardConfirmationRequired,true);assert.equal(result.deploymentAuthorized,false);
 assert.ok(!JSON.stringify(result).includes(token));
 assert.deepEqual(calls,['https://api.cloudflare.com/client/v4/accounts/'+accountId+'/workers/subdomain','https://api.cloudflare.com/client/v4/accounts/'+accountId+'/workers/scripts']);
 const existing=await checkCloudflareAccount({accountId,apiOrigin,token,fetcher:async url=>url.endsWith('/subdomain')?reply({subdomain:namespace}):reply([{id:'teachapp-platform-https-candidate'}])});
 assert.equal(existing.workerListed,true);assert.equal(existing.deploymentAuthorized,false);
});
test('Cloudflare preflight fails closed for wrong account, namespace, permissions, redirect or incomplete inventory',async()=>{
 const token='synthetic-read-token-123456789',namespace='example-synthetic';
 const reply=(result,extra={})=>new Response(JSON.stringify({success:true,errors:[],result,...extra}),{headers:{'Content-Type':'application/json'}});
 const args={accountId,apiOrigin,token};
 const goodSub=(url,otherwise)=>url.endsWith('/subdomain')?reply({subdomain:namespace}):otherwise();
 for(const bad of [
  {accountId:'bad'},{apiOrigin:'https://teachapp-sync-beta.example-synthetic.workers.dev'},{token:'bad'},
  {fetcher:async()=>reply({subdomain:'wrong'})},
  {fetcher:async()=>new Response('{}',{status:403,headers:{'Content-Type':'application/json'}})},
  {fetcher:async()=>{throw Error('provider returned '+token);}},
  {fetcher:async()=>({status:200,redirected:true,url:'https://other.example.invalid',headers:new Headers({'Content-Type':'application/json'})})},
  {fetcher:async url=>goodSub(url,()=>reply([{id:'same'},{id:'same'}]))},
  {fetcher:async url=>goodSub(url,()=>reply([{id:'other'}],{result_info:{page:1,total_pages:2,total_count:2}}))},
  {fetcher:async url=>goodSub(url,()=>reply([{id:'other'}],{success:false}))},
 ])await assert.rejects(checkCloudflareAccount({...args,fetcher:async()=>{throw Error('unexpected network');},...bad}),error=>!error.message.includes(token));
});
