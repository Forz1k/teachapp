/* Read-only spectator LIVE enhancements: validated scoreboard, no private data. */
import {liveFeedback} from './public-portal.js';

const sides=['ours','theirs'];
const other=side=>side==='ours'?'theirs':'ours';
const bounded=n=>Number.isInteger(n)&&n>=0&&n<=9999;
const validBoard=m=>m&&typeof m.id==='string'&&m.id.length>0&&Number.isInteger(m.set)&&m.set>0&&m.set<=5&&sides.every(k=>bounded(m.score?.[k]));
const scoreKey=s=>s.ours+':'+s.theirs;
const tally=s=>s.ours+s.theirs;
const maxRallies=8,minRallies=6;

function readRally(raw,set){
 if(raw?.set!==set||!sides.includes(raw.side)||typeof raw.score!=='string'||!/^\d{1,4}:\d{1,4}$/.test(raw.score))return null;
 const [ours,theirs]=raw.score.split(':').map(Number),score={ours,theirs};
 if(score[raw.side]<1)return null;
 return {side:raw.side,score};
}

/** Walk backwards from the confirmed score. Stop immediately at a missing,
 * duplicate, contradictory or cross-set rally; do not filter past a gap. */
export function publicMomentum(match,{fresh=false}={}){
 if(!fresh||!validBoard(match)||match.status!=='live'||!Array.isArray(match.events))return null;
 const suffix=[];
 let score=match.score;
 for(let i=match.events.length-1;i>=0&&suffix.length<maxRallies;i--){
  const row=readRally(match.events[i],match.set);
  if(!row||scoreKey(row.score)!==scoreKey(score))break;
  suffix.push(row);
  score={...score,[row.side]:score[row.side]-1};
  if(tally(score)===0)break;
 }
 if(suffix.length<minRallies)return null;
 const points={ours:0,theirs:0},weight={ours:0,theirs:0},streak={side:suffix[0].side,length:0};
 for(const [i,row] of suffix.entries()){
  points[row.side]++;
  weight[row.side]+=suffix.length-i;
  if(i===streak.length&&row.side===streak.side)streak.length++;
 }
 const ours=Math.round(weight.ours*100/tally(weight));
 return {
  total:suffix.length,points,weight,share:{ours,theirs:100-ours},
  trend:weight.ours===weight.theirs?null:weight.ours>weight.theirs?'ours':'theirs',
  from:score,to:{...match.score},
  marginShift:(match.score.ours-match.score.theirs)-(score.ours-score.theirs),streak
 };
}

