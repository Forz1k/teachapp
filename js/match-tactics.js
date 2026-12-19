import {catalogTopicFromWorkId} from './training-studio.js';
import {replayDetailed,scoutSummary,reasons,isError,visibleCourtLineup,placementSummary,rallySummary,liberoIds} from './match-protocol.js';
import {captureIssue,attackDirections} from './match-capture.js';
const pct=(won,n)=>n?100*won/n:null;
const blank=()=>({rallies:0,won:0,lost:0,serve:0,serveWon:0,receive:0,receiveWon:0});
const record=(r,e)=>{r.rallies++;r.won+=Number(e.side==='ours');r.lost+=Number(e.side==='theirs');const k=e.before.serve==='ours'?'serve':'receive';r[k]++;r[k+'Won']+=Number(e.side==='ours');};
const finish=r=>({...r,rate:pct(r.won,r.rallies),serveRate:pct(r.serveWon,r.serve),receiveRate:pct(r.receiveWon,r.receive),plusMinus:r.won-r.lost});
const add=(a,b)=>{for(const k of Object.keys(blank()))a[k]+=b[k];};
const pairKey=(a,b)=>JSON.stringify([a,b].sort());
const sortedRows=(map,min)=>[...map.values()].map(r=>({...finish(r),eligible:r.rallies>=min})).sort((a,b)=>Number(b.eligible)-Number(a.eligible)||(b.rate??-1)-(a.rate??-1)||b.rallies-a.rallies);
const nameKey=s=>String(s||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
/** Momentum uses actual consecutive rally scores, not inferred scores from summaries. */
export function scoreMomentum(score,target){
 let ties=0,leadChanges=0,leader=0,oursRun=0,theirsRun=0,maxOurRun=0,maxTheirRun=0,closeWon=0,closeTotal=0;
 for(let i=1;i<score.length;i++){
  const before=score[i-1],after=score[i],a=after.ours-before.ours,b=after.theirs-before.theirs;
  if(!((a===1&&b===0)||(a===0&&b===1)))throw Error('Некорректная последовательность счёта');
  if(a){oursRun++;theirsRun=0;maxOurRun=Math.max(maxOurRun,oursRun);}
  else{theirsRun++;oursRun=0;maxTheirRun=Math.max(maxTheirRun,theirsRun);}
  const sign=Math.sign(after.ours-after.theirs);
  if(!sign)ties++;
  else{if(leader&&leader!==sign)leadChanges++;leader=sign;}
  if(Math.max(before.ours,before.theirs)>=target-5&&Math.abs(before.ours-before.theirs)<=2){closeTotal++;closeWon+=a;}
 }
 return {ties,leadChanges,maxOurRun,maxTheirRun,closeWon,closeTotal,closeRate:pct(closeWon,closeTotal)};
}
/** Phase-specific rotation counts, computed before the rally changes serve or lineup.
 * A relative cycle is not a court zone or a particular starting six. */
export function rotationPerformance(timeline,{set=0,min=10}={}){
 if(!Number.isInteger(set)||set<0||!Number.isInteger(min)||min<1||min>500)throw Error('Проверьте фильтры расстановки');
 const rows=Object.fromEntries(['ours','theirs'].map(side=>[side,Array.from({length:6},(_,i)=>({...blank(),position:i+1}))]));
 for(const e of timeline){
  if(e.type!=='rally'||set&&e.set!==set)continue;
  for(const side of ['ours','theirs']){
   const row=rows[side][e.rotation[side]],won=Number(e.side===side),phase=e.before.serve===side?'serve':'receive';
   row.rallies++;row.won+=won;row.lost+=1-won;row[phase]++;row[phase+'Won']+=won;
  }
 }
 const result={};
 for(const side of ['ours','theirs']){
  const stats=rows[side].map(r=>({...finish(r),serveEligible:r.serve>=min,receiveEligible:r.receive>=min,eligible:r.rallies>=min}));
  const comparisons=['serve','receive'].flatMap(phase=>{
   const sorted=stats.filter(r=>r[phase+'Eligible']).sort((a,b)=>a[phase+'Rate']-b[phase+'Rate']||a.position-b.position);
   if(sorted.length<2||sorted.at(-1)[phase+'Rate']-sorted[0][phase+'Rate']<20)return [];
   const low=sorted[0][phase+'Rate'],high=sorted.at(-1)[phase+'Rate'];
   return [{phase,low:sorted.filter(r=>r[phase+'Rate']===low).map(r=>r.position),high:sorted.filter(r=>r[phase+'Rate']===high).map(r=>r.position),gap:high-low}];
  });
  result[side]={rows:stats,comparisons};
 }
 return result;
}
/** Adjacent recorded set -> attack by different teammates, only in complete
 * recorded rallies. No assumed assists or inference from terminal points. */
export function recordedConnections(timelines,{side='ours',set=0,min=5}={}){
 if(!['ours','theirs'].includes(side)||side==='theirs'&&timelines.length>1||!Number.isInteger(set)||set<0||!Number.isInteger(min)||min<1||min>500)throw Error('Проверьте выборку связок');
 const pairs=new Map();let rallies=0,complete=0,linkedRallies=0;
 for(const timeline of timelines)for(const e of timeline){
  if(e.type!=='rally'||set&&e.set!==set)continue;rallies++;
  if(!e.captureComplete||captureIssue(e))continue;complete++;
  let linked=false;
  for(let i=1;i<(e.touches||[]).length;i++){
   const a=e.touches[i-1],b=e.touches[i];
   if(a.side!==side||b.side!==side||a.action!=='set'||a.result!=='continue'||b.action!=='attack'||a.player===b.player||!['continue','point','error'].includes(b.result))continue;
   const key=JSON.stringify([a.player,b.player]);
   if(!pairs.has(key))pairs.set(key,{setter:a.player,attacker:b.player,attempts:0,points:0,errors:0,continued:0});
   const r=pairs.get(key);r.attempts++;r.points+=Number(b.result==='point');r.errors+=Number(b.result==='error');r.continued+=Number(b.result==='continue');linked=true;
  }
  if(linked)linkedRallies++;
 }
 const rows=[...pairs.values()].map(r=>({...r,eligible:r.attempts>=min,efficiency:100*(r.points-r.errors)/r.attempts})).sort((a,b)=>Number(b.eligible)-Number(a.eligible)||b.attempts-a.attempts||a.setter.localeCompare(b.setter)||a.attacker.localeCompare(b.attacker));
 return {rallies,complete,linkedRallies,rows};
}
/** Local before/after windows, never cross a party. Several substitutions can
 * share the same window; this measures association, not an effect. */
export function substitutionWindows(timeline,{set=0,window=5}={}){
 if(!Number.isInteger(set)||set<0||!Number.isInteger(window)||window<1||window>10)throw Error('Проверьте окно замен');
 const bySet=new Map();
 for(const e of timeline){if(set&&e.set!==set)continue;if(!bySet.has(e.set))bySet.set(e.set,[]);bySet.get(e.set).push(e);}
 const rows=[];
 for(const [party,events] of bySet){
  const rallyPositions=events.flatMap((e,i)=>e.type==='rally'?[i]:[]);
  const rallies=rallyPositions.map(i=>events[i]);let index=0;
  for(const [position,e] of events.entries()){
   if(e.type==='rally'){index++;continue;}if(e.type!=='sub')continue;
   const before=rallies.slice(Math.max(0,index-window),index),after=rallies.slice(index,index+window);
   const count=items=>{const won=items.filter(r=>r.side===e.side).length;return {won,total:items.length,rate:pct(won,items.length)};};
   const phases=items=>{
    const groups={serve:[],receive:[],unknown:[]};
    for(const r of items){const serve=r.before?.serve;groups[serve===e.side?'serve':serve==='ours'||serve==='theirs'?'receive':'unknown'].push(r);}
    return Object.fromEntries(Object.entries(groups).map(([k,rs])=>[k,count(rs)]));
   };
   const a=count(before),b=count(after);
   const from=Math.min(position,rallyPositions[Math.max(0,index-window)]??position);
   const to=after.length?rallyPositions[index+after.length-1]:position;
   const overlap=events.slice(from,to+1).filter((x,i)=>from+i!==position&&['sub','libero','courtFix','timeout','changeEnds'].includes(x.type)).length;
   const context={window,scoreBefore:before[0]?.score??null,scoreAt:e.score,scoreAfter:after.at(-1)?.score??null,overlap,
    fromLineup:Array.isArray(e.fromLineup)?[...e.fromLineup]:null,toLineup:Array.isArray(e.toLineup)?[...e.toLineup]:null,
    phases:{before:phases(before),after:phases(after)}};
   rows.push({set:party,side:e.side,score:e.score,out:e.out,in:e.in,zone:e.zone,before:a,after:b,context,
    delta:a.total===window&&b.total===window?b.rate-a.rate:null});
  }
 }
 return rows;
}
export function matchTactics(d,windowSize=5,{set:onlySet=0,min=30}={}){
 if(!Number.isInteger(windowSize)||windowSize<1||windowSize>10)throw Error('Проверьте окно анализа');
 if(!Number.isInteger(onlySet)||onlySet<0||onlySet>d.bestOf||!Number.isInteger(min)||min<1||min>500)throw Error('Проверьте фильтр анализа');
 const s=replayDetailed(d),bySet=new Map(),rotations=Array.from({length:6},(_,i)=>({...blank(),position:i+1})),pairs=new Map(),six=new Map(),all=blank(),timeouts=[];
 for(const e of s.timeline){
  if(onlySet&&e.set!==onlySet)continue;
  if(!bySet.has(e.set))bySet.set(e.set,{set:e.set,events:[],rallyEvents:[],score:[{rally:0,ours:0,theirs:0}],...blank(),maxLead:0,maxDeficit:0,maxRun:0,run:0});
  const set=bySet.get(e.set);set.events.push(e);
  if(e.type!=='rally')continue;
  record(all,e);record(set,e);record(rotations[e.rotation.ours],e);
  const ids=[...new Set(e.before.lineups.ours.filter(Boolean))].sort();
  if(ids.length===6){
   const key=JSON.stringify(ids);if(!six.has(key))six.set(key,{key,players:ids,...blank()});record(six.get(key),e);
   for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
    const key=pairKey(ids[i],ids[j]);if(!pairs.has(key))pairs.set(key,{key,players:[ids[i],ids[j]],...blank()});record(pairs.get(key),e);
   }
  }
  const prev=set.score.at(-1),ours=prev.ours+Number(e.side==='ours'),theirs=prev.theirs+Number(e.side==='theirs');
  set.rallyEvents.push(e);set.score.push({rally:set.rallyEvents.length,ours,theirs});
  set.maxLead=Math.max(set.maxLead,ours-theirs);set.maxDeficit=Math.max(set.maxDeficit,theirs-ours);set.run=e.side==='ours'?set.run+1:0;set.maxRun=Math.max(set.maxRun,set.run);
 }
 const sets=[...bySet.values()].map(set=>{
  let index=0;
  for(const e of set.events){
   if(e.type==='rally'){index++;continue;}
   if(e.type!=='timeout')continue;
   const before=set.rallyEvents.slice(Math.max(0,index-windowSize),index),after=set.rallyEvents.slice(index,index+windowSize);
   const result=a=>({won:a.filter(x=>x.side==='ours').length,total:a.length,rate:pct(a.filter(x=>x.side==='ours').length,a.length)});
   const a=result(before),b=result(after);
   timeouts.push({set:set.set,side:e.side,score:e.score,before:a,after:b,delta:a.total===windowSize&&b.total===windowSize?b.rate-a.rate:null});
  }
  const {events,rallyEvents,run,...summary}=set;
  return {...finish(summary),momentum:scoreMomentum(summary.score,summary.set===d.bestOf?d.decider:d.target)};
 });
 return {sets,overall:finish(all),rotations:rotations.map(finish),pairs:sortedRows(pairs,min),six:sortedRows(six,min),timeouts,substitutions:substitutionWindows(s.timeline,{set:onlySet,window:windowSize})};
}
export function opponentHistory(matches){
 const groups=new Map();
 for(const m of matches){const key=nameKey(m.opponent);if(!key)continue;
  if(!groups.has(key))groups.set(key,{key,name:m.opponent,matches:0,wins:0,losses:0,draws:0,setsWon:0,setsLost:0,details:0});
  const g=groups.get(key),a=m.sets.filter(s=>s.ours>s.theirs).length,b=m.sets.filter(s=>s.ours<s.theirs).length;
  g.matches++;g.setsWon+=a;g.setsLost+=b;g.wins+=Number(a>b);g.losses+=Number(a<b);g.draws+=Number(a===b);g.details+=Number(!!m.detail);
 }
 return [...groups.values()].sort((a,b)=>b.matches-a.matches||a.name.localeCompare(b.name,'ru'));
}
export function teamTactics(matches,{from='',to='',opponent='',min=30}={}){
 if(!Number.isInteger(min)||min<1||min>500)throw Error('Проверьте минимальную выборку');
 const chosen=matches.filter(m=>(!from||m.date>=from)&&(!to||m.date<=to)&&(!opponent||nameKey(m.opponent)===opponent));
 const all=blank(),rotations=Array.from({length:6},(_,i)=>({...blank(),position:i+1})),pairs=new Map(),six=new Map(),timeouts=[];let detailed=0;
 for(const m of chosen){if(!m.detail)continue;
  const a=matchTactics(m.detail);detailed++;add(all,a.overall);for(const r of a.rotations)add(rotations[r.position-1],r);
  for(const [target,rows] of [[pairs,a.pairs],[six,a.six]])for(const r of rows){if(!target.has(r.key))target.set(r.key,{key:r.key,players:r.players,...blank(),matches:0});const g=target.get(r.key);add(g,r);g.matches++;}
  timeouts.push(...a.timeouts.map(t=>({...t,date:m.date,opponent:m.opponent})));
 }
 return {total:chosen.length,detailed,overall:finish(all),rotations:rotations.map(r=>({...finish(r),eligible:r.rallies>=min})),pairs:sortedRows(pairs,min),six:sortedRows(six,min),timeouts,opponents:opponentHistory(chosen)};
}

