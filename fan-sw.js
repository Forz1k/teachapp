/* Separate viewer shell. Only known immutable-format public assets are cached.
 * Firebase, API calls and HTML for other origins/paths never enter this cache. */
const VERSION = 'v12.9.4';
const scope=new URL(self.registration.scope);
const custom=scope.origin==='https://live.myteachapp.ru'&&scope.pathname==='/';
const enabled=custom||scope.pathname.endsWith('/live/');
const assetsBase=custom?scope:new URL('../',scope);
/* Pages redirects index.html to the canonical directory URL. Cache only the
 * direct HTML response; a redirected response cannot serve a manual nav. */
const shell=scope.href;
const prefix='teachapp-viewer:'+scope.href+':';
const cacheName=prefix+VERSION+':volley26-reference-fidelity-font-route-staff-fx-v7';
const shellFiles=[
 'css/public-volley26-fx-runtime-v7.css',
 'icons/volley26-streak-frame.svg','icons/volley26-mvp-frame.svg','icons/volley26-ace-frame.svg','icons/volley26-attack-frame.svg','icons/volley26-block-frame.svg',
 'css/public-volley26-redesign.css','css/public-volley26-polish-v7.css','css/public-volley26-lineup-v6.css','css/public-volley26-club-v5.css','css/public-volley26-broadcast-v5.css','icons/volley26-v5-speed.svg','icons/volley26-v5-block.svg','icons/volley26-v5-arc.svg','icons/volley26-v5-flame.svg','css/public-matchday.css','css/public-spectator.css','js/public-spectator.js','js/player-publication-client.js','js/public-match-identity.js','js/public-arena-replay.js','icons/brand.svg','icons/spectator-court.webp','icons/match-huddle.webp','icons/match-huddle-mobile.webp','js/public-matchday.js','css/public-portal.css','css/public-match-analytics.css','css/public-match-court.css','css/public-match-scoreboard.css',
 'icons/fan-crest.svg','icons/fan-brand.svg','icons/fan-pwa-192.png','icons/fan-pwa-512.png',
 'js/court-time.js','js/live-commentary-lines.js','js/match-capture.js',
 'js/match-protocol.js','js/match-rules.js','js/media-studio.js',
 'js/motion.js','js/public-archive.js','js/public-archive-tournaments.js','js/public-court-data.js','js/public-fan.js','js/public-fan-card.js',
 'js/public-match-analytics.js','js/public-live-insight.js','js/public-match-court.js','js/public-audience.js','js/public-match-scoreboard.js','js/public-media.js',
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
  // Existing teacher-root clients keep their controller until next navigation.
 })()));
 self.addEventListener('fetch',event=>{
  const request=event.request,u=new URL(request.url);
  if(request.method!=='GET'||u.origin!==scope.origin)return;
  if(request.mode==='navigate'&&(u.pathname===scope.pathname||u.pathname===new URL('index.html',scope).pathname)){
   const supported=[...u.searchParams.keys()].every(k=>['archive','match','fixture'].includes(k));
   if(supported)event.respondWith((async()=>{
    const found=await caches.open(cacheName).then(cache=>cache.match(shell)).catch(()=>null);
    if(found?.ok&&!found.redirected&&/^text\/html(?:;|$)/i.test(found.headers.get('Content-Type')||''))
     return new Response(found.body,{status:found.status,statusText:found.statusText,headers:found.headers});
    return fetch(request);
   })());
   return;
  }
  if(assets.has(u.href))event.respondWith(caches.open(cacheName).then(cache=>cache.match(u.href)).catch(()=>null).then(found=>found||fetch(request)));
 });
}
