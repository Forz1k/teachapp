import {connectPublicAdmin,adminDate,adminDateTime,parseAdminDateTime,nextAdminFixture,editAdminFixture,publicAdminZone} from './public-admin-service.js?editor=12.9.2-3';
import {planCoach,planMediaNews,newsTypes,prepareCoachPhoto,coachPhotoUrl} from './public-media.js?editor=12.9.2-3';

export function mountPublicAdmin(root,{document:doc=root.ownerDocument,connect=connectPublicAdmin,now=Date.now,preparePhoto=prepareCoachPhoto,loadTournaments=()=>import('./public-admin-tournaments.js?editor=12.9.2-2')}={}){
 const el=(tag,attrs={},...children)=>{
  const n=doc.createElement(tag);for(const [k,v] of Object.entries(attrs))if(v!=null)n.setAttribute(k,v);
  n.append(...children.filter(x=>x!=null));return n;
 };
 const button=(text,action,attrs={})=>{const b=el('button',{type:'button',...attrs},text);b.onclick=action;return b;};
 const field=(label,c)=>el('label',{},el('span',{},label),c);
 const dateLabel=new Intl.DateTimeFormat('ru-RU',{timeZone:publicAdminZone,dateStyle:'long',timeStyle:'short'});
 let current=null,run=0,clearPanel=()=>{};
 function login(){
  const mine=++run,form=el('form',{class:'admin-card admin-login'}),email=el('input',{type:'email',required:'',autocomplete:'username',name:'email',maxlength:'254'}),
   password=el('input',{type:'password',required:'',autocomplete:'current-password',name:'password'}),
   submit=el('button',{type:'submit',class:'admin-primary'},'Войти'),status=el('p',{role:'status',class:'admin-status'});
  form.append(el('span',{class:'admin-eyebrow'},'TEACHAPP  /  МАТЧ-ЦЕНТР'),el('h1',{},'Вход в редактор'),el('p',{class:'admin-muted'},'Войди с учётной записью Firebase, через которую публикуешь эту зрительскую страницу.'),field('Почта',email),field('Пароль',password),submit,status);
  root.replaceChildren(form);
  form.onsubmit=async event=>{
   event.preventDefault();if(submit.disabled)return;
   submit.disabled=true;submit.textContent='Входим…';status.textContent='';
   const secret=password.value;password.value='';
   try{
    const services=await connect({email:email.value.trim(),password:secret});
    if(mine!==run){services.close();return;}
    current=services;editor(services,mine);
   }catch(error){if(mine===run)status.textContent=error.message||'Не удалось войти. Проверьте учётную запись.';}
   finally{submit.disabled=false;submit.textContent='Войти';}
  };
 }
 function editor(services,mine){
  const isActive=()=>mine===run&&services.isActive(),status=el('p',{role:'status',class:'admin-status'});
  const notify=(message,kind='info')=>{if(isActive()){status.dataset.kind=kind;status.textContent=message;}};
  const panel=el('section',{class:'admin-content'}),nav=el('nav',{'aria-label':'Разделы редактора',class:'admin-nav'});
  const title=el('header',{class:'admin-head'},el('div',{},el('span',{class:'admin-eyebrow'},'TEACHAPP  /  МАТЧ-ЦЕНТР'),el('h1',{},'Редактор сайта'),el('p',{class:'admin-muted'},'Изменения попадут на зрительский сайт только после публикации.')),
   el('div',{class:'admin-actions'},el('a',{href:'../'},'Открыть сайт'),button('Выйти',()=>{close();login();})));
  root.replaceChildren(title,nav,status,panel);
  let pageRun=0;
  const tabs=new Map();
  async function show(name){
   clearPanel();clearPanel=()=>{};
   const page=++pageRun,valid=()=>isActive()&&page===pageRun;
   for(const [key,b] of tabs)b.setAttribute('aria-current',key===name?'page':'false');
   notify('');
   const mount=el('div',{});panel.replaceChildren(mount);
   if(name==='staff'){clearPanel=staff(mount,services,{valid,notify});return;}
   if(name==='news')return news(mount,services,{valid,notify});
   if(name==='schedule'||name==='home')return schedule(mount,services,{valid,notify,home:name==='home'});
   mount.textContent='Загружаем редактор турниров…';
   try{const module=await loadTournaments();if(valid()){mount.replaceChildren();await module.mountAdminTournaments(mount,{document:doc,services,notify,isActive:valid});}}
   catch(error){if(valid())mount.textContent=error.message||'Редактор турниров недоступен.';}
  }
  for(const [key,label] of [['home','Главная'],['schedule','Расписание'],['news','Новости'],['staff','Штаб'],['tournament','Турнир']]){
   const b=button(label,()=>void show(key));tabs.set(key,b);nav.append(b);
  }
  void show('home');
 }
 function staff(container,services,{valid,notify}){
  let loaded,editing=null,busy=false,photoBusy=false,photoPayload=null,pickVersion=0;
  const list=el('section',{class:'admin-card admin-list'});
  const form=el('form',{class:'admin-card admin-form'});
  const name=el('input',{required:'',maxlength:80}),role=el('input',{required:'',maxlength:80});
  const approved=el('input',{type:'checkbox',required:''});
  const save=el('button',{type:'submit',class:'admin-primary'},'Опубликовать карточку');
  const pick=el('input',{type:'file',accept:'image/jpeg,image/png,image/webp',name:'coach-photo'});
  const photoConsent=el('input',{type:'checkbox',name:'coach-photo-consent'});
  const preview=el('img',{class:'admin-coach-portrait',alt:'Предпросмотр фото тренера',hidden:''});
  const photoStatus=el('p',{class:'admin-muted',role:'status'});
  const clear=button('Убрать фото из формы',()=>{pickVersion++;photoBusy=false;pick.value='';photoPayload=null;photoConsent.checked=false;paintPhoto();});
  const revoke=button('Снять опубликованное фото',()=>{
   const row=loaded?.value.coaches.find(r=>r.publicId===editing);
   if(row?.photo&&confirm('Убрать фото с публичного сайта, сохранив имя и должность?')){
    const {photo,...rest}=row;void update(row.publicId,rest);
   }
  });
  function paintPhoto(message){
   const src=coachPhotoUrl({consentConfirmed:true,webp:photoPayload});
   const visible=!!src&&!doc.hidden;
   preview.hidden=!visible;if(visible)preview.src=src;else preview.removeAttribute('src');
   photoConsent.disabled=!src||photoBusy;clear.disabled=!src&&!photoBusy;
   revoke.disabled=!loaded?.value.coaches.find(r=>r.publicId===editing)?.photo||busy;
   save.disabled=!loaded||busy||photoBusy||!!src&&!photoConsent.checked;
   photoStatus.textContent=message??(photoBusy?'Готовим миниатюру…':src?'В таком кадре фото появится на сайте.':'Без фото сайт покажет нейтральную иконку.');
  }
  function fill(row){
   pickVersion++;photoBusy=false;pick.value='';editing=row?.publicId??null;name.value=row?.name??'';role.value=row?.role??'';
   approved.checked=row?.consentConfirmed===true;photoConsent.checked=row?.photo?.consentConfirmed===true;photoPayload=row?.photo?.webp??null;paintPhoto();
  }
  pick.onchange=async()=>{
   const file=pick.files?.[0];if(!file)return;
   const version=++pickVersion;photoBusy=true;photoConsent.checked=false;photoPayload=null;paintPhoto();
   try{
    const next=await preparePhoto(file,{doc});
    if(valid()&&version===pickVersion){photoPayload=next;photoBusy=false;paintPhoto();}
   }catch(error){if(valid()&&version===pickVersion){photoBusy=false;pick.value='';paintPhoto(error.message);}}
  };
  photoConsent.onchange=()=>paintPhoto();
  function draw(){
   const rows=loaded.value.coaches;
   list.replaceChildren(el('h2',{},'Тренерский штаб'));
   if(!rows.length)list.append(el('p',{},'Карточки пока не опубликованы.'));
   for(const row of rows)list.append(el('div',{},button(row.name+' · '+row.role,()=>fill(row)),
    button('Снять с публикации',()=>{if(confirm('Снять карточку «'+row.name+'»?'))void update(row.publicId,null);})));
  }
  async function update(id,card){
   if(busy)return;
   busy=true;form.inert=list.inert=true;paintPhoto();if(id&&valid())notify('Сохраняем изменения…');
   try{
    const next=id?await services.publishStaff(value=>planCoach(value,id,card),{expected:loaded}):await services.readStaff();
    if(valid()){loaded=next;fill(null);draw();if(id)notify('Изменения подтверждены сервером.');}
   }catch(error){
    if(error.status===401||error.status===403){loaded=null;list.replaceChildren(el('p',{},'Раздел недоступен: сервер ещё не разрешил отдельную публикацию тренерского штаба.'));}
    if(valid())notify(error.message,'error');
   }finally{busy=false;form.inert=list.inert=false;paintPhoto();}
  }
  form.append(el('h2',{},'Карточка тренера'),field('Имя для сайта',name),field('Должность',role),
   field('Получено согласие на публикацию имени и должности',approved),
   field('Фото тренера (необязательно)',pick),preview,photoStatus,
   field('Получено отдельное согласие на публикацию этого фото',photoConsent),
   el('div',{class:'admin-actions'},clear,revoke),
   el('p',{},'До 8 карточек. Имя и должность будут общедоступны. Контакты и личные сведения не публикуются.'),
   el('p',{class:'admin-muted'},'Фото готовится прямо в актуальном браузере. Если создание WebP не поддерживается, открой редактор в актуальном Chrome или Edge.'),
   save,button('Новая карточка',()=>fill(null)),button('Обновить',()=>void update()));
  form.onsubmit=e=>{e.preventDefault();if(loaded&&!busy&&!photoBusy&&approved.checked&&(!photoPayload||photoConsent.checked))void update(editing??'coach_'+crypto.randomUUID(),
   {name:name.value,role:role.value,consentConfirmed:approved.checked,publishedOn:adminDate(now()),...(photoPayload?{photo:{consentConfirmed:true,webp:photoPayload}}:{})});};
  container.append(el('div',{class:'admin-grid'},list,form));
  const onVisibility=()=>paintPhoto();doc.addEventListener('visibilitychange',onVisibility);void update();
  return ()=>{doc.removeEventListener('visibilitychange',onVisibility);loaded=null;fill(null);};
 }
 function news(container,services,{valid,notify}){
  let loaded=null,editing=null,busy=false;
  const list=el('div',{class:'admin-list'}),form=el('form',{class:'admin-card admin-form'});
  const formTitle=el('h2',{},'Новая новость'),type=el('select',{name:'type'}),date=el('input',{name:'date',type:'date',required:''}),
   title=el('input',{name:'title',required:'',maxlength:'120'}),body=el('textarea',{name:'body',required:'',maxlength:'2000',rows:'7'});
  const submit=el('button',{type:'submit',class:'admin-primary'},'Опубликовать новость'),cancel=button('Новая новость',()=>fill(null));
  for(const [v,label] of Object.entries(newsTypes))type.append(el('option',{value:v},label));
  form.append(formTitle,field('Тип',type),field('Дата',date),field('Заголовок',title),field('Текст новости',body),el('p',{class:'admin-muted'},'Не размещай персональные данные учеников без согласия на публикацию.'),el('div',{class:'admin-actions'},submit,cancel));
  const refresh=button('Загрузить с сайта',()=>void load());
  container.append(el('div',{class:'admin-grid'},el('section',{class:'admin-card'},el('h2',{},'Опубликованные новости'),refresh,list),form));
  function fill(row){editing=row;formTitle.textContent=row?'Редактирование новости':'Новая новость';type.value=row?.type??'news';date.value=row?.date??adminDate(now());title.value=row?.title??'';body.value=row?.body??'';}
  function redraw(){
   const rows=loaded?.value.news??[];
   list.replaceChildren(...(rows.length?rows.map(row=>button(row.title+' · '+row.date,()=>fill(row),{class:'admin-list-item'})):[el('p',{class:'admin-muted'},'Опубликованных новостей нет.')]));
  }
  async function load(){
   if(busy)return;busy=true;submit.disabled=refresh.disabled=true;
   try{const value=await services.readMedia();if(valid()){loaded=value;redraw();notify('Получена текущая версия новостей.');}}
   catch(error){if(valid())notify(error.message,'error');}
   finally{busy=false;submit.disabled=!loaded;refresh.disabled=false;}
  }
  form.onsubmit=async event=>{
   event.preventDefault();if(!loaded||busy)return;
   busy=true;submit.disabled=refresh.disabled=true;
   try{
    const draft={publicId:editing?.publicId??crypto.randomUUID(),type:type.value,date:date.value,title:title.value.trim(),body:body.value.trim()};
    if(!editing&&loaded.value.news.length>=20)throw Error('На сайте уже 20 новостей. Отредактируй существующую запись.');
    const saved=await services.publishMedia(value=>planMediaNews(value,draft).next,{expected:loaded});
    if(valid()){loaded=saved;redraw();fill(saved.value.news.find(r=>r.publicId===draft.publicId));notify('Новость опубликована и подтверждена сервером.');}
   }catch(error){if(valid())notify(error.message,'error');}
   finally{busy=false;submit.disabled=!loaded;refresh.disabled=false;}
  };
  fill(null);void load();
 }
 function schedule(container,services,{valid,notify,home}){
  let loaded=null,editing=null,busy=false;
  const next=el('p',{class:'admin-next'}),nextAction=button('Изменить время ближайшей встречи',()=>{const r=nextAdminFixture(loaded?.value??[],loaded?.match,now());if(r){fill(r);time.focus();}});
  const heading=el('section',{class:'admin-card admin-hero'},el('span',{class:'admin-eyebrow'},'НА ГЛАВНОЙ'),el('h2',{},'Ближайшая будущая встреча'),next,el('div',{class:'admin-actions'},nextAction));
  const list=el('div',{class:'admin-list'}),form=el('form',{class:'admin-card admin-form'});
  const title=el('h2',{},'Новая встреча'),opponent=el('input',{name:'opponent',required:'',maxlength:'100'}),time=el('input',{name:'startAt',type:'datetime-local',required:'',step:'60'});
  const submit=el('button',{type:'submit',class:'admin-primary'},'Опубликовать расписание');
  const remove=button('Удалить встречу',()=>{const chosen=editing;if(chosen&&doc.defaultView.confirm('Убрать «'+chosen.opponent+'» из публичного расписания?'))void save(rows=>rows.filter(row=>row.id!==chosen.id),null);},{class:'admin-danger'});
  const refresh=button('Загрузить с сайта',()=>void load());
  if(home)submit.textContent='Опубликовать расписание';
  form.append(title,field('Соперник',opponent),field('Дата и время (Челябинск, UTC+5)',time),el('div',{class:'admin-actions'},submit,...(!home?[button('Новая встреча',()=>fill(null)),remove]:[])));
  if(home){heading.lastElementChild.append(refresh);container.append(heading,form);form.hidden=true;}
  else container.append(el('div',{class:'admin-grid'},el('section',{class:'admin-card'},el('h2',{},'Опубликованное расписание'),refresh,list),form));
  function fill(row){editing=row;if(home)form.hidden=!row;title.textContent=row?'Редактирование встречи':'Новая встреча';opponent.value=row?.opponent??'';time.value=row?adminDateTime(row.startAt):'';remove.hidden=!row;buttons();}
  function buttons(){submit.disabled=!loaded||busy||loaded.blocked;remove.disabled=submit.disabled;refresh.disabled=busy;}
  function redraw(){
   const rows=loaded?.value??[], upcoming=nextAdminFixture(rows,loaded?.match,now());
   next.textContent=upcoming?upcoming.opponent+' · '+dateLabel.format(upcoming.startAt):'Будущих встреч пока нет.';
   nextAction.hidden=!upcoming;
   list.replaceChildren(...(rows.length?rows.map(row=>button(row.opponent+' · '+dateLabel.format(row.startAt),()=>fill(row),{class:'admin-list-item'})):[el('p',{class:'admin-muted'},'Расписание пусто.')]));
  }
  async function load(){
   if(busy)return;busy=true;buttons();
   try{
    const data=await services.readSchedule();
    if(valid()){loaded=data;redraw();if(home&&editing)fill(data.value.find(row=>row.id===editing.id));notify(data.blocked?'В эфире или идёт подготовка. Расписание можно менять после завершения матча.':'Получена текущая версия расписания.',data.blocked?'warning':'info');}
   }catch(error){if(valid())notify(error.message,'error');}
   finally{busy=false;buttons();}
  }
  async function save(change,selected){
   if(!loaded||busy)return;busy=true;buttons();
   try{const data=await services.publishSchedule(change,{expected:loaded});if(valid()){loaded=data;redraw();fill(selected?data.value.find(row=>row.id===selected):null);notify('Расписание опубликовано. Перед следующим LIVE в другой вкладке TeachApp проверь и при необходимости прими текущую версию с сервера.');}}
   catch(error){if(valid())notify(error.message,'error');}
   finally{busy=false;buttons();}
  }
  form.onsubmit=event=>{
   event.preventDefault();
   const chosen=editing?.id??null;
   try{const startAt=parseAdminDateTime(time.value),name=opponent.value.trim();if(startAt<=now()&&(!editing||startAt!==editing.startAt))throw Error('Укажите будущее время встречи.');
    void save(rows=>editAdminFixture(rows,{id:chosen,opponent:name,startAt}),chosen);
   }catch(error){notify(error.message,'error');}
  };
  fill(null);redraw();void load();
 }
 function close(){run++;clearPanel();clearPanel=()=>{};current?.close();current=null;}
 doc.defaultView?.addEventListener('pagehide',()=>{close();login();});
 login();
 return {close};
}
const root=typeof document==='undefined'?null:document.getElementById('viewer-admin');
if(root){
 if(globalThis.location?.origin==='https://live.myteachapp.ru')mountPublicAdmin(root);
 else{
  const a=document.createElement('a');a.href='https://live.myteachapp.ru/admin/';a.textContent='Открыть редактор на зрительском сайте';
  root.replaceChildren(a);
 }
}