/** Evidence-based match debrief: no invented attempts or automatic player judgments. */
export function matchDebrief(d,{min=10}={}){
 if(!Number.isInteger(min)||min<5||min>100)throw Error('Проверьте минимальную выборку');
 const s=replayDetailed(d),a=matchTactics(d),events=s.timeline.filter(e=>e.type==='rally'),counts={ours:{},theirs:{}};
 let detailed=0;
 for(const e of events){if(e.kind!=='point')detailed++;const c=counts[e.side];c[e.kind]=(c[e.kind]||0)+1;}
 const top=(side,filter)=>Object.entries(counts[side]).filter(([k])=>filter(k)).map(([kind,count])=>({kind,label:reasons[kind],count})).sort((a,b)=>b.count-a.count||a.kind.localeCompare(b.kind));
 const observations=side=>scoutSummary(s.timeline,side,{active:[]});
 const weak=observations('ours'),target=observations('theirs');
 const notes=[],add=(kind,title,text)=>notes.push({kind,title,text});
 const o=a.overall;
 if(o.rallies<min)add('data','Малая выборка','Записано '+o.rallies+' розыгрышей; для устойчивых выводов нужно больше данных.');
 else{
  if(o.serve>=min&&o.receive>=min){
   const diff=o.serveRate-o.receiveRate;
   if(Math.abs(diff)>=15)add('focus',diff>0?'Работа на приёме':'Работа на своей подаче','Выиграно на подаче '+o.serveWon+'/'+o.serve+'; на приёме '+o.receiveWon+'/'+o.receive+'. Разница '+Math.round(Math.abs(diff))+' п.п. Проверьте видео и характер проигранных розыгрышей.');
  }
  const eligible=a.rotations.filter(r=>r.rallies>=min).sort((x,y)=>x.rate-y.rate||x.position-y.position);
  if(eligible.length>=2&&eligible.at(-1).rate-eligible[0].rate>=20){const x=eligible[0],y=eligible.at(-1);add('focus','Проверить цикл P'+x.position,'Выиграно '+x.won+'/'+x.rallies+' против '+y.won+'/'+y.rallies+' в P'+y.position+'. Сравнение относительных циклов переходов, не оценка отдельного игрока.');}
  const close=a.sets.reduce((r,x)=>({won:r.won+x.momentum.closeWon,total:r.total+x.momentum.closeTotal}),{won:0,total:0});
  if(close.total>=min&&close.won/close.total<.4)add('focus','Тренировать концовки','Выиграно '+close.won+'/'+close.total+' близких розыгрышей в концовке. Отработайте игровые ситуации при равном счёте.');
 }
 const errors=top('theirs',isError),positive=top('ours',k=>['kill','tip','ace','block'].includes(k));
 if(errors[0]?.count>=3){const max=errors[0].count,leaders=errors.filter(x=>x.count===max);add('focus','Частые отмеченные причины потери очка',leaders.map(x=>x.label+' — '+x.count).join('; ')+'. Это количество записанных ошибок, не процент от попыток.');}
 if(positive[0]?.count>=3){const max=positive[0].count;add('strength','Результативные действия',positive.filter(x=>x.count===max).map(x=>x.label+' — '+x.count).join('; ')+'. Это отмеченные выигранные очки.');}
 for(const [v,title] of [[weak,'Наша защита'],[target,'Зоны соперника']]){
  const zone=v.topZones[0];if(zone?.count>=3){const top=v.topZones.filter(x=>x.count===zone.count);add('focus',title,top.map(x=>'Зона '+x.zone+' — '+x.count).join('; ')+'. Зона отмечена в '+v.knownZones+' из '+v.total+' подходящих розыгрышей; неизвестные зоны не распределяются.');}
 }
 if(events.length&&detailed/events.length<.7)add('data','Неполная детализация','Причина отмечена в '+detailed+' из '+events.length+' розыгрышей. Не сравнивайте частоту элементов без учёта пропусков.');
 return {rallies:events.length,detailed,overall:o,errors,positive,notes,scout:{ours:weak,theirs:target}};
}

