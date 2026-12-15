import {goalProgress,goalStatuses} from '../coach-goals.js';
import {studioIcon,studioTeamCrest,studioTeamPicker} from '../coach-studio-design.js';
import {preference,directory,playerPortraitFallback,profilePages,bindLocalProfilePortrait,schedule,results,quickLinks,performanceOverview,exerciseColor,exerciseToneIcon,exerciseToneLabels} from './coach-studio.js';
import {moveExercise,studioSeasonSummary,timeline} from '../coach-studio.js';
import {catalogEntries,filterTrainingRows,templatePlan,trainingSource,trainingTone,trainingLevels,participantNotice} from '../training-studio.js';
import {trainingDiagram,trainingDetails,trainingLivePanel} from './training-studio.js';
import {competitionOverview} from '../competition-center.js';
import {replayDetailed} from '../match-protocol.js';
import {openMediaCenter} from './public-media.js';
import {openTrainingDynamics} from './training-dynamics.js';
import {openTeachAI,openTeachAIHub} from './teach-ai.js';
import {openLineupAnalysis} from './lineup-analysis.js';
import {volleyTimeLabel} from '../volleypoint-time.js';
import {courtTimeLabel} from '../court-time.js';
import {courtPlayerTimeline} from '../match-protocol.js';
import {openOpponents,openTrainingOverview,openPreMatchDossier} from './coach-opponents.js';
import {openAssistant} from './assistant.js';
import {openAccount} from './account.js';
import {openStudio} from './studio.js';
/* Тренерский интерфейс: отдельная навигация и данные, без связи со школьным журналом. */
import * as C from '../coach.js';
import * as db from '../db.js';
import {playerPublicationPermissionDrafts} from '../public-player-preview.js';
import {createCoachPublicationBinding,encodeCoachPortrait} from '../player-publication-client.js';
import {portalInfo,playerRosterPublicationMode,publishedPlayerPermissionAvailable,sendPlayerPermission,removePlayerBeforeRosterChange} from '../public-publisher.js';
import {coachPortraitRepository} from '../coach-portraits.js';


import {catalog} from '../health.js';
import {todayIso,fmtFull} from '../model.js';
import * as ui from '../ui.js';
import {openMatchCenter} from './volleyball.js';
import {openRehearsal,canOpenRehearsal} from './match-protocol.js';
import {openPublicResult} from './public-portal.js';
import {competitionCard} from './competition-center.js';
import {historyPanel} from './match-history.js';
import {openVideoReview} from './video-review.js';
import {openMatchReport} from './match-protocol.js';
import {openVolleyImport,openImportedReport} from './volleypoint-import.js';
import {openCoachTeams} from './team-generator.js';
import {openTestForm,testList,playerTestCards} from './coach-tests.js';
import {openInventory,openAchievements} from './resources.js';
import {openDocuments} from './documents.js';
import {openTacticBoards,openLineupAssistant} from './tactics.js';
import {openPlayerGoals,openTeamGoals} from './coach-goals.js';
import {openMatchTactics,openTeamTactics,openMatchDebrief} from './match-tactics.js';
import {openSeasonAnalytics,playerInsightCard} from './coach-season.js';
import {openSeasonPlans} from './season-plan.js';
import {openTournaments} from './tournaments.js';
import {openLibrary,chooseTrainingPlan} from './library.js';
import {coachTasks,commonTasks,goalTasks} from '../attention.js';
import {attentionPanel} from './attention.js';
import {listWork,builtinExercises,exerciseCategories} from '../workbench.js';
import {openWorkCalendar} from './work-calendar.js';
import * as School from '../store.js';
import {metric,actionTile,personalizedActions,trendChart,animateDashboard} from '../dashboard.js';
const {el,openSheet,closeSheet,toast}=ui;
const btn=(text,onclick,kind='')=>el('button',{type:'button',class:'btn '+kind,text,onclick});
const field=(text,input)=>el('label',{class:'field'},[el('span',{text}),input]);
const input=(value='',type='text',extra={})=>el('input',{type,value,...extra});
const select=(options,value)=>{const node=el('select',{},options.map(([v,text])=>el('option',{value:v,text})));if(value!=null)node.value=value;return node;};
const entries=o=>Object.entries(o);
const number=x=>x.value.trim()===''?null:Number(x.value);
const activityOptions=catalog.map(a=>[a.id,a.name]);
const activityName=id=>catalog.find(a=>a.id===id)?.name||id;
const label=p=>(p.number==null?'':'№'+p.number+' · ')+p.name+(p.archived?' (архив)':'');
const card=(title,children)=>el('section',{class:'card-block coach-card'},[el('h2',{text:title}),...children]);
const p=text=>el('p',{text});
const format=value=>value==null?'—':String(value);
const dateSort=(a,b)=>a.date.localeCompare(b.date)||String(a.time||'').localeCompare(String(b.time||''));
const coachSections={home:['Обзор команды','Состав, ближайшая тренировка и выход на площадку'],roster:['Состав','Игроки и расстановка'],trainings:['Тренировки','Расписание, планы и посещаемость'],matches:['Матчи','LIVE, результаты и соревнования'],analytics:['Аналитика','Статистика, нагрузка и развитие команды']};
const studioNav=(label,items)=>el('nav',{'aria-label':label,class:'cs-section-nav'},items.map(([name,glyph,go])=>el('button',{
  class:'btn',type:'button',onclick:go
 },[studioIcon(glyph),name])));
