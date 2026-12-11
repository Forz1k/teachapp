import {openTrainingDynamics} from './training-dynamics.js';
import * as ui from '../ui.js';
import {listWork} from '../workbench.js';
import {opponentProfiles,trainingOverview,preMatchDossier,opponentKey,parseOpponentRoster,saveOpponentProfile,saveOpponentHistoryLink,saveOpponentPlayerLink} from '../coach-opponents.js';
import {matchScore,loadCoachTeamScope,teamView} from '../coach.js';
import {catalog,types} from '../health.js';
import {todayIso,fmtFull} from '../model.js';
import {openMatchReport,tacticalDirectionPanel} from './match-protocol.js';
import {opponentPhaseIntelligence} from '../match-tactics.js';
const {el,openSheet,closeSheet,toast,promptDialog}=ui;
const p=text=>el('p',{text}),btn=(text,onclick,kind='')=>el('button',{type:'button',class:'btn '+kind,text,onclick});
const card=(title,children)=>el('article',{class:'card-block'},[el('h3',{text:title}),...children]);
const formatRoster=rows=>rows.map(x=>String(x.number)+(x.name?' '+x.name:'')).join('\n');
const rosterList=rows=>el('ul',{'aria-label':'Сохранённые игроки соперника'},rows.map(x=>el('li',{text:'№'+x.number+(x.name?' · '+x.name:'')})));
function openOpponentRoster(team,group,historical,back){
 const editor=el('textarea',{rows:8,maxlength:5000,'aria-label':'Состав соперника',placeholder:'7 Иванова\n12'});
 editor.value=formatRoster(group.note?.roster||[]);
 const previous=(historical||[]).filter(p=>Number.isInteger(p.number)&&p.number>=0&&p.number<=99);
 const release=el('p',{role:'status',text:''});let busy=false;
 const save=btn('Сохранить состав',async()=>{
  if(busy)return;busy=true;save.disabled=true;release.textContent='';
  try{
   const roster=parseOpponentRoster(editor.value);
   await saveOpponentProfile(team.id,group.name,{roster});
   await back();toast(roster.length?'Состав соперника сохранён':'Состав соперника очищен');
  }catch(e){release.textContent=e.message;}finally{busy=false;save.disabled=false;}
 },'primary wide');
 openSheet(el('div',{class:'coach-form'},[
  el('h2',{text:'Состав соперника · '+group.name}),
  p('Один игрок на строку: номер, затем имя, если оно известно. Можно сохранить и неполный список. Этот состав не публикуется.'),
  el('label',{class:'field'},[el('span',{text:'Игроки соперника'}),editor]),
  previous.length?btn('Скопировать из последней встречи',async()=>{
   if(busy)return;
   if(editor.value.trim()&&!await ui.confirmDialog({title:'Заменить список?',text:'Скопируются номера игроков из последней встречи. Изменения в карточке вступят в силу только после сохранения.',ok:'Скопировать'}))return;
   editor.value=formatRoster(previous);release.textContent='Скопировано из последней встречи. Проверьте и сохраните список.';
  },'wide'):null,release,save,btn('Назад',back,'wide')
 ]),{fullHeight:true});
}
function opponentPhasePanel(timelines){
 const minimum=el('select',{'aria-label':'Минимум розыгрышей'},[5,10,20].map(n=>el('option',{value:String(n),text:n+' розыгрышей'})));
 minimum.value='10';const out=el('div',{class:'vp-stack'});
 const phaseName={serve:'Подача соперника',receive:'Приём соперника'};
 const format=m=>m.won+'/'+m.total+(m.rate===null?' · мало данных':' · '+Math.round(m.rate)+'%');
 const draw=()=>{
  const a=opponentPhaseIntelligence(timelines,{min:Number(minimum.value)});
  out.replaceChildren(p('Подробных матчей с розыгрышами: '+a.recordedMatches+' · розыгрышей: '+a.rallies),
   ...['serve','receive'].map(phase=>p(phaseName[phase]+': '+format(a.totals[phase]))),
   el('div',{class:'vp-stack'},a.rows.map(r=>el('div',{class:'card-block'},[el('strong',{text:'Цикл P'+r.position}),p('Подача: '+format(r.serve)),p('Приём: '+format(r.receive))]))),
   ...a.suggestions.map(s=>el('div',{class:'vp-scout-tip'},[el('strong',{text:phaseName[s.phase]+' · проверить '+s.positions.map(n=>'P'+n).join(', ')}),p('Разница '+Math.round(s.gap)+' п.п. между циклами. Проверьте записи и составы: это наблюдение, не прогноз.')])),
   !a.suggestions.length?p('Устойчивого различия при выбранной выборке не выявлено.'):null,
   p('Отмеченные ошибки соперника: '+(a.errors.map(e=>e.label+' — '+e.count).join('; ')||'нет записанных')+'. Проиграно без причины: '+a.unknown+'.'),
   p('P1–P6 — относительные циклы переходов, а не физические зоны и не одинаковые составы в разных матчах. Проценты относятся к выигранным розыгрышам соперника.'));
 };
 minimum.onchange=draw;draw();return card('Разведка · фазы и переходы соперника',[el('label',{class:'field'},[el('span',{text:'Минимальная выборка'}),minimum]),out]);
}
function historyLinkPanel(team,name,dossier,onSaved){
 const linked=new Map((dossier.note?.historyLinks||[]).map(r=>[r.matchId,r.include]));
 const sorted=dossier.eligible.filter(x=>typeof x.id==='string'&&x.id).sort((a,b)=>b.date.localeCompare(a.date)||a.opponent.localeCompare(b.opponent,'ru'));
 const match=el('select',{'aria-label':'Связать встречу соперника'},[el('option',{value:'',text:'Выберите запись из истории'}),
  ...sorted.map(row=>el('option',{value:row.id,text:fmtFull(row.date)+' · '+row.opponent+' · '+matchScore(row).ours+':'+matchScore(row).theirs+(linked.has(row.id)?(linked.get(row.id)?' · добавлена':' · исключена'):'')}))]);
 const status=el('p',{role:'status',text:''});let busy=false;
 const set=async value=>{
  if(busy||!match.value)return;
  busy=true;status.textContent='';match.disabled=true;
  try{const note=await saveOpponentHistoryLink(team.id,name,match.value,value);onSaved(note);}
  catch(e){status.textContent=e.message;}finally{busy=false;match.disabled=false;}
 };
 return el('details',{class:'card-block vp-stack'},[el('summary',{text:'Сопоставить встречи вручную · '+linked.size}),p('Выберите конкретную встречу, если команда переименована или в архиве есть тёзки. Счёт, история и исходное название матча не изменятся. Номера игроков между матчами не связываются.'),
  ...(!team.archived&&sorted.length?[match,el('div',{class:'actions'},[btn('Добавить в это досье',()=>set(true)),btn('Исключить из досье',()=>set(false)),btn('Сбросить правило для встречи',()=>set(null))]),status]:[])]);
}
function confirmedPlayerPanel(team,name,dossier,onSaved){
 const matches=dossier.history.filter(m=>m.id&&m.detail?.awayPlayers?.length);
 const block=el('details',{class:'card-block vp-stack'},[el('summary',{text:'Сопоставить игроков вручную'}),
  p('Выберите конкретную запись из матча. Даже одинаковые имена и номера не объединяются автоматически. Подтверждённые записи остаются в приватном досье.'),
  ...dossier.confirmedPlayers.map(x=>el('div',{class:'card-block'},[el('strong',{text:x.label}),p('В выбранном периоде: '+x.refs.length+' из '+x.sourceMatches+' связей.'),
   ...x.refs.map(ref=>p(fmtFull(ref.date)+' · '+(ref.number==null?'':'№'+ref.number+' · ')+ref.name))]))]);
 if(team.archived||!matches.length)return block;
 const field=(title,n)=>el('label',{class:'field'},[el('span',{text:title}),n]);
 const option=(value,text)=>el('option',{value,text});
 const match=el('select',{'aria-label':'Матч для сопоставления игрока'},[option('','Выберите матч'),...matches.map(m=>option(m.id,fmtFull(m.date)+' · '+m.opponent+' · '+matchScore(m).ours+':'+matchScore(m).theirs))]);
 const player=el('select',{'aria-label':'Игрок из записи матча'},[option('','Сначала выберите матч')]);
 const identity=el('select',{'aria-label':'Игрок досье'},[option('','Создать отдельного игрока'),...dossier.confirmedPlayers.map(x=>option(x.id,x.label))]);
 const label=el('input',{type:'text',maxlength:100,'aria-label':'Подпись нового игрока'});
 const status=el('p',{role:'status',text:''});let busy=false;
 const selected=m=>m.detail.awayPlayers.map(r=>option(r.id,(r.number==null?'':'№'+r.number+' · ')+r.name));
 const sync=()=>{
  const existing=dossier.confirmedPlayers.find(x=>x.refs.some(r=>r.matchId===match.value&&r.playerId===player.value));
  identity.value=existing?.id||'';label.disabled=identity.value!=='';
 };
 match.onchange=()=>{
  const m=matches.find(x=>x.id===match.value);
  player.replaceChildren(option('',m?'Выберите запись':'Сначала выберите матч'),...(m?selected(m):[]));sync();
 };
 player.onchange=sync;
 identity.onchange=()=>{label.disabled=identity.value!=='';};
 const save=async remove=>{
  if(busy||!match.value||!player.value){status.textContent='Выберите матч и игрока из записи.';return;}
  busy=true;status.textContent='';
  try{
   const next=await saveOpponentPlayerLink(team.id,name,{matchId:match.value,playerId:player.value,identityId:identity.value||null,label:label.value.trim(),remove});
   if(next)onSaved(next);
  }catch(e){status.textContent=e.message;}finally{busy=false;}
 };
 block.append(field('Матч',match),field('Запись игрока',player),field('Игрок досье',identity),field('Новая подпись',label),
  btn('Подтвердить сопоставление',()=>save(false),'wide'),btn('Отвязать запись игрока',()=>save(true),'wide'),status);
 return block;
}
export async function openPreMatchDossier(team,back=closeSheet,initialOpponent='',initialDate=todayIso()){
 try{
  const {data}=await loadCoachTeamScope(team.id,'dossier'),view=teamView(data,team.id),[notes,goals]=await Promise.all([listWork('opponentNote'),listWork('coachGoal')]),groups=opponentProfiles(team.id,view.matches,notes);
  const opponent=el('input',{type:'text',value:initialOpponent||groups[0]?.name||'',maxlength:200,'aria-label':'Соперник для досье'}),pick=el('select',{},[el('option',{value:'',text:'Известные соперники'}),...groups.map(g=>el('option',{value:g.name,text:g.name}))]),date=el('input',{type:'date',value:initialDate}),limit=el('select',{},[...[3,5,10].map(n=>el('option',{value:String(n),text:'Последние '+String(n)+' матчей'})),el('option',{value:'all',text:'Все доступные встречи'})]),out=el('div',{class:'vp-stack','aria-live':'polite'});
  limit.value='5';
  const field=(name,n)=>el('label',{class:'field'},[el('span',{text:name}),n]),pct=(n,d)=>d?Math.round(100*n/d)+'% · '+n+'/'+d:'Нет данных',activity=id=>catalog.find(a=>a.id===id)?.name||id;
  const draw=()=>{try{
   if(!opponent.value.trim()){out.replaceChildren(p('Укажите соперника, включая нового без истории.'));return;}
   const a=preMatchDossier(team.id,view,{opponent:opponent.value,date:date.value,limit:limit.value==='all'?'all':Number(limit.value),notes,goals}),t=a.totals,max=Math.max(1,...t.zones);
   const timelines=a.timelines;
   const updateRecord=(record,message)=>{const i=notes.findIndex(n=>n.id===record.id);if(i<0)notes.push(record);else notes[i]=record;draw();toast(message);};
   const profile=a.note?.opponent||opponent.value.trim();
   out.replaceChildren(card('История встреч',[p('Матчей: '+a.history.length+' из '+a.available+' · В '+t.wins+' / П '+t.losses+' / Н '+t.draws+' · партии '+t.setsFor+':'+t.setsAgainst),p('История до '+fmtFull(a.asOf)+' включительно; матчи в дату подготовки не предполагаются завершёнными.'),...a.history.slice(0,12).map(m=>p(fmtFull(m.date)+' · '+matchScore(m).ours+':'+matchScore(m).theirs+(m.detail?' · подробный протокол':' · без журнала розыгрышей'))),a.history.length>12?p('Показаны 12 последних встреч. Итоги включают все '+a.history.length+' выбранных матчей.'):null,!a.history.length?p('Встреч в этой выборке нет.'):null]),
    historyLinkPanel(team,profile,a,record=>updateRecord(record,'Связь с архивной встречей обновлена')),
    confirmedPlayerPanel(team,profile,a,record=>updateRecord(record,'Сопоставление игрока обновлено')),
    card('Игра против соперника',[p('Подробных протоколов: '+t.detailed+' из '+a.history.length+' · розыгрышей: '+t.rallies),p('Выиграно на своей подаче: '+pct(t.serveWon,t.serve)),p('Выиграно на приёме: '+pct(t.receiveWon,t.receive)),p('Зоны соперника при наших отмеченных результативных завершениях: известно '+t.knownZones+' из '+t.zoneTotal+'. Не показатель слабости или всех попыток.'),
     el('div',{class:'vp-heat-grid'},[4,3,2,5,6,1].map(z=>el('div',{class:'vp-heat-cell',style:'--heat:'+(t.zones[z-1]/max)},[el('small',{text:'P'+z}),el('strong',{text:String(t.zones[z-1])})]))),t.rallies<30?p('Малая выборка: не делайте устойчивых тактических выводов.'):null]),
    tacticalDirectionPanel(timelines),opponentPhasePanel(timelines),
    card('Состав соперника и заметки',[a.note?.roster?.length?el('div',{},[p('Сохранённый состав для подготовки:'),rosterList(a.note.roster)]):null,p('Последний записанный состав (не заявка на предстоящий матч): '+(a.latestRoster.map(x=>(x.number??'—')+' '+x.name).join(', ')||'не записан')),p('Текущие приватные заметки: '+(a.note?.notes||'нет')),p('Идентификаторы игроков соперника не объединяются между матчами.')]),
    card('Наша команда · проверить перед матчем',[p('Текущий активный состав; ограничения на дату матча. Явка и фактическая нагрузка за 14 дней до '+fmtFull(a.asOf)+' включительно. Не прогноз готовности и не медицинский допуск.'),
     ...a.roster.map(({player,restrictions,attendance:v,load:l,goals:g})=>card((player.number==null?'':'№'+player.number+' · ')+player.name,[p('Явка: '+(v.present+v.limited)+' посещений · отсутствовала '+v.absent+' · неизвестно '+v.unknown),p('RPE × мин: '+(l.total??'не записано')+' · измерений '+l.known+'/'+l.attended),...restrictions.map(r=>p('Проверить: '+activity(r.activityId)+' · '+(types[r.type]||r.type))),...g.map(({goal,progress})=>p('Цель: '+goal.name+' · срок '+fmtFull(goal.to)+' · '+(progress.enough?progress.met?'порог достигнут по данным':'в работе':'недостаточно данных')))])),
     !a.roster.length?p('Нет активного состава.'):null]));
  }catch(e){out.replaceChildren(p(e.message));}};
  pick.onchange=()=>{if(pick.value)opponent.value=pick.value;draw();};opponent.oninput=date.onchange=limit.onchange=draw;draw();
  openSheet(el('div',{class:'coach-form'},[el('h2',{text:'Предматчевое досье'}),p(team.name+' · приватный обзор. Никакие данные состава, здоровья, целей или заметок не публикуются.'),field('Из истории',pick),field('Соперник',opponent),field('Дата матча',date),field('Глубина истории',limit),out,btn('Назад',back,'wide')]),{fullHeight:true});
 }catch(e){toast(e.message);}
}
export async function openOpponents(team,view){
 const render=async()=>{
  try{
   const groups=opponentProfiles(team.id,view.matches,await listWork('opponentNote'));
   const note=async(name,old)=>{const value=await promptDialog({title:'Приватные заметки · '+name,label:'Тактика, наблюдения, задачи к следующему матчу',value:old?.notes||'',multiline:true});if(value===null||value===undefined)return;try{await saveOpponentProfile(team.id,name,{notes:value});await render();}catch(e){toast(e.message);}};
   const body=el('div',{class:'vp-stack'},[el('h2',{text:'Соперники'}),p('Приватный скаутинг команды '+team.name+'. Встречи берутся только из сохранённых матчей.'),!team.archived?btn('+ Карточка соперника',async()=>{const name=(await promptDialog({title:'Название соперника',label:'Команда'}))?.trim();if(!name)return;const existing=groups.find(g=>g.key===opponentKey(name));await note(existing?.name||name,existing?.note);},'primary wide'):null]);
   if(!groups.length)body.append(p('Пока нет карточек и встреч.'));
   for(const g of groups){const latest=g.matches.find(m=>m.detail?.awayPlayers?.length);const children=[p('Матчей: '+g.matches.length+' · В '+g.wins+' / П '+g.losses+' / Н '+g.draws+' · партии '+g.setsFor+':'+g.setsAgainst),g.note?.notes?p(g.note.notes):p('Нет приватных заметок'),!team.archived?btn('Редактировать заметки',()=>note(g.name,g.note),'wide'):null,btn('Предматчевое досье',()=>openPreMatchDossier(team,render,g.name),'wide')];
    const saved=g.note?.roster||[];
    children.push(p(saved.length?'Сохранённый состав · '+saved.length:'Сохранённый состав не указан'));
    if(saved.length)children.push(rosterList(saved));
    if(!team.archived)children.push(btn(saved.length?'Редактировать состав':'Добавить состав',()=>openOpponentRoster(team,g,latest?.detail.awayPlayers,render),'wide'));
    if(latest)children.push(p('Последний записанный состав: '+latest.detail.awayPlayers.map(x=>(x.number??'—')+' '+x.name).join(', ')));
    for(const m of g.matches){const score=matchScore(m);children.push(p(fmtFull(m.date)+' · '+score.ours+':'+score.theirs+' · '+(m.competition||'Без турнира')));if(m.detail)children.push(btn('Протокол '+fmtFull(m.date),()=>openMatchReport(m,render),'wide'));}
    body.append(card(g.name,children));
   }openSheet(body);
  }catch(e){toast(e.message);}
 };await render();
}
export function openTrainingOverview(team,view){
 const from=el('input',{type:'date'}),to=el('input',{type:'date',value:todayIso()}),content=el('div',{class:'vp-stack'});
 const render=()=>{if(from.value&&to.value&&from.value>to.value){content.replaceChildren(p('Начальная дата позже конечной'));return;}const report=trainingOverview(view,{from:from.value,to:to.value,today:todayIso()});content.replaceChildren(p('Тренировок в выборке: '+report.count+' · проведено: '+report.held),...report.players.map(({player,attendance:a,load:l})=>card(player.name,[p('Явка: '+(a.pct===null?'—':a.pct+'%')+' · присутствие '+a.present+' · ограниченная нагрузка '+a.limited+' · отсутствие '+a.absent+' · неизвестно '+a.unknown),p('Нагрузка RPE × мин: '+(l.total===null?'не записана':l.total)+' · измерений '+l.known+' из '+l.attended),...l.rows.map(r=>p(fmtFull(r.date)+' · '+r.title+' · '+r.minutes+' мин × '+r.rpe+' = '+r.value))])));};
 from.onchange=to.onchange=render;openSheet(el('div',{class:'vp-stack'},[el('h2',{text:'Тренировочная нагрузка · '+team.name}),btn('Недельная динамика подготовки',()=>openTrainingDynamics(view,{back:()=>openTrainingOverview(team,view),initial:{from:from.value,to:to.value}}),'primary wide'),p('Сумма только фактически записанных RPE и минут. Пропуски не заменяются нулями.'),el('label',{},[p('С даты'),from]),el('label',{},[p('По дату'),to]),content]));render();
}