/** Suggest library exercises only for repeatedly recorded causes of lost points.
 * The text match is transparent and does not establish a player's skill or diagnosis. */
export function trainingRecommendations(debrief,exercises,{minErrors=3,minDetailed=10}={}){
 if(!Number.isInteger(minErrors)||minErrors<2||!Number.isInteger(minDetailed)||minDetailed<5)throw Error('Проверьте пороги выборки');
 if(!debrief||debrief.detailed<minDetailed)return [];
 const topics={
  serveError:{name:'Подача',pattern:/подач/iu},
  receiveError:{name:'Приём подачи',pattern:/при[её]м/iu},
  attackError:{name:'Атака',pattern:/атак|нападающ/iu},
  defenseError:{name:'Защита',pattern:/защит|страхов/iu},
  setError:{name:'Передача',pattern:/передач/iu}
 };
 return debrief.errors.filter(e=>Object.hasOwn(topics,e.kind)&&e.count>=minErrors).map(e=>{
  const topic=topics[e.kind];
  const curatedTopic={serveError:'serve',receiveError:'receive',attackError:'attack',defenseError:'defense',setError:'setting'}[e.kind];
  const matches=exercises.filter(x=>{const source=catalogTopicFromWorkId(x.id);return source?source===curatedTopic:x.category==='volleyball'&&topic.pattern.test([x.name,x.description].join(' '));});
  return {kind:e.kind,topic:topic.name,count:e.count,detailed:debrief.detailed,rallies:debrief.rallies,exercises:matches.slice(0,5).map(x=>({id:x.id,name:x.name,minutes:x.minutes,description:x.description,equipment:x.equipment}))};
 });
}

