import {fanResults,readPortal} from './public-portal.js';

export const viewerSummaryKey='teachapp:viewer-public-summary:v1';
const snapshotKey=viewerSummaryKey;
export const summaryLifetime=6*60*60*1000;
const plainScore=({ours,theirs})=>({ours,theirs});
export function projectViewerSummary(data,savedAt){
 const match=data.match;
 return {savedAt,data:{schema:1,team:data.team,updatedAt:data.updatedAt,
  schedule:data.schedule.map(({id,opponent,startAt})=>({id,opponent,startAt})),
  archive:fanResults(data).slice(0,20).map(({id,opponent,startedAt,setsWon})=>({id,opponent,startedAt,setsWon:plainScore(setsWon)})),
  match:match&&['live','break'].includes(match.status)?{
   id:match.id,opponent:match.opponent,startedAt:match.startedAt,status:match.status,set:match.set,serve:match.serve,
   score:plainScore(match.score),setsWon:plainScore(match.setsWon),scheduledId:match.scheduledId,
  }:null}};
}
export function readViewerSummary(storage,now=Date.now()){
 try{
  const raw=storage.getItem(snapshotKey);if(!raw)return null;
  if(raw.length>16000)throw Error('size');
  const v=JSON.parse(raw);
  if(!Number.isSafeInteger(v.savedAt)||v.savedAt>now||now-v.savedAt>=summaryLifetime)throw Error('expired');
  const parsed=readPortal(v.data);if(!parsed||parsed.updatedAt>now+60000)throw Error('snapshot');
  return projectViewerSummary(parsed,v.savedAt);
 }catch{clearViewerSummary(storage);return null;}
}
export function clearViewerSummary(storage){try{storage.removeItem(snapshotKey);}catch{}}
export function writeViewerSummary(storage,data,now=Date.now()){
 try{
  if(!data){clearViewerSummary(storage);return;}
  if(data.updatedAt>now+60000)return;
  const previous=readViewerSummary(storage,now);
  // A stale reconnect in another tab must not roll the offline score back.
  if(previous&&previous.data.updatedAt>data.updatedAt)return;
  const candidate=projectViewerSummary(data,now);
  if(previous&&JSON.stringify(previous.data)===JSON.stringify(candidate.data))return;
  storage.setItem(snapshotKey,JSON.stringify(candidate));
 }catch{}
}
const legacyNoticeKinds=['start','reminder','set','result','schedule'];
const checkedKinds=[...legacyNoticeKinds,'news'];
export const viewerNoticeKinds=Object.freeze({
 start:'Начало матча',reminder:'Напоминание за 30 минут',set:'Завершение партии',result:'Итог матча',schedule:'Изменения расписания',news:'Новые публикации',
});
const prefsKey='teachapp:viewer-notice-preferences:v1';
export function readViewerNotices(storage){
 try{
  const saved=JSON.parse(storage.getItem(prefsKey));
  if(Array.isArray(saved))return checkedKinds.filter(k=>saved.includes(k));
  return storage.getItem('teachapp:viewer-notices')==='on'?legacyNoticeKinds.slice():[];
 }catch{return [];}
}
export function writeViewerNotices(storage,kinds){try{storage.setItem(prefsKey,JSON.stringify(checkedKinds.filter(k=>kinds.includes(k))));}catch{}}
export function noticeKind(event){const kind=event?.key.split(':',1)[0];return ['scheduled','reschedule','removed'].includes(kind)?'schedule':kind;}
export function mountViewerInstall(win,doc){
 const entry=doc.querySelector('#fan-install'),button=entry?.querySelector('button'),status=entry?.querySelector('p');
 if(!button||!status)return;
 const scope=new URL('./',win.location.href);
 const customOrigin=win.location.origin==='https://live.myteachapp.ru';
 if(scope.pathname==='/'&&!customOrigin||scope.pathname!=='/'&&!scope.pathname.endsWith('/live/'))return;
 const standalone=()=>win.matchMedia?.('(display-mode: standalone)').matches||win.navigator.standalone===true;
 const service=win.navigator.serviceWorker,script=new URL('fan-sw.js',scope).href;
 let prompt=null,pending=null,prepared=false;
 const instructions=()=>/iPhone|iPad|iPod/.test(win.navigator.userAgent)||win.navigator.platform==='MacIntel'&&win.navigator.maxTouchPoints>1
   ?'В Safari нажмите «Поделиться», затем «На экран Домой».'
   :'В меню браузера выберите «Установить приложение» или «Добавить на главный экран».';
 entry.hidden=!!standalone();
 win.addEventListener('beforeinstallprompt',event=>{event.preventDefault();prompt=event;});
 win.addEventListener('appinstalled',()=>{entry.hidden=true;prompt=null;});
 const unavailable=()=>{
  status.textContent='Офлайн-режим здесь недоступен. ';
  if(customOrigin){
   const link=doc.createElement('a');link.href='https://forz1k.github.io/teachapp/live/';
   link.textContent='Открыть версию для установки';
   status.append(link);button.hidden=true;
  }else status.append('Откройте страницу ещё раз при стабильной связи.');
 };
 function prepare(){
  if(prepared)return Promise.resolve(true);
  if(pending)return pending;
  pending=service.register(script,{scope:scope.pathname,updateViaCache:'none'}).then(registration=>{
   if(registration.active)return true;
   const worker=registration.installing||registration.waiting;
   if(!worker)return false;
   return new Promise(resolve=>{
    const timeout=(win.setTimeout||setTimeout)(()=>finish(false),15000);
    function finish(ok){(win.clearTimeout||clearTimeout)(timeout);worker.removeEventListener('statechange',changed);resolve(ok);}
    function changed(){
     if(registration.active||worker.state==='activated')finish(true);
     else if(worker.state==='redundant')finish(false);
    }
    worker.addEventListener('statechange',changed);changed();
   });
  }).catch(()=>false).then(ok=>{pending=null;prepared=ok;if(!ok)unavailable();return ok;});
  return pending;
 }
 button.onclick=async()=>{
  if(standalone()){entry.hidden=true;return;}
  if(prompt){const choice=prompt;prompt=null;try{await choice.prompt();return;}catch{}}
  if(service&&!prepared){
   if(win.navigator.onLine===false){status.textContent='Подключитесь к интернету, чтобы подготовить установку.';return;}
   status.textContent='Готовим приложение к установке…';
   if(!await prepare())return;
   if(prompt){status.textContent='Готово. Нажмите «Установить матч-центр» ещё раз.';return;}
  }
  status.textContent=instructions();
 };
 if(!service){if(customOrigin)unavailable();return;}
 // Do not install a nested worker while the teacher worker controls the
 // viewer. iPhone WebKit can lose an in-flight offline navigation during
 // that implicit handoff. Prepare the viewer only after a deliberate click.
 function maybePrepare(registration){
  const controlling=service.controller?.scriptURL;
  const parentScope=registration?.scope&&registration.scope!==scope.href;
  if((controlling&&controlling!==script)||parentScope||win.navigator.onLine===false)return;
  void prepare();
 }
 if(service.getRegistration)void service.getRegistration(scope.href).then(maybePrepare,()=>maybePrepare());
 else maybePrepare();
}
