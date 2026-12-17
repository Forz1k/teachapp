/* Account runtime for the approved main PWA. Account configuration is bound to the reviewed HTTPS
 * origin and application path. Firebase token stays in the provider and opaque bearer stays
 * in memory/explicit opt-in encrypted vault. Old sync credentials stay separate. */
import {teachappIdConfig} from './teachapp-id-config.js';
import {tidV2PilotClientAllowed,tidV2ProductionClientAllowed} from './rollout-policy.js';
import {candidateFirebaseConfig,openFirebaseDevice,firebaseDeviceVault,renewFirebaseDeviceInMemory,exchangeFirebaseCandidate} from './account-login.js';
import {platformCandidateClient} from './platform-client.js';
import {isEncryptedStorage,encryptedStorageAllowed,protectedAccountStorage} from './db.js';
const pref='teachapp-id:pwa-remember';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
export function accountConfiguration(config=teachappIdConfig,location=globalThis.location){
 if(!config?.appPath||!id(config.workspace)||!candidateFirebaseConfig(config,location))return null;
 return config;
}
export function createAccountRuntime({config=teachappIdConfig,location=globalThis.location,storage=globalThis.localStorage,fetcher=globalThis.fetch,permitted=()=>!globalThis.document?.body?.classList.contains('privacy-covered')&&globalThis.document?.visibilityState!=='hidden'&&encryptedStorageAllowed(),encrypted=isEncryptedStorage,protectedStore=protectedAccountStorage,locks=globalThis.navigator?.locks,notify=()=>{}}={}){
 const cfg=accountConfiguration(config,location),workspace=cfg?.workspace;
 const lockName=cfg?'teachapp-id:'+cfg.origin+cfg.appPath+workspace:'';
 let state=null,queue=Promise.resolve(),epoch=0,protectedRemembered=false,protectedAutoBlocked=false;
 const protectedRestore=()=>encrypted()&&cfg?.tidRestoreSynthetic===true&&cfg.origin==='https://platform-ui.example.invalid'&&cfg.apiOrigin==='https://platform-api.example.invalid'&&cfg.firebase?.projectId==='teachapp-synthetic'&&!!locks?.request;
 const storageFactory=()=>{const store=protectedStore();if(!store)throw Error('Разблокируйте защищённый журнал');return store;};
 const vaultOptions=()=>protectedRestore()?{location,storageFactory}:{location};
 const canRemember=()=>!!cfg&&!!locks?.request&&(encrypted()?protectedRestore()&&!!protectedStore():!!globalThis.indexedDB);
 const active=()=>!!cfg&&permitted()&&(!encrypted()||encryptedStorageAllowed());
 const guard=e=>{if(e!==epoch||!active())throw Error('Вход недоступен или прерван');};
 const remembered=()=>{try{return protectedRestore()?protectedRemembered:!!cfg&&!encrypted()&&storage?.getItem(pref)===lockName;}catch{return false;}};
 const remember=value=>{if(protectedRestore()){protectedRemembered=value;return;}if(!storage)return;if(value)storage.setItem(pref,lockName);else if(storage.getItem(pref)===lockName)storage.removeItem(pref);};
 const serial=fn=>{const run=queue.then(()=>locks?.request?locks.request(lockName,fn):fn());queue=run.catch(()=>{});return run;};
 const clear=()=>{epoch++;state?.api.close();state?.provider.close();state=null;notify();};
 const visible=()=>state?{signedIn:true,deviceId:state.deviceId,uid:state.provider.uid,member:state.member,remembered:state.remembered,expiresAt:state.expiresAt,workspace}:null;
 function accept(opened,e){
  if(!opened?.provider)throw Error('Сервер не подтвердил вход');
  try{guard(e);}catch(error){opened.provider.close();throw error;}
  const api=platformCandidateClient(cfg,workspace,opened.token,{location,fetcher});
  state?.api.close();if(state?.provider!==opened.provider)state?.provider.close();state={...opened,api};notify();return state;
 }
 async function ensure(e){
  guard(e);
  const expected=state?{deviceId:state.deviceId,uid:state.provider.uid,generation:state.generation}:null;
  if(state?.remembered){
   const row=await firebaseDeviceVault(cfg,workspace,vaultOptions()).load();guard(e);
   if(row?.generation!==state.generation||row?.value.deviceId!==state.deviceId||row?.value.uid!==state.provider.uid){clear();throw Error('Сохранённый аккаунт изменился. Войдите явно.');}
   if(state.expiresAt>Date.now()+60000&&row.value.token===state.token)return state;
  }else if(state){
   if(state.expiresAt>Date.now()+60000)return state;
   try{const opened=await renewFirebaseDeviceInMemory({config:cfg,workspace,session:state,location,fetcher,permitted:()=>e===epoch&&active()});return accept(opened,e);}
   catch(error){if(error.status===401&&e===epoch){clear();}throw error;}
  }
  if(!remembered())throw Error('Войдите в TeachApp ID');
  let opened;
  try{opened=await openFirebaseDevice({config:cfg,workspace,...vaultOptions(),fetcher,restore:true,retainProvider:true,permitted:()=>e===epoch&&active()});}
  catch(error){if(error.status===401&&e===epoch&&state)clear();throw error;}
  if(!opened)throw Error('Запомненного входа нет');
  if(expected&&(opened.deviceId!==expected.deviceId||opened.provider.uid!==expected.uid||opened.generation!==expected.generation)){opened.provider.close();clear();throw Error('Аккаунт изменился. Войдите явно.');}
  return accept(opened,e);
 }
 // A rejected bearer must never leave a connected view or borrowed provider active.
 // Keep encrypted record for explicit restore/forget; 401 alone cannot prove
 // revocation rather than expiry. Never replay a write or issue a new device.
 async function checkedRequest(s,e,path,method='GET',body,signal){
  try{if(signal?.aborted)throw signal.reason;const value=await s.api.request(path,method,body,{signal});guard(e);return value;}
  catch(error){if(error.status===401&&e===epoch&&state===s)clear();throw error;}
 }
 async function forgetLocalDevice(current,e){
  let forgotten=false;
  try{
   if(remembered()||current?.remembered){
    const vault=firebaseDeviceVault(cfg,workspace,vaultOptions()),row=await vault.load();
    if(e!==epoch)return false;
    if(row&&(!current||row.value.deviceId===current.deviceId&&row.generation===current.generation))forgotten=await vault.forget(row.generation);
    else forgotten=!row;
   }else forgotten=true;
  }catch{}
  if(e===epoch){try{if(forgotten)remember(false);}catch{forgotten=false;}clear();}
  return forgotten;
 }
 const sameGrant=(row,s)=>row?.generation===s.generation&&row?.value.deviceId===s.deviceId&&row?.value.uid===s.provider.uid&&row?.value.token===s.token;
 const watchEnabled=cfg?.tidWatchSynthetic===true&&cfg.origin==='https://platform-ui.example.invalid'&&cfg.apiOrigin==='https://platform-api.example.invalid'&&cfg.firebase?.projectId==='teachapp-synthetic';
 return {
  configured:!!cfg,
  tidWatchEnabled:watchEnabled,
  canCaptureSyntheticGradeConflicts:()=>protectedRestore()&&cfg.tidConflictSynthetic===true,
  canFenceSyntheticGradeConflicts:()=>protectedRestore()&&cfg.tidConflictSynthetic===true&&cfg.tidGradeFenceSynthetic===true,
  canPartiallySyncSyntheticGrades:()=>protectedRestore()&&cfg.tidConflictSynthetic===true&&cfg.tidGradeFenceSynthetic===true&&cfg.tidGradePartialSynthetic===true,
  async waitForTidRevision(revision,signal){
   const e=epoch,s=state;
   guard(e);if(!watchEnabled||!s||s.remembered&&!protectedRestore()||s.expiresAt<=Date.now()+25000||!Number.isSafeInteger(revision)||revision<0||revision>999999)throw Error('Наблюдение недоступно');
   const assertCurrent=()=>{
    guard(e);if(state!==s||signal?.aborted||s.expiresAt<=Date.now())throw Error('Наблюдение прервано');
   };
   const checkSavedGrant=async()=>{
    assertCurrent();if(!s.remembered)return;
    const row=await firebaseDeviceVault(cfg,workspace,vaultOptions()).loadForWatch();
    assertCurrent();if(!sameGrant(row,s))throw Error('Сохранённый вход изменился');
   };
   // Short local reads only, no lock across the server wait, no renewal and
   // no copied credentials. The normal serialized sync revalidates again.
   await checkSavedGrant();
   if(s.expiresAt<=Date.now()+25000)throw Error('Наблюдение недоступно');
   const value=await s.api.request('account-sync/v2/watch/'+revision,'GET',undefined,{signal});
   await checkSavedGrant();
   if(!value||Object.keys(value).length!==1||!Number.isSafeInteger(value.revision)||value.revision<revision||value.revision>999999)throw Error('Некорректная ревизия');
   return value.revision;
  },
  nativeSyncEnabled:cfg?.tidSync===true,
  tidV2LabEnabled:(cfg?.tidV2Lab===true&&cfg.origin==='https://platform-ui.example.invalid'&&cfg.apiOrigin==='https://platform-api.example.invalid'&&cfg.firebase?.projectId==='teachapp-synthetic'&&location?.origin===cfg.origin)||tidV2PilotClientAllowed(cfg,location)||tidV2ProductionClientAllowed(cfg,location),
  canRemember,
  protectedRestoreEnabled:protectedRestore,
  status:visible,
  remembered,
  async signIn({email,password,deviceName,rememberLogin=false,googleCredential}){
   const e=epoch;
   return serial(async()=>{guard(e);if(protectedRestore()&&!state){protectedRemembered=!!await firebaseDeviceVault(cfg,workspace,vaultOptions()).load();guard(e);}if(state||remembered())throw Error('Сначала восстановите или отключите сохранённый аккаунт');if(rememberLogin&&!canRemember())throw Error('На этом устройстве сохранение входа недоступно');
    const opened=await openFirebaseDevice({config:cfg,workspace,email,password,googleCredential,deviceName,remember:rememberLogin,retainProvider:true,...vaultOptions(),fetcher,permitted:()=>e===epoch&&active()});
    accept(opened,e);protectedAutoBlocked=false;try{remember(!!opened.remembered);}catch{clear();throw Error('Не удалось сохранить настройку входа');}return visible();});
  },
  async provision({email,password,name,credential,recoveryCode,mode}){
   const e=epoch;return serial(async()=>{guard(e);if(state||remembered())throw Error('Сначала выйдите из аккаунта');if(!['identity/setup','identity/recover'].includes(mode))throw Error('Неизвестная операция');
    const result=await exchangeFirebaseCandidate({config:cfg,workspace,email,password,name,credential,recoveryCode,mode,location,fetcher,permitted:()=>e===epoch&&active()});guard(e);
    if(result.member?.role!=='owner')throw Error('Владелец не подтверждён');return {configured:true};});
  },
  async restore({explicit=false}={}){const e=epoch;if(!cfg||!active()||!state&&!remembered()&&!protectedRestore())return null;return serial(async()=>{
   guard(e);if(protectedRestore()&&protectedAutoBlocked&&!explicit)return null;if(protectedRestore()&&!state){protectedRemembered=!!await firebaseDeviceVault(cfg,workspace,vaultOptions()).load();guard(e);if(!protectedRemembered)return null;}
   await ensure(e);return visible();
  });},
  async request(path,method='GET',body,{signal}={}){
   const e=epoch;
   return serial(async()=>{
    if(signal?.aborted)throw signal.reason;
    const s=await ensure(e);
    return checkedRequest(s,e,path,method,body,signal);
   });
  },
  /** Non-owning view. Closing a public portal must not sign out TeachApp ID. */
  async borrowFirebase(apiKey,uid){
   const e=epoch;
   if(!cfg||cfg.firebase.apiKey!==apiKey||typeof uid!=='string'||!uid)throw Error('Этот сайт не связан с проектом TeachApp ID');
   const original=await serial(async()=>{const s=await ensure(e);const me=await checkedRequest(s,e,'me');if(me.deviceId!==s.deviceId||me.workspaceId!==workspace)throw Error('Сервер не подтвердил устройство');return s;});if(original.provider.uid!==uid)throw Error('Войдите в исходный аккаунт владельца страницы');
   const device=original.deviceId;let closed=false;
   return {uid,accountLinked:true,isActive:()=>!closed&&e===epoch&&!!state&&state.deviceId===device&&state.provider.uid===uid,async getToken(){
    if(closed)throw Error('Вход сайта закрыт');return serial(async()=>{const s=await ensure(e);if(closed||s.deviceId!==device||s.provider.uid!==uid)throw Error('Аккаунт изменился');const me=await checkedRequest(s,e,'me');if(me.deviceId!==s.deviceId||me.workspaceId!==workspace)throw Error('Сервер не подтвердил устройство');const token=await s.provider.getToken();guard(e);if(closed)throw Error('Вход сайта закрыт');return token;});
   },close(){closed=true;}};
  },
  async logout(){const e=epoch;return serial(async()=>{guard(e);let revoked=false,forgotten=false;const current=state;
   try{const s=await ensure(e);await s.api.request('session/revoke','POST',{});revoked=true;}catch{}
   try{if(remembered()||current?.remembered){const vault=firebaseDeviceVault(cfg,workspace,vaultOptions()),row=await vault.load();if(row&&(!current||row.value.deviceId===current.deviceId))forgotten=await vault.forget(row.generation);else forgotten=!row;}else forgotten=true;}catch{}
   if(protectedRestore())protectedAutoBlocked=true;
   try{if(forgotten||!protectedRestore())remember(false);}catch{}clear();return {revoked,forgotten};});},
  async logoutEverywhere(){
   const e=epoch;
   return serial(async()=>{
    guard(e);const current=await ensure(e);
    const ack=await checkedRequest(current,e,'devices/revoke-all','POST',{});
    if(ack?.revoked!==true||!Number.isSafeInteger(ack.revokedCount)||ack.revokedCount<1)throw Error('Сервер не подтвердил отзыв сессий');
    if(protectedRestore())protectedAutoBlocked=true;
    return {revokedCount:ack.revokedCount,forgotten:await forgetLocalDevice(current,e)};
   });
  },
  close:clear
 };
}
let singleton;
export function accountRuntime(){
 if(!singleton)singleton=createAccountRuntime({notify:()=>globalThis.window?.dispatchEvent(new Event('teachapp:account-changed'))});
 return singleton;
}
if(typeof window!=='undefined'){
 window.addEventListener('teachapp:encrypted-locked',()=>singleton?.close());
 window.addEventListener('teachapp:privacy-visibility',()=>{if(document.body.classList.contains('privacy-covered'))singleton?.close();});
 window.addEventListener('pagehide',()=>singleton?.close());
}
