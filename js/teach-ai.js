/* TeachAI 9.3 — deterministic evidence-based analysis of a saved match.
 * No network, persistence, inferred attempts, health data or generative model.
 * Each finding is scoped to the selected match/set and recorded evidence. */
import {replayDetailed,reasons,isError,rallySummary} from './match-protocol.js';
import {validateVolleyImport} from './volleypoint-import.js';
import {captureSummary} from './match-capture.js';
import {substitutionWindows,scoreMomentum} from './match-tactics.js';
import {archiveProjection} from './public-archive.js';
const validScore=n=>Number.isSafeInteger(n)&&n>=0&&n<=9999;
const known=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const pct=(n,d)=>d?Math.round(n/d*1000)/10:null;
const need=(v,m)=>{if(!v)throw Error(m);};
const vpKinds={attackKills:'kill',blocks:'block',aces:'ace',serveErrors:'serveError',attackErrors:'attackError',receiveErrors:'receiveError',otherErrors:'otherError',unknown:'point'};
const sourceNames={live:'TeachApp LIVE',volleypoint:'VolleyPoint PDF',manual:'Ручной результат',public:'Публичный итог'};
export const aiTopics={summary:'Итоги матча',strengths:'Что получилось?',weaknesses:'Что не получилось?',turning:'Переломные моменты',substitutions:'Что показали замены?',players:'Индивидуальный вклад',training:'Что отработать?',phases:'Подача, приём и атака',coverage:'Каких данных не хватает?'};
const topicPlan={
 serveError:['Подача','Серии подач в заданные зоны, фиксировать попадания и ошибки.'],
 receiveError:['Приём','Приём подачи с изменением направления; отмечать качество каждого приёма.'],
 attackError:['Атака','Атака по заданной цели с контролем попаданий и ошибок.'],
 defenseError:['Защита','Защита и страховка с переходом к контратаке.'],
 setError:['Передача','Передачи в согласованные зоны и связка с нападающим.'],
 netError:['Игра у сетки','Контроль техники выхода к сетке и приземления.']
};
const metricNames={serves:'Подачи',serveErrors:'Ошибки подачи',aces:'Эйсы',receptions:'Приёмы',receptionGood:'Положительный приём',attacks:'Атаки',attackKills:'Результативные атаки',blocks:'Блоки',points:'Очки',assists:'Ассисты'};
const sortCounts=map=>Object.entries(map).map(([kind,count])=>({kind,label:reasons[kind]||kind,count})).sort((a,b)=>b.count-a.count||a.kind.localeCompare(b.kind));
function validateSets(sets){need(Array.isArray(sets)&&sets.length>=1&&sets.length<=5&&sets.every(s=>validScore(s?.ours)&&validScore(s?.theirs)&&s.ours!==s.theirs),'Некорректный счёт партий');return sets.map(s=>({ours:s.ours,theirs:s.theirs}));}
function validateSequence(events,sets){
 const scores=sets.map(()=>({ours:0,theirs:0}));let last=1;
 for(const e of events){need(Number.isInteger(e.set)&&e.set>=last&&e.set<=last+1&&e.set<=sets.length&&['ours','theirs'].includes(e.side)&&Object.hasOwn(reasons,e.kind),'Нарушена история розыгрышей');last=e.set;const s=scores[e.set-1];s[e.side]++;need(s.ours===e.ours&&s.theirs===e.theirs,'История розыгрышей не соответствует счёту');}
 need(scores.every((s,i)=>s.ours===sets[i].ours&&s.theirs===sets[i].theirs),'История розыгрышей неполная');
}
const summary=sets=>sets.reduce((r,s)=>({ours:r.ours+s.ours,theirs:r.theirs+s.theirs,setsOurs:r.setsOurs+Number(s.ours>s.theirs),setsTheirs:r.setsTheirs+Number(s.theirs>s.ours)}),{ours:0,theirs:0,setsOurs:0,setsTheirs:0});
function normalize(match,publicOnly){
 const sets=validateSets(match?.sets);let source=publicOnly?'public':'manual',timeline=null,events=null;
 if(publicOnly){archiveProjection(match);}
 else if(match.detail){
  need(!match.imported,'Несовместимые источники матча');
  const r=replayDetailed(match.detail);
  need(r.finished&&JSON.stringify(r.sets.map(s=>({ours:s.ours,theirs:s.theirs})))===JSON.stringify(sets),'Нужен завершённый матч с совпадающим протоколом');
  source='live';timeline=r.timeline;events=timeline.filter(e=>e.type==='rally').map(e=>{const [ours,theirs]=e.score.split(':').map(Number);return {set:e.set,ours,theirs,side:e.side,kind:e.kind,player:e.actor==='ours'?e.player:null,assist:e.side==='ours'?e.assist:null};});
 }else if(match.imported){
  validateVolleyImport(match);source='volleypoint';
  events=match.imported.rallies.map(e=>({set:e.set,ours:e.ours,theirs:e.theirs,side:e.winner,kind:vpKinds[e.kind],player:e.playerId,assist:null}));
 }
 if(events)validateSequence(events,sets);
 return {source,sets,timeline,events};
}
function runs(events){
 const result=[];let current=null;
 for(const e of events){if(!current||current.side!==e.side||current.set!==e.set){current={set:e.set,side:e.side,count:0,from:{ours:e.ours-Number(e.side==='ours'),theirs:e.theirs-Number(e.side==='theirs')}};result.push(current);}current.count++;current.to={ours:e.ours,theirs:e.theirs};}
 return result.sort((a,b)=>b.count-a.count||a.set-b.set||a.from.ours+a.from.theirs-b.from.ours-b.from.theirs);
}
const scoreText=s=>s.ours+':'+s.theirs;
const runText=r=>'Партия '+r.set+' · '+scoreText(r.from)+' → '+scoreText(r.to)+' · '+r.count+' оч. подряд';
function playerRows(match,events,timeline,onlySet,source){
 if(source==='public')return [];
 const ids=[...new Set(Array.isArray(match.roster)?match.roster:[])],own=new Map(ids.map(id=>[id,{id,recordedPoints:0,recordedErrors:0,assists:0,attributed:0,onCourt:0,onCourtWon:0,kinds:{},lossKinds:{},stats:{}}]));
 for(const e of events||[]){const p=own.get(e.player);if(p&&e.kind!=='point'){p.attributed++;if(e.side==='ours'&&!isError(e.kind)){p.recordedPoints++;p.kinds[e.kind]=(p.kinds[e.kind]||0)+1;}if(e.side==='theirs'&&isError(e.kind)){p.recordedErrors++;p.lossKinds[e.kind]=(p.lossKinds[e.kind]||0)+1;}}if(e.assist&&e.side==='ours'&&['kill','tip'].includes(e.kind)&&own.has(e.assist))own.get(e.assist).assists++;}
 for(const e of timeline||[])if(e.type==='rally'&&(!onlySet||e.set===onlySet))for(const id of new Set(e.before.lineups.ours)){const p=own.get(id);if(p){p.onCourt++;p.onCourtWon+=Number(e.side==='ours');}}
 for(const p of own.values()){
  if(!onlySet)for(const k of Object.keys(metricNames)){if(k==='assists')continue;const n=known(match.stats?.[p.id]?.[k]);if(n!==null)p.stats[k]=n;}
  if(source==='live'||source==='volleypoint'){p.points=p.recordedPoints;p.errors=p.recordedErrors;}else{p.points=p.stats.points??null;p.errors=null;}
  p.pointsLabel=source==='manual'?'Внесённые очки':'Очки с указанным автором';p.errorsLabel='Потери с указанным автором';
  p.assists=source==='live'?p.assists:null;p.onCourt=source==='live'?p.onCourt:null;p.onCourtWon=source==='live'?p.onCourtWon:null;
  if(source==='live'&&p.onCourt===0){p.points=null;p.errors=null;p.assists=null;}
  if(source==='volleypoint'&&!p.attributed){p.points=null;p.errors=null;}
  p.positive=sortCounts(p.kinds);p.losses=sortCounts(p.lossKinds);delete p.kinds;delete p.lossKinds;
 }
 return [...own.values()].sort((a,b)=>(b.points??-1)-(a.points??-1)||a.id.localeCompare(b.id));
}
export function analyzeMatch(match,{set=0,min=10,publicOnly=false}={}){
 need(Number.isInteger(min)&&min>=5&&min<=100,'Некорректный минимум выборки');
 const n=normalize(match,publicOnly);need(Number.isInteger(set)&&set>=0&&set<=n.sets.length,'Выберите сыгранную партию');
 const chosen=n.sets.map((s,i)=>({set:i+1,...s})).filter(s=>!set||s.set===set),score=summary(chosen),total=score.ours+score.theirs,events=n.events?.filter(e=>!set||e.set===set)??null;
 const errors={},positive={},opponentPoints={};let knownWins=0,knownLosses=0,attributed=0,ownActions=0;
 for(const e of events||[]){if(e.kind==='point')continue;if(e.side==='ours')knownWins++;else knownLosses++;if(e.side==='ours'&&!isError(e.kind)||e.side==='theirs'&&isError(e.kind))ownActions++;if(e.player)attributed++;if(e.side==='theirs'&&isError(e.kind))errors[e.kind]=(errors[e.kind]||0)+1;if(e.side==='ours'&&!isError(e.kind))positive[e.kind]=(positive[e.kind]||0)+1;if(e.side==='theirs'&&!isError(e.kind))opponentPoints[e.kind]=(opponentPoints[e.kind]||0)+1;}
 const ownErrors=sortCounts(errors),ownPositive=sortCounts(positive),opp=sortCounts(opponentPoints),coverage={total,recorded:events?.length??0,known:knownWins+knownLosses,knownWins,knownLosses,unknown:total-knownWins-knownLosses,attributed,ownActions,complete:null};
 const facts=[],strengths=[],weaknesses=[],recommendations=[],limitations=[];
 const add=(arr,title,evidence)=>arr.push({title,evidence});
 add(facts,'Счёт',score.setsOurs+':'+score.setsTheirs+' по партиям · мячи '+score.ours+':'+score.theirs);
 if(chosen.length>1){const best=chosen.reduce((a,b)=>b.ours-b.theirs>a.ours-a.theirs?b:a),worst=chosen.reduce((a,b)=>b.ours-b.theirs<a.ours-a.theirs?b:a);add(facts,'Разница по партиям','Наибольшая: П'+best.set+' '+scoreText(best)+'; наименьшая: П'+worst.set+' '+scoreText(worst));}
 if(!events){limitations.push('Есть только итоговый счёт и, если внесены, личные показатели. Причины, ход розыгрышей, замены и эффективность элементов по этому источнику недоступны.');}
 if(events&&coverage.known<total)limitations.push('Причина известна для '+coverage.known+'/'+total+' очков; неотмеченные причины не считаются ошибками.');
 if(events&&coverage.knownLosses<min)limitations.push('Известных причин проигранных очков: '+coverage.knownLosses+' (минимум для выводов '+min+').');
 if(ownPositive.length&&knownWins>=min&&knownWins/Math.max(1,score.ours)>=.7){const max=ownPositive[0].count;if(max>=3)add(strengths,'Отмеченные результативные действия',ownPositive.filter(r=>r.count===max).map(r=>r.label+' '+r.count).join(' · ')+'; '+knownWins+'/'+score.ours+' выигранных очков с причиной. Это не эффективность попыток.');}
 if(ownErrors.length&&knownLosses>=min&&knownLosses/Math.max(1,score.theirs)>=.7){const max=ownErrors[0].count;if(max>=3)add(weaknesses,'Повторяющиеся собственные ошибки',ownErrors.filter(r=>r.count===max).map(r=>r.label+' '+r.count).join(' · ')+'; '+knownLosses+'/'+score.theirs+' проигранных очков с причиной.');for(const r of ownErrors.filter(r=>r.count>=3&&Object.hasOwn(topicPlan,r.kind)).slice(0,3)){const [title,action]=topicPlan[r.kind];recommendations.push({kind:r.kind,title,action,evidence:r.count+' отмеченных потерь из '+score.theirs+' проигранных очков; не доля ошибок от попыток'});}}
 let phase=null,capture=null,subs=[],turning=[],close=null;
 if(events){const ranked=runs(events);for(const side of ['ours','theirs']){const r=ranked.find(x=>x.side===side);if(r&&r.count>=3)turning.push({...r,text:runText(r)});}if(!turning.length)limitations.push('В выбранном отрезке нет серии из трёх и более очков.');}
 if(n.timeline){
  const r=rallySummary(n.timeline,set).ours;phase={serve:{won:r.onServe,total:r.serve,rate:pct(r.onServe,r.serve)},receive:{won:r.receiveWon,total:r.receive,rate:pct(r.receiveWon,r.receive)}};
  if(phase.serve.total>=min&&phase.receive.total>=min){const gap=phase.serve.rate-phase.receive.rate;if(Math.abs(gap)>=15)add(weaknesses,'Различие игровых фаз','На своей подаче '+phase.serve.won+'/'+phase.serve.total+'; на приёме '+phase.receive.won+'/'+phase.receive.total+'. Разница '+Math.round(Math.abs(gap))+' п.п. Это сравнение розыгрышей, не причина проигрыша.');}
  const c=captureSummary(n.timeline,{set});coverage.complete=c.complete;
  capture=Object.fromEntries(['attackEfficiency','serveEfficiency','positiveReceive','perfectReceive','defenseConversion'].map(k=>[k,{...c[k],eligible:c[k].total>=min&&c[k].value!==null}]));
  if(c.complete!==total)limitations.push('Полностью записанных непротиворечивых розыгрышей PRO: '+c.complete+'/'+total+'. Эффективность элементов считается только на них.');
  subs=substitutionWindows(n.timeline,{set,window:5}).filter(r=>r.side==='ours').map(r=>({...r,delta:r.delta===null?null:Math.round(r.delta*10)/10}));
  const parts=chosen.map(s=>{const seq=[{ours:0,theirs:0},...events.filter(e=>e.set===s.set).map(e=>({ours:e.ours,theirs:e.theirs}))];return scoreMomentum(seq,match.detail.bestOf>1&&s.set===match.detail.bestOf?match.detail.decider:match.detail.target);});
  close=parts.reduce((a,r)=>({won:a.won+r.closeWon,total:a.total+r.closeTotal}),{won:0,total:0});
  if(close.total>=min&&close.won/close.total<.4){add(weaknesses,'Близкие концовки','Выиграно '+close.won+'/'+close.total+' розыгрышей при разнице до 2 очков в последних пяти очках до цели.');recommendations.push({kind:'close',title:'Концовки',action:'Игровые отрезки с равного счёта в концовке; фиксировать исходы.',evidence:close.won+'/'+close.total+' выигранных близких розыгрышей'});}
 }else if(events){limitations.push('VolleyPoint содержит последовательность счёта, но не полный контекст подачи, замен и всех касаний. Эти показатели не восстанавливаются по догадке.');}
 if(!recommendations.length)recommendations.push({kind:'data',title:'Уточнить данные',action:'Проверьте протокол и разметку видео; затем выберите упражнения с тренером.',evidence:'Недостаточно повторяющихся и достаточно подробно отмеченных причин для адресной рекомендации.'});
 if(set&&n.source==='manual')limitations.push('Личные итоговые показатели не разбиваются по партиям.');
 const players=playerRows(match,events,n.timeline,set,n.source);
 if(events&&coverage.attributed<coverage.ownActions)limitations.push('Автор своей команды отмечен в '+coverage.attributed+' из '+coverage.ownActions+' известных собственных результативных действий и ошибок; личные количества относятся только к указанным авторам.');
 return {source:n.source,sourceLabel:sourceNames[n.source],opponent:String(match.opponent??'').slice(0,100),date:publicOnly?new Date(match.startedAt).toISOString().slice(0,10):String(match.date??''),set,min,sets:chosen,score,coverage,facts,strengths,weaknesses,ownErrors,ownPositive,opponentPoints:opp,phase,capture,subs,turning,close,players,recommendations,limitations};
}
export function analyzePublicResult(row,options={}){return analyzeMatch(row,{...options,publicOnly:true});}
const rowText=rows=>rows.map(r=>r.title+': '+r.evidence).join('\n');
const countsText=rows=>rows.map(r=>r.label+' — '+r.count).join('; ');
export function playerAnswer(report,id){const p=report.players.find(x=>x.id===id);if(!p)return {title:'Игрок не найден',text:'Выберите участника этого матча.'};const lines=[p.pointsLabel+': '+(p.points??'нет данных'),p.errorsLabel+': '+(p.errors??'нет данных'),'Отмеченные ассисты: '+(p.assists??'нет данных')];if(p.onCourt!==null)lines.push('На площадке: '+p.onCourt+' розыгрышей; команда выиграла '+p.onCourtWon+'. Это не личный вклад.');if(p.positive.length)lines.push('Результативные действия: '+countsText(p.positive));if(p.losses.length)lines.push('Отмеченные потери: '+countsText(p.losses));if(Object.keys(p.stats).length)lines.push('Внесённые показатели всего матча: '+Object.entries(p.stats).map(([k,v])=>metricNames[k]+' '+v).join('; '));lines.push('Отсутствие отметки не доказывает отсутствие действия. Не является общей оценкой игрока.');return {title:'Индивидуальный разбор',text:lines.join('\n')};}
export function aiAnswer(report,question,{playerId=null}={}){
 const q=String(question??'').trim().toLocaleLowerCase('ru').slice(0,300);
 let topic=Object.hasOwn(aiTopics,q)?q:null;
 if(!topic){const patterns=[['substitutions',/замен/],['turning',/перелом|серии|серия|камб[эе]к|ход матча|концовк/],['players',/игрок|спортсмен|mvp|лучши[йея]|ассист/],['coverage',/данн|достовер|покрыт|полнот/],['training',/тренир|отработ|упражнен|улучш/],['weaknesses',/проигр|ошиб|слаб|не получ|причин/],['phases',/подач|при[её]м|атак|эффективност|защит|съ[её]м/],['strengths',/сильн|получилось|выигр|побед|плюс/],['summary',/итог|сч[её]т|результат|разбор|анализ|сколько очков/]];topic=patterns.find(([,p])=>p.test(q))?.[0]??null;}
 if(playerId&&['players','phases','weaknesses','strengths'].includes(topic))return {topic,...playerAnswer(report,playerId)};
 if(!topic)return {topic:null,title:'Вопрос вне доступного анализа',text:'Я отвечаю только по зарегистрированным данным выбранного матча. Выберите тему: '+Object.values(aiTopics).join(', ')+'.'};
 const text={
 summary:()=>rowText(report.facts)+'\n'+report.sourceLabel+' · известных причин '+report.coverage.known+'/'+report.coverage.total+'.',
 strengths:()=>rowText(report.strengths)||(report.ownPositive.length?'Отмеченные действия: '+countsText(report.ownPositive)+'. Выборка или полнота недостаточна для сильного вывода.':'Нет достаточных сведений о результативных действиях.'),
 weaknesses:()=>[rowText(report.weaknesses),report.ownErrors.length?'Отмеченные ошибки: '+countsText(report.ownErrors)+'. Причины не доказывают, почему команда проиграла матч.':'Нет записанных собственных ошибок; это не означает, что их не было.'].filter(Boolean).join('\n'),
 turning:()=>[report.turning.length?report.turning.map(r=>(r.side==='ours'?'Наши: ':'Соперник: ')+r.text).join('\n')+'\nЭто серии счёта, не доказанная причина результата.':'Нет достаточной последовательности для выделения серий.',report.close?.total?'Близкие концовки: '+report.close.won+'/'+report.close.total+' выигранных розыгрышей.':''].filter(Boolean).join('\n'),
 substitutions:()=>report.subs.length?report.subs.map(r=>'Партия '+r.set+' · '+r.score+' · до '+r.before.won+'/'+r.before.total+', после '+r.after.won+'/'+r.after.total+(r.delta===null?' · неполное окно':' · '+r.delta+' п.п.')).join('\n')+'\nОкно до и после замены — не её причинный эффект.':'Нет записанных замен нашей команды в выбранном отрезке или контекст недоступен.',
 players:()=>report.players.length?'Личные показатели доступны в разделе «Игроки». '+report.players.filter(p=>p.points!==null).length+' из '+report.players.length+' игроков имеют данные об очках. Выберите игрока для конкретного ответа. Очки не являются общей оценкой игрока.':'Личные данные по этому источнику недоступны.',
 training:()=>report.recommendations.map(r=>r.title+': '+r.action+' Основание: '+r.evidence+'.').join('\n'),
 phases:()=>[report.phase?'На своей подаче '+report.phase.serve.won+'/'+report.phase.serve.total+'; на приёме '+report.phase.receive.won+'/'+report.phase.receive.total+' выигранных розыгрышей.':'Нет последовательности подающей стороны.',...Object.entries(report.capture||{}).map(([k,v])=>({attackEfficiency:'Эффективность атаки',serveEfficiency:'Эффективность подачи',positiveReceive:'Положительный приём',perfectReceive:'Идеальный приём',defenseConversion:'Конверсия защиты'})[k]+': '+(v.eligible?v.value.toFixed(1)+'% ('+v.n+'/'+v.total+')':'нет достаточной полной выборки ('+v.total+')')),report.ownPositive.length?'Отмеченные действия: '+countsText(report.ownPositive)+'.':'',report.ownErrors.length?'Отмеченные ошибки: '+countsText(report.ownErrors)+'.':'','Число отмеченных ошибок не равно эффективности попыток.'].filter(Boolean).join('\n'),
 coverage:()=>['Источник: '+report.sourceLabel,...report.limitations].join('\n')
 }[topic]();
 return {topic,title:aiTopics[topic],text};
}
export function aiReportText(report,{players=false,names={}}={}){
 const lines=['TeachAI · Тренерский отчёт','Соперник: '+report.opponent+' · '+report.date,'Источник: '+report.sourceLabel+(report.set?' · Партия '+report.set:''),'Локальный анализ по правилам, не заключение ИИ-модели.','',rowText(report.facts),'','Что получилось',aiAnswer(report,'strengths').text,'','Что проверить',aiAnswer(report,'weaknesses').text,'','Переломные моменты',aiAnswer(report,'turning').text,'','Игровые фазы',aiAnswer(report,'phases').text,'','Замены',aiAnswer(report,'substitutions').text,'','Следующая тренировка',aiAnswer(report,'training').text,'','Качество данных',aiAnswer(report,'coverage').text];
 if(players){lines.push('','Игроки (внутренний отчёт)',...report.players.map(p=>(Object.hasOwn(names,p.id)?String(names[p.id]):'Игрок')+' · '+p.pointsLabel.toLocaleLowerCase('ru')+' '+(p.points??'нет данных')+' · '+p.errorsLabel.toLocaleLowerCase('ru')+' '+(p.errors??'нет данных')+' · ассисты '+(p.assists??'нет данных')));}
 return lines.join('\n');
}
