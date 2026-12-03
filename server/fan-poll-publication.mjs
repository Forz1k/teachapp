/* Poll eligibility is checked against a fresh server-side read, not the
 * spectator UI or a caller-provided match status. */
import {publicationSource,publicationProjection,fetchPublication} from './fan-publication.mjs';
import {readPortal} from '../js/public-portal.js';
import {publishedMvpCandidates,fanReactions,reactionMatch} from '../js/public-fan.js';
export function pollPublicationSource(env){
 return publicationSource({FAN_NOTIFY_AUTOMATION:env.FAN_POLL_MODE,FAN_NOTIFY_SOURCE_URL:env.FAN_POLL_SOURCE_URL});
}
export function pollProjection(raw){
 const snapshot=publicationProjection(raw);
 if(!snapshot)return null;
 const parsed=readPortal(raw);
 return {...snapshot,match:snapshot.match?{...snapshot.match,candidates:publishedMvpCandidates(parsed.match)}:null};
}
export function readPollPublication(source,fetcher){
 return fetchPublication(source,fetcher,pollProjection);
}
export function pollEligibility(snapshot,kind,id,now){
 if(!snapshot||snapshot.updatedAt>now+60000)return null;
 const match=snapshot.match;
 if(kind==='prediction'){
  if(match&&(match.id===id||match.scheduledId===id))return null;
  const fixture=snapshot.schedule.find(x=>x.id===id);
  if(!fixture||fixture.startAt<=now)return null;
  return {options:['ours','theirs'],startAt:fixture.startAt,deadline:fixture.startAt};
 }
 if(kind==='reaction'&&match?.id===id&&reactionMatch(match)&&now-snapshot.updatedAt<=90000){
  return {options:Object.keys(fanReactions),startAt:match.startedAt,deadline:null};
 }
 if(kind==='mvp'&&match?.id===id&&match.status==='finished'&&match.candidates.length>=2&&match.candidates.length<=24){
  return {options:match.candidates.slice(),startAt:match.startedAt,deadline:null};
 }
 return null;
}
export function sameOptions(a,b){
 return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&a.every(v=>b.includes(v));
}
export function pollBinding(sourceHash,eligible){
 return {source:sourceHash,startAt:eligible.startAt};
}
export function matchesPoll(record,eligible,sourceHash,now){
 return !!eligible&&record.binding?.source===sourceHash&&record.binding.startAt===eligible.startAt&&sameOptions(record.options,eligible.options)&&now<record.closesAt&&(eligible.deadline===null||record.closesAt<=eligible.deadline);
}
