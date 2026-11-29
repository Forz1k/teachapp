/* 8.2.3 LAB only. Not imported by the deployed Worker.
 * Trusted adapter loads membership inside the same synchronous transaction as
 * ledger access. Never accept input/key metadata directly from an HTTP client.
 * Node SQLite LAB uses synchronous SHA-256 for durable receipts. Not a Worker adapter.
 */
import {createHash} from 'node:crypto';
import {deviceByHash} from './platform-devices.mjs';
export const TID_LEDGER_LIMITS=Object.freeze({delta:1024*1024,anchor:8*1024*1024,total:16*1024*1024,entries:129,receipts:16384,compact:8*1024*1024});
const CHUNK=256*1024, enc=new TextEncoder();
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const rid=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const bad=(status,error)=>({status,body:{error}});
const ok=(status,body)=>({status,body});
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
const base64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);};
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
function b64(s,min,max){
 if(typeof s!=='string'||s.length<min||s.length>max||s.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(s))return false;
 // Reject alternate encodings of the same ciphertext (nonzero padding bits).
 const a='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
 return s.endsWith('==')?(a.indexOf(s.at(-3))&15)===0:s.endsWith('=')?(a.indexOf(s.at(-2))&3)===0:true;
}
const metadata=p=>JSON.stringify(['teachapp-tid-ledger-lab-v1',p.binding,p.requestId,p.kind,p.expectedRevision]);
export async function deriveTidLedgerKey(secret,workspace,identity){
 if(!hash(secret)||!id(workspace)||!hash(identity))throw Error('invalid LAB key context');
 const h=await crypto.subtle.importKey('raw',unhex(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const key=hex(await crypto.subtle.sign('HMAC',h,enc.encode(JSON.stringify(['teachapp-tid-ledger-lab-key-v1',workspace,identity]))));
 const binding=hex(await crypto.subtle.digest('SHA-256',unhex(key)));
 return {key,binding};
}
function normalize(p,binding){
 if(!exact(p,['binding','requestId','kind','expectedRevision','iv','data'])||!hash(binding)||p.binding!==binding||!rid(p.requestId)||!['anchor','delta','compact'].includes(p.kind)||!rev(p.expectedRevision)||!rev(p.expectedRevision+1)||!b64(p.iv,16,16)||!b64(p.data,24,TID_LEDGER_LIMITS[p.kind]))return null;
 const packet={binding:p.binding,requestId:p.requestId,kind:p.kind,expectedRevision:p.expectedRevision,iv:p.iv,data:p.data};
 const serialized=JSON.stringify(packet),bytes=enc.encode(serialized).length;
 return bytes<=TID_LEDGER_LIMITS[p.kind]?{packet,serialized,bytes}:null;
}
// Synthetic client helpers. Random nonce once per packet; retain exact packet
// for ACK recovery, never re-encrypt a retry under its old request ID.
export async function sealTidLedgerPacket(value,key,{binding,requestId,kind,expectedRevision}){
 if(!hash(key)||!hash(binding)||!rid(requestId)||!['anchor','delta','compact'].includes(kind)||!rev(expectedRevision)||!rev(expectedRevision+1))throw Error('invalid packet context');
 const p={binding,requestId,kind,expectedRevision},plain=enc.encode(JSON.stringify(value));
 if(plain.length>TID_LEDGER_LIMITS[kind]*0.75-512)throw Error('packet too large');
 const iv=crypto.getRandomValues(new Uint8Array(12)),k=await crypto.subtle.importKey('raw',unhex(key),'AES-GCM',false,['encrypt']);
 const data=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(metadata(p))},k,plain));
 const n=normalize({...p,iv:base64(iv),data:base64(data)},binding);
 if(!n)throw Error('invalid sealed packet');
 return n.packet;
}
export async function openTidLedgerPacket(packet,key,binding){
 const n=normalize(packet,binding);
 if(!n||!hash(key))throw Error('invalid packet');
 const k=await crypto.subtle.importKey('raw',unhex(key),'AES-GCM',false,['decrypt']);
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(packet.iv),additionalData:enc.encode(metadata(packet))},k,decode(packet.data));
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
}
const fingerprint=s=>createHash('sha256').update(s,'utf8').digest('hex');
const empty=()=>({revision:0,anchorRevision:0,count:0,bytes:0});
function validHead(h,binding){
 if(!h)return empty();
 if(!hash(h.binding)||!rev(h.revision)||h.revision<1||!rev(h.count)||!rev(h.anchorRevision)||h.anchorRevision<1||h.anchorRevision>h.revision||h.count!==h.revision-h.anchorRevision+1||h.revision>TID_LEDGER_LIMITS.receipts||h.count>TID_LEDGER_LIMITS.entries||!rev(h.bytes)||h.bytes<1||h.bytes>TID_LEDGER_LIMITS.total)throw Error('ledger head corrupted');
 return h.binding===binding?h:null;
}
export function dispatchTidLedgerLab({input,binding,loadState,storage,now}){
 if(input?.lab!==true||input.candidate!==true||input.identityProvider!=='firebase'||!hash(binding))return bad(404,'lab-disabled');
 return storage.transaction(()=>{
  const state=loadState();
  const actor=state?.members?.find(m=>m.role==='owner'&&m.identityHash===input.operatorIdentity&&deviceByHash(m,input.auth,now,input.epoch));
  if(!actor||!hash(input.epoch)||!id(input.workspaceId)||state.id!==input.workspaceId)return bad(401,'unauthorized');
  const scope=JSON.stringify([state.id,actor.identityHash]),h=validHead(storage.head(scope),binding);
  if(!h)return bad(409,'key-changed');
  if(input.method==='GET'&&input.path==='head')return ok(200,{binding,revision:h.revision,anchorRevision:h.anchorRevision,count:h.count,bytes:h.bytes});
  if(input.method==='GET'&&input.path==='entry'){
   if(!rev(input.revision)||input.revision===0||input.revision>h.revision)return bad(404,'entry');
   if(input.revision<h.anchorRevision)return ok(410,{error:'compacted',anchorRevision:h.anchorRevision,headRevision:h.revision});
   const entry=storage.entry(scope,input.revision);
   if(!entry||entry.packet.binding!==binding)throw Error('ledger entry corrupted');
   return ok(200,{revision:entry.revision,packet:entry.packet});
  }
  if(input.path!=='append')return bad(404,'route');
  if(input.method!=='PUT')return bad(405,'method');
  const n=normalize(input.body,binding);
  if(!n)return bad(400,'packet');
  const p=n.packet,prior=storage.request(scope,p.requestId);
  if(prior){
   if(prior.digest!==fingerprint(n.serialized))return bad(409,'request-id-reused');
   return ok(200,{revision:prior.revision,headRevision:h.revision,replayed:true});
  }
  if(storage.hasIv(scope,p.iv))return bad(409,'nonce-reused');
  if(p.expectedRevision!==h.revision)return bad(409,'revision');
  if((p.kind==='anchor')!==(h.revision===0))return bad(409,'anchor-required-or-exists');
  if(p.kind==='compact'&&(input.allowCompaction!==true||h.count<2))return bad(409,'compaction-not-authorized-or-no-history');
  if(h.revision>=TID_LEDGER_LIMITS.receipts)return bad(507,'receipt-limit');
  if(p.kind!=='compact'&&(h.count>=TID_LEDGER_LIMITS.entries||h.bytes+n.bytes>TID_LEDGER_LIMITS.total))return bad(507,'ledger-full');
  const revision=h.revision+1;
  storage.append(scope,binding,revision,n,h);
  return ok(201,{revision,headRevision:revision,replayed:false});
 });
}
// SQLite adapter. transactionSync must rollback on any throw, including an
// interrupted append. The state loader must share this transaction domain.
export function tidLedgerSqlStorage(sql,transactionSync){
 if(typeof transactionSync!=='function')throw Error('transaction required');
 sql.exec('CREATE TABLE IF NOT EXISTS tid_lab_head (scope TEXT PRIMARY KEY, binding TEXT NOT NULL, revision INTEGER NOT NULL, anchor_revision INTEGER NOT NULL, count INTEGER NOT NULL, bytes INTEGER NOT NULL)');
 sql.exec('CREATE TABLE IF NOT EXISTS tid_lab_entry (scope TEXT NOT NULL, revision INTEGER NOT NULL, request_id TEXT NOT NULL, iv TEXT NOT NULL, bytes INTEGER NOT NULL, parts INTEGER NOT NULL, PRIMARY KEY(scope,revision), UNIQUE(scope,request_id), UNIQUE(scope,iv))');
 sql.exec('CREATE TABLE IF NOT EXISTS tid_lab_part (scope TEXT NOT NULL, revision INTEGER NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(scope,revision,part))');
 sql.exec('CREATE TABLE IF NOT EXISTS tid_lab_receipt (scope TEXT NOT NULL, request_id TEXT NOT NULL, iv TEXT NOT NULL, revision INTEGER NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(scope,request_id), UNIQUE(scope,iv), UNIQUE(scope,revision))');
 const one=(q,...p)=>sql.exec(q,...p).toArray()[0]??null;
 function read(scope,row){
  if(!row)return null;
  if(!rev(row.revision)||row.revision<1||!rev(row.bytes)||row.bytes<1||row.bytes>TID_LEDGER_LIMITS.anchor||!rev(row.parts)||row.parts!==Math.ceil(row.bytes/CHUNK))throw Error('ledger metadata corrupted');
  const parts=sql.exec('SELECT part,data FROM tid_lab_part WHERE scope=? AND revision=? ORDER BY part',scope,row.revision).toArray();
  if(parts.length!==row.parts||parts.some((p,i)=>p.part!==i||typeof p.data!=='string'||p.data.length!==Math.min(CHUNK,row.bytes-i*CHUNK)))throw Error('ledger chunks corrupted');
  const serialized=parts.map(p=>p.data).join(''),packet=JSON.parse(serialized),n=normalize(packet,packet.binding);
  if(!n||n.bytes!==row.bytes||n.serialized!==serialized||packet.requestId!==row.request_id||packet.iv!==row.iv||packet.expectedRevision+1!==row.revision)throw Error('ledger packet corrupted');
  const receipt=one('SELECT digest FROM tid_lab_receipt WHERE scope=? AND revision=?',scope,row.revision);
  if(!receipt||receipt.digest!==fingerprint(serialized))throw Error('ledger receipt corrupted');
  return {revision:row.revision,packet,serialized};
 }
 return {
  transaction:fn=>transactionSync(fn),
  head:scope=>one('SELECT binding,revision,anchor_revision AS anchorRevision,count,bytes FROM tid_lab_head WHERE scope=?',scope),
  entry:(scope,revision)=>read(scope,one('SELECT revision,request_id,iv,bytes,parts FROM tid_lab_entry WHERE scope=? AND revision=?',scope,revision)),
  request:(scope,requestId)=>one('SELECT revision,digest FROM tid_lab_receipt WHERE scope=? AND request_id=?',scope,requestId),
  hasIv:(scope,iv)=>!!one('SELECT revision FROM tid_lab_receipt WHERE scope=? AND iv=?',scope,iv),
  append(scope,binding,revision,n,h){
   const parts=Math.ceil(n.bytes/CHUNK),compact=n.packet.kind==='compact';
   if(compact){
    sql.exec('DELETE FROM tid_lab_part WHERE scope=?',scope);
    sql.exec('DELETE FROM tid_lab_entry WHERE scope=?',scope);
   }
   sql.exec('INSERT INTO tid_lab_receipt(scope,request_id,iv,revision,digest) VALUES(?,?,?,?,?)',scope,n.packet.requestId,n.packet.iv,revision,fingerprint(n.serialized));
   sql.exec('INSERT INTO tid_lab_entry(scope,revision,request_id,iv,bytes,parts) VALUES(?,?,?,?,?,?)',scope,revision,n.packet.requestId,n.packet.iv,n.bytes,parts);
   for(let i=0;i<parts;i++)sql.exec('INSERT INTO tid_lab_part(scope,revision,part,data) VALUES(?,?,?,?)',scope,revision,i,n.serialized.slice(i*CHUNK,(i+1)*CHUNK));
   sql.exec('INSERT INTO tid_lab_head(scope,binding,revision,anchor_revision,count,bytes) VALUES(?,?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=excluded.revision,anchor_revision=excluded.anchor_revision,count=excluded.count,bytes=excluded.bytes',scope,binding,revision,compact||!h.revision?revision:h.anchorRevision,compact?1:h.count+1,compact?n.bytes:h.bytes+n.bytes);
  }
 };
}
