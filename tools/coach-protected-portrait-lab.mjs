/* Isolated encrypted attachment store. No cloud, publishing or production use.
 * Requires an authority from the caller (only synthetic in this lab). */
import {decryptBackup,encryptBackup,encryptedEnvelopeBytes} from '../js/privacy.js';
import {openLabPortrait,packLabPortrait} from './coach-portrait-recovery-lab.mjs';
const APP='teachapp-portrait-at-rest-lab',BACKUP='teachapp-portrait-at-rest-recovery-lab',LIMIT=10*1024*1024;
const DB='teachapp-portrait-at-rest-lab',TABLE='encrypted';
const check=(value,message)=>{if(!value)throw Error(message);};
const id=x=>typeof x==='string'&&x.length>0&&x.length<=200;
const slotKey=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const passwordOK=p=>typeof p==='string'&&p.length>=12&&p.length<=1024;
const exact=(record,keys)=>record&&typeof record==='object'&&!Array.isArray(record)&&Object.keys(record).length===keys.length&&keys.every(k=>Object.hasOwn(record,k));

export function coachProtectedPortraitLab({indexedDB,permitted=()=>false,canRestore=()=>false}={}){
 function guard(context){check(permitted(context)===true,'Приватное хранилище закрыто');}
 function scope({owner,team,player,slot,password}={}){
  check(id(owner)&&id(team)&&id(player)&&slotKey(slot)&&passwordOK(password),'Неверная привязка портрета или пароль');
  const context=Object.freeze({owner,team,player});guard(context);return context;
 }
 async function transaction(context,mode,apply){
  guard(context);
  const db=await new Promise((ok,fail)=>{
   const open=indexedDB.open(DB,1);open.onupgradeneeded=()=>open.result.createObjectStore(TABLE);
   open.onsuccess=()=>ok(open.result);open.onerror=()=>fail(open.error);
  });
  db.onversionchange=()=>db.close();
  try{
   guard(context);
   return await new Promise((resolve,reject)=>{
    const tx=db.transaction(TABLE,mode);
    let value,error;
    const complete=v=>{value=v;};
    const abort=e=>{error=e;tx.abort();};
    tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(error??tx.error??Error('Запись портрета отменена'));
    tx.onerror=()=>{};
    try{apply(tx.objectStore(TABLE),complete,abort);}catch(e){abort(e);}
   });
  }finally{db.close();}
 }
 const read=(context,slot)=>transaction(context,'readonly',(store,complete)=>{
  const get=store.get(slot);get.onsuccess=()=>complete(get.result);
 });
 async function decode(row,context,slot,password){
  check(exact(row,['sealed'])&&typeof row.sealed==='string'&&row.sealed.length<=LIMIT,'Повреждён зашифрованный портрет');
  const data=await decryptBackup(JSON.parse(row.sealed),password);guard(context);
  check(exact(data,['app','version','context','slot','generation','portrait'])&&data.app===APP&&data.version===1&&data.slot===slot&&
    exact(data.context,['owner','team','player'])&&Object.keys(context).every(k=>context[k]===data.context[k])&&slotKey(data.generation),'Копия принадлежит другому защищённому профилю');
  return {generation:data.generation,portrait:openLabPortrait(data.portrait)};
 }
 async function cas(context,slot,before,after,extraGuard=()=>{}){
  return transaction(context,'readwrite',(store,complete,abort)=>{
   const get=store.get(slot);
   get.onsuccess=()=>{
    try{
     guard(context);extraGuard();
     const existing=get.result;
     if(existing?.sealed!==before?.sealed||Boolean(existing)!==Boolean(before)){complete(false);return;}
     if(after&&existing)store.put(after,slot);
     else if(after)store.add(after,slot);
     else store.delete(slot);
     complete(true);
    }catch(error){abort(error);}
   };
  });
 }
 function backupPasswordFor(input){
  check(passwordOK(input.backupPassword)&&input.backupPassword!==input.password,'Нужен независимый пароль резервной копии');
  return input.backupPassword;
 }
 async function seal(data,password){
  check(encryptedEnvelopeBytes(data)<=LIMIT,'Зашифрованный портрет слишком велик');
  return JSON.stringify(await encryptBackup(data,password));
 }
 function checkBackupScope(data,context){
  check(exact(data,['app','version','context','sourceGeneration','portrait'])&&data.app===BACKUP&&data.version===1&&slotKey(data.sourceGeneration)&&
    exact(data.context,['owner','team','player'])&&Object.keys(context).every(k=>context[k]===data.context[k]),'Копия принадлежит другому защищённому профилю');
 }
 return Object.freeze({
  async load(input){
   const context=scope(input),row=await read(context,input.slot);guard(context);
   return row?decode(row,context,input.slot,input.password):null;
  },
  async save(input){
   const context=scope(input),{slot,password,expectedGeneration,portrait}=input;
   check(expectedGeneration===null||slotKey(expectedGeneration),'Нужно ожидаемое поколение портрета');
   const before=await read(context,slot);guard(context);
   const generation=before?(await decode(before,context,slot,password)).generation:null;
   if(generation!==expectedGeneration)return null;
   const next=crypto.randomUUID();
   const data={app:APP,version:1,context,slot,generation:next,portrait:await packLabPortrait(portrait)};
   guard(context);const sealed=await seal(data,password);guard(context);
   return await cas(context,slot,before,{sealed})?next:null;
  },
  async exportBackup(input){
   const context=scope(input),backupPassword=backupPasswordFor(input),{slot,password,expectedGeneration}=input;
   check(slotKey(expectedGeneration),'Нужно ожидаемое поколение портрета');
   const before=await read(context,slot);
   if(!before)return null;
   const {generation,portrait}=await decode(before,context,slot,password);
   if(generation!==expectedGeneration)return null;
   const data={app:BACKUP,version:1,context,sourceGeneration:generation,portrait:await packLabPortrait(portrait)};
   guard(context);const file=await seal(data,backupPassword);
   const verified=await decryptBackup(JSON.parse(file),backupPassword);guard(context);checkBackupScope(verified,context);
   check(JSON.stringify(verified)===JSON.stringify(data),'Резервная копия портрета не проверена');
   const after=await read(context,slot);guard(context);
   return before.sealed===after?.sealed?file:null;
  },
  async restoreBackup(input){
   const context=scope(input),backupPassword=backupPasswordFor(input),{slot,password,file,confirmed}=input;
   check(confirmed===true&&typeof file==='string'&&file.length<=LIMIT,'Подтвердите отдельную защищённую копию портрета');
   const data=await decryptBackup(JSON.parse(file),backupPassword);guard(context);checkBackupScope(data,context);
   const restoreScope=Object.freeze({...context,sourceGeneration:data.sourceGeneration});
   const allow=()=>check(canRestore(restoreScope)===true,'Восстановление этого портрета не разрешено');
   allow();const portrait=await packLabPortrait(openLabPortrait(data.portrait));guard(context);allow();
   const generation=crypto.randomUUID();
   const sealed=await seal({app:APP,version:1,context,slot,generation,portrait},password);
   guard(context);allow();
   return await cas(context,slot,undefined,{sealed},allow)?generation:null;
  },
  async remove(input){
   const context=scope(input),{slot,password,expectedGeneration}=input;check(slotKey(expectedGeneration),'Нужно ожидаемое поколение портрета');
   const before=await read(context,slot);
   if(!before||(await decode(before,context,slot,password)).generation!==expectedGeneration)return false;
   return cas(context,slot,before,null);
  }
 });
}
