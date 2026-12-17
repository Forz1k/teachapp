import {COURT_PUBLIC,restrictPublicCourt} from './public-court-data.js';
import {archiveTournamentLink,readArchiveTournamentVersion,saveArchiveTournamentLink,supportsArchiveTournamentLinks} from './public-archive-tournaments.js';
import {mediaTarget,readMediaVersion,writePublicMedia,removePublicMedia,mediaProjection} from './public-media.js';
import {archiveTarget,archiveKey,equalArchiveResult,queueArchiveResult,archiveProjection,resolveArchiveRoute,routedArchivePage,routedArchiveVersion,routedArchiveFind,routedArchiveWrite,requireWritableArchive,inspectArchiveV3Control,transitionArchiveV3,capturePublicMigrationBundle,preparePublicMigrationBundle,copyPublicMigrationBundle,activatePublicMigrationBundle} from './public-archive.js';
/* Team portal state is separate from school/coach records. Opt-in publishing only. */
import {primaryPortal,buildPortal,readPortal,projectMatch,archiveMatch,matchingSchedule,sortedSchedule,scheduleItem,publicCompetitionName,firebaseOrigin,portalAddress,shareUrl,savedResult,sortedArchive,resultFixtures,checkHandoffMatch,rehearsalSlug,rehearsalLink,rehearsalProjection,readRehearsalPortal,writeHighlightCompatible,writeLiveCourtCompatible,PREMATCH_CANDIDATE,preMatchTtl,readPreMatch,samePreMatch} from './public-portal.js';
import {privateMatchIdentityFrame,publicIdentityFrameKey} from './public-match-identity.js';
import {playerPublicationOrigin,rosterAvailability} from './player-publication-client.js';
import {firebaseSignIn,firebaseResume,firebasePublisher,samePortalContent} from './firebase-portal.js';
import {portalSessionStorage} from './portal-session-storage.js';
import {isEncryptedStorage} from './db.js';
import {accountRuntime} from './account-runtime.js';
const PREFIX='teachapp:public-portal:',states=new Map();
const initial=()=>({origin:'',apiKey:'',owner:'',slug:'',team:'',schedule:[],archive:[],match:null,preMatch:null,activeId:null,enabled:false,rememberLogin:false,accountLinked:false,publisherPaused:false,pendingDelete:false,queued:false,confirmedEtag:null,confirmedAt:null,pendingWrite:null,archivePending:[],settings:{events:true,numbers:false,stats:true,auto:true,permanent:false}});
const clone=x=>structuredClone(x);
const key=id=>PREFIX+id,pauseKey=id=>'teachapp:portal-paused:'+id,fenceKey=id=>'teachapp:portal-fence:'+id;
const readFence=id=>{try{return localStorage.getItem(fenceKey(id))||'';}catch{return null;}};
// Separate local flag prevents a stale tab's saved public draft from clearing a pause.
function isPaused(e){try{const fence=readFence(e.id);if(fence===null||fence!==e.fence||localStorage.getItem(pauseKey(e.id))==='1')e.data.publisherPaused=true;}catch{e.data.publisherPaused=true;}return !!e.data.publisherPaused;}
// Every explicit pause/resume changes the local generation. A stale tab cannot
// rejoin silently just because a newer tab later clears the pause marker.
function persistPause(e,value){if(value)localStorage.setItem(pauseKey(e.id),'1');const fence=crypto.randomUUID();localStorage.setItem(fenceKey(e.id),fence);if(readFence(e.id)!==fence)throw Error('Не удалось сохранить поколение отправки');e.fence=fence;localStorage.setItem(pauseKey(e.id),value?'1':'0');if(localStorage.getItem(pauseKey(e.id))!==(value?'1':'0'))throw Error('Не удалось сохранить режим отправки');}
function save(e){try{localStorage.setItem(key(e.id),JSON.stringify(e.data));return true;}catch{e.status='Не удалось сохранить настройки на устройстве';return false;}}
function entry(id){
 if(states.has(id))return states.get(id);
 let data=initial();try{const raw=JSON.parse(localStorage.getItem(key(id))||'null');if(raw&&typeof raw==='object')data={...data,...raw,settings:{...data.settings,...raw.settings}};}catch{}
 data.preMatch=readPreMatch(data.preMatch);
 // Migrate previously cached public snapshots before the next upload.
 if(data.match)data.match.id='match_'+data.match.startedAt;
 data.archive=data.archive.map(row=>({...row,id:row.id?.startsWith('result_')?row.id:'match_'+row.startedAt}));
 data.archivePending=(Array.isArray(data.archivePending)?data.archivePending:[]).flatMap(row=>{try{return [archiveProjection(row)];}catch{return [];}});
 try{if(localStorage.getItem(pauseKey(id))==='1')data.publisherPaused=true;}catch{}
 const e={id,data,fence:readFence(id),session:null,publisher:null,restoring:null,status:data.publisherPaused?'Отправка приостановлена на этом устройстве':data.accountLinked?'TeachApp ID · ожидает восстановления':data.rememberLogin?'Сохранённый вход · ожидает восстановления':data.enabled?'Войдите для синхронизации':'Не опубликовано',dirty:data.queued===true||!!data.pendingWrite||data.pendingDelete===true,running:false,conflict:false,accessDenied:false,archiveSending:false,timer:null,epoch:0,listeners:new Set()};
 states.set(id,e);return e;
}
function notify(e){for(const f of e.listeners){try{f();}catch{}}}
function status(e,t){e.status=t;notify(e);}
export function portalInfo(id){const e=entry(id);isPaused(e);return {data:clone(e.data),connected:!!e.session&&(!e.session.accountLinked||e.session.isActive()),status:e.status,dirty:e.dirty,running:e.running,conflict:e.conflict,accessDenied:e.accessDenied,archiveSending:e.archiveSending};}
// A browser network flag is not a publication acknowledgement. Never label a
// local/test/unassigned match live or treat an old acknowledgement as current.
export function livePublicationStatus(info,matchId,now=Date.now()){
 const d=info.data;
 if(!d.enabled)return {state:'local',text:'Локальный матч · трансляция выключена'};
 if(d.publisherPaused||info.conflict)return {state:'blocked',text:'Не в эфире · отправка остановлена или конфликтует'};
 if(info.accessDenied)return {state:'auth',text:'Вход или права публикации потеряны · счёт сохранён на устройстве'};
 if(!info.connected)return {state:'auth',text:'Войдите для эфира · счёт сохранён на устройстве'};
 if(d.activeId!==matchId)return {state:'local',text:'Не в эфире · трансляция этого матча не запущена'};
 if(info.running||info.dirty||d.pendingWrite||d.pendingDelete)return {state:'pending',text:'Отправка счёта · подтверждение сервера ожидается'};
 const age=now-d.confirmedAt;
 if(!Number.isFinite(d.confirmedAt)||age<0||age>90000)return {state:'pending',text:'Нет свежего подтверждения сервера · проверьте связь'};
 return {state:'confirmed',text:'В эфире · счёт подтверждён сервером'};
}
// A pre-match check is read-only. It cannot guarantee that a subsequent PUT
// will be accepted; existing ETag and publication consent remain mandatory.
export function liveReadiness(info,server=null,online=true){
 const d=info?.data||{};
 const result=(state,text)=>({state,ready:state==='ready',text});
 if(!d.enabled)return result('disabled','Публичная трансляция выключена.');
 if(d.publisherPaused||info.conflict)return result('blocked','Публичная отправка остановлена или конфликтует.');
 if(!online)return result('offline','Нет сети. Зрители не получат счёт до восстановления связи.');
 if(info.accessDenied||!info.connected)return result('auth','Проверьте вход и права аккаунта публикации. Зрители не получат счёт.');
 if(d.activeId)return result('active','Уже есть активная трансляция. Продолжите текущий матч.');
 if(info.running||info.dirty||d.pendingWrite||d.pendingDelete)return result('pending','Есть неподтверждённая отправка. Сначала проверьте публикацию.');
 if(!server)return result('check','Требуется проверка серверной версии.');
 if(['live','break'].includes(server.match?.status))return result('active','На сайте уже идёт матч. Сначала сверяйте действующую трансляцию.');
 if(!server.exists||!server.contentEqual||server.conflict||server.paused||server.pending)return result('mismatch','Серверная версия не подтверждена. Проверьте публикацию.');
 return result('ready','Связь со страницей проверена. Начало эфира подтверждается только после отправки счёта.');
}
export async function checkLiveReadiness(id,{fetcher=globalThis.fetch,online=()=>globalThis.navigator?.onLine!==false}={}){
 let info=portalInfo(id);
 let before=liveReadiness(info,null,online());
 if(before.state==='auth'&&!info.connected&&(info.data.accountLinked||info.data.rememberLogin)){
  try{await restorePortal(id,fetcher,{readOnlyAttach:true});}catch{}
  info=portalInfo(id);before=liveReadiness(info,null,online());
 }
 if(before.state!=='check')return before;
 try{
  const e=entry(id),publisher=e.publisher,epoch=e.epoch;
  const server=await inspectPortal(id);
  const reachability=liveReadiness(portalInfo(id),server,online());
  if(!reachability.ready)return reachability;
  const checkedEtag=e.data.confirmedEtag;
  const permission=await publisher?.readPublishingGrant()||'unknown';
  const latest=liveReadiness(portalInfo(id),server,online());
  if(!latest.ready)return latest;
  if(e.epoch!==epoch||e.publisher!==publisher||e.data.confirmedEtag!==checkedEtag)
   return {state:'check',ready:false,text:'Подключение изменилось. Повторите проверку.'};
  if(permission==='denied')return {state:'auth',ready:false,permission,text:'У аккаунта нет права публикации. Матч можно вести локально.'};
  return {...latest,permission,text:permission==='granted'
    ?'Связь с сайтом есть, право публикации подтверждено. Начало эфира подтверждается после отправки счёта.'
    :'Связь с сайтом есть. Сервер не подтвердил право записи без публикации; начало эфира подтвердится после отправки счёта.'};
 }catch(error){
  if(!online())return liveReadiness(portalInfo(id),null,false);
  if([401,403].includes(error?.status))return {state:'auth',ready:false,text:'Проверьте вход и права аккаунта публикации. Матч можно вести локально.'};
  return {state:'error',ready:false,text:'Не удалось проверить связь с сервером. Зрители могут не получить счёт.'};
 }
}
// Preparation owns only the indicator, not publication eligibility or the match start.
export function setupReadinessMonitor({check,render,online,visible}){
 let epoch=0,running=false,queued=false,stopped=false;
 const report=(state,text)=>render({state,text,ready:false});
 const refresh=async()=>{
  if(stopped||!visible())return;
  epoch++;
  if(!online()){queued=false;report('offline','Нет сети. Матч можно подготовить и начать локально.');return;}
  if(running){queued=true;return;}
  running=true;const current=epoch;
  report('checking','Проверяем связь со зрительской страницей…');
  try{
   const result=await check();
   if(!stopped&&epoch===current&&online()&&visible())render(result);
  }catch{
   if(!stopped&&epoch===current&&online()&&visible())report('error','Не удалось проверить связь. Матч можно вести локально.');
  }finally{
   running=false;
   if(queued&&!stopped){queued=false;void refresh();}
  }
 };
 return {refresh,stop(){stopped=true;queued=false;epoch++;}};
}
// A recovery attempt never authorizes a new match, clears a handoff pause,
 // accepts a conflict or changes publication consent. Existing CAS still owns
 // the final decision. Foreground caller supplies a fresh local draft.
