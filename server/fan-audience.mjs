/*
 * Aggregate spectator service. Firebase is only read at one verified public
 * team URL. A random match-scoped token is hashed before storage; no IP,
 * account, roster, event, or score is retained. The audience is browser
 * profiles recently seen in the foreground, not verified people.
 */
import {fetchPublication,publicationProjection,publicationSource} from './fan-publication.mjs';
import {portalAddress,primaryPortal,readPortal} from '../js/public-portal.js';
import {audienceChoices,audienceLimits,audienceMatchId,audienceToken,audienceChoice} from '../js/public-audience.js';

const primaryAudienceSource=portalAddress(primaryPortal.origin,primaryPortal.owner,primaryPortal.slug);
const audienceTiming=Object.freeze({leaseMs:80_000,sourceCacheMs:10_000,sourceFreshMs:90_000,summaryMs:30*86400000,clockSkewMs:60_000});
const LIVE_HOST='https://live.myteachapp.ru',LIVE_ORIGINS=new Set([LIVE_HOST,'https://app.myteachapp.ru','https://forz1k.github.io']);
const allKeys=(v,a)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===a.length&&a.every(k=>Object.hasOwn(v,k));
const demand=(ok,status,error)=>{if(!ok)throw Object.assign(Error(error),{status});};
const json=(status,v)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const reply=e=>json(e.status||503,{error:e.status?e.message:'unavailable'});
const route=u=>!u.search&&/^\/api\/fan-live\/audience\/([A-Za-z0-9_-]{1,100})(?:\/(heartbeat|reaction))?$/.exec(u.pathname);
const live=m=>m&&['live','break'].includes(m.status);
const newCounts=()=>Object.fromEntries(audienceChoices.map(key=>[key,0]));
const activeKey='audience:active',archiveKey='audience:archive',watermarkKey='audience:source';
const archiveLimit=64;
function exactOrigin(v){try{const u=new URL(v);return u.protocol==='https:'&&u.origin===v&&!u.port?v:null;}catch{return null;}}
function validId(id){return audienceMatchId(id)&&id!=='matches';}
function sourceFor(env){
 if(env.AUDIENCE_MODE==='live')return env.AUDIENCE_SOURCE_URL===primaryAudienceSource?primaryAudienceSource:null;
 if(env.AUDIENCE_MODE==='candidate')return publicationSource({FAN_NOTIFY_AUTOMATION:'candidate',FAN_NOTIFY_SOURCE_URL:env.AUDIENCE_SOURCE_URL});
 return null;
}
function corsOrigins(env){
 const configured=String(env.AUDIENCE_ORIGINS??'').split(',');
 return configured.length===new Set(configured).size&&configured.length<=(env.AUDIENCE_MODE==='live'?3:2)&&configured.every(v=>exactOrigin(v)&&(env.AUDIENCE_MODE==='live'?LIVE_ORIGINS.has(v):!LIVE_ORIGINS.has(v)))?new Set(configured):new Set();
}
function projection(raw){
 const snapshot=publicationProjection(raw);
 if(!snapshot)return null;
 const parsed=readPortal(raw);
 return {...snapshot,archive:parsed.archive.map(r=>({id:r.id,startedAt:r.startedAt})).filter(r=>validId(r.id))};
}
function confirmedFinal(snapshot,record){
 return !!snapshot&&((snapshot.match?.id===record.matchId&&snapshot.match.startedAt===record.startedAt&&snapshot.match.status==='finished')||
  snapshot.archive.some(r=>r.id===record.matchId&&r.startedAt===record.startedAt));
}
function fresh(snapshot,now){
 return snapshot&&snapshot.updatedAt<=now+audienceTiming.clockSkewMs&&now-snapshot.updatedAt<=audienceTiming.sourceFreshMs;
}
const encode=s=>new TextEncoder().encode(s);
async function digest(s){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
}
async function boundedBody(request){
 demand(/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''),415,'content-type');
 const reader=request.body?.getReader();demand(reader,400,'body');
 let text='',bytes=0;const decoder=new TextDecoder('utf-8',{fatal:true});
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>256){await reader.cancel();demand(false,413,'body');}text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}
 catch(e){if(e.status)throw e;demand(false,400,'body');}finally{reader.releaseLock();}
}
function validBody(body,action){
 demand(allKeys(body,action==='reaction'?['token','choice']:['token'])&&audienceToken(body.token)&&(action!=='reaction'||audienceChoice(body.choice)),400,'body');
 return body;
}
function newRecord(match,now){return {matchId:match.id,startedAt:match.startedAt,from:now,at:now,peak:0,viewerMs:0,leases:{},choices:{},counts:newCounts()};}
/* Exact integration of lease expiry rather than averaging irregular samples.
 * Ended sessions are not available after the lease window. */
