import {studioIcon,studioTeamCrest} from '../coach-studio-design.js';
import {compareTeachMatches,scoutTeachOpponent} from '../teach-ai-scout.js';
import {analyzeMatch,aiTopics,aiAnswer,aiReportText} from '../teach-ai.js';
import {teachAiCloudConfig} from '../teach-ai-cloud-config.js';
import {cloudPacket,fetchCloudSelection,cloudFocus} from '../teach-ai-cloud.js';
import {el,openCoachWorkspace,closeSheet,toast,downloadBlob} from '../ui.js';
import {openTrainingDraft} from './match-tactics.js';
const p=text=>el('p',{text}),btn=(text,onclick,kind='')=>el('button',{type:'button',class:'btn wide '+kind,text,onclick});
const card=(title,children)=>el('section',{class:'card-block coach-card'},[el('h3',{text:title}),...children]);
const stack=children=>el('div',{class:'coach-form teach-ai'},children);
const field=(name,node)=>{if(!node.hasAttribute('aria-label'))node.setAttribute('aria-label',name);return el('label',{class:'field'},[el('span',{text:name}),node]);};
const select=(options,value)=>{const n=el('select',{},options.map(([v,text])=>el('option',{value:String(v),text})));n.value=String(value);return n;};
const measure=(n,total)=>total?n+'/'+total+' ('+Math.round(100*n/total)+'%)':'—';
const label=(players,id)=>{const p=players.find(x=>x.id===id);return p?(p.number!=null?'№'+p.number+' ':'')+p.name:'Игрок из истории';};
const rows=(items,empty)=>items.length?items.map(r=>el('div',{class:'teach-ai-finding'},[el('strong',{text:r.title}),p(r.evidence)])):[p(empty)];
const details=(title,children)=>el('details',{class:'teach-ai-details'},[el('summary',{text:title}),...children]);
const aiHead=title=>el('header',{class:'cs-v5-workspace-head cs-v5-ai-head'},[studioIcon('spark'),el('h2',{text:title}),el('span',{class:'cs-v5-ai-local',text:'Локальный анализ'})]);
const aiSection=(kind,title,children)=>el('section',{class:'teach-ai-finding cs-v5-ai-section','data-kind':kind},[el('h3',{text:title}),...children]);
function aiScore(match,view,report){
 const team=view.team?.name||match.detail?.teamName||'Наша команда',opponent=match.opponent||'Соперник';
 const shield=name=>{const crest=studioTeamCrest(name);return el('div',{class:'cs-v5-ai-team'},[crest?el('img',{src:crest,alt:'',width:36,height:36}):studioIcon('crest'),el('strong',{text:name})]);};
 const score=report.score;
 return el('section',{class:'cs-v5-ai-result','aria-label':'Спортивный результат'},[
  el('div',{class:'cs-v5-ai-result-meta'},[el('small',{text:'Итог'+(report.set?' выбранной партии':' матча')}),el('small',{text:[match.date,match.competition,report.sourceLabel].filter(Boolean).join(' · ')})]),
  el('div',{class:'cs-v5-ai-scoreline'},[shield(team),el('div',{class:'cs-v5-ai-score-value'},[
   el('strong',{class:'teach-ai-score','aria-label':'Счёт по партиям',text:score.setsOurs+':'+score.setsTheirs}),el('small',{text:'Мячи '+score.ours+':'+score.theirs})]),shield(opponent)])]);
}
export function aiEvidence(report){
 const coverage=report.coverage,attack=report.ownPositive.find(x=>x.kind==='kill');
 return el('div',{class:'cs-v5-ai-evidence'},[
  el('div',{},[el('small',{text:'Известные причины:'}),el('strong',{text:(coverage.total?' '+coverage.known+'/'+coverage.total:' —')}),el('small',{text:coverage.total?'Отмечено в протоколе':'Нет последовательности розыгрышей'})]),
  el('div',{},[el('small',{text:'Результативные атаки'}),el('strong',{text:attack?String(attack.count):'—'}),el('small',{text:'Только отмеченные действия · не эффективность'})])]);
}
export function openTeachAI(match,view,back=closeSheet){
 const players=view.players||[],names=Object.fromEntries(players.map(x=>[x.id,label(players,x.id)])),part=select([[0,'Весь матч'],...match.sets.map((_,i)=>[i+1,'Партия '+(i+1)])],0),min=select([[5,'5 наблюдений'],[10,'10 наблюдений'],[20,'20 наблюдений']],10);
 const player=select([['','Вся команда'],...(match.roster||[]).map(id=>[id,label(players,id)])],'');
 const body=el('div',{class:'coach-stack teach-ai-body'}),q=el('input',{type:'search',maxlength:300,placeholder:'Например: что показали замены?','aria-label':'Вопрос по матчу'}),answer=el('div',{class:'teach-ai-answer','role':'status','aria-live':'polite'});let report=null,lastQuestion='summary',cloudRevision=0;
 const cloudOut=el('div',{class:'teach-ai-answer','role':'status'});
 const token=el('input',{type:'password',autocomplete:'off',maxlength:128,'aria-label':'Ключ тестовой модели'}),consent=el('input',{type:'checkbox'});
 const modelButton=btn('Выделить приоритеты с моделью',async()=>{if(!report||!teachAiCloudConfig||modelButton.disabled||!consent.checked)return;const revision=++cloudRevision,original=report,secret=token.value;token.value='';consent.checked=false;modelButton.disabled=true;cloudOut.textContent='Запрос к тестовой модели…';try{const packet=cloudPacket(original,cloudFocus(aiAnswer(original,lastQuestion).topic)),result=await fetchCloudSelection(packet,{origin:teachAiCloudConfig.origin,token:secret,confirmed:true});if(revision!==cloudRevision||report!==original||!cloudOut.isConnected)return;cloudOut.replaceChildren(el('strong',{text:'Модель выбрала разделы; факты проверены локально'}),...result.topics.map(topic=>{const a=aiAnswer(original,topic);return el('div',{class:'teach-ai-finding'},[el('strong',{text:a.title}),p(a.text)]);}));}catch(e){if(revision===cloudRevision&&cloudOut.isConnected)cloudOut.textContent=(e?.message==='Лимит запросов модели исчерпан'?e.message+'.':'Тестовая модель недоступна.')+' Локальный отчёт сохранён.';}finally{modelButton.disabled=false;}},'primary');
 const reply=question=>{if(!report)return;lastQuestion=question;const r=aiAnswer(report,question,{playerId:player.value||null});answer.replaceChildren(el('strong',{text:r.title}),p(r.text));};
 const question=btn('Спросить',()=>reply(q.value),'primary');q.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();reply(q.value);}});
 const exportReport=(includePlayers=false)=>{if(!report)return;try{downloadBlob(new Blob([aiReportText(report,{players:includePlayers,names})],{type:'text/plain;charset=utf-8'}),'teachai-match-report.txt');}catch(e){toast(e.message);}};
 function draw(){
  cloudRevision++;cloudOut.replaceChildren();consent.checked=false;
  try{
   report=analyzeMatch(match,{set:Number(part.value),min:Number(min.value)});const r=report;
   const playerList=r.players.map(x=>el('article',{class:'teach-ai-finding'},[el('strong',{text:label(players,x.id)}),p(x.pointsLabel+': '+(x.points??'—')+' · '+x.errorsLabel.toLocaleLowerCase('ru')+': '+(x.errors??'—')+' · ассисты: '+(x.assists??'—')),x.positive.length?p('Результативные действия: '+x.positive.map(r=>r.label+' '+r.count).join(' · ')):null,x.losses.length?p('Отмеченные потери: '+x.losses.map(r=>r.label+' '+r.count).join(' · ')):null,x.onCourt!==null?p('На площадке: '+x.onCourt+' розыгрышей · выиграно '+measure(x.onCourtWon,x.onCourt)+'. Не индивидуальный вклад.'):null,Object.keys(x.stats).length?details('Внесённая статистика всего матча',Object.entries(x.stats).map(([k,v])=>p(({serves:'Подачи',serveErrors:'Ошибки подачи',aces:'Эйсы',receptions:'Приёмы',receptionGood:'Положительные приёмы',attacks:'Атаки',attackKills:'Результативные атаки',blocks:'Блоки',points:'Очки'})[k]+' · '+v))):null]));
   const subList=r.subs.map(s=>el('article',{class:'teach-ai-finding'},[el('strong',{text:'Партия '+s.set+' · '+s.score}),p(label(players,s.out)+' → '+label(players,s.in)),p('До '+measure(s.before.won,s.before.total)+' · после '+measure(s.after.won,s.after.total)),p(s.delta===null?'Неполное окно: сравнение не рассчитано.':(s.delta>0?'+':'')+s.delta+' п.п. · 5 розыгрышей до и после. Не причинный эффект.')]));
   const phases=r.phase?card('Игровые фазы',[p('На своей подаче: '+measure(r.phase.serve.won,r.phase.serve.total)),p('На приёме: '+measure(r.phase.receive.won,r.phase.receive.total)),...Object.entries(r.capture).map(([k,v])=>p(({attackEfficiency:'Эффективность атаки',serveEfficiency:'Эффективность подачи',positiveReceive:'Положительный приём',perfectReceive:'Идеальный приём',defenseConversion:'Конверсия защиты'})[k]+': '+(v.eligible?Math.round(v.value*10)/10+'% · '+v.n+'/'+v.total:'— · выборка '+v.total)))]):null;
   body.replaceChildren(aiScore(match,view,r),aiEvidence(r),
    ...(r.facts.length>1?[aiSection('evidence','Сравнение партий',rows(r.facts.slice(1),'Выбранная партия'))]:[]),
    aiSection('finding','Что получилось',rows(r.strengths,'Недостаточно данных для уверенного вывода.')),
    aiSection('limit','Что проверить',rows(r.weaknesses,'Недостаточно данных для адресного вывода.')),
    card('Переломные моменты',[...r.turning.map(x=>p((x.side==='ours'?'Наши: ':'Соперник: ')+x.text)),!r.turning.length?p('Нет доступных серий из трёх очков.'):null,r.close?.total?p('Близкие концовки: '+measure(r.close.won,r.close.total)+' выигранных розыгрышей.'):null,p('Серия счёта не доказывает причину результата.')]),phases,
    details('Отмеченные причины очков и потерь',[...r.ownPositive.map(x=>p(x.label+' · '+x.count)),...r.ownErrors.map(x=>p(x.label+' · '+x.count)),...r.opponentPoints.map(x=>p('Соперник: '+x.label+' · '+x.count)),p('Без знаменателя попыток эти количества не являются эффективностью.')]),
    details('Игроки · '+r.players.length,[...playerList,!playerList.length?p('Нет доступной личной статистики.'):null,p('— означает, что показатель не зарегистрирован; не оценка спортсмена.')]),
    details('Замены · '+r.subs.length,[...subList,!subList.length?p('Нет зарегистрированных замен нашей команды в этом отрезке.'):null]),
    aiSection('recommendation','Следующая тренировка',[...(!r.recommendations.length?[p('При следующем матче фиксируйте причины розыгрышей и число попыток: пока данных для адресной рекомендации недостаточно.')]:[]),...r.recommendations.map(x=>el('div',{class:'teach-ai-finding'},[el('strong',{text:x.title}),p(x.action),p('Основание: '+x.evidence)])),!setOnly()&&!view.archived&&(match.detail||match.imported)?btn('Подобрать упражнения / конспект',()=>openTrainingDraft(match,()=>openTeachAI(match,view,back),{teachAiMin:r.min}),'primary'):null]),
    details('Качество и ограничения данных',[...r.limitations.map(p),!r.limitations.length?p('Последовательность проверена. Выводы относятся только к выбранному матчу.'):null]),
    card('Отчёт тренера',[p('Файл сохраняется на устройстве. Имена игроков по умолчанию не включаются.'),btn('Скачать отчёт TXT',()=>exportReport()),btn('Скачать внутренний отчёт с игроками',()=>exportReport(true))]));
   question.disabled=false;reply(lastQuestion);
  }catch(e){report=null;question.disabled=true;answer.replaceChildren();body.replaceChildren(card('Анализ недоступен',[p(e.message)]));}
 }
 function setOnly(){return Number(part.value)!==0;}
 part.onchange=min.onchange=draw;player.onchange=()=>reply('players');draw();
 openCoachWorkspace('ai',stack([aiHead('Разбор матча'),field('Партия',part),details('Настройки достаточности данных',[field('Минимальная выборка',min),p('Порог влияет на выводы, но не меняет исходные данные.')]),body,card('Вопрос по матчу',[el('div',{class:'teach-ai-topics'},Object.entries(aiTopics).map(([k,v])=>btn(v,()=>reply(k)))),field('Игрок для индивидуального вопроса',player),field('Задайте вопрос',q),question,answer,p('Ответы формируются из проверенных показателей и поддерживаемых тем. Это не свободный чат с языковой моделью.')]),teachAiCloudConfig?details('Тестовый контур языковой модели',[p('Передаются только агрегированные числовые показатели и фиксированная тема: без имён, номера игроков, дат, идентификаторов и текста вопросов. Сводка всё равно может быть сопоставлена с известной игрой. Модель выбирает только разделы, а факты отображаются локально. Общий предел: 20 запросов в сутки и 200 в месяц (UTC).'),field('Ключ тестовой модели',token),field('Разрешаю отправить сводку выбранного отрезка',consent),modelButton,cloudOut]):null,btn('Назад',back)]),{fullHeight:true});
}
export function openTeachAIHub(view,back=closeSheet){
 const query=el('input',{type:'search',placeholder:'Соперник или дата','aria-label':'Поиск матча TeachAI'}),source=select([['all','Все источники'],['live','TeachApp LIVE'],['volleypoint','VolleyPoint PDF'],['manual','Ручной результат']],'all'),out=el('div',{class:'coach-stack'});let limit=30;
 const matches=(view.matches||[]).filter(m=>Array.isArray(m.sets)&&m.sets.length).slice().sort((a,b)=>b.date.localeCompare(a.date)||String(a.id).localeCompare(String(b.id)));
 const kind=m=>m.detail?'live':m.imported?'volleypoint':'manual';
 const names={live:'LIVE',volleypoint:'PDF',manual:'Результат'};
 const open=m=>openTeachAI(m,view,()=>openTeachAIHub(view,back));
 const headline=el('div',{class:'coach-stack'});
 function showHeadline(recent){
  let summary=null;
  if(recent)try{summary=analyzeMatch(recent,{set:0,min:10});}catch{/* Keep the protocol selector usable. */}
  const fact=summary?.strengths[0];
  const rec=summary?.recommendations[0];
  headline.replaceChildren(...(summary?[aiScore(recent,view,summary),aiEvidence(summary),
   fact?aiSection('finding','Наблюдение',[el('strong',{text:fact.title}),details('Основание и ограничения',[p(fact.evidence)])]):null,
   aiSection('recommendation','Следующая тренировка',rec?[el('strong',{text:rec.title}),p(rec.action),details('На каких данных основано',[p(rec.evidence),p('Рекомендация относится к этому протоколу; причинный эффект не установлен.')])]:[p('Чтобы получить адресную рекомендацию, фиксируй причины розыгрышей и число попыток.')]),
   btn('Открыть разбор',()=>open(recent),'primary')]:[aiSection('limit','Начни с протокола',[p(recent?'Не удалось построить сводку. Выбери другой сохранённый матч.':'Нет завершённого матча по выбранному источнику.')])]).filter(Boolean));
 }
 function draw(){
  const q=query.value.trim().toLocaleLowerCase('ru'),rows=matches.filter(m=>(source.value==='all'||kind(m)===source.value)&&(!q||(m.opponent+' '+m.date).toLocaleLowerCase('ru').includes(q)));
  showHeadline(rows[0]);
  out.replaceChildren(el('small',{role:'status',text:'Найдено: '+rows.length}));
  if(rows.length)out.append(el('ol',{class:'cs-ai-recent'},rows.slice(0,limit).map(m=>el('li',{},[btn(m.date+' · '+m.opponent+' · '+names[kind(m)],()=>open(m))]))));
  if(rows.length>limit)out.append(btn('Показать ещё',()=>{limit+=30;draw();}));
  if(!rows.length)out.append(p('Нет завершённых матчей по фильтру.'));
 }
 query.oninput=source.onchange=()=>{limit=30;draw();};draw();
 const history=details('Протоколы · '+matches.length,[field('Источник',source),field('Поиск',query),out]);
 history.classList.add('cs-v5-ai-history');history.open=globalThis.matchMedia?.('(min-width: 861px)').matches??false;
 const hub=stack([aiHead('TeachAI · Анализ матчей'),el('div',{class:'cs-ai-workspace'},[
  el('div',{class:'coach-stack'},[headline,aiSection('action','Подготовка к матчу',[btn('Сравнение матчей',()=>openTeachAIComparison(view,()=>openTeachAIHub(view,back))),btn('Тактическая разведка',()=>openTeachAIScout(view,()=>openTeachAIHub(view,back)))])]),history]),btn('Назад',back)]);
 hub.classList.add('cs-ai-hub');openCoachWorkspace('ai',hub,{fullHeight:true});
}

