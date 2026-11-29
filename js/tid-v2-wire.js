/* Shared LAB wire crypto; WebCrypto only, no Node or storage dependency. */
// A bounded series of independent AES-GCM subkeys. Revision and binding stay
// monotonic; exact receipts are never deleted or reused across epochs.
export const TID_KEY_EPOCH_SIZE=16384;
export const TID_KEY_EPOCHS=16;
export const TID_LEDGER_LIMITS=Object.freeze({delta:1024*1024,anchor:8*1024*1024,total:16*1024*1024,entries:129,receipts:TID_KEY_EPOCH_SIZE*TID_KEY_EPOCHS,compact:8*1024*1024});
export const tidEpochBoundary=revision=>Number.isSafeInteger(revision)&&revision>0&&revision%TID_KEY_EPOCH_SIZE===0&&revision<TID_LEDGER_LIMITS.receipts;
const enc=new TextEncoder();
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const rid=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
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
// Epoch zero retains the original wire key for existing RC1 data. Subsequent
// epochs use HMAC-derived domain-separated subkeys; backup keys are already
// separately derived by the backup wire. The owner root is not rotated.
export async function tidPacketKey(key,binding,expectedRevision){
 if(!hash(key)||!hash(binding)||!rev(expectedRevision)||expectedRevision>=TID_LEDGER_LIMITS.receipts)throw Error('invalid key epoch');
 const epoch=Math.floor(expectedRevision/TID_KEY_EPOCH_SIZE);
 if(!epoch)return key;
 const h=await crypto.subtle.importKey('raw',unhex(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',h,enc.encode(JSON.stringify(['teachapp-tid-ledger-packet-epoch-v1',binding,epoch]))));
}
export function normalizeTidLedgerPacket(p,binding){
 if(!exact(p,['binding','requestId','kind','expectedRevision','iv','data'])||!hash(binding)||p.binding!==binding||!rid(p.requestId)||!['anchor','delta','compact'].includes(p.kind)||!rev(p.expectedRevision)||!rev(p.expectedRevision+1)||p.expectedRevision>=TID_LEDGER_LIMITS.receipts||!b64(p.iv,16,16)||!b64(p.data,24,TID_LEDGER_LIMITS[p.kind]))return null;
 const packet={binding:p.binding,requestId:p.requestId,kind:p.kind,expectedRevision:p.expectedRevision,iv:p.iv,data:p.data};
 const serialized=JSON.stringify(packet),bytes=enc.encode(serialized).length;
 return bytes<=TID_LEDGER_LIMITS[p.kind]?{packet,serialized,bytes}:null;
}
// Synthetic client helpers. Random nonce once per packet; retain exact packet
// for ACK recovery, never re-encrypt a retry under its old request ID.
export async function sealTidLedgerPacket(value,key,{binding,requestId,kind,expectedRevision}){
 if(!hash(key)||!hash(binding)||!rid(requestId)||!['anchor','delta','compact'].includes(kind)||!rev(expectedRevision)||!rev(expectedRevision+1)||expectedRevision>=TID_LEDGER_LIMITS.receipts)throw Error('invalid packet context');
 const p={binding,requestId,kind,expectedRevision},plain=enc.encode(JSON.stringify(value));
 if(plain.length>TID_LEDGER_LIMITS[kind]*0.75-512)throw Error('packet too large');
 const iv=crypto.getRandomValues(new Uint8Array(12)),k=await crypto.subtle.importKey('raw',unhex(await tidPacketKey(key,binding,expectedRevision)),'AES-GCM',false,['encrypt']);
 const data=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(metadata(p))},k,plain));
 const n=normalizeTidLedgerPacket({...p,iv:base64(iv),data:base64(data)},binding);
 if(!n)throw Error('invalid sealed packet');
 return n.packet;
}
export async function openTidLedgerPacket(packet,key,binding){
 const n=normalizeTidLedgerPacket(packet,binding);
 if(!n||!hash(key))throw Error('invalid packet');
 const k=await crypto.subtle.importKey('raw',unhex(await tidPacketKey(key,binding,packet.expectedRevision)),'AES-GCM',false,['decrypt']);
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(packet.iv),additionalData:enc.encode(metadata(packet))},k,decode(packet.data));
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
}
