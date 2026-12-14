// TeachApp public domain gateway. No backend or account changes.
function route(host,path,search){
  if(host==="app.myteachapp.ru") return {redirect:"https://forz1k.github.io/teachapp/"};
  if(host==="myteachapp.ru"||host==="www.myteachapp.ru") return {redirect:"https://live.myteachapp.ru/"+(path==="/"||path==="/live/"?search:"")};
  if(host!=="live.myteachapp.ru")return {status:404};
  if(path==="/live"||path==="/live/"||path==="/live/index.html"||path==="/index.html")return {redirect:"https://live.myteachapp.ru/"+search};
  if(path==="/")return {upstream:"/teachapp/live/"};
  if(path==="/admin"||path==="/admin/index.html")return {redirect:"https://live.myteachapp.ru/admin/"};
  if(path==="/admin/")return {upstream:"/teachapp/live/admin/",mime:/^text\/html(?:\s*;|$)/i,admin:true};
  // The viewer is installed at the root of this standalone public host.
  // Never expose the teacher manifest or teacher service worker here.
  if(path==="/fan-sw.js")return {upstream:"/teachapp/fan-sw.js",mime:/^(?:application|text)\/javascript(?:\s*;|$)/i};
  if(path==="/fan-viewer.webmanifest")return {upstream:"/teachapp/fan-viewer.webmanifest",mime:/^application\/manifest\+json(?:\s*;|$)/i};
  if(/^\/(?:js|css|icons|vendor)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(?:js|css|svg|png|jpg|jpeg|webp|ico|woff2?)$/.test(path))return {upstream:"/teachapp"+path};
  if(path==="/favicon.ico")return {upstream:"/teachapp/icons/fan-brand.svg"};
  return {status:404};
}
export default {async fetch(request,env={}){
const u=new URL(request.url);
if(u.origin==='https://live.myteachapp.ru'&&u.pathname.startsWith('/api/player-publication/')){
  if(!env.PLAYER_PUBLICATION)return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
  return env.PLAYER_PUBLICATION.fetch(request);
}
if(request.method!=="GET"&&request.method!=="HEAD") return new Response("Method not allowed",{status:405,headers:{"Allow":"GET, HEAD","Cache-Control":"no-store"}});
const r=route(u.hostname,u.pathname,u.search);
if(r.redirect)return new Response(null,{status:302,headers:{Location:r.redirect,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
if(!r.upstream)return new Response("Not found",{status:r.status||404,headers:{"Cache-Control":"no-store"}});
const h=new Headers();
for(const name of r.admin?["accept"]:["accept","if-none-match","if-modified-since"]) {const v=request.headers.get(name);if(v)h.set(name,v);}
try {
const response=await fetch("https://forz1k.github.io"+r.upstream,{method:request.method,headers:h,redirect:"manual",cf:{cacheTtl:0}});
if(response.status>=300&&response.status<400&&response.status!==304)return new Response("Upstream unavailable",{status:502,headers:{"Cache-Control":"no-store"}});
if(r.mime&&response.ok&&!r.mime.test(response.headers.get("Content-Type")||""))return new Response("Upstream unavailable",{status:502,headers:{"Cache-Control":"no-store"}});
const out=new Headers(response.headers);
for(const name of ["set-cookie","location","content-location","clear-site-data","service-worker-allowed"])out.delete(name);
out.set("X-Content-Type-Options","nosniff");
out.set("Referrer-Policy","no-referrer");
out.set("Cache-Control",r.admin?"private, no-store":"no-cache");
if(r.admin){
  out.set("Content-Security-Policy","frame-ancestors 'none'");
  out.set("X-Frame-Options","DENY");out.set("X-Robots-Tag","noindex, nofollow");
}
out.set("X-TeachApp-Domain","public-gateway-v1");
return new Response(response.body,{status:response.status,headers:out});
}catch{return new Response("TeachApp temporarily unavailable",{status:502,headers:{"Cache-Control":"no-store"}});}
}};
