/* Isolated, invitation-code polling. One code = one immutable ballot.
 * No accounts, names, browser fingerprints, IP addresses or raw codes stored. */
import {pollPublicationSource,readPollPublication,pollEligibility,sameOptions,pollBinding,matchesPoll} from './fan-poll-publication.mjs';
import {validFanChoice} from '../js/public-fan.js';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const token=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
const assert=(ok,status,error)=>{if(!ok)throw Object.assign(Error(error),{status});};
const json=(status,v)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export const limits=Object.freeze({polls:64,ballots:500,days:7});
const code=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
export async function digest(v){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('');}
const choice=validFanChoice;
export function validatePoll(kind,body,now){
 assert(exact(body,['options','closesAt','ballots'])&&Array.isArray(body.options)&&body.options.length>=2&&body.options.length<=({prediction:2,reaction:3,mvp:24}[kind]??0)&&body.options.every(v=>choice(kind,v))&&new Set(body.options).size===body.options.length&&Number.isSafeInteger(body.closesAt)&&body.closesAt>now&&body.closesAt<=now+(kind==='reaction'?3*3600000:limits.days*86400000)&&Number.isInteger(body.ballots)&&body.ballots>=1&&body.ballots<=limits.ballots,400,'poll');
 return body;
}
const key=(kind,match)=>'poll:'+kind+':'+match;
const open=(r,now)=>!r.closed&&now<r.closesAt;
const project=(r,now)=>({options:r.options.slice(),counts:r.counts.slice(),total:r.counts.reduce((a,b)=>a+b,0),closesAt:r.closesAt,open:open(r,now)});
export function pollRead(storage,kind,match,now){
 const r=storage.kv.get(key(kind,match));assert(r,404,'not-found');return project(r,now);
}
export function pollCreate(storage,kind,match,body,hashes,now,binding=null){
 validatePoll(kind,body,now);assert(Array.isArray(hashes)&&hashes.length===body.ballots&&hashes.every(token)&&new Set(hashes).size===hashes.length,500,'codes');
 return storage.transactionSync(()=>{
  const k=key(kind,match),n=storage.kv.get('count')??0;
  assert(!storage.kv.get(k),409,'exists');assert(Number.isInteger(n)&&n>=0&&n<limits.polls,409,'capacity');
  const r={options:body.options.slice(),counts:body.options.map(()=>0),closesAt:body.closesAt,closed:false,remaining:hashes.slice(),...(binding?{binding}:{})};
  storage.kv.put(k,r);storage.kv.put('count',n+1);return project(r,now);
 });
}
export function pollVote(storage,kind,match,value,hash,now){
 assert(choice(kind,value)&&token(hash),400,'ballot');
 return storage.transactionSync(()=>{
  const k=key(kind,match),r=storage.kv.get(k);assert(r,404,'not-found');assert(open(r,now),409,'closed');
  const index=r.options.indexOf(value);assert(index>=0,400,'choice');
  const ballot=r.remaining.indexOf(hash);assert(ballot>=0,409,'invalid-or-used');
  r.remaining.splice(ballot,1);r.counts[index]++;storage.kv.put(k,r);return project(r,now);
 });
}
export function pollClose(storage,kind,match,now){
 return storage.transactionSync(()=>{const k=key(kind,match),r=storage.kv.get(k);assert(r,404,'not-found');r.closed=true;r.remaining=[];storage.kv.put(k,r);return project(r,now);});
}
async function boundedBody(request){
 assert(/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''),415,'content-type');
 const reader=request.body?.getReader();assert(reader,400,'body');let text='',size=0;const decoder=new TextDecoder('utf-8',{fatal:true});
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();assert(false,413,'body');}text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}catch(e){if(e.status)throw e;assert(false,400,'body');}finally{reader.releaseLock();}
}
const route=path=>/^\/v1\/polls\/(prediction|mvp|reaction)\/([A-Za-z0-9_-]{1,100})(?:\/(create|vote|close))?$/.exec(path);
export class FanPolls{
 constructor(ctx,env,fetcher=(...args)=>fetch(...args),clock=Date.now){this.storage=ctx.storage;this.env=env;this.fetcher=fetcher;this.clock=clock;this.sequence=0;this.completed=0;}
 async observe(kind,match){
  const source=pollPublicationSource(this.env??{});assert(source,503,'source-disabled');
  const sourceHash=await digest(source),seq=++this.sequence;let snapshot;
  try{snapshot=await readPollPublication(source,this.fetcher);}catch{this.completed=Math.max(this.completed,seq);assert(false,503,'source-unavailable');}
  const now=this.clock();assert(seq>=this.completed,503,'superseded');this.completed=seq;
  assert(!snapshot||snapshot.updatedAt<=now+60000,503,'source-clock');
  // No await after this point until the caller applies the synchronous poll operation.
  // A temporary LIVE heartbeat gap must pause reactions, not burn unused codes.
  if(kind==='reaction'&&snapshot?.match?.id===match&&['live','break'].includes(snapshot.match.status))assert(now-snapshot.updatedAt<=90000,503,'score-stale');
  const prior=this.storage.kv.get('publication-watermark');
  assert(!prior||prior.source===sourceHash,503,'source-changed');
  assert(!snapshot||!prior||snapshot.updatedAt>=prior.updatedAt,503,'source-regression');
  if(snapshot&&(!prior||snapshot.updatedAt>prior.updatedAt))this.storage.kv.put('publication-watermark',{source:sourceHash,updatedAt:snapshot.updatedAt});
  return {eligible:pollEligibility(snapshot,kind,match,now),sourceHash,now,seq};
 }
 fence(observation){assert(observation.seq===this.completed,503,'superseded');}
 checkedExisting(kind,match,observation){
  this.fence(observation);const s=this.storage,r=s.kv.get(key(kind,match));assert(r,404,'not-found');
  if(!r.closed&&!matchesPoll(r,observation.eligible,observation.sourceHash,observation.now))return pollClose(s,kind,match,observation.now);
  return project(r,observation.now);
 }
 async fetch(request){
  try{const u=new URL(request.url),m=route(u.pathname);assert(m&&!u.search,404,'route');const [,kind,match,action]=m,now=this.clock();
   if(request.method==='GET'&&!action){assert(this.storage.kv.get(key(kind,match)),404,'not-found');return json(200,this.checkedExisting(kind,match,await this.observe(kind,match)));}
   assert(request.method==='POST'&&action,405,'method');const body=await boundedBody(request);
   if(action==='create'){
    validatePoll(kind,body,now);assert(!this.storage.kv.get(key(kind,match)),409,'exists');
    const codes=Array.from({length:body.ballots},code),hashes=await Promise.all(codes.map(digest));
    const o=await this.observe(kind,match);this.fence(o);assert(o.eligible&&sameOptions(body.options,o.eligible.options),409,'publication-ineligible');
    assert(o.eligible.deadline===null||body.closesAt<=o.eligible.deadline,409,'publication-deadline');
    return json(201,{poll:pollCreate(this.storage,kind,match,body,hashes,o.now,pollBinding(o.sourceHash,o.eligible)),codes});
   }
   if(action==='close'){assert(exact(body,[]),400,'body');return json(200,pollClose(this.storage,kind,match,this.clock()));}
   assert(exact(body,['choice','code'])&&token(body.code)&&choice(kind,body.choice),400,'ballot');assert(this.storage.kv.get(key(kind,match)),404,'not-found');
   const hash=await digest(body.code),o=await this.observe(kind,match),state=this.checkedExisting(kind,match,o);assert(state.open,409,'closed');return json(200,pollVote(this.storage,kind,match,body.choice,hash,o.now));
  }catch(e){return json(e.status||503,{error:e.status?e.message:'unavailable'});}
 }
}
function exactOrigin(v){try{const u=new URL(v);return u.protocol==='https:'&&u.origin===v&&!u.port?v:null;}catch{return null;}}
async function authorized(request,hash){
 const v=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];if(!token(v)||!token(hash))return false;
 const a=await digest(v);let diff=0;for(let i=0;i<64;i++)diff|=a.charCodeAt(i)^hash.charCodeAt(i);return diff===0;
}
export default {async fetch(request,env){
 const origin=exactOrigin(env.FAN_POLL_ORIGIN);
 if(env.FAN_POLL_MODE!=='candidate'||!origin||!id(env.FAN_POLL_SCOPE)||!token(env.FAN_POLL_OWNER_HASH)||!pollPublicationSource(env)||!env.POLLS||!env.EDGE_LIMIT)return json(404,{error:'disabled'});
 if(request.headers.get('Origin')!==origin)return json(403,{error:'origin'});
 const cors=response=>{const h=new Headers(response.headers);h.set('Access-Control-Allow-Origin',origin);h.set('Vary','Origin');return new Response(response.body,{status:response.status,headers:h});};
 const u=new URL(request.url),m=route(u.pathname);
 if(!m||u.search)return cors(json(404,{error:'route'}));
 if(request.method==='OPTIONS')return cors(new Response(null,{status:204,headers:{'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Cache-Control':'no-store'}}));
 if(!(request.method==='GET'&&!m[3]||request.method==='POST'&&m[3]))return cors(json(405,{error:'method'}));
 if(['create','close'].includes(m[3])&&!await authorized(request,env.FAN_POLL_OWNER_HASH))return cors(json(401,{error:'owner'}));
 try{
  const rate=await env.EDGE_LIMIT.limit({key:'poll-'+(request.method==='GET'?'read':'write')});if(rate?.success!==true)return cors(json(429,{error:'rate-limit'}));
  const stub=env.POLLS.get(env.POLLS.idFromName(env.FAN_POLL_SCOPE));
  // Never forward Origin, Authorization, cookies or client address to persistent storage.
  const body=request.method==='POST'?await boundedBody(request):null;
  const result=await stub.fetch('https://internal.invalid'+u.pathname,{method:request.method,...(body===null?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});return cors(result);
 }catch(e){return cors(json(e.status||503,{error:e.status?e.message:'unavailable'}));}
}};
