import test from 'node:test';
import assert from 'node:assert/strict';
import {collectAccountReview,accountManualGates} from '../tools/account-candidate-review.mjs';
import {workflowIds} from '../tools/release-ci-evidence.mjs';
const sha='a'.repeat(40),base='b'.repeat(40),stable='c'.repeat(40),merge='d'.repeat(40);
const repo={id:1456225721,full_name:'Forz1k/teachapp'},branch='roadmap/8.1-account',hotfix='hotfix/8.0.1-live-portal';
const pr={number:216,state:'open',draft:false,head:{ref:branch,sha,repo},base:{ref:hotfix,sha:base,repo},merge_commit_sha:merge};
const parent={number:215,state:'open',head:{ref:hotfix,sha:base,repo},base:{ref:'main',sha:stable,repo}};
const runs=Object.entries(workflowIds).map(([name,workflow_id],i)=>({name,workflow_id,id:100+i,event:'pull_request',head_sha:sha,head_branch:branch,repository:repo,head_repository:repo,run_number:i+1,run_attempt:1,status:'completed',conclusion:'success',pull_requests:[pr]}));
const artifacts=['teachapp-static-review','teachapp-static-manifest','teachapp-ui-smoke'].map((name,i)=>({name,id:800+i,expired:false,size_in_bytes:100,digest:'sha256:'+'e'.repeat(64),workflow_run:{id:100,head_sha:sha,head_branch:branch,repository_id:repo.id,head_repository_id:repo.id}}));
function fake({getPR=()=>pr,getParent=()=>parent,getRuns=()=>runs,getArtifacts=()=>artifacts,changedTree=false,wrongRef=false}={}){
 let reads=0;
 return async(url,opts)=>{
  const u=new URL(url);assert.equal(u.origin,'https://api.github.com');assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');
  let data;
  if(u.pathname.endsWith('/pulls/216'))data=getPR(++reads);
  else if(u.pathname.endsWith('/pulls/215'))data=getParent();
  else if(u.pathname.includes('/git/ref/heads/')){const n=u.pathname.split('/git/ref/heads/')[1];data={ref:'refs/heads/'+n,object:{type:'commit',sha:wrongRef?stable:({[branch]:sha,[hotfix]:base,main:stable})[n]}};}
  else if(u.pathname.includes('/compare/')){const [b,h]=u.pathname.split('/compare/')[1].split('...');data={base_commit:{sha:b},merge_base_commit:{sha:b},behind_by:0,ahead_by:1,status:'ahead',files:h===merge&&changedTree?[{filename:'js/app.js'}]:[]};}
  else if(u.pathname.endsWith('/actions/runs')){assert.equal(u.searchParams.get('head_sha'),sha);const a=getRuns();data={total_count:a.length,workflow_runs:a};}
  else {assert.ok(u.pathname.endsWith('/actions/runs/100/artifacts'));const a=getArtifacts();data={total_count:a.length,artifacts:a};}
  return {ok:true,status:200,json:async()=>structuredClone(data)};
 };
}
test('8.1 stacked review pins six latest PR workflows, hotfix and stable chain, exact merge and manual gates',async()=>{
 const result=await collectAccountReview(sha,{fetcher:fake()});
 assert.equal(result.format,2);assert.equal(result.pr,216);assert.equal(result.sha,sha);assert.equal(result.mergeSha,merge);assert.equal(result.base,base);assert.equal(result.stableSha,stable);
 assert.equal(result.checks.length,6);assert.equal(result.artifacts.length,3);assert.equal(result.automaticReviewReady,true);assert.equal(result.releaseAuthorized,false);assert.deepEqual(result.manualPending,accountManualGates);
});
test('8.1 review refuses changed refs, base, merge tree, foreign artifacts and PR race',async()=>{
 for(const opts of [{wrongRef:true},{getParent:()=>({...parent,head:{...parent.head,sha:stable}})},{changedTree:true},{getPR:n=>n===1?pr:{...pr,merge_commit_sha:'f'.repeat(40)}},{getArtifacts:()=>artifacts.map((r,i)=>i===0?{...r,workflow_run:{...r.workflow_run,head_sha:base}}:r)},{getRuns:()=>runs.map((r,i)=>i===0?{...r,pull_requests:[parent]}:r)}])await assert.rejects(collectAccountReview(sha,{fetcher:fake(opts)}));
});
test('8.1 review cannot substitute push results or older passing PR runs for failed or pending latest',async()=>{
 const recent={...runs[0],id:999,run_number:999,status:'in_progress',conclusion:null};
 const pending=await collectAccountReview(sha,{fetcher:fake({getRuns:()=>[...runs,recent]})});
 assert.equal(pending.automaticReviewReady,false);assert.equal(pending.artifacts.length,0);
 const push=await collectAccountReview(sha,{fetcher:fake({getRuns:()=>runs.map(r=>({...r,event:'push'}))})});
 assert.equal(push.automaticReviewReady,false);assert.ok(push.checks.every(r=>r.status==='pending'));
 const failed=await collectAccountReview(sha,{fetcher:fake({getRuns:()=>[...runs,{...recent,status:'completed',conclusion:'failure'}]})});
 assert.equal(failed.automaticReviewReady,false);
});
