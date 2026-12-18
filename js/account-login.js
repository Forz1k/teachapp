/* Password sign-in for the separately reviewed HTTPS candidate only.
 * The Firebase session stays in memory; no raw JWT in DOM or storage.
 * The server verifies the ID token and assigns role, never this client. */
import {firebaseSignIn,firebaseResume,firebaseGoogleSignIn} from './firebase-portal.js';
import {platformCandidateIdentityClient,platformCandidateClient} from './platform-client.js';
import {portalSessionStorage} from './portal-session-storage.js';
const project=x=>typeof x==='string'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const code=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const loopback=new Set(['localhost','127.0.0.1','[::1]']);
export function candidateFirebaseConfig(config,location=globalThis.location){
 try{
  const origin=new URL(config.origin),api=new URL(config.apiOrigin),firebase=config.firebase;
  if(origin.protocol!=='https:'||api.protocol!=='https:'||origin.origin!==config.origin||api.origin!==config.apiOrigin||origin.origin===api.origin||origin.username||api.username||loopback.has(origin.hostname)||loopback.has(api.hostname)||location.origin!==origin.origin||!(config.appPath?typeof config.appPath==='string'&&/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(config.appPath)&&[config.appPath,config.appPath+'index.html'].includes(location.pathname):/\/platform-candidate\/(?:index\.html)?$/.test(location.pathname))||location.search||(location.hash&&!(config.appPath&&['#journal','#coach','#quick'].includes(location.hash))))return null;
  if(!firebase||!['apiKey,projectId','apiKey,googleClientId,projectId'].includes(Object.keys(firebase).sort().join(','))||!project(firebase.projectId)||typeof firebase.apiKey!=='string'||! /^[A-Za-z0-9_-]{10,150}$/.test(firebase.apiKey))return null;
  if(firebase.googleClientId!==undefined&&(typeof firebase.googleClientId!=='string'||! /^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(firebase.googleClientId)))return null;
  return {apiKey:firebase.apiKey,projectId:firebase.projectId,...(firebase.googleClientId?{googleClientId:firebase.googleClientId}:{})};
 }catch{return null;}
}
export async function exchangeFirebaseCandidate({config,workspace,email,password,mode,credential='',name='',recoveryCode='',location=globalThis.location,fetcher=globalThis.fetch,permitted=()=>true}){
 const firebase=candidateFirebaseConfig(config,location);
 if(!firebase||!id(workspace)||!['identity/session','identity/redeem','identity/bootstrap','identity/setup','identity/recover'].includes(mode)||mode!=='identity/session'&&!code(credential)||mode==='identity/setup'&&(!code(recoveryCode)||recoveryCode===credential))throw Error('Кандидат TeachApp ID не настроен или неверный код доступа');
 if(typeof permitted!=='function'||!permitted())throw Error('Вход прерван');
 let session=null,client=null;
 try{
  session=await firebaseSignIn(firebase.apiKey,email,password,(url,options)=>fetcher(url,{...options,redirect:'error',credentials:'omit'}));
  if(!permitted())throw Error('Вход прерван');
  const token=await session.getToken();if(!permitted())throw Error('Вход прерван');
  client=platformCandidateIdentityClient(config,workspace,token,{location,fetcher});
  const recoveryHash=mode==='identity/setup'?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(recoveryCode))),x=>x.toString(16).padStart(2,'0')).join(''):null;
  if(!permitted())throw Error('Вход прерван');
  const body=mode==='identity/session'?{}:mode==='identity/setup'?{credential,name,recoveryHash}:mode==='identity/bootstrap'?{credential,name}:{credential};
  const issued=await client.request(mode,'POST',body);
  if(!permitted())throw Error('Вход прерван');
  if(!code(issued?.token)||issued.workspaceId!==workspace)throw Error('Неожиданный ответ сервера');
  return issued;
 }finally{client?.close();session?.close();}
}

/* Reuse the audited AES-GCM/IndexedDB implementation with a separate namespace
 * and bind it to exact candidate origins/project/workspace. The record is never
 * a school/coach backup or a public portal session. */
