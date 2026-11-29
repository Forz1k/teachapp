/* 8.2 LAB: deterministic record-level patch for the existing TID projection.
 * No runtime, network, storage, credentials or production activation.
 * Callers must authenticate/encrypt the entire patch and enforce CAS.
 */
import {SCHEMA} from '../js/db.js';
import {projectTidData} from '../js/tid-sync.js';
import {syncValuesEqual as same} from '../js/sync.js';

const names=Object.keys(SCHEMA).sort();
const allowed=new Set(names.filter(n=>n!=='coachLive'));
const MAX_OPS=100000;
const enc=new TextEncoder();
const check=(ok,message)=>{if(!ok)throw Error(message);};
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
const rev=n=>Number.isSafeInteger(n)&&n>=0;
const hash=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const validId=s=>typeof s==='string'&&s.length>0;
const order=(a,b)=>a<b?-1:a>b?1:0;
const canonical=v=>{
 if(v===null||typeof v==='boolean'||typeof v==='string')return JSON.stringify(v);
 if(typeof v==='number'){check(Number.isFinite(v),'non-JSON number');return JSON.stringify(v);}
 check(v&&typeof v==='object','non-JSON value');
 if(Array.isArray(v)){check(Object.keys(v).length===v.length&&v.every((_,i)=>Object.hasOwn(v,i)),'invalid array');return '['+v.map(canonical).join(',')+']';}
 check(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null,'non-JSON object');
 return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
};
async function digest(value){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(canonical(value)))),x=>x.toString(16).padStart(2,'0')).join('');
}
function projection(data){
 // No silent filtering at the wire boundary: private fields and LIVE drafts must already be absent.
 const projected=projectTidData(data);
 check(exact(data,names)&&names.every(n=>Array.isArray(data[n])&&data[n].every(r=>validId(r?.id))&&new Set(data[n].map(r=>r.id)).size===data[n].length),'invalid snapshot');
 check(names.every(n=>same([...data[n]].sort((a,b)=>order(a.id,b.id)),projected[n])),'non-projected snapshot');
 canonical(projected);
 return projected;
}
export async function tidDataDigest(data){return digest(projection(data));}
export function checkedTidProjection(data){return projection(data);}
const index=rows=>new Map(rows.map(r=>[r.id,r]));
const opOrder=(a,b)=>order(a.store,b.store)||order(a.id,b.id);
function revisions(baseRevision,targetRevision){
 check(rev(baseRevision)&&rev(targetRevision)&&targetRevision===baseRevision+1,'invalid delta revisions');
}
export async function buildTidDelta(base,target,{binding,baseRevision}={}){
 check(hash(binding)&&rev(baseRevision),'invalid delta binding');
 revisions(baseRevision,baseRevision+1);
 const a=projection(base),b=projection(target),ops=[];
 for(const store of allowed){
  const before=index(a[store]),after=index(b[store]);
  for(const id of [...new Set([...before.keys(),...after.keys()])].sort()){
   const old=before.get(id),next=after.get(id);
   if(same(old,next))continue;
   ops.push({store,id,before:old===undefined?null:await digest(old),value:next===undefined?null:structuredClone(next)});
   check(ops.length<=MAX_OPS,'too many delta operations');
  }
 }
 return {format:1,binding,baseRevision,targetRevision:baseRevision+1,baseHash:await digest(a),targetHash:await digest(b),ops};
}
export async function applyTidDelta(base,patch,{binding,revision,allowDeletes=false}={}){
 check(exact(patch,['format','binding','baseRevision','targetRevision','baseHash','targetHash','ops'])&&patch.format===1&&hash(binding)&&patch.binding===binding&&patch.baseRevision===revision&&hash(patch.baseHash)&&hash(patch.targetHash),'invalid delta context');
 revisions(patch.baseRevision,patch.targetRevision);
 check(Array.isArray(patch.ops)&&patch.ops.length<=MAX_OPS,'invalid delta operations');
 const a=projection(base);
 check(await digest(a)===patch.baseHash,'base digest mismatch');
 const maps=Object.fromEntries(names.map(n=>[n,index(a[n])]));
 let previous=null;
 for(const op of patch.ops){
  check(exact(op,['store','id','before','value'])&&allowed.has(op.store)&&validId(op.id)&&(op.before===null||hash(op.before))&&(op.value===null||op.value?.id===op.id),'invalid operation');
  check(!previous||opOrder(previous,op)<0,'duplicate or unordered operation');previous=op;
  const old=maps[op.store].get(op.id);
  check((old===undefined?null:await digest(old))===op.before,'record precondition mismatch');
  if(op.value===null){check(old!==undefined&&allowDeletes===true&&op.store!=='meta','deletion not authorized');maps[op.store].delete(op.id);}
  else{check(!same(old,op.value),'redundant operation');canonical(op.value);maps[op.store].set(op.id,structuredClone(op.value));}
 }
 const next=projection(Object.fromEntries(names.map(n=>[n,[...maps[n].values()].sort((a,b)=>order(a.id,b.id))])));
 check(await digest(next)===patch.targetHash,'target digest mismatch');
 return next;
}