function advanceAudience(record,now){
 const end=Math.min(Math.max(record.at,now),record.from+audienceLimits.observationMs);
 for(const [key,expiry] of Object.entries(record.leases)){
  record.viewerMs+=Math.max(0,Math.min(end,expiry)-record.at);
  if(expiry<=end)delete record.leases[key];
 }
 record.at=end;
 return record;
}
function visible(record,phase='live',hash=null){
 const observedMs=record.at-record.from,online=phase==='live'?Object.keys(record.leases).length:0;
 return {matchId:record.matchId,phase,online,average:observedMs?Math.round(record.viewerMs/observedMs*10)/10:online,peak:record.peak,
  counts:{...record.counts},asOf:record.at,observedMs,choice:phase==='live'&&hash?record.choices[hash]??null:null};
}
function tally(record,action,hash,choice,now){
 if(action==='heartbeat'){
  demand(record.leases[hash]||Object.keys(record.leases).length<audienceLimits.online,429,'capacity');
  record.leases[hash]=now+audienceTiming.leaseMs;
  record.peak=Math.max(record.peak,Object.keys(record.leases).length);
 }else{
  const prior=record.choices[hash];if(prior===choice)return;
  demand(prior||Object.keys(record.choices).length<audienceLimits.votes,429,'capacity');
  if(prior)record.counts[prior]--;
  record.choices[hash]=choice;record.counts[choice]++;
 }
}
export class FanAudience{
 constructor(ctx,env,fetcher=(...args)=>fetch(...args),clock=Date.now){this.storage=ctx.storage;this.env=env;this.fetcher=fetcher;this.clock=clock;this.observed=null;this.pending=null;}
 async observe(){
  const source=sourceFor(this.env);demand(source,503,'source-disabled');
  const now=this.clock();if(this.observed&&now-this.observed.at<audienceTiming.sourceCacheMs)return this.observed.snapshot;
  if(!this.pending){
   this.pending=(async()=>{
    const snapshot=await fetchPublication(source,this.fetcher,projection),at=this.clock();
    demand(!snapshot||snapshot.updatedAt<=at+audienceTiming.clockSkewMs,503,'source-clock');
    const old=this.storage.kv.get(watermarkKey);
    demand(!old||old.source===source,503,'source-changed');
    demand(!snapshot||!old||snapshot.updatedAt>=old.updatedAt,503,'source-regression');
    if(snapshot&&(!old||snapshot.updatedAt>old.updatedAt))this.storage.kv.put(watermarkKey,{source,updatedAt:snapshot.updatedAt});
    this.observed={at,snapshot};return snapshot;
   })();
   this.pending.finally(()=>{this.pending=null;}).catch(()=>{});
  }
  return this.pending;
 }
 rotate(snapshot,now){
  const storage=this.storage,record=storage.kv.get(activeKey);
  const prior=storage.kv.get(archiveKey)??[];
  let archive=prior.filter(x=>now-x.state.asOf<=audienceTiming.summaryMs);
  if(record){
   if(confirmedFinal(snapshot,record)){
    advanceAudience(record,Math.min(snapshot.updatedAt,now)); // freeze to credible publication time
    archive=[{startedAt:record.startedAt,state:visible(record,'finished')},...archive.filter(x=>x.state.matchId!==record.matchId)].slice(0,archiveLimit);
    storage.kv.delete(activeKey);
   }else if(!snapshot||snapshot.match?.id!==record.matchId||snapshot.match.startedAt!==record.startedAt||now-record.from>=audienceLimits.observationMs){
    // No false result for a withdrawn or superseded publication.
    storage.kv.delete(activeKey);
   }
  }
  if(archive.length!==prior.length||archive.some((v,i)=>v!==prior[i]))storage.kv.put(archiveKey,archive);
  return archive;
 }
 async alarm(){
  const now=this.clock();let snapshot;
  try{snapshot=await this.observe();}catch{
   const current=this.storage.kv.get(activeKey);
   if(current){advanceAudience(current,now);if(now-current.from>=audienceLimits.observationMs)this.storage.kv.delete(activeKey);else this.storage.kv.put(activeKey,current);}
   await this.plan(now);return;
  }
  this.storage.transactionSync(()=>{
   this.rotate(snapshot,now);
   const record=this.storage.kv.get(activeKey);
   if(record){advanceAudience(record,now);this.storage.kv.put(activeKey,record);}
  });
  await this.plan(now);
 }
 async plan(now){
  const next=await this.storage.getAlarm();
  if(next!==null&&next>now)return;
  const hasActive=this.storage.kv.get(activeKey),archive=this.storage.kv.get(archiveKey)??[];
  const target=hasActive?now+audienceTiming.leaseMs:archive.length?Math.min(...archive.map(x=>x.state.asOf+audienceTiming.summaryMs))+1:null;
  if(target!==null)await this.storage.setAlarm(Math.max(now+1000,target));
 }
 async fetch(request){
  try{
   const m=route(new URL(request.url));demand(m&&validId(m[1]),404,'route');const [,id,action]=m;
   demand(request.method===(action?'POST':'GET'),405,'method');
   const body=action?validBody(await boundedBody(request),action):null;
   const hash=body?await digest(id+':'+body.token):null;
   const snapshot=await this.observe(),now=this.clock();
   const result=this.storage.transactionSync(()=>{
    const archive=this.rotate(snapshot,now);
    const match=snapshot?.match;
    if(match?.id!==id||!live(match)){
     // Suppress previously stored metrics if the public final was withdrawn.
     const finished=archive.find(x=>x.state.matchId===id&&confirmedFinal(snapshot,{matchId:id,startedAt:x.startedAt}));
     demand(finished,404,'not-found');demand(!action,409,'finished');return finished.state;
    }
    demand(fresh(snapshot,now)&&now-match.startedAt<audienceLimits.observationMs,503,'score-stale');
    let record=this.storage.kv.get(activeKey);
    if(!record){
     if(!action)return visible(newRecord(match,now));
     record=newRecord(match,now);
    }
    advanceAudience(record,now);
    if(action){tally(record,action,hash,body.choice,now);this.storage.kv.put(activeKey,record);}
    return visible(record,'live',hash);
   });
   if(action||result.phase==='finished')await this.plan(now);
   return json(200,result);
  }catch(e){return reply(e);}
 }
}
export default {async fetch(request,env){
 if(!sourceFor(env)||!env.AUDIENCE||!env.EDGE_LIMIT)return json(404,{error:'disabled'});
 const url=new URL(request.url),configured=corsOrigins(env),sentOrigin=request.headers.get('Origin');
 if(env.AUDIENCE_MODE==='live'&&url.origin!==LIVE_HOST)return json(403,{error:'host'});
 const origin=sentOrigin??(request.method==='GET'&&request.headers.get('Sec-Fetch-Site')==='same-origin'?url.origin:null);
 if(!configured.has(origin))return json(403,{error:'origin'});
 const cors=response=>{
  const headers=new Headers(response.headers);headers.set('Access-Control-Allow-Origin',origin);headers.set('Vary','Origin');
  return new Response(response.body,{status:response.status,headers});
 };
 try{
  const m=route(url);demand(m&&validId(m[1]),404,'route');
  demand(env.AUDIENCE_MODE!=='live'||origin===LIVE_HOST||!m[2],403,'read-only-coach-origin');
  if(request.method==='OPTIONS')return cors(new Response(null,{status:204,headers:{'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Cache-Control':'no-store'}}));
  demand(request.method===(m[2]?'POST':'GET'),405,'method');
  // IP is used only as a transient edge rate key and never passed to storage.
  // CORS is not authentication; caps and expiry limit anonymous abuse.
  const address=request.headers.get('CF-Connecting-IP')??'unknown',kind=m[2]??'read';
  const clientKey=await digest('audience:'+Math.floor(Date.now()/86400000)+':'+address);
  const gate=await env.EDGE_LIMIT.limit({key:kind+':'+clientKey});demand(gate?.success===true,429,'rate-limit');
  const body=m[2]?validBody(await boundedBody(request),m[2]):null;
  const stub=env.AUDIENCE.get(env.AUDIENCE.idFromName('configured-team-v1'));
  return cors(await stub.fetch('https://internal.invalid'+url.pathname,{method:request.method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})}));
 }catch(e){return cors(reply(e));}
}};
