import {coachBrand,studioIcon} from './coach-studio-design.js';
/* app.js — точка входа: маршрутизация между табами, инициализация, service worker. */

import * as store from './store.js';
import {NATIVE_STORAGE_FENCED_EVENT,isEncryptedStorage,encryptedStorageAllowed,get,getAll} from './db.js';
import {PROTECTED_TID_LOCAL_COMMIT} from './encrypted-storage.js';
import {scrubPrivateDocument} from './vault-owner-lifecycle.js';
import {displayClassName} from './model.js';
import * as ui from './ui.js';
import { renderAnalytics } from './screens/analytics.js';
import { renderCoach } from './screens/coach.js';
import { renderNorms } from './screens/norms.js';
import { renderToday } from './screens/today.js';
import { renderClasses } from './screens/classes.js';
import { renderJournal } from './screens/journal.js';
import { renderParticipation } from './screens/participation.js';
import { renderExemptionsInto } from './screens/exemptions.js';
import { renderSchedule } from './screens/schedule.js';
import { renderSettings, applyTheme, openExportSheet } from './screens/settings.js';

import {openWorkspaceSearch} from './screens/search.js';
import {openStudentSheet} from './screens/journal.js';
import * as C from './coach.js';
import {readLiveResume,clearLiveResume,rehearsalStore} from './volleyball.js';
import {openCoachSearchResult} from './screens/coach.js';
import {readNavigation,saveNavigation,coachRoutes,schoolRoutes} from './design.js';
import {animateOnce} from './motion.js';
import {readSyncIdentity} from './device-trust.js';
import {installPrivacyShield,screenLockEnabled} from './privacy-shield.js';
import {openSyncSession,runPersonalSync,autoSyncStatus,syncRetryDelay,syncAttemptRuntime,createCommitSyncTrigger} from './auto-sync.js';
import {accountRuntime} from './account-runtime.js';
import {runTidSync,tidSyncStatus,tidSyncLabel,tidNeedsFirstReview,TID_INTERVAL,protectedTidRetryDelay,clearTidSyncReport} from './tid-sync.js';
import {openTeachAppId} from './screens/teachapp-id.js';
import {restoreLinkedPortals,recoverQueuedPortals} from './public-publisher.js';
let restoringAccount=null;
const accountVisible=()=>navigator.onLine!==false&&document.visibilityState!=='hidden'&&!document.body.classList.contains('privacy-covered')&&encryptedStorageAllowed();
const restoreRememberedAccount=()=>{
 const account=accountRuntime();
 if(!account.configured||!accountVisible()||(!account.status()&&!account.remembered()&&!account.protectedRestoreEnabled()))return;
 if(restoringAccount)return restoringAccount;
 restoringAccount=(async()=>{
  if(!account.status()||account.remembered())await account.restore();
  if(!account.status()||!accountVisible())return;
  const teams=await getAll('coachTeams');
  if(account.status()&&accountVisible()){const active=readLiveResume();await restoreLinkedPortals(teams.filter(t=>!t.archived).map(t=>t.id),{activeTeamId:active?.rehearsal?null:active?.teamId});}
 })().catch(()=>{}).finally(()=>{restoringAccount=null;});
 return restoringAccount;
};
let restoringPublications=null;
const restorePendingPublications=()=>{
 const permitted=()=>!storageRevoked&&accountVisible();
 if(!permitted())return;
 if(restoringPublications)return restoringPublications;
 restoringPublications=(async()=>{
  const active=readLiveResume(),teams=await getAll('coachTeams');
  if(!permitted())return;
  await recoverQueuedPortals(teams.filter(t=>!t.archived&&(active?.rehearsal||active?.teamId!==t.id)).map(t=>t.id),{permitted});
 })().catch(()=>{}).finally(()=>{restoringPublications=null;});
 return restoringPublications;
};
import {installReminders} from './reminder-controller.js';
import {calendarReminderEntries} from './screens/work-calendar.js';
const { el, icon } = ui;

const TABS = [
  { id: 'today', label: 'Сегодня', icon: 'sun' },
  { id: 'classes', label: 'Классы', icon: 'classes' },
  { id: 'journal', label: 'Журнал', icon: 'journal' },
  { id: 'schedule', label: 'Расписание', icon: 'calendar' },
  { id: 'norms', label: 'Нормативы', icon: 'quick' },
  { id: 'settings', label: 'Настройки', icon: 'settings' },
];