/** Explicit assists and fully observed attempts are separate evidence streams.
 * An assisted kill is counted once in explicit totals, never added to PRO attempts. */
export function setterAnalysis(timelines,{side='ours',set=0,min=10}={}){
 if(!['ours','theirs'].includes(side)||side==='theirs'&&timelines.length>1||!Number.isInteger(set)||set<0||!Number.isInteger(min)||min<1||min>500)throw Error('Проверьте выборку передач');
 const players=new Map(),pairs=new Map();let rallies=0,kills=0,attributed=0,assists=0,complete=0;
 const row=id=>{if(!players.has(id))players.set(id,{id,onCourt:0,assists:0,assistedKills:0,attempts:0,errors:0,qualityKnown:0,positive:0,perfect:0,assistMatches:0,attemptMatches:0});return players.get(id);};
 for(const timeline of timelines){
  const seenAssist=new Set(),seenAttempt=new Set(),seenPair=new Set();
  for(const e of timeline){
   if(e.type!=='rally'||set&&e.set!==set)continue;rallies++;
   for(const id of e.before.lineups[side])row(id).onCourt++;
   if(e.side===side&&['kill','tip'].includes(e.kind)){
    kills++;if(e.player)attributed++;
    if(e.player&&e.assist&&e.player!==e.assist&&e.before.lineups[side].includes(e.player)&&e.before.lineups[side].includes(e.assist)){
     assists++;row(e.assist).assists++;row(e.player).assistedKills++;seenAssist.add(e.assist);
     const key=JSON.stringify([e.assist,e.player]);if(!pairs.has(key))pairs.set(key,{setter:e.assist,attacker:e.player,assists:0,matches:0});pairs.get(key).assists++;seenPair.add(key);
    }
   }
   if(!e.captureComplete||captureIssue(e))continue;complete++;
   for(const t of e.touches||[]){if(t.side!==side||t.action!=='set')continue;
    const r=row(t.player);r.attempts++;r.errors+=Number(t.result==='error');r.qualityKnown+=Number(t.quality!=='unknown');r.positive+=Number(t.quality==='positive'||t.quality==='perfect');r.perfect+=Number(t.quality==='perfect');seenAttempt.add(t.player);
   }
  }
  for(const id of seenAssist)row(id).assistMatches++;for(const id of seenAttempt)row(id).attemptMatches++;for(const key of seenPair)pairs.get(key).matches++;
 }
 const observed=recordedConnections(timelines,{side,set,min});
 const rows=[...players.values()].map(r=>({...r,positiveRate:pct(r.positive,r.qualityKnown===r.attempts?r.attempts:0),errorRate:pct(r.errors,r.attempts),eligible:r.attempts>=min,positiveEligible:r.attempts>=min&&r.qualityKnown===r.attempts})).filter(r=>r.assists||r.assistedKills||r.attempts).sort((a,b)=>b.assists-a.assists||b.attempts-a.attempts||a.id.localeCompare(b.id));
 return {matches:timelines.length,rallies,kills,attributed,assists,complete,coverage:pct(assists,kills),rows,pairs:[...pairs.values()].sort((a,b)=>b.assists-a.assists||a.setter.localeCompare(b.setter)||a.attacker.localeCompare(b.attacker)),observed};
}
/** Actual P1..P6 player order before each rally, including the active libero.
 * Opponent identifiers are local to a match and must never be combined across matches. */
