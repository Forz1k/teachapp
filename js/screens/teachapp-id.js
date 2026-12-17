/* Main PWA account UI; enabled only by reviewed deployment config.
 * The pairing code is an existing relay invitation, not a backup of records.
 * Recipient confirmation precedes any local credential changes. */
import {accountRuntime} from '../account-runtime.js';
import {createPairingRequest,approvePairing,receivePairing,pairingFingerprint} from '../account-pairing.js';
import {readPersonalCode,savePersonalCode} from '../personal-sync.js';
import {createDeviceInvite,redeemDeviceInvite,parseInvite} from '../device-invite.js';
import {readSyncIdentity,readTrustedProfile,hasTrustedProfileRecord,createTrustedInvite,redeemTrustedInvite,parseTrustedInvite,saveTrustedProfile} from '../device-trust.js';
import {syncAreas,syncStatus,migrationBindingStatus} from '../sync.js';
import {syncCredentialStorage} from '../sync-credential-storage.js';
import {encryptedStorageAllowed} from '../db.js';
import * as S from '../store.js';
import * as D from '../db.js';
import {prepareProtectedTidV2,migratePreparedTidV2,cancelPreparedTidV2,prepareJoinProtectedTidV2,TID_V2_CHECKPOINT} from '../tid-v2-storage.js';
import {el,openSheet,closeSheet,toast,promptDialog,confirmDialog} from '../ui.js';
import {protectedTidV2Maintenance} from '../tid-v2-runtime.js';
import {openTrustedDevices} from './trusted-devices.js';
import {runTidSync,reviewTidSync,tidSyncStatus,tidSyncLabel,tidNeedsFirstReview} from '../tid-sync.js';
import {withSyncSession} from '../auto-sync.js';
import {openSync} from './sync.js';
import {lessonHistoryKey} from '../grade-history.js';
const p=text=>el('p',{text}),btn=(text,onclick,primary=false)=>el('button',{type:'button',class:'btn wide'+(primary?' primary':''),text,onclick}),field=(name,node)=>el('label',{class:'field'},[el('span',{text:name}),node]);
async function recipientReady(){
 if(readSyncIdentity()||hasTrustedProfileRecord()||syncCredentialStorage().getItem('teachapp.personal-sync.v1')!==null)throw Error('На этом устройстве уже есть подключение. Сначала согласуйте его в настройках, не удаляя данные.');
 for(const area of Object.keys(syncAreas)){
  const [cp,binding]=await Promise.all([syncStatus(area),migrationBindingStatus(area)]);
  if(cp||binding.status!=='none')throw Error('На устройстве есть контрольная точка или незавершённый перенос. Сначала согласуйте существующее подключение.');
 }
}
export function openTeachAppId(back=closeSheet,{firstReview=false}={}){
 const runtime=accountRuntime(),root=el('div',{class:'coach-stack teach-id-panel'}),content=el('div',{class:'coach-stack'}),notice=el('p',{role:'status'});let closed=false,busy=false,local=null,received=null;
 const allowed=()=>!closed&&root.isConnected&&document.visibilityState!=='hidden'&&!document.body.classList.contains('privacy-covered')&&encryptedStorageAllowed();
 const guard=()=>{if(!allowed())throw Error('Операция прервана');};
 async function report(error,hadSession){
  if(!allowed())return;
  if(error.status===401&&!runtime.status()){
   local=null;received=null;
   if(hadSession)await draw();
   if(allowed())notice.textContent='Сервер отклонил сессию. Устройство не подключено. Восстановите вход или отключите сохранённое устройство.';
  }else notice.textContent=error.message;
 }
 const run=fn=>async()=>{if(busy||!allowed())return;busy=true;notice.textContent='';const hadSession=!!runtime.status();try{await fn();}catch(e){try{await report(e,hadSession||!!content.querySelector('[data-account-connected]'));}catch(error){if(allowed())notice.textContent=error.message;}}finally{busy=false;}};
 const request=(path,method='GET',body)=>runtime.request(path,method,body);
 async function draw(){
  guard();const state=runtime.status();content.replaceChildren();
  if(!runtime.configured){content.append(p('Единый вход ещё не настроен для этого адреса. Старые подключения продолжают работать.'));return;}
  if(!state){
   const email=el('input',{type:'email',autocomplete:'username','aria-label':'Почта TeachApp ID'}),password=el('input',{type:'password',autocomplete:'current-password','aria-label':'Пароль TeachApp ID'}),name=el('input',{type:'text',value:'Моё устройство',maxlength:60,'aria-label':'Название устройства'}),remember=el('input',{type:'checkbox','aria-label':'Запомнить вход',checked:!runtime.protectedRestoreEnabled?.()});
   const setup=el('details',{class:'card-block'},[el('summary',{text:'Первичная настройка / восстановление владельца'}),p('Только для владельца настроенного пространства. Для первого запуска нужен отдельный код и сохранённый вне приложения код восстановления.')]);
   const workspaceName=el('input',{type:'text',value:'TeachApp',maxlength:100,'aria-label':'Название пространства'}),rootCode=el('input',{type:'password',autocomplete:'off','aria-label':'Код первичной настройки'}),recoveryCode=el('input',{type:'password',autocomplete:'off','aria-label':'Код восстановления'});
   setup.append(field('Название пространства',workspaceName),field('Код первичной настройки',rootCode),field('Код восстановления',recoveryCode),btn('Создать новый код восстановления',run(async()=>{
    const value=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
    const saved=await promptDialog({title:'Сохраните код отдельно',text:'Скопируйте в защищённый менеджер паролей или на отдельный носитель. TeachApp не сохранит этот код.',value,multiline:true,ok:'Код сохранён'});if(saved!==value)return;guard();recoveryCode.value=value;
   })),btn('Настроить владельца',run(async()=>{
    if(!await confirmDialog({title:'Создать пространство?',text:'Только новое пространство. Существующая база не заменяется. Проверьте, что независимый код восстановления сохранён.',ok:'Настроить'}))return;
    const secret=password.value,credential=rootCode.value.trim(),recovery=recoveryCode.value.trim();password.value=rootCode.value=recoveryCode.value='';guard();
    await runtime.provision({email:email.value.trim(),password:secret,name:workspaceName.value.trim(),credential,recoveryCode:recovery,mode:'identity/setup'});guard();
    setup.open=false;notice.textContent='Владелец настроен. Войдите обычным способом.';
   })),btn('Восстановить владельца',run(async()=>{
    if(!await confirmDialog({title:'Восстановить доступ владельца?',text:'Все прежние сессии владельца и его активное управление LIVE будут отозваны. Записи пространства сохранятся. Доступ старого relay отзывается отдельно.',ok:'Восстановить',danger:true}))return;
    const secret=password.value,credential=recoveryCode.value.trim();password.value=rootCode.value=recoveryCode.value='';guard();
    await runtime.provision({email:email.value.trim(),password:secret,credential,mode:'identity/recover'});guard();setup.open=false;notice.textContent='Доступ восстановлен. Войдите обычным способом.';
   })));
   content.append(...[runtime.remembered()?p('Сохранённый вход не подтверждён. Восстановите его или отключите это устройство.'):p('Войдите один раз на личном устройстве. Существующие записи и ключи остаются на месте.'),field('Почта',email),field('Пароль',password),field('Устройство',name),runtime.canRemember()?field('Запомнить вход (только на личном устройстве)',remember):p('В этом режиме вход хранится только до закрытия защищённого сеанса.'),btn('Войти',run(async()=>{const secret=password.value;password.value='';await runtime.signIn({email:email.value.trim(),password:secret,deviceName:name.value.trim(),rememberLogin:remember.checked&&runtime.canRemember()});guard();await draw();}),true),runtime.remembered()?btn('Восстановить вход',run(async()=>{await runtime.restore({explicit:true});guard();await draw();})):null,runtime.remembered()?btn('Забыть / отключить сохранённое устройство',run(async()=>{const result=await runtime.logout();notice.textContent=result.revoked&&result.forgotten?'Устройство отключено':'Вход закрыт. Серверный отзыв или удаление сохранённого входа не подтверждены.';await draw();})):null,!runtime.remembered()?setup:null].filter(Boolean));return;
  }
  let peers=[];const devices=el('div',{class:'coach-stack'}),requests=el('div',{class:'coach-stack'}),pair=el('div',{class:'coach-stack'});
  async function refreshDevices(){
   const {devices:list,canRevokeAll}=await request('devices');guard();peers=list.filter(d=>!d.current);devices.replaceChildren(...list.map(d=>el('div',{class:'card-block'},[el('strong',{text:d.name+(d.current?' · это устройство':'')}),p(d.expiresAt>Date.now()?'Сессия активна':'Вход сохранён'),d.current?null:btn('Отключить устройство',run(async()=>{if(!await confirmDialog({title:'Отключить '+d.name+'?',text:'Сессия TeachApp ID будет отозвана. Старые ключи relay и уже скачанные данные не удаляются; доступ relay отзывается отдельно.',ok:'Отключить',danger:true}))return;await request('devices/revoke','POST',{deviceId:d.id});await refreshDevices();}))])));
   if(canRevokeAll===true)devices.append(btn('Выйти на всех устройствах TeachID',run(async()=>{
    if(!await confirmDialog({title:'Выйти на всех устройствах TeachID?',text:'Сессии этого рабочего пространства будут отозваны, в том числе текущая. Если устройство управляет матчем через TeachID, оно потеряет управление. Локальные данные, вход Firebase и прежние подключения не удаляются.',ok:'Выйти на всех устройствах',danger:true}))return;
    guard();
    const result=await runtime.logoutEverywhere();local=null;received=null;
    notice.textContent=result.forgotten?'Все сессии TeachID этого пространства отозваны.':'Сессии TeachID отозваны. Этот браузер не подтвердил удаление сохранённого входа.';
    await draw();
   })));

  }
  async function refreshRequests(){
   const {requests:list}=await request('sync-pairing');guard();
   requests.replaceChildren(...list.filter(r=>r.source===state.deviceId&&!r.ready).map(r=>el('div',{class:'card-block'},[p('Запрос устройства · до '+new Date(r.expiresAt).toLocaleTimeString('ru-RU')),btn('Подтвердить подключение',run(async()=>{
    const fingerprint=await pairingFingerprint(state.workspace,r),entered=await promptDialog({title:'Проверьте новое устройство',text:'Введите код проверки, который видите на новом устройстве. Не подтверждайте запросы, которые не создавали.',ok:'Проверить'});if(entered===null)return;
    if(entered.replace(/\s/g,'').toUpperCase()!==fingerprint.replace(/\s/g,''))throw Error('Код проверки не совпал');
    guard();const profile=readTrustedProfile(),personal=profile?null:readPersonalCode();if(!profile&&!personal)throw Error('На этом устройстве нет действующих ключей синхронизации');
    let code;
    if(profile){
     const admin=await promptDialog({title:'Выдать индивидуальный ключ relay',text:'Для существующего сервера v2 требуется его ключ администратора. Он не сохраняется и не передаётся TeachApp ID.',password:true,ok:'Продолжить'});if(!admin)return;
     if(!await confirmDialog({title:'Разрешить новое устройство?',text:'Передаются только ключи доступных контуров. Новое устройство получит собственный ключ relay; данные не записываются.',ok:'Разрешить'}))return;
     guard();const result=await createTrustedInvite({profile,adminToken:admin,name:'TeachApp ID '+r.target.slice(0,8)});
     code=result.code;
     try{await approvePairing(runtime,state.workspace,r,entered,code);}catch(error){throw Error('Результат передачи не подтверждён. Проверьте запрос и ключ relay устройства '+result.deviceId+' в списке v2.');}
    }else{
     if(!await confirmDialog({title:'Подключить к существующему TAP1?',text:'Это старый общий ключ. Отзыв TeachApp ID не отзовёт его на relay. Для индивидуального отзыва используйте v2.',ok:'Разрешить'}))return;
     guard();code=await createDeviceInvite(personal);guard();await approvePairing(runtime,state.workspace,r,entered,code);
    }
    notice.textContent='Приглашение передано. Подтвердите получение на новом устройстве.';await refreshRequests();
   }))])));
   if(!requests.childNodes.length)requests.append(p('Нет ожидающих запросов от других устройств.'));
   const mine=list.find(r=>r.target===state.deviceId);
   if(local&&(!mine||mine.id!==local.row.id||local.row.expiresAt<=Date.now()))local=null;
   const hasConnection=!!readSyncIdentity()||hasTrustedProfileRecord()||syncCredentialStorage().getItem('teachapp.personal-sync.v1')!==null;
   const source=el('select',{'aria-label':'Устройство с данными'},[el('option',{value:'',text:'Выберите устройство с данными'}),...peers.map(d=>el('option',{value:d.id,text:d.name+' · '+d.id.slice(0,8)}))]);
   pair.replaceChildren(...[hasConnection?p('Это устройство уже подключено к данным. Подтвердите запрос с нового устройства ниже.'):null,hasConnection?btn('Открыть синхронизацию',()=>openSync({fromAccount:true,back:()=>openTeachAppId(back)}),true):null,!mine&&!hasConnection&&peers.length?field('Устройство с данными',source):null,!mine&&!hasConnection&&!peers.length?p('Войдите в тот же аккаунт на устройстве с данными, затем обновите список устройств.'):null,mine&&!local?p('Запрос создан в другом сеансе или после перезапуска. Отмените его и создайте новый код проверки.'):null,local?p('Код проверки: '+local.fingerprint):null,local&&!mine?.ready?p('Ожидаем подтверждение на устройстве с данными. После подтверждения нажмите «Обновить запросы».'):null,local&&mine?.ready&&!hasConnection?btn('Получить подключение',run(async()=>{
    await recipientReady();guard();received=await receivePairing(runtime,state.workspace,local);local=null;
    const endpoint=received.kind==='device'?parseTrustedInvite(received.code).endpoint:parseInvite(received.code).endpoint;
    if(!await confirmDialog({title:'Принять подключение?',text:'Сервер: '+endpoint+'. Существующие записи не заменяются. Первую сверку подтвердите в настройках синхронизации.',ok:'Подключить'})){received=null;return;}
    await recipientReady();guard();
    if(received.kind==='device'){const profile=await redeemTrustedInvite(received.code);await recipientReady();guard();saveTrustedProfile(profile);}
    else{const code=await redeemDeviceInvite(received.code);await recipientReady();guard();savePersonalCode(code);}
    received=null;S.notify();notice.textContent='Подключение сохранено. Нажмите «Открыть синхронизацию» и подтвердите первую сверку.';await refreshRequests();
   }),true):null,mine?btn('Отменить мой запрос',run(async()=>{await request('sync-pairing/cancel','POST',{id:mine.id});local=null;received=null;await refreshRequests();})):!hasConnection&&peers.length?btn('Запросить подключение к данным',run(async()=>{await recipientReady();guard();if(!source.value)throw Error('Выберите доверенное устройство с данными');local=await createPairingRequest(runtime,state.workspace,state.deviceId,source.value);guard();await refreshRequests();}),true):null].filter(Boolean));
  }
  content.append(el('strong',{text:'TeachApp ID подключён','data-account-connected':'true'}),p(state.remembered?'Вход запомнен на этом устройстве':'Вход до завершения сеанса'),btn('Выйти',run(async()=>{const result=await runtime.logout();local=null;received=null;notice.textContent=result.revoked&&result.forgotten?'Устройство отключено':'Вход закрыт. Проверьте серверный отзыв и сохранённый вход.';await draw();})));
  const managesDevices=['owner','coach'].includes(state.member.role);
  if(managesDevices)content.append(el('h3',{text:'Устройства'}),btn('Обновить устройства',run(async()=>{await refreshDevices();if(state.member.role==='owner'&&!runtime.nativeSyncEnabled)await refreshRequests();})),devices);
  if(state.member.role==='athlete'){
   const panel=el('section',{class:'coach-stack','aria-label':'Личный кабинет спортсмена'});
   const profilePath='teams/'+encodeURIComponent(state.member.teamId)+'/athletes/'+encodeURIComponent(state.member.athleteId);
   async function refreshProfile(){
    const profile=await request(profilePath);
    guard();
    const {schedule,assignments,goals}=profile.record;
    const attendance=schedule.filter(item=>item.attendance==='present'||item.attendance==='absent');
    const responses=new Map(profile.responses.map(reply=>[reply.assignmentId,reply.response]));
    const replyLabels={seen:'Прочитано',ready:'Готово к проверке',question:'Есть вопрос'};
    const sections=[el('h3',{text:'Мой кабинет'}),p('Посещено: '+attendance.filter(item=>item.attendance==='present').length+' из '+attendance.length+' отмеченных занятий'),el('h4',{text:'Расписание'})];
    const recorded=schedule.filter(item=>item.matchStats);
    if(recorded.length){
     const points=recorded.reduce((sum,item)=>sum+item.matchStats.points,0);
     const assists=recorded.reduce((sum,item)=>sum+item.matchStats.assists,0);
     sections.push(p('Матчей со статистикой: '+recorded.length+' · Очки: '+points+' · Ассисты: '+assists));
    }
    for(const item of schedule)sections.push(p([item.date,item.time,item.title,item.attendance==='present'?'Присутствие':item.attendance==='absent'?'Пропуск':''].filter(Boolean).join(' · ')));
    if(!schedule.length)sections.push(p('Занятий пока нет'));
    sections.push(el('h4',{text:'Цели'}),...goals.map(goal=>p(goal.name+' · до '+goal.to)));
    sections.push(el('h4',{text:'Задания'}),p('Выполнено: '+assignments.filter(item=>item.status==='done').length+' из '+assignments.length));
    for(const item of assignments){
     sections.push(el('strong',{text:item.name}),p('До '+item.due));
     if(responses.has(item.id))sections.push(p(replyLabels[responses.get(item.id)]));
     if(item.status==='open')for(const [response,label] of Object.entries(replyLabels)){
      sections.push(btn(label,run(async()=>{
       await request(profilePath+'/respond','POST',{assignmentId:item.id,response,expectedRevision:profile.revision});
       guard();await refreshProfile();
      })));
     }
    }
    const inbox=btn('Проверить уведомления',run(async()=>{
     const result=await request('notification/provider/inbox');
     guard();notice.textContent=result.pending?'В личном кабинете есть обновления.':'Новых уведомлений нет.';
    }));
    panel.replaceChildren(...sections,btn('Обновить кабинет',run(refreshProfile)),inbox);
   }
   content.prepend(panel);
   await refreshProfile();
  }
  if(managesDevices)await refreshDevices();
  if(state.member.role==='owner'&&runtime.nativeSyncEnabled){
   const syncNotice=p(tidSyncLabel()),reviewBox=el('div',{class:'coach-stack'}),syncNow=async (initialize,resolution=null)=>{const report=await withSyncSession(()=>runTidSync({runtime,initialize,permitted:allowed,resolution}));if(!report)throw Error('Закройте другие вкладки TeachApp');if(report.areas.some(x=>x.changed))await S.load();guard();syncNotice.textContent=tidSyncLabel(report);return report;};
   async function reviewData(first=false){
    reviewBox.replaceChildren();const preview=await withSyncSession(()=>reviewTidSync({runtime,permitted:allowed}));guard();if(!preview)throw Error('Закройте другие вкладки TeachApp');
    if(!['conflict','review-ready'].includes(preview.status)){reviewBox.append(p(tidSyncLabel({phase:'finished',areas:[preview]})));return;}
    if(first)reviewBox.append(el('h3',{text:'Первое объединение данных'}),p('Проверьте данные устройства и облака. Без вашего подтверждения ничего не будет изменено. Сохраните независимую резервную копию.'));
    const selections=[],rows=preview.details??[],paired=new Map(),skip=new Set();
    if(runtime.tidV2LabEnabled===true&&D.isEncryptedStorage()){
     for(const row of rows){
      const mark=row.local;
      if(row.store!=='marks'||!mark?.studentId||!mark.lessonId||!row.remote||[row.base,row.remote].some(r=>r&&(r.studentId!==mark.studentId||r.lessonId!==mark.lessonId)))continue;
      const id=lessonHistoryKey(mark.studentId,mark.lessonId);
      const history=rows.find(h=>h.store==='workRecords'&&h.id===id&&!skip.has(h.key)&&[h.local,h.remote].every(r=>r?.kind==='gradeHistory'&&r.scope==='lesson'));
      if(history){paired.set(row.key,history);skip.add(history.key);}
     }
    }
    const labels=paired.size?await D.transaction(['students','lessons'],'readonly',async stores=>new Map(await Promise.all(rows.filter(r=>paired.has(r.key)).map(async row=>{
     const [student,lesson]=await Promise.all([stores.students.get(row.local.studentId),stores.lessons.get(row.local.lessonId)]);
     return [row.key,[student?.fullName,lesson?.date].filter(Boolean).join(' · ')];
    })))):new Map();
    guard();
    const formatGrade=(m,h)=>[...[m.value,...(m.extraGrades??[])].filter(Boolean),m.weight===2?'вес 2':null,m.uniform?'отметка формы':null,
     (h.events?.length??0)+' изменений в истории'].filter(Boolean).join(' · ');
    for(const row of rows){
     if(skip.has(row.key))continue;
     const history=paired.get(row.key),schoolSettings=row.store==='meta'&&row.id==='settings';
     const title=history?'Оценка и история'+(labels.get(row.key)?' · '+labels.get(row.key):''):schoolSettings?'Настройки школы · учебный год и периоды':row.store+' · '+row.id;
     const select=el('select',{'aria-label':'Версия '+title},[el('option',{value:'',text:'Выберите версию'}),el('option',{value:'local',text:'На этом устройстве'}),el('option',{value:'remote',text:'В облаке'})]);
     if(history){
      selections.push({keys:[row.key,history.key],select});
      reviewBox.append(el('div',{class:'card-block','data-sync-grade-review':''},[el('strong',{text:title}),p('На этом устройстве: '+formatGrade(row.local,history.local)),p('В облаке: '+formatGrade(row.remote,history.remote)),field('Выбор оценки вместе с её историей',select)]));
      continue;
     }
     const show=x=>x===null?'Удалена':JSON.stringify(x,null,2);
     selections.push({keys:[row.key],select});
     reviewBox.append(el('div',{class:'card-block'},[el('strong',{text:title}),...(schoolSettings?[p('Выберите актуальный календарь и общие настройки. Этот выбор сам по себе не удаляет школьные записи.')]:[]),el('details',{},[el('summary',{text:'На этом устройстве'}),el('pre',{text:show(row.local)})]),el('details',{},[el('summary',{text:'В облаке'}),el('pre',{text:show(row.remote)})]),select]));
    }
    reviewBox.append(btn(first?'Подтвердить объединение':'Проверить и применить',run(async()=>{if(selections.some(x=>!x.select.value))throw Error('Выберите версию каждой записи');const resolution={fingerprint:preview.fingerprint,choices:Object.fromEntries(selections.flatMap(x=>x.keys.map(key=>[key,x.select.value]))),allowDeletes:true};
     const checked=await withSyncSession(()=>reviewTidSync({runtime,permitted:allowed,resolution}));guard();if(checked?.status!=='review-ready')throw Error('Данные изменились или выбор не согласован. Проверьте заново.');
     if(!await confirmDialog({title:first?'Подтвердить первое объединение?':'Применить сверенные данные?',text:'Сохраните независимую резервную копию. Удаляемых записей (максимум на одной стороне): '+checked.deletes+'. Выбранные версии будут сохранены в TID.',ok:'Применить',danger:checked.deletes>0}))return;
     guard();const applied=await syncNow(true,resolution);if(applied.areas.some(row=>row.status==='synced'))reviewBox.replaceChildren();else throw Error(tidSyncLabel(applied));}),true));
   }
   if(runtime.tidV2LabEnabled===true){
    const state=await D.get('meta',TID_V2_CHECKPOINT);guard();
    const cloud=await request('account-sync/v2/status');guard();
    const box=el('div',{class:'coach-stack'},[el('h3',{text:'TID Sync Pro · тестовый переход'}),p('Только синтетический аккаунт. Требуется защищённое хранилище и независимая копия.')]);
    if(!D.isEncryptedStorage())box.append(p('Откройте защищённое хранилище v11.'));
    else if(!state){
     const file=el('input',{type:'file',accept:'.json,application/json','aria-label':'Независимая копия устройства'});
     box.append(file,btn(cloud.mode==='v2'?'Подключить существующие данные':'Подготовить переход',run(async()=>{
      if(!file.files?.[0]||file.files[0].size>90*1024*1024)throw Error('Выберите актуальную независимую копию');
      const password=await promptDialog({title:'Пароль независимой копии',password:true,ok:'Проверить'});if(!password)return;
      const data=await file.files[0].text();guard();
      if(!await confirmDialog({title:'Подготовить TID 8.2?',text:'Старый обмен на этом устройстве будет остановлен. Рабочие записи не изменятся.',ok:'Подготовить'}))return;
      const prepare=cloud.mode==='v2'?prepareJoinProtectedTidV2:prepareProtectedTidV2;
      const prepared=await withSyncSession(()=>prepare({runtime,backupFile:data,backupPassword:password,confirmed:true,permitted:allowed}));if(!prepared)throw Error('Закройте другие вкладки TeachApp');guard();await draw();
     }),true));
    }else if(state.phase==='prepared'){
     box.append(btn('Переключить / завершить переход',run(async()=>{
      if(!await confirmDialog({title:'Переключить облако на 8.2?',text:'Все старые устройства перестанут записывать данные в TID 8.1. Подготовьте каждое устройство до перехода.',ok:'Переключить',danger:true}))return;
      const r=await withSyncSession(()=>migratePreparedTidV2({runtime,confirmed:true,permitted:allowed}));if(!r)throw Error('Закройте другие вкладки TeachApp');guard();await draw();
     }),true),btn('Отменить подготовку',run(async()=>{
      if(!await confirmDialog({title:'Отменить подготовку?',text:'Разрешено только до переключения облака.',ok:'Отменить'}))return;
      const cancelled=await withSyncSession(async()=>{await cancelPreparedTidV2({runtime,confirmed:true,permitted:allowed});return true;});if(!cancelled)throw Error('Закройте другие вкладки TeachApp');guard();await draw();
     })));
    }else if(state.phase==='joining')box.append(p('Устройство подготовлено. Проверьте расхождения и подтвердите объединение.'),btn('Проверить объединение',run(reviewData),true),btn('Отменить подключение',run(async()=>{if(!await confirmDialog({title:'Отменить подключение?',text:'Локальные записи сохранены, облачные данные не изменятся.',ok:'Отменить'}))return;const r=await withSyncSession(async()=>{await cancelPreparedTidV2({runtime,confirmed:true,permitted:allowed});return true;});if(!r)throw Error('Закройте другие вкладки TeachApp');guard();await draw();})));
    else if(cloud.mode==='rolled-back')box.append(p('Сервер вернулся на 8.1. Проверьте сверку перед завершением отката.'),btn('Проверить возврат',run(reviewData),true));
    else {
     box.append(p('Устройство использует TID v2.'));
     const maintenance=async options=>{const value=await withSyncSession(()=>protectedTidV2Maintenance({runtime,permitted:allowed,enabled:true},options));guard();if(!value)throw Error('Закройте другие вкладки TeachApp');return value;};
     const panel=el('div',{class:'coach-stack'}),message=p(''),copies=el('select',{'aria-label':'Облачная копия'}),records=el('select',{'aria-label':'Запись для восстановления'}),historyBox=el('details',{},[el('summary',{text:'Резервные копии и история'}),panel]);
     let history=null,verified=null;
     function display(h){
      history=h;verified=null;records.replaceChildren();copies.replaceChildren(...h.copies.map(c=>el('option',{value:c.id,text:'Ревизия '+c.revision+' · '+new Date(c.createdAt).toLocaleString('ru-RU')+(c.revision===1?' · исходная':'')})));
      const mb=n=>(n/1048576).toFixed(1);
      const c=h.capacity;message.textContent='Копии: '+c.copies+'/'+c.copyLimit+' · '+mb(c.backupBytes)+'/'+mb(c.backupLimit)+' МиБ. Журнал: '+c.entries+'/'+c.entryLimit+' · '+mb(c.ledgerBytes)+'/'+mb(c.ledgerLimit)+' МиБ.'+(c.compactRecommended?' Рекомендуется сокращение журнала.':'')+(c.backupNearLimit?' Мало места для копий.':'')+' Ключ журнала: '+c.epoch+'/'+c.epochLimit+' · '+c.epochUsed+'/'+c.epochSize+' квитанций.'+(c.receiptHardLimit?' Общий предел: нужен согласованный возврат на 8.1.':c.rotationRequired?' Требуется смена ключа: сократите журнал.':c.receiptNearLimit?' Приближается смена ключа.':'');
     }
     copies.addEventListener('change',()=>{verified=null;records.replaceChildren();});
     const file=el('input',{type:'file',accept:'.json,application/json','aria-label':'Независимая копия для сокращения или возврата'});
     panel.append(p('Копии создаются при открытом приложении, не чаще раза в сутки при изменениях. Независимые файлы остаются обязательными.'),message,btn('Обновить историю',run(async()=>display(await maintenance({action:'history'})))),btn('Создать / проверить копию',run(async()=>{const h=await maintenance({action:'backup'});display(h);if(h.status!=='verified')throw Error('Копия не подтверждена: '+(h.reason??h.status));notice.textContent='Проверена копия ревизии '+h.revision;})),field('Облачная копия',copies),btn('Проверить выбранную копию',run(async()=>{
      if(!copies.value)throw Error('Выберите копию');const selected=copies.value,v=await maintenance({action:'verify',copyId:selected});if(copies.value!==selected)throw Error('Выбор изменился');verified=v;
      const rows=Object.entries(v.data).filter(([n])=>!['meta','coachLive'].includes(n)).flatMap(([store,items])=>items.map(r=>el('option',{value:JSON.stringify({store,id:r.id}),text:store+' · '+(r.name??r.title??r.id)})));
      records.replaceChildren(...rows);notice.textContent='Копия проверена · ревизия '+v.revision;
     })),field('Запись для восстановления',records),btn('Восстановить отсутствующую запись',run(async()=>{
      if(!verified||verified.id!==copies.value||!records.value)throw Error('Сначала проверьте копию и выберите запись');
      const copyId=verified.id,selection=[JSON.parse(records.value)],r=await maintenance({action:'restore',copyId,selection});
      if(r.status!=='review')throw Error('Запись конфликтует с существующими данными');
      if(!await confirmDialog({title:'Восстановить запись?',text:'Добавляемых записей: '+r.added.length+'. '+(r.added.length>1?'Включены отсутствующие связанные записи. ':'')+'Существующие записи не заменяются.',ok:'Восстановить'}))return;
      const applied=await maintenance({action:'restore',copyId,selection,confirm:r.fingerprint});
      if(applied.status!=='restored')throw Error('Данные изменились. Проверьте снова.');await S.load();guard();notice.textContent='Восстановлено: '+applied.added+'. Выполните синхронизацию.';
     })),btn('Удалить старую копию',run(async()=>{
      const copyId=copies.value,newest=history?.copies[0]?.id;if(!copyId||!newest||copyId===newest||history.copies.find(c=>c.id===copyId)?.revision===1)throw Error('Исходная и последняя копии защищены');
      if(!await confirmDialog({title:'Удалить облачную копию?',text:'Удаляется только выбранная старая копия, а не текущие данные. Последняя копия будет проверена перед удалением.',ok:'Удалить',danger:true}))return;
      display(await maintenance({action:'prune',copyId,confirm:newest,confirmed:true}));
     })),field('Независимая копия для сокращения или возврата',file),btn('Сократить журнал',run(async()=>{
      if(!file.files?.[0]||file.files[0].size>90*1024*1024)throw Error('Выберите актуальную независимую копию');
      const password=await promptDialog({title:'Пароль независимой копии',password:true,ok:'Проверить'});if(!password)return;
      const backupFile=await file.files[0].text();guard();
      if(!await confirmDialog({title:'Сократить журнал?',text:'Текущий снимок, квитанции и несинхронизированные локальные правки сохранятся. На границе эпохи будет использован новый ключ журнала. Старые пакеты удаляются только после проверки независимой и облачной копий.',ok:'Сократить',danger:true}))return;
      const h=await maintenance({action:'compact',backupFile,backupPassword:password,confirmed:true});display(h);notice.textContent='Журнал сокращён · ревизия '+h.revision;
     })),btn('Вернуть облако на 8.1',run(async()=>{
      if(!file.files?.[0]||file.files[0].size>90*1024*1024)throw Error('Выберите актуальную независимую копию');
      const password=await promptDialog({title:'Пароль независимой копии',password:true,ok:'Проверить'});if(!password)return;
      const backupFile=await file.files[0].text();guard();
      if(!await confirmDialog({title:'Вернуть облако на TID 8.1?',text:'Сохранится последний подтверждённый снимок. Все устройства должны согласовать локальные правки. Повторный переход на 8.2 в этом пространстве пока запрещён.',ok:'Вернуть',danger:true}))return;
      const h=await maintenance({action:'rollback',backupFile,backupPassword:password,confirmed:true});if(h.status!=='rolled-back')throw Error('Возврат не подтверждён');guard();await draw();notice.textContent='Облако вернулось на 8.1. Выполните сверку на каждом устройстве.';
     })));
     box.append(historyBox);
    }
    const legacy=el('details',{},[el('summary',{text:'Прежний сервер синхронизации'}),p('Отзыв устройства TID не отзывает старые ключи relay. Перед выпуском необходимо проверить оба контура. Общий TAP1 требуется отключить или заменить на самом сервере; удаление кода из браузера не отзывает доступ.'),btn('Управление ключами relay',()=>openTrustedDevices(()=>openTeachAppId(back)))]);
    box.append(legacy);
    content.append(box);
   }
   content.append(el('h3',{text:'Синхронизация'}),p('Войдите в тот же TID на всех устройствах. Обмен автоматически каждые 60 секунд в открытом приложении, без кодов.'),syncNotice,btn('Синхронизировать сейчас',run(async()=>{const report=await syncNow(false);if(tidNeedsFirstReview(report))await reviewData(true);}),true),btn('Начать / перенести данные',run(()=>reviewData(true))),btn('Проверить расхождения и удаления',run(reviewData)),reviewBox,p('В закрытом приложении iPhone обмен не гарантируется. Активный матч остаётся локальным до завершения; зрительский LIVE работает отдельно.'));
   if(firstReview){firstReview=false;await run(()=>reviewData(true))();if(allowed()&&reviewBox.childElementCount)reviewBox.scrollIntoView?.({block:'center'});}
  }else if(state.member.role==='owner'){content.append(el('h3',{text:'Синхронизация через аккаунт'}),p('На новом устройстве запросите подключение. На устройстве с данными сравните код проверки и подтвердите запрос. Ключи передаются зашифрованными.'),btn('Обновить запросы',run(refreshRequests)),pair,requests);await refreshRequests();}
 }
 root.append(el('h2',{text:'TeachApp ID'}),notice,content,btn('Назад',back));openSheet(root,{fullHeight:true,onClose:()=>{closed=true;local=null;received=null;}});
 void (async()=>{try{if(runtime.remembered()||runtime.protectedRestoreEnabled?.())await runtime.restore();}catch(e){await report(e,false);}if(allowed())try{await draw();}catch(e){await report(e,true);}})();
}
