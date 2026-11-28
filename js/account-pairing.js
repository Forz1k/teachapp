/* End-to-end encrypted invitation transfer through TeachApp ID. A user compares
 * the target fingerprint on both devices before approving. Account server sees
 * public keys and ciphertext only; the existing relay consumes TAC1/TAD2. */
import {parseInvite} from './device-invite.js';
import {parseTrustedInvite} from './device-trust.js';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const b64=a=>btoa(String.fromCharCode(...a)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
function bytes(x,n){if(typeof x!=='string'||! /^[A-Za-z0-9_-]+$/.test(x)||x.length%4===1)throw Error('Некорректное приглашение');const a=Uint8Array.from(atob(x.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));if(b64(a)!==x||n!==undefined&&a.length!==n)throw Error('Некорректное приглашение');return a;}
function publicKey(jwk){if(!jwk||jwk.kty!=='EC'||jwk.crv!=='P-256'||Object.keys(jwk).sort().join(',')!=='crv,kty,x,y')throw Error('Некорректный ключ устройства');bytes(jwk.x,32);bytes(jwk.y,32);return {kty:'EC',crv:'P-256',x:jwk.x,y:jwk.y};}
async function pair(){const k=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);const p=await crypto.subtle.exportKey('jwk',k.publicKey);return {privateKey:k.privateKey,key:publicKey({kty:p.kty,crv:p.crv,x:p.x,y:p.y})};}
function binding(workspace,row){
 if(!id(workspace)||!id(row?.id)||!id(row.target)||!id(row.source)||row.source===row.target||!Number.isSafeInteger(row.expiresAt))throw Error('Некорректный запрос устройства');
 const k=publicKey(row.key);return JSON.stringify(['teachapp-account-pair-v1',workspace,row.id,row.target,row.source,row.expiresAt,k.x,k.y]);
}
export async function pairingFingerprint(workspace,row){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(binding(workspace,row)))).slice(0,8),v=>v.toString(16).padStart(2,'0')).join('').match(/.{4}/g).join(' ').toUpperCase();}
async function keyFor(privateKey,other,context){
 const imported=await crypto.subtle.importKey('jwk',publicKey(other),{name:'ECDH',namedCurve:'P-256'},false,[]);
 const bits=await crypto.subtle.deriveBits({name:'ECDH',public:imported},privateKey,256),base=await crypto.subtle.importKey('raw',bits,'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:await crypto.subtle.digest('SHA-256',enc.encode(context)),info:enc.encode('teachapp-invitation-v1')},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
function invite(value){if(typeof value!=='string'||value.length>800)throw Error('Некорректное приглашение');if(value.startsWith('TAD2.')){parseTrustedInvite(value);return {kind:'device',code:value};}parseInvite(value);return {kind:'personal',code:value};}
export async function createPairingRequest(api,workspace,deviceId,source){
 const local=await pair(),row=await api.request('sync-pairing/request','POST',{key:local.key,source});
 if(row.target!==deviceId||row.source!==source||row.key?.x!==local.key.x||row.key?.y!==local.key.y||row.expiresAt<=Date.now())throw Error('Запрос не соответствует этому устройству');
 return {row,fingerprint:await pairingFingerprint(workspace,row),privateKey:local.privateKey};
}
export async function approvePairing(api,workspace,row,confirmedFingerprint,code){
 const expected=await pairingFingerprint(workspace,row);
 if(typeof confirmedFingerprint!=='string'||confirmedFingerprint.replace(/\s/g,'').toUpperCase()!==expected.replace(/\s/g,''))throw Error('Код проверки не совпал');
 if(row.ready||row.expiresAt<=Date.now())throw Error('Запрос истёк или уже подтверждён');
 const value=invite(code),local=await pair(),context=binding(workspace,row),key=await keyFor(local.privateKey,row.key,context),iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(context)},key,enc.encode(JSON.stringify(value)));
 const result=await api.request('sync-pairing/approve','POST',{id:row.id,envelope:{key:local.key,iv:b64(iv),ciphertext:b64(new Uint8Array(cipher))}});
 if(result?.approved!==true)throw Error('Подтверждение не получено');
}
export async function receivePairing(api,workspace,local){
 const row=local?.row;if(!row||row.expiresAt<=Date.now())throw Error('Запрос истёк. Создайте новый.');
 const result=await api.request('sync-pairing/receive','POST',{id:row.id}),e=result?.envelope;
 if(result.source!==row.source||!e||Object.keys(e).sort().join(',')!=='ciphertext,iv,key'||typeof e.ciphertext!=='string'||e.ciphertext.length>4096)throw Error('Приглашение повреждено');
 const context=binding(workspace,row),key=await keyFor(local.privateKey,e.key,context),data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(e.iv,12),additionalData:enc.encode(context)},key,bytes(e.ciphertext));
 const value=JSON.parse(dec.decode(data)),checked=invite(value?.code);
 if(value.kind!==checked.kind)throw Error('Некорректный тип подключения');
 return checked;
}