export function orderedLineups(timelines,{side='ours',set=0,min=10}={}){
 if(!['ours','theirs'].includes(side)||side==='theirs'&&timelines.length>1||!Number.isInteger(set)||set<0||!Number.isInteger(min)||min<1||min>500)throw Error('Проверьте выборку составов');
 const map=new Map();
 for(const timeline of timelines){const seen=new Set();for(const e of timeline){
  if(e.type!=='rally'||set&&e.set!==set)continue;
  const ids=e.before?.lineups?.[side];
  if(!Array.isArray(ids)||ids.length!==6||!ids.every(id=>typeof id==='string'&&id.length>0)||new Set(ids).size!==6||
   !['ours','theirs'].includes(e.before.serve)||!['ours','theirs'].includes(e.side))continue;
  const key=JSON.stringify(ids);if(!map.has(key))map.set(key,{key,players:[...ids],...blank(),matches:0,attackWins:0,attackers:new Map()});
  const r=map.get(key),phase=e.before.serve===side?'serve':'receive';r.rallies++;r.won+=Number(e.side===side);r.lost+=Number(e.side!==side);r[phase]++;r[phase+'Won']+=Number(e.side===side);seen.add(key);
  if(e.side===side&&['kill','tip'].includes(e.kind)){
   r.attackWins++;
   if(e.actor===side&&ids.includes(e.player))r.attackers.set(e.player,(r.attackers.get(e.player)||0)+1);
  }
 }for(const key of seen)map.get(key).matches++;}
 return sortedRows(map,min).map(({attackers,...r})=>({...r,serveEligible:r.serve>=min,receiveEligible:r.receive>=min,
  attackers:[...attackers].map(([id,points])=>({id,points})).sort((a,b)=>b.points-a.points||a.id.localeCompare(b.id))}));
}
/** Consecutive winning runs reset at each set, including an unfinished last run. */
export function rallyStreaks(timeline,{set=0}={}){
 if(!Number.isInteger(set)||set<0)throw Error('Выберите партию');
 const rows=[];let current=null;
 for(const e of timeline){if(e.type!=='rally'||set&&e.set!==set)continue;
  const [ours,theirs]=e.score.split(':').map(Number);
  if(current&&current.set===e.set&&current.side===e.side){current.length++;current.end=e.score;}
  else {current={set:e.set,side:e.side,length:1,start:(ours-Number(e.side==='ours'))+':'+(theirs-Number(e.side==='theirs')),end:e.score};rows.push(current);}
 }
 const summary=Object.fromEntries(['ours','theirs'].map(side=>{const a=rows.filter(r=>r.side===side);return [side,{runs:a.length,max:Math.max(0,...a.map(r=>r.length)),long:a.filter(r=>r.length>=3).length,points:a.reduce((n,r)=>n+r.length,0)}];}));
 return {rows,summary};
}
/** Team comparison: actual set outcomes from every selected result, detailed
 * rally rates only from logs. Aggregate numerators, never average percentages. */
