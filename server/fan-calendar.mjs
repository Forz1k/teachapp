/* Read-only feed for the isolated spectator rehearsal. No subscription data. */
import {fetchPublication,publicationSource} from './fan-publication.mjs';
import {teamCalendar} from '../js/public-archive.js';
import {readPortal} from '../js/public-portal.js';

export async function candidateCalendar(request,env,{fetcher=fetch,now=Date.now()}={}){
 const u=new URL(request.url),source=publicationSource(env);
 const respond=(status,body=null,type='text/plain;charset=utf-8')=>new Response(body,{status,headers:{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(env.FAN_NOTIFY_MODE!=='candidate'||env.FAN_CALENDAR_MODE!=='candidate'||!source||!env.EDGE_LIMIT||u.pathname!=='/v1/calendar.ics'||u.search)return respond(404);
 if(request.method!=='GET')return respond(405);
 try{
  if(!(await env.EDGE_LIMIT.limit({key:'calendar'}))?.success)return respond(429);
  const data=await fetchPublication(source,fetcher,raw=>{if(raw===null)return null;const p=readPortal(raw);if(!p)throw Error('publication');return p;});
  if(!data)return respond(410);
  if(data.updatedAt>now+60000)return respond(503);
  const ics=teamCalendar(data.team,data.schedule.filter(x=>x.id!==data.match?.scheduledId),{source,now,stamp:data.updatedAt,reminderMinutes:30});
  return respond(200,ics,'text/calendar;charset=utf-8');
 }catch{return respond(503);}
}
