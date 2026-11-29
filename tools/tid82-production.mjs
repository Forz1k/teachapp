/* Local production activation review. Never deploy, mutate data, rotate
 * secrets or authorize a release from CI. Physical acceptance is attested by
 * the operator, not inferred by this program. Existing Worker identity and
 * all secret bindings are preserved. */
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,existsSync,realpathSync,lstatSync,readdirSync} from 'node:fs';
import {join,resolve,relative,dirname,sep} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {tidUpgradePlan} from './tid-upgrade.mjs';
import {teachappIdConfig as currentConfig} from '../js/teachapp-id-config.js';
import {TID82_PRODUCTION as production,TID82_PILOT as pilot} from '../server/tid-migration-lab.mjs';
import {TID82_PRODUCTION as clientProduction} from '../js/rollout-policy.js';
import {validateLabConfigs} from './lab-config-check.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),json=v=>JSON.stringify(v,null,2)+'\n';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const shaOK=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const hash=v=>createHash('sha256').update(v).digest('hex');
const time=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export const TID82_ACCEPTANCE_CHECKS=Object.freeze([
 'pcAndIphone','isolatedPilotProbe','encryptedLocalMigration','independentSchoolAndCoachRecovery','initialV1Exchange','v2Migration','blankDeviceJoin','bothDirections','offlineAndRestart','conflictAndDeleteReview','lostAck','deviceRevocation','backupRestoreAndCompaction','keyEpochTransitionRehearsed','forwardRollbackAndLocalReview','liveRegression','legacyInventoryAndRetirement','productionBackupAndRestore','loadAndCapacityReview'
]);
export function validateTid82Acceptance(acceptance,sha){
 check(shaOK(sha)&&exact(acceptance,['app','version','candidateSha','pilotOrigin','pilotWorkspace','acceptedAt','checks','legacyAudit','operatorApproved'])&&acceptance.app==='teachapp-82-acceptance'&&acceptance.version===1&&acceptance.candidateSha===sha&&acceptance.pilotOrigin===pilot.origin&&acceptance.pilotWorkspace===pilot.workspace&&time(acceptance.acceptedAt)&&acceptance.operatorApproved===true,'Exact candidate physical acceptance and operator approval required');
 check(exact(acceptance.checks,TID82_ACCEPTANCE_CHECKS)&&TID82_ACCEPTANCE_CHECKS.every(k=>acceptance.checks[k]===true),'Incomplete operator acceptance checks');
 const a=acceptance.legacyAudit;
 check(exact(a,['app','version','operatorInventoryConfirmed','relays','verifiedAt','writes','productionAuthorized'])&&a.app==='teachapp-legacy-audit-report'&&a.version===1&&a.operatorInventoryConfirmed===true&&a.writes===false&&a.productionAuthorized===false&&time(a.verifiedAt)&&Date.parse(a.verifiedAt)<=Date.parse(acceptance.acceptedAt)&&Array.isArray(a.relays)&&a.relays.length>0&&a.relays.length<=8,'Verified legacy retirement report required');
 const endpoints=new Set();
 for(const row of a.relays){
  let endpoint;try{endpoint=new URL(row.endpoint);}catch{}
  check(exact(row,['endpoint','areas','knownTap1','knownIndividual'])&&endpoint?.protocol==='https:'&&endpoint.origin===row.endpoint&&!endpoints.has(row.endpoint)&&Number.isSafeInteger(row.knownTap1)&&row.knownTap1>=0&&row.knownTap1<=32&&Number.isSafeInteger(row.knownIndividual)&&row.knownIndividual>=0&&row.knownIndividual<=256&&exact(row.areas,['school','coach']),'Invalid retirement evidence');
  endpoints.add(row.endpoint);
  for(const area of ['school','coach']){
   const v=row.areas[area];
   check(exact(v,['registeredRevoked','adminMode','knownGrantsDenied'])&&Number.isSafeInteger(v.registeredRevoked)&&v.registeredRevoked>=0&&v.registeredRevoked<=128&&['disabled','inventory-verified'].includes(v.adminMode)&&v.knownGrantsDenied===true&&(v.adminMode!=='disabled'||v.registeredRevoked===0),'Incomplete contour retirement evidence');
  }
 }
 return hash(json(acceptance));
}
export function tid82ProductionPlan({root,template,originalWorker,review,secretRecord,rootCode,previewWorker,tid81Worker,acceptance,sha,config=currentConfig}){
 const digest=validateTid82Acceptance(acceptance,sha);
 check(same(production,clientProduction),'Client/server production pins differ');
 validateLabConfigs(path=>path==='wrangler.platform-candidate.jsonc'?JSON.stringify(template):readFileSync(join(root,path),'utf8'));
 check(config?.tidSync===true&&!config.tidV2Production&&!config.tidV2Review&&!config.tidV2Lab&&!config.tidV2Pilot,'Expected unchanged 8.1 client config');
 const expected=tidUpgradePlan({root,template,originalWorker,review,secretRecord,rootCode,currentWorker:previewWorker,config});
 const main=join(root,template.main);
 check(typeof tid81Worker?.main==='string'&&tid81Worker.main.replaceAll('\\','/').endsWith('/server/platform-worker.mjs')&&same({...tid81Worker,main},expected),'Existing 8.1 Worker differs from reviewed configuration');
 const worker={...expected,vars:{...expected.vars,TEACHAPP_TID_V2_PRODUCTION_ENABLED:'true',TEACHAPP_TID_V2_REVIEW_DIGEST:digest}};
 const client={...config,tidV2Production:true,tidV2Review:digest};
 const approval={app:'teachapp-82-production-plan',version:1,sha,accountId:worker.account_id,worker:worker.name,origin:production.origin,apiOrigin:production.apiOrigin,workspace:production.workspace,reviewDigest:digest,operatorAttested:true,physicalVerificationPerformedByTool:false,deployed:false,releaseAuthorized:false};
 return {'worker-config.json':json(worker),'client-config.js':'/* Operator-reviewed 8.2 production configuration; apply in separate exact-SHA CI PR. */\nexport const teachappIdConfig = Object.freeze('+JSON.stringify(client,null,2)+');\n','worker-config-v2-disabled.json':json(expected),'review.json':json(approval)};
}
export async function probeTid82Production({fetcher=globalThis.fetch}={}){
 const root=production.apiOrigin+'/v1/workspaces/',path='/account-sync/v2/status';
 const get=async(url,origin,method='GET')=>{
  const res=await fetcher(url,{method,headers:{...(origin?{Origin:origin}:{}),...(method==='OPTIONS'?{'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization'}:{})},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  check(!res.redirected&&(!res.url||res.url===url),'Unexpected redirect');return res;
 };
 const h=await get(production.apiOrigin+'/healthz');check(h.status===200&&(await h.json()).tidSync==='enabled','Existing TID health not confirmed');
 const deny=await get(root+production.workspace+path,production.origin);check(deny.status===401&&(await deny.json()).error==='unauthorized','Production v2 not enabled or anonymous denial failed');
 const old=await get(root+production.workspace+path,'https://teachapp-id-preview.pages.dev');check(old.status===404&&(await old.json()).error==='tid-sync-disabled','Old preview has v2 access');
 const other=await get(root+'other-workspace'+path,production.origin);check(other.status===404&&(await other.json()).error==='tid-v2-disabled','Unexpected workspace v2 access');
 const cors=await get(root+production.workspace+path,production.origin,'OPTIONS');check(cors.status===204&&cors.headers.get('Access-Control-Allow-Origin')===production.origin,'Production CORS failed');
 return true;
}
const privateMode=st=>process.platform==='win32'||(st.mode&0o077)===0&&(!process.getuid||st.uid===process.getuid());
function outside(root,p){const r=relative(root,p);return r==='..'||r.startsWith('..'+sep);}
function privateDir(root,p,existing=true){
 p=resolve(p);check(outside(root,p)&&realpathSync(dirname(p))===dirname(p),'Private directory outside repository required');
 if(existing){const st=lstatSync(p);check(st.isDirectory()&&!st.isSymbolicLink()&&realpathSync(p)===p&&privateMode(st),'Unsafe private directory');}
 return p;
}
function readPrivate(root,p){
 p=resolve(p);const st=lstatSync(p);check(outside(root,p)&&st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size<=262144&&realpathSync(p)===p&&privateMode(st),'Unsafe private input');
 return readFileSync(p,'utf8');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [mode,packetDir,previewDir,tid81Dir,acceptanceFile,out,sha,...extra]=process.argv.slice(2);
  check(['--prepare','--verify','--probe'].includes(mode)&&packetDir&&previewDir&&tid81Dir&&acceptanceFile&&out&&shaOK(sha)&&!extra.length,'Usage: node tools/tid82-production.mjs --prepare|--verify|--probe ORIGINAL_PACKET RC8_DIR TID81_DIR PRIVATE_ACCEPTANCE_JSON PRIVATE_OUTPUT EXACT_SHA');
  const root=realpathSync(process.cwd()),git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  check(git(['rev-parse','HEAD'])===sha&&!git(['status','--porcelain','--untracked-files=no']),'Exact clean accepted candidate checkout required');
  const packet=privateDir(root,packetDir),preview=privateDir(root,previewDir),current=privateDir(root,tid81Dir),output=privateDir(root,out,mode!=='--prepare');
  check(new Set([packet,preview,current,output]).size===4,'Use separate private directories');
  const j=(dir,name)=>JSON.parse(readPrivate(root,join(dir,name)));
  const files=tid82ProductionPlan({root,template:JSON.parse(readFileSync(join(root,'wrangler.platform-candidate.jsonc'),'utf8')),originalWorker:j(packet,'worker-config.json'),review:j(packet,'review.json'),secretRecord:j(packet,'worker-secrets.json'),rootCode:readPrivate(root,join(packet,'operator-setup-code.txt')).trim(),previewWorker:j(preview,'worker-config.json'),tid81Worker:j(current,'worker-config.json'),acceptance:JSON.parse(readPrivate(root,acceptanceFile)),sha});
  if(mode==='--prepare'){
   check(process.env.TEACHAPP_CONFIRM_TID82_PRODUCTION==='yes'&&!existsSync(output),'Explicit production review and new output directory required');
   mkdirSync(output,{mode:0o700});
   for(const [name,body] of Object.entries(files))writeFileSync(join(output,name),body,{flag:'wx',mode:0o600});
   console.log('8.2 PRODUCTION PLAN PREPARED: existing Worker and keys preserved. No deploy or release authorization.');
  }else{
   check(same(readdirSync(output).sort(),Object.keys(files).sort())&&Object.entries(files).every(([name,body])=>readPrivate(root,join(output,name))===body),'Production plan differs from reviewed inputs');
   if(mode==='--probe'){await probeTid82Production();console.log('8.2 PRODUCTION PROBE PASS: anonymous denial, scope and CORS. No authenticated access or writes.');}
   else console.log('8.2 PRODUCTION PLAN VERIFIED. No deployment or release authorization.');
  }
 }catch(e){console.error('Production plan refused: '+e.message);process.exitCode=1;}
}