function deviceBinding(config,workspace,location){
 const f=candidateFirebaseConfig(config,location);
 if(!f||!id(workspace))throw Error('TeachApp ID не настроен');
 return {id:(config.appPath?'teachapp-id-pwa-device:'+config.appPath+':':'teachapp-id-device:')+workspace,origin:config.origin,apiKey:f.apiKey,uid:f.projectId,slug:config.apiOrigin};
}
export function firebaseDeviceVault(config,workspace,{location=globalThis.location,storageFactory=portalSessionStorage}={}){
 const binding=deviceBinding(config,workspace,location),store=storageFactory();
 function validate(value){
  if(!value||typeof value.uid!=='string'||!value.uid||typeof value.refreshToken!=='string'||!value.refreshToken||!code(value.token)||!id(value.deviceId))throw Error('Запомненный вход повреждён');
  return value;
 }
 const parse=row=>row?{generation:row.generation,value:validate(JSON.parse(row.refreshToken))}:null;
 return {
  async load(){return parse(await store.load(binding));},
  async loadForWatch(){return parse(await store.loadForWatch(binding));},
  remember(value){return store.remember(binding,JSON.stringify(validate(value)));},
  rotate(generation,value){return store.rotate(binding,generation,JSON.stringify(validate(value)));},
  forget(generation){return store.forget(binding.id,generation,binding);}
 };
}
export async function openFirebaseDevice({config,workspace,email,password,googleCredential,deviceName,remember=false,restore=false,renewBefore=60000,retainProvider=false,location=globalThis.location,fetcher=globalThis.fetch,storageFactory=portalSessionStorage,permitted=()=>true}){
 const f=candidateFirebaseConfig(config,location);if(!f||!id(workspace)||!permitted())throw Error('Вход недоступен');
 if(!restore&&(typeof deviceName!=='string'||!deviceName.trim()||deviceName.trim().length>60))throw Error('Укажите название устройства');
 const guarded=()=>{if(!permitted())throw Error('Вход прерван');};
 const authFetch=(url,opts)=>fetcher(url,{...opts,redirect:'error',credentials:'omit'});
 let firebase=null,identity=null,api=null,stored=null,refreshToken=null,vault=null;
 async function retain(result){
  if(!retainProvider)return result;
  if(!firebase){firebase=await firebaseResume(f.apiKey,stored.value.uid,stored.value.refreshToken,authFetch);guarded();}
  const provider=firebase;
  if(vault&&result.generation){const saved=await provider.rememberRefresh(async refresh=>{
   if(!permitted())return false;
   const latest=await vault.load();if(latest?.generation!==result.generation||latest.value.token!==result.token||latest.value.deviceId!==result.deviceId)return false;
   return vault.rotate(result.generation,{...latest.value,refreshToken:refresh});
  });if(!saved)throw Error('Сохранённый вход изменился в другой вкладке');}
  guarded();firebase=null;return {...result,provider};
 }
 try{
  if(restore||remember)vault=firebaseDeviceVault(config,workspace,{location,storageFactory});
  if(restore){
   stored=await vault.load();guarded();if(!stored)return null;
   // Reload does not rotate an otherwise valid bearer or issue a new device.
   api=platformCandidateClient(config,workspace,stored.value.token,{location,fetcher});
   try{const me=await api.request('me');guarded();if(me.deviceId!==stored.value.deviceId||me.workspaceId!==workspace)throw Error('Неожиданный ответ сервера');if(!Number.isFinite(me.deviceExpiresAt)||me.deviceExpiresAt>Date.now()+renewBefore)return await retain({token:stored.value.token,deviceId:me.deviceId,member:me.member,remembered:true,generation:stored.generation,expiresAt:me.deviceExpiresAt});}
   catch(error){if(error.status!==401)throw error;}finally{api.close();api=null;}
   firebase=await firebaseResume(f.apiKey,stored.value.uid,stored.value.refreshToken,authFetch);
  }else{
   // Do not silently replace an existing grant, which may still be active.
   if(vault&&await vault.load())throw Error('Сначала выйдите из запомненного аккаунта');
   guarded();
   if(googleCredential!==undefined){if(!f.googleClientId)throw Error('Google вход не настроен');firebase=await firebaseGoogleSignIn(f.apiKey,googleCredential,config.origin+(config.appPath||'/platform-candidate/'),authFetch);}
   else firebase=await firebaseSignIn(f.apiKey,email,password,authFetch);
  }
  guarded();await firebase.rememberRefresh(token=>{refreshToken=token;return true;});
  const signed=await firebase.getToken();guarded();
  identity=platformCandidateIdentityClient(config,workspace,signed,{location,fetcher});
  const issued=await identity.request(restore?'identity/device-renew':'identity/device','POST',restore?{credential:stored.value.token}:{name:deviceName.trim()});guarded();
  if(!code(issued?.token)||issued.workspaceId!==workspace||!id(issued.device?.id)||restore&&issued.device.id!==stored.value.deviceId)throw Error('Неожиданный ответ сервера');
  api=platformCandidateClient(config,workspace,issued.token,{location,fetcher});
  const me=await api.request('me');guarded();if(me.workspaceId!==workspace||me.deviceId!==issued.device.id)throw Error('Неожиданный ответ сервера');
  let remembered=false,generation=null;
  if(vault){
   const value={uid:firebase.uid,refreshToken,token:issued.token,deviceId:issued.device.id};
   if(restore){if(!await vault.rotate(stored.generation,value))throw Error('Запомненный вход изменился в другой вкладке');generation=stored.generation;}
   else generation=await vault.remember(value);
   remembered=true;
  }
  return await retain({token:issued.token,deviceId:me.deviceId,member:me.member,remembered,generation,expiresAt:me.deviceExpiresAt});
 }finally{api?.close();identity?.close();firebase?.close();}
}

/** Renew an explicitly non-persistent session, without writing a vault or
 * issuing a new grant. The existing provider is owned by the runtime. */
export async function renewFirebaseDeviceInMemory({config,workspace,session,location=globalThis.location,fetcher=globalThis.fetch,permitted=()=>true}){
 if(!candidateFirebaseConfig(config,location)||!id(workspace)||!session?.provider||!code(session.token)||!id(session.deviceId)||session.remembered||!permitted())throw Error('Вход недоступен');
 let identity=null,api=null;
 const guard=()=>{if(!permitted())throw Error('Вход прерван');};
 try{
  const signed=await session.provider.getToken(true);guard();
  identity=platformCandidateIdentityClient(config,workspace,signed,{location,fetcher});
  const issued=await identity.request('identity/device-renew','POST',{credential:session.token});guard();
  if(!code(issued?.token)||issued.workspaceId!==workspace||issued.device?.id!==session.deviceId)throw Error('Неожиданный ответ сервера');
  api=platformCandidateClient(config,workspace,issued.token,{location,fetcher});
  const me=await api.request('me');guard();
  if(me.workspaceId!==workspace||me.deviceId!==session.deviceId||!Number.isFinite(me.deviceExpiresAt)||me.deviceExpiresAt<=Date.now())throw Error('Неожиданный ответ сервера');
  return {token:issued.token,deviceId:me.deviceId,member:me.member,remembered:false,generation:null,expiresAt:me.deviceExpiresAt,provider:session.provider};
 }finally{identity?.close();api?.close();}
}