const make=(document,tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
const signed=n=>n>0?'+'+n:String(n).replace('-','−');
export function publicMomentumPanel(document,match,team,{fresh=false,rehearsal=false}={}){
 if(!fresh||match?.status!=='live')return null;
 const names={ours:team,theirs:match.opponent},value=publicMomentum(match,{fresh});
 const panel=make(document,'section');
 panel.className='card fan-momentum';
 panel.append(make(document,'h2','Игровая инициатива'));
 if(rehearsal)panel.append(make(document,'p','Тестовый матч'));
 if(!value){
  panel.append(make(document,'p','Недостаточно данных: нужны минимум 6 последовательных опубликованных розыгрышей текущей партии.'));
  return panel;
 }
 const heading=make(document,'p',value.trend?'Преимущество на этом отрезке: '+names[value.trend]:'Равный отрезок по инициативе');
 const balance=make(document,'p',names.ours+' '+value.share.ours+'% · '+names.theirs+' '+value.share.theirs+'%');
 const reason=make(document,'p','Последние '+value.total+' розыгрышей: '+value.points.ours+':'+value.points.theirs+' по очкам. Счёт '+scoreKey(value.from)+' → '+scoreKey(value.to)+'; изменение разницы «наши минус соперник»: '+signed(value.marginShift)+'.');
 const streak=value.streak.length>=2?make(document,'p',names[value.streak.side]+' · очков подряд: '+value.streak.length):null;
 const details=make(document,'details');
 details.append(make(document,'summary','Как считается инициатива'),make(document,'p','Каждое очко в отрезке получает вес: самое раннее — 1, самое свежее — '+value.total+'. Инициатива — доля этой суммы. Это не вероятность победы.'));
 panel.append(heading,balance,reason);if(streak)panel.append(streak);panel.append(details);
 return panel;
}

export const beginnerTerms=Object.freeze([
 ['Эйс','Очко с подачи: мяч упал в площадку соперника или соперник не смог его принять.'],
 ['Скидка','Мягкое направление мяча в свободное место вместо сильного удара.'],
 ['Блок','Действие у сетки, которым игроки перекрывают атаку соперника.'],
 ['Либеро','Игрок обороны, который помогает на приёме и в защите; на площадке его обычно отличает форма другого цвета.'],
 ['Тайм-аут','Пауза по просьбе команды. Она не прибавляет очков.'],
 ['Матчбол','Ситуация, когда победа в следующем розыгрыше сразу приносит команде победу в матче.']
].map(row=>Object.freeze(row)));

export function publicBeginnerPanel(document){
 const panel=make(document,'details');
 panel.className='card fan-live-glossary';
 const list=make(document,'dl');
 for(const [term,definition] of beginnerTerms)list.append(make(document,'dt',term),make(document,'dd',definition));
 panel.append(make(document,'summary','Режим новичка · словарь волейбола'),list);
 return panel;
}

/** One instance per viewer entry. Both enabling speech and changes to volume are
 * local to the current session. A full snapshot is always a silent baseline. */
export function createPublicLiveVoice({document,window,synthesis=window?.speechSynthesis,Utterance=window?.SpeechSynthesisUtterance}={}){
 const supported=typeof synthesis?.speak==='function'&&typeof Utterance==='function';
 let enabled=false,volume=.65,previous=null,active=null;
 const monotonic=new Map();
 function stop(){
  if(!active)return;
  active=null;
  try{synthesis.cancel();}catch{}
 }
 function remember(match){
  const key=match.id;
  const seen=monotonic.get(key);
  const old=seen?.set===match.set?seen.total:seen?.set>match.set?Infinity:-1;
  if(match.set>(seen?.set??0)||match.set===seen?.set&&tally(match.score)>seen.total){
   monotonic.delete(key);monotonic.set(key,{set:match.set,total:tally(match.score)});
   if(monotonic.size>12)monotonic.delete(monotonic.keys().next().value);
  }
  return old;
 }
 function update({match,team,fresh=false,incremental=false}={}){
  if(!fresh||!validBoard(match)){previous=null;stop();return false;}
  const prior=previous;
  previous=match;
  const old=remember(match);
  if(!enabled||volume===0)return false;
  if(!incremental||!prior||prior.id!==match.id||prior.set!==match.set){stop();return false;}
  if(tally(match.score)<=old)return false;
  const feedback=liveFeedback(prior,match,team);
  if(!feedback)return false;
  // Do not queue stale commentary behind older speech, or cut off a clip
  // from a different feature using the browser's global speech queue.
  if(!active&&synthesis.speaking)return false;
  stop();
  try{
   const spoken=feedback.score.split(':').join(' — ');
   const utterance=new Utterance(feedback.headline+'. '+feedback.detail+'. Счёт '+spoken+'.');
   utterance.lang='ru-RU';utterance.volume=volume;
   const done=()=>{if(active===utterance)active=null;};
   utterance.onend=utterance.onerror=done;
   active=utterance;
   synthesis.speak(utterance);
   return true;
  }catch{active=null;return false;}
 }
 const panel=document?make(document,'section'):null;
 if(panel){
  panel.className='card fan-live-audio';
  panel.append(make(document,'h2','Аудиокомментарий'));
  if(!supported)panel.append(make(document,'p','Голосовое озвучивание недоступно в этом браузере.'));
  else{
   const toggle=make(document,'button','Включить озвучивание');
   toggle.type='button';toggle.className='archive-link';toggle.setAttribute('aria-pressed','false');
   const label=make(document,'label','Громкость ');
   const slider=make(document,'input');
   slider.type='range';slider.min='0';slider.max='100';slider.step='5';slider.value=String(volume*100);
   slider.disabled=true;label.append(slider);
   toggle.onclick=()=>{
    enabled=!enabled;slider.disabled=!enabled;
    toggle.textContent=enabled?'Выключить озвучивание':'Включить озвучивание';
    toggle.setAttribute('aria-pressed',String(enabled));
    if(!enabled)stop();
   };
   slider.oninput=()=>{volume=Number(slider.value)/100;if(volume===0)stop();};
   panel.append(toggle,label,make(document,'p','Озвучиваются только новые события подтверждённого эфира, без повтора при переподключении.'));
  }
 }
 return {panel,supported,update,stop:()=>{previous=null;stop();}};
}
