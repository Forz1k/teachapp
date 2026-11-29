/* Operator-only preparation for the isolated iPhone acceptance site.
 * No network writes, no new credentials, no publication. Never deploy the
 * parent output directory or the original activation packet to Pages.
 */
import {readFileSync,writeFileSync,existsSync,realpathSync,mkdirSync,lstatSync} from 'node:fs';
import {join,resolve,dirname,relative,sep} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {accountActivationPlan} from './prepare-account-activation.mjs';
import {buildStaticRelease} from './build-static-release.mjs';
import {packageManifest,verifyPackage} from './release-package-integrity.mjs';
import {teachappIdConfig as cfg} from '../js/teachapp-id-config.js';
import {iphonePreviewOrigin} from '../server/platform-config.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const shaOK=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=x=>createHash('sha256').update(x).digest('hex');
const originalSha='0a4abedbf053c1c7746c941d1a633079fef7a482';
const apiOrigin='https://teachapp-platform-https-candidate.forzik.workers.dev';
const primaryOrigin='https://forz1k.github.io';
export const syncPreviewOrigin='https://teachapp-sync-id-preview.forzik.workers.dev';
const headers='/*\n  X-Robots-Tag: noindex, nofollow\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: connect-src \'self\' '+apiOrigin+' '+syncPreviewOrigin+' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com; frame-ancestors \'none\'; base-uri \'self\'\n';
function safeRead(path){
 const st=lstatSync(path);check(st.isFile()&&!st.isSymbolicLink()&&st.size<131072&&realpathSync(path)===path,'Unsafe private input file.');
 return readFileSync(path,'utf8');
}
function privateSibling(root,path){
 const out=resolve(path),rel=relative(root,out);
 check(realpathSync(dirname(out))===dirname(out)&&(rel==='..'||rel.startsWith('..'+sep)),'Use a private directory outside the checkout.');
 return out;
}
function validateConfig(config){
 check(config?.origin===iphonePreviewOrigin&&config.apiOrigin===apiOrigin&&config.appPath==='/'&&config.workspace==='teachapp'&&config.firebase?.projectId==='teachapp-96626','Unexpected iPhone public config.');
}
export function previewWorkerPlan({root,template,originalWorker,review,secretRecord,rootCode,config=cfg}){
 validateConfig(config);
 const identity=JSON.parse(originalWorker.vars.TEACHAPP_PLATFORM_IDENTITY);
 const p=accountActivationPlan({apiOrigin,workspace:'teachapp',sourceSha:originalSha,accountId:review.accountId,rootCode,backupKey:secretRecord.TEACHAPP_PLATFORM_BACKUP_KEY,epoch:identity.epoch});
 check(same(p.review,review)&&same(p.secrets,secretRecord),'Original activation packet review or secrets mismatch.');
 check(same(config,{...p.client,origin:iphonePreviewOrigin,appPath:'/'}),'iPhone config does not match approved original project.');
 const expected={...template,main:join(root,template.main),account_id:review.accountId,workers_dev:true,vars:p.vars};
 check(template.name==='teachapp-platform-https-candidate'&&template.main==='server/platform-worker.mjs'&&template.workers_dev===false&&template.preview_urls===false&&!template.vars&&!template.env&&!template.account_id&&same(expected,originalWorker),'Original Worker config mismatch.');
 return {...expected,vars:{...expected.vars,TEACHAPP_PLATFORM_PREVIEW_ORIGIN:iphonePreviewOrigin}};
}
export async function probeIphonePreview({output,sha,fetcher=globalThis.fetch}){
 const manifest=JSON.parse(safeRead(join(output,'static-manifest.json')));
 check(manifest.sha===sha&&manifest.version==='8.1.0-rc.10','Wrong preview manifest.');
 const base=apiOrigin+'/v1/workspaces/teachapp/me';
 async function request(url,opts={}){const r=await fetcher(url,{...opts,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});check(!r.redirected&&(!r.url||r.url===url),'Unexpected redirect.');return r;}
 const health=await request(apiOrigin+'/healthz');check(health.status===200&&(await health.json()).status==='candidate-ready','Worker health failed.');
 for(const origin of [primaryOrigin,iphonePreviewOrigin,'https://untrusted.example.invalid','https://x.teachapp-id-preview.pages.dev']){
  const r=await request(base,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization,content-type'}});
  if([primaryOrigin,iphonePreviewOrigin].includes(origin))check(r.status===204&&r.headers.get('Access-Control-Allow-Origin')===origin&&/\bauthorization\b/i.test(r.headers.get('Access-Control-Allow-Headers')||''),'Approved CORS failed.');
  else check(r.status===403&&!r.headers.has('Access-Control-Allow-Origin'),'Foreign CORS not rejected.');
 }
 // Canonical HTML URLs on Pages must return the exact packaged bytes
 // without redirects; also verify all security headers on those documents.
 for(const [path,file] of [['','index.html'],['live/','live/index.html'],['js/teachapp-id-config.js','js/teachapp-id-config.js'],['js/version.js','js/version.js'],['sw.js','sw.js']]){
  const r=await request(iphonePreviewOrigin+'/'+path);
  const bytes=Buffer.from(await r.arrayBuffer());
  const expected=readFileSync(join(output,'pages',file));
  check(r.status===200&&hash(bytes)===hash(expected)&&/noindex/i.test(r.headers.get('X-Robots-Tag')||'')&&(r.headers.get('Content-Security-Policy')||'').includes('connect-src')&&(r.headers.get('Content-Security-Policy')||'').includes(syncPreviewOrigin)&&!(r.headers.get('Content-Security-Policy')||'').includes('teachapp-sync-beta.forzik.workers.dev'),'Pages bytes or safety headers mismatch: '+path);
 }
 return true;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [mode,packetDir,outputDir,sha,...extra]=process.argv.slice(2);
  check(['--prepare','--probe'].includes(mode)&&packetDir&&outputDir&&shaOK(sha)&&!extra.length,'Usage: node tools/iphone-preview.mjs --prepare|--probe ORIGINAL_PACKET NEW_PRIVATE_OUTPUT EXACT_SHA');
  const root=realpathSync(process.cwd()),packet=privateSibling(root,packetDir),output=privateSibling(root,outputDir);
  const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  check(git(['rev-parse','HEAD'])===sha&&!git(['status','--porcelain','--untracked-files=no']),'Exact clean configured checkout required.');
  validateConfig(cfg);
  if(mode==='--prepare'){
   check(!existsSync(output)&&realpathSync(packet)===packet&&dirname(packet)===dirname(output)&&packet!==output,'Use a new private sibling of the original packet.');
   const originalWorker=JSON.parse(safeRead(join(packet,'worker-config.json'))),review=JSON.parse(safeRead(join(packet,'review.json'))),secretRecord=JSON.parse(safeRead(join(packet,'worker-secrets.json'))),rootCode=safeRead(join(packet,'operator-setup-code.txt')).trim();
   const template=JSON.parse(safeRead(join(root,'wrangler.platform-candidate.jsonc')));
   const worker=previewWorkerPlan({root,template,originalWorker,review,secretRecord,rootCode});
   mkdirSync(output,{mode:0o700});const pages=join(output,'pages');buildStaticRelease(root,pages);
   const manifest=packageManifest(pages,sha);check(manifest.version==='8.1.0-rc.10','Unexpected version.');verifyPackage(pages,sha,manifest);
   writeFileSync(join(output,'static-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
   writeFileSync(join(output,'worker-config.json'),JSON.stringify(worker,null,2)+'\n',{flag:'wx',mode:0o600});
   writeFileSync(join(pages,'_headers'),headers,{flag:'wx'});
   console.log('IPHONE PREVIEW PREPARED: '+manifest.files.length+' static files + Pages headers; existing Worker identity and bindings preserved. Deploy only pages subdirectory. No remote changes.');
  }else{await probeIphonePreview({output,sha});console.log('IPHONE PREVIEW HEALTH, BOTH ORIGINS, DENIED ORIGINS AND PAGES BYTES PASS. No writes.');}
 }catch(e){console.error('iPhone preview refused: '+e.message);process.exitCode=1;}
}
