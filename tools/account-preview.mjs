/* Operator-only local acceptance; not a production deploy or offline test.
 * Run from a trusted clean configured checkout. No real school data is copied.
 * Browser profile is new by default or explicitly resumed from a previous dedicated preview. Static requests at the
 * approved origin are fulfilled locally; only explicitly allowed API hosts
 * use the real network. No secrets or credential logging.
 */
import {readFileSync,existsSync,realpathSync,mkdirSync,lstatSync} from 'node:fs';
import {join,resolve,dirname,relative,sep} from 'node:path';
import {execFileSync} from 'node:child_process';
import {teachappIdConfig as cfg} from '../js/teachapp-id-config.js';
import {buildStaticRelease,staticReleaseFiles} from './build-static-release.mjs';
import {packageManifest} from './release-package-integrity.mjs';
import {accountConfiguration} from '../js/account-runtime.js';
const check=(v,m)=>{if(!v)throw Error(m);};
const shaOK=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',png:'image/png',svg:'image/svg+xml',webmanifest:'application/manifest+json'};
try{
 const [directory,sha,...extra]=process.argv.slice(2);
 const resume=extra.length===2&&extra[0]==='--resume-profile'?extra[1]:null;
 check(directory&&shaOK(sha)&&(!extra.length||resume),'Usage: node tools/account-preview.mjs NEW_PRIVATE_DIRECTORY EXACT_CONFIGURED_SHA [--resume-profile PREVIOUS_PREVIEW_DIRECTORY]');
 const root=realpathSync(process.cwd()),out=resolve(directory),parent=realpathSync(dirname(out)),rel=relative(root,out);
 check(parent===dirname(out)&&(rel==='..'||rel.startsWith('..'+sep))&&!existsSync(out),'Use a new directory outside the checkout (no symlinks).');
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 check(git(['rev-parse','HEAD'])===sha&&!git(['status','--porcelain','--untracked-files=no']),'Exact clean configured checkout required.');
 check(cfg?.origin==='https://forz1k.github.io'&&cfg?.appPath==='/teachapp/'&&cfg?.apiOrigin==='https://teachapp-platform-https-candidate.forzik.workers.dev'&&cfg?.workspace==='teachapp'&&cfg?.firebase?.projectId==='teachapp-96626'&&accountConfiguration(cfg,new URL(cfg.origin+cfg.appPath)),'Unexpected public account config.');
 let profile=join(out,'browser-profile');
 if(resume){
  const old=resolve(resume),oldStatic=join(old,'static'),oldConfig=join(oldStatic,'js','teachapp-id-config.js');
  check(dirname(old)===parent&&old!==out&&existsSync(old)&&realpathSync(old)===old,'Resume only from a previous preview beside the new directory.');
  profile=join(old,'browser-profile');
  check(existsSync(profile)&&lstatSync(profile).isDirectory()&&realpathSync(profile)===profile&&existsSync(oldStatic)&&realpathSync(oldStatic)===oldStatic&&existsSync(oldConfig)&&realpathSync(oldConfig)===oldConfig,'Previous dedicated profile not found.');
  check(readFileSync(oldConfig,'utf8')===readFileSync(join(root,'js','teachapp-id-config.js'),'utf8')&&/8\.1\.0-rc\.[67]/.test(readFileSync(join(oldStatic,'sw.js'),'utf8')),'Previous preview configuration mismatch.');
 }
 mkdirSync(out,{mode:0o700});const staticRoot=join(out,'static');buildStaticRelease(root,staticRoot);
 const manifest=packageManifest(staticRoot,sha),allowed=new Set(staticReleaseFiles(readFileSync(join(staticRoot,'sw.js'),'utf8')));
 check(manifest.version==='8.1.0-rc.7','Unexpected candidate version.');
 const {chromium}=await import('playwright');
 const ctx=await chromium.launchPersistentContext(profile,{headless:false,channel:'msedge',serviceWorkers:'block',acceptDownloads:false});
 try{
  await ctx.route('**/*',async route=>{
   const u=new URL(route.request().url()),method=route.request().method();
   if(u.origin===cfg.origin){
    if(!['GET','HEAD'].includes(method)||!u.pathname.startsWith(cfg.appPath))return route.abort();
    const path=u.pathname.slice(cfg.appPath.length)||'index.html';
    if(!allowed.has(path))return route.abort();
    const file=join(staticRoot,path),ext=path.split('.').pop();
    return route.fulfill({status:200,contentType:mime[ext]||'application/octet-stream',body:method==='HEAD'?undefined:readFileSync(file)});
   }
   // Only actual authentication and isolated TeachApp ID API. Existing
   // spectator DB / relay and unrelated network requests are intentionally blocked.
   if(u.origin===cfg.apiOrigin||['https://identitytoolkit.googleapis.com','https://securetoken.googleapis.com'].includes(u.origin))return route.continue();
   return route.abort();
  });
  const page=ctx.pages()[0]||await ctx.newPage();
  await page.goto(cfg.origin+cfg.appPath);
  console.log('LOCAL ACCOUNT PREVIEW READY: '+manifest.version+'; '+manifest.files.length+' verified local files. Real authentication and dedicated API only. Service workers, legacy relay and spectator DB blocked. No production publication.');
  await new Promise(resolve=>ctx.once('close',resolve));
 }finally{await ctx.close().catch(()=>{});}
}catch(e){console.error('Preview refused: '+e.message);process.exitCode=1;}