export function opponentComparison(matches,{from='',to='',min=30}={}){
 if(!Number.isInteger(min)||min<1||min>500)throw Error('Проверьте минимальную выборку');
 const groups=new Map();
 for(const m of matches){if(from&&m.date<from||to&&m.date>to)continue;const key=nameKey(m.opponent);if(!key)continue;
  if(!groups.has(key))groups.set(key,{key,name:m.opponent,matches:0,wins:0,losses:0,draws:0,setsWon:0,setsLost:0,detailed:0,...blank()});
  const r=groups.get(key),a=m.sets.filter(s=>s.ours>s.theirs).length,b=m.sets.filter(s=>s.ours<s.theirs).length;r.matches++;r.wins+=Number(a>b);r.losses+=Number(a<b);r.draws+=Number(a===b);r.setsWon+=a;r.setsLost+=b;
  if(m.detail?.mode==='dual'){r.detailed++;for(const e of replayDetailed(m.detail).timeline)if(e.type==='rally')record(r,e);}
 }
 return [...groups.values()].map(r=>({...finish(r),eligible:r.rallies>=min,serveEligible:r.serve>=min,receiveEligible:r.receive>=min})).sort((a,b)=>b.matches-a.matches||a.name.localeCompare(b.name,'ru'));
}


/** Scouting evidence: terminal placement counts and complete PRO directional
 * attempts are separate populations. A destination is not a player's position.
 * No opponent player identity is joined across matches. */
export function tacticalIntelligence(timelines,{side='theirs',set=0,min=5,kind='serve'}={}){
 if(!['ours','theirs'].includes(side)||!['serve','attack'].includes(kind)||!Number.isSafeInteger(set)||set<0||!Number.isSafeInteger(min)||min<5||min>100)throw Error('Проверьте параметры разведки');
 const source=side==='theirs'?'ours':'theirs';
 const zones=Array.from({length:6},(_,i)=>({zone:i+1,attempts:0,points:0,errors:0,continued:0,resultUnknown:0,terminal:0,matches:0}));
 const directions=Object.fromEntries(Object.keys(attackDirections).map(key=>[key,{key,attempts:0,points:0,errors:0,continued:0,resultUnknown:0}]));
 const origins=Array.from({length:6},(_,i)=>({zone:i+1,attempts:0,points:0,errors:0,continued:0,resultUnknown:0}));
 const count=(row,value)=>{row.attempts++;row[value==='point'?'points':value==='error'?'errors':value==='continue'?'continued':'resultUnknown']++;};
 let rallies=0,complete=0,conflicting=0,unknown=0,attempts=0,terminal=0,terminalUnknown=0,unknownDirection=0,unknownOrigin=0;
 for(const timeline of timelines){
  const seen=new Set();
  for(const e of timeline){
   if(e.type!=='rally'||set&&e.set!==set)continue;
   rallies++;
   const terminalKind=kind==='serve'?['ace','receiveError']:['kill','tip','defenseError'];
   if(e.side===source&&terminalKind.includes(e.kind)){
    terminal++;if(Number.isInteger(e.placement)&&e.placement>=1&&e.placement<=6)zones[e.placement-1].terminal++;else terminalUnknown++;
   }
   if(!e.captureComplete)continue;
   if(captureIssue(e)){conflicting++;continue;}
   complete++;
   for(const t of e.touches||[]){
    if(t.side!==source||t.action!==kind)continue;
    // A service/attack error may have no destination; never guess one.
    attempts++;
    if(kind==='attack'){
     if(typeof t.direction==='string'&&Object.hasOwn(directions,t.direction))count(directions[t.direction],t.result);else unknownDirection++;
     if(Number.isInteger(t.originZone)&&t.originZone>=1&&t.originZone<=6)count(origins[t.originZone-1],t.result);else unknownOrigin++;
    }
    if(!Number.isInteger(t.zone)||t.zone<1||t.zone>6){unknown++;continue;}
    const z=zones[t.zone-1];count(z,t.result);seen.add(z.zone);
   }
  }
  for(const z of seen)zones[z-1].matches++;
 }
 const rows=zones.map(z=>({...z,rate:z.attempts>=min&&z.resultUnknown===0?100*(z.points-z.errors)/z.attempts:null}));
 const eligible=rows.filter(z=>z.rate!==null).sort((a,b)=>b.rate-a.rate||a.zone-b.zone);
 const best=eligible[0],worst=eligible.at(-1),suggestions=[];
 if(best&&worst&&eligible.length>=2&&best.rate>0&&best.rate-worst.rate>=20){
  const top=eligible.filter(z=>z.rate===best.rate);
  suggestions.push({type:'comparison',zones:top.map(z=>z.zone),gap:best.rate-worst.rate,text:'Проверить направления '+top.map(z=>'P'+z.zone).join(', ')+' в следующей серии. Наблюдаемая разница эффективности не доказывает слабость соперника.'});
 }
 const max=Math.max(0,...rows.map(z=>z.terminal));
 if(max>=3)suggestions.push({type:'observed',zones:rows.filter(z=>z.terminal===max).map(z=>z.zone),text:'Повторяющиеся результативные завершения: проверьте видео и соберите полные попытки, прежде чем менять тактику.'});
 const rateFor=row=>({...row,rate:row.attempts>=min&&row.resultUnknown===0?100*(row.points-row.errors)/row.attempts:null});
 if(kind==='attack'&&source==='theirs'){
  const dominant=Object.values(directions).find(r=>r.attempts>=min&&r.attempts*5>=attempts*3);
  if(dominant)suggestions.push({type:'directionDefense',direction:dominant.key,attempts:dominant.attempts,total:attempts,
   text:'Проверьте, как закрыто это направление. Считаются все полные атаки соперника, в том числе без разметки направления. Это наблюдение, не прогноз.'});
 }
 return {side,source,kind,min,rallies,complete,conflicting,attempts,unknown,terminal,terminalUnknown,rows,suggestions,
  ...(kind==='attack'?{directions:Object.values(directions).map(rateFor),origins:origins.map(rateFor),unknownDirection,unknownOrigin}:{})};
}


