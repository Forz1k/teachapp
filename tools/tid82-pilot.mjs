/* Operator-only isolated physical acceptance packet. No deployment, no
 * production credentials, data access, Firebase writes or release approval. */
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,realpathSync,mkdirSync,lstatSync,readdirSync} from 'node:fs';
import {join,resolve,dirname,relative,sep} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {accountActivationPlan} from './prepare-account-activation.mjs';
import {buildStaticRelease,staticReleaseFiles} from './build-static-release.mjs';
import {packageManifest} from './release-package-integrity.mjs';
import {validateLabConfigs} from './lab-config-check.mjs';
import {TID82_PILOT as pilot} from '../server/tid-migration-lab.mjs';
import {TID82_PILOT as clientPilot} from '../js/rollout-policy.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);},same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=x=>createHash('sha256').update(x).digest('hex'),fresh=()=>randomBytes(32).toString('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const workerName='teachapp-platform-8-2-pilot',primaryApi='https://teachapp-platform-https-candidate.forzik.workers.dev';
const headers="/*\n  X-Robots-Tag: noindex, nofollow\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: connect-src 'self' "+pilot.apiOrigin+" https://identitytoolkit.googleapis.com https://securetoken.googleapis.com; frame-ancestors 'none'; base-uri 'self'\n";
const privateMode=st=>process.platform==='win32'||(st.mode&0o077)===0&&(!process.getuid||st.uid===process.getuid());
const save=(p,data)=>writeFileSync(p,data,{flag:'wx',mode:0o600});
const json=v=>JSON.stringify(v,null,2)+'\n';
export function tid82PilotPlan({root,template,sha,accountId,rootCode,backupKey,epoch,tidKey}){
 check(same(pilot,clientPilot),'Client/server pilot pins differ');
 check([rootCode,backupKey,epoch,tidKey].every(hex)&&new Set([rootCode,backupKey,epoch,tidKey]).size===4,'Four independent 256-bit pilot values required');
 check(template?.name==='teachapp-platform-https-candidate'&&template.main==='server/platform-worker.mjs'&&template.workers_dev===false&&template.preview_urls===false&&!template.vars&&!template.env&&!template.routes&&!template.account_id&&template.observability?.enabled===false&&template.durable_objects?.bindings?.every(b=>!b.script_name),'Unexpected reviewed Worker template');
 validateLabConfigs(path=>path==='wrangler.platform-candidate.jsonc'?JSON.stringify(template):readFileSync(join(root,path),'utf8'));
 const p=accountActivationPlan({apiOrigin:primaryApi,workspace:pilot.workspace,sourceSha:sha,accountId,rootCode,backupKey,epoch});
 check(p.client.firebase.projectId===pilot.projectId,'Approved Firebase project mismatch');
 const config={origin:pilot.origin,apiOrigin:pilot.apiOrigin,appPath:'/',workspace:pilot.workspace,tidSync:true,tidV2Pilot:true,firebase:p.client.firebase};
 const vars={...p.vars,TEACHAPP_PLATFORM_ORIGIN:pilot.origin,TEACHAPP_PLATFORM_API_ORIGIN:pilot.apiOrigin,TEACHAPP_TID_SYNC_ENABLED:'true',TEACHAPP_TID_V2_PILOT_ENABLED:'true'};
 const secrets={...p.secrets,TEACHAPP_TID_SYNC_KEY:tidKey};
 check(!Object.values(secrets).includes(vars.TEACHAPP_PLATFORM_OPERATOR_IDENTITY)&&new Set(Object.values(secrets)).size===3,'Independent pilot secrets required');
 const worker={...template,name:workerName,main:join(root,template.main),account_id:accountId,workers_dev:true,vars};
 const review={sha,accountId,worker:workerName,origin:pilot.origin,apiOrigin:pilot.apiOrigin,workspace:pilot.workspace,projectId:pilot.projectId,syntheticOnly:true,productionAuthorized:false,deployed:false};
 return {worker,secrets,rootCode,review,client:'/* Isolated 8.2 physical acceptance only. */\nexport const teachappIdConfig = Object.freeze('+JSON.stringify(config,null,2)+');\n'};
}
function readPrivate(path,limit=1048576){
 const s=lstatSync(path);check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=limit&&realpathSync(path)===path&&privateMode(s),'Unsafe private file');
 return readFileSync(path,'utf8');
}
function packetPath(root,path){
 const out=resolve(path),r=relative(root,out);check((r==='..'||r.startsWith('..'+sep))&&realpathSync(dirname(out))===dirname(out),'Private output must be outside checkout');return out;
}
function verifyPages(root,output,sha,plan){
 const pages=join(output,'pages'),manifest=JSON.parse(readPrivate(join(output,'static-manifest.json')));
 const expected=[...staticReleaseFiles(readFileSync(join(root,'sw.js'),'utf8')),'.nojekyll'].sort(),found=[];
 function walk(dir,prefix=''){
  check(realpathSync(dir)===dir&&lstatSync(dir).isDirectory(),'Unsafe Pages directory');
  for(const name of readdirSync(dir)){
   const p=join(dir,name),rel=prefix+name,st=lstatSync(p);check(!st.isSymbolicLink(),'Symlink in Pages packet');
   if(st.isDirectory()){check(expected.some(f=>f.startsWith(rel+'/')),'Unexpected Pages directory');walk(p,rel+'/');}
   else{check(st.isFile()&&st.nlink===1&&realpathSync(p)===p,'Unsafe Pages file');found.push(rel);}
  }
 }
 walk(pages);check(same(found.sort(),[...expected,'_headers'].sort()),'Missing or extra Pages files');
 check(manifest.sha===sha&&manifest.format===1&&Array.isArray(manifest.files)&&same(manifest.files.map(f=>f.path),expected),'Manifest paths or SHA mismatch');
 for(const row of manifest.files){
  const bytes=readFileSync(join(pages,row.path)),source=row.path==='js/teachapp-id-config.js'?Buffer.from(plan.client):row.path==='.nojekyll'?Buffer.alloc(0):readFileSync(join(root,row.path));
  check(bytes.equals(source)&&row.bytes===bytes.length&&row.sha256===hash(bytes),'Pages bytes differ: '+row.path);
 }
 const version=/^export const APP_VERSION = '([0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.]+)?)';\s*$/.exec(readFileSync(join(pages,'js/version.js'),'utf8'))?.[1];
 check(version&&manifest.version===version&&readFileSync(join(pages,'sw.js'),'utf8').split(/\r?\n/).includes("const VERSION = 'v"+version+"';"),'Pilot manifest version differs');
 check(readFileSync(join(pages,'_headers'),'utf8')===headers,'Pages CSP differs');
 return manifest;
}
export async function probeTid82Pilot({output,fetcher=globalThis.fetch}){
 const base=pilot.apiOrigin+'/v1/workspaces/'+pilot.workspace+'/account-sync/v2/status';
 async function req(url,init={}){const r=await fetcher(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});check(!r.redirected&&(!r.url||r.url===url),'Unexpected redirect');return r;}
 const health=await req(pilot.apiOrigin+'/healthz');check(health.status===200&&same(await health.json(),{status:'candidate-ready',tidSync:'enabled'}),'Pilot Worker not ready');
 const anon=await req(base,{headers:{Origin:pilot.origin}});check(anon.status===401&&(await anon.json()).error==='unauthorized','Anonymous v2 must be denied');
 const wrong=await req(base.replace('/'+pilot.workspace+'/','/teachapp/'),{headers:{Origin:pilot.origin}});check(wrong.status===404&&(await wrong.json()).error==='pilot-workspace','Foreign workspace must be denied');
 for(const origin of [pilot.origin,'https://forz1k.github.io','https://teachapp-id-preview.pages.dev']){
  const r=await req(base,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization,content-type'}});
  check(origin===pilot.origin?r.status===204&&r.headers.get('Access-Control-Allow-Origin')===origin:r.status===403&&!r.headers.has('Access-Control-Allow-Origin'),'Unexpected CORS');
 }
 for(const [url,file] of [['','index.html'],['js/teachapp-id-config.js','js/teachapp-id-config.js'],['js/version.js','js/version.js'],['sw.js','sw.js']]){
  const r=await req(pilot.origin+'/'+url),bytes=Buffer.from(await r.arrayBuffer()),csp=r.headers.get('Content-Security-Policy')||'';
  check(r.status===200&&bytes.equals(readFileSync(join(output,'pages',file)))&&/noindex/i.test(r.headers.get('X-Robots-Tag')||'')&&csp.includes(pilot.apiOrigin)&&!csp.includes(primaryApi)&&!csp.includes('firebaseio.com')&&!csp.includes('firebasedatabase.app'),'Pilot Pages bytes or isolation headers differ');
 }
 return true;
}
// Public entrypoints used by local CLI and the exact-source CI rehearsal.
// These functions perform filesystem work only; never deploy or contact cloud.
const packetFiles=['worker-config.json','worker-secrets.json','operator-setup-code.txt','review.json','static-manifest.json','pages'];
export function prepareTid82PilotPacket({root,output,sha,accountId,template,confirmed=false}){
 root=realpathSync(root);output=packetPath(root,output);
 check(confirmed===true,'Confirm BOTH new names absent in Cloudflare Dashboard (never replace an existing Worker or Pages project)');
 check(!existsSync(output),'Use a new private directory; never regenerate credentials');
 const plan=tid82PilotPlan({root,template,sha,accountId,rootCode:fresh(),backupKey:fresh(),epoch:fresh(),tidKey:fresh()});
 mkdirSync(output,{mode:0o700});const pages=join(output,'pages');buildStaticRelease(root,pages);
 writeFileSync(join(pages,'js/teachapp-id-config.js'),plan.client);
 const manifest=packageManifest(pages,sha);save(join(output,'static-manifest.json'),json(manifest));save(join(pages,'_headers'),headers);
 save(join(output,'worker-config.json'),json(plan.worker));save(join(output,'worker-secrets.json'),json(plan.secrets));save(join(output,'operator-setup-code.txt'),plan.rootCode+'\n');save(join(output,'review.json'),json(plan.review));
 verifyPages(root,output,sha,plan);
 return {review:plan.review,files:manifest.files.length,version:manifest.version};
}
export function verifyTid82PilotPacket({root,output,sha,accountId,template}){
 root=realpathSync(root);output=packetPath(root,output);
 const st=lstatSync(output);check(st.isDirectory()&&!st.isSymbolicLink()&&realpathSync(output)===output&&privateMode(st)&&same(readdirSync(output).sort(),[...packetFiles].sort()),'Unsafe or incomplete private packet');
 const w=JSON.parse(readPrivate(join(output,'worker-config.json'))),secrets=JSON.parse(readPrivate(join(output,'worker-secrets.json'))),identity=JSON.parse(w.vars.TEACHAPP_PLATFORM_IDENTITY);
 const plan=tid82PilotPlan({root,template,sha,accountId,rootCode:readPrivate(join(output,'operator-setup-code.txt')).trim(),backupKey:secrets.TEACHAPP_PLATFORM_BACKUP_KEY,epoch:identity.epoch,tidKey:secrets.TEACHAPP_TID_SYNC_KEY});
 check(same(w,plan.worker)&&same(secrets,plan.secrets)&&same(JSON.parse(readPrivate(join(output,'review.json'))),plan.review),'Private pilot packet differs from reviewed configuration');
 const manifest=verifyPages(root,output,sha,plan);
 return {review:plan.review,files:manifest.files.length,version:manifest.version};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [mode,path,sha,accountId,...extra]=process.argv.slice(2);
  check(['--prepare','--verify','--probe'].includes(mode)&&path&&/^[a-f0-9]{40}$/.test(sha||'')&&/^[a-f0-9]{32}$/.test(accountId||'')&&!extra.length,'Usage: node tools/tid82-pilot.mjs --prepare|--verify|--probe PRIVATE_DIRECTORY EXACT_SHA CLOUDFLARE_ACCOUNT_ID');
  const root=realpathSync(process.cwd()),git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  check(git(['rev-parse','HEAD'])===sha&&!git(['status','--porcelain','--untracked-files=no']),'Exact clean reviewed checkout required');
  const output=packetPath(root,path),template=JSON.parse(readFileSync(join(root,'wrangler.platform-candidate.jsonc'),'utf8')),options={root,output,template,sha,accountId};
  if(mode==='--prepare'){
   prepareTid82PilotPacket({...options,confirmed:process.env.TEACHAPP_CONFIRM_NEW_TID82_PILOT==='yes'});
   console.log('8.2 PILOT PREPARED: independent Worker, new keys and isolated Pages. No remote changes. Deploy only pages/ to Pages.');
  }else{
   verifyTid82PilotPacket(options);
   if(mode==='--probe'){await probeTid82Pilot({output});console.log('8.2 PILOT PROBE PASS: health, CORS, anonymous denial, workspace isolation and Pages bytes. No writes.');}
   else console.log('8.2 PILOT PACKET VERIFIED: exact files and independent configuration. No deployment authorization.');
  }
 }catch(e){console.error('8.2 pilot refused: '+e.message);process.exitCode=1;}
}
