/* 8.2.3 LAB recovery. No local DB writes, network or production imports.
 * An authenticated owner compacts a fully reconstructed history, never local
 * unpushed edits. A stale CAS fails. The caller must keep an independent backup.
 */
import {openTidLedgerPacket,sealTidLedgerPacket,TID_LEDGER_LIMITS} from '../server/tid-ledger-wire-lab.mjs';
import {applyTidDelta,checkedTidProjection,tidDataDigest} from './tid-delta-lab.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export async function makeTidAnchor(data,{binding,revision}){
 check(hash(binding)&&rev(revision)&&revision>0,'invalid anchor context');
 const snapshot=checkedTidProjection(data);
 return {format:1,kind:'snapshot',binding,revision,digest:await tidDataDigest(snapshot),data:snapshot};
}
async function openAnchor(value,binding,revision){
 check(exact(value,['format','kind','binding','revision','digest','data'])&&value.format===1&&value.kind==='snapshot'&&value.binding===binding&&value.revision===revision&&hash(value.digest),'invalid anchor');
 const data=checkedTidProjection(value.data);
 check(await tidDataDigest(data)===value.digest,'anchor digest mismatch');
 return data;
}
function headOK(h,binding){
 return exact(h,['binding','revision','anchorRevision','count','bytes'])&&h.binding===binding&&rev(h.revision)&&h.revision<=TID_LEDGER_LIMITS.receipts&&rev(h.anchorRevision)&&rev(h.count)&&rev(h.bytes)&&h.count<=TID_LEDGER_LIMITS.entries&&h.bytes<=TID_LEDGER_LIMITS.total&&(h.revision===0?h.anchorRevision===0&&h.count===0&&h.bytes===0:h.anchorRevision>=1&&h.anchorRevision<=h.revision&&h.count===h.revision-h.anchorRevision+1&&h.bytes>0);
}
export async function recoverTidLedger({binding,key,getHead,getEntry,checkpoint=null,incremental=false}){
 check(hash(binding)&&hash(key),'invalid recovery binding');
 const head=await getHead();check(headOK(head,binding),'invalid head');
 if(checkpoint!==null){
  check(exact(checkpoint,['binding','revision','digest','data'])&&checkpoint.binding===binding&&rev(checkpoint.revision)&&checkpoint.revision>0&&hash(checkpoint.digest),'invalid checkpoint');
  check(await tidDataDigest(checkpoint.data)===checkpoint.digest,'checkpoint digest mismatch');
  check(head.revision>=checkpoint.revision,'stale remote head');
 }
 if(!head.revision)return {binding,revision:0,data:null,digest:null};
 let data,start=head.anchorRevision;
 // The caller supplies a previously authenticated, locally durable checkpoint.
 // Authenticate its retained packet against its digest before skipping older packets.
 if(incremental&&checkpoint&&checkpoint.revision>=head.anchorRevision){
  const r=checkpoint.revision,row=await getEntry(r),p=row?.body?.packet;
  check(row?.status===200&&row.body.revision===r&&p?.expectedRevision===r-1&&p.binding===binding,'checkpoint entry mismatch');
  const value=await openTidLedgerPacket(p,key,binding);
  if(r===head.anchorRevision){
   check(p.kind===(r===1?'anchor':'compact'),'anchor required');
   check(await tidDataDigest(await openAnchor(value,binding,r))===checkpoint.digest,'checkpoint history mismatch');
  }else check(p.kind==='delta'&&value?.format===1&&value.binding===binding&&value.baseRevision===r-1&&value.targetRevision===r&&value.targetHash===checkpoint.digest,'checkpoint history mismatch');
  data=checkedTidProjection(checkpoint.data);start=r+1;
 }
 for(let r=start;r<=head.revision;r++){
  const row=await getEntry(r);
  check(row?.status===200,'history changed or missing; retry recovery');
  const p=row.body?.packet;
  check(row.body?.revision===r&&p?.expectedRevision===r-1&&p.binding===binding,'entry revision mismatch');
  const value=await openTidLedgerPacket(p,key,binding);
  if(r===head.anchorRevision){
   check(p.kind===(r===1?'anchor':'compact'),'anchor required');
   data=await openAnchor(value,binding,r);
  }else{
   check(p.kind==='delta','unexpected history entry');
   // The committed owner delta may contain previously authorized deletions.
   // Local reconciliation against offline changes remains a separate step.
   data=await applyTidDelta(data,value,{binding,revision:r-1,allowDeletes:true});
  }
  if(checkpoint?.revision===r)check(await tidDataDigest(data)===checkpoint.digest,'checkpoint history mismatch');
 }
 const latest=await getHead();
 check(headOK(latest,binding)&&latest.revision===head.revision&&latest.anchorRevision===head.anchorRevision&&latest.bytes===head.bytes,'history changed; retry recovery');
 const digest=await tidDataDigest(data);
 return {binding,revision:head.revision,data,digest};
}
export async function prepareTidCompaction(options,{requestId,backupVerified=false}={}){
 check(backupVerified===true,'independent backup required');
 const current=await recoverTidLedger(options);
 check(current.revision>0,'empty ledger');
 const value=await makeTidAnchor(current.data,{binding:current.binding,revision:current.revision+1});
 return sealTidLedgerPacket(value,options.key,{binding:current.binding,requestId,kind:'compact',expectedRevision:current.revision});
}
