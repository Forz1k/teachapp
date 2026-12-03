/* Synthetic public source only. Persist a minimal cursor, not score or names. */
import {firebaseOrigin,primaryPortal,readPortal} from '../js/public-portal.js';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const time=v=>Number.isSafeInteger(v)&&v>0&&v<=253402300799999;
export function publicationSource(env){
 try{
  if(env.FAN_NOTIFY_AUTOMATION!=='candidate')return null;
  const u=new URL(env.FAN_NOTIFY_SOURCE_URL);
  if(u.href!==env.FAN_NOTIFY_SOURCE_URL||u.origin===primaryPortal.origin||firebaseOrigin(u.origin)!==u.origin||u.username||u.password||u.search||u.hash||!/^\/publicTeams\/[A-Za-z0-9_-]{1,100}\/[A-Za-z0-9_-]{1,100}\.json$/.test(u.pathname))return null;
  return u.href;
 }catch{return null;}
}
function listed(v){
 if(v==null)return [];
 if(Array.isArray(v)&&v.length<=20&&Array.from(v).every(Boolean))return v;
 if(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length<=20&&Object.keys(v).every(k=>/^(0|[1-9][0-9]?)$/.test(k)))return Object.values(v);
 throw Error('schedule');
}
export function publicationProjection(raw){
 if(raw===null)return null;
 const parsed=readPortal(raw);
 if(!parsed||!time(parsed.updatedAt)||raw.match!=null&&!parsed.match)throw Error('snapshot');
 const input=listed(raw.schedule);
 if(input.length!==parsed.schedule.length||input.some(x=>!id(x?.id)||!time(x.startAt))||new Set(input.map(x=>x.id)).size!==input.length)throw Error('schedule');
 const m=parsed.match;
 if(m&&(!time(m.startedAt)||m.startedAt>parsed.updatedAt+60000))throw Error('match');
 const confirmedSets=m&&!m.sets.some(s=>s.ours===s.theirs)&&m.sets.filter(s=>s.ours>s.theirs).length===m.setsWon.ours&&m.sets.filter(s=>s.ours<s.theirs).length===m.setsWon.theirs;
 if(m?.status==='finished'&&(!m.sets.length||!confirmedSets||m.setsWon.ours===m.setsWon.theirs))throw Error('result');
 return {updatedAt:parsed.updatedAt,match:m?{id:m.id,status:m.status,startedAt:m.startedAt,scheduledId:m.scheduledId??null,setsComplete:confirmedSets?m.sets.length:null}:null,schedule:parsed.schedule.map(x=>({id:x.id,startAt:x.startAt})).sort((a,b)=>a.id.localeCompare(b.id))};
}
export async function fetchPublication(source,fetcher=fetch,project=publicationProjection){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
 try{
  const response=await fetcher(source,{method:'GET',headers:{Accept:'application/json','Cache-Control':'no-cache'},redirect:'manual',signal:controller.signal});
  if(response.status!==200||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type')||''))throw Error('source');
  const reader=response.body?.getReader();if(!reader)throw Error('source body');let bytes=0,text='';const decoder=new TextDecoder('utf-8',{fatal:true});
  try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>262144){await reader.cancel();throw Error('source size');}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}
  return project(JSON.parse(text));
 }finally{clearTimeout(timer);}
}
export function publicationChanges(before,after,now){
 if(!before||!after||after.updatedAt<=before.updatedAt||after.updatedAt>now+60000||now-after.updatedAt>300000)return [];
 const events=[],old=before.match,m=after.match,active=x=>x&&['live','break'].includes(x.status);
 if(active(m)&&m.status==='live'&&now-m.startedAt<=300000&&now-after.updatedAt<=90000&&(!old||old.id!==m.id)&&now>=m.startedAt-60000)events.push({kind:'start',identity:m.id});
 if(active(old)&&m?.id===old.id&&m.status==='finished')events.push({kind:'result',identity:m.id});
 if(active(old)&&m?.id===old.id&&Number.isInteger(old.setsComplete)&&m.setsComplete===old.setsComplete+1)events.push({kind:'set',identity:m.id+':'+m.setsComplete});
 const prior=new Map(before.schedule.map(x=>[x.id,x.startAt])),current=new Map(after.schedule.map(x=>[x.id,x.startAt])),changes=[];
 for(const x of after.schedule)if(x.id!==m?.scheduledId&&x.startAt>now&&prior.get(x.id)!==x.startAt)changes.push(['set',x.id,x.startAt]);
 for(const x of before.schedule)if(x.id!==m?.scheduledId&&x.startAt>now&&!current.has(x.id))changes.push(['remove',x.id,x.startAt]);
 if(changes.length)events.push({kind:'schedule',identity:JSON.stringify(changes)});
 return events;
}
export async function publicationEventId(event){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(event.kind+':'+event.identity));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export function publicationCursor(old,{source,observedAt,snapshot},now){
 if(old&&old.observedAt>=observedAt)return {ignore:true,events:[]};
 const fresh=snapshot&&snapshot.updatedAt<=now+60000;
 if(fresh&&old?.source===source&&old.snapshot&&snapshot.updatedAt<old.snapshot.updatedAt)return {ignore:true,events:[]};
 const continuous=fresh&&old?.source===source&&old.snapshot&&observedAt-old.observedAt<=180000;
 const events=continuous?publicationChanges(old.snapshot,snapshot,now):[];
 if(continuous){
  const prior=new Map(old.snapshot.schedule.map(x=>[x.id,x.startAt]));
  for(const x of snapshot.schedule){
   const remindAt=x.startAt-30*60000;
   if(x.id!==snapshot.match?.scheduledId&&x.id!==old.snapshot.match?.scheduledId&&prior.get(x.id)===x.startAt&&old.observedAt<remindAt&&remindAt<=observedAt&&x.startAt>now)
    events.push({kind:'reminder',identity:x.id+':'+x.startAt});
  }
 }
 return {ignore:false,cursor:{source,observedAt,snapshot:fresh?snapshot:null},events};
}
