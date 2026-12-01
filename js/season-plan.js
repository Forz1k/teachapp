import * as db from './db.js';
import {uid,todayIso,addDays,inRange} from './model.js';
import {validPeriod} from './health.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const only=(r,keys)=>r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).every(k=>keys.includes(k));
const text=(v,max=200)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const bounded=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
export const phaseKinds={general:'Общая подготовка',technical:'Техническая подготовка',tactical:'Тактическая подготовка',competition:'Соревновательный период',recovery:'Восстановительный период',other:'Другой этап'};
export function validateSeasonPlan(r){
 check(only(r,['id','kind','teamId','name','from','to','phases','revision'])&&r.kind==='seasonPlan'&&text(r.id)&&text(r.teamId)&&text(r.name)&&validPeriod(r.from,r.to)&&!!r.to&&r.to<=addDays(r.from,730)&&bounded(r.revision,1000000),'Проверьте название и сроки сезона (до 731 дня)');
 check(Array.isArray(r.phases)&&r.phases.length>=1&&r.phases.length<=24,'Добавьте 1–24 этапа');
 let end='';
 for(const p of r.phases){
  check(only(p,['name','kind','from','to','goal','sessions','minutes'])&&text(p.name)&&Object.hasOwn(phaseKinds,p.kind)&&validPeriod(p.from,p.to)&&!!p.to&&p.from>=r.from&&p.to<=r.to&&p.from>end&&typeof p.goal==='string'&&p.goal.length<=2000&&bounded(p.sessions,2000)&&bounded(p.minutes,1200000),'Проверьте даты, цели и объём этапов: порядок, отсутствие пересечений, границы сезона');
  end=p.to;
 }
 return r;
}
export async function saveSeasonPlan(input){return writeSeasonPlan(db,input);}
export async function writeSeasonPlan(access,input){
 input=structuredClone(input);
 return access.transaction(['workRecords','coachTeams'],'readwrite',async s=>{
  const old=input.id?await s.workRecords.get(input.id):null,team=await s.coachTeams.get(input.teamId);
  check(team&&(!team.archived||old),'Команда недоступна');
  check(!input.id||old?.kind==='seasonPlan'&&old.teamId===input.teamId&&old.revision===input.revision,'План изменился. Откройте его заново');
  const record=structuredClone({...input,id:input.id||uid('season'),kind:'seasonPlan',revision:old?old.revision+1:0});
  validateSeasonPlan(record);await s.workRecords.put(record);return record;
 });
}
export async function deleteSeasonPlan(id,expectedRevision){return removeSeasonPlan(db,id,expectedRevision);}
export async function removeSeasonPlan(access,id,expectedRevision){
 check(text(id)&&bounded(expectedRevision,1000000),'Требуется исходная версия плана');
 return access.transaction(['workRecords'],'readwrite',async s=>{
  const old=await s.workRecords.get(id);
  check(old?.kind==='seasonPlan'&&old.revision===expectedRevision,'План изменился или удалён. Откройте его заново');
  await s.workRecords.delete(id);
 });
}
export function seasonPlanProgress(plan,trainings,matches,today=todayIso()){
 validateSeasonPlan(plan);
 const days=new Map(),keys=['scheduled','held','unconfirmed','future','recordedMinutes','matches'];
 const zero=()=>Object.fromEntries(keys.map(k=>[k,0]));
 const get=date=>{if(!days.has(date))days.set(date,zero());return days.get(date);};
 for(const t of trainings){if(t.teamId!==plan.teamId)continue;const date=t.date;if(!inRange(date,plan.from,plan.to))continue;
  const row=get(date);row.scheduled++;if(t.held&&date<=today){row.held++;row.recordedMinutes+=t.minutes;}
  if(!t.held&&date<today)row.unconfirmed++;if(date>today||date===today&&!t.held)row.future++;
 }
 for(const m of matches){if(m.teamId!==plan.teamId)continue;const date=m.date;if(date<=today&&inRange(date,plan.from,plan.to))get(date).matches++;}
 const dates=[...days.keys()].sort(),prefix=[zero()];
 for(const d of dates){const prev=prefix.at(-1),row=days.get(d);prefix.push(Object.fromEntries(keys.map(k=>[k,prev[k]+row[k]])));}
 const bound=(date,upper=false)=>{let lo=0,hi=dates.length;while(lo<hi){const mid=(lo+hi)>>>1;if(dates[mid]<date||upper&&dates[mid]===date)lo=mid+1;else hi=mid;}return lo;};
 const range=(from,to)=>{const a=prefix[bound(from)],b=prefix[bound(to,true)];return Object.fromEntries(keys.map(k=>[k,b[k]-a[k]]));};
 const targetProgress=(actual,target)=>({target,actual,remaining:Math.max(0,target-actual),over:Math.max(0,actual-target),percent:target?Math.round(100*actual/target):null});
 const phases=plan.phases.map(p=>{
  const actual=range(p.from,p.to),status=today<p.from?'future':today>p.to?'completed':'active';
  return {...p,...actual,status,sessionProgress:targetProgress(actual.held,p.sessions),minuteProgress:targetProgress(actual.recordedMinutes,p.minutes)};
 });
 const covered=phases.reduce((a,p)=>({held:a.held+p.held,recordedMinutes:a.recordedMinutes+p.recordedMinutes,scheduled:a.scheduled+p.scheduled,matches:a.matches+p.matches}),{held:0,recordedMinutes:0,scheduled:0,matches:0});
 const total=range(plan.from,plan.to);
 // Each target is independent. A recovery phase without a goal cannot
 // make up a deficit in a phase with an explicitly assigned goal.
 const balance=(goal,actual,progress)=>{
  const targeted=phases.filter(p=>p[goal]>0),untargeted=phases.filter(p=>p[goal]===0);
  return {phases:targeted.length,actual:targeted.reduce((n,p)=>n+p[actual],0),untargetedActual:untargeted.reduce((n,p)=>n+p[actual],0),remainingByPhase:targeted.reduce((n,p)=>n+p[progress].remaining,0),overByPhase:targeted.reduce((n,p)=>n+p[progress].over,0)};
 };
 const targetBalance={sessions:balance('sessions','held','sessionProgress'),minutes:balance('minutes','recordedMinutes','minuteProgress')};
 const targets={sessions:phases.reduce((n,p)=>n+p.sessions,0),minutes:phases.reduce((n,p)=>n+p.minutes,0)};
 const gaps=[];let cursor=plan.from;
 for(const phase of phases){if(cursor<phase.from){const to=addDays(phase.from,-1);gaps.push({from:cursor,to,...range(cursor,to)});}cursor=addDays(phase.to,1);}
 if(cursor<=plan.to)gaps.push({from:cursor,to:plan.to,...range(cursor,plan.to)});
 const weeks=[];for(let from=plan.from;from<=plan.to;from=addDays(from,7)){
  const to=addDays(from,6)>plan.to?plan.to:addDays(from,6);
  weeks.push({from,to,...range(from,to)});
 }
 return {total,phases,weeks,gaps,targets,covered,targetBalance,sessionProgress:targetProgress(targetBalance.sessions.actual,targets.sessions),minuteProgress:targetProgress(targetBalance.minutes.actual,targets.minutes)};
}

/** Bounded operational view: past unconfirmed sessions and future scheduled work.
 * Planned minutes are not recorded or prescribed athlete load. */
export function seasonNextActions(plan,trainings,today=todayIso()){
 validateSeasonPlan(plan);
 const horizon=addDays(today,6),within=t=>t.teamId===plan.teamId&&inRange(t.date,plan.from,plan.to);
 const phaseFor=date=>plan.phases.find(p=>inRange(date,p.from,p.to))?.name??null;
 const project=t=>({id:t.id,date:t.date,minutes:t.minutes,phase:phaseFor(t.date)});
 const ordered=trainings.filter(within).slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id)));
 const upcoming=ordered.filter(t=>!t.held&&t.date>=today&&t.date<=horizon).map(project);
 const unconfirmed=ordered.filter(t=>!t.held&&t.date<today).map(project);
 return {today,horizon,upcoming,unconfirmed,plannedMinutes:upcoming.reduce((n,t)=>n+t.minutes,0)};
}
