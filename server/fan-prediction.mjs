/* Anonymous public predictions, isolated from account sync and invitation-code MVP. */
import {primaryPortal,portalAddress} from '../js/public-portal.js';
import {pollProjection,pollEligibility} from './fan-poll-publication.mjs';
import {fetchPublication} from './fan-publication.mjs';
const primarySource=portalAddress(primaryPortal.origin,primaryPortal.owner,primaryPortal.slug);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const device=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const choice=v=>v==='ours'||v==='theirs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const assert=(ok,status,message)=>{if(!ok)fail(status,message);};
const json=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const error=e=>json(e.status||503,{error:e.status?e.message:'unavailable'});
const minute=60000,cap=40;
const utf=v=>new TextEncoder().encode(v);
const hex=v=>Array.from(new Uint8Array(v),b=>b.toString(16).padStart(2,'0')).join('');
export async function keyed(secret,value){const k=await crypto.subtle.importKey('raw',utf(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',k,utf(value)));}
export function settings(env){
 if(env.PREDICTION_MODE!=='public'||!env.PREDICTIONS||!env.EDGE_LIMIT||!device(env.PREDICTION_HASH_KEY)||!env.TURNSTILE_SECRET||!env.TURNSTILE_SITE_KEY)return null;
 const origin=env.PREDICTION_ORIGIN;
 try{const u=new URL(origin);if(u.origin!==origin||u.protocol!=='https:'||u.port)return null;}catch{return null;}
 const source=env.PREDICTION_SOURCE_URL;
 if(source!==primarySource&&!(env.PREDICTION_TEST==='yes'&&/^https:\/\/[a-z0-9-]+\.firebaseio\.com\/publicTeams\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.json$/.test(source)))return null;
 return {origin,source};
}
async function body(request){
 assert(/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''),415,'content-type');
 const reader=request.body?.getReader();assert(reader,400,'body');let size=0,s='';const d=new TextDecoder('utf-8',{fatal:true});
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();fail(413,'body');}s+=d.decode(value,{stream:true});}return JSON.parse(s+d.decode());}catch(e){if(e.status)throw e;fail(400,'body');}finally{reader.releaseLock();}
}
export async function verifyChallenge(env,token,match,origin,fetcher=fetch){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
 try{
  const r=await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:env.TURNSTILE_SECRET,response:token}),redirect:'error',signal:controller.signal});
  if(!r.ok)fail(503,'challenge-unavailable');const v=await r.json();
  assert(v.success===true&&v.hostname===new URL(origin).hostname&&v.action==='prediction'&&v.cdata===match,403,'challenge');
 }finally{clearTimeout(timer);}
}
const projection=(r,selected,siteKey)=>({counts:r.counts.slice(),total:r.counts[0]+r.counts[1],closesAt:r.closesAt,open:!r.closed,selected:selected??null,siteKey:r.closed?'':siteKey});
function close(s,r){if(!r.closed){r.closed=true;s.kv.put('poll',r);for(const [k] of Array.from(s.kv.list()))if(k.startsWith('v:')||k.startsWith('t:')||k.startsWith('n:'))s.kv.delete(k);}return r;}
export function recordPrediction(s,{match,eligible,updatedAt,now,deviceHash,networkHash,tokenHash,value,siteKey}){
 return s.transactionSync(()=>{
  let r=s.kv.get('poll');
  if(r&&!r.closed&&now>=r.closesAt)r=close(s,r);
  if(r?.closed){assert(value===undefined,409,'closed');return projection(r,null,siteKey);}
  const prior=s.kv.get('watermark')??0;assert(updatedAt===null||updatedAt>=prior,503,'source-regression');
  if(updatedAt!==null)s.kv.put('watermark',updatedAt);
  if(r&&(!eligible||r.closesAt!==eligible.deadline)){r=close(s,r);assert(value===undefined,409,'closed');return projection(r,null,siteKey);}
  assert(eligible,404,'not-found');
  if(!r){r={match,closesAt:eligible.deadline,counts:[0,0],closed:false};s.kv.put('poll',r);}
  const selected=deviceHash?s.kv.get('v:'+deviceHash):undefined;
  if(value===undefined||selected!==undefined)return projection(r,selected,siteKey);
  assert(!s.kv.get('t:'+tokenHash),409,'challenge-used');
  const netKey='n:'+networkHash,old=s.kv.get(netKey),n=old&&now-old.since<10*minute?old:{since:now,count:0};
  assert(n.count<cap,429,'network-limit');
  assert(r.counts[0]+r.counts[1]<10000,429,'capacity');
  // One transaction owns duplicate check, token redemption, network limit, and count.
  s.kv.put('v:'+deviceHash,value);s.kv.put('t:'+tokenHash,true);s.kv.put(netKey,{since:n.since,count:n.count+1});
  r.counts[value==='ours'?0:1]++;s.kv.put('poll',r);
  return projection(r,value,siteKey);
 });
}
export class PublicPredictions{
 constructor(ctx,env,fetcher=fetch,clock=Date.now){this.storage=ctx.storage;this.env=env;this.fetcher=fetcher;this.clock=clock;this.seq=0;this.completed=0;}
 async alarm(){this.storage.transactionSync(()=>{const r=this.storage.kv.get('poll');if(r&&this.clock()>=r.closesAt)close(this.storage,r);});}
 async fetch(request){try{
  const args=await request.json(),{match,value,deviceHash,networkHash,tokenHash}=args,source=settings(this.env)?.source;
  assert(source&&id(match)&&(!deviceHash||device(deviceHash)),400,'internal');
  assert(value===undefined||choice(value)&&device(deviceHash)&&device(networkHash)&&device(tokenHash),400,'internal');
  const existing=this.storage.kv.get('poll'),now=this.clock(),siteKey=this.env.TURNSTILE_SITE_KEY;
  if(existing&&(existing.closed||now>=existing.closesAt)){
   const r=this.storage.transactionSync(()=>close(this.storage,this.storage.kv.get('poll')));
   assert(value===undefined,409,'closed');return json(200,projection(r,null,siteKey));
  }
  const seq=++this.seq;let snapshot;
  try{snapshot=await fetchPublication(source,this.fetcher,pollProjection);}catch{this.completed=Math.max(this.completed,seq);fail(503,'source-unavailable');}
  assert(seq>=this.completed,503,'superseded');this.completed=seq;
  const observed=this.clock();assert(!snapshot||snapshot.updatedAt<=observed+minute,503,'source-clock');
  // Perform irreversible closure outside the error-producing vote transaction.
  const eligible=pollEligibility(snapshot,'prediction',match,observed),r=this.storage.kv.get('poll');
  if(r&&!r.closed&&(!eligible||r.closesAt!==eligible.deadline||observed>=r.closesAt)){
   assert(!snapshot||snapshot.updatedAt>=(this.storage.kv.get('watermark')??0),503,'source-regression');
   const closed=this.storage.transactionSync(()=>close(this.storage,this.storage.kv.get('poll')));
   assert(value===undefined,409,'closed');return json(200,projection(closed,null,siteKey));
  }
  const result=recordPrediction(this.storage,{match,eligible,updatedAt:snapshot?.updatedAt??null,now:observed,deviceHash,networkHash,tokenHash,value,siteKey});
  if(result.open)await this.storage.setAlarm(result.closesAt);
  return json(200,result);
 }catch(e){return error(e);}}
}
export default {async fetch(request,env){try{
 const config=settings(env);assert(config,404,'disabled');
 const url=new URL(request.url),m=/^\/api\/predictions\/([A-Za-z0-9_-]{1,100})$/.exec(url.pathname);
 assert(url.origin===config.origin&&m&&!url.search,404,'route');const match=m[1];
 assert(request.method==='GET'||request.method==='POST',405,'method');
 const header=request.headers.get('X-Prediction-Device')||'';
 assert(!header||device(header),400,'device');
 const ip=request.headers.get('CF-Connecting-IP');assert(ip&&ip.length<=64,503,'network');
 const rateKey=await keyed(env.PREDICTION_HASH_KEY,'edge:'+ip);
 assert((await env.EDGE_LIMIT.limit({key:rateKey+':'+request.method})).success===true,429,'rate-limit');
 const deviceHash=header?await keyed(env.PREDICTION_HASH_KEY,'device:'+match+':'+header):null;
 let args={match,deviceHash};
 if(request.method==='POST'){
  assert(request.headers.get('Origin')===config.origin,403,'origin');assert(deviceHash,400,'device');
  const b=await body(request);assert(b&&Object.keys(b).sort().join(',')==='choice,token'&&choice(b.choice)&&typeof b.token==='string'&&b.token.length>0&&b.token.length<=2048,400,'ballot');
  await verifyChallenge(env,b.token,match,config.origin);
  args={...args,value:b.choice,networkHash:await keyed(env.PREDICTION_HASH_KEY,'network:'+match+':'+ip),tokenHash:await keyed(env.PREDICTION_HASH_KEY,'challenge:'+match+':'+b.token)};
 }
 const stub=env.PREDICTIONS.get(env.PREDICTIONS.idFromName(match));
 return await stub.fetch('https://internal.invalid/prediction',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});
 }catch(e){if(env.PREDICTION_TEST==='yes'&&!e.status)console.error('synthetic prediction:',e.name,e.message);return error(e);}}};