export function liveRecoveryPlan(info,match,online=true){
 const d=info?.data;
 if(!match||match.mode!=='dual'||match.teamId==='test-rehearsal'||!d?.enabled)return 'local';
 if(d.publisherPaused||info.conflict)return 'blocked';
 if(d.pendingDelete)return 'blocked';
 if(d.activeId!==match.id&&!(d.activeId==='match_'+Date.parse(match.startedAt)&&d.match?.id===d.activeId))return 'local';
 if(!d.match||!['live','break','finished'].includes(d.match.status)||d.match.id!=='match_'+Date.parse(match.startedAt))return 'blocked';
 if(d.match.status==='finished'&&!info.running&&!info.dirty&&!d.pendingWrite)return 'finished';
 if(!online)return 'offline';
 if(info.accessDenied)return !info.connected&&d.accountLinked?'restore':'auth';
 if(info.running)return 'pending';
 return info.connected?'publish':'restore';
}
export async function recoverLivePublication(match,{permitted=()=>true,fetcher=globalThis.fetch,online=()=>globalThis.navigator?.onLine!==false,readCurrent=async()=>match,verify=false}={}){
 const id=match?.teamId;if(!id||!permitted())return {state:'interrupted'};
 let step=liveRecoveryPlan(portalInfo(id),match,online());
 if(!['restore','publish'].includes(step))return {state:step};
 if(step==='restore'){
  if(!await restorePortal(id,fetcher,{readOnlyAttach:true}))return {state:'auth'};
  if(!permitted())return {state:'interrupted'};
 }
 const current=await readCurrent();
 if(!permitted()||!current||current.id!==match.id||current.teamId!==id||current.revision!==match.revision)return {state:'interrupted'};
 step=liveRecoveryPlan(portalInfo(id),current,online());
 if(step!=='publish')return {state:step};
 const e=entry(id);let info=portalInfo(id);
 // A recent persisted acknowledgement is not proof after closing the editor
 // or changing networks. Compare the canonical public projection first.
 if(verify){
  const client=e.publisher,epoch=e.epoch,expected=e.data.confirmedEtag;
  const stillCurrent=()=>permitted()&&online()&&e.publisher===client&&e.epoch===epoch&&!isPaused(e);
  let server;
  try{server=await client.readVersion();}
  catch(error){
   if(!stillCurrent())return {state:'interrupted'};
   if([401,403].includes(error.status)){e.accessDenied=true;status(e,'Войдите в исходную учётную запись публикации');return {state:'auth'};}
   return {state:'retry'};
  }
  const reloaded=await readCurrent();
  if(!stillCurrent()||reloaded?.id!==current.id||reloaded?.revision!==current.revision||reloaded?.teamId!==id)return {state:'interrupted'};
  if(e.running||e.data.confirmedEtag!==expected)return {state:'pending'};
  const plan=liveRecoveryPlan(portalInfo(id),current,online());
  if(plan!=='publish')return {state:plan};
  const knownWrite=e.data.pendingWrite&&samePortalContent(server.data,e.data.pendingWrite.data);
  if(server.etag!==expected&&!knownWrite&&!samePortalContent(server.data,snapshot(e))){
   e.conflict=true;status(e,'Конфликт публикации · серверный счёт не изменён. Сверьте его перед продолжением.');return {state:'blocked'};
  }
  e.data.confirmedEtag=server.etag;e.data.confirmedAt=server.data?.updatedAt??null;
  if(knownWrite)e.data.pendingWrite=null;
  info=portalInfo(id);
 }
 const candidate=projectProductionMatch(e,current,info.data.match.scheduledId);
 const scheduled=matchingSchedule(info.data.schedule,current);if(scheduled?.logos)candidate.logos={ours:candidate.logos?.ours||scheduled.logos.ours,theirs:candidate.logos?.theirs||scheduled.logos.theirs};
 const confirmed=livePublicationStatus(info,current.id).state==='confirmed'&&Date.now()-info.data.confirmedAt<30000;
 if(confirmed&&samePortalContent(snapshot(e,candidate),snapshot(e)))return {state:'confirmed'};
 return {state:syncPortalMatch(current)?'queued':'blocked'};
}
export function watchPortal(id,fn){const e=entry(id);e.listeners.add(fn);return ()=>e.listeners.delete(fn);}
export function defaultPageCode(id){
 for(let i=0;i<localStorage.length;i++){
  const k=localStorage.key(i);
  if(k?.startsWith(PREFIX)&&k!==key(id)){
   try{const d=JSON.parse(localStorage.getItem(k));if(d.owner===primaryPortal.owner&&d.slug===primaryPortal.slug)return '';}catch{}
  }
 }
 return primaryPortal.slug;
}
export function portalLink(id,base=location.href){const d=entry(id).data;return d.owner&&d.slug&&d.origin?shareUrl(base,d.origin,d.owner,d.slug):'';}
function liveCourtSupported(e){return e.liveCourt?.client===e.publisher&&e.liveCourt.enabled;}
function blockLiveCourt(e,client){
 if(e.publisher===client)e.liveCourt={client,expiresAt:Date.now()+120000,enabled:false};
}
function refreshLiveCourt(e){
 const client=e.publisher,d=e.data;
 if(d.origin!==primaryPortal.origin||d.owner!==primaryPortal.owner||d.slug!==primaryPortal.slug)return;
 if(!client?.supportsLiveCourt||e.liveCourt?.client===client&&e.liveCourt.expiresAt>Date.now())return;
 // Never block the score write waiting on an optional read. The first
 // successful probe schedules one normal CAS write, with the latest score.
 const supported=liveCourtSupported(e)===true;
 const pending={client,expiresAt:Date.now()+120000,enabled:supported};e.liveCourt=pending;
 void client.supportsLiveCourt().then(enabled=>{
  if(e.publisher!==client||e.liveCourt!==pending)return;
  pending.enabled=enabled;
  if(enabled!==supported&&e.data.enabled&&(e.data.match?.court||e.data.match?.courtMotion)&&!e.conflict&&!e.accessDenied&&!isPaused(e))enqueue(e);
 }).catch(()=>{});
}
function projectProductionMatch(e,match,scheduledId){return projectMatch(match,{...e.data.settings,scheduledId,courtCapability:COURT_PUBLIC});}
function snapshot(e,match=e.data.match){
 const d=e.data;
 return buildPortal(d.team,d.schedule,restrictPublicCourt(match,d.settings),d.archive,Date.now(),{courtCapability:liveCourtSupported(e)?COURT_PUBLIC:undefined,preMatch:d.preMatch,preMatchCapability:PREMATCH_CANDIDATE});
}
/** Disabled by default. An isolated owner-session pilot can provide the
 * separately scoped transport. The live score still follows its normal CAS. */
