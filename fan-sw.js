/* Separate viewer shell. Only known immutable-format public assets are cached.
 * Firebase, API calls and HTML for other origins/paths never enter this cache. */
const VERSION = 'v10.7.0';
const scope=new URL(self.registration.scope);
const custom=scope.origin==='https://live.myteachapp.ru'&&scope.pathname==='/';
const enabled=custom||scope.pathname.endsWith('/live/');
const assetsBase=custom?scope:new URL('../',scope);
const shell=custom?scope.href:new URL('index.html',scope).href;
const prefix='teachapp-viewer:'+scope.href+':';
const cacheName=prefix+VERSION;
const shellFiles=[
 'css/public-portal.css','css/public-match-analytics.css','css/public-match-court.css','css/public-match-scoreboard.css',
 'icons/fan-court.png','icons/fan-crest.svg','icons/fan-brand.svg','icons/fan-pwa-192.png','icons/fan-pwa-512.png',
 'js/court-time.js','js/db.js','js/live-commentary-lines.js','js/match-capture.js',
 'js/match-protocol.js','js/match-rules.js','js/media-studio.js','js/model.js',
 'js/motion.js','js/public-archive.js','js/public-court-data.js','js/public-fan.js',
 'js/public-match-analytics.js','js/public-match-court.js','js/public-match-scoreboard.js','js/public-media.js',
 'js/public-portal.js','js/public-prediction.js','js/public-view.js','js/public-viewer-pwa.js',
];
const assets=new Set([...shellFiles.map(p=>new URL(p,assetsBase).href),new URL('fan-viewer.webmanifest',scope).href]);
if(enabled){
 self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  try{
   await cache.addAll([shell,...assets].map(url=>new Request(url,{cache:'reload',redirect:'error'})));
  }catch(error){await caches.delete(cacheName);throw error;}
 })()));
 self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await Promise.all((await caches.keys()).filter(name=>name.startsWith(prefix)&&name!==cacheName).map(name=>caches.delete(name)));
  await self.clients.claim();
 })()));
 self.addEventListener('fetch',event=>{
  const request=event.request,u=new URL(request.url);
  if(request.method!=='GET'||u.origin!==scope.origin)return;
  if(request.mode==='navigate'&&(u.pathname===scope.pathname||u.pathname===new URL('index.html',scope).pathname)){
   const supported=[...u.searchParams.keys()].every(k=>['archive','match','fixture'].includes(k));
   if(supported)event.respondWith(caches.open(cacheName).then(cache=>cache.match(shell)).catch(()=>null).then(found=>found||fetch(request)));
   return;
  }
  if(assets.has(u.href))event.respondWith(caches.open(cacheName).then(cache=>cache.match(u.href)).catch(()=>null).then(found=>found||fetch(request)));
 });
}
