/* GIS is loaded only on explicit user action in the configured HTTPS candidate.
 * One callback/nonce per page; no One Tap, no silent account switching. */
import {candidateFirebaseConfig} from './firebase-login.js';
const src='https://accounts.google.com/gsi/client';
let loader=null,initialized=false;
function load(doc){
 if(globalThis.google?.accounts?.id)return Promise.resolve(globalThis.google.accounts.id);
 if(!loader)loader=new Promise((resolve,reject)=>{
  const script=doc.createElement('script');script.src=src;script.async=true;script.referrerPolicy='no-referrer';
  const timer=setTimeout(()=>{script.remove();reject(Error('Google: время ожидания истекло'));},15000);
  script.onload=()=>{clearTimeout(timer);const api=globalThis.google?.accounts?.id;api?resolve(api):reject(Error('Google: вход недоступен'));};
  script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error('Google: не удалось загрузить вход'));};
  doc.head.append(script);
 }).catch(error=>{loader=null;throw error;});
 return loader;
}
export function googleCredentialMatches(credential,clientId,nonce,now=Date.now()){
 try{
  if(typeof credential!=='string'||credential.length>8192||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential))return false;
  const p=credential.split('.')[1],raw=Uint8Array.from(atob(p.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0)),claims=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  // Local callback correlation only. Firebase verifies issuer/signature.
  return ['accounts.google.com','https://accounts.google.com'].includes(claims.iss)&&claims.aud===clientId&&claims.nonce===nonce&&Number.isSafeInteger(claims.exp)&&claims.exp>Math.floor(now/1000);
 }catch{return false;}
}
export async function mountGoogleDeviceLogin({config,container,onCredential,onError,permitted=()=>true,location=globalThis.location,document=globalThis.document,loadApi=load}){
 const f=candidateFirebaseConfig(config,location);
 if(!f?.googleClientId||!permitted()||!container?.isConnected)throw Error('Google вход не настроен');
 const gis=await loadApi(document);
 if(!permitted()||!container.isConnected)throw Error('Вход прерван');
 if(initialized)throw Error('Для нового входа через Google обновите страницу');
 initialized=true;
 const nonce=crypto.randomUUID(),clientId=f.googleClientId;let consumed=false;
 gis.initialize({client_id:clientId,nonce,ux_mode:'popup',auto_select:false,callback:result=>{
  if(consumed||!permitted()||!container.isConnected)return;consumed=true;container.replaceChildren();
  const credential=result?.credential;
  if(!googleCredentialMatches(credential,clientId,nonce)){onError?.('Google: ответ не относится к этому входу. Обновите страницу.');return;}
  void onCredential(credential);
 }});
 gis.renderButton(container,{type:'standard',theme:'outline',size:'large',text:'signin_with',locale:'ru'});
}
