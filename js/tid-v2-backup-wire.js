/* 8.2.5 isolated backup wire. A separate HMAC domain avoids sharing the
 * ledger's AES-GCM nonce space. No production route or client key persistence. */
import {sealTidLedgerPacket,openTidLedgerPacket,normalizeTidLedgerPacket,TID_LEDGER_LIMITS} from './tid-v2-wire.js';
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
export const TID_BACKUP_LIMITS=Object.freeze({copies:8,bytes:32*1024*1024,packet:8*1024*1024,receipts:TID_LEDGER_LIMITS.receipts,interval:86400000});
export async function tidBackupKey(key,binding){
 if(!hash(key)||!hash(binding))throw Error('invalid backup key context');
 const raw=Uint8Array.from(key.match(/../g),s=>parseInt(s,16));
 const k=await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(JSON.stringify(['teachapp-tid-backup-lab-v1',binding]))));
}
export function normalizeTidBackup(packet,binding){
 const n=normalizeTidLedgerPacket(packet,binding);
 return n&&n.packet.kind==='anchor'&&n.packet.expectedRevision<TID_BACKUP_LIMITS.receipts&&n.bytes<=TID_BACKUP_LIMITS.packet?n:null;
}
export async function sealTidBackup(value,key,{binding,requestId,revision}){
 if(!Number.isSafeInteger(revision)||revision<1||revision>TID_BACKUP_LIMITS.receipts)throw Error('invalid backup revision');
 return sealTidLedgerPacket(value,await tidBackupKey(key,binding),{binding,requestId,kind:'anchor',expectedRevision:revision-1});
}
export async function openTidBackup(packet,key,binding){
 if(!normalizeTidBackup(packet,binding))throw Error('invalid backup packet');
 return openTidLedgerPacket(packet,await tidBackupKey(key,binding),binding);
}