export function openTeachAIComparison(view,back=closeSheet){
 const matches=(view.matches||[]).filter(m=>Array.isArray(m.sets)&&m.sets.length).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
 const choices=matches.map((m,i)=>[i,m.date+' · '+m.opponent]);
 const a=select(choices,0),b=select(choices,matches.length>1?1:0),sa=select([[0,'Весь матч']],0),sb=select([[0,'Весь матч']],0),min=select([[5,'5'],[10,'10'],[20,'20']],10);
 const out=el('div',{class:'coach-stack','aria-live':'polite'});
 const metric=v=>v.rate===null?'— (выборка '+v.total+')':v.rate+'% · '+v.n+'/'+v.total;
 function reset(sel,m){sel.replaceChildren(...[[0,'Весь матч'],...(m?.sets||[]).map((_,i)=>[i+1,'Партия '+(i+1)])].map(([value,text])=>el('option',{value:String(value),text})));sel.value='0';}
 function draw(){try{const r=compareTeachMatches(matches[Number(a.value)],matches[Number(b.value)],{setA:Number(sa.value),setB:Number(sb.value),min:Number(min.value)});out.replaceChildren(card('Сравнение А → Б',[p(r.a.sourceLabel+' · '+r.a.score.ours+':'+r.a.score.theirs+' / '+r.b.sourceLabel+' · '+r.b.score.ours+':'+r.b.score.theirs),...r.rows.map(x=>el('div',{class:'teach-ai-finding'},[el('strong',{text:x.label}),p('А: '+metric(x.a)+' · Б: '+metric(x.b)),p(x.delta===null?'Разница недоступна':(x.delta>0?'+':'')+x.delta+' п.п.')])),details('Ограничения',r.limitations.map(p))]));}catch(e){out.replaceChildren(p(e.message));}}
 a.onchange=()=>{reset(sa,matches[Number(a.value)]);draw();};b.onchange=()=>{reset(sb,matches[Number(b.value)]);draw();};sa.onchange=sb.onchange=min.onchange=draw;reset(sa,matches[0]);reset(sb,matches[matches.length>1?1:0]);draw();
 openCoachWorkspace('ai',stack([el('h2',{text:'TeachAI · Сравнение матчей'}),p('Можно сравнить два матча или разные партии одной встречи.'),field('Матч А',a),field('Отрезок А',sa),field('Матч Б',b),field('Отрезок Б',sb),details('Настройки',[field('Минимум наблюдений',min)]),out,btn('Назад',back)]),{fullHeight:true});
}
export function openTeachAIScout(view,back=closeSheet){
 const matches=view.matches||[],names=[...new Set(matches.filter(m=>Array.isArray(m.sets)&&m.sets.length&&String(m.opponent??'').trim()).map(m=>m.opponent))].sort((a,b)=>a.localeCompare(b,'ru'));
 const opponent=select(names.map(n=>[n,n]),names[0]??''),before=el('input',{type:'date','aria-label':'Дата следующей игры'}),min=select([[5,'5'],[10,'10'],[20,'20']],10),out=el('div',{class:'coach-stack','aria-live':'polite'});
 function draw(){try{const r=scoutTeachOpponent(matches,{opponent:opponent.value,before:before.value,min:Number(min.value)});out.replaceChildren(card('История встреч',[p('Матчи '+r.matches+' · LIVE '+r.liveMatches),p('Победы '+r.summary.wins+' · поражения '+r.summary.losses+' · равные итоги '+r.summary.draws),p('Мячи '+r.summary.ours+':'+r.summary.theirs),p('Исключено: некорректных '+r.rejected+', дублей '+r.duplicates+', без даты '+r.undated),details('Матчи выборки',r.reports.map(x=>p(x.date+' · '+x.sourceLabel+' · '+x.score.setsOurs+':'+x.score.setsTheirs)))]),card('Фазы соперника',r.phases.map(x=>p((x.key==='serve'?'Своя подача':'Приём')+': '+(x.rate===null?'—':Math.round(x.rate*10)/10+'%')+' · '+x.won+'/'+x.total+' · матчей '+x.matches))),card('Подготовка к следующей игре',[el('strong',{text:r.outlook.title}),p(r.outlook.text),...r.recommendations.map(x=>el('div',{class:'teach-ai-finding'},[el('strong',{text:x.title}),p(x.evidence),p(x.action)]))]),...r.zones.map(z=>details((z.side==='theirs'?'Наши действия: ':'Действия соперника: ')+(z.kind==='serve'?'направления подачи':'направления атаки'),[p('Полные розыгрыши '+z.complete+'/'+z.rallies+' · попытки '+z.attempts+' · без направления '+z.unknown),...z.rows.map(x=>p('P'+x.zone+' · '+(x.rate===null?'—':Math.round(x.rate*10)/10+'%')+' · очки/ошибки '+x.points+'/'+x.errors+' · '+x.attempts+' попыток · '+x.matches+' матчей · завершения '+x.terminal)),p('Завершения без зоны: '+z.terminalUnknown)])),details('Ограничения',r.limitations.map(p)));}catch(e){out.replaceChildren(p(e.message));}}
 opponent.onchange=before.onchange=min.onchange=draw;draw();
 openCoachWorkspace('ai',stack([el('h2',{text:'TeachAI · Тактическая разведка'}),p('История завершённых матчей команды. Без сетевых запросов и выдуманной вероятности победы.'),field('Соперник',opponent),field('Дата следующей игры (необязательно)',before),details('Настройки',[field('Минимум наблюдений',min)]),out,btn('Назад',back)]),{fullHeight:true});
}