export function configureClosedMatchIdentityPublisher(id,{capability,command}){
 const e=entry(id),d=e.data,session=e.session,epoch=e.epoch;
 if(!session||session.uid!==primaryPortal.owner||d.origin!==primaryPortal.origin||
    d.owner!==primaryPortal.owner||d.slug!==primaryPortal.slug||
    typeof capability!=='function'||typeof command!=='function')throw Error('Для закрытого теста нужен владелец основной страницы.');
 const pilot={epoch,session,capability,command,detail:null,last:null,busy:false,next:null};e.identityPilot=pilot;
 return ()=>{if(e.identityPilot===pilot)e.identityPilot=null;};
}
function publishClosedIdentity(e,result,client,epoch){
 const pilot=e.identityPilot,match=readPortal(result?.data)?.match;
 if(!pilot||!match||!pilot.detail)return;
 const d=e.data,guard=()=>e.identityPilot===pilot&&e.epoch===epoch&&pilot.epoch===epoch&&e.publisher===client&&
  pilot.session===e.session&&e.session?.uid===primaryPortal.owner&&d.enabled&&d.settings.numbers===true&&
  d.origin===primaryPortal.origin&&d.owner===primaryPortal.owner&&d.slug===primaryPortal.slug&&
  !isPaused(e)&&!e.conflict&&!e.accessDenied&&!d.pendingDelete&&!e.dirty;
 if(!guard()||match.id!==d.match?.id)return;
 const frame=privateMatchIdentityFrame({detail:pilot.detail,publication:match,privateTeam:e.id,trustArchive:true});
 if(!frame||frame.key!==publicIdentityFrameKey(snapshot(e).match))return;
 // Keep only the newest score acknowledgement if the optional CAS is busy.
 if(pilot.busy){pilot.next=result;return;}
 const stillCurrent=()=>guard()&&frame.key===publicIdentityFrameKey(snapshot(e).match);
 if(pilot.last?.key===frame.key&&Date.now()-pilot.last.at<6500)return;
 pilot.busy=true;
 void (async()=>{
  if(!await pilot.capability()||!stillCurrent())return;
  const token=await e.session.getToken();
  if(!stillCurrent())return;
  const current=await pilot.command({action:'match-version',teamId:e.id,match:frame.match},token);
  if(!stillCurrent()||!Number.isSafeInteger(current?.version)||current.version<0)return;
  const answer=await pilot.command({action:'match-bind',teamId:e.id,expected:current.version,frame},token);
  if(stillCurrent()&&answer?.version===current.version+1)pilot.last={key:frame.key,at:Date.now()};
 })().catch(()=>{ /* Optional visuals must not block or retry the score. */ }).finally(()=>{
  pilot.busy=false;const next=pilot.next;pilot.next=null;
  if(next&&e.identityPilot===pilot)publishClosedIdentity(e,next,client,epoch);
 });
}
function ensurePublishingAllowed(e){if(isPaused(e))throw Error('Отправка с этого устройства приостановлена. Сначала явно продолжите управление или примите завершённую серверную версию.');}
function enqueue(e){
 if(isPaused(e))return;
 e.dirty=true;e.data.queued=true;if(!save(e)){notify(e);return;}if(!e.publisher||e.session?.accountLinked&&!e.session.isActive()){status(e,'Сохранено на устройстве · войдите для публикации');return;}
 if(e.conflict||e.accessDenied)return;
 if(e.timer){clearTimeout(e.timer);e.timer=null;}
 void flush(e);
}
async function flush(e){
 if(globalThis.navigator?.onLine===false)return;
 if(e.running||!e.dirty||!e.publisher||e.session?.accountLinked&&!e.session.isActive()||e.conflict||e.accessDenied||isPaused(e))return;e.running=true;const epoch=e.epoch,client=e.publisher;
 try{
  while(e.dirty&&e.publisher===client&&e.epoch===epoch&&!isPaused(e)){
   e.dirty=false;status(e,'Синхронизация…');
   try{
    if(e.data.pendingDelete||e.data.enabled){
     if(!e.data.pendingDelete&&['live','break'].includes(e.data.match?.status))refreshLiveCourt(e);
     const desired=e.data.pendingDelete?null:snapshot(e),expected=e.data.confirmedEtag;
     // Keep the exact outgoing projection before network I/O. If the tab
     // closes before acknowledgement, reconnect can recognize this write.
     const prior=e.data.pendingWrite;
     let result,preMatchRejected=false;
     if(prior&&prior.expected===expected){
      const version=await client.readVersion();
      if(e.epoch!==epoch||isPaused(e))return;
      if(samePortalContent(version.data,prior.data)){
       e.data.confirmedEtag=version.etag;e.data.confirmedAt=version.data?.updatedAt??null;e.data.pendingWrite=null;
       // An exact readback confirms the lost acknowledgement. New local content still needs CAS.
       if(samePortalContent(version.data,desired))result=version;
      }
      else if(version.etag!==expected)throw Object.assign(Error('Конфликт публикации'),{status:412});
     }
     if(!result){
      e.data.pendingWrite={expected:e.data.confirmedEtag,data:desired};
      if(!save(e))throw Error('Не удалось сохранить контрольную точку публикации');
      if(isPaused(e))return;
      const checkpoint=body=>{if(e.epoch!==epoch||isPaused(e))throw Error('Отправка остановлена');e.data.pendingWrite={expected:e.data.confirmedEtag,data:body};if(!save(e))throw Error('Не удалось сохранить контрольную точку публикации');};
      if(desired===null)result=await client.remove(e.data.confirmedEtag);
      else try{result=await writeLiveCourtCompatible(client,desired,e.data.confirmedEtag,checkpoint,()=>blockLiveCourt(e,client));}
      catch(error){
       if(![401,403].includes(error.status)||!desired.preMatch||e.epoch!==epoch||isPaused(e))throw error;
       // The optional rules may not yet be installed or may have been rolled back.
       // Keep using the same ETag, so this cannot overwrite another coach's work.
       const {preMatch:rejected,...legacy}=desired;
       checkpoint(legacy);
       result=await writeLiveCourtCompatible(client,legacy,e.data.confirmedEtag,checkpoint,()=>blockLiveCourt(e,client));
       if(e.epoch!==epoch)return;
       const current=e.data.preMatch;
       if(samePreMatch(current,rejected)&&current.state===rejected.state&&current.expiresAt===rejected.expiresAt)e.data.preMatch=null;
       preMatchRejected=true;
      }
     }
     if(e.epoch!==epoch)return;isPaused(e);e.data.confirmedEtag=result.etag;e.data.confirmedAt=result.data?.updatedAt??null;e.data.pendingWrite=null;
     if(desired===null)e.data.pendingDelete=false;
     e.data.queued=e.dirty;
     if(save(e)){status(e,preMatchRejected?'Статус подготовки не опубликован · основной сайт обновлён':desired===null?'Страница снята с публикации':'Опубликовано · '+new Date(e.data.confirmedAt??Date.now()).toLocaleTimeString('ru-RU'));if(desired!==null&&e.identityPilot)publishClosedIdentity(e,result,client,epoch);}else{e.dirty=true;e.data.queued=true;notify(e);break;}
    }
    else{e.data.queued=false;save(e);status(e,'Не опубликовано');}
   }catch(error){if(e.epoch!==epoch)return;e.dirty=true;if(isPaused(e)){status(e,'Отправка остановлена на этом устройстве');break;}if(error.status===412){e.conflict=true;status(e,'Конфликт публикации · изменения на другом устройстве. Проверьте серверную версию.');break;}if([401,403].includes(error.status)){e.accessDenied=true;status(e,'Доступ к публикации отклонён · проверьте вход и права');break;}status(e,'Нет связи · изменения ожидают отправки');if(globalThis.navigator?.onLine!==false)e.timer=setTimeout(()=>{e.timer=null;void flush(e);},15000);break;}
  }
 }finally{e.running=false;notify(e);if(e.dirty&&e.publisher&&e.epoch!==epoch)void flush(e);}
}
function portalBinding(e){const d=e.data;return {id:e.id,origin:d.origin,apiKey:d.apiKey,uid:d.owner,slug:d.slug};}
export const canRememberPortalLogin=()=>!isEncryptedStorage()&&!!globalThis.indexedDB&&!!globalThis.crypto?.subtle;
async function attachPortalSession(e,{origin,apiKey,slug='',team},session,epoch,fetcher,restored=false,readOnlyAttach=false){
 const d=e.data;
 try{
  if(e.epoch!==epoch)throw Error('Подключение изменилось. Повторите вход.');
  isPaused(e);origin=firebaseOrigin(origin);
  if(d.origin&&d.origin!==origin)throw Error('Адрес существующей страницы нельзя менять. Используйте исходную базу.');
  if(d.owner&&d.owner!==session.uid)throw Error('Войдите в исходную учётную запись владельца страницы');
  const chosen=d.slug||slug||Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');portalAddress(origin,session.uid,chosen);
  const publisher=firebasePublisher(origin,chosen,session,fetcher);
  const version=await publisher.readVersion(),remote=readPortal(version.data);
  if(e.epoch!==epoch)throw Error('Подключение изменилось. Повторите вход.');
  const first=!d.slug;
  if(first&&remote){
   // Existing published content wins over an unbound local draft.
   d.team=remote.team;d.schedule=remote.schedule;d.archive=remote.archive;d.match=remote.match;d.preMatch=remote.preMatch??null;d.publisherPaused=!!remote.match&&['live','break'].includes(remote.match.status);if(d.publisherPaused)persistPause(e,true);d.enabled=d.publisherPaused;d.activeId=d.publisherPaused?remote.match.id:null;
  }
  const expected=d.confirmedEtag;
  const safe=first||expected===version.etag||samePortalContent(version.data,d.pendingDelete||!d.enabled?null:snapshot(e))||!!d.pendingWrite&&samePortalContent(version.data,d.pendingWrite.data);
  e.session?.close();e.epoch++;e.session=session;e.publisher=publisher;e.conflict=!safe;e.accessDenied=false;
  Object.assign(d,{origin,apiKey,owner:session.uid,slug:chosen,team:d.team||String(team).trim()});
  if(safe){d.confirmedEtag=version.etag;d.confirmedAt=version.data?.updatedAt??null;d.pendingWrite=null;if(!isPaused(e)){e.dirty=!!(d.pendingDelete||d.enabled)&&!samePortalContent(version.data,d.pendingDelete?null:snapshot(e));d.queued=e.dirty;}}
  save(e);status(e,d.publisherPaused?'Отправка приостановлена · продолжите из локального матча':e.conflict?'Конфликт публикации · проверьте серверную версию.':'Подключено · '+(d.enabled?'публикация включена':'публикация выключена'));
  if(!readOnlyAttach&&!d.publisherPaused&&(d.pendingDelete||d.enabled)&&(!restored||!safe||e.dirty||d.pendingDelete||!samePortalContent(version.data,snapshot(e))))enqueue(e);
  return portalInfo(e.id);
 }catch(err){session.close();throw err;}
}
export async function connectPortal(id,{origin,apiKey,email,password,slug='',team,remember=false},fetcher=globalThis.fetch){
 const e=entry(id),d=e.data,epoch=e.epoch;
 origin=firebaseOrigin(origin);
 if(d.origin&&d.origin!==origin)throw Error('Адрес существующей страницы нельзя менять. Используйте исходную базу.');
 const session=await firebaseSignIn(apiKey,email,password,fetcher);
 await attachPortalSession(e,{origin,apiKey,slug,team},session,epoch,fetcher);
 d.accountLinked=false;
 const connectedEpoch=e.epoch,previous=d.rememberLogin===true;
 d.rememberLogin=false;save(e);
 if(!remember||!canRememberPortalLogin()){
  if(previous)try{await portalSessionStorage().forget(id);}catch{status(e,'Подключено · не удалось удалить старый сохранённый вход');}
  return portalInfo(id);
 }
 const storage=portalSessionStorage(),binding=portalBinding(e);let generation=null;
 try{
  await session.rememberRefresh(async token=>{
   if(e.epoch!==connectedEpoch||e.session!==session)return false;
   if(!generation){
    generation=await storage.remember(binding,token);
    if(e.epoch!==connectedEpoch||e.session!==session){await storage.forget(id,generation);return false;}
    return true;
   }
   try{
    const updated=await storage.rotate(binding,generation,token);
    if(!updated&&e.epoch===connectedEpoch){d.rememberLogin=false;save(e);notify(e);}
    return updated;
   }catch{if(e.epoch===connectedEpoch){d.rememberLogin=false;save(e);notify(e);}return false;}
  });
  if(e.epoch===connectedEpoch&&e.session===session&&generation){d.rememberLogin=true;if(!save(e)){d.rememberLogin=false;await storage.forget(id,generation);throw Error('Не удалось сохранить настройку входа');}notify(e);}
 }catch{
  if(e.epoch===connectedEpoch){d.rememberLogin=false;save(e);status(e,'Подключено · не удалось запомнить вход');}
  if(generation)try{await storage.forget(id,generation);}catch{}
 }
 return portalInfo(id);
}
/** Explicitly link an existing page, not a new page or a new publisher.
 * Initial attachment reads its ETag only. Later normal publication remains
 * subject to existing consent, pause and conflict checks. */
