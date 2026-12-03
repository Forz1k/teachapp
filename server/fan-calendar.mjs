/* Read-only calendar for the isolated spectator rehearsal. No subscriber state. */
import {fetchPublication,publicationSource} from './fan-publication.mjs';
import {teamCalendar} from '../js/public-archive.js';
import {readPortal} from '../js/public-portal.js';

const path='/v1/calendar.ics';
const calendarTime=(v)=>Number.isSafeInteger(v)&&v>0&&v<=253402300799999;
const hexDigest=async(value)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
// Invalid publication must not masquerade as an authoritative empty feed.
function calendarProjection(raw){
 if(raw===null)return null;
 const parsed=readPortal(raw);
 if(!parsed||!calendarTime(parsed.updatedAt)||raw.match!=null&&!parsed.match)throw Error('publication');
 const value=raw.schedule;
 const all=value==null?[]:Array.isArray(value)?Array.from(value):typeof value==='object'&&Object.keys(value).every(k=>/^(0|[1-9][0-9]?)$/.test(k))?Object.values(value):null;
 if(!all||all.length>20||all.length!==parsed.schedule.length||parsed.schedule.some(x=>!calendarTime(x.startAt))||new Set(parsed.schedule.map(x=>x.id)).size!==all.length)throw Error('schedule');
 return {team:clean(parsed.team),updatedAt:parsed.updatedAt,scheduledId:parsed.match?.scheduledId,schedule:parsed.schedule.map(x=>({id:x.id,opponent:clean(x.opponent),startAt:x.startAt}))};
}
function clean(name){
 const safe=name.replace(/[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/g,'').trim();
 if(!safe)throw Error('name');return safe;
}
const notModified=(header,tag)=>header?.length<=1024&&header.split(',').some(key=>key.trim()==='*'||key.trim().replace(/^W\//,'')===tag);
export async function candidateCalendar(request,env,{fetcher=fetch,now=Date.now()}={}){
 const u=new URL(request.url),source=publicationSource(env);
 const respond=(status,body=null,type='text/plain;charset=utf-8',headers={})=>new Response(body,{status,headers:{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
 if(env.FAN_NOTIFY_MODE!=='candidate'||env.FAN_CALENDAR_MODE!=='candidate'||!source||!env.EDGE_LIMIT||u.protocol!=='https:'||u.hostname==='live.myteachapp.ru'||u.pathname!==path||u.search)return respond(404);
 if(!['GET','HEAD'].includes(request.method))return respond(405,null,undefined,{Allow:'GET, HEAD'});
 try{
  if(!(await env.EDGE_LIMIT.limit({key:'calendar'}))?.success)return respond(429,null,undefined,{'Retry-After':'60'});
  const data=await fetchPublication(source,fetcher,calendarProjection);
  if(!data)return respond(410);
  if(!calendarTime(now)||data.updatedAt>now+60000)return respond(503,null,undefined,{'Retry-After':'300'});
  const teamKey=await hexDigest(source);
  const items=await Promise.all(data.schedule.filter(x=>x.id!==data.scheduledId&&x.startAt>now).map(async x=>({...x,id:await hexDigest(teamKey+':'+x.id)})));
  items.sort((a,b)=>a.startAt-b.startAt||(a.id<b.id?-1:a.id>b.id?1:0));
  const ics=teamCalendar(data.team,items,{source:'https://calendar.teachapp.invalid/publicTeams/calendar/'+teamKey+'.json',now,stamp:data.updatedAt,reminderMinutes:30});
  const tag='"'+await hexDigest(ics)+'"',headers={ETag:tag};
  const type='text/calendar;charset=utf-8';
  if(notModified(request.headers.get('If-None-Match'),tag))return respond(304,null,type,headers);
  return respond(200,request.method==='HEAD'?null:ics,type,headers);
 }catch{return respond(503,null,undefined,{'Retry-After':'300'});}
}
