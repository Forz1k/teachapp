/* Coach-only: aggregate verified set scores and replayable events without roster data. */
import {replayDetailed} from './match-protocol.js';
import {postMatchMaterials} from './public-media-drafts.js';
import {canvasPng,paintStudio,studioZip} from './media-studio.js';

export const storyFormats=Object.freeze({portrait:'1080 × 1350',story:'1080 × 1920',wide:'1920 × 1080'});
const duration=60;
const labels={ace:'Эйс',block:'Блок',kill:'Результативная атака',tip:'Результативная скидка'};
const sameSets=(a,b)=>a.length===b.length&&a.every((x,i)=>x.ours===b[i].ours&&x.theirs===b[i].theirs);
const label=x=>typeof x==='string'?x.trim().slice(0,100):'';
const sum=(sets,side)=>sets.reduce((n,set)=>n+set[side],0);
const formatDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)?d.split('-').reverse().join('.'):'';

export function buildMatchStory(match,teamName){
 const team=label(teamName),opponent=label(match?.opponent),sets=match?.sets;
 if(!team||!opponent||match?.teamId==='test-rehearsal'||!Array.isArray(sets)||sets.length<1||sets.length>5||
    sets.some(s=>!s||!['ours','theirs'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0&&s[k]<=999)||s.ours===s.theirs))return null;
 const overview=postMatchMaterials(match,team).find(x=>x.title==='Обзор матча');
 if(!overview)return null;
 let timeline=null;
 if(match.detail?.mode==='dual'){
  try{
   const replay=replayDetailed(match.detail);
   if(replay.finished&&sameSets(sets,replay.sets)&&label(match.detail.opponent)===opponent)timeline=replay.timeline;
   else return null;
  }catch{return null;}
 }
 const setWins=overview.score, date=formatDate(match.date), seenSets=new Set();
 const highlights=(timeline||[]).flatMap((e,i)=>{
  if(e.type!=='rally'||!Object.hasOwn(labels,e.kind)||!['ours','theirs'].includes(e.side)||e.side!==e.actor||
     !Number.isInteger(e.set)||!sets[e.set-1]||!/^\d+:\d+$/.test(e.score))return [];
  const [ours,theirs]=e.score.split(':').map(Number), final=sets[e.set-1];
  return {i,set:e.set,score:e.score,kind:e.kind,side:e.side,priority:(ours===final.ours&&theirs===final.theirs?1000:0)+
   (Math.abs(ours-theirs)<=2?100:0)+Math.min(ours+theirs,99)};
 }).sort((a,b)=>b.priority-a.priority||a.i-b.i)
   .filter(e=>{if(seenSets.has(e.set))return false;seenSets.add(e.set);return true;}).slice(0,3).sort((a,b)=>a.i-b.i);
 const frames=[
  {kind:'intro',title:'Матч за 60 секунд',score:setWins,details:(date?date+' · ':'')+'Итог по партиям'},
  {kind:'sets',title:'Как сыграли партии',score:setWins,details:sets.map((x,i)=>(i+1)+'-я: '+x.ours+':'+x.theirs).join(' · ')},
  ...highlights.map(e=>({kind:'moment',title:labels[e.kind]+' · '+e.set+'-я партия',score:e.score,details:(e.side==='ours'?team:opponent)+' · счёт после розыгрыша'})),
  {kind:'stats',title:'Матч в цифрах',score:sum(sets,'ours')+':'+sum(sets,'theirs'),details:'Сумма очков по партиям. Итог матча определяется выигранными партиями.'},
  {kind:'final',title:'Итог встречи',score:setWins,details:highlights.length?'В подборке: '+highlights.length+(highlights.length===1?' отмеченный розыгрыш.':' отмеченных розыгрыша.'):'Размеченных моментов для подборки нет.'}
 ];
 const timing=frames.map((x,i)=>({...x,from:Math.floor(i*duration/frames.length),until:Math.floor((i+1)*duration/frames.length)}));
 return {team,opponent,frames:timing,duration,source:timeline?'Завершённый подробный протокол':'Сохранённые итоги партий'};
}
export function storyFrameAt(story,second){
 if(!story?.frames?.length||!Number.isFinite(second))return 0;
 const index=story.frames.findIndex(f=>f.until>Math.max(0,second));
 return index===-1?story.frames.length-1:index;
}
/** Coach-only news draft: use the same verified scores and moments as Studio. */
export function buildMatchRecap(match,teamName,story=buildMatchStory(match,teamName)){
 if(!story)return null;
 const {frames,team,opponent,source}=story;
 const [result,sets]=frames;
 const stats=frames.find(f=>f.kind==='stats');
 const moments=frames.filter(f=>f.kind==='moment');
 return {type:'news',date:match.date,title:'Обзор матча',source,
  body:[
   team+' — '+opponent+': '+result.score+' по партиям.',
   'Счёт по партиям: '+sets.details+'.',
   'Сумма очков по партиям: '+stats.score+'.',
   ...(moments.length?['Отмеченные розыгрыши:',...moments.map(f=>f.title+' · '+f.details+': '+f.score+'.')]:[])
  ].join('\n')};
}
export function storyStudioModel(story,index,format='story',style={}){
 const x=story?.frames?.[index];
 if(!x||!Object.hasOwn(storyFormats,format))throw Error('Выберите кадр и формат истории');
 return {template:'result',layout:style.layout||'arena',background:style.background||'#210e1d',accent:style.accent||'#961e4f',
  format,title:x.title,team:story.team,opponent:story.opponent,score:x.score,details:x.details,footer:'Матч за 60 секунд · '+(index+1)+' / '+story.frames.length};
}
export async function storyPackage(canvas,story,format,{style={},cancelled=()=>false}={}){
 if(!Array.isArray(story?.frames)||!story.frames.length||story.frames.length>7)throw Error('Не удалось собрать историю матча');
 const entries=[];
 try{
  for(const [i] of story.frames.entries()){
   if(cancelled())throw Error('Экспорт отменён');
   paintStudio(canvas,storyStudioModel(story,i,format,style));
   entries.push({name:'story-'+String(i+1).padStart(2,'0')+'.png',blob:await canvasPng(canvas)});
  }
  if(cancelled())throw Error('Экспорт отменён');
  const description=[story.team+' — '+story.opponent,story.source,...story.frames.map(f=>f.from+'–'+f.until+' с · '+f.title+' · '+f.score+' · '+f.details)].join('\n');
  entries.push({name:'story-timing.txt',blob:new Blob(['\uFEFF',description],{type:'text/plain;charset=utf-8'})});
  return await studioZip(entries);
 }finally{canvas.width=canvas.height=1;}
}
