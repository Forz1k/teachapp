/* Protected v2 adapter for the existing TID session. Not enabled by the production config. */
import * as db from './db.js';
import {createProtectedTidV2Store,TID_V2_CHECKPOINT,finishProtectedTidV2Rollback} from './tid-v2-storage.js';
import {createTidClientLab} from './tid-v2-client.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function tidV2RuntimeAllowed(config,location=globalThis.location){return config?.tidV2Lab===true&&config.origin==='https://platform-ui.example.invalid'&&config.apiOrigin==='https://platform-api.example.invalid'&&config.firebase?.projectId==='teachapp-synthetic'&&location?.origin===config.origin;}
export async function runProtectedTidV2({runtime,access=db,permitted=()=>true,options={},enabled=false}){
 check(enabled===true&&access.isEncryptedStorage()&&access.encryptedStorageAllowed(),'TID v2 не активирован или хранилище закрыто');
 const actor=runtime.status();check(runtime.nativeSyncEnabled&&actor?.member?.role==='owner','Требуется владелец TID');
 const allowed=()=>{const a=runtime.status();return permitted()&&access.encryptedStorageAllowed()&&a?.uid===actor.uid&&a?.workspace===actor.workspace&&a?.deviceId===actor.deviceId&&a?.member?.role==='owner';};
 check(allowed(),'Сеанс закрыт');const data=await access.dumpAll();check(allowed(),'Сеанс закрыт');
 const marker=data.meta.find(r=>r.id===TID_V2_CHECKPOINT);check(marker?.phase==='active','Устройство не перенесено');
 const state=await runtime.request('account-sync/v2/status');check(allowed(),'Сеанс закрыт');
 const rolledBack=state.mode==='rolled-back';
 if(rolledBack){
  check(state.sourceBinding===marker.source.binding&&state.revision>=marker.checkpoint.revision,'Серверный откат не подтверждён');
  if(!marker.pending)return finishProtectedTidV2Rollback({runtime,access,permitted:allowed,review:options.review,resolution:options.resolution});
 }
 const info=await runtime.request('account-sync/v2/'+(rolledBack?'rollback-key':'key'));check(allowed()&&hash(info.key)&&info.binding===marker.binding&&(!rolledBack||info.revision===state.revision),'Другая привязка TID');
 async function request(path,method='GET',body){
  check(allowed(),'Сеанс закрыт');
  try{const value=await runtime.request('account-sync/v2/'+path,method,body);check(allowed(),'Сеанс закрыт');return {status:path==='append'?(value.replayed?200:201):200,body:value};}
  catch(e){check(allowed(),'Сеанс закрыт');if(e.status===409&&e.code==='revision')return {status:409,body:{error:'revision'}};if(e.status===410)return {status:410,body:{error:'compacted'}};throw e;}
 }
 const transport=rolledBack?{receipt:p=>request('rollback-receipt','POST',p)}:{head:()=>request('head'),entry:r=>request('entry/'+r),append:p=>request('append','PUT',p)};
 const run=createTidClientLab({store:createProtectedTidV2Store({access,binding:info.binding,permitted:allowed}),transport,binding:info.binding,key:info.key,permitted:allowed,online:()=>globalThis.navigator?.onLine!==false,receiptOnly:rolledBack});
 const result=await run(options);
 // Receipt resolution is not the rollback itself: require a new explicit
 // review against the current v1 snapshot after the pending packet is settled.
 if(rolledBack&&(result.status==='synced'||result.status==='retry'&&result.reason==='remote-changed'))return {status:'review',reason:'v2-rollback-review',changed:result.status==='synced'};
 return result;
}