/** Compare opponent phases and cycles relative to the starting lineup, not
 * player identity or court zone. Each rally belongs to exactly one phase. */
export function opponentPhaseIntelligence(timelines,{side='theirs',set=0,min=10}={}){
 if(!['ours','theirs'].includes(side)||!Number.isSafeInteger(set)||set<0||!Number.isSafeInteger(min)||min<5||min>100)throw Error('Проверьте параметры разведки');
 const phases=['serve','receive'],make=()=>({won:0,total:0}),totals=Object.fromEntries(phases.map(p=>[p,make()]));
 const cycles=Array.from({length:6},(_,i)=>({position:i+1,...Object.fromEntries(phases.map(p=>[p,make()]))}));
 const reasonsCount={};let rallies=0,unknown=0,recordedMatches=0;
 for(const timeline of timelines){
  let seen=false;
  for(const e of timeline){
   if(e.type!=='rally'||set&&e.set!==set)continue;
   seen=true;rallies++;const phase=e.before.serve===side?'serve':'receive',won=Number(e.side===side);
   totals[phase].total++;totals[phase].won+=won;
   const c=cycles[e.rotation?.[side]];if(c){c[phase].total++;c[phase].won+=won;}
   if(!won){if(e.kind==='point')unknown++;else if(isError(e.kind)&&e.actor===side)reasonsCount[e.kind]=(reasonsCount[e.kind]||0)+1;}
  }
  if(seen)recordedMatches++;
 }
 const metric=x=>({...x,rate:x.total>=min?100*x.won/x.total:null});
 const rows=cycles.map(c=>({position:c.position,...Object.fromEntries(phases.map(p=>[p,metric(c[p])]))}));
 const phaseTotals=Object.fromEntries(phases.map(p=>[p,metric(totals[p])]));
 const suggestions=[];
 for(const phase of phases){
  const eligible=rows.filter(r=>r[phase].rate!==null).sort((a,b)=>a[phase].rate-b[phase].rate||a.position-b.position);
  if(eligible.length<2)continue;
  const low=eligible[0][phase].rate,high=eligible.at(-1)[phase].rate;
  if(high-low>=20)suggestions.push({phase,positions:eligible.filter(r=>r[phase].rate===low).map(r=>r.position),gap:high-low,low,high});
 }
 const errors=Object.entries(reasonsCount).map(([kind,count])=>({kind,label:reasons[kind],count})).sort((a,b)=>b.count-a.count||a.kind.localeCompare(b.kind));
 return {side,min,rallies,recordedMatches,unknown,totals:phaseTotals,rows,errors,suggestions};
}

// Private coach overlay. A person-based measure follows their current ID;
// a placement measure stays with the marked court zone.
export const courtLayers=Object.freeze({
 lineup:'Расстановка',errors:'Ошибки игроков',points:'Результативность',weakness:'Наблюдаемые уязвимости',
 heat:'Зоны завершений',serve:'Направления подачи',attack:'Направления атаки'
});
export function courtLayerValues(state,layer,{set=0}={}){
 if(!Object.hasOwn(courtLayers,layer)||layer==='lineup')return null;
 const sides=['ours','theirs'];
 const values=Object.fromEntries(sides.map(side=>{
  const active=visibleCourtLineup(state,side),opposite=side==='ours'?'theirs':'ours';
  if(layer==='heat')return [side,scoutSummary(state.timeline,side,{set}).zones.map(n=>n||null)];
  if(layer==='serve'||layer==='attack')return [side,placementSummary(state.timeline,opposite,layer==='serve'?'ace':'kill',{set}).zones.map(n=>n||null)];
  if(layer==='weakness'){
   const rows=scoutSummary(state.timeline,side,{set,active}).rows;
   return [side,Array.from({length:6},(_,i)=>{
    const row=rows.find(x=>x.zone===i+1);
    return row?.attempts>=5&&row.misses>0&&row.success>0?Math.round(row.errorRate*100):null;
   })];
  }
  return [side,Array.from({length:6},(_,i)=>active[i]==null?null:state.sides[side].stats[active[i]]?.[layer]||null)];
 }));
 return {values,max:Math.max(1,...values.ours,...values.theirs)};
}

export {setStory} from './match-protocol.js';

/** Private, single-match action evidence. The denominator comes exclusively
 * from full, consistent logs; a known terminal error is not an attempt rate.
 * Live positions are indexed by stable match-local ID, not jersey number. */