const appRoot = document.getElementById('app');
let tabbarEl = null;
let storageRevoked=false;
window.addEventListener(NATIVE_STORAGE_FENCED_EVENT,()=>{
 if(storageRevoked)return;storageRevoked=true;store.revokeNativeView();scrubPrivateDocument();location.reload();
});
window.addEventListener('teachapp:encrypted-locked',()=>{storageRevoked=true;clearAutoRetry(true);clearResumeSync();commitSync.reset();stopForegroundSync();store.revokeNativeView();});
let syncSession=null,autoBusy=false,autoAttempt=0;
let syncHint='',autoRetryTimer=null,autoRetryCount=0;
let foregroundSync=null,resumeSyncTimer=null,autoSyncAfter=0;
const syncDevice=account=>{
 const s=account.status();
 return s?JSON.stringify([s.uid,s.workspace,s.deviceId]):null;
};
let currentSyncDevice=null;
const commitSync=createCommitSyncTrigger({
 scope:()=>{const a=accountRuntime();return a.nativeSyncEnabled&&a.tidV2LabEnabled===true&&isEncryptedStorage()&&encryptedStorageAllowed()?syncDevice(a):null;},
 allowed:()=>!storageRevoked&&!autoBusy&&!!syncSession&&autoRetryTimer===null&&accountVisible()&&!editingSurface(),
 run:()=>maybeAutoSync(false,false,false,true)
});
function editingSurface(){
 return ui.isCoachSurfaceOpen()||document.querySelector('.dialog-backdrop,.privacy-cover')||document.activeElement?.matches('input,textarea,select,[contenteditable=true]');
}
const RESUME_SYNC_GRACE=6000,AUTO_SYNC_BUDGET=10000,MANUAL_SYNC_BUDGET=30000;
function stopForegroundSync(){foregroundSync?.abort();}
function clearResumeSync(){if(resumeSyncTimer!==null)clearTimeout(resumeSyncTimer);resumeSyncTimer=null;}
function deferResumeSync(){
 clearResumeSync();
 autoSyncAfter=Date.now()+RESUME_SYNC_GRACE;
 resumeSyncTimer=setTimeout(()=>{
  resumeSyncTimer=null;autoAttempt=0;void maybeAutoSync();
 },RESUME_SYNC_GRACE);
}

function clearAutoRetry(reset=false){if(autoRetryTimer!==null)clearTimeout(autoRetryTimer);autoRetryTimer=null;if(reset)autoRetryCount=0;}
function updateSyncIndicator(){
 const node=appRoot.querySelector('.personal-sync-action');if(!node)return;
 const native=accountRuntime().nativeSyncEnabled,report=native?tidSyncStatus():autoSyncStatus(),problem=report.phase==='interrupted'||report.areas.some(x=>!['synced','setup'].includes(x.status)),setup=report.areas.some(x=>x.status==='setup');
 const waiting=native&&commitSync.isDirty()&&report.phase!=='running'&&!problem&&!setup;
 const label=native?(waiting?(navigator.onLine===false?'Нет сети · данные сохранены':'Есть изменения на устройстве · ждут отправки'):tidSyncLabel(report)):navigator.onLine===false?'Нет сети · данные сохранены локально':syncHint||(report.areas.some(x=>x.reason==='remote-unconfirmed')?'Обмен остановлен · сравните ревизии перед повторной записью':report.areas.some(x=>x.reason==='migration-binding')?'Незавершённый перенос · откройте настройки':report.areas.some(x=>x.reason==='packet-too-large')?'Пакет превышает лимит сервера · откройте настройки':report.areas.some(x=>x.reason==='newer-backup-format')?'Обновите TeachApp на всех устройствах · данные сохранены':problem?'Требуется проверка синхронизации':setup?'Нужно подтвердить первое подключение':report.at?'Последняя проверка: '+new Date(report.at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):'Синхронизировать сейчас');
 if(node.classList.contains('cs-shell-utility')){const caption=node.querySelector('span');if(caption)caption.textContent=label;}
 node.title=label;node.setAttribute('aria-label','Синхронизировать сейчас. '+label);node.dataset.status=navigator.onLine===false?'offline':problem?'review':!waiting&&report.at&&!setup&&(!native||report.areas.some(x=>x.status==='synced'&&!x.pendingLocal))?'ok':'idle';
}
function safeAutoRoute(){
 return store.state.currentTab==='today'||store.state.currentTab==='coach'&&navigation.coach==='home';
}
async function maybeAutoSync(initial=false,manual=false,retry=false,committed=false){
 const account=accountRuntime(),native=account.nativeSyncEnabled;
 if(!manual&&!initial&&(Date.now()<autoSyncAfter||!retry&&native&&account.tidV2LabEnabled===true&&autoRetryTimer!==null))return;
 if(storageRevoked||!encryptedStorageAllowed()||autoBusy||document.body.classList.contains('privacy-covered'))return;
 if(native&&!account.status()){if(manual)openTeachAppId();return;}
 if(!native&&!readSyncIdentity())return;
 if(!syncSession||navigator.onLine===false||document.visibilityState==='hidden'){
  if(manual)ui.toast(navigator.onLine===false?'Нет интернета. Изменения сохранены на устройстве.':'Откройте синхронизацию в настройках для ручного обмена.');return;
 }
 if(!initial&&(editingSurface()||!manual&&(!native&&!safeAutoRoute()||!retry&&!committed&&Date.now()-autoAttempt<TID_INTERVAL-5000)))return;
 clearAutoRetry(manual||native&&account.tidV2LabEnabled===true&&!retry);autoBusy=true;autoAttempt=Date.now();syncHint='Синхронизация…';updateSyncIndicator();
 const oldTabbar=tabbarEl,commitVersion=commitSync.version();
 const attempt=new AbortController();foregroundSync=attempt;
 const budget=manual?MANUAL_SYNC_BUDGET:AUTO_SYNC_BUDGET,deadline=Date.now()+budget;
 const timer=setTimeout(()=>attempt.abort(),budget);
 const stopButton=el('button',{type:'button',class:'btn',text:'Отменить обмен',onclick:()=>attempt.abort()});
 const notice=el('div',{class:'foreground-sync-notice',role:'status'},[el('span',{text:'Синхронизация…'}),stopButton]);
 // This emergency action is outside the inert UI; hiding it for privacy never
 // re-enables controls under the privacy or encrypted storage lock.
 document.body.append(notice);
 let firstReview=false;
 ui.setUnderlyingInert(appRoot,true);ui.setUnderlyingInert(oldTabbar,true);
 try{
  const permitted=()=>!attempt.signal.aborted&&Date.now()<deadline&&!storageRevoked&&encryptedStorageAllowed()&&document.visibilityState!=='hidden'&&!document.body.classList.contains('privacy-covered');
  const result=await syncSession.exclusive(()=>native?runTidSync({runtime:syncAttemptRuntime(account,attempt.signal),permitted}):runPersonalSync({permitted,signal:attempt.signal}));
  if(result?.areas.some(x=>x.changed))await store.load();
  if(!attempt.signal.aborted&&native&&result?.areas.some(x=>x.status==='synced'&&!x.pendingLocal))commitSync.settle(commitVersion);
  syncHint=attempt.signal.aborted?'Синхронизация отложена · записи на устройстве':result?'':'Другая вкладка открыта · обмен отложен';
  if(attempt.signal.aborted){if(manual&&document.visibilityState==='visible'&&!document.body.classList.contains('privacy-covered'))ui.toast('Обмен остановлен. Записи остались на устройстве.');return;}
   const v2=native&&account.tidV2LabEnabled===true,device=v2?syncDevice(account):null;
   const delay=v2?protectedTidRetryDelay(result,autoRetryCount):native?null:syncRetryDelay(result,autoRetryCount),code=native?null:readSyncIdentity();
   if(delay!==null&&(code||device)&&navigator.onLine!==false){
    autoRetryCount++;if(!native)syncHint='Временная ошибка · повторная проверка';
    autoRetryTimer=setTimeout(()=>{
     autoRetryTimer=null;syncHint='';updateSyncIndicator();
     if(device?syncDevice(account)===device:readSyncIdentity()===code)void maybeAutoSync(false,false,true);
    },delay);
   }else if(result&&(v2?(!retry||!result.areas.some(x=>x.retryable===true||x.pendingLocal===true||x.status==='retry')):!result.areas.some(x=>x.retryable===true)))autoRetryCount=0;
  if(manual&&native){firstReview=tidNeedsFirstReview(result);if(!firstReview)ui.toast(result?tidSyncLabel(result):'Закройте другие вкладки TeachApp.');}
  else if(manual){const needsReview=result&&(result.phase!=='finished'||result.areas.some(x=>!['synced','setup'].includes(x.status))),hasSetup=result?.areas.some(x=>x.status==='setup');ui.toast(!result?'Закройте другие вкладки TeachApp.':needsReview?'Проверьте синхронизацию в настройках.':hasSetup?'Проверьте первичное подключение контуров в настройках.':'Синхронизация завершена.');}
 }catch{syncHint='Обмен не завершён';if(manual)ui.toast(syncHint);}
 finally{clearTimeout(timer);if(foregroundSync===attempt)foregroundSync=null;notice.remove();ui.setUnderlyingInert(appRoot,false);ui.setUnderlyingInert(oldTabbar,false);ui.setUnderlyingInert(tabbarEl,false);autoBusy=false;updateSyncIndicator();}
 if(firstReview&&!storageRevoked&&accountVisible()&&!ui.isCoachSurfaceOpen())openTeachAppId(undefined,{firstReview:true});
}
let journalUpdate = null;
let renderedRoute = '';
let renderedTab = '';
let navigation=readNavigation();
const routeKey = () => [store.state.currentTab,store.state.currentTab==='coach'?navigation.coach:'', store.state.currentTab === 'journal' ? store.state.currentClassId : '', store.state.currentTab === 'journal' ? store.state.classSubtab || 'journal' : '', store.state.currentTab === 'journal' ? store.state.currentTrimesterId : ''].join('|');

