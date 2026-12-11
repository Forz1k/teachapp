/* TeachAI 9.4: local, read-only comparison and scouting. */
import {analyzeMatch} from './teach-ai.js';
import {replayDetailed} from './match-protocol.js';
import {tacticalIntelligence,opponentPhaseIntelligence,recordedConnections,orderedLineups} from './match-tactics.js';
import {attackDirections} from './match-capture.js';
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

export const liveLossLabels=Object.freeze({
 serve:'Подача',receive:'Приём',attack:'Атака',defense:'Защита',other:'Другие известные причины',unknown:'Без причины'
});
const liveLossAdvice=Object.freeze({
 serve:'На следующей подаче выбрать надёжный вариант и заранее обозначить цель.',
 receive:'Перед следующей подачей уточнить, кто забирает мяч на стыке.',
 attack:'Проверить понятный вариант завершения с запасом по высоте и месту.',
 defense:'Уточнить страховку блока и ответственность за свободную зону.'
});

/** Coach-only, bounded same-set live summary. No actor names, guessed causes,
 * probability estimates, external requests or mutations. */
export function teachLiveReview(timeline,{set,side='ours',window=8,threshold=4}={}){
 if(!Array.isArray(timeline)||!Number.isInteger(set)||set<1||!['ours','theirs'].includes(side)||
  !Number.isInteger(window)||window<4||window>20||!Number.isInteger(threshold)||threshold<3||threshold>window)throw Error('Проверьте параметры LIVE');
 const rows=[];
 let next=null,streak=0,runStart=null,runOpen=true;
 for(let i=timeline.length-1;i>=0&&(rows.length<window||runOpen);i--){
  const e=timeline[i];
  if(e?.type!=='rally')continue;
  if(e.set!==set)break;
  if(!['ours','theirs'].includes(e.side)||typeof e.score!=='string'||!/^\d{1,4}:\d{1,4}$/.test(e.score))break;
  const [ours,theirs]=e.score.split(':').map(Number);
  if(next&&(next.ours-ours!==Number(next.e.side==='ours')||next.theirs-theirs!==Number(next.e.side==='theirs')))break;
  next={e,ours,theirs};
  if(rows.length<window)rows.unshift(next);
  if(e.side===side)runOpen=false;
  if(runOpen){streak++;runStart=e.score;}
 }
 const counts=Object.fromEntries(Object.keys(liveLossLabels).map(k=>[k,0]));
 let lost=0;
 const basic={serveError:'serve',receiveError:'receive',attackError:'attack',defenseError:'defense'};
 const knownOther=new Set(['ace','kill','tip','block','setError','netError','otherError']);
 for(const {e} of rows){
  if(e.side===side)continue;
  lost++;
  const terminal=Object.hasOwn(basic,e.kind)?basic[e.kind]:null;
  const extra=e.ending==='error'?(e.kind==='ace'?'receive':e.kind==='kill'||e.kind==='tip'?'defense':null):null;
  const cause=terminal||extra||(knownOther.has(e.kind)?'other':'unknown');
  counts[cause]++;
 }
 const candidates=Object.keys(liveLossAdvice).filter(k=>counts[k]>=2).sort((a,b)=>counts[b]-counts[a]);
 const clear=candidates.length&&counts[candidates[0]]!==(counts[candidates[1]]??0)?candidates[0]:null;
 const advice=lost>=3&&clear?{cause:clear,count:counts[clear],lost,text:liveLossAdvice[clear]}:null;
 return {set,side,sample:rows.length,lost,counts,streak,runKey:streak>=threshold?[set,side,runStart].join('/'):null,advice};
}

/** The last completed own timeout, and equal fixed windows within one set.
 * Do not compare across another timeout, a set boundary or a scoring gap. */
export function teachTimeoutComparison(timeline,{set,side='ours',window=5}={}){
 if(!Array.isArray(timeline)||!Number.isInteger(set)||set<1||!['ours','theirs'].includes(side)||
  !Number.isInteger(window)||window<3||window>10)throw Error('Проверьте параметры окна тайм-аута');
 const last=timeline.findLastIndex(e=>e?.set===set&&['timeout','timeoutEnd'].includes(e.type));
 const end=timeline[last];
 if(end?.type!=='timeoutEnd'||end.side!==side)return null;
 let start=last-1;
 while(start>=0&&timeline[start]?.set===set&&!['rally','timeout','timeoutEnd'].includes(timeline[start]?.type))start--;
 if(timeline[start]?.set!==set||timeline[start]?.type!=='timeout'||timeline[start]?.side!==side)return null;
 const parse=row=>typeof row?.score==='string'&&/^\d{1,4}:\d{1,4}$/.test(row.score)?row.score.split(':').map(Number):null;
 const anchor=parse(end);
 if(!anchor||timeline[start].score!==end.score)return null;
 const collect=before=>{
  let score=anchor,played=0,won=0;
  const step=before?-1:1;
  for(let i=before?start-1:last+1;i>=0&&i<timeline.length&&played<window;i+=step){
   const e=timeline[i];
   if(e?.set!==set||['timeout','timeoutEnd'].includes(e?.type))break;
   if(e?.type!=='rally')continue;
   const at=parse(e);
   if(!at||!['ours','theirs'].includes(e.side))break;
   const win=e.side==='ours'?0:1,op=1-win;
   if(before?(at[0]!==score[0]||at[1]!==score[1]):(at[win]!==score[win]+1||at[op]!==score[op]))break;
   score=before?at.map((n,j)=>n-Number(j===win)):at;
   if(score[win]<0)break;
   played++;won+=Number(e.side===side);
  }
  return {played,won};
 };
 const before=collect(true),after=collect(false);
 return {side,set,window,before,after,delta:before.played===window&&after.played===window?after.won-before.won:null};
}

export function teachLiveTactics(timeline,{set}={}){
 const review=teachLiveReview(timeline,{set});
 const recommendations=review.advice?[{text:review.advice.text,evidence:review.advice.count+'/'+review.advice.lost+' последних потерь'}]:[];
 const incoming=tacticalIntelligence([timeline],{side:'ours',kind:'attack',set});
 const attack=incoming.suggestions.find(s=>s.type==='directionDefense');
 if(attack)recommendations.push({text:'Проверьте защиту: '+attackDirections[attack.direction]+'.',evidence:attack.attempts+'/'+attack.total+' полных атак соперника в этой партии'});
 const outgoing=tacticalIntelligence([timeline],{side:'theirs',kind:'serve',set});
 const serve=outgoing.suggestions.find(s=>s.type==='comparison');
 if(serve)recommendations.push({text:'Проверьте подачу в '+serve.zones.map(z=>'P'+z).join(', ')+'.',
  evidence:outgoing.rows.filter(r=>serve.zones.includes(r.zone)).map(r=>'P'+r.zone+': '+r.points+' оч. / '+r.errors+' ош. / '+r.attempts+' попыток').join(' · ')});
 const connections=recordedConnections([timeline],{set,side:'ours',min:5});
 const pair=connections.rows.find(r=>r.eligible&&r.points>0)||null;
 const lineups=orderedLineups([timeline],{set,side:'ours',min:5});
 const lineup=lineups.find(r=>r.eligible&&r.won>r.lost)||null;
 return {review,recommendations:recommendations.slice(0,3),pair,lineup};
}
