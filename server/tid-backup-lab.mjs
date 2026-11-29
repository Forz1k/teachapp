/* Isolated Node SQLite LAB; same transaction domain as owner grants and ledger head.
 * Copy payloads are opaque to storage, authenticated and read back by the client.
 * No implicit deletion: a full vault refuses writes until explicit pruning.
 */
import {createHash} from 'node:crypto';
import {deviceByHash} from './platform-devices.mjs';
import {normalizeTidBackup,TID_BACKUP_LIMITS as L} from './tid-backup-wire-lab.mjs';
const CHUNK=256*1024;
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rid=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>0&&x<=L.receipts;
const time=x=>Number.isSafeInteger(x)&&x>=0;
const fingerprint=s=>createHash('sha256').update(s,'utf8').digest('hex');
const reply=(status,body)=>({status,body}),bad=(status,error)=>reply(status,{error});
const sameKeys=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function dispatchTidBackupLab({input,binding,loadState,ledger,storage,now}){
 if(input?.lab!==true||input.candidate!==true||input.identityProvider!=='firebase'||!hash(binding)||!time(now))return bad(404,'lab-disabled');
 return storage.transaction(()=>{
  const state=loadState();
  const actor=state?.members?.find(m=>m.role==='owner'&&m.identityHash===input.operatorIdentity&&deviceByHash(m,input.auth,now,input.epoch));
  if(!actor||!hash(input.epoch)||state.id!==input.workspaceId)return bad(401,'unauthorized');
  const scope=JSON.stringify([state.id,actor.identityHash]),head=ledger.head(scope);
  if(!head||head.binding!==binding||!rev(head.revision))return bad(409,'ledger-unavailable');
  const rows=storage.list(scope);
  if(rows.some(r=>r.binding!==binding))return bad(409,'key-changed');
  if(input.method==='GET'&&input.path==='list')return reply(200,{binding,copies:rows.map(({id,revision,createdAt,bytes})=>({id,revision,createdAt,bytes}))});
  if(input.method==='GET'&&input.path==='copy'){
   if(!rid(input.id))return bad(400,'id');
   const row=storage.read(scope,input.id);
   return row?reply(200,row):bad(404,'copy');
  }
  if(input.method==='DELETE'&&input.path==='copy'){
   // Keep the newest retained copy, and never prune implicitly.
   if(!sameKeys(input.body,['id','expectedNewest','confirmed'])||input.body.confirmed!==true||!rid(input.body.id)||!rid(input.body.expectedNewest))return bad(400,'confirmation');
   if(rows[0]?.id!==input.body.expectedNewest||rows[0]?.id===input.body.id)return bad(409,'newest-protected-or-changed');
   if(!rows.some(r=>r.id===input.body.id))return bad(404,'copy');
   storage.remove(scope,input.body.id);return reply(200,{deleted:input.body.id});
  }
  if(input.method!=='PUT'||input.path!=='copy')return bad(404,'route');
  const n=normalizeTidBackup(input.body,binding);if(!n)return bad(400,'packet');
  const p=n.packet,id=p.requestId,revision=p.expectedRevision+1,digest=fingerprint(n.serialized),prior=storage.receipt(scope,id);
  if(prior){
   if(prior.digest!==digest)return bad(409,'request-id-reused');
   return rows.some(r=>r.id===id)?reply(200,{id,revision,replayed:true}):bad(410,'copy-pruned');
  }
  if(storage.hasIv(scope,p.iv))return bad(409,'nonce-reused');
  if(revision!==head.revision)return bad(409,'revision');
  if(rows.some(r=>r.revision===revision))return bad(409,'revision-already-backed-up');
  if(storage.receiptCount(scope)>=L.receipts)return bad(507,'receipt-limit');
  if(rows.length>=L.copies||rows.reduce((sum,r)=>sum+r.bytes,0)+n.bytes>L.bytes)return bad(507,'backup-full');
  storage.insert(scope,binding,n,now);return reply(201,{id,revision,replayed:false});
 });
}
export function tidBackupSqlStorage(sql,transactionSync){
 if(typeof transactionSync!=='function')throw Error('transaction required');
 sql.exec('CREATE TABLE IF NOT EXISTS tid_backup_lab_copy (scope TEXT NOT NULL, id TEXT NOT NULL, binding TEXT NOT NULL, revision INTEGER NOT NULL, created_at INTEGER NOT NULL, bytes INTEGER NOT NULL, parts INTEGER NOT NULL, PRIMARY KEY(scope,id), UNIQUE(scope,revision))');
 sql.exec('CREATE TABLE IF NOT EXISTS tid_backup_lab_part (scope TEXT NOT NULL, id TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(scope,id,part))');
 sql.exec('CREATE TABLE IF NOT EXISTS tid_backup_lab_receipt (scope TEXT NOT NULL, id TEXT NOT NULL, iv TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(scope,id), UNIQUE(scope,iv))');
 const one=(q,...p)=>sql.exec(q,...p).toArray()[0]??null;
 const receipt=(scope,id)=>one('SELECT digest,iv FROM tid_backup_lab_receipt WHERE scope=? AND id=?',scope,id);
 const list=scope=>{
  const rows=sql.exec('SELECT id,binding,revision,created_at AS createdAt,bytes FROM tid_backup_lab_copy WHERE scope=? ORDER BY revision DESC',scope).toArray();
  if(rows.length>L.copies||rows.some(r=>!rid(r.id)||!hash(r.binding)||!rev(r.revision)||!time(r.createdAt)||!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>L.packet)||rows.reduce((s,r)=>s+r.bytes,0)>L.bytes)throw Error('backup index corrupted');
  return rows;
 };
 return {transaction:transactionSync,list,receipt,receiptCount:scope=>one('SELECT COUNT(*) AS n FROM tid_backup_lab_receipt WHERE scope=?',scope).n,
  hasIv:(scope,iv)=>!!one('SELECT id FROM tid_backup_lab_receipt WHERE scope=? AND iv=?',scope,iv),
  read(scope,id){
   const r=one('SELECT id,binding,revision,created_at AS createdAt,bytes,parts FROM tid_backup_lab_copy WHERE scope=? AND id=?',scope,id);
   if(!r)return null;
   if(!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>L.packet||r.parts!==Math.ceil(r.bytes/CHUNK))throw Error('backup metadata corrupted');
   const parts=sql.exec('SELECT part,data FROM tid_backup_lab_part WHERE scope=? AND id=? ORDER BY part',scope,id).toArray();
   if(parts.length!==r.parts||parts.some((p,i)=>p.part!==i||typeof p.data!=='string'||p.data.length!==Math.min(CHUNK,r.bytes-i*CHUNK)))throw Error('backup chunks corrupted');
   const serialized=parts.map(p=>p.data).join(''),n=normalizeTidBackup(JSON.parse(serialized),r.binding),f=receipt(scope,id);
   if(!n||n.serialized!==serialized||n.bytes!==r.bytes||n.packet.requestId!==id||n.packet.expectedRevision+1!==r.revision||!f||f.iv!==n.packet.iv||f.digest!==fingerprint(serialized))throw Error('backup integrity failed');
   return {id,revision:r.revision,createdAt:r.createdAt,bytes:r.bytes,packet:n.packet};
  },
  insert(scope,binding,n,now){
   const p=n.packet,id=p.requestId,parts=Math.ceil(n.bytes/CHUNK);
   sql.exec('INSERT INTO tid_backup_lab_receipt(scope,id,iv,digest) VALUES(?,?,?,?)',scope,id,p.iv,fingerprint(n.serialized));
   sql.exec('INSERT INTO tid_backup_lab_copy(scope,id,binding,revision,created_at,bytes,parts) VALUES(?,?,?,?,?,?,?)',scope,id,binding,p.expectedRevision+1,now,n.bytes,parts);
   for(let i=0;i<parts;i++)sql.exec('INSERT INTO tid_backup_lab_part(scope,id,part,data) VALUES(?,?,?,?)',scope,id,i,n.serialized.slice(i*CHUNK,(i+1)*CHUNK));
  },
  remove(scope,id){
   sql.exec('DELETE FROM tid_backup_lab_part WHERE scope=? AND id=?',scope,id);
   sql.exec('DELETE FROM tid_backup_lab_copy WHERE scope=? AND id=?',scope,id);
  }
 };
}
