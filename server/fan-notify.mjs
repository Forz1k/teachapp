/* Candidate-only, one isolated namespace. Generic signals, explicit consent,
 * bounded storage and fan-out. Optional read-only synthetic public source; no TID or viewer identities. */
import {providerConfiguration,sealProviderSubscription,openProviderSubscription} from './platform-provider-state.mjs';
import {deliverProviderPush} from './platform-push-provider.mjs';
import {publicationSource,fetchPublication,publicationCursor,publicationEventId} from './fan-publication.mjs';
import {candidateCalendar} from './fan-calendar.mjs';
const token=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
const assert=(ok,status,error)=>{if(!ok)throw Object.assign(Error(error),{status});};
const json=(status,v)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export const fanNotifyLimits=Object.freeze({devices:24,days:7,announcements:128,perDay:12});
const kinds=['start','reminder','set','result','schedule'];
const validKinds=x=>Array.isArray(x)&&x.length<=kinds.length&&x.every(k=>kinds.includes(k))&&new Set(x).size===x.length;
const enabledKinds=row=>validKinds(row?.kinds)?row.kinds:[];
export async function digestFanToken(v){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('');}
const bearer=r=>r.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
async function matches(v,h){if(!token(v)||!token(h))return false;const a=await digestFanToken(v);let diff=0;for(let i=0;i<64;i++)diff|=a.charCodeAt(i)^h.charCodeAt(i);return diff===0;}
function originOf(v){try{const u=new URL(v);return u.protocol==='https:'&&u.origin===v&&!u.port?v:null;}catch{return null;}}
function scopeConfig(env){
 if(env.FAN_NOTIFY_MODE!=='candidate'||!id(env.FAN_NOTIFY_SCOPE)||!originOf(env.FAN_NOTIFY_ORIGIN)||![env.FAN_NOTIFY_OWNER_HASH,env.FAN_NOTIFY_JOIN_HASH,env.FAN_NOTIFY_STORAGE_KEY].every(token)||new Set([env.FAN_NOTIFY_OWNER_HASH,env.FAN_NOTIFY_JOIN_HASH,env.FAN_NOTIFY_STORAGE_KEY]).size!==3)return null;
 return {scope:env.FAN_NOTIFY_SCOPE,origin:env.FAN_NOTIFY_ORIGIN};
}
async function provider(env){
 return providerConfiguration({TEACHAPP_PLATFORM_STAGE:'candidate',TEACHAPP_PLATFORM_PUSH_ENABLED:'true',TEACHAPP_PLATFORM_PUSH_STORAGE_KEY:env.FAN_NOTIFY_STORAGE_KEY,TEACHAPP_PLATFORM_PUSH_PROVIDERS:env.FAN_NOTIFY_PROVIDERS,TEACHAPP_PLATFORM_PUSH_CONTACT:env.FAN_NOTIFY_CONTACT,TEACHAPP_PLATFORM_VAPID_PRIVATE_JWK:env.FAN_NOTIFY_VAPID_PRIVATE_JWK});
}
async function bodyOf(request){
 assert(/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''),415,'content-type');
 const reader=request.body?.getReader();assert(reader,400,'body');let text='',size=0;const decoder=new TextDecoder('utf-8',{fatal:true});
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();assert(false,413,'body');}text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}catch(e){if(e.status)throw e;assert(false,400,'body');}finally{reader.releaseLock();}
}
const deviceKey=h=>'device:'+h;
const index=s=>s.kv.get('devices')??[];
const active=(r,t)=>!!r&&r.expiresAt>t&&(r.sealed.expiresAt===null||r.sealed.expiresAt>t);
function remove(s,h){s.kv.delete(deviceKey(h));s.kv.put('devices',index(s).filter(v=>v!==h));}
function prune(s,now){for(const h of index(s))if(!active(s.kv.get(deviceKey(h)),now))remove(s,h);}
const same=(a,b)=>a?.sealed?.iv===b?.sealed?.iv&&a?.revision===b?.revision;
function reserve(s,body,now){
 assert(exact(body,['id','kind'])&&id(body.id)&&kinds.includes(body.kind),400,'notice');
  const key=body.kind+':'+body.id,day=new Date(now).toISOString().slice(0,10),state=s.kv.get('announcements')??{keys:[],day,count:0};
  assert(!state.keys.includes(key),409,'already-announced');assert(state.keys.length<fanNotifyLimits.announcements,409,'capacity');
  const count=state.day===day?state.count:0;assert(count<fanNotifyLimits.perDay,429,'daily-limit');
  prune(s,now);const targets=index(s).map(h=>({h,row:s.kv.get(deviceKey(h))})).filter(({row})=>enabledKinds(row).includes(body.kind));s.kv.put('announcements',{keys:[...state.keys,key],day,count:count+1});return targets;
}
export function reserveFanAnnouncement(s,body,now){return s.transactionSync(()=>reserve(s,body,now));}
export class FanNotices{
 constructor(ctx,env,deliver=deliverProviderPush,clock=Date.now,sourceFetcher=(...args)=>fetch(...args)){this.storage=ctx.storage;this.env=env;this.deliver=deliver;this.clock=clock;this.sourceFetcher=sourceFetcher;}
 async fetch(request){
  try{
   const config=scopeConfig(this.env),p=await provider(this.env);assert(config&&p,503,'disabled');
   const u=new URL(request.url),s=this.storage,h=request.headers.get('X-Device-Key'),now=this.clock();
   if(request.method==='GET'&&u.pathname==='/v1/config')return json(200,{applicationServerKey:p.publicKey,days:fanNotifyLimits.days});
   if(request.method==='GET'&&u.pathname==='/v1/status'){
    assert(token(h),401,'device');const row=s.kv.get(deviceKey(h));return json(200,{enabled:active(row,now),expiresAt:active(row,now)?row.expiresAt:null,kinds:active(row,now)?enabledKinds(row):[]});
   }
   assert(request.method==='POST',405,'method');const body=await bodyOf(request);
   if(u.pathname==='/v1/subscribe'){
    assert(token(h)&&exact(body,['subscription','kinds'])&&validKinds(body.kinds)&&body.kinds.length>0,400,'subscription');
    const old=s.kv.get(deviceKey(h)),revision=(old?.revision??0)+1;
    let sealed;try{sealed=await sealProviderSubscription(p,body.subscription,config.scope,h,revision,now);}catch{assert(false,400,'subscription');}
    const expiresAt=Math.min(now+fanNotifyLimits.days*86400000,sealed.expiresAt??Infinity);
    s.transactionSync(()=>{prune(s,now);const current=s.kv.get(deviceKey(h));assert(!old&&!current||same(old,current)||old&&!current&&!active(old,now),409,'revision');assert(current||index(s).length<fanNotifyLimits.devices,409,'capacity');s.kv.put(deviceKey(h),{sealed,revision,expiresAt,kinds:body.kinds});if(!current)s.kv.put('devices',[...index(s),h]);});
    return json(200,{enabled:true,expiresAt,kinds:body.kinds});
   }
   if(u.pathname==='/v1/preferences'){
    assert(token(h)&&exact(body,['kinds'])&&validKinds(body.kinds),400,'preferences');
    const row=s.transactionSync(()=>{const current=s.kv.get(deviceKey(h));assert(active(current,now),409,'inactive');const updated={...current,kinds:body.kinds};s.kv.put(deviceKey(h),updated);return updated;});
    return json(200,{enabled:true,expiresAt:row.expiresAt,kinds:row.kinds});
   }
   if(u.pathname==='/v1/unsubscribe'){
    assert(token(h)&&exact(body,[]),400,'subscription');s.transactionSync(()=>remove(s,h));return json(200,{enabled:false,expiresAt:null});
   }
   if(u.pathname==='/v1/announce'){
    assert(this.env.FAN_NOTIFY_AUTOMATION!=='candidate',409,'automatic-mode');
    return json(200,await this.sendTargets(reserveFanAnnouncement(s,body,now),p,config,now,body.kind));
   }
   if(u.pathname==='/v1/sync'){
    assert(exact(body,[]),400,'body');
    const source=publicationSource(this.env);assert(source,503,'source-disabled');
    return json(200,await this.syncPublication(source,p,config,now));
   }
   return json(404,{error:'route'});
  }catch(e){return json(e.status||503,{error:e.status?e.message:'unavailable'});}
 }
 async sendTargets(targets,p,config,now,kind){
  const s=this.storage,summary={attempted:targets.length,accepted:0,unconfirmed:0,removed:0};
    for(let i=0;i<targets.length;i+=4)await Promise.all(targets.slice(i,i+4).map(async({h,row})=>{
     const current=async()=>{const v=s.kv.get(deviceKey(h));return same(v,row)&&active(v,this.clock())&&enabledKinds(v).includes(kind);};
     let outcome='unknown';
     try{if(await current()){const subscription=await openProviderSubscription(p,row.sealed,config.scope,h,row.revision);const result=await this.deliver({subscription,policy:p.policy,keyPair:p.keyPair,contact:p.contact,kind:'fan-'+kind,noticeExpiresAt:Math.min(now+15*60000,row.expiresAt),sendBefore:now+45000,readClock:this.clock,stillCurrent:current,fetcher:(...args)=>fetch(...args),timeoutMs:5000});outcome=result.outcome;}}catch{}
     if(outcome==='accepted')summary.accepted++;
     else if(outcome==='subscription-gone'){s.transactionSync(()=>{if(same(s.kv.get(deviceKey(h)),row)){remove(s,h);summary.removed++;}});}
     else summary.unconfirmed++;
    }));

  return summary;
 }
 async syncPublication(source,p,config,observedAt){
  const s=this.storage,sourceHash=await digestFanToken(source);
  let snapshot,failed=false;
  try{snapshot=await fetchPublication(source,this.sourceFetcher);}catch{snapshot=null;failed=true;}
  const now=this.clock(),candidate={source:sourceHash,observedAt,snapshot};
  const baseline=s.kv.get('publication'),plan=publicationCursor(baseline,candidate,now);
  const notices=await Promise.all(plan.events.map(async e=>({kind:e.kind,id:await publicationEventId(e)})));
  const reserved=s.transactionSync(()=>{
   const current=s.kv.get('publication');
   if(plan.ignore||JSON.stringify(current)!==JSON.stringify(baseline))return {skipped:true,batches:[],suppressed:0};
   prune(s,now);const batches=[];let suppressed=0;
   for(const body of notices){try{batches.push({kind:body.kind,targets:reserve(s,body,now)});}catch(e){if(![409,429].includes(e.status))throw e;suppressed++;}}
   s.kv.put('publication',plan.cursor);
   return {skipped:false,batches,suppressed};
  });
  const result={state:reserved.skipped?'superseded':failed?'source-unavailable':snapshot?'observed':'unpublished',announcements:reserved.batches.length,suppressed:reserved.suppressed,attempted:0,accepted:0,unconfirmed:0,removed:0};
  for(const {kind,targets} of reserved.batches){const report=await this.sendTargets(targets,p,config,now,kind);for(const k of ['attempted','accepted','unconfirmed','removed'])result[k]+=report[k];}
  return result;
 }
}
const methods={'/v1/config':'GET','/v1/status':'GET','/v1/subscribe':'POST','/v1/preferences':'POST','/v1/unsubscribe':'POST','/v1/announce':'POST','/v1/sync':'POST'};
export default {async fetch(request,env){
 if(new URL(request.url).pathname==='/v1/calendar.ics')return candidateCalendar(request,env);
 const c=scopeConfig(env);if(!c||!env.NOTICES||!env.EDGE_LIMIT)return json(404,{error:'disabled'});
 if(request.headers.get('Origin')!==c.origin)return json(403,{error:'origin'});
 const cors=response=>{const h=new Headers(response.headers);h.set('Access-Control-Allow-Origin',c.origin);h.set('Vary','Origin');return new Response(response.body,{status:response.status,headers:h});};
 try{
  const u=new URL(request.url),method=Object.hasOwn(methods,u.pathname)?methods[u.pathname]:null;assert(method&&!u.search,404,'route');
  if(request.method==='OPTIONS')return cors(new Response(null,{status:204,headers:{'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Cache-Control':'no-store'}}));
  assert(method===request.method,405,'method');
  const limit=await env.EDGE_LIMIT.limit({key:'notice-'+(['/v1/announce','/v1/sync'].includes(u.pathname)?'owner':'viewer')});assert(limit?.success===true,429,'rate-limit');
  const raw=bearer(request);let h=null,body=method==='POST'?await bodyOf(request):null;
  if(['/v1/announce','/v1/sync'].includes(u.pathname))assert(await matches(raw,env.FAN_NOTIFY_OWNER_HASH),401,'owner');
  else if(u.pathname!=='/v1/config'){assert(token(raw),401,'device');h=await digestFanToken(raw);}
  if(u.pathname==='/v1/subscribe'){assert(exact(body,['join','subscription','kinds'])&&await matches(body.join,env.FAN_NOTIFY_JOIN_HASH),403,'join');body={subscription:body.subscription,kinds:body.kinds};}
  const stub=env.NOTICES.get(env.NOTICES.idFromName(c.scope)),headers={...(h?{'X-Device-Key':h}:{}),...(method==='POST'?{'Content-Type':'application/json'}:{})};
  return cors(await stub.fetch('https://internal.invalid'+u.pathname,{method,headers,...(method==='POST'?{body:JSON.stringify(body)}:{})}));
 }catch(e){return cors(json(e.status||503,{error:e.status?e.message:'unavailable'}));}
},async scheduled(_event,env){
 // The checked-in configuration does not schedule this handler.
 const c=scopeConfig(env);if(!c||!publicationSource(env)||!env.NOTICES)return;
 const stub=env.NOTICES.get(env.NOTICES.idFromName(c.scope));
 const result=await stub.fetch('https://internal.invalid/v1/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 if(!result.ok)throw Error('Fan notification sync unavailable');
}};
