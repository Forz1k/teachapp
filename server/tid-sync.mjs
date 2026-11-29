/* Private account-owned snapshots; never use spectator Firebase or old relay credentials.
 * Separate opt-in key, exact origin, device grants, compare-and-swap.
 * Server-managed encryption key: not end-to-end encryption. */
import {deviceByHash} from './platform-devices.mjs';
export const TID_SYNC_LIMIT=8*1024*1024;
const CHUNK=256*1024,enc=new TextEncoder();
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const error=(status,error)=>({status,body:{error}});
const ok=body=>({status:200,body});
export function tidSyncAllowed(env,settings,origin){
 return settings?.candidate===true&&settings.identity?.provider==='firebase'&&env.TEACHAPP_TID_SYNC_ENABLED==='true'&&hash(env.TEACHAPP_TID_SYNC_KEY)&&![env.TEACHAPP_PLATFORM_ROOT_HASH,env.TEACHAPP_PLATFORM_BACKUP_KEY,env.TEACHAPP_PLATFORM_OPERATOR_IDENTITY,env.TEACHAPP_PLATFORM_PUSH_STORAGE_KEY].includes(env.TEACHAPP_TID_SYNC_KEY)&&origin===settings.origin;
}
export async function tidSyncKey(secret,workspace,identity){
 if(!hash(secret)||!id(workspace)||!hash(identity))throw Error('tid key configuration');
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const material=hex(await crypto.subtle.sign('HMAC',key,enc.encode(JSON.stringify(['teachapp-tid-sync-v1',workspace,identity]))));
 return {key:material,tag:hex(await crypto.subtle.digest('SHA-256',enc.encode(material)))};
}
export function tidEnvelopeValid(e){
 return e&&typeof e==='object'&&!Array.isArray(e)&&Object.keys(e).sort().join(',')==='app,cipher,data,iterations,iv,kdf,salt,version'&&e.app==='teachapp-encrypted'&&e.version===1&&e.kdf==='PBKDF2-SHA256'&&e.iterations===600000&&e.cipher==='AES-256-GCM'&&typeof e.salt==='string'&&/^[A-Za-z0-9+/]{22}==$/.test(e.salt)&&typeof e.iv==='string'&&/^[A-Za-z0-9+/]{16}$/.test(e.iv)&&typeof e.data==='string'&&e.data.length>=24&&e.data.length%4===0&&e.data.length<TID_SYNC_LIMIT&&/^[A-Za-z0-9+/]*={0,2}$/.test(e.data);
}
// Called inside the same workspace transaction that validates the current device grant.
export function dispatchTidSync(state,input,key,storage,now){
 if(!input.accountSync||!input.candidate||input.identityProvider!=='firebase'||!key||!hash(key.key)||!hash(key.tag))return error(404,'tid-sync-disabled');
 const actor=state?.members?.find(m=>m.role==='owner'&&m.identityHash===input.operatorIdentity&&deviceByHash(m,input.auth,now,input.epoch));
 if(!actor||!hash(input.epoch)||state.id!==input.workspaceId)return error(401,'unauthorized');
 const account=actor.identityHash,head=storage.head(account);
 if(head&&head.tag!==key.tag)return error(409,'tid-key-changed');
 const revision=head?.revision??0;
 if(!rev(revision))throw Error('tid revision corrupted');
 if(input.path==='account-sync/key'&&input.method==='GET')return ok({binding:key.tag,key:key.key,revision});
 if(input.path!=='account-sync/snapshot')return error(404,'route');
 if(input.method==='GET')return ok({revision,envelope:head?storage.read(account,head):null});
 if(input.method!=='PUT')return error(405,'method');
 const b=input.body;
 if(!b||Object.keys(b).sort().join(',')!=='envelope,expectedRevision'||!rev(b.expectedRevision)||!tidEnvelopeValid(b.envelope))return error(400,'packet');
 if(b.expectedRevision!==revision)return error(409,'revision');
 if(!rev(revision+1))return error(409,'revision-limit');
 if(enc.encode(JSON.stringify(b)).length>TID_SYNC_LIMIT)return error(413,'packet-too-large');
 storage.write(account,key.tag,revision+1,b.envelope);
 return ok({revision:revision+1,envelope:b.envelope});
}
// Separate tables from membership and published data. Small chunks avoid the
// SQLite row-size ceiling. Head/parts updates are enclosed in caller's transaction.
export function tidSqlStorage(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS tid_sync_head (account TEXT PRIMARY KEY, tag TEXT NOT NULL, revision INTEGER NOT NULL, parts INTEGER NOT NULL)');
 sql.exec('CREATE TABLE IF NOT EXISTS tid_sync_parts (account TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(account,part))');
 return {
  head(account){return sql.exec('SELECT tag,revision,parts FROM tid_sync_head WHERE account=?',account).toArray()[0]??null;},
  read(account,head){
   if(!Number.isInteger(head.parts)||head.parts<1||head.parts>Math.ceil(TID_SYNC_LIMIT/CHUNK))throw Error('tid snapshot corrupted');
   const rows=sql.exec('SELECT part,data FROM tid_sync_parts WHERE account=? ORDER BY part',account).toArray();
   if(rows.length!==head.parts||rows.some((r,i)=>r.part!==i||typeof r.data!=='string'||r.data.length>CHUNK))throw Error('tid snapshot corrupted');
   const value=JSON.parse(rows.map(r=>r.data).join(''));
   if(!tidEnvelopeValid(value))throw Error('tid snapshot corrupted');
   return value;
  },
  write(account,tag,revision,envelope){
   const data=JSON.stringify(envelope),parts=Math.ceil(data.length/CHUNK);
   sql.exec('DELETE FROM tid_sync_parts WHERE account=?',account);
   for(let i=0;i<parts;i++)sql.exec('INSERT INTO tid_sync_parts(account,part,data) VALUES(?,?,?)',account,i,data.slice(i*CHUNK,(i+1)*CHUNK));
   sql.exec('INSERT INTO tid_sync_head(account,tag,revision,parts) VALUES(?,?,?,?) ON CONFLICT(account) DO UPDATE SET tag=excluded.tag,revision=excluded.revision,parts=excluded.parts',account,tag,revision,parts);
  }
 };
}