const workspaceIcon=name=>el('span',{class:'coach-desk-icon','aria-hidden':'true'},[ui.icon(name)]);
const disclosure=(title,caption,children)=>el('details',{class:'coach-desk-disclosure'},[
  el('summary',{},[el('span',{},[el('strong',{text:title}),caption?el('small',{text:caption}):null]),ui.icon('chevron')]),
  el('div',{class:'coach-desk-disclosure-content'},children)
]);
const sectionIntro=(title,description,glyph,action=null)=>el('section',{class:'coach-desk-intro'},[
  workspaceIcon(glyph),el('div',{class:'coach-desk-intro-copy'},[el('h2',{text:title}),p(description)]),action
]);
let selectedTeam=preference('team')||null,selectedSection='home',showArchived=false;
function form(title,children,save,refresh,{className='',fullHeight=false,workspace=null,topActions=false}={}){
  const content=el('div',{class:'coach-form '+className},[el('h2',{text:title}),...children]);
  const submit=btn('Сохранить',async()=>{
    submit.disabled=true;
    try{await save();closeSheet();toast('Сохранено');await refresh();}catch(e){toast(e.message);}finally{submit.disabled=false;}
  },'primary wide');
  const cancel=btn('Отмена',closeSheet,'wide');
  if(topActions)content.firstElementChild.replaceWith(el('div',{class:'cs-training-form-head'},[el('h2',{text:title}),el('div',{class:'cs-training-form-actions'},[cancel,submit])]));
  else content.append(submit,cancel);
  if(workspace)ui.openCoachWorkspace(workspace,content,{fullHeight});else openSheet(content,{fullHeight});
}
async function confirm(title,text,action,refresh){
  if(!await ui.confirmDialog({title,text,ok:'Подтвердить',danger:true}))return;
  try{await action();closeSheet();await refresh();}catch(e){toast(e.message);}
}
function teamForm(team,refresh){
  const name=input(team?.name||'','text',{maxlength:200});
  form(team?'Редактирование команды':'Новая команда',[field('Название',name)],async()=>{
    const r=await C.saveTeam({...team,name:name.value});selectedTeam=r.id;selectedSection='roster';
  },refresh);
}
const publicationChangeDisabled=()=>db.isEncryptedStorage()||document.hidden||document.body.classList.contains('privacy-covered');
function playerForm(team,player,refresh){
  const name=input(player?.name||'','text',{maxlength:200}),num=input(player?.number??'','number',{min:0,max:99,step:1}),position=select(entries(C.positions),player?.position||'universal');
  let limits=(player?.restrictions||[]).map(r=>({...r}));
  const list=el('div',{class:'coach-stack'});
  function draw(){
    list.replaceChildren();
    limits.forEach((r,i)=>{
      const activity=select(activityOptions,r.activityId),type=select([['avoid','Не выполнять'],['adapt','Адаптировать нагрузку']],r.type),from=input(r.dateFrom,'date'),to=input(r.dateTo||'','date');
      activity.onchange=()=>r.activityId=activity.value;type.onchange=()=>r.type=type.value;from.oninput=()=>r.dateFrom=from.value;to.oninput=()=>r.dateTo=to.value||null;
      list.append(card('Ограничение '+(i+1),[field('Нагрузка',activity),field('Режим',type),field('С',from),field('По (необязательно)',to),
        btn('Убрать из черновика',()=>{limits.splice(i,1);draw();})]));
    });
  }
  draw();
  form(player?'Карточка игрока':'Новая спортсменка',[field('Имя и фамилия',name),field('Игровой номер',num),field('Позиция',position),
    player?p('Изменения профиля сохраняются в приложении. Чтобы обновить сайт, сначала синхронизируй номера при их изменении или обнови фото и данные в разделе публикации.'):null,
    p('Указывайте только необходимые ограничения, доступные вам как тренеру. Школьные медицинские сведения не импортируются. Без диагноза.'),list,
    btn('+ Ограничение',()=>{limits.push({activityId:'volley',type:'avoid',dateFrom:todayIso(),dateTo:null});draw();})],
    async()=>{
     const updatedNumber=number(num);
     if(player&&!player.archived&&player.number!==updatedNumber){
      await removePlayerBeforeRosterChange(team.id,player.id,publicationChangeDisabled);
     }
     return C.savePlayer({...player,teamId:team.id,name:name.value,number:updatedNumber,position:position.value,restrictions:limits});
    },refresh);
}
function playerTimeline(match,playerId){
 const body=el('div',{class:'court-time-timeline'}),details=el('details',{},[el('summary',{text:'Шкала нахождения на площадке'}),body]);let loaded=false;
 details.addEventListener('toggle',()=>{
  if(!details.open||loaded)return;loaded=true;
  try{
   body.append(p('Только измеренное время партии; паузы и неизвестные интервалы не входят в шкалу.'));
   for(const row of courtPlayerTimeline(match.detail,playerId)){
    body.append(p('Партия '+row.set+' · '+(row.measured?courtTimeLabel(row.playerMs)+' / '+courtTimeLabel(row.elapsedMs)+(row.partial?' · частично':''):'нет замера')));
    if(!row.elapsedMs)continue;
    const bar=el('div',{class:'court-time-strip',role:'img','aria-label':'На площадке '+courtTimeLabel(row.playerMs)+' из '+courtTimeLabel(row.elapsedMs)});
    for(const interval of row.intervals)bar.append(el('span',{class:interval.on?'on':'off',style:'flex-basis:'+((interval.to-interval.from)/row.elapsedMs*100)+'%',title:(interval.on?'На площадке ':'Вне площадки ')+courtTimeLabel(interval.from)+' – '+courtTimeLabel(interval.to)}));
    body.append(bar,el('details',{},[el('summary',{text:'Интервалы · '+row.intervals.length}),...row.intervals.map(x=>p(courtTimeLabel(x.from)+' – '+courtTimeLabel(x.to)+' · '+(x.on?'На площадке':'Вне площадки')))]));
   }
  }catch(e){body.replaceChildren(p(e.message));}
 });
 return details;
}
export function coachPublicationPermissionCard(team,player,{drafts=playerPublicationPermissionDrafts(db),confirm=ui.confirmDialog,encrypted=db.isEncryptedStorage(),onState=null}={}){
 const button=btn('Разрешение: нет',null,'wide');
 const message=el('p',{role:'status'});
 const mode=p('Проверяем доступность сервера…');
 const publish=btn('Обновить фото и данные на сайте',null,'wide');
 const expiry=input('','date',{min:todayIso(),max:new Date(Date.now()+179*86400000).toISOString().slice(0,10)});
 const expiryField=field('Разрешение действует по (включительно)',expiry);
 const panel=card('Показ на зрительском сайте',[expiryField,button,publish,message,mode]);
 let allowed=false,busy=false,unknown=false;
 const editable=team.archived===false&&player.archived===false&&Number.isInteger(player.number);
 const update=()=>{button.textContent=(drafts.localOnly?'Согласие (локально): ':'Разрешение: ')+(unknown?'не проверено':allowed?'есть':'нет');button.setAttribute('aria-pressed',String(allowed&&!unknown));button.disabled=busy||encrypted||unknown||(!editable&&!allowed);
  expiryField.hidden=encrypted||unknown||allowed||!editable||!drafts.online;expiry.disabled=busy;
  publish.hidden=encrypted||unknown||!allowed||!editable||!drafts.canRefresh;publish.disabled=busy;
  onState?.(encrypted?'Закрыто защищённым режимом':busy?'Проверяем разрешение':unknown?'Разрешение не проверено':drafts.localOnly?(allowed?'Согласие отмечено локально':'Нет локальной отметки'):(allowed?'Разрешение есть':'Публикация запрещена'));
 };
 if(encrypted){message.textContent='Редактирование недоступно в защищённом режиме.';mode.textContent='';update();return panel;}
 const hint=()=>{
  message.textContent=drafts.localOnly?'На этом устройстве можно отметить полученное согласие. Оно не отправляет фото или данные на сайт.':allowed?'Разрешение на фото и спортивные данные отмечено.':'Без разрешения в публичной карточке будет только номер.';
  mode.textContent=drafts.online?'Состояние подтверждается сервером.':drafts.capabilityUnavailable?'Публичный статус не удалось проверить. Изменения на сайт не передаются.':drafts.localOnly?'Публикация для этой карточки не подключена.':'Локальная отметка. Она сама не публикует данные.';
 };
 busy=true;update();
 void drafts.read(team.id,player.id).then(value=>{allowed=value===true;hint();}).catch(()=>{unknown=true;message.textContent='Не удалось проверить состояние. Открой карточку снова.';mode.textContent='';}).finally(()=>{busy=false;update();});
 button.onclick=async()=>{
  if(busy||!panel.isConnected)return;
  busy=true;update();
  try{
   const next=!allowed;
   if(next&&!editable)return;
   const until=next&&drafts.online?Date.parse(expiry.value+'T23:59:59.999'):undefined;
   if(next&&drafts.online&&(!Number.isFinite(until)||until<=Date.now()||until>Date.now()+180*86400000)){
    message.textContent='Укажи фактическую дату окончания разрешения, не дальше 180 дней.';expiry.focus();return;
   }
   if(next&&!await confirm({title:'Разрешение получено?',text:'Отметь только если есть разрешение на публичный показ фото, имени, спортивных показателей и истории матчей. Эта кнопка не заменяет согласие.',ok:'Да, разрешение есть'}))return;
   if(!panel.isConnected)return;
   allowed=await drafts.set(team.id,player.id,next,next,until);
   hint();
  }catch{
   try{allowed=await drafts.read(team.id,player.id);hint();message.textContent='Изменение не подтверждено. Показано текущее состояние сервера; при необходимости повтори действие.';}
   catch{unknown=true;message.textContent='Не удалось подтвердить изменение. Открой карточку снова.';}
  }
  finally{busy=false;update();}
 };
 publish.onclick=async()=>{
  if(publish.hidden||busy||!panel.isConnected)return;
  busy=true;update();
  try{
   allowed=await drafts.refresh(team.id,player.id);
   hint();message.textContent='Фото и данные обновлены. Срок разрешения не изменился.';
  }catch{unknown=true;message.textContent='Обновление не подтверждено. Открой карточку снова и проверь разрешение.';}
  finally{busy=false;update();}
 };
 return panel;
}
function rosterPublicationCard(team,active){
 const status=el('p',{role:'status'});
 const disabled=()=>db.isEncryptedStorage()||document.hidden||document.body.classList.contains('privacy-covered');
 const setup=btn('Связать команду с сайтом',async()=>{
  if(disabled()||setup.disabled)return;setup.disabled=true;
  try{
   const confirmed=await ui.confirmDialog({title:'Связать '+team.name+' с основным сайтом?',text:'Привязка однократная. Она не публикует номера, имена или фотографии. После неё номера и разрешения можно публиковать раздельно.',ok:'Связать команду'});
   if(!confirmed||disabled()||!setup.isConnected)return;
   await sendPlayerPermission(team.id,{action:'bind-team',teamId:team.id,confirmed:true});
   mode='ready';status.textContent='Команда связана. Теперь можно отправить игровые номера.';
  }catch(error){status.textContent=error.message||'Не удалось связать команду.';}
  finally{setup.disabled=false;update();}
 },'wide');
 let mode='loading';
 const send=btn('Синхронизировать номера на сайте',async()=>{
  if(disabled()||send.disabled)return;
  send.disabled=true;
  try{
   const players=active.filter(player=>Number.isInteger(player.number)&&player.number>=0&&player.number<=99)
    .map(player=>({playerId:player.id,number:player.number}));
   if(new Set(players.map(player=>player.number)).size!==players.length){status.textContent='Сначала исправь повторяющиеся номера в составе.';return;}
   const {version}=await sendPlayerPermission(team.id,{action:'roster-version',teamId:team.id});
   if(!await ui.confirmDialog({title:'Обновить номера на сайте?',text:'Будет опубликовано номеров: '+players.length+'. У выбывших игроков и при смене номера старые публичные карточки и фото будут удалены. Новые разрешения не выдаются.',ok:'Синхронизировать'}))return;
   if(disabled()||!send.isConnected)return;
   await sendPlayerPermission(team.id,{action:'roster-sync',teamId:team.id,expected:version,players});
   status.textContent='Состав на сайте обновлён. Новых разрешений не выдано.';
  }catch(error){status.textContent=error.message||'Не удалось обновить состав на сайте.';}
  finally{send.disabled=false;}
 },'wide');
 const update=()=>{setup.hidden=mode!=='setup';send.hidden=mode!=='ready';};
 update();
 void playerRosterPublicationMode(team.id).then(result=>{mode=result;if(result==='unavailable')status.textContent='Сервер публикации ещё не подключён к этой команде.';}).catch(()=>{mode='unavailable';status.textContent='Не удалось проверить подключение к сайту.';}).finally(update);
 return card('Состав на зрительском сайте',[p('Номера активных игроков без имён и фото, если для них нет действующего разрешения.'),setup,send,status]);
}
function publicationBinding(team,player,view){
 const drafts=playerPublicationPermissionDrafts(db);
 const disabled=()=>db.isEncryptedStorage()||document.hidden||document.body.classList.contains('privacy-covered');
 const portrait=coachPortraitRepository({permitted:()=>!disabled()});
 return createCoachPublicationBinding({drafts,disabled,available:publishedPlayerPermissionAvailable,command:sendPlayerPermission,
  describe:async()=>{
   const saved=await portrait.read(team,player);
   const item=saved?.variants?.find(v=>v.width===256&&v.blob.size<=96*1024)??saved?.variants?.find(v=>v.width===96);
   // Only the stable private player ID links matches. Send no internal IDs,
   // raw protocols, participation estimates, contact or training information.
   const rows=view.matches.filter(m=>m.teamId===team.id&&m.roster?.includes(player.id));
   const keys=['points','attackKills','aces','blocks','assists'];
   const entries=rows.flatMap(m=>{
    const recorded=m.stats?.[player.id];
    const mvp=m.detail?.mvp?.ours?.playerId===player.id;
    if((!recorded&&!mvp)||!Array.isArray(m.sets)||!m.sets.length||m.sets.length>5||
     typeof m.date!=='string'||typeof m.opponent!=='string'||!m.opponent.trim())return [];
    const result=m.sets.reduce(([a,b],set)=>[a+Number(set.ours>set.theirs),b+Number(set.theirs>set.ours)],[0,0]);
    if(result[0]===result[1])return [];
    const stats=Object.fromEntries(keys.filter(k=>Number.isSafeInteger(recorded?.[k])&&recorded[k]>=0&&recorded[k]<=9999).map(k=>[k,recorded[k]]));
    return [{date:m.date,opponent:m.opponent.trim().slice(0,120),score:result.join(':'),stats,...(mvp?{mvp:true}:{})}];
   }).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,24);
   const sums=C.playerSeasonStats(rows,player.id).summary.sums;
   const photo=item?await encodeCoachPortrait(item.blob):undefined;
   return {name:player.name,number:player.number,position:player.position,stats:sums,history:entries,...(photo?{photo}:{})};
  }});
}
function playerCard(team,player,view,refresh,{publication:showPermission=false}={}){
  const now=todayIso(),year=Number(now.slice(0,4))-(Number(now.slice(5,7))<9?1:0);
  const from=input(year+'-09-01','date'),to=input((year+1)+'-08-31','date');
  const content=el('div',{class:'coach-stack'});
  const goalsBlock=()=>el('div',{class:'cs-profile-goals',role:'status'},[p('Получаем цели…')]);
  const railGoals=goalsBlock(), mobileGoals=goalsBlock();
  const openGoals=()=>openPlayerGoals(team,player,()=>playerCard(team,player,view,refresh));
  const goalCard=(where,block)=>{
    const node=card('Индивидуальные цели',[block,btn('Открыть цели',openGoals,'wide')]);
    node.classList.add('cs-v6-goals-'+where);
    return node;
  };
  const pages=profilePages(content);
  let profileMeasure='points';
  const measures={points:'Личные очки',attackKills:'Результативные атаки',blocks:'Блоки'};
  const measure=el('select',{'aria-label':'Показатель динамики'},Object.entries(measures).map(([value,text])=>el('option',{value,text})));
  measure.onchange=()=>{profileMeasure=measure.value;drawTrend();};
  let trendMatches=[];
  const trendLatest=el('small',{});
  const trendPlot=el('div',{});
  const profileTrend=el('div',{class:'cs-v5-profile-chart'},[
    el('div',{class:'cs-v5-trend-toolbar'},[trendLatest,measure]),trendPlot
  ]);
  function drawTrend(){
    const history=trendMatches.filter(m=>Number.isFinite(m.stats[player.id]?.[profileMeasure]))
      .map(m=>({date:m.date.slice(5).split('-').reverse().join('.'),opponent:m.opponent,value:m.stats[player.id][profileMeasure]})).slice(-20);
    const latest=history.at(-1),title=measures[profileMeasure];
    trendLatest.textContent=latest?'Последняя запись · '+latest.date+' · '+latest.value:'';
    trendPlot.replaceChildren(
      history.length>1?trendChart(history,{unit:profileMeasure==='points'?' очк.':'',label:title+' по матчам',area:true,dateTicks:true}):
        latest?el('div',{class:'cs-v6-one-observation'},[
          el('span',{text:title}),el('strong',{text:String(latest.value)}),
          el('small',{text:[latest.date,latest.opponent].filter(Boolean).join(' · ')})
        ]):p('За этот период нет записей по выбранному показателю.')
    );
  }
  const panel=(page,title,children)=>{
    const node=card(title,children);node.dataset.page=page;return node;
  };
  const ratio=(a,b)=>b?Math.round(a/b*1000)/10+'% · '+a+'/'+b:'—';
  function draw(){
    if(from.value&&to.value&&from.value>to.value){content.replaceChildren(p('Начало периода позже окончания'));return;}
    const range={from:from.value,to:to.value};
    const a=C.playerAttendance(player.id,view.trainings.filter(t=>(!range.from||t.date>=range.from)&&(!range.to||t.date<=range.to)));
    const load=C.playerTrainingLoad(player.id,view.trainings,range);
    const s=C.playerSeasonStats(view.matches,player.id,range);
    const n=s.errors,t=s.playingTime,c=s.capture;
    const percent=m=>m.value==null?'—':m.value.toFixed(1)+'% · '+m.n+'/'+m.total;
    trendMatches=[...s.chosen].sort((a,b)=>a.date.localeCompare(b.date));
    drawTrend();
    const indicators=[
      ['Матчи в заявке',s.rosterMatches,'matches'],['Личные очки',s.summary.sums.points,'points'],
      ['Эфф. атаки',c.attackEfficiency.value==null?null:Math.round(c.attackEfficiency.value)+'%','rate',c.attackEfficiency.total],
      ['Полож. приём',c.positiveReceive.value==null?null:Math.round(c.positiveReceive.value)+'%','rate',c.positiveReceive.total],
      ['Блоки',s.summary.sums.blocks,'blocks']
    ];
    content.replaceChildren(
      el('div',{class:'cs-profile-metrics'},indicators.map(([name,value,type,n])=>el('div',{class:'cs-player-metric','data-metric-kind':type,'data-low-sample':type==='rate'&&n<10?'true':null},[el('small',{text:name}),el('strong',{text:format(value)}),Number.isInteger(n)?el('small',{class:'cs-v7-sample',text:n?'Попыток: '+n+(n<10?' · малая выборка':''):'Нет попыток'}):null]))),
      el('div',{class:'cs-profile-overview'},[
        card('Динамика результативности',[profileTrend]),
        goalCard('mobile',mobileGoals),
        playerInsightCard(view,player.id,range)
      ]),
      panel(1,'Матчи · выбранный период',[p('В заявке: '+s.rosterMatches+' · подробных протоколов: '+s.detailedMatches),p('Розыгрышей на площадке по подробным протоколам: '+s.rallies),
        el('div',{class:'dashboard-metrics'},[metric('Ассисты',format(s.assists.assists),'chart','Отмеченные передачи'),metric('Баллы',format(s.assists.contribution),'trophy','Очки + ассисты'),metric('Эйсы',format(s.summary.sums.aces),'quick','Зафиксировано'),metric('Атаки',format(s.summary.sums.attackKills),'chart','Результативные')])]),
      panel(1,'Игровое время',[el('div',{class:'dashboard-metrics'},[metric('Измерено LIVE',t.measuredMatches?courtTimeLabel(t.totalMs):'—','quick','Фактические замеры'),metric('Среднее LIVE',t.measuredMatches?courtTimeLabel(t.totalMs/t.measuredMatches):'—','chart','По замерам')]),p('LIVE-замеры: '+t.measuredMatches+' · частичные: '+t.partialMatches+' · доля измеренного времени команды: '+ratio(t.totalMs,t.teamMs)),panel(1,'Результативность за 10 минут LIVE',[p(t.pointsPer10==null?'Недостаточно данных: минимум 10 минут и 10 розыгрышей с включённым учётом.':'Отмеченные личные очки за 10 минут: '+Math.round(t.pointsPer10*100)/100),p('Выборка: '+courtTimeLabel(t.rateMs)+' · '+t.rateRallies+' розыгрышей · '+t.ratePoints+' личных очков · '+t.rateMatches+' матчей с розыгрышами'),p('При включённом учёте: выиграно командой '+t.timedWon+'/'+t.timedRallies+' · разница '+(t.timedWon-t.timedLost)+' · выигранных без полной атрибуции '+t.unattributedTimedWins),p('Только зафиксированные личные эйсы, атаки и блоки в измеренных интервалах. Не показатель качества всех попыток и не сравнение с PDF.')]),
      t.rows.length?el('details',{},[el('summary',{text:'LIVE · по матчам и партиям · '+t.rows.length}),...t.rows.map(r=>el('div',{class:'profile-result'},[p(fmtFull(r.date)+' · '+r.opponent+' · '+courtTimeLabel(r.ms)+(r.partial?' · частично':'')),p(r.sets.map((v,i)=>'П'+(i+1)+' '+courtTimeLabel(v.ms)+(v.partial?'*':'')).join(' · ')),playerTimeline(view.matches.find(m=>m.id===r.matchId),player.id)]))]):p('Включите измерение в подробном LIVE-матче.'),
      el('h3',{text:'VolleyPoint · восстановлено по PDF'}),p('По длительности партий: '+(t.historicalMatches?volleyTimeLabel({minMs:t.historicalMinMs,maxMs:t.historicalMaxMs}):'—')+' · матчей: '+t.historicalMatches+' · диапазон или неполные партии: '+t.historicalPartialMatches),p('Матчей без данных времени: '+t.unknownMatches+' из '+s.rosterMatches+'.'),t.historicalRows.length?el('details',{},[el('summary',{text:'VolleyPoint · по матчам и партиям · '+t.historicalRows.length}),...t.historicalRows.map(r=>el('div',{class:'profile-result'},[p(fmtFull(r.date)+' · '+r.opponent+' · '+volleyTimeLabel(r)+' · '+r.knownSets+'/'+r.sets.length+' партий'),p(r.sets.map(v=>'П'+v.set+' '+volleyTimeLabel(v)+(v.kind==='changed'?' (замена)':'')).join(' · '))]))]):p('Для старых матчей повторно выберите исходный PDF в протоколе.'),p('LIVE и PDF не суммируются как точный замер: в длительности партий PDF могут учитываться тайм-ауты и паузы. При заменах без меток времени — диапазон, при неполном составе — нет данных.')]),
      panel(1,'Подача · подробные матчи',[p('Розыгрышей на своей подаче: '+(s.detailedMatches?s.serviceRallies:'—')),p('Выиграно командой на подаче: '+ratio(s.serviceWins,s.serviceRallies)),p('Эйсы: '+(s.detailedMatches?s.serviceAces:'—')+' · отмеченные ошибки подачи: '+(s.detailedMatches?s.serviceErrors:'—')),p('Проигрыши на подаче без указанной причины: '+s.unclassifiedServiceLosses),p('Выигрыш розыгрыша на подаче — командный показатель, не личная точность подачи.')]),
      panel(1,'Ошибки · подробные матчи',[p(s.detailedMatches?'Подача '+n.serve+' · атака '+n.attack+' · приём '+n.receive+' · прочие '+n.other:'Нет подробных протоколов'),p('Розыгрыши без полной атрибуции на площадке: '+s.unknownOnCourt),p('Ноль отмеченных ошибок не доказывает отсутствие ошибок.')]),
      panel(1,'Качество игровых действий · PRO',[p('Проверенных полных розыгрышей: '+c.complete+' из '+c.rallies+' · конфликтных: '+c.conflicting),p('Эффективность атаки (очки − ошибки): '+percent(c.attackEfficiency)),p('Эффективность подачи: '+percent(c.serveEfficiency)),p('Положительный приём: '+percent(c.positiveReceive)),p('Идеальный приём: '+percent(c.perfectReceive)),...Object.entries({serve:'Подача',receive:'Приём',attack:'Атака',block:'Блок',set:'Передача',defense:'Защита'}).map(([k,label])=>{const v=c.counts[k];return p(label+': '+v.total+' попыток · '+v.point+' очков · '+v.error+' ошибок · качество отмечено '+v.qualityKnown+'/'+v.total);}),p('Только полные непротиворечивые записи; частичные, ручные и PDF не включены в эти проценты. Пустая выборка не означает нулевое качество.')]),
      panel(1,'Сравнение матчей · PRO',[p('Минимум 10 проверенных попыток на показатель в каждом матче. Это порог отображения, а не статистическая значимость; разные соперники и составы не дают объективного рейтинга.'),s.captureMatches.length?el('details',{},[el('summary',{text:'Последние подробные матчи · '+Math.min(20,s.captureMatches.length)+' из '+s.captureMatches.length}),...s.captureMatches.slice().sort((a,b)=>b.date.localeCompare(a.date)||String(a.matchId).localeCompare(String(b.matchId))).slice(0,20).map(r=>{
        const labels={attackEfficiency:'Эффективность атаки',serveEfficiency:'Эффективность подачи',positiveReceive:'Положительный приём',perfectReceive:'Идеальный приём'};
        const description=m=>m.status==='comparable'?percent(m):m.status==='small'?'Малая выборка · '+m.total+'/'+r.minAttempts:m.status==='unknown'?'Не хватает оценок качества · '+m.total+' попыток':'Нет попыток';
        return el('div',{class:'profile-result'},[p(fmtFull(r.date)+' · '+r.opponent),p('Полных: '+r.complete+'/'+r.rallies+' · конфликтных: '+r.conflicting),...Object.entries(labels).map(([k,label])=>p(label+': '+description(r.metrics[k])))]);
      })]):p('Нет подробных матчей за период.')]),
      panel(1,'Данные прежних и ручных матчей',[p('Доля успешных среди записанных действий (не гарантирует полноту):'),p('Подача '+ratio(s.rates.serve.success,s.rates.serve.total)),p('Приём '+ratio(s.rates.receive.success,s.rates.receive.total)),p('Атака '+ratio(s.rates.attack.success,s.rates.attack.total)),p('Событийные протоколы не содержат все попытки атаки и приёма; их проценты здесь не вычисляются.')]),
      ...(s.importedMatches?[panel(1,'VolleyPoint · импортированные матчи',[p('Протоколов: '+s.importedMatches+' · ошибок по итогам: '+s.importedErrors),p('Зафиксированные ошибки: подача '+s.importedBreakdown.serve+' · атака '+s.importedBreakdown.attack+' · приём '+s.importedBreakdown.receive+' · прочие '+s.importedBreakdown.other),p('Очки в записанных сериях подачи: '+s.importedServiceWins+' · максимальная записанная серия: '+s.importedLongestSeries),p('Полное число попыток и выходы на площадку неизвестны; проценты не вычисляются.')])]:[]),
      panel(2,'Тренировки · посещаемость',[p(format(a.pct)+(a.pct==null?'':'%')+' · посещено '+(a.present+a.limited)+' · пропущено '+a.absent+' · не отмечено '+a.unknown)]),
      panel(2,'Тренировочная нагрузка',[btn('Недельная динамика подготовки',()=>openTrainingDynamics(view,{playerId:player.id,back:()=>playerCard(team,player,view,refresh),initial:range}),'wide'),p('Заполнено '+load.known+' из '+load.attended+' посещённых тренировок · неизвестно '+load.unknown),p('Сумма по записанным занятиям: '+(load.total??'—')+' усл. ед.'),trendChart(load.rows.slice(-30),{unit:'усл. ед.',label:'Фактическая длительность × субъективная сложность'}),p('Фактические минуты × субъективная сложность 1–10. Не диагностика усталости или медицинский допуск.'),el('details',{},[el('summary',{text:'Записанные занятия · '+load.known}),...load.rows.map(r=>p(fmtFull(r.date)+' · '+r.title+' · '+r.minutes+' мин × '+r.rpe+' = '+r.value))])]),
      panel(3,'Тренировочные тесты и физподготовка',[...playerTestCards(view,player.id,range),!team.archived&&!player.archived?btn('+ Индивидуальный тест',()=>openTestForm(team,view,null,refresh,player.id),'wide'):null]),
      panel(4,'Индивидуальное развитие',[btn('Спортивные достижения',()=>openAchievements({area:'coach',subjectType:'player',subjectId:player.id},()=>playerCard(team,player,view,refresh)),'wide'),btn('Цели и план развития',()=>openPlayerGoals(team,player,()=>playerCard(team,player,view,refresh)),'primary wide')]),
      panel(1,'История матчей',s.chosen.length?s.chosen.map(m=>p(fmtFull(m.date)+' · '+m.opponent+' · личные очки: '+format(m.stats[player.id]?.points))):[p('Матчей за период нет')]));
    pages.update();
  }
  from.onchange=draw;to.onchange=draw;draw();
  const portrait=el('div',{class:'cs-profile-portrait','aria-hidden':'true'},[
    playerPortraitFallback(team,player),el('span',{class:'cs-profile-jersey',text:player.number??'—'})
  ]);
  const editor=btn('Редактировать карточку',()=>playerForm(team,player,async()=>{if(ui.coachWorkspaceId()==='profile')ui.closeCoachWorkspace();await refresh();}),'wide');
  editor.setAttribute('aria-label','Редактировать карточку');
  editor.replaceChildren(el('span',{class:'cs-v7-edit-full',text:'Редактировать карточку'}),el('span',{class:'cs-v7-edit-short',text:'Изменить'}));
  let refreshPortrait=()=>{};
  const editPortrait=team.archived||player.archived?null:btn('Фото игрока',async()=>{
    try{const photo=await import('./coach-portraits.js');if(editor.isConnected&&!ui.isSheetOpen())await photo.openCoachPortraits(team,closeSheet,{playerId:player.id,onPortraitChange:refreshPortrait});}
    catch(e){toast(e.message);}
  },'wide');
  const publication=disclosure('Публикация и разрешения','Проверяем разрешение',[]);
  publication.open=showPermission;
  const note=publication.querySelector('summary small');
  const permission=coachPublicationPermissionCard(team,player,{drafts:publicationBinding(team,player,view),onState:state=>{note.textContent=state;}});
  publication.querySelector('.coach-desk-disclosure-content').append(permission);
  const role=C.positions[player.position]||'Амплуа не указано';
  const sheet=el('div',{class:'coach-form player-profile cs-v5-profile'},[
    el('header',{class:'cs-profile-hero'},[el('aside',{class:'cs-v5-profile-aside','aria-label':'Амплуа и действия'},[
      portrait,el('div',{class:'cs-v5-player-aside-copy'},[
        editor,editPortrait
      ]),goalCard('rail',railGoals)
    ]),el('div',{class:'cs-profile-intro'},[
      el('small',{class:'profile-kicker',text:team.name}),
      el('h2',{text:player.name}),el('div',{class:'cs-v7-profile-meta'},[
        player.number==null?null:el('strong',{text:'№'+player.number}),
        C.positions[player.position]?el('span',{text:role}):null,
        player.archived?el('span',{text:'Архив'}):null
      ]),
      publication
    ])]),
    pages.bar,disclosure('Период статистики','По умолчанию текущий сезон',[
      el('div',{class:'coach-columns'},[field('Период с',from),field('По',to)]),
      el('div',{class:'cs-period-presets'},[
        btn('Текущий сезон',()=>{from.value=year+'-09-01';to.value=(year+1)+'-08-31';draw();},'wide'),
        btn('Весь архив',()=>{from.value='';to.value='';draw();},'wide')
      ])]),
    content,disclosure('Карточка и ограничения','Только для тренера',[
      p('Ограничений внесено: '+player.restrictions.length),
      ...player.restrictions.map(r=>p(activityName(r.activityId)+' · '+(r.type==='avoid'?'не выполнять':'адаптировать')+' · '+r.dateFrom+' — '+(r.dateTo||'бессрочно'))),
      btn(player.archived?'Вернуть в состав':'В архив',()=>confirm('Изменить состав?','История тренировок и матчей сохранится.',async()=>{
       if(!player.archived)await removePlayerBeforeRosterChange(team.id,player.id,publicationChangeDisabled);
       return C.savePlayer({...player,archived:!player.archived});
      },refresh),'wide')
    ])
  ]);
  if(ui.openCoachWorkspace('profile',sheet,{fullHeight:true})){
    refreshPortrait=bindLocalProfilePortrait(sheet,portrait,team,player);
    void listWork('coachGoal').then(rows=>{
      if(!sheet.isConnected)return;
      const goals=rows.filter(g=>g.teamId===team.id&&g.playerId===player.id).slice(0,3);
      const goalRows=()=>goals.length?goals.map(goal=>{
        const progress=goalProgress(goal,view.tests);
        return el('div',{class:'cs-profile-goal'},[el('strong',{text:goal.name}),
          p([progress.current==null?'Нет замера':'Факт: '+format(progress.current)+' '+progress.unit,
            'цель: '+format(goal.target)+' '+progress.unit].join(' · ')),
          el('small',{text:'До '+fmtFull(goal.to)+' · '+(progress.overdue?'Срок истёк':goalStatuses[goal.status]||goal.status)})]);
      }):[p('Индивидуальных целей пока нет.')];
      for(const block of [railGoals,mobileGoals])block.replaceChildren(...goalRows());
    }).catch(()=>{if(sheet.isConnected)for(const block of [railGoals,mobileGoals])block.replaceChildren(p('Не удалось получить цели.'));});
  }
}
function metricTable(summary){
  return el('dl',{class:'coach-metrics'},entries(C.metrics).flatMap(([key,name])=>[el('dt',{text:name}),el('dd',{text:format(summary.sums[key])+(summary.recorded[key]?' ('+summary.recorded[key]+' записей)':'')})]));
}
function trainingForm(team,view,t,refresh,template=null){
  const title=input(t?.title||template?.name||'Тренировка'),date=input(t?.date||todayIso(),'date'),time=input(t?.time||'16:00','time'),minutes=input(t?.minutes??template?.minutes??90,'number',{min:1,max:600,step:1});
  const players=view.players.filter(p=>!p.archived||t?.roster.includes(p.id));
  const selected=new Set(t?.roster||players.filter(p=>!p.archived).map(p=>p.id)),attendance={...t?.attendance},effort=structuredClone(t?.effort||{});
  let exercises=(t?.exercises||template?.exercises||[]).map(x=>({...x}));
  const held=el('input',{type:'checkbox'});held.checked=!!t?.held;
  const plan=el('div',{class:'coach-stack'}),roster=el('div',{class:'coach-stack'}),warnings=el('div',{role:'status',class:'coach-warning'});
  const preview=()=>({date:date.value,exercises,roster:[...selected]});
  function warn(){
    const matches=C.trainingWarnings(preview(),players);
    warnings.replaceChildren(p('Проверка внесённых ограничений: '+(matches.length?'есть совпадения':'совпадений нет. Это не подтверждение допуска.')));
    for(const m of matches)warnings.append(p(label(m.player)+': '+m.exercises.map(e=>e.name).join(', ')+' · '+(m.potential?'возможное ограничение — уточнить упражнение':m.restriction.type==='avoid'?'не выполнять':'проверить адаптацию')));
    if(!exercises.length)warnings.append(p('В плане нет размеченных упражнений — сопоставление ограничений неполное.'));
  }
  const track=el('div'),selection=el('div',{class:'cs-training-selection',role:'status'}),cards=el('ol',{class:'cs-training-cards'}),editor=el('div',{class:'cs-training-editor'}),library=el('div',{class:'cs-training-library'}), legend=el('ul',{class:'cs-training-legend','aria-label':'Категории на шкале'}), summary=el('div',{class:'cs-training-overview'});
  const localizedField=(legend,control,format,change)=>{
    const shown=el('span',{class:'cs-training-date-value','aria-hidden':'true'});
    const update=()=>{shown.textContent=control.value?format(control.value):'—';change?.();};
    control.setAttribute('lang','ru-RU');control.oninput=control.onchange=update;update();
    return field(legend,el('span',{class:'cs-training-date-control'},[shown,control]));
  };
  let activeExercise=-1,libraryRows=[...builtinExercises],catalogRows=[],personalRows=[],templates=[],libraryPage=0,dragEntry=null,dragIndex=null;
  const categoryFilter=select([['','Все направления']],'');categoryFilter.setAttribute('aria-label','Направление упражнений');
  const levelFilter=select([['','Любой уровень'],...Object.entries(trainingLevels)],'');levelFilter.setAttribute('aria-label','Уровень упражнений');
  const recommendFilter=select([['all','Все упражнения'],['featured','Только рекомендуемые']],'all');recommendFilter.setAttribute('aria-label','Рекомендации');
  const templatePicker=select([['','Готовый шаблон (загрузка…)']],'');templatePicker.setAttribute('aria-label','Готовый шаблон тренировки');
  const libraryStatus=el('p',{role:'status',class:'ts-meta',text:'Загрузка каталога…'});
  const categoryName=r=>r.categoryLabel||exerciseCategories[r.category]||'Другое';
  const libraryFilter=input('','search',{placeholder:'Найти упражнение','aria-label':'Найти упражнение в библиотеке'});
  const add=entry=>{
    const item=entry?{name:entry.name,activityId:entry.activityId,minutes:entry.minutes,sourceId:entry.id}:{name:'',activityId:'volley',minutes:10};
    exercises.push(item);activeExercise=exercises.length-1;drawPlan();editor.querySelector('input')?.focus();
  };
  function sourceFor(x){return trainingSource(libraryRows,x);}
  function toneFor(x){return trainingTone(x.catalogItem?x:sourceFor(x))||exerciseColor({...sourceFor(x),...x});}
  function drawLibrary(){
    const hits=filterTrainingRows(libraryRows.map(r=>({...r,categoryLabel:categoryName(r)})),{
      query:libraryFilter.value,category:categoryFilter.value,level:levelFilter.value,featuredOnly:recommendFilter.value==='featured'
    });
    const pages=Math.max(1,Math.ceil(hits.length/8));libraryPage=Math.min(libraryPage,pages-1);
    const entries=hits.slice(libraryPage*8,libraryPage*8+8);
    library.replaceChildren(...entries.map(entry=>{
      const tone=toneFor(entry);
      const option=el('button',{type:'button',class:'btn cs-training-library-item','data-exercise-tone':tone,'aria-label':'Добавить в план: '+entry.name,onclick:()=>add(entry)},[
        entry.featured?el('span',{class:'ts-badge',text:'✦ Рекомендуем'}):null,
        trainingDiagram(entry,{compact:true}),exerciseToneIcon(tone),el('strong',{text:entry.name}),el('small',{text:categoryName(entry)+' · '+entry.minutes+' мин'}),
        participantNotice(entry,selected.size)?el('span',{class:'ts-warning',text:'Проверить количество участников'}):null,
        el('span',{class:'cs-training-library-add',text:'+ В план'})
      ]);
      option.draggable=true;option.addEventListener('dragstart',event=>{dragEntry=entry;dragIndex=null;event.dataTransfer?.setData('text/plain','TeachApp exercise');if(event.dataTransfer)event.dataTransfer.effectAllowed='copy';});
      option.addEventListener('dragend',()=>{dragEntry=null;dragIndex=null;});
      const detail=el('details',{class:'ts-library-detail'},[el('summary',{text:'Методика и схема'})]);
      detail.addEventListener('toggle',()=>{
        if(detail.open&&detail.childElementCount===1)detail.append(trainingDetails(entry,selected.size)||p(entry.description||'Описание не указано'));
      });
      return el('div',{class:'ts-library-card'},[option,detail]);
    }),hits.length===0?el('p',{text:'По этому запросу ничего нет.'}):null);
    const previous=btn('Назад',()=>{libraryPage--;drawLibrary();library.querySelector('button')?.focus();});
    const forward=btn('Далее',()=>{libraryPage++;drawLibrary();library.querySelector('button')?.focus();});
    previous.disabled=libraryPage===0;forward.disabled=libraryPage>=pages-1;
    library.append(el('div',{class:'ts-pagination'},[previous,el('span',{role:'status',text:hits.length+' упражнений · '+(libraryPage+1)+' / '+pages}),forward]));
  }
  const resetLibrary=()=>{libraryPage=0;drawLibrary();};
  libraryFilter.oninput=resetLibrary;categoryFilter.onchange=levelFilter.onchange=recommendFilter.onchange=resetLibrary;
  function refreshLibrary(){
    libraryRows=[...catalogRows,...personalRows,...builtinExercises];
    const current=categoryFilter.value,labels=new Map(libraryRows.map(r=>[r.category,categoryName(r)]));
    categoryFilter.replaceChildren(el('option',{value:'',text:'Все направления'}),...[...labels].map(([value,text])=>el('option',{value,text})));
    categoryFilter.value=labels.has(current)?current:'';
    drawLibrary();drawCards();repaint();drawEditor();
  }
  const applyTemplate=btn('Применить шаблон',async()=>{
    const template=templates.find(t=>t.id===templatePicker.value);if(!template)return;
    try{
      const draft=templatePlan(template,catalogRows);
      if(exercises.length&&!await ui.confirmDialog({title:'Заменить текущий план?',text:'Упражнения текущего черновика будут заменены. Состав и дата сохранятся.',ok:'Заменить'}))return;
      exercises=draft.exercises;title.value=draft.name;minutes.value=String(draft.minutes);activeExercise=-1;
      updateParameters();drawPlan();toast('Шаблон добавлен. Проверьте нагрузку и инвентарь.');
    }catch(e){toast(e.message);}
  });applyTemplate.disabled=true;
  templatePicker.onchange=()=>{applyTemplate.disabled=!templatePicker.value;};
  function openExercise(i,source='card'){
    activeExercise=i;repaint();drawCards();drawEditor();
    if(source==='timeline'||source==='touch')track.querySelector(source==='touch'?'[data-touch-exercise][aria-pressed=true]':'.cs-segment-button[aria-pressed=true]')?.focus({preventScroll:true});
    else editor.querySelector('input')?.focus();
    if(source==='touch')selection.scrollIntoView?.({block:'nearest'});
  }
  function returnToPlan(){
    const i=activeExercise;activeExercise=-1;repaint();drawCards();drawEditor();
    cards.querySelector('[data-training-card="'+i+'"]')?.focus();

  }
  const repaint=()=>{
    const left=track.querySelector('.cs-training-touch-track')?.scrollLeft??0;
    track.replaceChildren(schedule(exercises.map(x=>({...sourceFor(x),...x})),number(minutes),(i,source)=>openExercise(i,source??'timeline'),activeExercise));
    const touch=track.querySelector('.cs-training-touch-track');if(touch)touch.scrollLeft=left;
    const groups=new Set(exercises.map(toneFor));
    legend.replaceChildren(...[...groups].map(tone=>el('li',{'data-exercise-tone':tone},[exerciseToneIcon(tone),exerciseToneLabels[tone]])));
    legend.hidden=!groups.size;
    const x=exercises[activeExercise];
    plan.dataset.selected=String(!!x);
    if(!x){drawOverview();selection.replaceChildren('Выбери отрезок шкалы или карточку упражнения.');return;}
    const {start,end}=timeline(exercises).blocks[activeExercise],tone=toneFor(x);
    const mark=n=>n===null?'—':Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
    selection.replaceChildren(el('strong',{text:x.name||'Упражнение '+(activeExercise+1)}),el('dl',{class:'cs-training-segment-detail','aria-label':'Смещение от начала занятия'},[
      ['Начало',mark(start)],['Окончание',mark(end)],['Длительность',Number.isFinite(x.minutes)&&x.minutes>0?x.minutes+' мин':'—'],
      ['Категория',tone==='neutral'?activityName(x.activityId):exerciseToneLabels[tone]]
    ].flatMap(([term,value])=>[el('div',{},[el('dt',{text:term}),el('dd',{text:value})])])));
  };
  const move=(i,step)=>{
    if(moveExercise(exercises,i,step)){activeExercise=i+step;drawPlan();editor.querySelector('input')?.focus();}
  };
  function drawCards(){
    cards.replaceChildren();
    exercises.forEach((x,i)=>{
      const label=x.name||'Упражнение';
      const choose=btn(label,()=>openExercise(i),'cs-training-plan-item');
      choose.setAttribute('aria-pressed',String(i===activeExercise));choose.dataset.trainingCard=String(i);
      const tone=toneFor(x);
      const description=sourceFor(x)?.description;
      const card=el('li',{'data-exercise-tone':tone},[el('b',{class:'cs-training-order',text:String(i+1)}),choose,el('small',{text:(tone==='neutral'?activityName(x.activityId):exerciseToneLabels[tone])+' · '+(x.minutes==null?'без времени':x.minutes+' мин')}),description?el('p',{class:'cs-training-card-description',text:description}):null]);
      card.draggable=true;card.addEventListener('dragstart',event=>{dragIndex=i;dragEntry=null;event.dataTransfer?.setData('text/plain','TeachApp exercise');if(event.dataTransfer)event.dataTransfer.effectAllowed='move';});
      card.addEventListener('dragend',()=>{dragIndex=null;dragEntry=null;});
      card.addEventListener('dragover',event=>{if(dragEntry||dragIndex!==null){event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect=dragEntry?'copy':'move';}});
      card.addEventListener('drop',event=>{if(!dragEntry&&dragIndex===null)return;event.preventDefault();event.stopPropagation();dropAt(i);});
      cards.append(card);
    });
  }
  function dropAt(i){
    if(dragEntry){const e=dragEntry;exercises.splice(i,0,{name:e.name,activityId:e.activityId,minutes:e.minutes,sourceId:e.id});activeExercise=i;}
    else if(dragIndex!==null&&dragIndex>=0&&dragIndex<exercises.length){const [x]=exercises.splice(dragIndex,1);const target=Math.min(i,exercises.length);exercises.splice(target,0,x);activeExercise=target;}
    dragEntry=null;dragIndex=null;drawPlan();
  }
  cards.addEventListener('dragover',event=>{if(dragEntry||dragIndex!==null)event.preventDefault();});
  cards.addEventListener('drop',event=>{if(!dragEntry&&dragIndex===null)return;event.preventDefault();dropAt(exercises.length);});
  function drawEditor(){
    editor.replaceChildren();
    const i=activeExercise,x=exercises[i];
    if(!x){if(exercises.length)editor.append(summary);else editor.hidden=true;return;}
    editor.hidden=false;
    const name=input(x.name),activity=select(activityOptions,x.activityId),duration=input(x.minutes??'','number',{min:1,max:600,step:1});
    name.oninput=()=>{x.name=name.value;delete x.sourceId;drawCards();repaint();warn();};
    activity.onchange=()=>{x.activityId=activity.value;delete x.sourceId;drawCards();warn();};
    duration.oninput=()=>{x.minutes=number(duration);drawCards();repaint();};
    const bump=step=>{duration.value=String(Math.max(1,Math.min(600,(number(duration)??0)+step)));duration.oninput();};
    const remove=async()=>{
      if(!await ui.confirmDialog({title:'Убрать упражнение из плана?',text:x.name||'Упражнение без названия',ok:'Убрать'}))return;
      const index=exercises.indexOf(x);if(index<0)return;exercises.splice(index,1);activeExercise=-1;drawPlan();
    };
    editor.append(el('section',{class:'cs-exercise-card cs-training-edit-panel',open:''},[
      el('div',{class:'cs-training-editor-heading'},[el('h4',{text:'Упражнение '+(i+1)}),btn('К плану',returnToPlan)]),
      trainingDetails(sourceFor(x),selected.size)|| (sourceFor(x)?.description?el('p',{class:'cs-training-editor-note',text:sourceFor(x).description}):null),
      el('div',{class:'cs-training-exercise-fields'},[field('Название',name),field('Вид нагрузки',activity),field('Минуты',duration)]),
      el('div',{class:'cs-tactic-controls'},[i?btn('Выше',()=>move(i,-1)):null,
        i+1<exercises.length?btn('Ниже',()=>move(i,1)):null,btn('−1 мин',()=>bump(-1)),btn('+1 мин',()=>bump(1)),
        btn('Дублировать',()=>{exercises.splice(i+1,0,{...x});activeExercise=i+1;drawPlan();editor.querySelector('input')?.focus();}),
        btn('Убрать',remove)])
    ]));
  }
  function drawOverview(){
    const planned=number(minutes),known=exercises.filter(x=>x.minutes!=null),total=known.reduce((n,x)=>n+x.minutes,0);
    const metric=(label,value)=>el('div',{class:'cs-training-overview-metric'},[el('strong',{text:String(value)}),el('small',{text:label})]);
    summary.replaceChildren(el('h4',{text:'Обзор плана'}),
      el('div',{class:'cs-training-overview-metrics'},[metric('упражнений',exercises.length),metric('мин запланировано',total)]),
      planned&&known.length===exercises.length?el('progress',{value:total,max:Math.max(total,planned),'aria-label':'Запланировано '+total+' из '+planned+' минут'}):null,
      el('p',{text:known.length<exercises.length?'Не указано время: '+(exercises.length-known.length):planned?(total>planned?'Сверх плана: '+(total-planned):'Свободно: '+(planned-total))+' мин':'Укажи длительность занятия.'}));
  }
  function drawPlan(){
    plan.dataset.empty=String(!exercises.length);editor.hidden=false;
    repaint();drawCards();drawEditor();warn();
  }
  drawLibrary();
  // Keep the large catalogue out of initial app execution. Both imports and
  // the existing private workbench library retain their own lifecycle.
  void import('../training-catalog-data.js').then(({default:data})=>{
    if(!plan.isConnected)return;
    catalogRows=catalogEntries(data);templates=data.templates;
    templatePicker.replaceChildren(el('option',{value:'',text:'Выбрать готовый шаблон'}),...templates.map(t=>el('option',{value:t.id,text:t.title+' · '+t.durationMinutes+' мин'})));
    templatePicker.value='';applyTemplate.disabled=true;
    libraryStatus.textContent=catalogRows.length+' карточек · '+catalogRows.filter(r=>r.featured).length+' рекомендаций · '+templates.length+' шаблонов. Методический черновик.';
    refreshLibrary();
  }).catch(()=>{if(plan.isConnected)libraryStatus.textContent='Каталог не загрузился. Доступны базовые и личные упражнения. Откройте конструктор повторно.';});
  void listWork('exercise').then(rows=>{if(plan.isConnected){personalRows=rows;refreshLibrary();}}).catch(()=>{});
  plan.append(track,selection,legend,
    el('section',{class:'cs-training-library-panel'},[
      el('div',{class:'cs-training-library-title'},[el('h4',{text:'Библиотека упражнений'}),libraryFilter,btn('+ Упражнение',()=>add(null),'cs-training-custom')]),
      libraryStatus,el('div',{class:'ts-filter-row'},[categoryFilter,levelFilter,recommendFilter]),
      !t?.held?el('div',{class:'ts-filter-row'},[templatePicker,applyTemplate]):null,library]),
    el('div',{class:'cs-training-plan-grid'},[el('section',{class:'cs-training-plan-list'},[el('h4',{text:'Последовательность'}),el('small',{class:'ts-meta',text:'Перетащи карточку в план или нажми «В план». Порядок также меняется кнопками.'}),cards]),editor]),
    !t?.held?trainingLivePanel(()=>{const planned=number(minutes),total=exercises.reduce((sum,x)=>sum+(Number(x.minutes)||0),0);if(!Number.isInteger(planned)||planned<1||planned>600||total>planned)throw Error('Проверьте длительность занятия: план должен помещаться в заявленное время.');return exercises;},sourceFor):null);
  function drawRoster(){
    roster.replaceChildren();
    for(const player of players){
      const check=el('input',{type:'checkbox'});check.checked=selected.has(player.id);
      check.onchange=()=>{if(check.checked)selected.add(player.id);else{selected.delete(player.id);delete attendance[player.id];delete effort[player.id];}drawRoster();warn();drawLibrary();drawEditor();};
      const item=el('div',{class:'coach-roster-row'},[field(label(player),check)]);
      if(check.checked&&held.checked){
        const state=select([['','Не отмечено'],...entries(C.attendanceLabels)],attendance[player.id]||'');
        state.onchange=()=>{if(state.value)attendance[player.id]=state.value;else delete attendance[player.id];if(!['present','limited'].includes(state.value))delete effort[player.id];drawRoster();};
        item.append(field('Посещаемость',state));
        if(['present','limited'].includes(attendance[player.id])){
          const actual=input(effort[player.id]?.minutes??'','number',{min:1,max:600,step:1}),rpe=input(effort[player.id]?.rpe??'','number',{min:1,max:10,step:1});
          const update=()=>{if(actual.value===''&&rpe.value==='')delete effort[player.id];else effort[player.id]={minutes:actual.value===''?null:Number(actual.value),rpe:rpe.value===''?null:Number(rpe.value)};};
          actual.oninput=rpe.oninput=update;
          item.append(field('Фактические минуты (необязательно)',actual),field('Субъективная сложность 1–10 (необязательно)',rpe));
        }
      }
      roster.append(item);
    }
  }
  const parameterTitle=el('strong'),parameterMeta=el('small');
  const updateParameters=()=>{
    parameterTitle.textContent=title.value.trim()||'Тренировка';
    parameterMeta.textContent=[date.value?date.value.split('-').reverse().join('.'):null,time.value?time.value.slice(0,5):null,number(minutes)>0?number(minutes)+' мин':null].filter(Boolean).join(' · ');
  };
  held.onchange=drawRoster;minutes.oninput=minutes.onchange=()=>{updateParameters();repaint();};title.oninput=updateParameters;
  const dateField=localizedField('Дата',date,value=>value.split('-').reverse().join('.'),()=>{updateParameters();warn();});
  const timeField=localizedField('Время',time,value=>value.slice(0,5),updateParameters);
  const metadata=el('div',{class:'cs-training-meta'},[field('Название',title),dateField,timeField,field('Продолжительность, мин',minutes)]);
  const parameters=t?el('details',{class:'cs-training-parameters'},[el('summary',{},[
    el('span',{class:'cs-training-parameters-text'},[parameterTitle,parameterMeta]),el('span',{class:'cs-training-parameters-edit'},[studioIcon('pen'),'Изменить параметры'])
  ]),metadata]):metadata;
  drawPlan();drawRoster();
  form(t?'Тренировка':'Конструктор тренировки',[
    parameters,
    el('div',{class:'cs-training-builder'},[plan]),
    field('Тренировка проведена',held),disclosure('Состав и посещаемость','Заявка на занятие и фактическая нагрузка',[roster]),warnings],
    ()=>C.saveTraining({...t,teamId:team.id,title:title.value,date:date.value,time:time.value,minutes:number(minutes),exercises,roster:[...selected],held:held.checked,attendance:held.checked?attendance:{},effort:held.checked?effort:{}}),refresh,{className:'cs-training-form',fullHeight:true,workspace:'training',topActions:true});
}
function matchForm(team,view,m,refresh){
  const date=input(m?.date||todayIso(),'date'),opponent=input(m?.opponent||''),competition=input(m?.competition||'');
  const players=view.players.filter(p=>!p.archived||m?.roster.includes(p.id));
  const selected=new Set(m?.roster||players.filter(p=>!p.archived).map(p=>p.id)),stats=structuredClone(m?.stats||{});
  let sets=(m?.sets||[{ours:null,theirs:null}]).map(x=>({...x}));
  const setList=el('div',{class:'coach-stack'}),playerList=el('div',{class:'coach-stack'}),score=el('p',{role:'status'});
  function showScore(){
    const complete=sets.filter(x=>Number.isInteger(x.ours)&&Number.isInteger(x.theirs)&&x.ours!==x.theirs);
    const s=C.matchScore({sets:complete});score.textContent='Счёт по заполненным партиям: '+s.ours+':'+s.theirs;
  }
  function drawSets(){
    setList.replaceChildren();
    sets.forEach((s,i)=>{
      const ours=input(s.ours??'','number',{min:0,step:1}),theirs=input(s.theirs??'','number',{min:0,step:1});
      ours.oninput=()=>{s.ours=number(ours);showScore();};theirs.oninput=()=>{s.theirs=number(theirs);showScore();};
      setList.append(card('Партия '+(i+1),[el('div',{class:'coach-columns'},[field('Наши',ours),field('Соперник',theirs)]),btn('Убрать партию',()=>{sets.splice(i,1);drawSets();})]));
    });showScore();
  }
  function drawPlayers(){
    playerList.replaceChildren();
    for(const player of players){
      const check=el('input',{type:'checkbox'});check.checked=selected.has(player.id);
      check.onchange=()=>{if(check.checked)selected.add(player.id);else{selected.delete(player.id);delete stats[player.id];}drawPlayers();};
      const item=el('div',{class:'coach-roster-row'},[field(label(player),check)]);
      if(check.checked){
        const details=el('details',{},[el('summary',{text:'Статистика игрока'})]);
        for(const [k,name] of entries(C.metrics)){
          const node=input(stats[player.id]?.[k]??'','number',{min:0,max:9999,step:1});
          node.oninput=()=>{stats[player.id]??={};if(node.value==='')delete stats[player.id][k];else stats[player.id][k]=number(node);};
          details.append(field(name,node));
        }
        item.append(details);
      }
      playerList.append(item);
    }
  }
  drawSets();drawPlayers();
  form(m?'Редактировать матч':'Результат матча',[field('Дата',date),field('Соперник',opponent),field('Соревнование (необязательно)',competition),
    el('h3',{text:'Партии'}),setList,btn('+ Партия',()=>{if(sets.length>=5)return toast('Не более пяти партий');sets.push({ours:null,theirs:null});drawSets();}),score,
    el('h3',{text:'Состав и статистика'}),p('Пусто — показатель не записан. Ноль — зафиксировано 0 действий.'),playerList],
    ()=>C.saveMatch({...m,teamId:team.id,date:date.value,opponent:opponent.value,competition:competition.value,sets,roster:[...selected],stats}),refresh);
}
function download(text,name){
  try{ui.downloadBlob(new Blob([text],{type:'text/csv;charset=utf-8'}),name+'-'+todayIso()+'.csv');toast('Проверьте файл в загрузках');}catch(e){toast(e.message);}
}
export function openCoachSearchResult(data,r,refresh){
 const team=data.coachTeams.find(t=>t.id===r.teamId&&!t.archived);if(!team)return;
 const view=C.teamView(data,team.id);selectedTeam=team.id;
 if(r.kind==='player'){const player=view.players.find(p=>p.id===r.id&&!p.archived);if(player)playerCard(team,player,view,refresh);}
 else if(r.kind==='training'){const training=view.trainings.find(t=>t.id===r.id);if(training)trainingForm(team,view,training,refresh);}
 else if(r.kind==='match'){const match=view.matches.find(m=>m.id===r.id);if(match){if(match.imported)openImportedReport(match,view,()=>openVolleyImport(team,view,refresh,{matchId:match.id}));else if(match.detail)openMatchReport(match,ui.closeSheet);else matchForm(team,view,match,refresh);}}
 else{ui.closeSheet();refresh();}
}
export async function renderCoach(root,ctx={}){
  root.replaceChildren();
  if(Object.hasOwn(coachSections,ctx.section))selectedSection=ctx.section;
  const header=el('div',{class:'topbar coach-desk-topbar'},[el('div',{class:'topbar-row'},[
    el('div',{},[el('span',{class:'coach-desk-kicker',text:'Coach Studio · Волейбол'}),el('h1',{text:'Кабинет тренера'})]),
    el('div',{class:'coach-desk-topbar-actions'},[btn('Аккаунт',openAccount,'small'),ctx.onBack?btn('Школа',()=>ctx.onBack(),'small'):null])
  ])]);
  const body=el('div',{class:'coach-body coach-desk','aria-busy':'true'},[p('Загрузка…')]);root.append(header,body);
  let sequence=0;
  const go=id=>{if(id===selectedSection)return;if(ctx.onNavigate)return ctx.onNavigate(id);selectedSection=id;refresh();};
  async function refresh(){
    const seq=++sequence,section=selectedSection,teamId=selectedTeam;
    body.setAttribute('aria-busy','true');
    try{
      const loaded=await C.loadCoachForView(teamId,{archived:showArchived});
      const recoverable=['home','matches'].includes(section)?await C.listLiveMatches():loaded.data.coachLive||[];
      if(seq!==sequence||selectedSection!==section)return;
      const data=loaded.data;selectedTeam=loaded.selectedTeamId;
      if(!root.contains(body)||(ctx.shellContext&&!root.isConnected))return;
      if(root.isConnected&&ctx.onSection)ctx.onSection(section);
      body.replaceChildren();
      const teams=data.coachTeams.filter(t=>showArchived||!t.archived);
      if(!teams.some(t=>t.id===selectedTeam))selectedTeam=teams[0]?.id||null;
      const team=teams.find(t=>t.id===selectedTeam);
      if(selectedTeam)preference('team',selectedTeam);
      body.dataset.section=section;
      body.studioAction=null;
      const picker=select(teams.map(t=>[t.id,t.name+(t.archived?' (архив)':'')]),selectedTeam);
      picker.setAttribute('aria-label','Текущая команда');
      if(team)picker.title=team.name;
      picker.onchange=()=>{selectedTeam=picker.value;refresh();};
      const archived=el('input',{type:'checkbox'});archived.checked=showArchived;archived.onchange=()=>{showArchived=archived.checked;refresh();};
      const management=disclosure('Управление командами','Добавить или изменить команду, открыть архив',[
        el('div',{class:'coach-desk-check'},[el('label',{},[archived,el('span',{text:'Показать архивные команды'})])]),
        team?btn('+ Команда',()=>teamForm(null,refresh)):null,
        team?btn('Переименовать команду',()=>teamForm(team,refresh)):null,
        team?btn(team.archived?'Восстановить команду':'Архивировать команду',()=>confirm('Изменить статус команды?','Данные сохранятся.',()=>C.saveTeam({...team,archived:!team.archived}),refresh)):null
      ]);
      management.open=!teams.length&&showArchived;
      const selection=teams.length?(ctx.shellContext?studioTeamPicker(picker,team?.name):
        el('label',{class:'coach-desk-picker'},[studioIcon('users'),picker])):el('span',{text:'Нет команды'});
      const teamTools=el('div',{class:'coach-desk-context'+(ctx.shellContext?' cs-shell-team':'' )},[selection,ctx.shellContext?null:management]);
      header.querySelector('.coach-desk-context')?.remove();
      if(ctx.shellContext)ctx.shellContext.replaceChildren(teamTools);
      else if(section==='home'&&team)header.querySelector('.topbar-row').prepend(teamTools);
      else body.append(teamTools);

      if(!ctx.onSection)body.append(el('nav',{class:'coach-sections','aria-label':'Разделы тренера'},entries(coachSections).map(([id,[name]])=>
        el('button',{type:'button',class:'btn'+(section===id?' primary':''),'aria-current':section===id?'page':null,text:id==='home'?'Главная':name,onclick:()=>go(id)}))));
      const drafts=recoverable.flatMap(d=>{const t=data.coachTeams.find(x=>x.id===d.teamId);return t?[{draft:d,team:t}]:[];})
        .sort((a,b)=>b.draft.date.localeCompare(a.draft.date));
      const currentDraft=team&&!team.archived?drafts.find(d=>d.team.id===team.id)?.draft:null;
      const draftRows=drafts.filter(d=>d.draft!==currentDraft).map(({draft,team:owner})=>btn('Восстановить LIVE · '+owner.name+' · '+draft.opponent+' · '+draft.date,()=>openMatchCenter(owner,refresh,{draftId:draft.id}),'wide'));
      const recovery=()=>{if(draftRows.length)body.append(disclosure('Сохранённые LIVE-матчи',draftRows.length+' в списке',draftRows));};
      const practice=()=>canOpenRehearsal()?btn('Тестовый LIVE-матч',openRehearsal):null;
      const tournaments=()=>btn('Организация соревнований',openTournaments);
      body.studioAction=id=>id==='tournaments'?openTournaments():toast('Сначала выбери команду');
      header.querySelector('.cs-resume')?.remove();
      if(ctx.shellActions){
        const menu=disclosure('Меню кабинета',null,[
          ...(ctx.shellUtilities||[]),management,
          btn('Аккаунт',()=>{menu.open=false;openAccount();},'wide'),
          ctx.onSettings?btn('Настройки',()=>{menu.open=false;ctx.onSettings();},'wide'):null,
          ctx.onBack?btn('Школьный кабинет',()=>{menu.open=false;ctx.onBack();},'wide'):null
        ]);
        menu.classList.add('cs-shell-menu');menu.querySelector('summary').replaceChildren(studioIcon('list'));
        menu.querySelector('summary').setAttribute('aria-label','Меню кабинета');
        menu.querySelector('summary').title='Меню кабинета';
        ctx.shellActions.replaceChildren(menu);
        ctx.onShellReady?.();
      }
      header.classList.toggle('cs-heading-only',Boolean(ctx.shellContext));
      if(!team){
        body.append(card('Ваша команда',[p('Добавьте первую волейбольную команду. Если команда уже была создана, проверьте архив.'),
          btn('+ Команда',()=>teamForm(null,refresh),'primary'),practice(),tournaments()]));
        recovery();
        return;
      }
      const view=C.teamView(data,team.id);
      const enterMatch=()=>openMatchCenter(team,refresh,currentDraft?{draftId:currentDraft.id}:undefined);
      const actions={
        tournaments:['Турниры','trophy',openTournaments],
        tactics:['Тактика','journal',()=>openTacticBoards(team)],
        ai:['TeachAI','quick',()=>openTeachAIHub({...view,team,archived:team.archived})],
        media:['Медиацентр','calendar',()=>team.archived?toast('Команда в архиве'):openMediaCenter(team,closeSheet)]
      };
      body.studioAction=id=>{
        if(id!=='other')return actions[id]?.[2]();
        openSheet(el('div',{class:'coach-form'},[el('h2',{text:'Ещё'}),
          quickLinks([['Аналитика','chart',()=>{closeSheet();go('analytics');}],...Object.values(actions),
            ['Календарь','calendar',()=>openWorkCalendar()],['Конспекты','journal',()=>openLibrary('coach')],
            ['Документы','journal',()=>openDocuments('teamReport')],['Инвентарь','classes',openInventory],
            ctx.onSettings?['Настройки','settings',()=>{closeSheet();ctx.onSettings();}]:null])]));
      };
      header.querySelector('h1').textContent=coachSections[section][0];
      if(currentDraft&&section!=='home'&&section!=='matches')(ctx.shellActions||header.querySelector('.coach-desk-topbar-actions')).prepend(btn('LIVE',enterMatch,'primary cs-resume'));
      const openResult=m=>m.imported?openImportedReport(m,view,()=>openVolleyImport(team,view,refresh,{matchId:m.id})):m.detail?openMatchReport(m,closeSheet):matchForm(team,view,m,refresh);
      if(section==='home'){
        const active=view.players.filter(p=>!p.archived),today=todayIso(),summary=studioSeasonSummary(view,today,{details:true});
        const upcoming=view.trainings.filter(t=>!t.held&&t.date>=today).sort(dateSort),next=upcoming[0];
        const fixture=team.archived?null:competitionOverview(team.id,data.coachLive,portalInfo(team.id)).next;
        const fixtureTime=fixture?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'}).format(fixture.startAt):'';
        let live='',liveScore=null,liveSets=null;
        if(currentDraft?.mode==='dual'){
          try{
            const state=replayDetailed(currentDraft);
            liveScore=state.score.ours+' : '+state.score.theirs;
            live='Партия '+(state.sets.length+(state.setEnded?0:1));
            const won=state.sets.reduce((sum,set)=>{if(set.ours!==set.theirs)sum[set.ours>set.theirs?0:1]++;return sum;},[0,0]);
            liveSets=won.join(' : ');
          }catch{live=' · проверь протокол';}
        }
        const latest=view.matches.slice().sort((a,b)=>dateSort(b,a))[0];
        const opponent=currentDraft?.opponent||fixture?.opponent||(!next&&latest?.opponent);
        const nextHeading=team.archived?'Архивная команда':currentDraft?'LIVE':fixture?'Ближайший матч':next?'Ближайшая тренировка':latest?'Последний матч':'Волейбол';
        body.append(el('section',{class:'cs-hub-banner'},[
          el('div',{class:'cs-v6-court-graphic','aria-hidden':'true'}),
          el('span',{class:'cs-v7-hub-ball','aria-hidden':'true'}),
          studioTeamCrest(team.name)?el('img',{class:'cs-hub-crest',src:studioTeamCrest(team.name),alt:''}):null,
          el('h2',{text:'Добрый день, тренер!'}),
          p((team.archived?'Архивная команда · ':'')+team.name+' · Сезон '+summary.current)
        ]));
        const fixtureTeam=(name,side)=>{
          const crest=currentDraft?.boardLogos?.[side]||fixture?.logos?.[side]||(!next&&!fixture&&!currentDraft?latest?.detail?.boardLogos?.[side]:null)||studioTeamCrest(name);
          return el('span',{class:'cs-fixture-team','data-side':side},[
            crest?el('img',{src:crest,alt:'',width:54,height:54}):studioIcon('crest'),
            el('span',{text:name})
          ]);
        };
        const recentScore=opponent&&!currentDraft&&!fixture&&latest?C.matchScore(latest):null;
        const matchScoreLabel=liveScore||(recentScore?recentScore.ours+' : '+recentScore.theirs:null);
        const hero=el('section',{class:'coach-desk-hero'+(opponent?' cs-versus':''),'data-fixture-state':currentDraft?'live':fixture?'scheduled':recentScore?'final':'idle'},[
          el('div',{class:'coach-desk-hero-content'},[
            el('div',{class:'cs-v5-match-heading'},[
              el('span',{class:'coach-desk-kicker',text:nextHeading}),
              currentDraft&&live?el('span',{class:'cs-v5-match-set',text:live}):fixture?el('small',{text:fixtureTime}):null,
              currentDraft?el('small',{class:'cs-fixture-storage',text:'Черновик',title:'Матч сохранён только на этом устройстве'}):null
            ]),
            opponent?el('h2',{class:'cs-fixture-pair'},[fixtureTeam(team.name,'ours'),el('span',{class:'cs-fixture-vs'+(matchScoreLabel?' cs-fixture-score':''),text:matchScoreLabel||'VS','aria-label':matchScoreLabel?'Счёт '+matchScoreLabel:'против'}),fixtureTeam(opponent,'theirs')]):
              el('h2',{text:next?.title||latest?.opponent||'Нет запланированных матчей'}),
            currentDraft?(liveSets?el('div',{class:'cs-v5-match-meta'},[el('span',{class:'cs-v5-sets-tally',text:'По партиям · '+liveSets})]):null):fixture?null:p(next?fmtFull(next.date)+' · '+next.time+' · '+next.minutes+' мин':latest?fmtFull(latest.date)+' · '+latest.sets.map(s=>s.ours+':'+s.theirs).join(' / '):'Добавь игроков или запланируй тренировку'),
            team.archived?null:el('div',{class:'cs-actions'},[
              btn(currentDraft?'Продолжить матч':fixture?'Подготовить матч':next?'Открыть тренировку':latest?'Разбор матча':'Запланировать',
                currentDraft||fixture?enterMatch:next?()=>trainingForm(team,view,next,refresh):latest?()=>openResult(latest):()=>trainingForm(team,view,null,refresh),'coach-desk-live'),
              currentDraft||fixture?null:btn('Подготовить матч',enterMatch)
            ])
          ])
        ]);
        const seasonMetrics=[
          ['Победы',summary.matches?summary.wins+' / '+summary.matches:'—','cup','С начала сезона','analytics',summary.matches?summary.wins/summary.matches:null],
          ['Матчи',summary.matches,'match','Завершено','matches',null],
          ['Посещаемость',summary.attendance==null?'—':summary.attendance+'%','calendar',summary.marked?summary.marked+' отметок':'Нет отметок','trainings',summary.attendance==null?null:summary.attendance/100],
          ['Игроки',active.length,'users','Активный состав','roster',null]
        ];
        body.append(hero,el('section',{class:'card-block cs-hub-metrics'},[
          el('div',{class:'cs-v7-season-heading'},[el('h2',{text:'Показатели сезона'}),el('small',{text:summary.current})]),
          el('div',{class:'dashboard-metrics coach-desk-stats'},seasonMetrics.map(([label,value,glyph,detail,dest,share])=>{
            const link=btn('',()=>go(dest),'cs-stat cs-v5-season-card');link.dataset.metric=dest;
            const tile=metric(label,value,glyph,detail);tile.querySelector('.metric-icon').replaceChildren(studioIcon(glyph));
            if(Number.isFinite(share))tile.append(el('span',{class:'cs-v5-stat-track','aria-hidden':'true'},[
              el('span',{style:'--cs-v5-stat-share:'+Math.round(share*100)+'%'})
            ]));
            link.append(tile);return link;
          }))
        ]));
        const trend=el('section',{class:'card-block cs-hub-trend'},[el('h2',{text:'Динамика результатов'}),p('Доля выигранных партий · до 8 завершённых матчей сезона'),
          trendChart(summary.trend,{min:0,max:100,unit:'%',label:'Доля выигранных партий по матчам',area:true,dateTicks:true})]);
        body.append(trend);
        const history=results(view.matches,openResult);
        history.append(btn('Все матчи',()=>go('matches'),'wide'));
        body.append(history);
        const taskHolder=el('div',{class:'attention-holder'}),tasks=coachTasks(data,team.id);
        const onTask=task=>{if(task.kind==='match')openMatchCenter(team,refresh,{draftId:task.target.draftId});else if(task.kind==='goal'){const player=view.players.find(p=>p.id===task.target.playerId);if(player)openPlayerGoals(team,player,closeSheet);}else if(task.kind==='training'){const t=view.trainings.find(t=>t.id===task.target.trainingId);if(t)trainingForm(team,view,t,refresh);}else if(task.kind==='backup'){closeSheet();ctx.onSettings?.();}else openWorkCalendar({date:task.target.date,source:'custom',span:'1'});};
        taskHolder.append(attentionPanel(tasks.concat(commonTasks(School.state.settings,[])),onTask,{compact:true}));
        Promise.all([listWork('event'),listWork('coachGoal')]).then(([events,goals])=>{if(seq===sequence&&taskHolder.isConnected)taskHolder.replaceChildren(attentionPanel(tasks.concat(commonTasks(School.state.settings,events),goalTasks(goals,team.id)),onTask,{compact:true}));}).catch(()=>{});
        const calendarRows=upcoming.slice(0,fixture?2:3).map(t=>({type:'training',date:t.date,time:t.time,title:t.title,open:()=>trainingForm(team,view,t,refresh)}));
        if(fixture){
          const time=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(fixture.startAt);
          calendarRows.unshift({type:'match',date:fixture.day,time,title:fixture.opponent,open:enterMatch});
        }
        body.append(el('div',{class:'coach-desk-agenda'},[
          el('section',{class:'card-block cs-hub-calendar'},[
            el('h2',{text:'Календарь команды'}),
            ...(calendarRows.length?calendarRows.slice(0,3).map(entry=>el('button',{class:'cs-calendar-row','data-event-kind':entry.type,type:'button',onclick:entry.open},[
              el('time',{datetime:entry.date,text:entry.date.slice(5).split('-').reverse().join('.')}),
              el('span',{class:'cs-v6-event-copy'},[el('small',{text:entry.type==='match'?'Матч':'Тренировка'}),el('strong',{text:entry.title})]),
              el('small',{text:entry.time||'—'})
            ])):[p('Нет ближайших тренировок и встреч.')]),
            btn('Открыть календарь',()=>openWorkCalendar(next?{date:next.date}:undefined),'wide')
          ]),
          taskHolder
        ]));
        recovery();
        const shortcuts=personalizedActions('coach',[actionTile('Studio','trophy',()=>openStudio({team:team.name,scope:team.id})),actionTile('Состав','classes',()=>go('roster')),actionTile('Тренировки','calendar',()=>go('trainings')),actionTile('Матчи','trophy',()=>go('matches')),actionTile('Аналитика','chart',()=>go('analytics')),actionTile('Соперники','trophy',()=>openOpponents(team,view)),actionTile('Нагрузка','chart',()=>openTrainingOverview(team,view)),team.archived?null:actionTile('Live-матч','quick',enterMatch),actionTile('Цели спортсменок','chart',()=>openTeamGoals(team)),actionTile('Конспекты','journal',()=>openLibrary('coach')),actionTile('Тактическая доска','classes',()=>openTacticBoards(team)),actionTile('Документы','journal',()=>openDocuments('teamReport')),actionTile('Инвентарь','classes',openInventory),actionTile('Достижения','trophy',()=>openAchievements({area:'coach'})),team.archived?null:actionTile('Помощник состава','quick',()=>openLineupAssistant(team,view))]);
        body.append(disclosure('Инструменты тренера','Ярлыки, документы и помощники',[
          shortcuts,btn('TeachApp Assistant',()=>openAssistant({area:'coach',state:School.state,data,teamId:team.id,onTask}))
        ]));
        body.append(disclosure('Соревнования и публикация','Турниры, зрительская страница и тестовый матч',[
          !team.archived?competitionCard(team,data,refresh):null,tournaments(),practice()
        ]));
        if(root.classList.contains('route-enter')&&!body.dataset.motionShown){body.dataset.motionShown='1';animateDashboard(body);}
      }else if(section==='roster'){
        const active=view.players.filter(p=>!p.archived),arch=view.players.filter(p=>p.archived);
        body.append(sectionIntro('Состав команды',active.length+' в активном составе','classes',team.archived?null:btn('+ Игрок',()=>playerForm(team,null,refresh),'primary')));
        if(!team.archived&&!db.isEncryptedStorage())body.append(rosterPublicationCard(team,active));
        body.append(el('section',{class:'cs-roster-directory','aria-label':'Игроки'},[...directory(team,view,C.positions,(player,opts)=>playerCard(team,player,view,refresh,opts),team.archived?null:player=>playerForm(team,player,refresh)),
          arch.length?disclosure('Архив игроков ('+arch.length+')',null,arch.map(player=>btn(label(player),()=>playerCard(team,player,view,refresh),'wide'))):null]));
        body.append(disclosure('Расстановка и развитие','Подбор состава, цели и тактическая доска',[
          team.archived?null:btn('Помощник стартового состава',()=>openLineupAssistant(team,view)),
          team.archived?null:btn('Генератор команд',()=>openCoachTeams(team,active,closeSheet)),
          btn('Цели спортсменок',()=>openTeamGoals(team)),btn('Тактическая доска',()=>openTacticBoards(team))
        ]));
      }else if(section==='trainings'){
        body.append(sectionIntro('Тренировки',coachSections.trainings[1],'calendar',team.archived?null:btn('+ Тренировка',()=>trainingForm(team,view,null,refresh),'primary')));
        body.append(studioNav('Тренировочный центр',[
          ['Календарь','calendar',()=>openWorkCalendar()],
          ...(!team.archived?[['Конструктор','plus',()=>trainingForm(team,view,null,refresh)],['Шаблоны','list',()=>chooseTrainingPlan((plan,exercises)=>trainingForm(team,view,null,refresh,{...plan,exercises}))]]:[]),
          ['Библиотека','list',()=>openLibrary('coach')],
          ['Посещаемость','users',()=>{const n=body.querySelector('.cs-training-schedule');n?.scrollIntoView({block:'start'});n?.querySelector('button')?.focus({preventScroll:true});}],
          ['Нагрузка','chart',()=>openTrainingOverview(team,view)],
          ['Тестирования','match',()=>{const n=body.querySelector('.cs-training-tests');if(n){n.open=true;n.querySelector('summary')?.focus();}}],
          ['План сезона','list',()=>openSeasonPlans(team)]
        ]));
        body.append(disclosure('Подготовка и конспекты','План сезона, библиотека и шаблоны',[
          btn('План сезона и недельные циклы',()=>openSeasonPlans(team)),
          btn('Библиотека и конспекты',()=>openLibrary('coach')),
          team.archived?null:btn('Из конспекта',()=>chooseTrainingPlan((plan,exercises)=>trainingForm(team,view,null,refresh,{...plan,exercises})))
        ]));
        const upcoming=view.trainings.filter(t=>!t.held&&t.date>=todayIso()).sort(dateSort);
        const upcomingSet=new Set(upcoming),history=view.trainings.filter(t=>!upcomingSet.has(t));
        for(const [title,list] of [['Расписание',upcoming],['История / не проведены',history]]){
          const nodes=list.map(t=>{
            const counts=Object.values(t.attendance);
            const alerts=C.trainingWarnings(t,view.players).length;
            return card(t.title,[p(fmtFull(t.date)+' · '+t.time+' · '+t.minutes+' мин · '+(t.held?'проведена':'не проведена')),
              t.exercises.length?schedule(t.exercises):p('План не заполнен'),
              team.archived?null:btn('Копировать план',()=>trainingForm(team,view,null,refresh,{...t,name:t.title})),
              p('Состав '+t.roster.length+' · явка '+counts.filter(x=>x!=='absent').length+' · нет отметки '+(t.roster.length-counts.length)),
              alerts?p('Совпадений с ограничениями: '+alerts):null,
              btn('Открыть план и посещаемость',()=>trainingForm(team,view,t,refresh),'wide'),
              disclosure('Управление записью',null,[btn('Удалить тренировку',()=>confirm('Удалить тренировку?','Будут удалены её план и посещаемость.',()=>C.removeEvent('coachTrainings',t.id),refresh),'danger')])]);
          });
          if(title==='Расписание'){const block=card(title,nodes.length?nodes:[p('Нет запланированных тренировок')]);block.classList.add('cs-training-schedule');body.append(block);}
          else body.append(disclosure('История тренировок',list.length+' записей',nodes.length?nodes:[p('Нет записей')]));
        }
        const testing=disclosure('Тестирования и нагрузка','Результаты тестов и самочувствие команды',[
          testList(team,view,refresh),btn('Нагрузка',()=>openTrainingOverview(team,view))
        ]);
        testing.classList.add('cs-training-tests');body.append(testing);
      }else if(section==='matches'){
        body.append(sectionIntro('Матчи',currentDraft?'Сохранённый LIVE · '+currentDraft.opponent:coachSections.matches[1],'trophy',team.archived?null:btn(currentDraft?'Продолжить матч':'Площадка и LIVE-матч',enterMatch,'primary')));
        recovery();
        body.append(quickLinks([actions.tournaments,actions.ai,actions.media,['Соперники','classes',()=>openOpponents(team,view)]]));
        body.append(disclosure('Подготовка и завершение матча','Досье, ручной результат и импорт',[
          currentDraft?btn('Площадка и LIVE-матч',()=>openMatchCenter(team,refresh)):null,
          btn('Предматчевое досье',()=>openPreMatchDossier(team)),
          team.archived?null:btn('+ Результат матча',()=>matchForm(team,view,null,refresh)),
          team.archived?null:btn('Импорт PDF VolleyPoint',()=>openVolleyImport(team,view,refresh)),practice()
        ]),disclosure('Соревнования и публикация','Турниры и зрительская страница',[
          !team.archived?competitionCard(team,data,refresh):null,tournaments()
        ]),disclosure('Разбор матчей','TeachAI и карточки соперников',[
          btn('TeachAI · Анализ матчей',()=>openTeachAIHub({...view,team,archived:team.archived})),btn('Соперники',()=>openOpponents(team,view))
        ]));
        body.append(historyPanel(view.matches,(m,s)=>{
          return card(m.opponent+' · '+s.setsWon+':'+s.setsLost,[p(fmtFull(m.date)+(m.competition?' · '+m.competition:'')),p(m.sets.map(x=>x.ours+':'+x.theirs).join(' / ')),p('Игроков в составе: '+m.roster.length),
            m.imported?btn('Импортированный протокол VolleyPoint',()=>openImportedReport(m,view,()=>openVolleyImport(team,view,refresh,{matchId:m.id})),'primary wide'):m.detail?btn('Протокол матча · PDF / печать',()=>openMatchReport(m,ui.closeSheet),'primary wide'):btn('Состав, партии и статистика',()=>matchForm(team,view,m,refresh),'wide'),disclosure('Разбор и действия',null,[btn('TeachAI · Разбор матча',()=>openTeachAI(m,{...view,team,archived:team.archived}),'wide'),m.detail?btn('Выводы и план работы',()=>openMatchDebrief(m),'wide'):null,m.detail?btn('Тактический разбор',()=>openMatchTactics(m),'wide'):null,m.detail||m.imported?btn('Видеоразбор',()=>openVideoReview(m,{players:view.players}),'wide'):null,team.archived?null:btn('Результат на зрительский сайт',()=>openPublicResult(team,m),'wide'),btn('Удалить матч',()=>confirm('Удалить матч?','Локальный результат и статистика будут удалены. Если он опубликован, уберите его отдельно в настройках зрительской страницы.',()=>C.removeEvent('coachMatches',m.id),refresh),'danger')])]);
        }));
      }else{
        body.append(sectionIntro('Аналитика',coachSections.analytics[1],'chart',btn('Сезонная аналитика',()=>openSeasonAnalytics(view),'primary')));
        const analyticsNav=studioNav('Performance Lab',[
          ['Обзор','chart',()=>body.querySelector('.cs-performance-grid')?.scrollIntoView({block:'start'})],
          ['Игроки','users',()=>body.querySelector('[aria-label="Игрок для статистики"]')?.focus()],
          ['Сочетания','grid',()=>openLineupAnalysis(view)],
          ['Расстановки','tactic',()=>openTeamTactics(view)],
          ['Разбор матчей','spark',()=>openTeachAIHub({...view,team,archived:team.archived})]
        ]);
        analyticsNav.classList.add('cs-v6-analytics-nav');
        const [overview,...routes]=analyticsNav.children;
        overview.setAttribute('aria-current','page');
        const rail=el('div',{class:'cs-v6-analytics-rail'},routes);
        analyticsNav.append(rail);
        const atEnd=()=>rail.scrollWidth-rail.clientWidth-rail.scrollLeft<5;
        const moreAnalytics=el('button',{class:'cs-v6-analytics-more',type:'button','aria-label':'Ещё разделы аналитики',
          title:'Прокрутить вкладки аналитики',
          onclick:()=>rail.scrollTo({left:atEnd()?0:rail.scrollLeft+Math.max(120,rail.clientWidth*.55),behavior:'auto'})
        },['›']);
        rail.addEventListener('scroll',()=>{
          const end=atEnd();
          moreAnalytics.textContent=end?'‹':'›';
          moreAnalytics.setAttribute('aria-label',end?'К началу разделов аналитики':'Ещё разделы аналитики');
        },{passive:true});
        body.append(el('div',{class:'cs-v6-analytics-nav-wrap'},[analyticsNav,moreAnalytics]));
        body.append(performanceOverview(view.matches,()=>openTeamTactics(view),view.players));
        body.append(quickLinks([actions.ai,actions.tactics,['Сочетания','classes',()=>openLineupAnalysis(view)],['Динамика','chart',()=>openTrainingDynamics(view)]]));
        body.append(disclosure('Расширенные отчёты','Тактика, игровые составы, цели и динамика',[
          btn('TeachAI · Анализ матчей',()=>openTeachAIHub({...view,team,archived:team.archived})),
          btn('Развитие команды и цели',()=>openTeamGoals(team)),btn('Тактическая аналитика матчей',()=>openTeamTactics(view)),
          btn('Аналитика игровых составов',()=>openLineupAnalysis(view)),btn('Недельная динамика подготовки',()=>openTrainingDynamics(view))
        ]));
        const filter=select([['','Вся команда'],...view.players.map(p=>[p.id,label(p)])]),stats=el('div',{class:'coach-stack'});
        filter.setAttribute('aria-label','Игрок для статистики');
        function draw(){
          const id=filter.value,chosen=id?view.matches.filter(m=>m.roster.includes(id)):view.matches;
          const won=chosen.filter(m=>{const s=C.matchScore(m);return s.ours>s.theirs;}).length;
          const lost=chosen.filter(m=>{const s=C.matchScore(m);return s.ours<s.theirs;}).length;
          stats.replaceChildren(results(chosen,openResult),p('Матчей: '+chosen.length+' · побед: '+won+' · поражений: '+lost+' · равный счёт: '+(chosen.length-won-lost)),
            metricTable(C.summarizeStats(chosen,id?[id]:null)),p('Ассисты: '+format(C.assistTotals(chosen,id||null).assists)+' · баллы (очки + ассисты): '+format(C.assistTotals(chosen,id||null).contribution)));
          const byPlayer=C.indexPlayerRecords(view.trainings);
          const attendanceRows=(id?view.players.filter(p=>p.id===id):view.players).map(player=>{
            const a=C.playerAttendance(player.id,byPlayer.get(player.id)||[]);
            return p(label(player)+' · '+format(a.pct)+(a.pct===null?'':'%')+' · явка '+(a.present+a.limited)+' · отсутствия '+a.absent+' · без отметки '+a.unknown);
          });
          stats.append(el('h3',{text:'Посещаемость'}),...attendanceRows);
          if(id)stats.append(el('h3',{text:'Динамика по матчам'}),...chosen.map(m=>p(fmtFull(m.date)+' · '+m.opponent+' · очки: '+format(m.stats[id]?.points))));
        }
        filter.onchange=draw;draw();body.append(card('Статистика команды',[field('Игрок / команда',filter),stats]),
          disclosure('Выгрузка CSV','Матчи и посещаемость',[
            p('CSV содержат имя игрока и результаты, но не ограничения нагрузки.'),
            btn('CSV · матчи',()=>download(C.coachCsv(view),'volleyball-matches')),btn('CSV · посещаемость',()=>download(C.attendanceCsv(view),'volleyball-attendance'))
          ]));
      }
    }catch(e){if(seq===sequence)body.replaceChildren(p('Не удалось открыть режим тренера: '+e.message),btn('Повторить',refresh));}
    finally{if(seq===sequence)body.setAttribute('aria-busy','false');}
  }
  await refresh();
}
