/* 8.2.3 LAB only. Not imported by the deployed Worker.
 * Trusted adapter loads membership inside the same synchronous transaction as
 * ledger access. Never accept input/key metadata directly from an HTTP client.
 * Node SQLite LAB uses synchronous SHA-256 for durable receipts. Not a Worker adapter.
 */
import {createHash} from 'node:crypto';
import {deviceByHash} from './platform-devices.mjs';
import {TID_LEDGER_LIMITS,tidEpochBoundary,normalizeTidLedgerPacket as normalize} from './tid-ledger-wire-lab.mjs';
export {TID_LEDGER_LIMITS,deriveTidLedgerKey,sealTidLedgerPacket,openTidLedgerPacket} from './tid-ledger-wire-lab.mjs';
const CHUNK=256*1024;
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const bad=(status,error)=>({status,body:{error}});
const ok=(status,body)=>({status,body});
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
  if(p.kind==='compact'&&(input.allowCompaction!==true||h.count<2&&!tidEpochBoundary(h.revision)))return bad(409,'compaction-not-authorized-or-no-history');
  if(h.revision>=TID_LEDGER_LIMITS.receipts)return bad(507,'receipt-limit');
  if(tidEpochBoundary(h.revision)&&p.kind!=='compact')return bad(507,'epoch-rotation-required');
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