/** Перерисовка текущего таба. Вызывается на любое изменение состояния. */
function render() {
 if(storageRevoked)return;
  if (!store.state.ready) return;

  const route = routeKey();
  const sameRoute = route === renderedRoute;
  const grid = sameRoute ? appRoot.querySelector('.grid-wrap') : null;
  const scrollPos = grid ? [grid.scrollLeft, grid.scrollTop] : null;
  const page = document.scrollingElement;
  const pageTop = sameRoute ? page?.scrollTop : 0;
  renderedRoute = route;
  journalUpdate = null;
  const activeCoachPage=appRoot.querySelector(':scope > .cs-workspace-page');
  // Do not unmount an editing/recording surface during account, theme or state redraws.
  for(const child of [...appRoot.children])if(child!==activeCoachPage)child.remove();
  const screen = el('div', { class: 'screen' });
  if(!sameRoute)screen.classList.add('route-enter');
  const workspace=store.state.currentTab==='coach'?'coach':'school';
  document.documentElement.dataset.workspace=workspace;
  const switcher=el('div',{class:'workspace-switch',role:'group','aria-label':'Рабочее пространство'},[
    ...[['school','Учитель'],['coach','Тренер']].map(([id,label])=>el('button',{type:'button',class:'workspace-option'+(workspace===id?' selected':''),'aria-pressed':String(workspace===id),text:label,onclick:()=>switchWorkspace(id)}))
  ]);
  const coachContext=workspace==='coach'?el('div',{class:'cs-shell-context'},[el('span',{text:'Coach Studio'})]):null;
  const coachActions=workspace==='coach'?el('div',{class:'cs-shell-actions'}):null;
  const syncAction=(accountRuntime().nativeSyncEnabled||readSyncIdentity())?el('button',{class:'icon-btn plain personal-sync-action',type:'button','aria-label':'Синхронизировать сейчас',onclick:()=>void maybeAutoSync(false,true)},[icon('refresh')]):null;
  const searchAction=el('button',{class:'icon-btn plain search-action',type:'button','aria-label':'Поиск',title:'Поиск',onclick:()=>openSearch(workspace)},[icon('search')]);
  const privacyLabel=isEncryptedStorage()?'Заблокировать защищённый сеанс':'Скрыть данные';
  const privacyAction=el('button',{class:'icon-btn plain privacy-action',type:'button','aria-label':privacyLabel,title:privacyLabel,onclick:()=>ui.coverPrivacy()},[icon('shield')]);
  const coachUtilities=coachContext?[searchAction,syncAction,privacyAction].filter(Boolean).map(action=>{
    const label=el('span',{text:action.getAttribute('aria-label')});
    action.append(label);action.classList.add('cs-shell-utility');
    action.addEventListener('click',()=>{const menu=action.closest('details');if(menu)menu.open=false;});
    return action;
  }):[];
  const shell=el('header',{class:'app-shell'+(coachContext?' cs-app-shell':'')},[coachContext||el('div',{class:'app-brand'},[el('img',{class:'brand-mark',src:'./icons/brand.svg',alt:'',width:32,height:32}),el('span',{text:'TeachApp'})]),switcher,coachActions,...(coachContext?[]:[syncAction,searchAction,privacyAction])]);
  appRoot.append(shell,screen);

  if(activeCoachPage)appRoot.querySelector(':scope > .app-shell')?.after(activeCoachPage);
  updateSyncIndicator();
  const tab = store.state.currentTab;

  if (tab === 'today') {
    renderToday(screen,{onSchedule:()=>setTab('schedule'),onCoach:()=>setTab('coach'),onJournal:()=>setTab('journal'),onNorms:()=>setTab('norms'),onAnalytics:()=>setTab('analytics'),onSettings:()=>setTab('settings')});
  } else if (tab === 'classes') {
    renderClasses(screen, {
      onOpenJournal: () => { setTab('journal'); },
      onGoSettings: () => setTab('settings'),
      onChanged: render,
    });
  } else if (tab === 'journal') {
    renderJournalScreen(screen);
  } else if (tab === 'schedule') {
    renderSchedule(screen, { onChanged: render });
  } else if (tab === 'norms') {
    renderNorms(screen);
  } else if (tab === 'analytics') {
    renderAnalytics(screen,{onBack:()=>setTab('settings')});
  } else if (tab === 'coach') {
    renderCoach(screen,{shellContext:coachContext,shellActions:coachActions,shellUtilities:coachUtilities,onShellReady:updateSyncIndicator,onNavigate:setCoachSection,section:navigation.coach,onSettings:()=>setTab('settings'),onBack:()=>switchWorkspace('school'),onSection:id=>{navigation=saveNavigation({...navigation,coach:id});renderTabbar();}});
  } else if (tab === 'settings') {
    renderSettings(screen, { onChanged: render,onCoach:()=>setTab('coach'),onAnalytics:()=>setTab('analytics') });
  }

  if (scrollPos) {
    const nextGrid = screen.querySelector('.grid-wrap');
    if (nextGrid) [nextGrid.scrollLeft, nextGrid.scrollTop] = scrollPos;
  }
  if (page) page.scrollTop = pageTop || 0;
  if (!tabbarEl || renderedTab !== tab || tab==='coach') { renderTabbar(); renderedTab = tab; }
}

