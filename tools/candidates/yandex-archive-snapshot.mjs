/* Offline score-only backup: synthetic archive scope, no Firebase or YDB calls. */
import {createHash} from 'node:crypto';
import {archiveKey,archiveProjection} from '../../js/public-archive.js';

const synthetic=/^synthetic_[A-Za-z0-9_-]{1,60}$/;
const format='teachapp-synthetic-archive-v1';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

function normalized({owner,slug,revision,rows,withdrawn}){
 if(!synthetic.test(owner??'')||!synthetic.test(slug??'')||!Number.isSafeInteger(revision)||revision<0||
  !Array.isArray(rows)||!Array.isArray(withdrawn)||rows.length+withdrawn.length>200)
  throw Error('Invalid synthetic archive envelope');
 const ids=new Set();
 const unique=id=>{
  if(!synthetic.test(id??'')||ids.has(id))throw Error('Conflicting or non-synthetic record');
  ids.add(id);
 };
 const results=rows.map(({key,value})=>{
  const r=archiveProjection(value);
  unique(r.id);
  if(!r.opponent.startsWith('Synthetic ')||archiveKey(r)!==key)throw Error('Wrong public archive key');
  return {key,value:r};
 });
 const absent=withdrawn.map(({key,id})=>{
  unique(id);
  if(typeof key!=='string'||!/^\d{16}_/.test(key)||key.slice(17)!==id)throw Error('Wrong withdrawal key');
  return {key,id};
 });
 const byKey=(a,b)=>a.key<b.key?-1:a.key>b.key?1:0;
 return {format,owner,slug,revision,rows:results.sort(byKey),withdrawn:absent.sort(byKey)};
}

export function exportSyntheticArchive(input){
 const value=normalized(input);
 const bytes=JSON.stringify(value);
 if(Buffer.byteLength(bytes)>262144)throw Error('Archive exceeds size bound');
 return {bytes,manifest:{format,owner:value.owner,slug:value.slug,revision:value.revision,
  visible:value.rows.length,withdrawn:value.withdrawn.length,sha256:digest(bytes)}};
}

export function verifySyntheticArchive(bytes,manifest,{owner,slug}){
 if(typeof bytes!=='string'||Buffer.byteLength(bytes)>262144||manifest?.sha256!==digest(bytes))
  throw Error('Archive backup digest mismatch');
 const regenerated=exportSyntheticArchive(JSON.parse(bytes));
 if(regenerated.bytes!==bytes||manifest.format!==format||
    Object.entries(regenerated.manifest).some(([k,v])=>manifest[k]!==v)||
    regenerated.manifest.owner!==owner||regenerated.manifest.slug!==slug)
  throw Error('Archive backup scope or manifest mismatch');
 return JSON.parse(bytes);
}

export function stageSyntheticArchive(current,bytes,manifest,scope){
 const next=verifySyntheticArchive(bytes,manifest,scope);
 if(current){
  if(current.owner!==scope.owner||current.slug!==scope.slug||current.revision>next.revision||
    current.revision===next.revision&&current.sha256!==manifest.sha256)
   throw Error('Refusing to overwrite an unrelated or newer archive');
  if(current.revision===next.revision)return {applied:false,archive:current};
  const removed=new Set(next.withdrawn.map(row=>row.key));
  if(current.withdrawn.some(row=>!removed.has(row.key)))throw Error('Missing withdrawal marker');
 }
 return {applied:true,archive:{...next,sha256:manifest.sha256}};
}
