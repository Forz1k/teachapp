/* HTTPS acceptance only. Never imported into the production package.
 * The three tested service implementations are unchanged. The source is
 * an isolated synthetic Durable Object, not a Firebase network connection. */
import ai from './teach-ai-model.mjs';
import poll,{FanPolls as Polls,digest} from './fan-poll.mjs';
import notify,{FanNotices as Notices} from './fan-notify.mjs';
export {TeachAiBudget} from './teach-ai-model.mjs';
import {page,client,pushPage,pushClient,pushSW,manifest,icon} from './cloud-preview-assets.mjs';
const source='https://synthetic-demo.firebaseio.com/publicTeams/test/club.json';
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const stub=env=>env.SOURCE.get(env.SOURCE.idFromName('synthetic-only'));
const snapshot=env=>stub(env).fetch('https://internal.invalid/state');
const sourceFetch=env=>async url=>url===source?snapshot(env):json({error:'external-source-forbidden'},403);
export class FanPolls extends Polls{constructor(ctx,env){super(ctx,env,sourceFetch(env));}}
export class FanNotices extends Notices{constructor(ctx,env){super(ctx,env,undefined,Date.now,sourceFetch(env));}}
const positive=n=>({side:'ours',number:n,points:3,attack:3,tip:0,ace:0,block:0});
export function syntheticSnapshot(s){
 const fixture={id:'fixture-'+s.round,opponent:'Тестовая команда Б',startAt:s.startAt},m={id:'match-'+s.round,scheduledId:fixture.id,opponent:fixture.opponent,startedAt:s.startedAt,status:s.stage==='finished'?'finished':'live',set:1,score:{ours:0,theirs:0},setsWon:{ours:0,theirs:0},sets:[],serve:'ours',stats:[positive(2),positive(8)]};
 if(s.stage==='finished'){m.setsWon={ours:2,theirs:0};m.sets=[{ours:25,theirs:20},{ours:25,theirs:19}];}
 return {schema:1,team:'Тестовая команда А',updatedAt:s.updatedAt,schedule:s.stage==='planned'?[fixture]:[],archive:[],...(s.stage==='planned'?{}:{match:m})};
}
export class PreviewSource{
 constructor(ctx){this.storage=ctx.storage;}
 async fetch(request){
  const u=new URL(request.url),now=Date.now(),s=this.storage;
  return s.transactionSync(()=>{
   let state=s.kv.get('state');
   if(!state){state={round:1,stage:'planned',startAt:now+86400000,startedAt:0,updatedAt:now};s.kv.put('state',state);}
   if(request.method==='GET'&&u.pathname==='/state')return json(syntheticSnapshot(state));
   if(request.method!=='POST'||!['/start','/finish','/reset'].includes(u.pathname))return json({error:'route'},404);
   const action=u.pathname.slice(1);
   if(action==='reset'){if(state.round>=12)return json({error:'round-limit'},429);state={round:state.round+1,stage:'planned',startAt:now+86400000,startedAt:0,updatedAt:Math.max(now,state.updatedAt+1)};}
   else if(action==='start'&&state.stage==='planned')state={...state,stage:'live',startedAt:now,updatedAt:Math.max(now,state.updatedAt+1)};
   else if(action==='finish'&&state.stage==='live')state={...state,stage:'finished',updatedAt:Math.max(now,state.updatedAt+1)};
   else return json({error:'transition'},409);
   s.kv.put('state',state);return json(syntheticSnapshot(state));
  });
 }
}
const packet=Object.freeze({schema:1,focus:'summary',source:'manual',sets:[{ours:25,theirs:20}],recorded:0,known:0,ownErrors:{},ownPositive:{},opponentPoints:{},serve:null,receive:null,runs:{ours:0,theirs:0},close:null,substitutions:0,complete:null,training:0});
function req(origin,path,body,credential){
 return new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,...(credential?{Authorization:'Bearer '+credential}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
}
async function owner(request,env){
 const v=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(!valid(v)||!valid(env.PREVIEW_OWNER_HASH))return false;
 const a=await digest(v),b=env.PREVIEW_OWNER_HASH;let diff=0;for(let i=0;i<64;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
}
async function body(request,max=4096){
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))throw Error('type');
 const r=request.body?.getReader();if(!r)throw Error('body');let text='',n=0;const dec=new TextDecoder('utf-8',{fatal:true});
 try{while(true){const {done,value}=await r.read();if(done)break;n+=value.byteLength;if(n>max){await r.cancel();throw Error('size');}text+=dec.decode(value,{stream:true});}return JSON.parse(text+dec.decode());}finally{r.releaseLock();}
}
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===k.slice().sort().join('|');
function asset(content,type){return new Response(content,{headers:{'Content-Type':type,'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});}
const html='text/html; charset=utf-8',js='application/javascript; charset=utf-8';
export default {async fetch(request,env){
 const u=new URL(request.url),o=env.PREVIEW_ORIGIN,expires=Number(env.PREVIEW_EXPIRES_AT);
 if(!o||u.origin!==o||!Number.isSafeInteger(expires)||Date.now()>=expires||env.PREVIEW_MODE!=='synthetic')return json({error:'preview-disabled'},404);
 if(u.search)return json({error:'query'},404);
 if(request.headers.get('Origin')&&request.headers.get('Origin')!==o)return json({error:'origin'},403);
 if(request.method==='GET'){
  const assets={'/':()=>asset(page,html),'/app.js':()=>asset(client,js),'/fan-notify-candidate/':()=>asset(pushPage,html),'/fan-notify-candidate/index.html':()=>asset(pushPage,html),'/fan-notify-candidate/push.js':()=>asset(pushClient,js),'/fan-notify-candidate/push-sw.js':()=>asset(pushSW,js),'/fan-notify-candidate/config.js':()=>asset('export const config='+JSON.stringify({workerOrigin:o,previewOrigin:o})+';',js),'/fan-notify-candidate/manifest.webmanifest':()=>asset(manifest,'application/manifest+json'),'/icon.svg':()=>asset(icon,'image/svg+xml')};
  if(Object.hasOwn(assets,u.pathname))return assets[u.pathname]();
  if(u.pathname==='/healthz')return json({status:'synthetic-preview',version:'9.9.0',revision:env.PREVIEW_SHA,expiresAt:expires,production:false});
 }
 if(request.method==='POST'&&request.headers.get('Origin')!==o)return json({error:'origin'},403);
 // Only the original subscription endpoints are exposed to the existing push client.
 if(['/v1/config','/v1/status','/v1/subscribe','/v1/unsubscribe'].includes(u.pathname)){
  const headers=new Headers(request.headers);headers.set('Origin',o);
  return notify.fetch(new Request(request,{headers}),{...env,EDGE_LIMIT:env.NOTICE_RATE});
 }
 const callPoll=(path,b,key)=>poll.fetch(req(o,path,b,key),{...env,EDGE_LIMIT:env.POLL_RATE});
 const sync=()=>notify.fetch(req(o,'/v1/sync',{},env.NOTICE_OWNER_TOKEN),{...env,EDGE_LIMIT:env.NOTICE_RATE});
 try{
  if(u.pathname==='/api/state'&&request.method==='GET'){
   const raw=await (await snapshot(env)).json(),round=(raw.match?.id||raw.schedule[0]?.id).split('-').at(-1);
   const read=async kind=>{const r=await callPoll('/v1/polls/'+kind+'/'+(kind==='prediction'?'fixture-':'match-')+round);return r.ok?await r.json():null;};
   return json({round,stage:raw.match?.status??'planned',prediction:await read('prediction'),mvp:await read('mvp')});
  }
  if(u.pathname==='/api/vote'&&request.method==='POST'){
   const b=await body(request);
   if(!exact(b,['kind','round','choice','code'])||!['prediction','mvp'].includes(b.kind)||!/^([1-9]|1[0-2])$/.test(b.round)||!valid(b.code))return json({error:'vote'},400);
   return callPoll('/v1/polls/'+b.kind+'/'+(b.kind==='prediction'?'fixture-':'match-')+b.round+'/vote',{code:b.code,choice:b.choice});
  }
  if(u.pathname==='/api/owner'&&request.method==='POST'){
   if(!await owner(request,env))return json({error:'owner'},401);
   const b=await body(request);
   if(!exact(b,['action'])||!['prediction','mvp','start','finish','reset','sync','model'].includes(b.action))return json({error:'action'},400);
   if(b.action==='model')return ai.fetch(req(o,'/v1/review',packet,env.AI_OWNER_TOKEN),env);
   if(b.action==='sync')return sync();
   const raw=await (await snapshot(env)).json(),round=(raw.match?.id||raw.schedule[0]?.id).split('-').at(-1);
   if(b.action==='prediction'||b.action==='mvp'){
    const kind=b.action,opts=kind==='prediction'?['ours','theirs']:[2,8];
    const closesAt=Math.min(Date.now()+3600000,kind==='prediction'?(raw.schedule[0]?.startAt??0):Infinity);
    if(closesAt<=Date.now())return json({error:'publication-ineligible'},409);
    return callPoll('/v1/polls/'+kind+'/'+(kind==='prediction'?'fixture-':'match-')+round+'/create',{options:opts,closesAt,ballots:6},env.POLL_OWNER_TOKEN);
   }
   if(b.action!=='reset'){const baseline=await sync();if(!baseline.ok)return baseline;}
   const next=await stub(env).fetch('https://internal.invalid/'+b.action,{method:'POST'});
   if(!next.ok)return next;
   if(b.action==='reset')return json({stage:'planned',reset:true});
   const result=await sync();return json({stage:b.action==='start'?'live':'finished',noticeStatus:result.status,notice:await result.json()});
  }
  return json({error:'route'},404);
 }catch{return json({error:'preview-unavailable'},503);}
}};