function renderJournalScreen(screen) {
  const classId = store.state.currentClassId;
  if (!classId) {
    screen.append(el('div', { class: 'empty' }, ['Выберите класс в разделе «Классы»']));
    return;
  }

  // Внутреннее переключение разделов класса: Журнал | Месячные | Освобождения
  const subtab = store.state.classSubtab || 'journal';

  if (subtab === 'journal') {
    journalUpdate = renderJournal(screen, {
      onOpenClassPicker: () => openClassPicker(),
      onOpenExemptions: (id) => { store.state.classSubtab = 'exemptions'; render(); },
      onOpenLessonPlanner: (id) => import('./screens/lesson.js').then((m) => m.openLessonPlanner(id)),
    });
  } else if (subtab === 'participation') {
    renderParticipation(screen, classId, {
      onBack: () => { store.state.classSubtab = 'journal'; render(); },
      onChanged: render,
    });
  } else if (subtab === 'exemptions') {
    screen.append(el('div', { class: 'topbar' }, [
      el('div', { class: 'topbar-row' }, [
        el('button', {
          class: 'icon-btn plain', type: 'button',
          onclick: () => { store.state.classSubtab = 'journal'; render(); },
        }, [icon('back')]),
        el('h1', { text: 'Освобождения' }),
      ]),
    ]));
    const body = el('div');
    renderExemptionsInto(body, classId, { onChanged: render });
    screen.append(body);
  }

  // Плавающий переключатель разделов класса
  const switcher = el('div', {
    class:'journal-subnav',role:'group','aria-label':'Разделы журнала',
  }, [
    ['journal', 'Журнал'],
    ['participation', 'Участие'],
    ['exemptions', 'Освобождения'],
  ].map(([id, label]) => el('button', {
    type: 'button',
    class:'journal-subnav-button'+(subtab===id?' active':''),'aria-pressed':String(subtab===id),
    text: label,
    onclick: () => { store.state.classSubtab = id; render(); },
  })));
  screen.insertBefore(switcher,screen.firstChild);
}

