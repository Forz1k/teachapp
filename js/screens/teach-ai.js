import {analyzeMatch,aiTopics,aiAnswer,aiReportText} from '../teach-ai.js';
import {teachAiCloudConfig} from '../teach-ai-cloud-config.js';
import {cloudPacket,fetchCloudSelection} from '../teach-ai-cloud.js';
import {el,openSheet,closeSheet,toast,downloadBlob} from '../ui.js';
import {openTrainingDraft} from './match-tactics.js';
const p=text=>el('p',{text}),btn=(text,onclick,kind='')=>el('button',{type:'button',class:'btn wide '+kind,text,onclick});
const card=(title,children)=>el('section',{class:'card-block coach-card'},[el('h3',{text:title}),...children]);
const stack=children=>el('div',{class:'coach-form teach-ai'},children);
const field=(name,node)=>el('label',{class:'field'},[el('span',{text:name}),node]);
const select=(options,value)=>{const n=el('select',{},options.map(([v,text])=>el('option',{value:String(v),text})));n.value=String(value);return n;};
const measure=(n,total)=>total?n+'/'+total+' ('+Math.round(100*n/total)+'%)':'—';
const label=(players,id)=>{const p=players.find(x=>x.id===id);return p?(p.number!=null?'№'+p.number+' ':'')+p.name:'Игрок из истории';};
const rows=(items,empty)=>items.length?items.map(r=>el('div',{class:'teach-ai-finding'},[el('strong',{text:r.title}),p(r.evidence)])):[p(empty)];
const details=(title,children)=>el('details',{class:'teach-ai-details'},[el('summary',{text:title}),...children]);
export function openTeachAI(match,view,back=closeSheet){
 const players=view.players||[],names=Object.fromEntries(players.map(x=>[x.id,label(players,x.id)])),part=select([[0,'Весь матч'],...match.sets.map((_,i)=>[i+1,'Партия '+(i+1)])],0),min=select([[5,'5 наблюдений'],[10,'10 наблюдений'],[20,'20 наблюдений']],10);
 const player=select([['','Вся команда'],...match.roster.map(id=>[id,label(players,id)])],'');
 const body=el('div',{class:'coach-stack teach-ai-body'}),q=el('input',{type:'search',maxlength:300,placeholder:'Например: что показали замены?','aria-label':'Вопрос по матчу'}),answer=el('div',{class:'teach-ai-answer','role':'status','aria-live':'polite'});let report=null,lastQuestion='summary',cloudRevision=0;
 const cloudOut=el('div',{class:'teach-ai-answer','role':'status'});
 const token=el('input',{type:'password',autocomplete:'off',maxlength:128,'aria-label':'Ключ тестовой модели'}),consent=el('input',{type:'checkbox'});
 const modelButton=btn('Выделить приоритеты с моделью',async()=>{if(!report||!teachAiCloudConfig||modelButton.disabled||!consent.checked)return;const revision=++cloudRevision,original=report,secret=token.value;token.value='';consent.checked=false;modelButton.disabled=true;cloudOut.textContent='Запрос к тестовой модели…';try{const packet=cloudPacket(original),result=await fetchCloudSelection(packet,{origin:teachAiCloudConfig.origin,token:secret,confirmed:true});if(revision!==cloudRevision||report!==original||!cloudOut.isConnected)return;cloudOut.replaceChildren(el('strong',{text:'Модель выбрала разделы; факты проверены локально'}),...result.topics.map(topic=>{const a=aiAnswer(original,topic);return el('div',{class:'teach-ai-finding'},[el('strong',{text:a.title}),p(a.text)]);}));}catch{if(revision===cloudRevision&&cloudOut.isConnected)cloudOut.textContent='Тестовая модель недоступна. Локальный отчёт сохранён.';}finally{modelButton.disabled=false;}},'primary');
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
   body.replaceChildren(card('Итог',[el('div',{class:'teach-ai-score','aria-label':'Счёт по партиям',text:r.score.setsOurs+':'+r.score.setsTheirs}),p('Мячи '+r.score.ours+':'+r.score.theirs+' · '+r.sourceLabel),...rows(r.facts.slice(1),'Выбранная партия'),el('progress',{max:Math.max(1,r.coverage.total),value:r.coverage.known,'aria-label':'Доля известных причин'}),p('Известные причины: '+r.coverage.known+'/'+r.coverage.total)]),
    card('Что получилось',rows(r.strengths,'Недостаточно данных для уверенного вывода.')),
    card('Что проверить',rows(r.weaknesses,'Недостаточно данных для адресного вывода.')),
    card('Переломные моменты',[...r.turning.map(x=>p((x.side==='ours'?'Наши: ':'Соперник: ')+x.text)),!r.turning.length?p('Нет доступных серий из трёх очков.'):null,r.close?.total?p('Близкие концовки: '+measure(r.close.won,r.close.total)+' выигранных розыгрышей.'):null,p('Серия счёта не доказывает причину результата.')]),phases,
    details('Отмеченные причины очков и потерь',[...r.ownPositive.map(x=>p(x.label+' · '+x.count)),...r.ownErrors.map(x=>p(x.label+' · '+x.count)),...r.opponentPoints.map(x=>p('Соперник: '+x.label+' · '+x.count)),p('Без знаменателя попыток эти количества не являются эффективностью.')]),
    details('Игроки · '+r.players.length,[...playerList,!playerList.length?p('Нет доступной личной статистики.'):null,p('— означает, что показатель не зарегистрирован; не оценка спортсмена.')]),
    details('Замены · '+r.subs.length,[...subList,!subList.length?p('Нет зарегистрированных замен нашей команды в этом отрезке.'):null]),
    card('Следующая тренировка',[...r.recommendations.map(x=>el('div',{class:'teach-ai-finding'},[el('strong',{text:x.title}),p(x.action),p('Основание: '+x.evidence)])),!setOnly()&&!view.archived&&(match.detail||match.imported)?btn('Подобрать упражнения / конспект',()=>openTrainingDraft(match,()=>openTeachAI(match,view,back),{teachAiMin:r.min}),'primary'):null]),
    details('Качество и ограничения данных',[...r.limitations.map(p),!r.limitations.length?p('Последовательность проверена. Выводы относятся только к выбранному матчу.'):null]),
    card('Отчёт тренера',[p('Файл сохраняется на устройстве. Имена игроков по умолчанию не включаются.'),btn('Скачать отчёт TXT',()=>exportReport()),btn('Скачать внутренний отчёт с игроками',()=>exportReport(true))]));
   question.disabled=false;reply(lastQuestion);
  }catch(e){report=null;question.disabled=true;answer.replaceChildren();body.replaceChildren(card('Анализ недоступен',[p(e.message)]));}
 }
 function setOnly(){return Number(part.value)!==0;}
 part.onchange=min.onchange=draw;player.onchange=()=>reply('players');draw();
 openSheet(stack([el('h2',{text:'TeachAI · '+match.opponent}),p(match.date+' · Локальный анализ по правилам; данные не отправляются в сеть.'),field('Партия',part),details('Настройки достаточности данных',[field('Минимальная выборка',min),p('Порог влияет на выводы, но не меняет исходные данные.')]),body,card('Вопрос по матчу',[el('div',{class:'teach-ai-topics'},Object.entries(aiTopics).map(([k,v])=>btn(v,()=>reply(k)))),field('Игрок для индивидуального вопроса',player),field('Задайте вопрос',q),question,answer,p('Ответы формируются из проверенных показателей и поддерживаемых тем. Это не свободный чат с языковой моделью.')]),teachAiCloudConfig?details('Тестовый контур языковой модели',[p('Передаются только агрегированные числовые показатели и фиксированная тема: без имён, номера игроков, дат, идентификаторов и текста вопросов. Сводка всё равно может быть сопоставлена с известной игрой. Модель выбирает только разделы, а факты отображаются локально.'),field('Ключ тестовой модели',token),field('Разрешаю отправить сводку выбранного отрезка',consent),modelButton,cloudOut]):null,btn('Назад',back)]),{fullHeight:true});
}
export function openTeachAIHub(view,back=closeSheet){
 const query=el('input',{type:'search',placeholder:'Соперник или дата','aria-label':'Поиск матча TeachAI'}),source=select([['all','Все источники'],['live','TeachApp LIVE'],['volleypoint','VolleyPoint PDF'],['manual','Ручной результат']],'all'),out=el('div',{class:'coach-stack'});let limit=30;
 const matches=(view.matches||[]).filter(m=>Array.isArray(m.sets)&&m.sets.length).slice().sort((a,b)=>b.date.localeCompare(a.date)||String(a.id).localeCompare(String(b.id)));
 const kind=m=>m.detail?'live':m.imported?'volleypoint':'manual';
 function draw(){const q=query.value.trim().toLocaleLowerCase('ru'),rows=matches.filter(m=>(source.value==='all'||kind(m)===source.value)&&(!q||(m.opponent+' '+m.date).toLocaleLowerCase('ru').includes(q)));out.replaceChildren(p('Найдено: '+rows.length),...rows.slice(0,limit).map(m=>btn(m.date+' · '+m.opponent+' · '+({live:'LIVE',volleypoint:'PDF',manual:'Результат'})[kind(m)],()=>openTeachAI(m,view,()=>openTeachAIHub(view,back)))),rows.length>limit?btn('Показать ещё',()=>{limit+=30;draw();}):null,!rows.length?p('Нет завершённых матчей по фильтру.'):null);}
 query.oninput=source.onchange=()=>{limit=30;draw();};draw();
 openSheet(stack([el('h2',{text:'TeachAI · Анализ матчей'}),p('Выберите завершённый матч. Анализ использует только сохранённый счёт и зарегистрированные действия.'),field('Источник',source),field('Поиск',query),out,btn('Назад',back)]),{fullHeight:true});
}
