/* Upgrade the existing dedicated Worker, never create a replacement.
 * Local preparation only; no deploy or workspace writes. */
import {readFileSync,writeFileSync,mkdirSync,existsSync,lstatSync,realpathSync} from 'node:fs';
import {join,resolve,dirname,relative,sep,isAbsolute} from 'node:path';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {previewWorkerPlan} from './iphone-preview.mjs';
import {teachappIdConfig as cfg} from '../js/teachapp-id-config.js';
import {APP_VERSION} from '../js/version.js';
const check=(x,msg)=>{if(!x)throw Error(msg);};
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const primary='https://forz1k.github.io',preview='https://teachapp-id-preview.pages.dev',api='https://teachapp-platform-https-candidate.forzik.workers.dev';
const privateMode=st=>process.platform==='win32'||((st.mode&0o077)===0&&(!process.getuid||st.uid===process.getuid()));
export function tidUpgradePlan({root,template,originalWorker,review,secretRecord,rootCode,currentWorker,config=cfg}){
 check(config?.tidSync===true&&config.origin===primary&&config.apiOrigin===api&&config.appPath==='/teachapp/'&&config.workspace==='teachapp','Expected approved main TID client.');
 const {tidSync,...publicConfig}=config;
 const entry=join(root,template.main);
 const relocate=w=>{
  check(typeof w?.main==='string'&&(isAbsolute(w.main)||/^[A-Za-z]:[\\/]/.test(w.main))&&w.main.replaceAll('\\','/').endsWith('/server/platform-worker.mjs'),'Unexpected prior Worker entrypoint.');
  return {...w,main:entry};
 };
 const previous=previewWorkerPlan({root,template,originalWorker:relocate(originalWorker),review,secretRecord,rootCode,config:{...publicConfig,origin:preview,appPath:'/'}});
 check(eq(previous,relocate(currentWorker)),'Current Worker config differs from approved RC8. Reconcile manually; do not overwrite.');
 return {...previous,vars:{...previous.vars,TEACHAPP_TID_SYNC_ENABLED:'true'}};
}
function privatePath(root,p,exists=true){
 const out=resolve(p),r=relative(root,out);
 check((r==='..'||r.startsWith('..'+sep))&&realpathSync(dirname(out))===dirname(out),'Use a private directory outside the repository.');
 if(exists){const st=lstatSync(out);check(st.isDirectory()&&!st.isSymbolicLink()&&realpathSync(out)===out&&privateMode(st),'Private real directory required.');}
 return out;
}
function readPrivate(dir,name){
 const p=join(dir,name),st=lstatSync(p);
 check(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size<=131072&&realpathSync(p)===p&&privateMode(st),'Unsafe private input: '+name);
 return readFileSync(p,'utf8');
}
function writeNew(dir,name,value){writeFileSync(join(dir,name),value,{flag:'wx',mode:0o600});}
export async function probeTidUpgrade({fetcher=globalThis.fetch,enabled=true}={}){
 const base=api+'/v1/workspaces/teachapp/',request=async(path,init={})=>{
  const url=path.startsWith('/')?api+path:base+path;
  const r=await fetcher(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
  check(!r.redirected&&(!r.url||r.url===url),'Unexpected redirect.');return r;
 };
 const health=await request('/healthz'),info=await health.json();
 check(health.status===200&&info.status==='candidate-ready'&&info.tidSync===(enabled?'enabled':'disabled'),'Worker not ready in expected TID mode.');
 for(const origin of [primary,preview,'https://untrusted.example.invalid']){
  const r=await request('account-sync/key',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization'}});
  check(origin===primary||origin===preview?r.status===204&&r.headers.get('Access-Control-Allow-Origin')===origin&&/\bauthorization\b/i.test(r.headers.get('Access-Control-Allow-Headers')||''):r.status===403&&!r.headers.has('Access-Control-Allow-Origin'),'Unexpected CORS response.');
 }
 for(const path of ['account-sync/key','account-sync/snapshot']){
  const r=await request(path,{headers:{Origin:primary}});
  check(r.status===(enabled?401:404),'Unexpected anonymous access.');
  check((await r.json()).error===(enabled?'unauthorized':'tid-sync-disabled'),'Unexpected anonymous response.');
  const old=await request(path,{headers:{Origin:preview}});check(old.status===404&&(await old.json()).error==='tid-sync-disabled','Preview must not access production snapshots.');
 }
 return true;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [mode,packetDir,currentDir,outputDir,sha,...extra]=process.argv.slice(2);
  check(['--prepare','--verify','--create-key','--probe','--probe-disabled'].includes(mode)&&packetDir&&currentDir&&outputDir&&/^[a-f0-9]{40}$/.test(sha||'')&&!extra.length,'Usage: node tools/tid-upgrade.mjs --prepare|--verify|--create-key|--probe|--probe-disabled ORIGINAL_PACKET CURRENT_WORKER_DIR PRIVATE_OUTPUT EXACT_SHA');
  const root=realpathSync(process.cwd()),git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  check(git(['rev-parse','HEAD'])===sha&&!git(['status','--porcelain','--untracked-files=no'])&&APP_VERSION==='8.1.0-rc.13','Exact clean RC13 checkout required.');
  const packet=privatePath(root,packetDir),current=privatePath(root,currentDir),output=privatePath(root,outputDir,mode!=='--prepare');
  check(new Set([packet,current,output]).size===3,'Use separate private directories.');
  const json=(dir,name)=>JSON.parse(readPrivate(dir,name)),secretRecord=json(packet,'worker-secrets.json'),rootCode=readPrivate(packet,'operator-setup-code.txt').trim();
  const w=tidUpgradePlan({root,template:JSON.parse(readFileSync(join(root,'wrangler.platform-candidate.jsonc'),'utf8')),originalWorker:json(packet,'worker-config.json'),review:json(packet,'review.json'),secretRecord,rootCode,currentWorker:json(current,'worker-config.json')});
  const serialized=JSON.stringify(w,null,2)+'\n',review=JSON.stringify({sha,apiOrigin:api,accountId:w.account_id,worker:w.name,enabled:true},null,2)+'\n';
  if(mode==='--prepare'){
   check(!existsSync(output),'Use a new private output directory.');mkdirSync(output,{mode:0o700});
   writeNew(output,'worker-config.json',serialized);writeNew(output,'review.json',review);
   console.log('TID UPGRADE PREPARED: existing Worker, identity, bindings and migrations preserved. No deployment, no key creation.');
  }else{
   check(readPrivate(output,'worker-config.json')===serialized&&readPrivate(output,'review.json')===review,'Upgrade packet differs from reviewed checkout.');
   if(mode==='--create-key'){
    check(process.env.TEACHAPP_CONFIRM_NO_EXISTING_TID_KEY==='yes','Confirm Wrangler secret list has no TEACHAPP_TID_SYNC_KEY. Never rotate existing key.');
    check(!existsSync(join(output,'tid-sync-secret.json')),'Key file already exists; reuse and back it up. Never regenerate.');
    const key=randomBytes(32).toString('hex');check(![...Object.values(secretRecord),rootCode,JSON.parse(w.vars.TEACHAPP_PLATFORM_IDENTITY).epoch,w.vars.TEACHAPP_PLATFORM_OPERATOR_IDENTITY].includes(key),'Independent key required.');
    writeNew(output,'tid-sync-secret.json',JSON.stringify({TEACHAPP_TID_SYNC_KEY:key},null,2)+'\n');
    console.log('TID KEY PREPARED: private file created once. Keep an independent protected copy. No remote writes.');
   }else if(mode.startsWith('--probe')){
    await probeTidUpgrade({enabled:mode==='--probe'});console.log('TID WORKER PROBE PASS: health, CORS, anonymous denial and preview isolation. No workspace data read or written.');
   }else console.log('TID UPGRADE VERIFIED: exact checkout and existing config; no remote writes.');
  }
 }catch(e){console.error('TID upgrade refused: '+e.message);process.exitCode=1;}
}