const schoolTabs=[
 {id:'today',label:'Главная',icon:'home'},{id:'classes',label:'Классы',icon:'classes'},{id:'journal',label:'Журнал',icon:'journal'},{id:'schedule',label:'Календарь',icon:'calendar'},{id:'more',label:'Ещё',icon:'menu'}
];
function coachSidebarPreference(value){
 const key='teachapp.studio.sidebar-compact';
 try{if(value!==undefined)localStorage.setItem(key,value?'1':'0');return localStorage.getItem(key)==='1';}
 catch{return value===true;}
}
const coachGlyphs={home:'home',roster:'users',trainings:'calendar',matches:'match',analytics:'chart',tournaments:'cup',tactics:'tactic',ai:'spark',media:'media',other:'more'};
const coachTabs=[
 {id:'home',label:'Главная',icon:'home'},{id:'roster',label:'Команда',icon:'classes'},{id:'trainings',label:'Тренировки',icon:'quick'},{id:'matches',label:'Матчи',icon:'trophy'},{id:'analytics',label:'Аналитика',icon:'chart'}
];
function renderTabbar(){
 const previous=tabbarEl?[...tabbarEl.querySelectorAll('.tab')].findIndex(n=>n.classList.contains('active')):-1;
 const previousArea=tabbarEl?.dataset.area;
 if(tabbarEl)tabbarEl.remove();
 const coach=store.state.currentTab==='coach',active=coach?({profile:'roster',training:'trainings',live:'matches',matchSetup:'matches',tactics:'tactics',ai:'ai',media:'media',tournaments:'tournaments'}[ui.coachWorkspaceId()]??navigation.coach):store.state.currentTab;
 const tabs=coach?[...coachTabs,
   {id:'tournaments',label:'Турниры',icon:'trophy'},{id:'tactics',label:'Тактика',icon:'journal'},
   {id:'ai',label:'TeachAI',icon:'quick'},{id:'media',label:'Медиацентр',icon:'calendar'},
   {id:'other',label:'Ещё',icon:'menu'}]:schoolTabs;
 tabbarEl=el('nav',{class:'tabbar workspace-nav','aria-label':coach?'Навигация тренера':'Навигация учителя'},tabs.map(t=>{
  const current=active===t.id||!coach&&t.id==='more'&&!schoolTabs.some(x=>x.id===active);
  return el('button',{type:'button',class:'tab'+(coach?' cs-nav-'+t.id:'')+(current?' active':''),'aria-label':t.label,title:coach?t.label:null,'aria-current':current?'page':null,onclick:()=>{if(coach){
    if(coachRoutes.includes(t.id))setCoachSection(t.id);
    else {
      if(!ui.canNavigateCoachWorkspace()||ui.coachWorkspaceId()===t.id)return;
      ui.closeCoachWorkspace({restore:false});
      appRoot.querySelector('.coach-desk')?.studioAction?.(t.id);
    }
  }else if(t.id==='more')openMore();else setTab(t.id);ui.haptic(6);}},[coach?studioIcon(coachGlyphs[t.id]):icon(t.icon),el('span',{text:t.label})]);
 }));
 if(coach){
 const apply=value=>{
  document.documentElement.classList.toggle('cs-sidebar-compact',value);
  const label=value?'Развернуть боковую панель':'Свернуть боковую панель';
  control.setAttribute('aria-expanded',String(!value));
  control.setAttribute('aria-label',label);
  control.title=label;
  control.replaceChildren(studioIcon(value?'sidebarExpand':'sidebarCollapse'),el('span',{text:'Свернуть панель'}));
 };
 tabbarEl.id='coach-workspace-navigation';
 const control=el('button',{class:'icon-btn plain cs-sidebar-toggle',type:'button','aria-controls':tabbarEl.id,onclick:()=>apply(coachSidebarPreference(!document.documentElement.classList.contains('cs-sidebar-compact')))});
 apply(coachSidebarPreference());
 tabbarEl.prepend(el('div',{class:'cs-sidebar-brand'},[
  el('img',{src:coachBrand,alt:'',width:43,height:43}),
  el('div',{},[el('b',{text:'TeachApp'}),el('small',{text:'Coach Studio'})])
 ]));tabbarEl.append(control);
 }else document.documentElement.classList.remove('cs-sidebar-compact');
 tabbarEl.dataset.area=coach?'coach':'school';
 const current=[...tabbarEl.querySelectorAll('.tab')].findIndex(n=>n.classList.contains('active'));
 tabbarEl.style.setProperty('--nav-index',Math.max(0,current));
 if(previous>=0&&current>=0&&previous!==current&&previousArea===tabbarEl.dataset.area){tabbarEl.style.setProperty('--nav-from',previous);tabbarEl.classList.add('nav-moving');animateOnce(tabbarEl.querySelector('.tab.active svg'),'pulse',{duration:180});}
 document.body.append(tabbarEl);
}
async function openSearch(area){
 try{const data=area==='coach'?await C.loadCoach():store.state;if(document.body.classList.contains('privacy-covered')||(store.state.currentTab==='coach'?'coach':'school')!==area)return;
 openWorkspaceSearch(area,data,r=>{
  if(area==='coach'){openCoachSearchResult(data,r,render);return;}
  if(r.kind==='student'){openStudentSheet(r.id,r.classId);return;}
  ui.closeSheet();if(r.kind==='class'){store.selectClass(r.id);store.state.classSubtab='journal';setTab('journal');}else setTab(r.kind==='norm'?'norms':'schedule');
 });}catch(e){ui.toast(e.message);}
}
window.addEventListener('teachapp:coach-page',()=>{if(store.state.currentTab==='coach')renderTabbar();});
function openMore(){
 ui.openSheet(el('div',{class:'coach-form'},[el('h2',{text:'Ещё'}),...TABS.filter(t=>['norms','settings'].includes(t.id)).concat({id:'analytics',label:'Аналитика и отчёты',icon:'chart'}).map(t=>el('button',{class:'btn wide menu-action',type:'button',onclick:()=>{ui.closeSheet();setTab(t.id);}},[icon(t.icon),el('span',{text:t.label}),icon('chevron')])),el('button',{class:'btn wide',type:'button',text:'Закрыть',onclick:ui.closeSheet})]));
}
function switchWorkspace(id){
 if(id==='coach')setCoachSection(navigation.coach);
 else setTab(navigation.school);
}
window.addEventListener('popstate',event=>{
 if(!ui.canNavigateCoachWorkspace())return;
 if(ui.coachWorkspaceId()&& !document.body.classList.contains('privacy-covered'))ui.closeCoachWorkspace();
 const id=event.state?.coachSection;
 if(store.state.currentTab!=='coach'||!coachRoutes.includes(id)||document.body.classList.contains('privacy-covered')||ui.isSheetOpen())return;
 setCoachSection(id,false);
});
function setCoachSection(id,record=true){
 if(!coachRoutes.includes(id)||!ui.canNavigateCoachWorkspace())return;
 ui.closeCoachWorkspace({restore:false});
 if(record&&store.state.currentTab==='coach'&&navigation.coach!==id){
   try{
     history.replaceState({...history.state,coachSection:navigation.coach},'');
     history.pushState({coachSection:id},'');
   }catch{/* Standalone contexts can block the History API. */}
 }
 navigation=saveNavigation({...navigation,workspace:'coach',coach:id});
 store.state.currentTab='coach';render();
}
function setTab(id){
 store.refreshSchoolPeriod();
 if(id==='coach'){setCoachSection(navigation.coach);return;}
 if(!schoolRoutes.includes(id)||!ui.canNavigateCoachWorkspace())return;
 ui.closeCoachWorkspace({restore:false});
 navigation=saveNavigation({...navigation,workspace:'school',school:id});
 store.state.currentTab=id;
 if(id==='journal'&&!store.state.classSubtab)store.state.classSubtab='journal';
 render();
}

