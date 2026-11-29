/* Isolated synthetic LAB database. Never uses the production IndexedDB name.
 * Stores the snapshot, checkpoint and outbox together; no account key persisted.
 * This is not the production encrypted-at-rest adapter.
 */
import {checkedTidProjection} from './tid-delta-lab.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
export async function openTidClientLabStore({indexedDB,name,seed,binding}){
 check(indexedDB&&typeof name==='string'&&/^teachapp-tid-lab-[a-z0-9-]{1,64}$/.test(name)&&/^[a-f0-9]{64}$/.test(binding),'invalid isolated database');
 const initial=checkedTidProjection(seed);
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open(name,1);
  req.onupgradeneeded=()=>req.result.createObjectStore('state');
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('LAB database blocked'));
 });
 const read=()=>new Promise((resolve,reject)=>{
  const tx=db.transaction('state','readonly'),req=tx.objectStore('state').get('workspace');
  tx.oncomplete=()=>resolve(req.result??null);tx.onabort=()=>reject(tx.error??Error('LAB read aborted'));
 });
 const mutate=(fn)=>new Promise((resolve,reject)=>{
  const tx=db.transaction('state','readwrite'),s=tx.objectStore('state'),req=s.get('workspace');let result,failure;
  req.onsuccess=()=>{try{const out=fn(req.result??null);result=out.result;if(out.write)s.put(out.write,'workspace');}catch(e){failure=e;tx.abort();}};
  tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(failure??tx.error??Error('LAB write aborted'));
 });
 try{await mutate(row=>{
  if(row){check(row.binding===binding,'different account');return {result:true};}
  return {result:true,write:{binding,generation:0,local:initial,checkpoint:null,pending:null}};
 });}catch(e){db.close();throw e;}
 return {
  read,close:()=>db.close(),
  compareAndSwap(generation,next,permitted=()=>true){return mutate(row=>{
   check(permitted(),'LAB write interrupted');
   if(!row||row.generation!==generation)return {result:false};
   check(row.binding===binding&&next.binding===binding&&Number.isSafeInteger(generation+1),'invalid local state');
   return {result:true,write:{...structuredClone(next),generation:generation+1}};
  });},
  edit(fn){return mutate(row=>{
   check(row?.binding===binding&&Number.isSafeInteger(row.generation+1),'invalid local state');
   const local=structuredClone(row.local);fn(local);
   return {result:true,write:{...row,generation:row.generation+1,local:checkedTidProjection(local)}};
  });}
 };
}
