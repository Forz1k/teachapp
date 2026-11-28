/* Local-only activation packet. No deploy, no network, no mutation of source,
 * existing relay, Firebase rules, or account data. Keep operator files private. */
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,realpathSync,existsSync,lstatSync} from 'node:fs';
import {resolve,relative,sep,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {primaryPortal} from '../js/public-portal.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const digest=v=>createHash('sha256').update(v).digest('hex');
const fresh=()=>randomBytes(32).toString('hex');
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const dedicatedWorker='teachapp-platform-https-candidate';
const outside=(root,p)=>{const rel=relative(root,p);return rel==='..'||rel.startsWith('..'+sep);};
export function accountActivationPlan({apiOrigin,workspace,sourceSha,portal=primaryPortal,rootCode,backupKey,epoch}){
 check(typeof apiOrigin==='string'&&/^https:\/\/teachapp-platform-https-candidate\.[a-z0-9-]+\.workers\.dev$/.test(apiOrigin),'Use the dedicated TeachApp ID Worker address, never the existing relay.');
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
 const review={sourceSha,origin,appPath,apiOrigin,workspace,projectId,databaseOrigin:portal.origin,portalSlug:portal.slug,operatorIdentity:vars.TEACHAPP_PLATFORM_OPERATOR_IDENTITY,configDigest:digest(JSON.stringify(client)),deployed:false,releaseAuthorized:false};
 return {client,vars,secrets,review,rootCode};
}
export function prepareAccountActivation({root,output,apiOrigin,workspace,sourceSha}){
 root=realpathSync(root);output=resolve(output);
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 check(realpathSync(git(['rev-parse','--show-toplevel']))===root&&git(['rev-parse','HEAD'])===sourceSha&&!git(['status','--porcelain','--untracked-files=no']),'Check out the exact reviewed SHA with no tracked modifications.');
 check(!existsSync(output),'Use a new private output directory.');
 const parent=realpathSync(dirname(output));
 check(!lstatSync(parent).isSymbolicLink()&&parent===dirname(output)&&outside(root,output),'Output must be outside the repository (no symlink).');
 const candidate=JSON.parse(readFileSync(join(root,'wrangler.platform-candidate.jsonc'),'utf8'));
 check(candidate.name===dedicatedWorker&&candidate.main==='server/platform-worker.mjs'&&candidate.workers_dev===false&&candidate.preview_urls===false&&!candidate.routes&&!candidate.vars&&!candidate.env&&candidate.observability?.enabled===false,'Unexpected checked-in Worker configuration.');
 check(/export const teachappIdConfig\s*=\s*null;/.test(readFileSync(join(root,'js/teachapp-id-config.js'),'utf8')),'Checked-in PWA must remain disabled before activation.');
 const plan=accountActivationPlan({apiOrigin,workspace,sourceSha,rootCode:fresh(),backupKey:fresh(),epoch:fresh()});
 const worker={...candidate,main:join(root,candidate.main),workers_dev:true,vars:plan.vars};
 const files={
  'client-config.js':'/* Locally prepared public configuration; separate review and exact-SHA CI required before release. */\nexport const teachappIdConfig = Object.freeze('+JSON.stringify(plan.client,null,2)+');\n',
  'worker-config.json':JSON.stringify(worker,null,2)+'\n',
  'worker-secrets.json':JSON.stringify(plan.secrets,null,2)+'\n',
  'operator-setup-code.txt':plan.rootCode+'\n',
  'review.json':JSON.stringify(plan.review,null,2)+'\n'
 };
 mkdirSync(output,{mode:0o700});
 for(const [name,body] of Object.entries(files))writeFileSync(join(output,name),body,{mode:0o600,flag:'wx'});
 return plan.review;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [confirmation,output,apiOrigin,workspace,sourceSha,...rest]=process.argv.slice(2);
  check(confirmation==='--prepare-new-worker'&&output&&apiOrigin&&workspace&&sourceSha&&!rest.length,'Usage: node tools/prepare-account-activation.mjs --prepare-new-worker PRIVATE_DIRECTORY EXACT_DEDICATED_WORKER_ORIGIN WORKSPACE REVIEWED_SHA');
  const review=prepareAccountActivation({root:process.cwd(),output,apiOrigin,workspace,sourceSha});
  console.log('LOCAL ACTIVATION PACKET PREPARED: '+review.projectId+'; '+review.apiOrigin+'. No deployment or release authorization. Keep the directory private.');
 }catch(error){console.error('Activation preparation refused: '+error.message);process.exitCode=1;}
}
