/* No SDK/CDN. Only Firebase REST over HTTPS; credentials stay in memory unless the owner explicitly remembers login. */
import {firebaseOrigin,portalAddress,readPortal} from './public-portal.js';
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
async function request(fetcher,url,options={},timeoutMs=12000){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),timeoutMs);
 try{const r=await fetcher(url,{...options,signal:controller.signal,cache:'no-store',referrerPolicy:'no-referrer'});if(!r.ok)throw Object.assign(Error(r.status===412?'Публичная страница изменилась на другом устройстве.':r.status===401||r.status===403?'Firebase: доступ запрещён. Проверьте учётную запись и правила.':'Firebase: запрос не выполнен ('+r.status+')'),{status:r.status});const data=r.status===204?null:await r.json();return options.headers?.['X-Firebase-ETag']?{data,etag:r.headers.get('ETag')}:data;}
 catch(e){if(e.name==='AbortError')throw Error('Firebase: время ожидания истекло');throw e;}finally{clearTimeout(timeout);}
}
function validateApiKey(apiKey){assert(typeof apiKey==='string'&&/^[A-Za-z0-9_-]{10,150}$/.test(apiKey),'Укажите Web API Key проекта Firebase');}
async function exchangeRefresh(apiKey,refresh,fetcher){
 return request(fetcher,'https://securetoken.googleapis.com/v1/token?key='+encodeURIComponent(apiKey),{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:refresh})});
}
function firebaseSession(apiKey,uid,initial,fetcher){
 let {token,refresh}=initial,expiry=Date.now()+Number(initial.expires||3600)*1000,closed=false,refreshing=null,handler=null;
 async function getToken(force=false){
  assert(!closed,'Войдите в Firebase снова');
  if(!force&&Date.now()<expiry-60000)return token;
  if(!refreshing)refreshing=(async()=>{const a=await exchangeRefresh(apiKey,refresh,fetcher);
    assert(!closed&&a.user_id===uid&&a.id_token&&a.refresh_token,'Firebase: повторите вход');token=a.id_token;refresh=a.refresh_token;expiry=Date.now()+Number(a.expires_in||3600)*1000;
    if(handler)try{if(await handler(refresh)===false)handler=null;}catch{handler=null;}
    assert(!closed,'Войдите в Firebase снова');return token;})().finally(()=>{refreshing=null;});
  return refreshing;
 }
 return {uid,getToken,async rememberRefresh(save){assert(!closed,'Войдите в Firebase снова');const result=await save(refresh);assert(!closed,'Войдите в Firebase снова');if(result!==false)handler=save;return result;},close(){closed=true;token='';refresh='';handler=null;}};
}
export async function firebaseSignIn(apiKey,email,password,fetcher=globalThis.fetch){
 validateApiKey(apiKey);
 assert(typeof email==='string'&&email.includes('@')&&typeof password==='string'&&password.length,'Введите почту и пароль');
 const auth=await request(fetcher,'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(apiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
 assert(auth?.localId&&auth.idToken&&auth.refreshToken,'Firebase: неполный ответ авторизации');
 return firebaseSession(apiKey,auth.localId,{token:auth.idToken,refresh:auth.refreshToken,expires:auth.expiresIn},fetcher);
}
/** Google credential is exchanged by Firebase; never use Google email as UID. */
export async function firebaseGoogleSignIn(apiKey,credential,requestUri,fetcher=globalThis.fetch){
 validateApiKey(apiKey);
 assert(typeof credential==='string'&&credential.length<=8192&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential),'Google: неверный токен');
 const uri=new URL(requestUri);assert(uri.protocol==='https:'&&!uri.username&&!uri.password&&!uri.search&&!uri.hash,'Google: неверный адрес входа');
 const auth=await request(fetcher,'https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key='+encodeURIComponent(apiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestUri:uri.href,postBody:new URLSearchParams({id_token:credential,providerId:'google.com'}).toString(),returnSecureToken:true,autoCreate:false})});
 assert(!auth?.needConfirmation&&!auth?.errorMessage&&!auth?.mfaPendingCredential&&auth?.localId&&auth.idToken&&auth.refreshToken,'Google: войдите в исходный аккаунт или завершите настройку провайдера');
 return firebaseSession(apiKey,auth.localId,{token:auth.idToken,refresh:auth.refreshToken,expires:auth.expiresIn},fetcher);
}
export async function firebaseResume(apiKey,uid,refreshToken,fetcher=globalThis.fetch){
 validateApiKey(apiKey);assert(typeof uid==='string'&&uid&&typeof refreshToken==='string'&&refreshToken,'Сохранённый вход недоступен');
 const auth=await exchangeRefresh(apiKey,refreshToken,fetcher);
 assert(auth?.user_id===uid&&auth.id_token&&auth.refresh_token,'Firebase: сохранённый вход недействителен');
 return firebaseSession(apiKey,uid,{token:auth.id_token,refresh:auth.refresh_token,expires:auth.expires_in},fetcher);
}
export async function resetPortalPassword(apiKey,email){
 assert(email.includes('@'),'Введите почту тренера');
 await request(fetch,'https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key='+encodeURIComponent(apiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestType:'PASSWORD_RESET',email})});
}
// Firebase normalizes empty collections and array keys. Compare only validated
// public content, never client timestamps or raw object order.
export function samePortalContent(a,b){
 const normalize=x=>{const p=readPortal(x);if(!p)return null;const {updatedAt,...content}=p;return content;};
 const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
 if(a!==null&&!readPortal(a)||b!==null&&!readPortal(b))return false;
 return canonical(normalize(a))===canonical(normalize(b));
}
export function firebasePublisher(origin,slug,session,fetcher=globalThis.fetch){
 const url=portalAddress(firebaseOrigin(origin),session.uid,slug);
 async function readVersion(){
  const result=await request(fetcher,url,{headers:{'X-Firebase-ETag':'true'}});
  assert(typeof result.etag==='string'&&result.etag.length>0,'Firebase не вернул ETag. Запись остановлена.');
  assert(result.data===null||readPortal(result.data),'Не удалось проверить существующую публичную страницу.');
  return result;
 }
 async function send(method,body,expected){
  assert(typeof expected==='string'&&expected.length>0,'Сначала получите подтверждённую ревизию страницы');
  const options={method,headers:{'Content-Type':'application/json','If-Match':expected},...(body?{body:JSON.stringify(body)}:{})};
  const attempt=async(force)=>request(fetcher,url+'?auth='+encodeURIComponent(await session.getToken(force)),options);
  // An expired token can recover once without changing the exact ETag or
  // outgoing bytes. A forbidden write is never retried as an auth refresh.
  try{return await attempt(false);}catch(error){if(error.status!==401)throw error;return attempt(true);}
 }
 async function conditional(method,data,expected){
  const body=data?{...data,updatedAt:{'.sv':'timestamp'}}:null;
  try{await send(method,body,expected);}
  catch(error){
   if(error.status!==412)throw error;
   // A lost acknowledgement can result in 412 on retry. Accept only if the
   // server already contains exactly the intended public content.
   const version=await readVersion();
   if(samePortalContent(version.data,data))return version;
   throw error;
  }
  const version=await readVersion();
  if(!samePortalContent(version.data,data))throw Object.assign(Error('Публичная страница изменилась после записи.'),{status:412});
  return version;
 }
 return {
  read(){return request(fetcher,url);},
  readVersion,
  async supportsScheduleCompetition(){
   // An explicit marker on the configured database, separate from the user's
   // publishing role. No token, redirect, or write for this capability probe.
   try{return await request(fetcher,new URL('/publicPortalCapabilities/scheduleCompetition.json',url).href,{redirect:'error'})===true;}
   catch{return false;}
  },
  async supportsLiveCourt(){
   // This leaf is readable only after the reviewed rules are installed.
   // An optional boolean false is the additional operator kill switch.
   try{const flag=await request(fetcher,new URL('/publicPortalCapabilities/liveCourtV1.json',url).href,{redirect:'error'},2500);
    return flag===null||flag===true;
   }catch{return false;}
  },
  async readPublishingGrant(){
   // Read only this signed-in account's grant. Existing servers may forbid
   // even this read; that is unknown, not evidence that the role is absent.
   try{
    const token=await session.getToken();
    const grantUrl=new URL('/publishers/'+encodeURIComponent(session.uid)+'.json',url);
    grantUrl.searchParams.set('auth',token);
    const value=await request(fetcher,grantUrl.href,{redirect:'error'});
    return value===true?'granted':value===false||value===null?'denied':'unknown';
   }catch{return 'unknown';}
  },
  write(data,expected){return conditional('PUT',data,expected);},
  remove(expected){return conditional('DELETE',null,expected);}
 };
}
