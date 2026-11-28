/* Optional device-only login persistence. Never included in portal snapshots,
 * backups or sync. A non-extractable key protects the refresh token at rest;
 * it does not defend a compromised same-origin script or browser profile. */
const DB='teachapp-portal-auth-v1',STORE='sessions';
const text=new TextEncoder(),decoder=new TextDecoder();
const bindingKey=b=>JSON.stringify([b.id,b.origin,b.apiKey,b.uid,b.slug]);
function validBinding(b){if(!b||![b.id,b.origin,b.apiKey,b.uid,b.slug].every(x=>typeof x==='string'&&x.length>0))throw Error('Не настроена учётная запись публикации');}
export function portalSessionStorage(indexed=globalThis.indexedDB,cryptoApi=globalThis.crypto){
 if(!indexed||!cryptoApi?.subtle||!cryptoApi.randomUUID)throw Error('На этом устройстве нельзя безопасно запомнить вход');
 const open=()=>new Promise((resolve,reject)=>{
  const r=indexed.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore(STORE,{keyPath:'id'});
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });
 async function transaction(mode,action){
  const db=await open();
  try{return await new Promise((resolve,reject)=>{
   const t=db.transaction(STORE,mode),store=t.objectStore(STORE);let result;
   const set=x=>{result=x;};t.oncomplete=()=>resolve(result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('Хранилище входа недоступно'));
   try{action(store,set);}catch(e){t.abort();reject(e);}
  });}finally{db.close();}
 }
 const read=id=>transaction('readonly',(store,set)=>{const r=store.get(id);r.onsuccess=()=>set(r.result);});
 const aad=(b,g)=>text.encode(bindingKey(b)+'|'+g);
 async function encrypted(b,g,key,token){
  if(typeof token!=='string'||!token)throw Error('Нет токена для восстановления входа');
  const iv=cryptoApi.getRandomValues(new Uint8Array(12));
  const cipher=await cryptoApi.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(b,g)},key,text.encode(token));
  return {id:b.id,binding:bindingKey(b),generation:g,key,iv,cipher};
 }
 return {
  async remember(b,token){validBinding(b);const generation=cryptoApi.randomUUID(),key=await cryptoApi.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
   const row=await encrypted(b,generation,key,token);await transaction('readwrite',store=>store.put(row));return generation;},
  async load(b){validBinding(b);const row=await read(b.id);if(!row||row.binding!==bindingKey(b))return null;
   const bytes=await cryptoApi.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:aad(b,row.generation)},row.key,row.cipher);
   return {generation:row.generation,refreshToken:decoder.decode(bytes)};},
  async rotate(b,generation,token){validBinding(b);const row=await read(b.id);if(!row||row.generation!==generation||row.binding!==bindingKey(b))return false;
   const next=await encrypted(b,generation,row.key,token);
   return transaction('readwrite',(store,set)=>{const r=store.get(b.id);r.onsuccess=()=>{if(r.result?.generation!==generation||r.result?.binding!==next.binding){set(false);return;}store.put(next);set(true);};});},
  forget(id,generation){return transaction('readwrite',(store,set)=>{if(!generation){store.delete(id);set(true);return;}const r=store.get(id);r.onsuccess=()=>{if(r.result?.generation!==generation){set(false);return;}store.delete(id);set(true);};});}
 };
}
