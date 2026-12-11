/* Aggregate-only viewer presence, isolated from the published match. */
export const audienceOrigin='https://live.myteachapp.ru'; // Verified production route; blocked off this spectator origin.
export const audiencePath='/api/fan-live/audience/';
export const audienceChoices=Object.freeze(['cheer','fire','heart']);
export const audienceIntervalMs=40_000;
export const audienceLimits=Object.freeze({online:256,votes:1024,observationMs:8*60*60*1000});
export const audienceMatchId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
export const audienceToken=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
export const audienceChoice=v=>audienceChoices.includes(v);
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const keys=(v,a)=>object(v)&&Object.keys(v).length===a.length&&a.every(k=>Object.hasOwn(v,k));
const number=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const integer=(v,min,max)=>Number.isSafeInteger(v)&&number(v,min,max);
export function checkedAudience(raw,id){
 if(!keys(raw,['matchId','phase','online','average','peak','counts','asOf','observedMs','choice'])||raw.matchId!==id||
  !['live','finished'].includes(raw.phase)||!integer(raw.online,0,audienceLimits.online)||!integer(raw.peak,raw.online,audienceLimits.online)||
  !number(raw.average,0,raw.peak)||!integer(raw.observedMs,0,audienceLimits.observationMs)||
  !integer(raw.asOf,1,253402300799999)||!keys(raw.counts,audienceChoices)||
  !audienceChoices.every(k=>integer(raw.counts[k],0,audienceLimits.votes))||
  audienceChoices.reduce((n,k)=>n+raw.counts[k],0)>audienceLimits.votes||
  raw.phase==='finished'&&(raw.online!==0||raw.choice!==null)||!(raw.choice===null||audienceChoice(raw.choice)))throw Error('Некорректная статистика эфира');
 return raw;
}
export function createAudienceClient({origin=audienceOrigin,storage,fetcher=(...args)=>fetch(...args),crypto=globalThis.crypto,locks=globalThis.navigator?.locks}={}){
 let endpoint=null;
 try{const u=new URL(origin);if(u.origin===origin&&u.protocol==='https:'&&!u.port)endpoint=u.origin;}catch{}
 const memory=new Map();
 function identity(matchId){
  // Match-scoped token: no account, browser fingerprint or cross-match ID.
  const key='teachapp:audience:v1:'+matchId;
  let stored;try{stored=storage?.getItem(key);}catch{}
  if(audienceToken(stored))return stored;
  if(memory.has(matchId))return memory.get(matchId);
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  const generated=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  if(memory.size>=16)memory.delete(memory.keys().next().value);
  memory.set(matchId,generated);
  try{
   // Retain at most eight match-scoped values locally.
   const old=JSON.parse(storage?.getItem('teachapp:audience:v1:matches')??'[]');
   const recent=Array.isArray(old)?old.filter(x=>audienceMatchId(x)&&x!=='matches'&&x!==matchId).slice(-7):[];
   if(Array.isArray(old))for(const id of old)if(audienceMatchId(id)&&id!=='matches'&&id!==matchId&&!recent.includes(id))storage?.removeItem('teachapp:audience:v1:'+id);
   storage?.setItem(key,generated);
   storage?.setItem('teachapp:audience:v1:matches',JSON.stringify([...recent,matchId]));
  }catch{}
  return generated;
 }
 async function request(matchId,action,choice){
  if(!endpoint||!audienceMatchId(matchId)||matchId==='matches'||action==='reaction'&&!audienceChoice(choice))throw Error('Статистика эфира не подключена');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
  try{
   const token=action?(locks?.request?await locks.request('teachapp-audience:'+matchId,()=>identity(matchId)):identity(matchId)):null;
   const body=token?{token,...(action==='reaction'?{choice}:{})}:null;
   const response=await fetcher(endpoint+audiencePath+matchId+(action?'/'+action:''),{method:action?'POST':'GET',credentials:'omit',
    cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,
    ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
   if(!response.ok)throw Error('Статистика эфира временно недоступна');
   const reader=response.body?.getReader();if(!reader)throw Error('Статистика эфира недоступна');
   let size=0,text='';const decoder=new TextDecoder('utf-8',{fatal:true});
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048){await reader.cancel();throw Error('Ответ превышает лимит');}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}
   return checkedAudience(JSON.parse(text),matchId);
  }finally{clearTimeout(timer);}
 }
 return Object.freeze({enabled:!!endpoint,get:id=>request(id,null),heartbeat:id=>request(id,'heartbeat'),react:(id,choice)=>request(id,'reaction',choice)});
}