export function tacticalVulnerabilities(timeline,{side='theirs',set=0,active=[],min=5}={}){
 const actions=['receive','defense','attack','serve'];
 if(!Array.isArray(timeline)||!['ours','theirs'].includes(side)||!Number.isSafeInteger(set)||set<0||
  !Array.isArray(active)||!Number.isSafeInteger(min)||min<5||min>100)throw Error('Проверьте параметры уязвимостей');
 const terminal={receiveError:'receive',defenseError:'defense',attackError:'attack',serveError:'serve'};
 const outcomes=new Set(['point','error','continue']);
 const blank=()=>({observedErrors:0,unattributedErrors:0,attempts:0,errors:0});
 const totals=Object.fromEntries(actions.map(action=>[action,blank()]));
 const players=new Map();
 let rallies=0,complete=0,conflicting=0;
 const row=(id,action)=>{
  if(!players.has(id))players.set(id,Object.fromEntries(actions.map(a=>[a,blank()])));
  return players.get(id)[action];
 };
 for(const e of timeline){
  if(e?.type!=='rally'||set&&e.set!==set)continue;
  rallies++;
  const lineup=e.before?.lineups?.[side]||[];
  const known=id=>typeof id==='string'&&id!==''&&lineup.includes(id);
  const ownError=Object.hasOwn(terminal,e.kind)&&e.side!==side&&(e.actor===undefined||e.actor===side);
  const action=ownError?terminal[e.kind]:null;
  const valid=e.captureComplete&&Array.isArray(e.touches)&&e.touches.length&&!captureIssue(e);
  if(e.captureComplete&&!valid)conflicting++;
  if(action){
   totals[action].observedErrors++;
   if(known(e.player))row(e.player,action).observedErrors++;
   else if(!valid)totals[action].unattributedErrors++;
  }
  if(!valid)continue;
  complete++;
  for(const t of e.touches){
   if(t.side!==side||!actions.includes(t.action)||!outcomes.has(t.result))continue;
   const aggregate=totals[t.action],personal=known(t.player)?row(t.player,t.action):null;
   aggregate.attempts++;
   if(personal)personal.attempts++;
   if(t.result!=='error')continue;
   aggregate.errors++;
   if(personal)personal.errors++;
   if(action!==t.action)aggregate.observedErrors++;
   // The terminal reason and its PRO touch may identify the same person.
   if(personal&&(action!==t.action||t.player!==e.player))personal.observedErrors++;
   if(!personal)aggregate.unattributedErrors++;
  }
 }
 const measured=r=>({...r,rate:r.attempts>=min?r.errors/r.attempts:null});
 const playersByAction=Object.fromEntries(actions.map(action=>[action,[...players].flatMap(([id,stats])=>{
  const r=stats[action];if(!r.observedErrors&&!r.attempts)return [];
  const zone=active.indexOf(id)+1;
  return [{id,zone:zone||null,...measured(r)}];
 }).sort((a,b)=>a.zone===null&&b.zone!==null?1:b.zone===null&&a.zone!==null?-1:(a.zone??0)-(b.zone??0)||a.id.localeCompare(b.id))]));
 return {rallies,complete,conflicting,min,totals:Object.fromEntries(actions.map(a=>[a,measured(totals[a])])),playersByAction};
}

export const influenceActions=Object.freeze({
 serve:'Подача',receive:'Приём',set:'Передача',attack:'Атака',block:'Блок',defense:'Защита'
});
/** No universal player score, inferred role or publication. Explicit match
 * roles and complete action samples remain separate from terminal annotations. */
export function playerInfluenceEvidence(d,timeline,{side='ours',set=0,min=5}={}){
 if(!d||!Array.isArray(timeline)||!['ours','theirs'].includes(side)||!Number.isInteger(set)||set<0||
  !Number.isInteger(min)||min<5||min>100)throw Error('Проверьте параметры вклада');
 const roster=side==='ours'?d.ourPlayers:d.awayPlayers;
 const roles=side==='ours'?new Set(liberoIds(d)):new Set(),actions=Object.keys(influenceActions);
 const fromRallies=rallySummary(timeline,set)[side].stats;
 const byPlayer=new Map(roster.map(p=>[p.id,{id:p.id,role:roles.has(p.id)?'libero':null,played:0,
  actions:Object.fromEntries(actions.map(k=>[k,{attempts:0,points:0,errors:0,continued:0}]))}]));
 let rallies=0,complete=0;
 for(const e of timeline){
  if(e?.type!=='rally'||set&&e.set!==set)continue;
  rallies++;
  const active=new Set(e.before.lineups[side].filter(Boolean));
  for(const id of active)if(byPlayer.has(id))byPlayer.get(id).played++;
  if(!e.captureComplete||captureIssue(e))continue;
  complete++;
  for(const t of e.touches||[]){
   if(t.side!==side||!active.has(t.player)||!Object.hasOwn(influenceActions,t.action)||!['point','error','continue'].includes(t.result))continue;
   const cell=byPlayer.get(t.player)?.actions[t.action];if(!cell)continue;
   cell.attempts++;
   cell[t.result==='point'?'points':t.result==='error'?'errors':'continued']++;
  }
 }
 const observed=(r,key)=>key&&r&&Object.hasOwn(r,key)?r[key]:null;
 const named={
  serve:['aces','serveErrors'],receive:[null,'receiveErrors'],set:['assists','setErrors'],
  attack:['attackKills','attackErrors'],block:['blocks',null],defense:[null,'defenseErrors']
 };
 const rows=[...byPlayer.values()].filter(r=>r.played).map(r=>{
  const stats=fromRallies[r.id];
  return {...r,actions:Object.fromEntries(actions.map(k=>{
   const [gain,loss]=named[k],a=r.actions[k];
   return [k,{...a,namedGain:observed(stats,gain),namedErrors:observed(stats,loss),
    errorRate:a.attempts>=min?a.errors/a.attempts:null}];
  }))};
 });
 return {rallies,complete,min,rows};
}