async function attachAccountPortal(e,fetcher,readOnlyAttach=true){
 const d=e.data,epoch=e.epoch;
 if(!d.owner||!d.slug||!d.origin||!d.apiKey||!accountRuntime().configured)throw Error('Сначала привяжите существующую страницу и войдите в TeachApp ID');
 const session=await accountRuntime().borrowFirebase(d.apiKey,d.owner);
 if(e.epoch!==epoch){session.close();throw Error('Подключение изменилось');}
 return attachPortalSession(e,{origin:d.origin,apiKey:d.apiKey,slug:d.slug,team:d.team},session,epoch,fetcher,true,readOnlyAttach);
}
export async function linkPortalAccount(id,fetcher=globalThis.fetch){
 const e=entry(id);if(e.running||e.archiveSending||e.restoring)throw Error('Дождитесь завершения обмена');
 await attachAccountPortal(e,fetcher);
 e.data.accountLinked=true;if(!save(e)){e.data.accountLinked=false;e.session?.close();e.session=null;e.publisher=null;throw Error('Не удалось сохранить привязку');}
 notify(e);return portalInfo(id);
}
export function unlinkPortalAccount(id){
 const e=entry(id);if(e.running||e.archiveSending)throw Error('Дождитесь завершения обмена');
 if(e.session?.accountLinked){e.epoch++;e.session.close();e.session=null;e.publisher=null;if(e.timer)clearTimeout(e.timer);e.timer=null;}
 e.data.accountLinked=false;if(!save(e))throw Error('Не удалось сохранить настройку');
 status(e,'Привязка TeachApp ID снята · обычное подключение сохранено');
}
export async function restorePortal(id,fetcher=globalThis.fetch,{readOnlyAttach=false}={}){
 const e=entry(id),d=e.data;
 if(e.session?.accountLinked&&!e.session.isActive()){e.epoch++;e.session.close();e.session=null;e.publisher=null;if(e.timer)clearTimeout(e.timer);e.timer=null;}
 if(e.session)return true;
 if(d.accountLinked&&accountRuntime().configured){
  if(globalThis.navigator?.onLine===false||globalThis.document?.visibilityState==='hidden'||globalThis.document?.body?.classList.contains('privacy-covered'))return false;
  if(e.restoring)return e.restoring;
  const attempt=attachAccountPortal(e,fetcher,readOnlyAttach).then(()=>true).catch(()=>{status(e,'Войдите в TeachApp ID для сайта');return false;});
  e.restoring=attempt;try{return await attempt;}finally{if(e.restoring===attempt)e.restoring=null;}
 }
 if(!d.rememberLogin||!canRememberPortalLogin()||!d.owner||!d.slug||!d.origin||!d.apiKey||globalThis.navigator?.onLine===false)return false;
 if(e.restoring)return e.restoring;
 const epoch=e.epoch,binding=portalBinding(e);
 const attempt=async()=>{
  let session=null,credential=null,storage=null,leaseEpoch=epoch;
  const current=()=>e.epoch===leaseEpoch&&d.rememberLogin===true;
  const invalidate=async()=>{
   if(!current())return;
   d.rememberLogin=false;save(e);
   if(credential&&storage)try{await storage.forget(id,credential.generation);}catch{}
  };
  status(e,'Восстановление сохранённого входа…');
  try{
   storage=portalSessionStorage();
   try{credential=await storage.load(binding);}catch{await invalidate();throw Error('Сохранённый вход недоступен');}
   if(!current())return false;
   if(!credential){await invalidate();status(e,'Войдите для публикации');return false;}
   try{session=await firebaseResume(binding.apiKey,binding.uid,credential.refreshToken,fetcher);}catch(error){
    if([400,401,403].includes(error.status)||error.message==='Firebase: сохранённый вход недействителен')await invalidate();
    throw error;
   }
   if(!current()){session.close();return false;}
   const rotated=await session.rememberRefresh(async token=>{
    if(!current())return false;
    try{const ok=await storage.rotate(binding,credential.generation,token);if(!ok)await invalidate();return ok;}catch{await invalidate();return false;}
   });
   if(rotated===false||!current()){session.close();return false;}
   await attachPortalSession(e,{origin:binding.origin,apiKey:binding.apiKey,slug:binding.slug,team:d.team},session,epoch,fetcher,true,readOnlyAttach);
   leaseEpoch=e.epoch;return true;
  }catch{
   session?.close();
   if(e.epoch===epoch)status(e,d.rememberLogin?'Не удалось восстановить вход · повторите при наличии сети':'Войдите для публикации');
   return false;
  }
 };
 const pending=attempt();e.restoring=pending;
 try{return await pending;}finally{if(e.restoring===pending)e.restoring=null;}
}
/** Restore only existing, explicitly linked active-team pages. No new site or account is created. */
export async function restoreLinkedPortals(ids,{activeTeamId=null}={}){
 const account=accountRuntime();
 if(!account.configured||!account.status()||globalThis.navigator?.onLine===false||globalThis.document?.visibilityState==='hidden'||globalThis.document?.body?.classList.contains('privacy-covered'))return;
 for(const id of new Set(ids)){
  if(!account.status()||globalThis.navigator?.onLine===false||globalThis.document?.visibilityState==='hidden'||globalThis.document?.body?.classList.contains('privacy-covered'))break;
  const info=portalInfo(id);
  if(info.data.accountLinked&&!info.connected)await restorePortal(id,globalThis.fetch,{readOnlyAttach:id===activeTeamId});
  // A finished or discarded match may already have closed its editor. Resume
  // only an existing queued projection; never create a new broadcast here.
  const current=portalInfo(id);if(id!==activeTeamId&&current.data.accountLinked&&current.connected&&!current.conflict&&!current.accessDenied&&!current.data.publisherPaused&&!current.running&&(current.dirty||current.data.pendingWrite||current.data.pendingDelete))retryPortal(id);
 }
}
// Restore only an already queued projection after leaving the match screen.
 // A previous explicit account link/remembered login is required to open a new
 // session. No new page or match is created and pause/conflict is preserved.
