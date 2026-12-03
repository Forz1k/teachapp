/* Candidate only: tightly scoped, fixed copy, independent local consent. */
const scope=new URL(self.registration.scope),target=new URL('index.html',scope),key=new URL('.push-consent',scope).href,cacheName='teachapp-fan-notify-candidate-consent-v2';
const copy={start:'Матч начался.',reminder:'До запланированного матча осталось около 30 минут.',set:'Партия завершена.',result:'Опубликован итог матча.',schedule:'Расписание команды изменилось.'};
const tagPrefix='teachapp-fan-';
const validKinds=x=>Array.isArray(x)&&x.length<=5&&new Set(x).size===x.length&&x.every(k=>Object.hasOwn(copy,k));
const supported=scope.protocol==='https:'&&scope.hostname!=='live.myteachapp.ru'&&scope.pathname.endsWith('/fan-notify-candidate/');
const empty=()=>({enabled:false,kinds:[],expiresAt:null});
const exactPage=url=>{try{const u=new URL(url);return u.origin===scope.origin&&(u.pathname===target.pathname||u.pathname===scope.pathname)&&!u.search&&!u.hash;}catch{return false;}};
async function consent(){try{
 if(!supported)return empty();
 const entry=await (await caches.open(cacheName)).match(key),row=entry&&await entry.json();
 return row&&validKinds(row.kinds)&&Number.isSafeInteger(row.expiresAt)&&row.expiresAt>Date.now()?{enabled:true,kinds:row.kinds,expiresAt:row.expiresAt}:empty();
}catch{return empty();}}
let actions=Promise.resolve();
function ordered(fn){const next=actions.then(fn);actions=next.catch(()=>{});return next;}
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',e=>{
 const port=e.ports?.[0],x=e.data;
 if(!supported||!port||e.source?.type!=='window'||!exactPage(e.source.url)||!x||!['set','disable','status'].includes(x.action))return;
 e.waitUntil(ordered(async()=>{try{
  const cache=await caches.open(cacheName);
  if(x.action==='disable')await cache.delete(key);
  if(x.action==='set'){
   if(!validKinds(x.kinds)||!Number.isSafeInteger(x.expiresAt)||x.expiresAt<=Date.now()||x.expiresAt>Date.now()+7*86400000+60000)throw Error('consent');
   await cache.put(key,new Response(JSON.stringify({kinds:x.kinds,expiresAt:x.expiresAt})));
  }
  const value=await consent();
  if(x.action!=='status')for(const notice of (await self.registration.getNotifications?.())??[])if(notice.tag.startsWith(tagPrefix)&&!value.kinds.includes(notice.tag.slice(tagPrefix.length)))notice.close();
  port.postMessage(value);
 }catch{port.postMessage({error:true});}}));
});
self.addEventListener('push',e=>e.waitUntil(ordered(async()=>{try{
 if(!e.data)return;const raw=e.data.text();if(raw.length>128)return;
 const v=JSON.parse(raw);if(!v||Array.isArray(v)||Object.keys(v).sort().join('|')!=='kind|version'||typeof v.kind!=='string'||!v.kind.startsWith('fan-')||v.version!==1)return;
 const k=v.kind.slice(4);if(!Object.hasOwn(copy,k)||!(await consent()).kinds.includes(k))return;
 await self.registration.showNotification('TeachApp · Матч-центр',{body:copy[k]+' Откройте матч-центр.',tag:tagPrefix+k,renotify:false});
}catch{}})));
self.addEventListener('notificationclick',e=>{
 const tag=e.notification?.tag;if(typeof tag!=='string'||!tag.startsWith(tagPrefix))return;
 e.notification.close();e.waitUntil(ordered(async()=>{
  if(!(await consent()).kinds.includes(tag.slice(tagPrefix.length)))return;
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true}),existing=windows.find(c=>exactPage(c.url));
  if(existing)await existing.focus();else await self.clients.openWindow(target.href);
 }));
});
