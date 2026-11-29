/* Firebase ID token verifier for explicitly configured HTTPS Platform candidate.
 * No user-supplied issuer, key endpoint, role or workspace. No private key.
 * Account status is checked at each identity exchange, never via browser-admin keys. */
export const FIREBASE_JWKS='https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>plain(x)&&Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
const project=x=>typeof x==='string'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(x);
const apiKey=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{10,150}$/.test(x);
const epoch=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const kid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
function decode(s,max){
 if(typeof s!=='string'||s.length>max||! /^[A-Za-z0-9_-]+$/.test(s))throw Error('encoding');
 const bytes=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
 if(b64(bytes)!==s)throw Error('encoding');return bytes;
}
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(value)))),b=>b.toString(16).padStart(2,'0')).join('');
export function firebaseIdentityConfig(c){
 if(!exact(c,['provider','projectId','epoch','apiKey'])||c.provider!=='firebase'||!project(c.projectId)||!epoch(c.epoch)||!apiKey(c.apiKey))return null;
 return {provider:'firebase',projectId:c.projectId,issuer:'https://securetoken.google.com/'+c.projectId,epoch:c.epoch,apiKey:c.apiKey};
}
function parseKeys(body){
 if(!exact(body,['keys'])||!Array.isArray(body.keys)||!body.keys.length||body.keys.length>20)throw Error('keys');
 const keys=new Map();
 for(const k of body.keys){
  if(!exact(k,['kid','kty','alg','e','use','n'])||!kid(k.kid)||keys.has(k.kid)||k.kty!=='RSA'||k.alg!=='RS256'||k.e!=='AQAB'||k.use!=='sig')throw Error('key');
  const n=decode(k.n,1024);if(n.length<256||n.length>512||n[0]<128||!(n.at(-1)&1))throw Error('key');
  keys.set(k.kid,{kty:k.kty,kid:k.kid,n:k.n,e:k.e,alg:k.alg,use:k.use});
 }
 return keys;
}
/** A single bounded cache for Google's shared securetoken key set.
 * Unknown kids do not trigger unlimited refreshes. Never use stale keys. */
export function firebaseKeySource({fetcher=(url,options)=>globalThis.fetch(url,options),clock=Date.now,coalesce=true}={}){
 let keys=null,until=0,pending=null,retryAt=0,inFlight=0;
 async function fetchKeys(){
  const response=await fetcher(FIREBASE_JWKS,{method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(response.status!==200||!response.ok)throw Error('keys unavailable');
  const cc=response.headers.get('Cache-Control')||'',match=/(?:^|,)\s*max-age=(\d+)(?:\s*,|\s*$)/i.exec(cc);
  const age=Number(response.headers.get('Age')||0),ttl=match?Math.min(3600,Math.max(0,Number(match[1])-age)):0;
  if(!Number.isSafeInteger(age)||age<0||!Number.isSafeInteger(ttl))throw Error('cache');
  const len=response.headers.get('Content-Length');if(len!==null&&(!/^\d+$/.test(len)||Number(len)>32768))throw Error('size');
  const reader=response.body?.getReader();if(!reader)throw Error('body');
  let size=0,chunks=[];
  try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>32768){await reader.cancel();throw Error('size');}chunks.push(r.value);}}finally{reader.releaseLock();}
  const raw=new Uint8Array(size);let offset=0;for(const c of chunks){raw.set(c,offset);offset+=c.length;}
  const next=parseKeys(JSON.parse(dec.decode(raw)));
  keys=next;until=clock()+ttl*1000;return next;
 }
 return async function getKey(id){
  if(!kid(id))return null;
  const now=clock();
  if(keys&&now<until)return keys.get(id)??null;
  // Cloudflare request I/O cannot be awaited from another request context.
  // Production caches completed public key data only; concurrent cold requests
  // own their fetch (bounded per isolate), while local tests may coalesce.
  if(!coalesce){
   if(now<retryAt||inFlight>=4)return null;
   inFlight++;
   try{return (await fetchKeys()).get(id)??null;}catch{retryAt=clock()+10000;console.warn('TeachApp public signing-key refresh failed');return null;}finally{inFlight--;}
  }
  if(!pending&&now<retryAt)return null;
  if(!pending){retryAt=now+10000;pending=fetchKeys().finally(()=>{pending=null;});}
  try{return (await pending).get(id)??null;}catch(error){
   // Only the fixed public key fetch is logged, never the JWT or user claims.
   console.warn('TeachApp public signing-key refresh failed');return null;
  }
 };
}
let defaultSource;
/** Query the exact Firebase project's user record using the already verified
 * ID token. A revoked/disabled/missing account or uncertain response fails closed.
 * The opaque device bearer remains valid until its own short expiry or revoke. */
