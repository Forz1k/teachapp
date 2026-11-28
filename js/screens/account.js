/* Shared entry point for existing local identity and public portal workflows.
 * Opening this screen never authorizes publication or sends private records. */
import {accountOverview} from '../account-overview.js';
import {readSyncIdentity,identityAreas,hasTrustedProfileRecord,readTrustedProfile} from '../device-trust.js';
import {parsePersonalCode} from '../personal-sync.js';
import {syncStatus,migrationBindingStatus} from '../sync.js';
import {isEncryptedStorage,getAll} from '../db.js';
import {portalInfo} from '../public-publisher.js';
import {openSync} from './sync.js';
import {openTrustedDevices} from './trusted-devices.js';
import {openPublicPortal} from './public-portal.js';
import {el,openSheet,closeSheet,toast} from '../ui.js';

const p=text=>el('p',{text}),button=(text,onclick,primary=false)=>el('button',{type:'button',class:'btn wide'+(primary?' primary':''),text,onclick});
const card=(title,...children)=>el('section',{class:'card-block coach-card'},[el('h3',{text:title}),...children]);
const labels={school:'Школа',coach:'Тренер'};
const syncLabels={blocked:'Обмен приостановлен',invalid:'Проверьте профиль',disconnected:'Есть локальная ревизия · нет доступа',unconfigured:'Не подключено',setup:'Нужно первое подтверждение',mismatch:'Проверьте сервер подключения',offline:'Нет сети',configured:'Подключение настроено'};
const publicLabels={unconfigured:'Не подключено',blocked:'Требуется проверка публикации',disabled:'Публикация выключена',remembered:'Вход запомнен · требуется восстановление',signin:'Требуется вход',offline:'Нет сети',pending:'Ожидается подтверждение',connected:'Учётная запись подключена'};
const identityLabels={none:'Нет подключения',personal:'Личный код сохранён',device:'Профиль устройства сохранён',invalid:'Профиль требует проверки'};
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
   const active=teams.filter(t=>!t.archived),model=accountOverview({identity,identityEndpoint,scopes,checkpoints:{school,coach},bindings:{school:schoolBinding.status,coach:coachBinding.status},online:navigator.onLine!==false,encrypted:isEncryptedStorage(),portals:active.map(t=>({id:t.id,name:t.name,info:portalInfo(t.id)}))});
   content.replaceChildren(
    card('Это устройство',el('strong',{text:identityLabels[model.identity]}),p(model.online?'Сеть доступна по данным устройства':'Нет сети · локальные данные доступны'),model.encrypted?p('Защищённый сеанс: повторный вход после блокировки.'):null,button(model.identity==='none'?'Подключить синхронизацию':'Настроить синхронизацию',openSync,true),button('Доверенные устройства · расширенные',()=>openTrustedDevices(openAccount))),
    card('Синхронизация данных',...model.areas.map(r=>el('div',{class:'row-item'},[el('span',{text:labels[r.area]}),el('span',{text:syncLabels[r.state]+(r.revision===null?'':' · рев. '+r.revision)})])),p('Ревизия сохранена локально и не подтверждает текущий обмен.')),
    card('Зрительский сайт',...(model.portals.length?model.portals.map(row=>el('div',{class:'card-block coach-stack'},[el('strong',{text:row.name}),p(publicLabels[row.state]),button('Управление публикацией',()=>openPublicPortal(active.find(t=>t.id===row.id),openAccount))])):[p('Нет активных команд.')]),p('Подключение сайта и синхронизация данных пока независимы.'))
   );
  }catch{if(current===seq&&root.isConnected){content.replaceChildren(p('Не удалось прочитать локальные настройки.'),button('Открыть синхронизацию',openSync));toast('Проверьте локальное хранилище');}}
  finally{if(current===seq)refresh.disabled=false;}
 }
 void draw();
}
