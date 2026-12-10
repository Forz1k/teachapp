/* Local setup state, separate from a running match and from the public projection. */
import * as db from './db.js';

const schema=1, prefix='match-setup:';
const sides=['ours','theirs'], fields=['left','right'];
const emptyToss=()=>({mode:null,winner:null,choice:null,firstServe:null,ourSide:null});
const opposite=side=>side==='left'?'right':'left';
const assert=(ok,message)=>{if(!ok)throw Error(message);};
export function matchSetupId(teamId,fixtureId){
 assert(typeof teamId==='string'&&teamId.length>0&&teamId.length<=200,'Команда недоступна');
 assert(fixtureId==null||typeof fixtureId==='string'&&fixtureId.length>0&&fixtureId.length<=100,'Встреча недоступна');
 return prefix+JSON.stringify([teamId,fixtureId??null]);
}
const text=(x,max=200)=>typeof x==='string'&&x.length<=max;
const ids=x=>Array.isArray(x)&&x.length<=500&&x.every(y=>text(y));
const wanted=['date','opponent','competition','venue','best','target','decider','scheme','substitutions','subLimit','timeoutLimit','ruleName','winBy','cap','interval','ends','switchAt'];
// Optional metadata preserves schema-1 drafts created before announcements.
export function announcementTime(date,time){
 if(typeof date!=='string'||typeof time!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time))return null;
 const [year,month,day]=date.split('-').map(Number),[hour,minute]=time.split(':').map(Number);
 const d=new Date(year,month-1,day,hour,minute);
 return d.getFullYear()===year&&d.getMonth()===month-1&&d.getDate()===day&&d.getHours()===hour&&d.getMinutes()===minute?d.getTime():null;
}
function validAnnouncement(a){return a===undefined||a&&/^setup_[0-9a-f]{32}$/i.test(a.id)&&typeof a.enabled==='boolean'&&text(a.time,5)&&(!a.time||/^\d{2}:\d{2}$/.test(a.time))&&(a.competition===undefined||text(a.competition,100));}
export const setupToss=emptyToss;
export function validSetupToss(t){
 if(!(t&&[null,'manual','app'].includes(t.mode)&&[null,...sides].includes(t.winner)&&[null,'serve','field'].includes(t.choice)&&[null,...sides].includes(t.firstServe)&&[null,...fields].includes(t.ourSide)))return false;
 if(t.mode===null)return Object.values(t).every(v=>v===null);
 if(t.mode==='manual')return t.winner===null&&t.choice===null;
 if(t.winner===null)return t.choice===null&&t.firstServe===null&&t.ourSide===null;
 if(t.choice===null)return t.firstServe===null&&t.ourSide===null;
 return t.choice!=='serve'||t.firstServe===t.winner;
}
export function readyMatchSetup(t){return validSetupToss(t)&&sides.includes(t.firstServe)&&fields.includes(t.ourSide);}
export function setupTossAction(current,action,{random=globalThis.crypto}={}){
 const t={...current};
 assert(validSetupToss(t),'Некорректный результат жеребьёвки');
 switch(action.type){
  case 'mode':
   assert(['manual','app'].includes(action.mode)&&(!t.winner||action.mode===t.mode),'Жеребьёвка уже состоялась');
   return action.mode===t.mode?t:{...emptyToss(),mode:action.mode};
  case 'draw':
   assert(t.mode==='app','Выберите жеребьёвку в TeachApp');
   return t.winner?t:{...t,winner:sides[random.getRandomValues(new Uint8Array(1))[0]&1]};
  case 'choice':
   assert(t.mode==='app'&&t.winner&&['serve','field'].includes(action.choice),'Сначала проведите жеребьёвку');
   if(t.choice===action.choice)return t;
   return {...t,choice:action.choice,firstServe:action.choice==='serve'?t.winner:null,ourSide:null};
  case 'field':
   assert(fields.includes(action.side)&&(t.mode==='manual'||t.mode==='app'&&t.choice),'Выберите сторону площадки');
   return {...t,ourSide:t.mode==='app'&&t.choice==='field'&&t.winner==='theirs'?opposite(action.side):action.side};
  case 'serve':
   assert(sides.includes(action.side)&&(t.mode==='manual'||t.mode==='app'&&t.choice==='field'),'Выберите кто подаёт первым');
   return {...t,firstServe:action.side};
  default:throw Error('Неизвестный шаг жеребьёвки');
 }
}
function checkDraft(d){
 const colors=d?.colors,logos=d?.logos;
 assert(d?.schema===schema&&d.id===matchSetupId(d.teamId,d.fixtureId)&&Number.isSafeInteger(d.revision)&&d.revision>=0&&Number.isInteger(d.step)&&d.step>=0&&d.step<=4&&(d.step!==4||readyMatchSetup(d.toss))&&
  validAnnouncement(d.announcement)&&d.values&&Object.keys(d.values).length===wanted.length&&wanted.every(k=>Object.hasOwn(d.values,k)&&text(d.values[k],200))&&
  ids(d.checked)&&ids(d.lineup)&&d.lineup.length<=6&&ids(d.awayLineup)&&d.awayLineup.length<=6&&text(d.libero)&&text(d.libero2)&&text(d.awayRaw,6500)&&
  colors&&sides.every(k=>text(colors[k],15))&&logos&&sides.every(k=>logos[k]===null||text(logos[k],120000))&&validSetupToss(d.toss),'Некорректный черновик подготовки матча');
 return d;
}
const tail=new Map();
function ordered(id,op){
 const previous=tail.get(id)||Promise.resolve();
 const next=previous.catch(()=>{}).then(op);
 tail.set(id,next);
 next.then(()=>{if(tail.get(id)===next)tail.delete(id);},()=>{if(tail.get(id)===next)tail.delete(id);});
 return next;
}
export function readMatchSetup(teamId,fixtureId=null){
 const id=matchSetupId(teamId,fixtureId);
 return ordered(id,async()=>{const d=await db.get('meta',id);return d?checkDraft(d):null;});
}
export function writeMatchSetup(teamId,fixtureId,{expected,fields,tossAction}){
 const id=matchSetupId(teamId,fixtureId);
 return ordered(id,()=>db.transaction(['meta'],'readwrite',async({meta})=>{
  const previous=await meta.get(id);
  if(previous)checkDraft(previous);
  assert((previous?.revision??null)===expected,'Черновик изменился в другом окне. Откройте подготовку заново.');
  const toss=tossAction?setupTossAction(previous?.toss??emptyToss(),tossAction):previous?.toss??emptyToss();
  const next=checkDraft({...fields,id,teamId,fixtureId:fixtureId??null,schema,revision:(previous?.revision??0)+1,toss});
  await meta.put(next);return next;
 }));
}
export function clearMatchSetup(teamId,fixtureId,expected){
 const id=matchSetupId(teamId,fixtureId);
 return ordered(id,()=>db.transaction(['meta'],'readwrite',async({meta})=>{
  const previous=await meta.get(id);
  assert((previous?.revision??null)===expected,'Черновик изменился в другом окне. Откройте подготовку заново.');
  assert(!previous?.toss?.winner,'Нельзя сбросить результат после жеребьёвки');
  await meta.delete(id);
 }));
}
// Validated and consumed in the same transaction that inserts the live match.
export async function consumeMatchSetup(meta,d,setup){
 const key=matchSetupId(d.teamId,setup.fixtureId);
 const stored=await meta.get(key);
 assert(stored&&checkDraft(stored).revision===setup.revision&&readyMatchSetup(stored.toss)&&stored.toss.firstServe===d.firstServe&&stored.toss.ourSide===d.ourSide,'Подготовка была изменена. Откройте матч заново.');
 await meta.delete(key);
}