export async function firebaseAccountCurrent(config,token,uid,authTime,{fetcher=(url,opts)=>globalThis.fetch(url,opts)}={}){
 try{
  if(!apiKey(config?.apiKey)||typeof token!=='string'||token.length>8192||typeof uid!=='string'||!Number.isSafeInteger(authTime))return false;
  const response=await fetcher('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(config.apiKey),{method:'POST',redirect:'manual',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token}),signal:AbortSignal.timeout(5000)});
  if(response.status!==200||!response.ok)return false;
  const len=response.headers.get('Content-Length');if(len!==null&&(!/^\d+$/.test(len)||Number(len)>65536))return false;
  const reader=response.body?.getReader();if(!reader)return false;
  let size=0,chunks=[];
  try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>65536){await reader.cancel();return false;}chunks.push(r.value);}}finally{reader.releaseLock();}
  const raw=new Uint8Array(size);let offset=0;for(const c of chunks){raw.set(c,offset);offset+=c.length;}
  const result=JSON.parse(dec.decode(raw)),user=result?.users?.length===1?result.users[0]:null;
  return !!user&&user.localId===uid&&user.disabled!==true&&typeof user.validSince==='string'&&/^\d{1,12}$/.test(user.validSince)&&Number.isSafeInteger(Number(user.validSince))&&Number(user.validSince)<=authTime;
 }catch{return false;}
}
export async function verifyFirebaseAssertion(config,token,now=Date.now(),getKey,checkAccount=firebaseAccountCurrent){
 try{
  if(config?.provider!=='firebase'||!project(config.projectId)||config.issuer!=='https://securetoken.google.com/'+config.projectId||!epoch(config.epoch)||!apiKey(config.apiKey)||typeof token!=='string'||token.length>8192||!Number.isSafeInteger(now)||now<0)return null;
  const [h,p,s,...rest]=token.split('.');if(rest.length||!s)return null;
  const header=JSON.parse(dec.decode(decode(h,1024))),claims=JSON.parse(dec.decode(decode(p,6144))),t=Math.floor(now/1000);
  if(!plain(header)||!Object.keys(header).every(k=>['alg','kid','typ'].includes(k))||header.alg!=='RS256'||!kid(header.kid)||header.typ!==undefined&&header.typ!=='JWT')return null;
  if(!plain(claims)||claims.iss!==config.issuer||claims.aud!==config.projectId||typeof claims.sub!=='string'||!claims.sub.length||claims.sub.length>128||/[\x00-\x20\x7f]/.test(claims.sub)||claims.user_id!==undefined&&claims.user_id!==claims.sub)return null;
  if(!Number.isSafeInteger(claims.iat)||!Number.isSafeInteger(claims.exp)||!Number.isSafeInteger(claims.auth_time)||claims.auth_time<0||claims.auth_time>claims.iat||claims.iat>t||claims.exp<=t||claims.exp<=claims.iat||claims.exp-claims.iat>3600)return null;
  if(claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf<0||claims.nbf>t||claims.nbf>=claims.exp))return null;
  if(!plain(claims.firebase)||!['password','google.com'].includes(claims.firebase.sign_in_provider)||claims.firebase.tenant!==undefined)return null;
  if(!getKey){defaultSource??=firebaseKeySource({coalesce:false});getKey=defaultSource;}
  const jwk=await getKey(header.kid);if(!jwk||jwk.kid!==header.kid)return null;
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(s,1024),enc.encode(h+'.'+p)))return null;
  if(!await checkAccount(config,token,claims.sub,claims.auth_time))return null;
  // Firebase has no mandatory jti. Bind one-time exchange to signed contents,
  // not to user-supplied email, roles, or a client-generated nonce.
  return {identityHash:await digest([claims.iss,claims.sub]),assertionHash:await digest(['teachapp-firebase-exchange-v1',h,p]),expiresAt:claims.exp*1000};
 }catch{return null;}
}