/** Выбор класса в шторке. */
function openClassPicker() {
  const classes = store.state.classes;
  if (!classes.length) { ui.toast('Нет классов'); return; }

  const sheet = el('div', {}, [
    el('h2', { text: 'Класс' }),
    el('div', { class: 'sub', text: 'Показать журнал класса' }),
  ]);

  for (const c of classes) {
    const n = store.studentsOfClass(c.id).length;
    const selected=store.state.currentClassId===c.id;
    const row=el('button',{class:'class-picker-row',type:'button','aria-pressed':String(selected)},[
      el('span',{class:'class-name-pill',text:displayClassName(c.name)}),
      el('span',{class:'class-picker-count',text:n+' учеников'}),
      el('span',{class:'class-picker-check','aria-hidden':'true'},selected?[icon('check')]:[]),
    ]);
    row.addEventListener('click', () => {
      store.selectClass(c.id);
      ui.closeSheet();
      store.notify();
    });
    sheet.append(row);
  }

  ui.openSheet(sheet);
}

/* ---------- инициализация ---------- */

async function boot() {
  if(screenLockEnabled()&&!isEncryptedStorage())ui.coverPrivacy();
  // Тема — до первой отрисовки, чтобы не было вспышки белого
  try {
    const db = await import('./db.js');
    const meta = await db.get('meta', 'settings');
    applyTheme(meta?.theme || 'auto');
  } catch (error) {
    if (['DatabaseBlockedError','NativeStorageFencedError'].includes(error?.name)) throw error;
    applyTheme('auto');
  }

  window.addEventListener('unhandledrejection', event => {
    event.preventDefault();
    if (event.reason?.name === 'QuotaExceededError') {
      event.preventDefault();
      ui.toast('Недостаточно места. Запись прервана. Освободите место и повторите операцию.', null, 8000);
    } else if (event.reason?.name === 'DatabaseBlockedError') {
      ui.toast('Закройте другие вкладки TeachApp и повторите действие.', null, 8000);
    } else {ui.toast('Операция не завершена. Повторите действие.');}
  });
  try{syncSession=await openSyncSession();}catch{/* Manual sync remains available. */}
  await store.load();
  const shortcut=location.hash.slice(1),hint=readLiveResume(),resume=['coach','journal','quick'].includes(shortcut)?null:hint;
  if(hint&&!resume)clearLiveResume(hint);
  // Never run startup sync before restoring an interrupted LIVE screen.
  const restoring=restoreRememberedAccount();
  if(!resume&&!accountRuntime().nativeSyncEnabled)await maybeAutoSync(true);
  if(shortcut==='coach')navigation=saveNavigation({...navigation,workspace:'coach'});
  else if(shortcut==='journal'||shortcut==='quick')navigation=saveNavigation({...navigation,workspace:'school',school:shortcut==='journal'?'journal':'today'});
  if(['coach','journal','quick'].includes(shortcut))history.replaceState(null,'',location.pathname+location.search);
  store.state.currentTab=navigation.workspace==='coach'?'coach':navigation.school;
  applyTheme(store.state.settings.theme || 'auto');

  store.subscribe((_state, changedStudents) => {
    if (changedStudents && journalUpdate && routeKey() === renderedRoute) {if(journalUpdate(changedStudents)===false)render();}
    else render();
  });
  render();
  if(resume){
   const restore=async()=>{if(document.body.classList.contains('privacy-covered'))return;window.removeEventListener('teachapp:privacy-visibility',restore);try{
    if(readLiveResume()?.token!==resume.token||ui.isSheetOpen())return;
    if(resume.rehearsal){const test=rehearsalStore(),draft=test.read();if(!draft||draft.id!==resume.id){clearLiveResume(resume);return;}const M=await import('./screens/match-protocol.js');if(document.body.classList.contains('privacy-covered')||!M.canOpenRehearsal())return;M.openDetailedMatch(draft,M.openRehearsal,()=>{},test);}
    else{const draft=await C.readLiveMatch(resume.id);if(!draft||draft.teamId!==resume.teamId||draft.mode!=='dual'){clearLiveResume(resume);return;}const {data}=await C.loadCoachForView(resume.teamId,{archived:true}),team=data.coachTeams.find(t=>t.id===resume.teamId);if(!team){clearLiveResume(resume);return;}const M=await import('./screens/match-protocol.js'),V=await import('./screens/volleyball.js');if(document.body.classList.contains('privacy-covered')||ui.isSheetOpen())return;setCoachSection('matches');M.openDetailedMatch(draft,()=>V.openMatchCenter(team,render),render);}
    ui.toast('LIVE восстановлен из сохранённого черновика. Проверьте фактический счёт.');
   }catch(e){clearLiveResume(resume);ui.toast('Автовосстановление не выполнено: '+e.message+'. Откройте сохранённые матчи.');}};
   if(document.body.classList.contains('privacy-covered'))window.addEventListener('teachapp:privacy-visibility',restore);else await restore();
  }
  window.addEventListener('pageshow',e=>{if(e.persisted&&readLiveResume())location.reload();});
  installPrivacyShield({cover:()=>ui.coverPrivacy()});
  window.addEventListener('storage',e=>{if(e.key==='teachapp.screen-lock.v1'&&screenLockEnabled())ui.coverPrivacy();});
  window.addEventListener('online',()=>{const pending=restoreRememberedAccount();clearAutoRetry(true);autoAttempt=0;syncHint='';updateSyncIndicator();if(pending)void pending.then(()=>maybeAutoSync());else void maybeAutoSync();});
  window.addEventListener('offline',()=>{clearAutoRetry(true);syncHint='';updateSyncIndicator();});
  const refreshPeriod=()=>{if(store.refreshSchoolPeriod())store.notify();};
  document.addEventListener('visibilitychange',()=>{
   if(document.visibilityState!=='visible'){clearResumeSync();stopForegroundSync();return;}
   deferResumeSync();refreshPeriod();void restoreRememberedAccount();
  });
  document.addEventListener('freeze',()=>{clearResumeSync();stopForegroundSync();});
  window.addEventListener('pagehide',()=>{clearResumeSync();stopForegroundSync();});
  window.addEventListener('teachapp:privacy-visibility',()=>{if(document.body.classList.contains('privacy-covered'))stopForegroundSync();});
  window.addEventListener('focus',refreshPeriod);
  window.addEventListener('teachapp:privacy-visibility',restoreRememberedAccount);
  currentSyncDevice=syncDevice(accountRuntime());
  let pendingProtectedSignIn=null;
  window.addEventListener('teachapp:account-changed',()=>{
   const account=accountRuntime(),device=syncDevice(account);
   if(device!==currentSyncDevice){
    currentSyncDevice=device;commitSync.reset();stopForegroundSync();clearAutoRetry(true);clearTidSyncReport();autoAttempt=0;
    pendingProtectedSignIn=device&&account.nativeSyncEnabled&&account.tidV2LabEnabled===true&&isEncryptedStorage()&&ui.isSheetOpen()?device:null;
   }
   if(device){void restoreRememberedAccount();if(account.nativeSyncEnabled)void maybeAutoSync();}
  });
  // Signing in from a sheet cannot start a foreground exchange while it is
  // open. Reuse the normal bounded resume after dismissal, only for this login.
  window.addEventListener('teachapp:sheet-content',()=>{
   if(!pendingProtectedSignIn||ui.isSheetOpen())return;
   const device=pendingProtectedSignIn;pendingProtectedSignIn=null;
   if(device===syncDevice(accountRuntime())&&!storageRevoked&&accountVisible())deferResumeSync();
  });
  window.addEventListener('teachapp:tid-sync-status',updateSyncIndicator);
  window.addEventListener(PROTECTED_TID_LOCAL_COMMIT,()=>{commitSync.note();updateSyncIndicator();});
  // Offline final scores are durable even after the editor closes. Reconnect
  // only saved, previously authorized queues; active LIVE owns its own retry.
  window.addEventListener('online',restorePendingPublications);
  window.addEventListener('teachapp:privacy-visibility',restorePendingPublications);
  window.addEventListener('teachapp:account-changed',restorePendingPublications);
  document.addEventListener('visibilitychange',restorePendingPublications);
  void restorePendingPublications();
  setInterval(restorePendingPublications,TID_INTERVAL);
  if(restoring&&!resume&&accountRuntime().nativeSyncEnabled)void restoring.then(()=>maybeAutoSync());
  setInterval(()=>{refreshPeriod();const pending=restoreRememberedAccount();if(pending)void pending.then(()=>maybeAutoSync());else void maybeAutoSync();},TID_INTERVAL);
  // A fixed minute tick can just miss its cooldown after login or a save and
  // delay a receive by roughly two minutes. Check the deadline more often
  // locally; maybeAutoSync still enforces the existing network cooldown.
  if(isEncryptedStorage()&&accountRuntime().tidV2LabEnabled===true){
   setInterval(()=>{
    if(!storageRevoked&&currentSyncDevice&&accountVisible()&&Date.now()-autoAttempt>=TID_INTERVAL-5000)void maybeAutoSync();
   },5000);
  }

  if(isEncryptedStorage()&&accountRuntime().tidWatchEnabled){
   let watch=null,nextWatchAt=0;
   const eligible=()=>!storageRevoked&&!!currentSyncDevice&&accountVisible()&&!editingSurface()&&!autoBusy&&autoRetryTimer===null&&Date.now()>=autoSyncAfter;
   const stopWatch=()=>{watch?.abort();nextWatchAt=0;};
   for(const name of ['pagehide','offline','teachapp:account-changed','teachapp:encrypted-locked','teachapp:privacy-visibility'])window.addEventListener(name,stopWatch);
   document.addEventListener('visibilitychange',()=>{if(document.hidden)stopWatch();});
   setInterval(async()=>{
    if(watch||!eligible()||Date.now()<nextWatchAt)return;
    const controller=new AbortController(),device=currentSyncDevice;
    watch=controller;
    const current=()=>!controller.signal.aborted&&eligible()&&device===currentSyncDevice;
    try{
     const marker=await get('meta','sync-checkpoint-tid-v2');
     if(!current()||marker?.phase!=='active'||!Number.isSafeInteger(marker.checkpoint?.revision))return;
     const revision=marker.checkpoint.revision;
     const next=await accountRuntime().waitForTidRevision(revision,controller.signal);
     if(next>revision){
      nextWatchAt=Date.now()+8000;
      if(current())await maybeAutoSync(false,false,false,true);
     }
    }catch(error){
     if(!controller.signal.aborted)nextWatchAt=Date.now()+Math.max(15000,(error?.retryAfter??0)*1000);
    }finally{if(watch===controller)watch=null;}
   },2000);
  }

  // Следим за системной темой в режиме «как в системе»
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if ((store.state.settings.theme || 'auto') === 'auto') applyTheme('auto');
  });

  // Горячие клавиши для отладки на десктопе: 1-5 — табы
  window.addEventListener('keydown', (e) => {
    if(autoBusy)return;
    if(e.altKey && e.code==='KeyH'){e.preventDefault();if(isEncryptedStorage())window.dispatchEvent(new Event('teachapp:lock-encrypted'));else ui.coverPrivacy();return;}
    if(document.body.classList.contains('privacy-covered'))return;
    if (e.target.matches('input, textarea, select')) return;
    if (e.key === 'Escape') { ui.closeSheet(); return; }
    const idx = Number(e.key);
    if (idx >= 1 && idx <= TABS.length) setTab(TABS[idx - 1].id);
  });

  window.addEventListener('beforeunload', () => { /* данные уже в IndexedDB */ });

  registerServiceWorker();
  installReminders({load:calendarReminderEntries});
}

