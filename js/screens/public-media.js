import {studioTeamCrest,studioIcon,studioButton} from '../coach-studio-design.js';
import * as P from '../public-publisher.js';
import * as W from '../workbench.js';
import {newsTypes,planMediaNews,planMediaTournament,newsDraftStatus,createMediaBackup,planMediaRecovery} from '../public-media.js';
import {newNewsDraft,tournamentProjection,postMatchMaterials} from '../public-media-drafts.js';
import {el,openSheet,openCoachWorkspace,coachSurfaceSelector,toast,confirmDialog} from '../ui.js';
import {openStudio} from './studio.js';
import {buildMatchRecap,buildMatchStory} from '../match-story.js';
import {openMatchStory} from './match-story.js';
import {loadCoachTeamScope} from '../coach.js';
import {todayIso} from '../model.js';
const p=text=>el('p',{text}),btn=(text,onclick,disabled=false)=>el('button',{type:'button',class:'btn wide',text,onclick,disabled}),card=(title,...children)=>el('section',{class:'card-block'},[el('h3',{text:title}),...children]),field=(label,control)=>el('label',{class:'field'},[el('span',{text:label}),control]);
const mediaKinds={news:'list',announcement:'calendar',achievement:'cup',result:'match'};
const draftStatus={unknown:'Серверная версия не получена',local:'Только локальный черновик',published:'Совпадает с публикацией',changed:'Изменён после публикации'};
export function mediaCover(type,title,date,team){
 const crest=studioTeamCrest(team);
 return el('div',{class:'cs-v5-media-cover','data-type':type},[
  el('div',{class:'cs-v6-cover-art','aria-hidden':'true'},[studioIcon(type==='news'?'ball':mediaKinds[type])]),
  el('div',{class:'cs-v6-cover-club'},[crest?el('img',{src:crest,alt:'',width:23,height:23}):studioIcon('crest'),el('span',{text:team})]),
  el('small',{text:newsTypes[type]}),el('h3',{text:title}),el('small',{text:date})]);
}
export function eventCover({type,team,opponent,score,date,competition,winner,title,fixture}){
 const badge=name=>{const src=studioTeamCrest(name);return el('div',{class:'cs-v7-cover-side'},[
  src?el('img',{src,alt:'',width:43,height:43}):studioIcon('crest'),el('strong',{text:name})]);};
 const time=fixture&&Number.isFinite(fixture.startAt)?new Date(fixture.startAt):null;
 const meta=[time?time.toLocaleString('ru-RU',{dateStyle:'medium',timeStyle:'short'}):date,fixture?.competition||competition].filter(Boolean).join(' · ');
 return el('article',{class:'cs-v7-event-cover','data-type':type},[
  el('div',{class:'cs-v7-event-stripe','aria-hidden':'true'}),el('header',{},[el('span',{text:newsTypes[type]}),meta?el('small',{text:meta}):null]),
  el('div',{class:'cs-v7-event-teams'},[badge(team),el('strong',{class:'cs-v7-event-score',text:score||'VS'}),badge(opponent)]),
  el('footer',{},[el('span',{text:winner?'Победитель: '+winner:title})])]);
}
function recentModels(matches,source,team,now=Date.now()){
 const valid=matches.slice().sort((a,b)=>b.date.localeCompare(a.date)).find(m=>postMatchMaterials(m,team,[],now).length);
 const fixture=(source.schedule||[]).filter(f=>f?.opponent&&Number.isFinite(f.startAt)&&f.startAt>now).sort((a,b)=>a.startAt-b.startAt)[0];
 const score=valid?postMatchMaterials(valid,team,[],now).find(m=>m.type==='result'):null;
 const won=valid?.sets.filter(s=>s.ours>s.theirs).length,lost=valid?.sets.filter(s=>s.theirs>s.ours).length;
 return [score?{...score,competition:valid.competition,winner:won===lost?'':won>lost?team:valid.opponent}:null,
  fixture?{type:'announcement',team,opponent:fixture.opponent,title:'Ближайшая игра',fixture}:null].filter(Boolean);
}
export function newsPreview(news){
 return el('article',{class:'media-news'},[el('p',{class:'cs-viewer-preview-kind',text:[news.date,newsTypes[news.type]].filter(Boolean).join(' · ')}),el('h3',{text:news.title}),el('p',{class:'media-body',text:news.body})]);
}
export async function openMediaCenter(team,back,finished=null){
 const body=el('div',{class:'vb-stack cs-media-hub'}),id=team.id;let version=null,busy=false,loadError='',selectedDraftId=null,filterState='all';
 const openPage=(node,opts)=>openCoachWorkspace('media',node,opts);
 const run=async fn=>{if(busy)return;busy=true;const surface=document.querySelector('.sheet.show')??document.querySelector('.cs-workspace-page.show[data-page=media]');const controls=[...(surface?.querySelectorAll('button,input,select,textarea')??[])],wasDisabled=controls.map(b=>b.disabled);controls.forEach(b=>b.disabled=true);try{await fn();}catch(e){toast(e.status===412?'Конфликт версии. Получите серверную версию и повторите предпросмотр.':e.message);}finally{busy=false;controls.forEach((b,i)=>b.disabled=wasDisabled[i]);}};
 const refresh=async()=>{version=null;loadError='';try{version=await P.loadMediaVersion(id);}catch(e){loadError=e.status===401||e.status===403?'Нет доступа к медиацентру (Firebase '+e.status+'). Проверьте подключение владельца и правила publicMedia.':e.message;throw e;}finally{await draw();}};
 const send=async(next,expected=version)=>{if(!version||version!==expected)throw Error('Сначала получите опубликованную версию');const etag=version.etag;version=null;try{version=await P.publishMediaVersion(id,next,etag);toast('Медиацентр обновлён и проверен');}finally{await draw();}};
 const edit=(old,seed=old)=>{if(busy)return;const type=el('select',{'aria-label':'Тип новости'},Object.entries(newsTypes).map(([value,text])=>el('option',{value,text})));type.value=seed?.type||'news';const date=el('input',{type:'date',value:seed?.date||todayIso(),'aria-label':'Дата новости'}),title=el('input',{value:seed?.title||'',maxlength:120,'aria-label':'Заголовок новости'}),text=el('textarea',{rows:6,maxlength:2000,'aria-label':'Текст новости'},[seed?.body||'']);const sheet=el('div',{class:'vb-stack cs-editor'},[el('h2',{text:'Черновик новости'}),p('Вводите только разрешённую к публикации информацию. Имена учащихся, контакты, сведения о здоровье и внутренние заметки не публикуйте.'),field('Тип',type),field('Дата',date),field('Заголовок',title),field('Текст',text),btn('Сохранить локально',()=>run(async()=>{const draft=newNewsDraft(id,{type:type.value,date:date.value,title:title.value,body:text.value},old);const input={...draft};if(!old)delete input.id;await W.saveWork(input);await draw();if(sheet.isConnected&&sheet.closest(coachSurfaceSelector))openPage(body,{fullHeight:true});})),btn('Назад',()=>{if(busy)return;void draw();openPage(body,{fullHeight:true});})]);
 const preview=el('article',{class:'card-block cs-preview','aria-label':'Предпросмотр новости'});
 function update(){
   preview.replaceChildren(el('p',{text:'Локальный предпросмотр · не опубликовано'}),
    el('div',{class:'cs-viewer-preview'},[newsPreview({type:type.value,date:date.value,title:title.value||'Без заголовка',body:text.value||'Текст новости появится здесь'})]));
 }
 sheet.addEventListener('input',update);update();
 const editor=el('div',{class:'vb-stack'},[...sheet.children]);
 const toggle=btn('Предпросмотр',()=>{
   sheet.classList.toggle('cs-reading');
   toggle.textContent=sheet.classList.contains('cs-reading')?'Редактировать':'Предпросмотр';
   toggle.setAttribute('aria-pressed',String(sheet.classList.contains('cs-reading')));
 });
 toggle.setAttribute('aria-pressed','false');sheet.append(toggle,editor,preview);
 openPage(sheet,{fullHeight:true});};
 const publish=async(draft)=>{if(!P.portalInfo(id).data.enabled)throw Error('Сначала опубликуйте страницу команды');if(!version)throw Error('Сначала получите опубликованную версию');const expected=version,plan=planMediaNews(expected.value,draft);if(!plan.changed){toast('Эта версия новости уже опубликована');return;}const describe=n=>n.date+' · '+newsTypes[n.type]+'\n'+n.title+'\n'+n.body;const preview=(plan.previous?'Текущая публикация:\n'+describe(plan.previous)+'\n\nНовая версия:\n':'Новая публикация:\n')+describe(plan.item);if(!await confirmDialog({title:plan.previous?'Заменить опубликованную новость?':'Опубликовать новость?',text:preview+'\n\nПодтвердите разрешение на публикацию.',ok:'Опубликовать'}))return;await send(plan.next,expected);};

 const recovery=()=>{if(busy||!version)return;const expected=version,address=P.portalLink(id);if(!address){toast('Нет адреса портала');return;}
 const data=P.portalInfo(id).data,portal=''+data.origin.replace(/\/$/,'')+'/publicTeams/'+data.owner+'/'+data.slug+'.json';
 const file=el('input',{type:'file',accept:'.json,application/json','aria-label':'Копия медиацентра'}),result=el('div',{class:'vb-stack'});
 const sheet=el('div',{class:'vb-stack'},[el('h2',{text:'Резервная копия медиацентра'}),p('Копия содержит только публичные новости и турнир. Восстановление добавляет отсутствующее, не заменяет существующее и не удаляет записи.'),btn('Сохранить JSON-копию',()=>run(async()=>{
  const backup=await createMediaBackup(portal,expected),url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'})),a=el('a',{href:url,download:'teachapp-public-media.json'});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);toast('Копия подготовлена');
 })),field('Выберите копию для восстановления',file),result,btn('Назад',()=>{if(!busy)openPage(body,{fullHeight:true});})]);
 file.onchange=()=>run(async()=>{
  result.replaceChildren();const f=file.files?.[0];if(!f)return;if(f.size>2000000)throw Error('Файл слишком большой');
  const backup=JSON.parse(await f.text()),plan=await planMediaRecovery(portal,expected,backup);
  result.append(p('Новых новостей: '+plan.added.length+' · конфликтов: '+plan.conflicts.length),...plan.added.map(n=>p(n.date+' · '+n.title+'\n'+n.body)),p(plan.addTournament?'Будет добавлен турнир: '+plan.next?.tournament?.name:'Новый турнир не добавляется.'));
  if(plan.overLimit||plan.conflicts.length||plan.tournamentConflict){result.append(p('Восстановление заблокировано: конфликт или превышен лимит 20 новостей.'));return;}
  if(!plan.changed){result.append(p('Нет отсутствующих публикаций.'));return;}
  result.append(btn('Подтвердить восстановление',()=>run(async()=>{
   if(version!==expected)throw Error('Серверная версия изменилась. Получите её заново.');
   if(!await confirmDialog({title:'Восстановить отсутствующие публикации?',text:'Будут добавлены только показанные публичные записи. Подтвердите разрешение на публикацию.',ok:'Восстановить'}))return;
   await send(plan.next,expected);openPage(body,{fullHeight:true});
  }),!P.portalInfo(id).data.enabled));
 });openPage(sheet,{fullHeight:true});};
 async function matchMaterials(initial=null){
  const {data}=await loadCoachTeamScope(id,'season');
  const records=(initial ? [initial.match] : data.coachMatches).slice().sort((a,b)=>b.date.localeCompare(a.date));
  const select=el('select',{'aria-label':'Завершённый матч'},records.map((m,i)=>el('option',{value:String(i),text:m.date+' · '+m.opponent})));
  const list=el('div',{class:'vb-stack'}),sheet=el('div',{class:'vb-stack'},[el('h2',{text:'Материалы матча'}),select,list,btn('Назад',()=>openPage(body,{fullHeight:true}))]);
  const show=()=>openPage(sheet,{fullHeight:true});
  function render(){
   const source=P.portalInfo(id).data;
   const record=records[Number(select.value)];
   const teamLabel=source.team||team.name;
   const story=buildMatchStory(record,teamLabel),recap=buildMatchRecap(record,teamLabel,story);
   const items=initial?.items || postMatchMaterials(record,source.team||team.name,source.schedule,Date.now(),{publishNumbers:source.settings?.numbers===true && source.settings.stats===true});
   const now=Date.now();
   const next=(source.schedule||[]).filter(f=>f?.opponent&&Number.isFinite(f.startAt)&&f.startAt>now).sort((a,b)=>a.startAt-b.startAt)[0];
   list.replaceChildren(...items.map(item=>{
    const sets=record?.sets||[];
    const won=sets.filter(s=>s.ours>s.theirs).length,lost=sets.filter(s=>s.theirs>s.ours).length;
    const winner=item.type==='result'&&won!==lost?(won>lost?item.team:item.opponent):'';
    const fixture=item.type==='announcement'&&next?.opponent===item.opponent&&new Date(next.startAt).toLocaleString('ru-RU',{dateStyle:'long',timeStyle:'short'})===item.details?next:null;
    const visual=item.type==='result'||item.type==='announcement'?
     eventCover({...item,competition:item.type==='result'?record?.competition:null,date:item.type==='announcement'?item.details:item.date,winner,fixture}):
     mediaCover(item.type,item.title,[item.date,record?.competition].filter(Boolean).join(' · '),item.team);
    return card(item.title,visual,p(item.details),
    btn('Оформить изображение',()=>openStudio({...item,scope:id},show)),
    item.title==='Обзор матча'?null:btn('Подготовить публикацию',()=>edit(null,{...item,body:[item.team+' — '+item.opponent,item.details].join('\n')})));}));
   if(story)list.prepend(card('Матч за 60 секунд',p('Интерактивная история по сохранённому результату. Просмотр и экспорт кадров без публикации.'),btn('Открыть историю матча',()=>openMatchStory(story,id,show))));
   if(recap)list.prepend(card('Текстовый обзор матча',p('Источник: '+recap.source+'. Черновик виден только в кабинете тренера.'),btn('Редактировать черновик обзора',()=>edit(null,recap))));
   if(!items.length)list.append(p('Материалы появятся после сохранения результата с подтверждённым счётом партий.'));
  }
  select.onchange=render;render();show();
 }
 async function draw(){const drafts=(await W.listWork('publicNewsDraft')).filter(r=>r.teamId===id);const banner=el('header',{class:'cs-v5-workspace-head cs-v5-media-head'},[el('h2',{text:'Медиацентр команды'}),studioButton({className:'primary',tone:'primary',text:'+ Новая публикация',onClick:()=>edit(null)})]);
 const crest=studioTeamCrest(team.name);
 const types=el('div',{class:'cs-media-types',role:'group','aria-label':'Тип новой публикации'},
  Object.entries(newsTypes).map(([type,label])=>{
   const button=btn(label,()=>edit(null,{type}));button.prepend(studioIcon(({news:'list',announcement:'calendar',achievement:'cup',result:'match'})[type]));
   return button;
  }));
 const latest=drafts.find(d=>d.id===selectedDraftId)??drafts[0]??null;
 let portal='';
 // The optional public link must not prevent the local editor from opening.
 if(P.portalInfo(id).data.enabled){
  try{portal=P.portalLink(id,document.baseURI);}catch{/* No configured public link. */}
 }
 const selectedNews=el('div',{class:'cs-viewer-preview-news'});
 function selectPreview(d){
  selectedDraftId=d?.id??null;selectedNews.dataset.type=d?.type||'news';
  selectedNews.replaceChildren(d?newsPreview(d):p('Пока нет локальных черновиков.'));
  for(const button of body.querySelectorAll('[data-preview-draft]'))button.setAttribute('aria-pressed',String(button.dataset.previewDraft===selectedDraftId));
 }
 selectPreview(latest);
 const viewer=el('div',{class:'cs-viewer-preview'},[
  el('div',{class:'cs-media-preview-team'},[crest?el('img',{src:crest,alt:'',width:32,height:32}):studioIcon('ball'),el('strong',{text:team.name})]),
  selectedNews
 ]);
 const sizeControls=['Широкий','Телефон'].map((name,i)=>el('button',{class:'btn',type:'button',text:name,
  'aria-pressed':String(i===0),onclick:()=>{
   viewer.classList.toggle('cs-viewer-preview-phone',i===1);
   sizeControls.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
  }}));
 const preview=el('article',{class:'card-block cs-media-preview','aria-label':'Предпросмотр публикации',tabindex:-1},[
  el('h3',{text:'Локальный предпросмотр'}),el('small',{text:'Вид статьи на сайте · черновик не опубликован'}),
  el('div',{class:'cs-media-preview-sizes',role:'group','aria-label':'Размер предпросмотра'},sizeControls),
  viewer,
  portal?el('a',{href:portal,target:'_blank',rel:'noopener noreferrer',text:'Открыть зрительский сайт'}):null
 ]);
 const workspace=el('div',{class:'cs-media-workspace'}),content=el('div',{class:'vb-stack'}),status=el('div',{class:'vb-stack'});
 const controls=[p(P.portalInfo(id).data.enabled?'Страница опубликована.':'Страница скрыта. Владелец может проверить и удалить сохранённые публикации до повторного открытия страницы.'),btn('Материалы завершённых матчей',()=>run(()=>matchMaterials())),btn(version?'Обновить серверную версию':'Получить серверную версию',()=>run(refresh)),loadError?el('p',{role:'alert',text:loadError}):null,version?card('Состояние медиацентра',p(version.exists?'На сервере сохранена публикация.':'Серверная публикация отсутствует.'),p('Новости: '+version.value.news.length+' / 20'),btn('Резервная копия и восстановление',recovery),version.exists?btn('Удалить все серверные публикации',()=>run(async()=>{if(!await confirmDialog({title:'Удалить весь медиацентр с сервера?',text:'Будут удалены все серверные новости и публичная копия турнира, включая скрытые записи. Локальные черновики, турнир и LIVE-счёт останутся.',ok:'Удалить',danger:true}))return;const etag=version.etag;version=null;try{version=await P.purgeMediaVersion(id,etag,{confirmed:true});toast('Удаление медиацентра подтверждено');}finally{await draw();}})):null):null];
 const draftCard=d=>{
  const state=newsDraftStatus(d,version);
  const select=el('button',{type:'button',class:'btn cs-v5-media-view','data-preview-draft':d.id,'aria-pressed':String(d.id===selectedDraftId),text:'Предпросмотр',onclick:()=>{
   selectPreview(d);
   if(globalThis.matchMedia?.('(max-width: 860px)').matches){
    preview.scrollIntoView({block:'start',behavior:'instant'});
    preview.focus({preventScroll:true});
   }
  }});
  const actions=el('details',{class:'cs-v5-media-actions'},[
   el('summary',{text:'Действия','aria-label':'Действия: '+d.title}),
   btn('Редактировать',()=>edit(d)),
   btn('Предпросмотр и публикация',()=>run(()=>publish(d)),!version||!P.portalInfo(id).data.enabled||state==='published'),
   btn('Удалить черновик',()=>run(async()=>{if(!await confirmDialog({title:'Удалить локальный черновик?',text:'Опубликованная копия останется доступной до отдельного снятия.',ok:'Удалить',danger:true}))return;await W.deleteWork(d.id,d.kind);await draw();}))]);
  return el('article',{class:'cs-media-material','data-type':d.type},[
   mediaCover(d.type,d.title,d.date,team.name),
   el('span',{class:'cs-v5-media-status','data-state':state,text:draftStatus[state]}),el('p',{class:'cs-v6-media-excerpt',text:d.body}),
   el('div',{class:'cs-v5-media-card-tools'},[select,actions])]);
 };
 const gallery=el('div',{class:'cs-v5-media-grid'});
 const total=el('p',{class:'cs-v6-media-count',role:'status'});
 const counts=Object.fromEntries(Object.keys(draftStatus).map(k=>[k,drafts.filter(d=>newsDraftStatus(d,version)===k).length]));
 const labels={all:'Все',unknown:'Не сверены',local:'Локальные',published:'Опубликованы',changed:'Изменены'};
 const filterButtons=Object.keys(labels).filter(k=>k==='all'||counts[k]||filterState===k).map(k=>{
  const button=studioButton({text:labels[k]+' · '+(k==='all'?drafts.length:counts[k]),pressed:false,onClick:()=>{filterState=k;drawGallery();}});
  button.dataset.state=k;
  return button;
 });
 function drawGallery(){
  const filtered=filterState==='all'?drafts:drafts.filter(d=>newsDraftStatus(d,version)===filterState);
  if(!filtered.some(d=>d.id===selectedDraftId))selectPreview(filtered[0]??null);
  gallery.replaceChildren(...(filtered.length?filtered.map(draftCard):[p(drafts.length?'Нет материалов с этим статусом.':'Сохрани первую новость, чтобы увидеть её здесь.')]));
  total.textContent='Материалов: '+filtered.length;
  for(const button of filterButtons)button.setAttribute('aria-pressed',String(button.dataset.state===filterState));
 }
 drawGallery();
 const source=P.portalInfo(id).data;
 let models=[];
 try{const scope=await loadCoachTeamScope(id,'season');models=recentModels(scope.data.coachMatches,source,source.team||team.name);}catch{/* Draft gallery must remain usable without the match archive. */}
 const featured=models.length?el('section',{class:'cs-v7-media-feature', 'aria-label':'Материалы из календаря и архива'},[
  el('header',{},[el('div',{},[el('small',{text:'ПО ДАННЫМ КОМАНДЫ'}),el('h3',{text:'Матч в фокусе'})]),
   btn('Материалы матчей',()=>run(()=>matchMaterials()))]),
  models.length>1?el('small',{class:'cs-rc-media-count',text:'Карточек: '+models.length+' · листай вправо'}):null,
  el('div',{class:'cs-v7-media-spotlights',role:'region','aria-label':'Карточки матчей',tabindex:models.length>1?0:null},models.map(eventCover))]):null;
 const publications=[
  el('section',{class:'cs-v5-media-drafts','aria-label':'Черновики'},[el('h3',{text:'Галерея материалов'}),el('div',{class:'cs-v6-media-filters',role:'group','aria-label':'Фильтр по статусу'},filterButtons),total,gallery]),
  version?card('Опубликованные новости',...version.value.news.map(n=>card(n.title,p(n.date),p(n.body),P.portalInfo(id).data.enabled?btn('Снять с публикации',()=>run(async()=>{if(await confirmDialog({title:'Снять новость?',text:n.title,ok:'Снять',danger:true}))await send({...version.value,news:version.value.news.filter(x=>x.publicId!==n.publicId)});})) : null)),...(!version.value.news.length?[p('Нет публикаций')]:[])):null
 ];
 const competitions=[btn('Выбрать турнир для публикации',()=>run(async()=>{if(!P.portalInfo(id).data.enabled)throw Error('Сначала опубликуйте страницу команды');if(!version)await refresh();const tournaments=await W.listWork('tournament');const preview=el('div',{class:'vb-stack'},[el('h2',{text:'Выберите турнир'}),p('Публичная копия содержит названия команд, места, расписание и итоговые счета. Обновляется только по подтверждению.'),...tournaments.map(t=>btn(t.name,()=>{if(busy)return;try{const expected=version;if(!expected)throw Error('Сначала получите опубликованную версию');const projection=tournamentProjection(t),plan=planMediaTournament(expected.value,projection);openSheet(el('div',{class:'vb-stack'},[el('h2',{text:projection.name}),p('Предпросмотр: '+projection.rows.length+' команд, '+projection.games.length+' игр'),...projection.rows.map(r=>p(r.place+' · '+r.name+' · '+r.points)),p(plan.previous?'Будет заменён турнир: '+plan.previous.name:'Новая публикация турнира'),...projection.games.map(g=>p(g.a+' — '+g.b+' · '+[g.date,g.time,g.venue,g.score||g.status].filter(Boolean).join(' · '))),btn('Подтвердить публикацию',()=>run(async()=>{if(!plan.changed){toast('Эта версия турнира уже опубликована');return;}if(version!==expected)throw Error('Серверная версия изменилась. Откройте предпросмотр заново.');if(!await confirmDialog({title:'Заменить публичный турнир?',text:'Подтвердите разрешение на публикацию всех названий, места и расписания. Существующая публичная копия турнира будет заменена.',ok:'Опубликовать'}))return;await send(plan.next,expected);openPage(body,{fullHeight:true});})),btn('Назад',()=>{if(!busy)openSheet(preview);})]));}catch(e){toast(e.message);}})),btn('Назад',()=>{if(!busy)openPage(body,{fullHeight:true});})]);openSheet(preview);})),version?.value.tournament?card('Публичный турнир',p(version.value.tournament.name),P.portalInfo(id).data.enabled?btn('Снять турнир',()=>run(async()=>{if(!await confirmDialog({title:'Снять турнир?',text:'Локальный турнир сохранится.',ok:'Снять',danger:true}))return;const next={...version.value};delete next.tournament;await send(next);})) : null) : null];
 const websiteEnabled=P.portalInfo(id).data.enabled;
 const activeStatus=el('section',{class:'cs-v5-media-health','aria-label':'Состояние публикации'},[el('strong',{text:websiteEnabled?'Публичный показ включён в настройках':'Публичный показ выключен в настройках'}),el('small',{text:'СИНХРОНИЗАЦИЯ'}),loadError?el('p',{role:'alert',text:loadError}):p(version?'Серверная версия получена.':'Серверная версия не загружена.'),...(!version?[btn('Получить серверную версию',()=>run(refresh))]:[])]);
 const sync=el('details',{class:'cs-v5-media-sync'},[el('summary',{text:'Сайт и синхронизация'}),...controls.filter(n=>n&&n.getAttribute('role')!=='alert')]);
 content.append(...[featured,types,...publications].filter(Boolean));status.append(preview,activeStatus,sync,card('Турниры',...competitions));
 workspace.append(content,status);body.replaceChildren(banner,workspace,btn('Назад',()=>{if(!busy)back();}));}
 try{await draw();if(finished){await matchMaterials(finished);return;}openPage(body,{fullHeight:true});if(P.portalInfo(id).connected)await run(refresh);}catch(e){toast(e.message);}
}
