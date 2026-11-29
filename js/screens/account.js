/* Shared entry point for existing local identity and public portal workflows.
 * Opening this screen never authorizes publication or sends private records. */
import {accountOverview} from '../account-overview.js';
import {readSyncIdentity,identityAreas,hasTrustedProfileRecord,readTrustedProfile} from '../device-trust.js';
import {parsePersonalCode} from '../personal-sync.js';
import {syncStatus,migrationBindingStatus} from '../sync.js';
import {isEncryptedStorage,getAll} from '../db.js';
import {portalInfo,connectPortal,restorePortal,canRememberPortalLogin,linkPortalAccount,unlinkPortalAccount,checkLiveReadiness,restoreLinkedPortals} from '../public-publisher.js';
import {tidSyncLabel} from '../tid-sync.js';
import {accountRuntime} from '../account-runtime.js';
import {openTeachAppId} from './teachapp-id.js';
import {openSync} from './sync.js';
import {openTrustedDevices} from './trusted-devices.js';
import {openPublicPortal} from './public-portal.js';
import {el,openSheet,closeSheet,toast,confirmDialog} from '../ui.js';

const p=text=>el('p',{text}),button=(text,onclick,primary=false)=>el('button',{type:'button',class:'btn wide'+(primary?' primary':''),text,onclick});
const card=(title,...children)=>el('section',{class:'card-block coach-card'},[el('h3',{text:title}),...children]);
const labels={school:'Школа',coach:'Тренер'};
const syncLabels={blocked:'Обмен приостановлен',invalid:'Проверьте профиль',disconnected:'Есть локальная ревизия · нет доступа',unconfigured:'Не подключено',setup:'Нужно первое подтверждение',mismatch:'Проверьте сервер подключения',offline:'Нет сети',configured:'Подключение настроено'};
const publicLabels={unconfigured:'Не подключено',blocked:'Требуется проверка публикации',disabled:'Публикация выключена',remembered:'Вход запомнен · требуется восстановление',signin:'Требуется вход',offline:'Нет сети',pending:'Ожидается подтверждение',connected:'Учётная запись подключена'};
const identityLabels={none:'Нет подключения',personal:'Личный код сохранён',device:'Профиль устройства сохранён',invalid:'Профиль требует проверки'};
function liveCheck(id){
 const status=el('p',{role:'status'}),check=button('Проверить готовность к LIVE',async()=>{
  check.disabled=true;status.textContent='Проверяем…';
  try{const result=await checkLiveReadiness(id);if(status.isConnected)status.textContent=result.text;}
  catch{if(status.isConnected)status.textContent='Не удалось проверить готовность.';}
  finally{check.disabled=false;}
 });
 return el('div',{class:'coach-stack'},[check,status]);
}
function openSiteLogin(team){
 const id=team.id,d=portalInfo(id).data;
 // Existing, bound pages only; no implicit creation or replacement of a page.
 if(!d.owner||!d.slug||!d.origin||!d.apiKey){openPublicPortal(team,openAccount);return;}
 const root=el('div',{class:'coach-stack'}),email=el('input',{type:'email',autocomplete:'username','aria-label':'Почта Firebase'}),password=el('input',{type:'password',autocomplete:'current-password','aria-label':'Пароль Firebase'}),remember=el('input',{type:'checkbox','aria-label':'Запомнить вход'}),info=el('p',{role:'status'});remember.checked=!!d.rememberLogin;let busy=false;
 const submit=async restore=>{if(busy)return;busy=true;const value=password.value;password.value='';try{
  if(restore){if(!await restorePortal(id))throw Error('Сохранённый вход недоступен. Введите почту и пароль.');}
  else await connectPortal(id,{origin:d.origin,apiKey:d.apiKey,email:email.value.trim(),password:value,slug:d.slug,team:team.name,remember:remember.checked});
  if(root.isConnected)openAccount();
 }catch(error){if(root.isConnected)info.textContent=error.message;}finally{busy=false;}};
 root.append(el('h2',{text:'Вход для сайта · '+team.name}),p('Подключение существующей страницы. Публикация будет работать по ранее выбранным настройкам.'),d.rememberLogin?button('Восстановить сохранённый вход',()=>submit(true),true):null,el('label',{class:'field'},[el('span',{text:'Почта'}),email]),el('label',{class:'field'},[el('span',{text:'Пароль'}),password]),canRememberPortalLogin()?el('label',{class:'field'},[remember,el('span',{text:'Запомнить вход на личном устройстве'})]):null,button('Войти',()=>submit(false),true),info,button('Расширенные настройки сайта',()=>openPublicPortal(team,openAccount)),button('Назад',openAccount));
 openSheet(root,{fullHeight:true});
}
export function openAccount(){
 const root=el('div',{class:'coach-stack'}),content=el('div',{class:'coach-stack','aria-live':'polite'}),refresh=button('Обновить статус',()=>void draw());let seq=0;
 root.append(el('h2',{text:'Аккаунт и устройства'}),content,refresh,button('Закрыть',closeSheet));
 openSheet(root,{fullHeight:true});
 async function draw(){
  const current=++seq;refresh.disabled=true;content.replaceChildren(p('Проверяем локальные подключения…'));
  try{
   const code=readSyncIdentity();const identity=code?(code.startsWith('{')?'device':'personal'):hasTrustedProfileRecord()?'invalid':'none';
   const scopes=code?identityAreas(code):[],identityEndpoint=code?(identity==='device'?readTrustedProfile()?.endpoint:parsePersonalCode(code).endpoint):null;
   const [school,coach,schoolBinding,coachBinding,teams]=await Promise.all([syncStatus('school'),syncStatus('coach'),migrationBindingStatus('school'),migrationBindingStatus('coach'),getAll('coachTeams')]);
   if(current!==seq||!root.isConnected)return;
   const active=teams.filter(t=>!t.archived);await restoreLinkedPortals(active.map(t=>t.id));if(current!==seq||!root.isConnected)return;
   const model=accountOverview({identity,identityEndpoint,scopes,checkpoints:{school,coach},bindings:{school:schoolBinding.status,coach:coachBinding.status},online:navigator.onLine!==false,encrypted:isEncryptedStorage(),portals:active.map(t=>({id:t.id,name:t.name,info:portalInfo(t.id)}))});
   const account=accountRuntime(),accountStatus=account.status();
   content.replaceChildren(...[
    account.configured?card('TeachApp ID',p(accountStatus?'Аккаунт подключён':account.remembered()?'Вход сохранён':'Войдите один раз на этом устройстве'),button(accountStatus?'Аккаунт и устройства':'Войти в TeachApp ID',()=>openTeachAppId(openAccount),true)):null,
    account.nativeSyncEnabled?card('Синхронизация',p(tidSyncLabel()),p('Единый TID для всех устройств. Личные коды не требуются.'),button('Открыть синхронизацию TID',()=>openTeachAppId(openAccount),true)):card('Это устройство',el('strong',{text:identityLabels[model.identity]}),p(model.online?'Сеть доступна по данным устройства':'Нет сети · локальные данные доступны'),model.encrypted?p('Защищённый сеанс: повторный вход после блокировки.'):null,button(model.identity==='none'?'Подключить синхронизацию':'Настроить синхронизацию',()=>account.configured&&model.identity==='none'?openTeachAppId(openAccount):openSync({fromAccount:true,back:openAccount}),true),button('Доверенные устройства · расширенные',()=>openTrustedDevices(openAccount))),
    account.nativeSyncEnabled?null:card('Синхронизация данных',...model.areas.map(r=>el('div',{class:'row-item'},[el('span',{text:labels[r.area]}),el('span',{text:syncLabels[r.state]+(r.revision===null?'':' · рев. '+r.revision)})])),p('Ревизия сохранена локально и не подтверждает текущий обмен.'),button('Подключить компьютер или телефон',()=>account.configured?openTeachAppId(openAccount):openSync({fromAccount:true,back:openAccount})),account.configured?button('Прежние настройки синхронизации',()=>openSync({fromAccount:true,back:openAccount})):null),
    card('Зрительский сайт',...(model.portals.length?model.portals.map(row=>el('div',{class:'card-block coach-stack'},[el('strong',{text:row.name}),p(publicLabels[row.state]),liveCheck(row.id),account.configured&&portalInfo(row.id).data.owner&&portalInfo(row.id).data.slug?(portalInfo(row.id).data.accountLinked?button('Отвязать TeachApp ID',async()=>{try{if(!await confirmDialog({title:'Отвязать сайт от аккаунта?',text:'Публикация и записи сохранятся. Для следующего подключения используйте отдельный вход Firebase.',ok:'Отвязать'}))return;unlinkPortalAccount(row.id);await draw();}catch(e){toast(e.message);}}):button('Использовать вход TeachApp ID',async()=>{try{if(!await confirmDialog({title:'Связать существующий сайт с TeachApp ID?',text:'Проверим исходный проект и владельца страницы. В момент привязки ничего не публикуется. Далее действуют прежние настройки трансляции.',ok:'Связать'}))return;await linkPortalAccount(row.id);await draw();}catch(e){toast(e.message);}})):null,['remembered','signin','offline'].includes(row.state)&&!portalInfo(row.id).connected?(portalInfo(row.id).data.accountLinked?button('Открыть TID',()=>openTeachAppId(openAccount),true):button('Войти для сайта',()=>openSiteLogin(active.find(t=>t.id===row.id)),true)):null,button('Управление публикацией',()=>openPublicPortal(active.find(t=>t.id===row.id),openAccount))])):[p('Нет активных команд.')]),p(account.configured?'Привязка существующей страницы требует подтверждения её владельца.':'Подключение сайта и синхронизация данных пока независимы.'))
   ].filter(Boolean));
  }catch{if(current===seq&&root.isConnected){content.replaceChildren(p('Не удалось прочитать локальные настройки.'),button('Открыть синхронизацию',openSync));toast('Проверьте локальное хранилище');}}
  finally{if(current===seq)refresh.disabled=false;}
 }
 void draw();
}
