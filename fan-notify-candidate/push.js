import {config} from './config.js';
const status=document.getElementById('status'),enable=document.getElementById('enable'),disable=document.getElementById('disable'),join=document.getElementById('join');
const tokenKey='teachapp:fan-notify-candidate:device-v1',scope=new URL('./',import.meta.url),worker=new URL('./push-sw.js',import.meta.url),valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const b64=a=>btoa(String.fromCharCode(...a)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
let origin=null,busy=false;
try{const u=new URL(config?.workerOrigin);if(location.protocol==='https:'&&location.origin===config.previewOrigin&&scope.pathname.endsWith('/fan-notify-candidate/')&&[scope.pathname,new URL('index.html',scope).pathname].includes(location.pathname)&&!location.search&&!location.hash&&u.protocol==='https:'&&u.origin===config.workerOrigin&&!u.port)origin=u.origin;}catch{}
function key(create=false){let v=localStorage.getItem(tokenKey);if(!valid(v)&&create){v=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');localStorage.setItem(tokenKey,v);if(localStorage.getItem(tokenKey)!==v)throw Error('Не удалось сохранить разрешение');}return valid(v)?v:null;}
async function request(path,method='GET',body=null,credential=null){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{const res=await fetch(origin+path,{method,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,headers:{...(credential?{Authorization:'Bearer '+credential}:{}),...(body===null?{}:{'Content-Type':'application/json'})},...(body===null?{}:{body:JSON.stringify(body)})});if(!res.ok)throw Error('Сервис недоступен или код неверен');return await res.json();}finally{clearTimeout(timer);}
}
async function registration(create=false){
 const sw=navigator.serviceWorker;if(!sw)throw Error('Service Worker недоступен');let r=await sw.getRegistration(scope.href);
 if(r&&r.scope!==scope.href)r=null;if(!r&&create)r=await sw.register(worker.href,{scope:scope.href});if(!r)return null;
 if(r.scope!==scope.href)throw Error('Неверная область Service Worker');
 for(let i=0;!r.active&&i<50;i++)await new Promise(resolve=>setTimeout(resolve,200));
 if(!r.active)throw Error('Service Worker не готов');return r;
}
function consent(reg,action){
 return new Promise((resolve,reject)=>{const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();reject(Error('Неизвестное состояние локального разрешения'));},5000);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();typeof e.data?.enabled==='boolean'?resolve(e.data.enabled):reject(Error('Неизвестное состояние локального разрешения'));};reg.active.postMessage(action,[channel.port2]);});
}
async function inspect(){
 const credential=key(),r=await registration(),local=r?await consent(r,'status'):false,subscribed=!!(r&&await r.pushManager.getSubscription()),remote=credential?await request('/v1/status','GET',null,credential):{enabled:false};
 status.textContent=remote.enabled&&local&&subscribed?'Подписка действует до '+new Date(remote.expiresAt).toLocaleString():remote.enabled||local||subscribed?'Состояния расходятся. Отключите подписку перед повторным включением.':'Подписка отключена';
}
function run(action){if(busy)return;busy=true;enable.disabled=disable.disabled=true;void action().catch(e=>{status.textContent=e.message+' · проверьте состояние перед повтором.';}).finally(()=>{busy=false;enable.disabled=disable.disabled=false;});}
enable.onclick=()=>run(async()=>{
 if(!valid(join.value.trim()))throw Error('Введите код доступа');const secret=join.value.trim();join.value='';
 // requestPermission is called directly within the user gesture.
 if(!globalThis.Notification)throw Error('Push не поддерживается');const permission=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;if(permission!=='granted')throw Error('Разрешение не выдано');
 const credential=key(true),r=await registration(true),server=await request('/v1/config'),appKey=decode(server.applicationServerKey);if(appKey.length!==65||appKey[0]!==4)throw Error('Неверный ключ сервера');
 if(await r.pushManager.getSubscription())throw Error('Сначала отключите прежнюю подписку');
 let sub;try{sub=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:appKey});const p=sub.getKey('p256dh'),a=sub.getKey('auth');if(!p||!a)throw Error('Не получены ключи браузера');const result=await request('/v1/subscribe','POST',{join:secret,subscription:{endpoint:sub.endpoint,p256dh:b64(new Uint8Array(p)),auth:b64(new Uint8Array(a)),expirationTime:sub.expirationTime}},credential);if(!result.enabled||!await consent(r,'enable'))throw Error('Подписка требует сверки');await inspect();}catch(e){try{await consent(r,'disable');await sub?.unsubscribe();}catch{}throw e;}
});
disable.onclick=()=>run(async()=>{
 const r=await registration(),credential=key();if(r){if(await consent(r,'disable'))throw Error('Разрешение не отключено');const sub=await r.pushManager.getSubscription();if(sub)await sub.unsubscribe();if(await r.pushManager.getSubscription())throw Error('Подписка браузера не отключена');}
 if(credential){const result=await request('/v1/unsubscribe','POST',{},credential);if(result.enabled!==false)throw Error('Серверное состояние не подтверждено');localStorage.removeItem(tokenKey);}await inspect();
});
if(origin&&'serviceWorker' in navigator){enable.disabled=disable.disabled=false;run(inspect);}

if(origin&&config?.calendarEnabled===true){
 const link=document.getElementById('calendar-preview');
 if(link){link.href=origin+'/v1/calendar.ics';link.hidden=false;}
}
