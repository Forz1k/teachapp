/* Dedicated, synthetic-data-only sync acceptance. Never target the old relay.
 * Secrets are generated locally, stored outside the checkout, not printed.
 * No network writes; Wrangler deployment is a separate operator action. */
import {readFileSync,writeFileSync,existsSync,realpathSync,mkdirSync,lstatSync} from 'node:fs';
import {join,resolve,dirname,relative,sep} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createPersonalCode,personalCredentials,personalTokenHashes,parsePersonalCode} from '../js/personal-sync.js';
import {iphonePreviewOrigin} from '../server/platform-config.mjs';
import {syncPreviewOrigin} from './iphone-preview.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const name='teachapp-sync-id-preview',areas=['school','coach'];
export function relayPreviewConfig(root,accountId,template){
 check(/^[a-f0-9]{32}$/.test(accountId),'Invalid Cloudflare account ID');
 check(template.name==='teachapp-sync-beta'&&template.main==='server/cloudflare-relay.mjs'&&template.workers_dev===true&&template.preview_urls===false&&!template.vars&&!template.env&&!template.account_id&&!template.routes,'Unexpected relay template');
 return {...template,name,main:join(root,template.main),account_id:accountId,vars:{TEACHAPP_SYNC_ORIGIN:iphonePreviewOrigin}};
}
export async function probeSyncPreview(code,{fetcher=globalThis.fetch,requireEmpty=true}={}){
 check(parsePersonalCode(code).endpoint===syncPreviewOrigin,'Wrong relay endpoint');
 async function req(path,options={}){const url=syncPreviewOrigin+path,r=await fetcher(url,{...options,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});check(!r.redirected&&(!r.url||r.url===url),'Unexpected relay redirect');return r;}
 const health=await req('/healthz');check(health.status===200&&(await health.json()).status==='ready','Relay health failed');
 for(const area of areas){
  const path='/v1/snapshot/'+area;
  for(const origin of [iphonePreviewOrigin,'https://forz1k.github.io','https://untrusted.example.invalid']){
   const r=await req(path,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization,content-type'}});
   if(origin===iphonePreviewOrigin)check(r.status===204&&r.headers.get('Access-Control-Allow-Origin')===origin&&/\bauthorization\b/i.test(r.headers.get('Access-Control-Allow-Headers')||''),'Preview relay CORS failed');
   else check(r.status===403&&!r.headers.has('Access-Control-Allow-Origin'),'Unapproved relay origin allowed');
  }
  const denied=await req(path,{headers:{Origin:iphonePreviewOrigin}});check(denied.status===401,'Unauthenticated relay access not rejected');
  const {token}=await personalCredentials(code,area),r=await req(path,{headers:{Origin:iphonePreviewOrigin,Authorization:'Bearer '+token}});
  check(r.status===200&&r.headers.get('Access-Control-Allow-Origin')===iphonePreviewOrigin,'Authenticated relay read failed');
  const body=await r.json();check(Number.isSafeInteger(body.revision)&&body.revision>=0,'Invalid relay revision');
  if(requireEmpty)check(body.revision===0&&body.envelope===null,'Relay contains existing data; do not initialize');
 }
 return true;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [mode,directory,sha,accountId,...extra]=process.argv.slice(2);
  check(['--prepare','--probe'].includes(mode)&&directory&&/^[a-f0-9]{40}$/.test(sha)&&/^[a-f0-9]{32}$/.test(accountId)&&!extra.length,'Usage: node tools/prepare-sync-preview.mjs --prepare|--probe PRIVATE_DIRECTORY EXACT_SHA CLOUDFLARE_ACCOUNT_ID');
  const root=realpathSync(process.cwd()),out=resolve(directory),rel=relative(root,out);
  check(realpathSync(dirname(out))===dirname(out)&&(rel==='..'||rel.startsWith('..'+sep)),'Private directory must be outside checkout');
  const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  check(git(['rev-parse','HEAD'])===sha&&!git(['status','--porcelain','--untracked-files=no']),'Exact clean reviewed checkout required');
  if(mode==='--prepare'){
   check(!existsSync(out),'Use a new directory; never regenerate existing credentials');
   const template=JSON.parse(readFileSync(join(root,'wrangler.jsonc'),'utf8')),worker=relayPreviewConfig(root,accountId,template);
   const code=createPersonalCode(syncPreviewOrigin),hashes=await personalTokenHashes(code);
   mkdirSync(out,{mode:0o700});
   const save=(file,body)=>writeFileSync(join(out,file),body,{mode:0o600,flag:'wx'});
   save('worker-config.json',JSON.stringify(worker,null,2)+'\n');
   save('worker-secrets.json',JSON.stringify({TEACHAPP_SYNC_TOKEN_HASHES:JSON.stringify(hashes)},null,2)+'\n');
   save('personal-code.txt',code+'\n');
   save('review.json',JSON.stringify({sha,accountId,origin:iphonePreviewOrigin,endpoint:syncPreviewOrigin,syntheticOnly:true},null,2)+'\n');
   console.log('SYNC PREVIEW PREPARED: '+name+'; new private keys; no remote changes. Do not publish this directory.');
  }else{
   check(realpathSync(out)===out&&lstatSync(out).isDirectory(),'Unsafe private directory');
   const review=JSON.parse(readFileSync(join(out,'review.json'),'utf8'));
   check(review.sha===sha&&review.accountId===accountId&&review.endpoint===syncPreviewOrigin&&review.syntheticOnly===true,'Preview review mismatch');
   const code=readFileSync(join(out,'personal-code.txt'),'utf8').trim();
   await probeSyncPreview(code);
   console.log('SYNC PREVIEW PASS: health, CORS, unauthorized access rejected, school and coach revision 0. No writes.');
  }
 }catch(e){console.error('Sync preview refused: '+e.message);process.exitCode=1;}
}
