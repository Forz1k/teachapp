/* Signed access-token candidate. Explicit pinned key, no discovery, no network,
 * no caller-controlled role or workspace membership. Local Worker only. */
import {deviceByHash} from './platform-devices.mjs';
import {firebaseIdentityConfig,verifyFirebaseAssertion} from './platform-firebase-identity.mjs';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>plain(x)&&Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
const bounded=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n&&!/[\x00-\x20\x7f]/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
function decode(s,max){
 if(typeof s!=='string'||s.length>max||! /^[A-Za-z0-9_-]+$/.test(s))throw Error('encoding');
 const bytes=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
 if(b64(bytes)!==s)throw Error('encoding');return bytes;
}
export function identityConfig(raw){
 try{
  if(typeof raw!=='string'||raw.length>8192)return null;
  const c=JSON.parse(raw);
  if(c?.provider==='firebase')return firebaseIdentityConfig(c);
  if(!exact(c,['issuer','audience','clientId','key'])||!bounded(c.issuer,512)||!bounded(c.audience,256)||!bounded(c.clientId,256))return null;
  const u=new URL(c.issuer);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.href!==c.issuer)return null;
  const k=c.key;
  if(!exact(k,['kty','kid','n','e','alg','use'])||k.kty!=='RSA'||k.alg!=='RS256'||k.use!=='sig'||k.e!=='AQAB'||!bounded(k.kid,128))return null;
  const n=decode(k.n,1024);if(n.length<256||n.length>512||n[0]<128||!(n.at(-1)&1))return null;
  return {issuer:c.issuer,audience:c.audience,clientId:c.clientId,key:{...k}};
 }catch{return null;}
}
export async function verifyIdentityAssertion(config,token,now=Date.now()){
 if(config?.provider==='firebase')return verifyFirebaseAssertion(config,token,now);
 try{
  if(!config||typeof token!=='string'||token.length>8192||!Number.isSafeInteger(now)||now<0)return null;
  const [h,p,s,...rest]=token.split('.');if(rest.length||!s)return null;
  const header=JSON.parse(dec.decode(decode(h,1024))),claims=JSON.parse(dec.decode(decode(p,6144)));
  if(!exact(header,['alg','kid','typ'])||header.alg!=='RS256'||header.kid!==config.key.kid||header.typ!=='at+jwt')return null;
  const t=Math.floor(now/1000);
  if(!plain(claims)||claims.iss!==config.issuer||claims.aud!==config.audience||claims.client_id!==config.clientId||!bounded(claims.sub,256)||!bounded(claims.jti,256)||!Number.isSafeInteger(claims.iat)||!Number.isSafeInteger(claims.exp)||claims.iat<0||claims.iat>t+30||claims.exp<=t||claims.exp<=claims.iat||claims.exp-claims.iat>900)return null;
  if(claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf<0||claims.nbf>t||claims.nbf>=claims.exp))return null;
  const key=await crypto.subtle.importKey('jwk',config.key,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(s,1024),enc.encode(h+'.'+p)))return null;
  const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(value)))),b=>b.toString(16).padStart(2,'0')).join('');
  return {identityHash:await digest([claims.iss,claims.sub]),assertionHash:await digest(['teachapp-identity-exchange-v1',claims.iss,claims.sub,claims.jti]),expiresAt:claims.exp*1000};
 }catch{return null;}
}
export async function verifyIdentityAccessToken(config,token,now=Date.now()){return (await verifyIdentityAssertion(config,token,now))?.identityHash??null;}
const fail=(status,error)=>({status,body:{error}});
// Only the Worker supplies identityHash after cryptographic verification.
// An access token never supplies role, member ID or authorization scope.
export function identityPlan(current,input){
 const {identityHash,path,method,body,now}=input;
 if(!hash(identityHash)||method!=='POST'||current&&current.id!==input.workspaceId)return {error:fail(401,'unauthorized')};
 if(input.candidate){
  if(!Number.isSafeInteger(input.identityExpiresAt)||input.identityExpiresAt<=now||path==='identity/bind'||path==='identity/redeem'&&identityHash===input.operatorIdentity)return {error:fail(401,'unauthorized')};
  if(path==='identity/setup'){
   if(input.identityProvider!=='firebase'||identityHash!==input.operatorIdentity||!exact(body,['credentialHash','name','recoveryHash'])||!hash(body.credentialHash)||!hash(body.recoveryHash))return {error:fail(401,'unauthorized')};
   return {input:{...input,path:'bootstrap',auth:body.credentialHash,body:{name:body.name,recoveryHash:body.recoveryHash}},bind:true};
  }
  if(path==='identity/bootstrap'){
   if(identityHash!==input.operatorIdentity||!exact(body,['credentialHash','name'])||!hash(body.credentialHash))return {error:fail(401,'unauthorized')};
   return {input:{...input,path:'bootstrap',auth:body.credentialHash,body:{name:body.name}},bind:true};
  }
  if(path==='identity/recover'){
   if(identityHash!==input.operatorIdentity||!exact(body,['credentialHash'])||!hash(body.credentialHash))return {error:fail(401,'unauthorized')};
   return {input:{...input,path:'recover',auth:body.credentialHash,body:{}},bind:true};
  }
 }
 if(!current)return {error:fail(401,'unauthorized')};
 const active=current.members.filter(m=>m.revokedAt===null&&m.expiresAt>now),bound=active.filter(m=>m.identityHash===identityHash);
 // A previously bound, non-revoked Firebase owner with an independent recovery code
 // may explicitly sign in after a legacy membership expiry. Never revive expired grants.
 if(path==='identity/device'&&input.candidate&&input.identityProvider==='firebase'&&identityHash===input.operatorIdentity&&hash(current.recoveryHash)&&!bound.length){
  const old=current.members.filter(m=>m.role==='owner'&&m.revokedAt===null&&m.identityHash===identityHash);
  if(old.length===1)bound.push(old[0]);
 }
 if(['identity/device','identity/device-renew'].includes(path)){
  if(!input.candidate||input.identityProvider!=='firebase'||!exact(body,path==='identity/device'?['name']:['credentialHash'])||bound.length!==1||!['owner','coach'].includes(bound[0].role)||bound[0].role==='owner'&&identityHash!==input.operatorIdentity)return {error:fail(401,'unauthorized')};
  return {input:{...input,path:path==='identity/device'?'session/device-issue':'session/device-renew',auth:bound[0].tokenHash},bind:false,device:true};
 }
 if(path==='identity/session'){
  if(!exact(body,[])||bound.length!==1||input.candidate&&bound[0].role==='owner'&&identityHash!==input.operatorIdentity)return {error:fail(401,'unauthorized')};
  return {input:{...input,path:input.candidate?'session/identity-refresh':'session/rotate',body:{},auth:bound[0].tokenHash},bind:false};
 }
 if(!['identity/bind','identity/redeem'].includes(path)||!exact(body,['credentialHash'])||!hash(body.credentialHash))return {error:fail(400,'packet')};
 if(bound.length)return {error:fail(409,'identity-bound')};
 if(path==='identity/bind'){
  const actor=active.find(m=>m.tokenHash===body.credentialHash);
  if(!actor)return {error:fail(401,'unauthorized')};
  if(actor.identityHash)return {error:fail(409,'identity-bound')};
 }
 return {input:{...input,path:path==='identity/bind'?'session/rotate':'redeem',auth:body.credentialHash,body:{}},bind:true};
}
export function bindIdentityResult(result,identityHash,stateLimit,{candidate=false,expiresAt=null,now=0,bind=true,epoch=null}={}){
 if(!result.changed||!result.state)return result;
 const member=result.state.members.find(m=>m.id===result.body.member?.id);
 if(!member||!hash(identityHash)||bind&&member.identityHash||!bind&&member.identityHash!==identityHash)return fail(409,'identity-bound');
 member.identityHash=identityHash;
 if(candidate){
  if(!Number.isSafeInteger(expiresAt)||expiresAt<=now||!hash(epoch))return fail(401,'unauthorized');
  member.identitySessionUntil=Math.min(expiresAt,member.expiresAt,now+900000);member.identityEpoch=epoch;
 }
 if(enc.encode(JSON.stringify(result.state)).length>stateLimit)return fail(409,'workspace-limit');
 return result;
}

export function candidateSessionAllowed(state,auth,now,epoch){
 return hash(epoch)&&!!state?.members?.some(m=>(m.identityEpoch===epoch&&m.tokenHash===auth&&m.revokedAt===null&&m.expiresAt>now&&hash(m.identityHash)&&Number.isSafeInteger(m.identitySessionUntil)&&m.identitySessionUntil>now)||!!deviceByHash(m,auth,now,epoch));
}

/** Changing an approved signing pin or operator identity invalidates every
 * existing opaque candidate bearer without deleting memberships or consent. */
export async function identitySessionEpoch(config,operatorIdentity){
 if(!config||!hash(operatorIdentity))throw Error('identity configuration');
 const binding=config.provider==='firebase'?['teachapp-firebase-session-v1',config.projectId,config.apiKey,config.epoch,operatorIdentity]:['teachapp-candidate-session-v1',config.issuer,config.audience,config.clientId,config.key.kid,config.key.n,config.key.e,operatorIdentity];
 const bytes=await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(binding)));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
