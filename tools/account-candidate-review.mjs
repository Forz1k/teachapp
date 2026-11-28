/* Exact stacked 8.1 candidate inspection. Read-only, never release authorization. */
import {workflowIds} from './release-ci-evidence.mjs';
const repo='Forz1k/teachapp',repoId=1456225721,api='https://api.github.com';
const branch='roadmap/8.1-account',hotfix='hotfix/8.0.1-live-portal',pr=216,hotfixPr=215;
const names=Object.keys(workflowIds),artifactNames=['teachapp-static-review','teachapp-static-manifest','teachapp-ui-smoke'];
export const accountManualGates=Object.freeze(["backup-school-coach","cloudflare-firebase-owner","dedicated-worker-health-cors","configured-build-exact-sha-ci","owner-recovery","pc-iphone-remembered-login","device-revocation-pairing","first-sync-both-areas","spectator-live-finish","physical-rollback","security-review"]);
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const shaOK=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v),positive=v=>Number.isSafeInteger(v)&&v>0;
const repoOK=r=>r?.id===repoId&&r.full_name?.toLowerCase()===repo.toLowerCase();
const linked=r=>r?.id===repoId;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function collectAccountReview(sha,{fetcher=globalThis.fetch,token}={}){
 check(shaOK(sha)&&typeof fetcher==='function','Exact account candidate SHA required.');
 if(token!==undefined)check(typeof token==='string'&&/^[A-Za-z0-9_]{1,512}$/.test(token),'Invalid API token');
 const headers={Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(token?{Authorization:'Bearer '+token}:{})};
 async function get(path,label){
  let r;try{r=await fetcher(api+'/repos/'+repo+path,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(20000)});}catch{throw Error(label+' request failed');}
  check(r.ok&&r.status===200,label+' unavailable');try{return await r.json();}catch{throw Error(label+' invalid JSON');}
 }
 function list(body,key,label){check(Number.isSafeInteger(body?.total_count)&&body.total_count>=0&&body.total_count<=100&&Array.isArray(body[key])&&body[key].length===body.total_count,label+' incomplete');return body[key];}
 async function ref(name,expected){
  const r=await get('/git/ref/heads/'+name,'Ref '+name);
  check(r.ref==='refs/heads/'+name&&r.object?.type==='commit'&&r.object.sha===expected,'Live refs changed: '+name);
 }
 async function chain(){
  const [p,h]=await Promise.all([get('/pulls/'+pr,'Account PR'),get('/pulls/'+hotfixPr,'Hotfix PR')]);
  const valid=(p,number,head,base)=>p.number===number&&p.state==='open'&&p.head?.ref===head&&p.base?.ref===base&&repoOK(p.head.repo)&&repoOK(p.base.repo)&&shaOK(p.head.sha)&&shaOK(p.base.sha);
  check(valid(p,pr,branch,hotfix)&&valid(h,hotfixPr,hotfix,'main')&&p.head.sha===sha&&p.base.sha===h.head.sha&&shaOK(p.merge_commit_sha)&&p.merge_commit_sha!==sha,'Stacked PR identity, base or merge changed');
  const pins={base:p.base.sha,stableSha:h.base.sha,mergeSha:p.merge_commit_sha};
  await Promise.all([ref(branch,sha),ref(hotfix,pins.base),ref('main',pins.stableSha)]);
  return pins;
 }
 async function ancestry(base,head,{identical=false}={}){
  const c=await get('/compare/'+base+'...'+head,'Candidate ancestry');
  check(c.base_commit?.sha===base&&c.merge_base_commit?.sha===base&&c.behind_by===0&&positive(c.ahead_by)&&c.status==='ahead','Candidate ancestry changed');
  if(identical)check(Array.isArray(c.files)&&c.files.length===0,'PR merge tree differs from reviewed branch');
 }
 async function runs(pins){
  const rows=list(await get('/actions/runs?'+new URLSearchParams({head_sha:sha,per_page:'100'}),'Actions'),'workflow_runs','Actions');
  check(rows.every(r=>positive(r?.id))&&new Set(rows.map(r=>r.id)).size===rows.length,'Ambiguous run IDs');
  return names.map(name=>{
   const matching=rows.filter(r=>r.workflow_id===workflowIds[name]&&r.event==='pull_request');
   for(const r of matching)check(r.name===name&&r.head_sha===sha&&r.head_branch===branch&&repoOK(r.repository)&&repoOK(r.head_repository)&&positive(r.run_number)&&positive(r.run_attempt)&&typeof r.status==='string'&&Array.isArray(r.pull_requests)&&r.pull_requests.some(p=>p.number===pr&&p.head?.ref===branch&&p.head.sha===sha&&linked(p.head.repo)&&p.base?.ref===hotfix&&p.base.sha===pins.base&&linked(p.base.repo)),'Unexpected PR run: '+name);
   matching.sort((a,b)=>b.run_number-a.run_number||b.run_attempt-a.run_attempt);
   check(matching.length<2||matching[0].run_number!==matching[1].run_number||matching[0].run_attempt!==matching[1].run_attempt,'Ambiguous latest run: '+name);
   const r=matching[0];
   if(r?.status==='completed')check(typeof r.conclusion==='string'&&r.conclusion.length>0,'Missing conclusion: '+name);
   return {name,event:'pull_request',id:r?.id??null,attempt:r?.run_attempt??null,status:!r||r.status!=='completed'?'pending':r.conclusion==='success'?'passed':'failed'};
  });
 }
 async function artifacts(primary){
  if(primary.status!=='passed')return [];
  const rows=list(await get('/actions/runs/'+primary.id+'/artifacts?per_page=100','Artifacts'),'artifacts','Artifacts');
  check(rows.every(r=>positive(r?.id))&&new Set(rows.map(r=>r.id)).size===rows.length,'Ambiguous artifact IDs');
  return artifactNames.map(name=>{
   const matching=rows.filter(r=>r.name===name&&!r.expired);check(matching.length===1,'Missing or ambiguous artifact: '+name);
   const a=matching[0],r=a.workflow_run;
   check(a.expired===false&&positive(a.size_in_bytes)&&typeof a.digest==='string'&&/^sha256:[a-f0-9]{64}$/.test(a.digest)&&r?.id===primary.id&&r.head_sha===sha&&r.head_branch===branch&&r.repository_id===repoId&&r.head_repository_id===repoId,'Invalid artifact provenance: '+name);
   return {name,id:a.id,digest:a.digest,bytes:a.size_in_bytes,runId:primary.id};
  });
 }
 const pins=await chain();
 await ancestry(pins.stableSha,pins.base);await ancestry(pins.base,sha);await ancestry(sha,pins.mergeSha,{identical:true});
 const checks=await runs(pins),primary=checks.find(r=>r.name==='TeachApp'),files=await artifacts(primary);
 check(same(await runs(pins),checks)&&same(await artifacts(primary),files)&&same(await chain(),pins),'Review changed during collection');
 return {format:2,sha,...pins,pr,checks,artifacts:files,automaticReviewReady:checks.every(r=>r.status==='passed')&&files.length===3,manualPending:[...accountManualGates],releaseAuthorized:false};
}