export async function recoverQueuedPortals(ids,{permitted=()=>true,fetcher=globalThis.fetch}={}){
 const allowed=()=>permitted()&&globalThis.navigator?.onLine!==false&&globalThis.document?.visibilityState!=='hidden'&&!globalThis.document?.body?.classList.contains('privacy-covered');
 const results=[];
 for(const id of new Set(ids)){
  if(!allowed())break;
  const info=portalInfo(id);
  if(info.conflict||info.accessDenied||info.data.publisherPaused||info.running||!info.dirty&&!info.data.queued&&!info.data.pendingWrite&&!info.data.pendingDelete)continue;
  if(!info.connected&&!(info.data.accountLinked||info.data.rememberLogin))continue;
  if(!info.connected&&!await restorePortal(id,fetcher,{readOnlyAttach:true}))continue;
  if(!allowed())break;
  const fresh=portalInfo(id);
  if(fresh.connected&&!fresh.running&&!fresh.conflict&&!fresh.accessDenied&&!fresh.data.publisherPaused&&(fresh.dirty||fresh.data.pendingWrite||fresh.data.pendingDelete)){
   if(retryPortal(id))results.push(id);
  }
 }
 return results;
}
export async function disconnectPortal(id){
 const e=entry(id),d=e.data,remembered=d.rememberLogin===true;e.epoch++;e.session?.close();e.session=null;e.publisher=null;if(e.timer)clearTimeout(e.timer);e.timer=null;
 d.rememberLogin=false;d.accountLinked=false;const saved=save(e);status(e,'Отключено · публичная страница сохраняет последний результат');
 if(remembered)try{await portalSessionStorage().forget(id);}catch{throw Error('Не удалось удалить сохранённый вход с устройства');}
 if(!saved)throw Error('Не удалось сохранить настройку выхода');
}
// Explicit resolution: import the public projection only. Local coach records
// and unfinished match logs remain untouched. Never silently overwrite remote.
export async function acceptRemotePortal(id){
 const e=entry(id),client=e.publisher,epoch=e.epoch;
 if(!client||e.running)throw Error('Подключите Firebase и завершите текущий обмен.');
 const version=await client.readVersion();if(e.publisher!==client||e.epoch!==epoch||e.running)throw Error('Подключение изменилось. Повторите действие.');
 const remote=readPortal(version.data),d=e.data;
 if(e.timer)clearTimeout(e.timer);e.timer=null;
 if(e.archiveSending)throw Error('Завершите отправку архива');
 Object.assign(d,{archivePending:[],confirmedEtag:version.etag,confirmedAt:version.data?.updatedAt??null,pendingWrite:null,queued:false,enabled:!!remote,pendingDelete:false,schedule:remote?.schedule||[],archive:remote?.archive||[],match:remote?.match||null,preMatch:remote?.preMatch??null,activeId:remote?.match&&['live','break'].includes(remote.match.status)?remote.match.id:null,publisherPaused:!!remote?.match&&['live','break'].includes(remote.match.status)});
 if(remote)d.team=remote.team;
 d.settings.auto=false;e.conflict=false;e.dirty=false;if(!save(e))throw Error('Не удалось сохранить серверную версию');persistPause(e,d.publisherPaused);
 status(e,d.publisherPaused?'Принята серверная версия · отправка счёта приостановлена':'Принята серверная версия · автоматический запуск выключен');return portalInfo(id);
}
/** Cooperative handoff: no write after acknowledged pause. No server lease. */
export function pausePortalPublisher(id){
 const e=entry(id),d=e.data;if(!d.enabled||!d.match||!['live','break'].includes(d.match.status))throw Error('Нет активной трансляции');
 if(e.running||e.dirty||d.pendingWrite||d.pendingDelete||e.conflict)throw Error('Сначала завершите текущий обмен и разрешите конфликт');
 persistPause(e,true);d.publisherPaused=true;d.settings.auto=false;
 if(!save(e))throw Error('Отправка остановлена, но не удалось сохранить настройки. Проверьте хранилище.');
 if(e.timer)clearTimeout(e.timer);e.timer=null;status(e,'Отправка остановлена · последний счёт остаётся на сайте');return portalInfo(id);
}
/** Before importing an active draft, explicitly hold publication on this client.
 * Nothing is written remotely; accepting a finished/null remote releases it. */
export function holdPortalForImportedDraft(id){
 const e=entry(id),d=e.data;if(e.running||e.dirty||d.pendingWrite||d.pendingDelete)throw Error('Сначала завершите обмен публичной страницы');
 persistPause(e,true);d.publisherPaused=true;d.settings.auto=false;
 if(!save(e))throw Error('Отправка приостановлена, но настройки не сохранились');
 if(e.timer)clearTimeout(e.timer);e.timer=null;status(e,'Отправка остановлена до подтверждения передачи');return portalInfo(id);
}
export async function previewPortalHandoff(id,local){
 const e=entry(id),client=e.publisher,epoch=e.epoch;if(local?.teamId!==id||!client||e.running||!isPaused(e)&&!e.conflict)throw Error('Подключите Firebase и приостановите отправку либо примите серверную версию');
 const version=await client.readVersion();if(e.publisher!==client||e.epoch!==epoch||e.running)throw Error('Подключение изменилось');
 const remote=readPortal(version.data);return {...checkHandoffMatch(local,remote?.match),etag:version.etag};
}
export async function continuePortalHandoff(id,local,expected,{confirmed=false}={}){
 if(!confirmed)throw Error('Подтвердите передачу управления');const e=entry(id),client=e.publisher,epoch=e.epoch,d=e.data;
 if(local?.teamId!==id||!client||e.running||!isPaused(e)&&!e.conflict)throw Error('Передача недоступна');
 const version=await client.readVersion();if(e.publisher!==client||e.epoch!==epoch||e.running||version.etag!==expected)throw Error('Опубликованная версия изменилась. Повторите предпросмотр.');
 const remote=readPortal(version.data);checkHandoffMatch(local,remote?.match);
 const before=clone(d),numbered=remote.match.events.some(x=>x.number!=null)||remote.match.stats.length>0;
 Object.assign(d,{team:remote.team,schedule:remote.schedule,archive:remote.archive,match:remote.match,preMatch:null,activeId:local.id,enabled:true,pendingDelete:false,pendingWrite:null,queued:false,confirmedEtag:version.etag,confirmedAt:version.data?.updatedAt??null,publisherPaused:false});
 // Never broaden public data permissions on takeover. Explicit opt-in can be
 // restored in settings; no newly disclosed numbers or statistics on resume.
 d.settings={...d.settings,auto:false,events:d.settings.events&&remote.match.events.length>0,numbers:d.settings.numbers&&numbered,stats:d.settings.stats&&d.settings.numbers&&numbered&&remote.match.stats.length>0};
 if(!save(e)){Object.assign(d,before);throw Error('Не удалось сохранить передачу управления');}
 try{persistPause(e,false);}catch(error){d.publisherPaused=true;save(e);throw error;}
 if(e.timer)clearTimeout(e.timer);e.timer=null;e.dirty=false;e.conflict=false;status(e,'Управление продолжено · счёт подтверждён, запись при следующем событии');return portalInfo(id);
}
export function setPortalEnabled(id,enabled,team){
 const e=entry(id),d=e.data;ensurePublishingAllowed(e);if(e.conflict)throw Error('Сначала разрешите конфликт публикации.');if(e.archiveSending)throw Error('Завершите операцию архива или медиацентра');if(enabled&&!e.publisher)throw Error('Сначала подключите Firebase');
 d.enabled=!!enabled;d.team=String(team||d.team).trim().slice(0,100);d.pendingDelete=!enabled; if(!enabled){d.activeId=null;d.match=null;d.preMatch=null;d.archivePending=[];}
 save(e);enqueue(e);return portalInfo(id);
}
export function setPortalSettings(id,patch){
 const e=entry(id),d=e.data;ensurePublishingAllowed(e);if(e.archiveSending&&Object.hasOwn(patch,'permanent'))throw Error('Завершите отправку архива');for(const k of ['events','numbers','stats','auto','permanent'])if(Object.hasOwn(patch,k))d.settings[k]=!!patch[k];
 if(!d.settings.permanent&&Object.hasOwn(patch,'permanent'))d.archivePending=[];
 if(d.match){if(!d.settings.events)d.match.events=[];if(!d.settings.numbers){d.match.events=d.match.events.map(({number,...x})=>x);d.match.stats=[];}if(!d.settings.stats)d.match.stats=[];d.match=restrictPublicCourt(d.match,d.settings);}
 save(e);if(d.enabled)enqueue(e);else notify(e);
}
// This narrow opt-in is withheld until the matching RTDB rule is verified.
export function setPortalPreMatch(id,value,{capability}={}){
 if(capability!==PREMATCH_CANDIDATE||!id||id==='test-rehearsal')return false;
 const e=entry(id),d=e.data,prep=readPreMatch(value),now=Date.now();
 if(!prep||prep.expiresAt<=now||prep.expiresAt>now+preMatchTtl)throw Error('Проверьте этап подготовки матча');
 if(isPaused(e)||e.conflict||e.accessDenied||!d.enabled||d.pendingDelete||['live','break'].includes(d.match?.status))return false;
 if(prep.scheduledId&&!d.schedule.some(f=>samePreMatch(prep,{opponent:f.opponent,scheduledId:f.id})))return false;
 const previous=d.preMatch;
 if(previous&&previous.expiresAt>now){
  if(!samePreMatch(previous,prep)||previous.state==='ready'&&prep.state==='toss')return false;
  if(previous.state===prep.state&&previous.expiresAt===prep.expiresAt)return true;
 }
 d.preMatch=prep;if(!save(e)){d.preMatch=previous;return false;}enqueue(e);return true;
}
export function clearPortalPreMatch(id,identity,{capability}={}){
 if(capability!==PREMATCH_CANDIDATE||!id||id==='test-rehearsal')return false;
 const e=entry(id),d=e.data;
 if(isPaused(e)||e.conflict||e.accessDenied||!d.enabled||d.pendingDelete||!samePreMatch(d.preMatch,identity))return false;
 const previous=d.preMatch;d.preMatch=null;if(!save(e)){d.preMatch=previous;return false;}enqueue(e);return true;
}
export async function checkScheduleCompetition(id){
 const e=entry(id),publisher=e.publisher,epoch=e.epoch,probe={publisher,epoch,expires:0};
 e.scheduleCompetition=probe;
 if(!e.data.enabled||!publisher||globalThis.navigator?.onLine===false)return false;
 const supported=await publisher.supportsScheduleCompetition();
 if(e.scheduleCompetition!==probe||e.publisher!==publisher||e.epoch!==epoch||!supported)return false;
 probe.expires=Date.now()+120000;return true;
}
function canQueueCompetition(e){
 const probe=e.scheduleCompetition;
 return !!probe&&probe.publisher===e.publisher&&probe.epoch===e.epoch&&probe.expires>Date.now();
}
// Create only a future schedule item explicitly opted into in a saved setup.
 // The existing schedule/ETag queue is the only writer. No LIVE, registration,
 // match notes, roster, or other local draft fields are projected.