/** Регистрация service worker для офлайна. */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') {
    // SW не работает на file:// — приложение всё равно запустится, просто без кэша
    console.info('[teachapp] file:// — service worker не регистрируется');
    return;
  }
  const sw = navigator.serviceWorker;
  let controlled = Boolean(sw.controller);
  sw.addEventListener('controllerchange', () => {
    if (controlled) location.reload();
    controlled = true;
  });
  async function register() {
    try {
      const reg = await sw.register('./sw.js');
      let banner;
      const offer = () => {
        if (!reg.waiting || !sw.controller || banner?.isConnected) return;
        banner = el('div',{class:'update-banner',role:'status'},[
          el('span',{text:'Доступна новая версия TeachApp'}),
          el('button',{class:'btn',type:'button',text:'Обновить',onclick:() => reg.waiting?.postMessage('skipWaiting')}),
        ]);
        document.body.append(banner);
      };
      const watch = () => reg.installing?.addEventListener('statechange', offer);
      reg.addEventListener('updatefound', watch);
      watch(); offer();
    } catch { /* Уже установленная версия доступна офлайн. */ }
  }
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, {once:true});
}

boot().catch((err) => {
  console.error('[teachapp] ошибка запуска');
  const message = err?.name === 'NativeStorageFencedError'
    ? 'Версия локального хранилища изменилась. Эта сборка не открывает новую или зашифрованную базу. Не очищайте данные браузера; используйте совместимую версию и проверенную копию.'
    : err?.name === 'DatabaseBlockedError'
    ? 'Обновление локальной базы заблокировано. Закройте другие вкладки и окна TeachApp, затем перезагрузите страницу. Не очищайте данные браузера.'
    : 'Не удалось запустить приложение. Попробуйте перезагрузить страницу. Не очищайте данные браузера без резервной копии.';
  appRoot.replaceChildren(el('div',{class:'empty',role:'alert'},[el('p',{text:message}),el('button',{class:'btn',type:'button',text:'Перезагрузить',onclick:()=>location.reload()})]));
});
