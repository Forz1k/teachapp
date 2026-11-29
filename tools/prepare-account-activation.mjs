/* Local-only activation packet. No deploy, no network, no mutation of source,
 * existing relay, Firebase rules, or account data. Keep operator files private. */
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,realpathSync,existsSync,lstatSync,readdirSync} from 'node:fs';
import {resolve,relative,sep,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {primaryPortal} from '../js/public-portal.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const digest=v=>createHash('sha256').update(v).digest('hex');
const fresh=()=>randomBytes(32).toString('hex');
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const dedicatedWorker='teachapp-platform-https-candidate';
const dedicatedOrigin=x=>typeof x==='string'&&/^https:\/\/teachapp-platform-https-candidate\.[a-z0-9-]+\.workers\.dev$/.test(x);
const accountIdValid=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const exact=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const expectedFiles=['client-config.js','worker-config.json','worker-secrets.json','operator-setup-code.txt','review.json'];
const cloudflareApi='https://api.cloudflare.com/client/v4';
const tokenOK=t=>typeof t==='string'&&/^[A-Za-z0-9_-]{20,512}$/.test(t);
const outside=(root,p)=>{const rel=relative(root,p);return rel==='..'||rel.startsWith('..'+sep);};
export function accountActivationPlan({apiOrigin,workspace,sourceSha,accountId,portal=primaryPortal,rootCode,backupKey,epoch}){
 check(dedicatedOrigin(apiOrigin),'Use the dedicated TeachApp ID Worker address, never the existing relay.');
 check(accountIdValid(accountId),'Explicit reviewed Cloudflare account ID required.');
 check(typeof workspace==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(workspace),'Explicit workspace ID required.');
 check(typeof sourceSha==='string'&&/^[a-f0-9]{40}$/.test(sourceSha),'Exact reviewed source SHA required.');
 check(typeof portal?.origin==='string'&&typeof portal?.apiKey==='string'&&/^[A-Za-z0-9_-]{10,150}$/.test(portal.apiKey)&&typeof portal?.owner==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(portal.owner),'Existing primary Firebase portal required.');
 const projectId=/^https:\/\/([a-z][a-z0-9-]{4,28}[a-z0-9])-default-rtdb(?:\.[a-z0-9-]+)?\.(?:firebasedatabase\.app|firebaseio\.com)$/.exec(portal.origin)?.[1];
 check(projectId,'Confirm the original Firebase project ID; cannot infer it from this database origin.');
 check([rootCode,backupKey,epoch].every(hash)&&new Set([rootCode,backupKey,epoch]).size===3,'Three independent random 256-bit values required.');
 const origin='https://forz1k.github.io',appPath='/teachapp/',firebase={projectId,apiKey:portal.apiKey};
 const client={origin,apiOrigin,appPath,workspace,firebase};
 const identity=JSON.stringify({provider:'firebase',...firebase,epoch});
 const vars={TEACHAPP_PLATFORM_STAGE:'candidate',TEACHAPP_PLATFORM_ORIGIN:origin,TEACHAPP_PLATFORM_API_ORIGIN:apiOrigin,TEACHAPP_PLATFORM_IDENTITY:identity,TEACHAPP_PLATFORM_OPERATOR_IDENTITY:digest(JSON.stringify(['https://securetoken.google.com/'+projectId,portal.owner]))};
 const secrets={TEACHAPP_PLATFORM_ROOT_HASH:digest(rootCode),TEACHAPP_PLATFORM_BACKUP_KEY:backupKey};
 const review={sourceSha,accountId,origin,appPath,apiOrigin,workspace,projectId,databaseOrigin:portal.origin,portalSlug:portal.slug,operatorIdentity:vars.TEACHAPP_PLATFORM_OPERATOR_IDENTITY,configDigest:digest(JSON.stringify(client)),deployed:false,releaseAuthorized:false};
 return {client,vars,secrets,review,rootCode};
}
function reviewedCheckout(root,sourceSha){
 root=realpathSync(root);
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 check(realpathSync(git(['rev-parse','--show-toplevel']))===root&&git(['rev-parse','HEAD'])===sourceSha&&!git(['status','--porcelain','--untracked-files=no']),'Check out the exact reviewed SHA with no tracked modifications.');
 const candidate=JSON.parse(readFileSync(join(root,'wrangler.platform-candidate.jsonc'),'utf8'));
 check(candidate.name===dedicatedWorker&&candidate.main==='server/platform-worker.mjs'&&candidate.workers_dev===false&&candidate.preview_urls===false&&!candidate.routes&&!candidate.vars&&!candidate.env&&!candidate.account_id&&candidate.observability?.enabled===false,'Unexpected checked-in Worker configuration.');
 check(/^\s*export const teachappIdConfig\s*=\s*null;\s*$/m.test(readFileSync(join(root,'js/teachapp-id-config.js'),'utf8')),'Checked-in PWA must remain disabled before activation.');
 return {root,candidate};
}
function packetFiles(root,candidate,plan){
 const worker={...candidate,main:join(root,candidate.main),account_id:plan.review.accountId,workers_dev:true,vars:plan.vars};
 return {
  'client-config.js':'/* Locally prepared public configuration; separate review and exact-SHA CI required before release. */\nexport const teachappIdConfig = Object.freeze('+JSON.stringify(plan.client,null,2)+');\n',
  'worker-config.json':JSON.stringify(worker,null,2)+'\n',
  'worker-secrets.json':JSON.stringify(plan.secrets,null,2)+'\n',
  'operator-setup-code.txt':plan.rootCode+'\n',
  'review.json':JSON.stringify(plan.review,null,2)+'\n'
 };
}
function privateDirectory(root,output){
 output=resolve(output);
 const parent=realpathSync(dirname(output));
 check(parent===dirname(output)&&outside(root,output),'Output must be outside the repository (no symlink).');
 return output;
}
export function prepareAccountActivation({root,output,apiOrigin,workspace,sourceSha,accountId}){
 const checked=reviewedCheckout(root,sourceSha);root=checked.root;output=privateDirectory(root,output);
 check(!existsSync(output),'Use a new private output directory.');
 const plan=accountActivationPlan({apiOrigin,workspace,sourceSha,accountId,rootCode:fresh(),backupKey:fresh(),epoch:fresh()});
 const files=packetFiles(root,checked.candidate,plan);
 mkdirSync(output,{mode:0o700});
 for(const [name,body] of Object.entries(files))writeFileSync(join(output,name),body,{mode:0o600,flag:'wx'});
 return plan.review;
}
// Verification reconstructs every byte from the trusted checkout and the
// independently supplied operator pins. It never evaluates client JS.
function privateMode(st){return process.platform==='win32'||(st.mode&0o077)===0&&(!process.getuid||st.uid===process.getuid());}
export function verifyAccountActivation({root,output,apiOrigin,workspace,sourceSha,accountId}){
 const checked=reviewedCheckout(root,sourceSha);root=checked.root;output=privateDirectory(root,output);
 const dir=lstatSync(output);
 check(dir.isDirectory()&&!dir.isSymbolicLink()&&realpathSync(output)===output&&privateMode(dir),'Packet must be a private real directory.');
 check(exact(readdirSync(output).sort(),[...expectedFiles].sort()),'Unexpected packet files.');
 const files=Object.fromEntries(expectedFiles.map(name=>{
  const p=join(output,name),st=lstatSync(p);
  check(st.isFile()&&!st.isSymbolicLink()&&realpathSync(p)===p&&st.nlink===1&&st.size<=65536&&privateMode(st),'Unsafe packet file: '+name);
  return [name,readFileSync(p,'utf8')];
 }));
 let worker,secrets,identity;
 try{worker=JSON.parse(files['worker-config.json']);secrets=JSON.parse(files['worker-secrets.json']);identity=JSON.parse(worker.vars.TEACHAPP_PLATFORM_IDENTITY);}catch{throw Error('Malformed packet configuration.');}
 const plan=accountActivationPlan({apiOrigin,workspace,sourceSha,accountId,rootCode:files['operator-setup-code.txt'].trim(),backupKey:secrets.TEACHAPP_PLATFORM_BACKUP_KEY,epoch:identity.epoch});
 const expected=packetFiles(root,checked.candidate,plan);
 for(const name of expectedFiles)check(files[name]===expected[name],'Packet mismatch: '+name);
 return {...plan.review,packetVerified:true,remoteVerified:false};
}
// Explicit account-scoped read-only preflight before generating keys or deploying.
// A restricted token may not list all scripts: a missing name is never a proof
// of availability. The operator must confirm it in the full-account dashboard
// immediately before creation. No remote response or token is logged.
export async function checkCloudflareAccount({accountId,apiOrigin,token,fetcher=globalThis.fetch,timeoutMs=8000}){
 check(accountIdValid(accountId)&&dedicatedOrigin(apiOrigin),'Exact reviewed Cloudflare account ID and dedicated Worker origin required.');
 check(tokenOK(token)&&typeof fetcher==='function','Set a local account-scoped Workers read-only API token.');
 check(Number.isInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=15000,'Invalid Cloudflare timeout.');
 const prefix='/accounts/'+accountId+'/workers/';
 async function read(path){
  const url=cloudflareApi+prefix+path;
  let res;
  try{res=await fetcher(url,{method:'GET',headers:{Accept:'application/json',Authorization:'Bearer '+token},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(timeoutMs)});}
  catch{throw Error('Cloudflare read-only request failed: '+path);}
  check(res.status===200&&!res.redirected&&(!res.url||res.url===url)&&/^application\/json(?:;|$)/i.test(res.headers.get('content-type')||''),'Cloudflare read-only response refused: '+path);
  const reader=res.body?.getReader();check(reader,'Cloudflare response missing: '+path);
  let n=0,chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>2*1024*1024){await reader.cancel();throw Error('Cloudflare response too large.');}chunks.push(value);}}
  catch{throw Error('Cloudflare response unreadable: '+path);}finally{reader.releaseLock();}
  let body;
  try{body=JSON.parse(Buffer.concat(chunks.map(x=>Buffer.from(x))).toString('utf8'));}catch{throw Error('Cloudflare response not JSON: '+path);}
  check(body?.success===true&&Array.isArray(body.errors)&&body.errors.length===0,'Cloudflare did not confirm successful read: '+path);
  return body;
 }
 const sub=await read('subdomain');
 const namespace=sub.result?.subdomain;
 check(typeof namespace==='string'&&/^[a-z0-9-]+$/.test(namespace)&&apiOrigin==='https://'+dedicatedWorker+'.'+namespace+'.workers.dev','Workers subdomain does not match the reviewed address.');
 const scripts=await read('scripts'),rows=scripts.result;
 check(Array.isArray(rows)&&rows.every(r=>typeof r?.id==='string'&&r.id.length>0)&&new Set(rows.map(r=>r.id)).size===rows.length,'Incomplete or ambiguous Worker list.');
 const info=scripts.result_info;
 if(info!==undefined){
  check(info&&typeof info==='object'&&(!('page' in info)||info.page===1)&&(!('total_pages' in info)||info.total_pages===1)&&(!('count' in info)||info.count===rows.length)&&(!('total_count' in info)||info.total_count===rows.length),'Worker list is not complete.');
 }
 return {accountId,apiOrigin,namespace,accountReadVerified:true,workerListed:rows.some(r=>r.id===dedicatedWorker),dashboardConfirmationRequired:true,deploymentAuthorized:false};
}
// Optional, explicit read-only checks. No auth header, secrets, workspace
// initialization or writes. OPTIONS is answered before workspace dispatch.
export async function probeAccountActivation(review,{fetcher=globalThis.fetch,timeoutMs=8000}={}){
 check(review?.packetVerified===true&&dedicatedOrigin(review.apiOrigin)&&review.origin==='https://forz1k.github.io'&&/^[A-Za-z0-9_-]{1,64}$/.test(review.workspace),'Verify the local packet first.');
 check(Number.isInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=15000,'Invalid probe timeout.');
 const request=async(path,init)=>{
  const url=review.apiOrigin+path;
  const response=await fetcher(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(timeoutMs)});
  check(!response.redirected&&(!response.url||response.url===url),'Unexpected probe redirect.');
  return response;
 };
 const health=await request('/healthz',{method:'GET',headers:{Accept:'application/json'}});
 check(health.status===200&&/^application\/json(?:;|$)/i.test(health.headers.get('content-type')||''),'Candidate health check failed.');
 const reader=health.body?.getReader();check(reader,'Missing health response.');
 let size=0,parts=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2048){await reader.cancel();throw Error('Oversized health response.');}parts.push(value);}}finally{reader.releaseLock();}
 let status;
 try{status=JSON.parse(Buffer.concat(parts.map(x=>Buffer.from(x))).toString('utf8'));}catch{throw Error('Invalid health response.');}
 check(exact(status,{status:'candidate-ready'}),'Candidate is not ready.');
 const path='/v1/workspaces/'+review.workspace+'/me';
 const preflight=origin=>request(path,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization,content-type'}});
 const allowed=await preflight(review.origin),denied=await preflight('https://untrusted.example.invalid');
 check(allowed.status===204&&allowed.headers.get('Access-Control-Allow-Origin')===review.origin&&/\bGET\b/i.test(allowed.headers.get('Access-Control-Allow-Methods')||'')&&/\bauthorization\b/i.test(allowed.headers.get('Access-Control-Allow-Headers')||'')&&/\bcontent-type\b/i.test(allowed.headers.get('Access-Control-Allow-Headers')||''),'Approved origin CORS check failed.');
 check(denied.status===403&&!denied.headers.has('Access-Control-Allow-Origin'),'Unapproved origin was not rejected.');
 return {...review,remoteVerified:true,health:'candidate-ready',cors:'verified',authenticationVerified:false,deployed:false,releaseAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const args=process.argv.slice(2);
  if(args[0]==='--check-cloudflare'){
   const [,accountId,apiOrigin,...extra]=args;
   check(accountId&&apiOrigin&&!extra.length,'Usage: node tools/prepare-account-activation.mjs --check-cloudflare CLOUDFLARE_ACCOUNT_ID EXACT_DEDICATED_WORKER_ORIGIN');
   const result=await checkCloudflareAccount({accountId,apiOrigin,token:process.env.CLOUDFLARE_API_TOKEN});
   console.log(JSON.stringify(result,null,2));
   if(result.workerListed){console.error('Existing Worker: preserve its state and secrets. Do not prepare a replacement.');process.exitCode=2;}
   else console.log('Worker not listed by this token; confirm full-account dashboard immediately before creation. No deployment authorization.');
  }else{
  const [mode,output,apiOrigin,workspace,sourceSha,accountId,...rest]=args;
  check(['--prepare-new-worker','--verify-packet','--probe-health'].includes(mode)&&output&&apiOrigin&&workspace&&sourceSha&&accountId&&!rest.length,'Usage: node tools/prepare-account-activation.mjs --prepare-new-worker|--verify-packet|--probe-health PRIVATE_DIRECTORY EXACT_DEDICATED_WORKER_ORIGIN WORKSPACE REVIEWED_SHA CLOUDFLARE_ACCOUNT_ID');
  const options={root:process.cwd(),output,apiOrigin,workspace,sourceSha,accountId};
  const review=mode==='--prepare-new-worker'?prepareAccountActivation(options):verifyAccountActivation(options);
  if(mode==='--probe-health'){
   await probeAccountActivation(review);
   console.log('HEALTH AND CORS PASS. Authentication, physical acceptance and release remain unverified.');
  }else console.log((mode==='--prepare-new-worker'?'LOCAL ACTIVATION PACKET PREPARED: ':'LOCAL ACTIVATION PACKET VERIFIED: ')+review.projectId+'; '+review.apiOrigin+'. No deployment or release authorization. Keep the directory private.');
  }
 }catch(error){console.error('Activation preparation refused: '+error.message);process.exitCode=1;}
}