export function queueSetupAnnouncement(id,item,{consent=false,competitionConsent=false,now=Date.now()}={}){
 if(consent!==true||!id||id==='test-rehearsal')return {state:'disabled'};
 const e=entry(id),d=e.data;
 if(!d.enabled||isPaused(e)||e.conflict||e.accessDenied||d.pendingDelete||!d.owner||!d.origin||!d.slug)return {state:'blocked'};
 if(typeof item?.id!=='string'||!/^setup_[0-9a-f]{32}$/i.test(item.id)||
   typeof item.opponent!=='string'||item.opponent.trim().length>100||!Number.isFinite(now)||!Number.isInteger(item.startAt)||item.startAt<=now)return {state:'invalid'};
 const publicName=competitionConsent===true?publicCompetitionName(item.competition):'';
 const competitionOmitted=!!publicName&&!canQueueCompetition(e);
 let next;try{next=scheduleItem({id:item.id,opponent:item.opponent,startAt:item.startAt,logos:item.logos,competition:competitionOmitted?'':publicName});}
 catch{return {state:'invalid'};}

 const previous=d.schedule.find(x=>x.id===next.id);
 if(previous)return {state:JSON.stringify(scheduleItem(previous))===JSON.stringify(next)?'existing':'changed',id:previous.id};
 if(d.schedule.some(x=>x.startAt===next.startAt&&x.opponent.trim().toLocaleLowerCase('ru')===next.opponent.toLocaleLowerCase('ru')))return {state:'duplicate'};
 if(d.schedule.length>=20)return {state:'full'};
 const oldSchedule=d.schedule,oldQueued=d.queued,oldDirty=e.dirty;
 d.schedule=sortedSchedule([...d.schedule,next]);
 d.queued=true;e.dirty=true;
 if(!save(e)){d.schedule=oldSchedule;d.queued=oldQueued;e.dirty=oldDirty;return {state:'storage'};}
 if(e.timer){clearTimeout(e.timer);e.timer=null;}
 notify(e);
 void flush(e);
 return {state:'queued',id:next.id,...(competitionOmitted?{competitionOmitted:true}:{})};
}
export function saveFixture(id,item){
 const e=entry(id),d=e.data;ensurePublishingAllowed(e);const x=scheduleItem(item),next=d.schedule.filter(t=>t.id!==x.id);if(d.activeId&&d.match?.scheduledId===x.id)throw Error('Матч уже идёт');if(next.length>=20)throw Error('Не более 20 предстоящих матчей');d.schedule=sortedSchedule([...next,x]);if(d.preMatch?.scheduledId===x.id&&!samePreMatch(d.preMatch,{opponent:x.opponent,scheduledId:x.id}))d.preMatch=null;save(e);if(d.enabled)enqueue(e);else notify(e);
}
export function removeFixture(id,fixtureId){const e=entry(id);ensurePublishingAllowed(e);if(e.data.match?.scheduledId===fixtureId&&['live','break'].includes(e.data.match.status))throw Error('Матч уже идёт');e.data.schedule=e.data.schedule.filter(x=>x.id!==fixtureId);if(e.data.preMatch?.scheduledId===fixtureId)e.data.preMatch=null;save(e);if(e.data.enabled)enqueue(e);else notify(e);}
// Independent, opt-in rehearsal publication; never touches normal portal state,
// permanent archive, or notifications. The ordinary publisher still rejects tests.
const rehearsalFlag=id=>'teachapp:rehearsal-public:'+rehearsalSlug(id);
export function rehearsalPublicEnabled(id,storage=globalThis.localStorage){try{return storage.getItem(rehearsalFlag(id))==='1';}catch{return false;}}
export function setRehearsalPublicEnabled(id,enabled,storage=globalThis.localStorage){
 const key=rehearsalFlag(id);if(enabled){storage.setItem(key,'1');if(storage.getItem(key)!=='1')throw Error('Не удалось сохранить выбор тестового эфира');}else storage.removeItem(key);
}
export {rehearsalLink};
export async function writeRehearsalSnapshot(client,match,{clear=false,courtCapability}={}){
 // The normal network caller does not pass this isolated capability.
 const desired=rehearsalProjection(match,Date.now(),{courtCapability});
 const version=await client.readVersion();
 if(version.data!==null&&!readRehearsalPortal(version.data,match.id))throw Error('На тестовом адресе обнаружены другие данные. Запись остановлена.');
 if(clear)return version.data===null?version:client.remove(version.etag);
 return writeHighlightCompatible(client,desired,version.etag);
}
export async function syncRehearsalPublication(match,{clear=false,fetcher=globalThis.fetch}={}){
 rehearsalProjection(match);const slug=rehearsalSlug(match.id);
 const operation=async()=>{
  if(!clear&&!rehearsalPublicEnabled(match.id))throw Error('Сначала включите тестовую трансляцию');
  if(globalThis.navigator?.onLine===false)throw Error('Нет сети');
  if(globalThis.document?.body?.classList.contains('privacy-covered'))throw Error('Разблокируйте приложение');
  // Reuse a live owner session if one exists, otherwise borrow a scoped TID
  // session without changing the saved production portal or its ETag.
  const existing=[...states.values()].find(e=>e.data.owner===primaryPortal.owner&&e.data.origin===primaryPortal.origin&&e.data.slug===primaryPortal.slug&&e.session&&(!e.session.accountLinked||e.session.isActive()));
  const session=existing?.session||await accountRuntime().borrowFirebase(primaryPortal.apiKey,primaryPortal.owner);
  try{
   if(session.uid!==primaryPortal.owner)throw Error('Войдите в аккаунт владельца сайта');
   // Read the latest local revision inside the cross-tab lock. A stale
   // rehearsal window must not roll the published score backwards.
   const latest=clear?match:JSON.parse(localStorage.getItem('teachapp.live.rehearsal.v1')||'null');
   if(!latest||latest.id!==match.id)throw Error('Тестовый черновик изменился или удалён');
   const result=await writeRehearsalSnapshot(firebasePublisher(primaryPortal.origin,slug,session,fetcher),latest,{clear});
   if(clear)setRehearsalPublicEnabled(match.id,false);
   return result;
  }finally{if(!existing)session.close();}
 };
 const locks=globalThis.navigator?.locks;
 return locks?.request?locks.request('teachapp:rehearsal-publication:'+slug,operation):operation();
}
export function syncPortalMatch(match,{start=false,finish=false,discard=false,preMatch}={}){
 if(match?.mode!=='dual'||match.teamId==='test-rehearsal')return false;const e=entry(match.teamId),d=e.data;if(isPaused(e)){if(start)ensurePublishingAllowed(e);return false;}if(!d.enabled)return false;
 const matching=matchingSchedule(d.schedule,match);
 const scheduled=preMatch?.scheduledId?d.schedule.find(f=>samePreMatch(preMatch,{opponent:f.opponent,scheduledId:f.id})):matching;
 const publicId='match_'+Date.parse(match.startedAt);
 const continuing=d.activeId===match.id||d.activeId===publicId&&d.match?.id===publicId;
 if(continuing)d.activeId=match.id;
 if(!continuing&&!start&&d.match?.id===publicId&&d.match.status==='finished')return false;
 if(!continuing){
  if(discard||finish)return false;
  if(start&&preMatch&&!samePreMatch(preMatch,{opponent:match.opponent,...(preMatch.scheduledId&&scheduled?{scheduledId:scheduled.id}:{})}))throw Error('Проверьте выбранный матч в расписании.');
  if(d.activeId&&d.match||['live','break'].includes(d.match?.status)){if(start)throw Error('Сначала завершите или отключите текущую трансляцию');return false;}
  if(d.preMatch?.expiresAt>Date.now()){
   const identity={opponent:match.opponent,...(scheduled?{scheduledId:scheduled.id}:{})};
   if(!start)return false; // preparation is not a scoring broadcast
   if(!samePreMatch(d.preMatch,identity)||preMatch&&!samePreMatch(preMatch,identity))throw Error('Подготовлен другой матч. Сначала отмените его подготовку.');
  }
  if(!start&&(!d.settings.auto||!scheduled))return false;
 }
 if(e.identityPilot?.epoch===e.epoch)e.identityPilot.detail=discard?null:match;
 if(discard){d.match=null;d.activeId=null;}
 else {
  const scheduledId=continuing&&d.match?d.match.scheduledId:scheduled?.id;
  const next=projectProductionMatch(e,match,scheduledId);
  if(scheduled?.logos)next.logos={ours:next.logos?.ours||scheduled.logos.ours,theirs:next.logos?.theirs||scheduled.logos.theirs};
  d.match=next;d.activeId=match.id;d.preMatch=null; // single conditional PUT with live score
  if(finish){if(d.match.status!=='finished')throw Error('Матч ещё не завершён');const completed=archiveMatch(d.match);if(d.settings.permanent)d.archivePending=queueArchiveResult(d.archivePending,completed);d.archive=sortedArchive([completed,...d.archive.filter(x=>x.id!==d.match.id)]);d.schedule=d.schedule.filter(x=>x.id!==scheduledId);d.activeId=null;}
 }
 save(e);enqueue(e);return true;
}
export async function inspectPortal(id,local=null){
 const e=entry(id),client=e.publisher,epoch=e.epoch;if(!client)throw Error('Сначала подключите Firebase');
 const version=await client.readVersion();if(e.publisher!==client||e.epoch!==epoch)throw Error('Подключение изменилось. Повторите проверку.');
 const remote=readPortal(version.data),m=remote?.match;let matches=null;if(local&&m&&['live','break'].includes(m.status)){try{checkHandoffMatch(local,m);matches=true;}catch{matches=false;}}
 return {exists:!!remote,updatedAt:remote?.updatedAt??null,match:m?{opponent:m.opponent,status:m.status,set:m.set,score:{...m.score},events:m.events.length,players:m.stats.length}:null,matches,contentEqual:samePortalContent(version.data,e.data.pendingDelete||!e.data.enabled?null:snapshot(e)),paused:isPaused(e),conflict:e.conflict,pending:e.running||e.dirty||!!e.data.pendingWrite};
}
export function retryPortal(id){const e=entry(id);ensurePublishingAllowed(e);if(e.conflict)throw Error('Сначала разрешите конфликт публикации');if(!e.publisher)throw Error('Сначала подключите Firebase');if(e.running)return false;if(!e.dirty&&!e.data.pendingWrite&&!e.data.pendingDelete)return false;e.accessDenied=false;enqueue(e);return true;}
export function heartbeatPortal(id,matchId){const e=entry(id);if(!isPaused(e)&&!e.conflict&&e.data.enabled&&e.data.activeId===matchId&&e.data.match&&['live','break'].includes(e.data.match.status)){enqueue(e);return true;}return false;}
export function setPublicTeamName(id,team){const e=entry(id);ensurePublishingAllowed(e);const name=String(team).trim().slice(0,100);if(!name)throw Error('Укажите публичное название');e.data.team=name;save(e);if(e.data.enabled)enqueue(e);else notify(e);}
export function stopPortalMatch(id){const e=entry(id);ensurePublishingAllowed(e);e.data.activeId=null;e.data.match=null;e.data.settings.auto=false;save(e);if(e.data.enabled)enqueue(e);else notify(e);}

