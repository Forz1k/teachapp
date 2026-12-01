/* TeachAI 9.4: local, read-only comparison and scouting. */
import {analyzeMatch} from './teach-ai.js';
import {replayDetailed} from './match-protocol.js';
import {tacticalIntelligence,opponentPhaseIntelligence} from './match-tactics.js';
const requireValue=(ok,msg)=>{if(!ok)throw Error(msg);};
const rounded=n=>Math.round(n*10)/10;
const ratio=(n,total,min=1)=>({n,total,rate:total>=min&&n!==null?rounded(100*n/total):null});
const nameKey=s=>String(s??'').normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const metrics={attackEfficiency:'Эффективность атаки',serveEfficiency:'Эффективность подачи',positiveReceive:'Положительный приём',perfectReceive:'Идеальный приём',defenseConversion:'Конверсия защиты'};
function summary(r){return {source:r.source,sourceLabel:r.sourceLabel,set:r.set,date:r.date,opponent:r.opponent,score:r.score,coverage:{total:r.coverage.total,known:r.coverage.known,complete:r.coverage.complete}};}
export function compareTeachMatches(a,b,{setA=0,setB=0,min=10}={}){
 requireValue(a!==b||setA!==setB,'Выберите разные матчи или разные партии');
 requireValue(!a?.id||a.id!==b?.id||setA!==setB,'Выберите разные матчи или разные партии');
 const x=analyzeMatch(a,{set:setA,min}),y=analyzeMatch(b,{set:setB,min});
 const rows=[];
 const add=(key,label,left,right,compatible=true)=>rows.push({key,label,a:left,b:right,delta:compatible&&left.rate!==null&&right.rate!==null?rounded(right.rate-left.rate):null,compatible});
 add('points','Доля выигранных мячей',ratio(x.score.ours,x.coverage.total),ratio(y.score.ours,y.coverage.total));
 add('sets','Доля выигранных партий',ratio(x.score.setsOurs,x.score.setsOurs+x.score.setsTheirs),ratio(y.score.setsOurs,y.score.setsOurs+y.score.setsTheirs));
 add('coverage','Известные причины очков',ratio(x.coverage.recorded?x.coverage.known:null,x.coverage.total),ratio(y.coverage.recorded?y.coverage.known:null,y.coverage.total),x.source===y.source);
 const knownLossMetric=(r,kind)=>ratio(r.coverage.knownLosses>=min&&r.coverage.knownLosses/Math.max(1,r.score.theirs)>=.7?(r.ownErrors.find(x=>x.kind===kind)?.count??0):null,r.coverage.knownLosses,min);
 for(const [kind,label] of [['serveError','Ошибки подачи среди известных причин потерь'],['receiveError','Ошибки приёма среди известных причин потерь'],['attackError','Ошибки атаки среди известных причин потерь']])add(kind,label,knownLossMetric(x,kind),knownLossMetric(y,kind),x.source===y.source&&x.source!=='manual');
 for(const [k,label] of [['serve','Розыгрыши на своей подаче'],['receive','Розыгрыши на приёме']]){
  const metric=r=>ratio(r.phase?.[k].won??null,r.phase?.[k].total??0,min);
  add(k,label,metric(x),metric(y),x.source==='live'&&y.source==='live');
 }
 for(const [k,label] of Object.entries(metrics)){
  const metric=r=>ratio(r.capture?.[k].n??null,r.capture?.[k].total??0,min);
  add(k,label,metric(x),metric(y),x.source==='live'&&y.source==='live');
 }
 return {a:summary(x),b:summary(y),rows,min,limitations:['Разница Б − А описывает выбранные отрезки, а не прогресс или причинный эффект.','Счёт сопоставим между источниками; причины сравниваются только при одинаковом источнике.','PRO: знаменатель — только непротиворечивые полные записи с известным исходом/качеством. Отсутствие данных не равно нулю.']};
}
export function scoutTeachOpponent(matches,{opponent,before='',min=10}={}){
 requireValue(Array.isArray(matches)&&nameKey(opponent),'Выберите соперника');
 requireValue(Number.isInteger(min)&&min>=5&&min<=100,'Проверьте минимум наблюдений');
 requireValue(!before||dateOK(before),'Проверьте дату следующей игры');
 const reports=[],timelines=[],seen=new Set();let rejected=0,duplicates=0,undated=0;
 for(const match of matches){
  if(nameKey(match?.opponent)!==nameKey(opponent))continue;
  if(!dateOK(match.date)){undated++;continue;}
  if(before&&match.date>=before)continue;
  if(match.id&&seen.has(match.id)){duplicates++;continue;}
  try{
   const r=analyzeMatch(match,{min});
   const timeline=r.source==='live'?replayDetailed(match.detail).timeline:null;
   if(match.id)seen.add(match.id);
   reports.push(summary(r));if(timeline)timelines.push(timeline);
  }catch{rejected++;}
 }
 const sum=reports.reduce((a,r)=>({wins:a.wins+Number(r.score.setsOurs>r.score.setsTheirs),losses:a.losses+Number(r.score.setsOurs<r.score.setsTheirs),draws:a.draws+Number(r.score.setsOurs===r.score.setsTheirs),ours:a.ours+r.score.ours,theirs:a.theirs+r.score.theirs}),{wins:0,losses:0,draws:0,ours:0,theirs:0});
 const phases=opponentPhaseIntelligence(timelines,{min});
 const phaseRows=Object.entries(phases.totals).map(([key,v])=>({key,...v,rate:timelines.length>=2?v.rate:null,matches:timelines.filter(t=>t.some(e=>e.type==='rally'&&(e.before.serve==='theirs'?'serve':'receive')===key)).length})).map(v=>({...v,rate:v.matches>=2?v.rate:null}));
 const zones=['theirs','ours'].flatMap(side=>['serve','attack'].map(kind=>{
  const z=tacticalIntelligence(timelines,{kind,min,side});
  const rows=z.rows.map(r=>({...r,rate:r.matches>=2&&r.resultUnknown===0?r.rate:null}));
  return {kind,side,rows,attempts:z.attempts,unknown:z.unknown,terminal:z.terminal,terminalUnknown:z.terminalUnknown,complete:z.complete,rallies:z.rallies};
 }));
 const decided=reports.length-sum.draws;const historical=ratio(sum.wins,decided,3);
 const outlook=historical.rate===null?{title:'Недостаточно завершённых встреч для оценки',text:'Нужно минимум три встречи с определённым итогом.'}:{title:historical.rate>=67?'В истории чаще выигрывала наша команда':historical.rate<=33?'В истории чаще выигрывал соперник':'В истории нет выраженного перевеса',text:sum.wins+'/'+decided+' побед в сохранённых встречах ('+historical.rate+'%). Это историческая доля, не вероятность следующей победы.'};
 const recommendations=[];
 if(phaseRows.every(r=>r.rate!==null)){
  const [a,b]=phaseRows;const weak=a.rate<=b.rate?a:b;
  if(Math.abs(a.rate-b.rate)>=15)recommendations.push({title:weak.key==='receive'?'Проверить приём соперника':'Проверить игру соперника на его подаче',evidence:weak.won+'/'+weak.total+' выигранных соперником розыгрышей; '+weak.matches+' матчей',action:'Отработать соответствующую фазу на тренировке и проверить наблюдение в следующей встрече.'});
 }
 for(const z of zones){
  const ranked=z.rows.filter(r=>r.rate!==null).sort((a,b)=>b.rate-a.rate||a.zone-b.zone);
  if(ranked.length>=2&&ranked[0].rate>0&&ranked[0].rate-ranked.at(-1).rate>=20){
   const top=ranked.filter(r=>r.rate===ranked[0].rate);
   recommendations.push({title:(z.side==='theirs'?'Наша ':'Соперник: ')+(z.kind==='serve'?'подача':'атака')+' · проверить направления '+top.map(r=>'P'+r.zone).join(', '),evidence:top.map(r=>'P'+r.zone+': '+(r.points-r.errors)+'/'+r.attempts+'; '+r.matches+' матчей').join(' · '),action:z.side==='theirs'?'Проверить по видео, затем провести контрольную серию. Это гипотеза, не доказанная слабость зоны.':'Проверить видео и отработать приём/защиту против отмеченного направления. Это гипотеза, не гарантированный выбор соперника.'});
  }
 }
 if(!recommendations.length)recommendations.push({title:'Собрать дополнительные наблюдения',evidence:'Нет устойчивого различия с заданным минимумом минимум в двух матчах.',action:'Записывать направление и исход каждой подачи/атаки, фазы и полный PRO-протокол.'});
 return {opponent:String(opponent),before,min,matches:reports.length,liveMatches:timelines.length,rejected,duplicates,undated,summary:sum,outlook,points:ratio(sum.ours,sum.ours+sum.theirs),reports,phases:phaseRows,zones,recommendations,limitations:['Совпадение названия не гарантирует идентичный состав соперника.','История встреч не является вероятностью будущей победы.','Зона — направление действия, не позиция игрока. Неотмеченные направления не распределяются.','Сравнение направлений использует только полные PRO-розыгрыши без конфликтов; результативные завершения показываются отдельно.']};
}
