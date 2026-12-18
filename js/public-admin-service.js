import {firebaseSignIn,firebasePublisher} from './firebase-portal.js';
import {MAX_SCHEDULE,primaryPortal,portalAddress,scheduleItem,readPortal,readPreMatch} from './public-portal.js';
import {mediaTarget,mediaProjection,readMediaVersion,writePublicMedia,coachingStaffTarget,readCoachingStaff,readCoachingStaffVersion,writeCoachingStaff} from './public-media.js?editor=12.9.2-1';

export const publicAdminZone='Asia/Yekaterinburg';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const canonical=v=>v&&typeof v==='object'?'{'+Object.keys(v).filter(k=>v[k]!==null).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
const conflict=()=>Object.assign(Error('Публикация изменилась в другой вкладке или в TeachApp. Загрузите текущую версию.'),{status:412});
const staleForm=()=>Error('Сначала загрузите текущую версию редактора.');
const yyyy=new Intl.DateTimeFormat('sv-SE',{timeZone:publicAdminZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const adminDateTime=value=>Number.isFinite(value)?yyyy.format(new Date(value)).replace(' ','T'):'';
export const adminDate=value=>adminDateTime(value).slice(0,10);
export function parseAdminDateTime(value){
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error('Укажите дату и время по Челябинску.');
 const at=Date.parse(value+':00+05:00');
 if(!Number.isFinite(at)||adminDateTime(at)!==value)throw Error('Некорректная дата или время.');
 return at;
}
export function normalizeAdminSchedule(raw){
 const schedule=raw?.schedule??null;
 if(schedule===null)return [];
 if(typeof schedule!=='object')throw Error('Расписание имеет неизвестный формат.');
 const keys=Object.keys(schedule).sort((a,b)=>a-b);
 if(keys.length>MAX_SCHEDULE||keys.some((k,i)=>k!==String(i)))throw Error('Расписание имеет неизвестный формат.');
 const rows=keys.map(k=>schedule[k]);
 if(rows.some(row=>!object(row)||!id(row.id)||typeof row.opponent!=='string'||row.opponent!==row.opponent.trim()||!row.opponent.length||row.opponent.length>100||
  !Number.isSafeInteger(row.startAt)||row.startAt<=0||row.startAt>253402300799999)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Расписание содержит неподдерживаемые записи.');
 return rows;
}
export function nextAdminFixture(rows,match,now=Date.now()){
 return rows.filter(r=>r.id!==match?.scheduledId&&r.startAt>now).slice().sort((a,b)=>a.startAt-b.startAt||a.id.localeCompare(b.id))[0]??null;
}
export function editAdminFixture(rows,{id:chosen,opponent,startAt}){
 const previous=rows.find(row=>row.id===chosen);
 if(chosen&&!previous)throw Error('Этой встречи уже нет.');
 if(!previous&&rows.length>=MAX_SCHEDULE)throw Error('Расписание заполнено (максимум 20 встреч).');
 if(typeof opponent!=='string'||!opponent.trim()||opponent.trim().length>100)throw Error('Проверьте название соперника (до 100 знаков).');
 if(!Number.isSafeInteger(startAt)||startAt<=0||startAt>253402300799999)throw Error('Проверьте дату и время матча.');
 const item={...previous,id:previous?.id??'fixture-'+crypto.randomUUID(),opponent:opponent.trim(),startAt};
 return [...rows.filter(row=>row.id!==item.id),item].sort((a,b)=>a.startAt-b.startAt||a.id.localeCompare(b.id));
}
function validateReplacement(rows){
 if(!Array.isArray(rows)||rows.length>MAX_SCHEDULE||new Set(rows.map(r=>r?.id)).size!==rows.length)throw Error('Некорректное расписание.');
 for(const row of rows)scheduleItem(row);
 return rows;
}
const currentLive=(raw,now)=>['live','break'].includes(raw?.match?.status)||Boolean(readPreMatch(raw?.preMatch)?.expiresAt>now);
export async function connectPublicAdmin({email,password,fetcher=globalThis.fetch,primary=primaryPortal,now=Date.now}={}){
 const session=await firebaseSignIn(primary.apiKey,email,password,fetcher);
 let active=true;
 const close=()=>{active=false;session.close();};
 const ensure=()=>{if(!active)throw Error('Сеанс редактора завершён. Войдите заново.');};
 const guarded=async(url,options)=>{ensure();const response=await fetcher(url,{...options,credentials:'omit',redirect:'error'});ensure();return response;};
 const token=async(force=false)=>{ensure();const t=await session.getToken(force);ensure();return t;};
 try{
  // Require the exact owner UID and its narrowly readable server grant.
  // Never infer owner from email or a local TeachApp session.
  if(session.uid!==primary.owner)throw Error('Этот аккаунт не является владельцем основной зрительской страницы.');
  const portal=portalAddress(primary.origin,primary.owner,primary.slug),media=mediaTarget(portal),staff=coachingStaffTarget(portal);
  const publisher=firebasePublisher(primary.origin,primary.slug,session,guarded);
  if(await publisher.readPublishingGrant()!=='granted')throw Error('Право публикации не подтверждено. В редактор может войти только действующий издатель страницы.');
  async function rawVersion(){
   const current=await publisher.readVersion();
   if(!readPortal(current.data))throw Error('Основная зрительская страница не опубликована.');
   return current;
  }
  const state=new WeakMap();
  function version(current){
   const {data,etag}=current;
   const value=normalizeAdminSchedule(data),snapshot=Object.freeze({value,etag,blocked:currentLive(data,now()),match:data.match??null});
   state.set(snapshot,current);
   return snapshot;
  }
  async function readSchedule(){return version(await rawVersion());}
  async function readMedia(){return readMediaVersion(media,guarded,await token());}
  async function publishMedia(transform,{expected}={}){
   if(typeof transform!=='function'||!expected||typeof expected.etag!=='string')throw staleForm();
   const current=await readMedia();if(current.etag!==expected.etag)throw conflict();
   const next=mediaProjection(transform(structuredClone(current.value)));
   if(canonical(next)===canonical(current.value))return current;
   // Team publication and archive freeze are still rechecked by the existing RTDB rules.
   try{return await writePublicMedia(media,next,await token(),current.etag,guarded);}
   catch(error){if(error.status!==401)throw error;return writePublicMedia(media,next,await token(true),current.etag,guarded);}
  }
  const staffVersions=new WeakMap();
  function rememberStaffVersion(snapshot){
   const scoped=Object.freeze(snapshot);
   staffVersions.set(scoped,snapshot.etag);
   return scoped;
  }
  async function readStaff(){
   // Fail closed until separately approved Firebase rules expose this node.
   return rememberStaffVersion(await readCoachingStaffVersion(staff,await token(),guarded));
  }
  async function publishStaff(transform,{expected}={}){
   if(typeof transform!=='function'||!staffVersions.has(expected))throw staleForm();
   const current=await readStaff();
   if(current.etag!==staffVersions.get(expected))throw conflict();
   const next=readCoachingStaff(transform(structuredClone(current.value)));
   if(canonical(next)===canonical(current.value))return current;
   // Same Firebase owner grant + publication and freeze rules as media.
   // Preserve the fresh CAS even if authentication requires renewal.
   try{return rememberStaffVersion(await writeCoachingStaff(staff,next,await token(),current.etag,guarded));}
   catch(error){
    if(error.status!==401)throw error;
    return rememberStaffVersion(await writeCoachingStaff(staff,next,await token(true),current.etag,guarded));
   }
  }
  async function publishSchedule(transform,{expected}={}){
   if(!state.has(expected)||typeof transform!=='function')throw staleForm();
   const latest=await rawVersion();
   if(latest.etag!==state.get(expected).etag)throw conflict();
   if(currentLive(latest.data,now()))throw Error('Расписание недоступно для редактирования во время LIVE и подготовки к матчу.');
   const rows=normalizeAdminSchedule(latest.data);
   const replacement=validateReplacement(transform(structuredClone(rows)));
   if(canonical(replacement)===canonical(rows))return version(latest);
   // Exact raw sibling nodes and timestamp preserved. Do not send a false
   // LIVE heartbeat and do not round-trip via the lossy viewer projection.
   const desired={...latest.data,schedule:replacement.length?replacement:null};
   const body=JSON.stringify(desired),send=async(force)=>{
    const u=new URL(portal);u.searchParams.set('auth',await token(force));
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
    try{return await guarded(u.href,{method:'PUT',headers:{'Content-Type':'application/json','If-Match':latest.etag},body,signal:controller.signal,cache:'no-store',referrerPolicy:'no-referrer'});}
    finally{clearTimeout(timer);}
   };
   let response=await send(false);if(response.status===401)response=await send(true);
   if(response.status===412)throw conflict();
   if(!response.ok)throw Object.assign(Error(response.status===401||response.status===403?'Firebase отклонил публикацию. Проверьте право владельца.':'Расписание не отправлено. Проверьте сеть.'),{status:response.status});
   const after=await rawVersion();
   if(canonical(normalizeAdminSchedule(after.data))!==canonical(replacement))throw conflict();
   return version(after);
  }
  await rawVersion();ensure();
  return Object.freeze({readSchedule,readMedia,publishMedia,readStaff,publishStaff,publishSchedule,isActive:()=>active,close});
 }catch(error){close();throw error;}
}