export async function publishSavedResult(id,match,{fixtureId=null}={}){
 const e=entry(id),d=e.data;ensurePublishingAllowed(e);if(!d.enabled)throw Error('Сначала опубликуйте страницу команды');
 if(match.teamId!==id)throw Error('Матч относится к другой команде');
 const result=await savedResult(match);
 ensurePublishingAllowed(e);if(!d.enabled||d.pendingDelete)throw Error('Публикация выключена');
 if(d.match?.id===result.id&&['live','break'].includes(d.match.status))throw Error('Сначала завершите текущую трансляцию');
 if(fixtureId&&!resultFixtures(d.schedule,match,['live','break'].includes(d.match?.status)?d.match?.scheduledId:null).some(x=>x.id===fixtureId))throw Error('Выбранная встреча недоступна или уже идёт');
 const next=sortedArchive([result,...d.archive.filter(x=>x.id!==result.id)]);
 if(!next.some(x=>x.id===result.id))throw Error('В публичном архиве доступны только 20 последних матчей');
 if(d.settings.permanent)d.archivePending=queueArchiveResult(d.archivePending,result);d.archive=next;if(fixtureId){d.schedule=d.schedule.filter(x=>x.id!==fixtureId);if(d.preMatch?.scheduledId===fixtureId)d.preMatch=null;}
 save(e);enqueue(e);return result;
}
export function unpublishResult(id,resultId){
 const e=entry(id),d=e.data;ensurePublishingAllowed(e);
 if(e.archiveSending)throw Error('Завершите отправку архива');if(!d.enabled)throw Error('Сначала включите публикацию страницы');
 if(d.match?.id===resultId&&['live','break'].includes(d.match.status))throw Error('Нельзя убрать текущую трансляцию');
 if(!d.archive.some(x=>x.id===resultId)&&d.match?.id!==resultId)throw Error('Результат уже отсутствует');
 d.archivePending=d.archivePending.filter(x=>x.id!==resultId);d.archive=d.archive.filter(x=>x.id!==resultId);
 if(d.match?.id===resultId&&d.match.status==='finished')d.match=null;
 save(e);enqueue(e);
}

function archiveSession(id){
 const e=entry(id),d=e.data;ensurePublishingAllowed(e);if(!e.session||!d.enabled||d.pendingDelete||e.conflict||e.dirty||e.running)throw Error('Сначала завершите синхронизацию публичной страницы');
 const session=e.session,epoch=e.epoch,target=archiveTarget(portalAddress(d.origin,d.owner,d.slug));
 const stillAllowed=()=>{if(e.session!==session||e.epoch!==epoch||isPaused(e)||!d.enabled||d.pendingDelete||e.conflict||e.dirty||e.running)throw Error('Состояние публикации изменилось. Обновите список.');};
 return {session,target,portal:portalAddress(d.origin,d.owner,d.slug),stillAllowed};
}
async function resolvePublisherArchive(access,fetcher,write=false){
 const route=await resolveArchiveRoute(access.portal,{fetcher});access.stillAllowed();
 return write?requireWritableArchive(route):route;
}
export async function listExtendedArchive(id,{cursor=null,expectedRoute=null,fetcher=fetch}={}){
 const access=archiveSession(id),route=await resolvePublisherArchive(access,fetcher),reset=expectedRoute!==null&&expectedRoute!==route.key,page=await routedArchivePage(route,{cursor:reset?null:cursor,fetcher});access.stillAllowed();return {...page,routeKey:route.key,reset};
}
// Serialize every archive mutation in this tab, including the confirmation
// dialog and all awaits. ETag CAS remains the cross-device record guard.
async function withArchiveMutation(id,task){
 const e=entry(id);if(e.archiveSending)throw Error('Завершите текущую операцию архива');
 e.archiveSending=true;notify(e);
 try{return await task();}finally{e.archiveSending=false;notify(e);}
}
export async function canLinkArchiveTournament(id,{fetcher=fetch}={}){
 const access=archiveSession(id),supported=await supportsArchiveTournamentLinks(access.portal,fetcher);
 access.stillAllowed();return supported;
}
export async function changeArchiveTournament(id,result,{choose,confirm,fetcher=fetch}={}){
 return withArchiveMutation(id,async()=>{
  const access=archiveSession(id),route=await resolvePublisherArchive(access,fetcher,true);
  const score=await routedArchiveVersion(route,result,fetcher);access.stillAllowed();
  if(!score.value||!equalArchiveResult(score.value,result))throw Error('Результат изменился. Обновите список архива.');
  const token=await access.session.getToken();access.stillAllowed();
  const version=await readArchiveTournamentVersion(access.portal,result.id,{token,fetcher});access.stillAllowed();
  if(!version)throw Error('Связи с турниром пока не настроены на сервере');
  const choice=await choose?.(version.value);access.stillAllowed();
  if(choice===undefined||choice===null&&!version.value)return false;
  const planned=choice===null?null:archiveTournamentLink(result,choice,{confirmed:true});
  if(!await confirm?.(planned,version.value))return false;
  access.stillAllowed();
  const latestRoute=await resolvePublisherArchive(access,fetcher,true);
  if(latestRoute.key!==route.key)throw Error('Маршрут архива изменился. Обновите список.');
  const latest=await routedArchiveVersion(latestRoute,result,fetcher);access.stillAllowed();
  if(!latest.value||latest.etag!==score.etag||!equalArchiveResult(latest.value,result))throw Error('Результат изменился. Обновите список архива.');
  const currentToken=await access.session.getToken();access.stillAllowed();
  const guardedFetch=(url,options)=>{access.stillAllowed();return fetcher(url,options);};
  await saveArchiveTournamentLink(access.portal,result,planned?.tournament??null,{expected:version,confirmed:true,token:currentToken,fetcher:guardedFetch});
  access.stillAllowed();return true;
 });
}
export async function publishExtendedResult(id,result,options={}){
 return withArchiveMutation(id,()=>publishExtendedResultCore(id,result,options));
}
async function publishExtendedResultCore(id,result,{confirm,fetcher=fetch}={}){
 const access=archiveSession(id),route=await resolvePublisherArchive(access,fetcher,true),k=archiveKey(result),version=await routedArchiveVersion(route,result,fetcher);
 access.stillAllowed();const existing=await routedArchiveFind(route,result,fetcher);access.stillAllowed();if(existing&&existing.archiveKey!==k)throw Error('Этот результат уже сохранён под другой датой. Проверьте архив.');if(!await confirm?.(version.value))return false;access.stillAllowed();
 const token=await access.session.getToken();access.stillAllowed();await routedArchiveWrite(route,result,result,token,version.etag,fetcher);return true;
}
export async function removeExtendedResult(id,result,options={}){
 return withArchiveMutation(id,()=>removeExtendedResultCore(id,result,options));
}
async function removeExtendedResultCore(id,result,{confirm,fetcher=fetch}={}){
 const access=archiveSession(id),route=await resolvePublisherArchive(access,fetcher,true),version=await routedArchiveVersion(route,result,fetcher);
 access.stillAllowed();if(!version.value)return false;
 if(!equalArchiveResult(version.value,result))throw Error('Запись изменилась. Обновите список перед удалением.');
 if(!await confirm?.(version.value))return false;access.stillAllowed();
 const token=await access.session.getToken();access.stillAllowed();await routedArchiveWrite(route,result,null,token,version.etag,fetcher);access.stillAllowed();const e=entry(id);e.data.archivePending=e.data.archivePending.filter(x=>x.id!==result.id);save(e);notify(e);return true;
}
/** Copy only already-confirmed public score projections; never replace existing records. */
export async function migrateExtendedArchive(id,options={}){
 return withArchiveMutation(id,()=>migrateExtendedArchiveCore(id,options));
}
async function migrateExtendedArchiveCore(id,{confirm,fetcher=fetch}={}){
 const access=archiveSession(id),rows=clone(entry(id).data.archive);
 if(!await confirm?.(rows.length))return {cancelled:true,copied:0,existing:0,conflicts:0,failed:0};
 const route=await resolvePublisherArchive(access,fetcher,true);
 const report={cancelled:false,copied:0,existing:0,conflicts:0,failed:0};
 for(const row of rows){access.stillAllowed();try{
  const version=await routedArchiveVersion(route,row,fetcher);access.stillAllowed();
  if(version.value){if(equalArchiveResult(version.value,row))report.existing++;else report.conflicts++;continue;}
   const existing=await routedArchiveFind(route,row,fetcher);access.stillAllowed();if(existing){report.conflicts++;continue;}
  const token=await access.session.getToken();access.stillAllowed();
  await routedArchiveWrite(route,row,row,token,version.etag,fetcher);report.copied++;
 }catch(e){access.stillAllowed();if(e.status===412)report.conflicts++;else report.failed++;}}
 return report;
}


export async function playerRosterPublicationMode(id,fetcher=globalThis.fetch){
 const d=entry(id).data;
 if(d.origin!==primaryPortal.origin||d.owner!==primaryPortal.owner||d.slug!==primaryPortal.slug)return 'unavailable';
 return rosterAvailability(fetcher,playerPublicationOrigin);
}
export async function publishedPlayerPermissionAvailable(id,fetcher=globalThis.fetch){
 return await playerRosterPublicationMode(id,fetcher)==='ready';
}
export async function sendPlayerPermission(id,body,fetcher=globalThis.fetch){
 const e=entry(id),d=e.data,session=e.session,epoch=e.epoch;
 const guard=()=>{
  if(!session||session.uid!==primaryPortal.owner||e.session!==session||e.epoch!==epoch||
    d.origin!==primaryPortal.origin||d.slug!==primaryPortal.slug||d.owner!==primaryPortal.owner||body.teamId!==id||
    (body.allowed===true||['refresh','roster-version','roster-sync','bind-team'].includes(body.action))&&(d.pendingDelete||!d.enabled||isPaused(e)))throw Error('Подключите аккаунт владельца основной страницы.');
 };
 guard();
 const token=await session.getToken();guard();
 const setup=body.action==='bind-team';
 const answer=await fetcher(playerPublicationOrigin+'/api/player-publication/'+(setup?'setup':'coach'),{method:'POST',
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',credentials:'omit',
  redirect:'error',signal:AbortSignal.timeout(10000),body:JSON.stringify(setup?{teamId:id,confirmed:body.confirmed}:body)});
 guard();
 if(setup&&answer.status===409)throw Error('К сайту уже привязана другая команда.');
 if(answer.status===428)throw Error('Сначала синхронизируй номера в разделе «Состав команды».');
 if(answer.status===409)throw Error('Состояние уже изменилось. Откройте карточку заново.');
 if(!answer.ok)throw Error('Сервер не подтвердил разрешение.');
 const result=await answer.json();
 guard();
 if(setup){
  if(result?.bound!==true)throw Error('Сервер не подтвердил привязку команды.');
  return {bound:true};
 }
 if(body.action==='roster-version'||body.action==='roster-sync'){
  if(!Number.isSafeInteger(result?.version)||result.version<0)throw Error('Не удалось проверить версию состава.');
  return {version:result.version};
 }
 if(typeof result?.allowed!=='boolean'||!Number.isSafeInteger(result.revision)||result.revision<0)throw Error('Не удалось проверить ответ сервера.');
 return {allowed:result.allowed,revision:result.revision,rosterVersion:result.rosterVersion};
}
/** Remove public identity before saving a move to archive or a local jersey change. */
export async function removePlayerBeforeRosterChange(id,playerId,disabled=()=>false){
 const d=entry(id).data;
 if(d.origin!==primaryPortal.origin||d.slug!==primaryPortal.slug||d.owner!==primaryPortal.owner)return;
 const mode=await playerRosterPublicationMode(id);
 if(mode==='setup')return; // No player data can have been published before first binding.
 if(mode!=='ready'){
  if(d.enabled)throw Error('Не удалось проверить публичную карточку. Номер или статус игрока не изменены.');
  return;
 }
 if(disabled())throw Error('Редактирование недоступно.');
 const {revision,rosterVersion}=await sendPlayerPermission(id,{action:'read',teamId:id,playerId});
 if(!Number.isSafeInteger(rosterVersion))throw Error('Сервер не подтвердил версию состава. Номер или статус игрока не изменены.');
 if(disabled())throw Error('Редактирование недоступно.');
 await sendPlayerPermission(id,{action:'roster-remove',teamId:id,playerId,expected:revision,rosterExpected:rosterVersion});
}
function mediaAccess(id,fetcher,{requirePublished=false}={}){
 const e=entry(id),d=e.data;ensurePublishingAllowed(e);
 const session=e.session,epoch=e.epoch,enabled=d.enabled;
 const stillAllowed=()=>{
  if(!session||e.session!==session||e.epoch!==epoch||isPaused(e)||d.enabled!==enabled||requirePublished&&!d.enabled||d.pendingDelete||e.conflict||e.dirty||e.running)throw Error('Сначала завершите синхронизацию публичной страницы и проверьте подключение');
 };
 stillAllowed();
 return {target:mediaTarget(portalAddress(d.origin,d.owner,d.slug)),getToken:async()=>{stillAllowed();const token=await session.getToken();stillAllowed();return token;},fetcher:async(url,options)=>{stillAllowed();const response=await fetcher(url,options);stillAllowed();return response;}};
}
export async function loadMediaVersion(id,fetcher=fetch){
 return withArchiveMutation(id,async()=>{const a=mediaAccess(id,fetcher);return readMediaVersion(a.target,a.fetcher,await a.getToken());});
}
export async function publishMediaVersion(id,value,etag,fetcher=fetch){
 return withArchiveMutation(id,async()=>{const a=mediaAccess(id,fetcher,{requirePublished:true});return writePublicMedia(a.target,mediaProjection(value),await a.getToken(),etag,a.fetcher);});
}
export async function purgeMediaVersion(id,etag,{confirmed=false,fetcher=fetch}={}){
 if(confirmed!==true)throw Error('Требуется подтверждение удаления медиацентра');
 return withArchiveMutation(id,async()=>{const a=mediaAccess(id,fetcher);return removePublicMedia(a.target,await a.getToken(),etag,a.fetcher);});
}


/** Pending records are created only by explicit opt-in on already public results.
 * Retry is manual; conflicts never overwrite and remain queued. */
export function discardPendingArchive(id,resultId){
 const e=entry(id);ensurePublishingAllowed(e);if(e.archiveSending)throw Error('Завершите отправку архива');
 const before=e.data.archivePending;e.data.archivePending=before.filter(x=>x.id!==resultId);
 if(!save(e)){e.data.archivePending=before;throw Error('Не удалось сохранить очередь');}notify(e);
}
export async function sendPendingArchive(id,options={}){
 return withArchiveMutation(id,()=>sendPendingArchiveCore(id,options));
}
async function sendPendingArchiveCore(id,{confirm,fetcher=fetch}={}){
 const e=entry(id),access=archiveSession(id),rows=clone(e.data.archivePending);
 if(!rows.length)return {copied:0,existing:0,conflicts:0,failed:0};
 const report={copied:0,existing:0,conflicts:0,failed:0};
 {
  if(!await confirm?.(rows.length))return {...report,cancelled:true};
  access.stillAllowed();const route=await resolvePublisherArchive(access,fetcher,true);
  for(const row of rows){
   try{
    access.stillAllowed();
    if(!e.data.archivePending.some(x=>equalArchiveResult(x,row)))continue;
    const version=await routedArchiveVersion(route,row,fetcher);access.stillAllowed();
    if(version.value&&!equalArchiveResult(version.value,row)){report.conflicts++;continue;}
    if(!version.value){
     const existing=await routedArchiveFind(route,row,fetcher);access.stillAllowed();if(existing){report.conflicts++;continue;}
     const token=await access.session.getToken();access.stillAllowed();
     if(!e.data.archivePending.some(x=>equalArchiveResult(x,row)))continue;
     await routedArchiveWrite(route,row,row,token,version.etag,fetcher);report.copied++;
    }else report.existing++;
    access.stillAllowed();
    const before=e.data.archivePending;e.data.archivePending=before.filter(x=>!equalArchiveResult(x,row));
    if(!save(e)){e.data.archivePending=before;throw Error('Не удалось сохранить подтверждение очереди');}
   }catch(error){if(error.status===412)report.conflicts++;else report.failed++;}
  }
  return report;
 }
}

/** Device-local operator operations share the same mutation lock as publishing. */
function migrationAccess(id,fetcher){
 const a=archiveSession(id);
 return {portal:a.portal,opts:{fetcher:async(url,options)=>{a.stillAllowed();const result=await fetcher(url,options);a.stillAllowed();return result;},getToken:async()=>{a.stillAllowed();const token=await a.session.getToken();a.stillAllowed();return token;}}};
}
export function archiveMigrationOperation(id,operation,{expected,backup,confirmed=false,fetcher=fetch}={}){
 return withArchiveMutation(id,async()=>{
  const {portal,opts}=migrationAccess(id,fetcher);
  if(operation==='inspect')return inspectArchiveV3Control(portal,opts);
  if(operation==='backup')return capturePublicMigrationBundle(portal,opts);
  if(operation==='verify')return preparePublicMigrationBundle(portal,backup,opts);
  if(operation==='copy')return copyPublicMigrationBundle(portal,backup,{...opts,confirmed});
  if(operation==='activate')return activatePublicMigrationBundle(portal,backup,{...opts,expected,confirmed});
  if(['freeze','thaw'].includes(operation))return transitionArchiveV3(portal,operation,{...opts,expected,confirmed});
  throw Error('Неизвестная операция миграции');
 });
}

if(typeof window!=='undefined')window.addEventListener('teachapp:account-changed',()=>{
 for(const e of states.values())if(e.session?.accountLinked&&!e.session.isActive()){
  e.epoch++;e.session.close();e.session=null;e.publisher=null;if(e.timer)clearTimeout(e.timer);e.timer=null;
  status(e,'Вход TeachApp ID закрыт · отправка приостановлена');
 }
});
