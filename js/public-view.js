let livePublishedRoster=null,rosterModule=null,rosterLoading=false,rosterUnavailable=false;
function loadPublishedSquad(){
 if(rosterLoading||rosterModule||rosterUnavailable)return;
 rosterLoading=true;
 void import('./player-publication-client.js').then(module=>{rosterModule=module;},()=>{rosterUnavailable=true;}).finally(()=>{
  rosterLoading=false;
  if((tab==='teams'||tab==='players'||tab==='about')&&data)draw();
 });
}
import {spectatorAwards,spectatorMatchNav,spectatorOverview,spectatorTeam,spectatorPlayerList,spectatorPlayerBreakdown} from './public-spectator.js';
import {audienceIntervalMs,audienceOrigin,createAudienceClient} from './public-audience.js';
import {archiveTournamentLimit,fetchArchiveTournamentLinks,supportsArchiveTournamentLinks,tournamentArchiveView} from './public-archive-tournaments.js';
import {homeEdition, dressHomeHero, editionNews, homeMoment} from './public-matchday.js';
import {coachingStaffTarget,fetchPublicCoachingStaff,mediaTarget,fetchPublicMedia,mediaProjection,newsTypes} from './public-media.js';
import {resolveArchiveRoute,routedArchivePage,routedArchiveRecord,resultLink,fixtureCalendar,teamCalendar,archiveSeasons,archiveSeason,archiveSeasonBounds,filterArchiveSeason,searchArchive,mergeLoadedArchive,publicResultCard,archiveMatchSummary,opponentHistory,seasonRecords,seasonRecordMinMatches} from './public-archive.js';
import {animateOnce,scoreChanges,enterGroup,normalizeMotion,motionModes,motionAllowed} from './motion.js';
import {viewerTarget,viewerPageLink,fixtureLink,fixtureState,localDay,scheduleSections,readPortal,portalState,countdown,preparationTiming,fanResults,resultOutcome,resultSummary,publicMatchMoments,viewerFreshness,publicStatMetrics,publicStatRows,liveCommentary,liveFeedback,createLiveFeedbackGate,rallyHighlight,readRehearsalPortal,localRehearsalSnapshot,publicTimeoutRemaining} from './public-portal.js';
import {rallyCommentaryVariant,timeoutCommentary} from './live-commentary-lines.js';
import {reasons,boardPalette,rehearsalStorageKey,rehearsalLab} from './match-protocol.js';
import {playoffOutlook,tournamentView,clubTournamentGroups,tournamentCrossTable,tournamentScenarioSource,tournamentScenario,tournamentPointAwards,filterNews,fanReactions,isSweepWin,reactionMatch,publishedMvpCandidates,readFanChoice,saveFanChoice,fixturePoster,fanPollConfig,requestFanPoll,fanNoticeEvents,fanNoticeReminder,fanNewsNotices,rememberFanNotice} from './public-fan.js';
import {predictionHost,publicPredictionPanel} from './public-prediction.js';
import {createLocalFanCard,localFanCardPanel} from './public-fan-card.js';
let analyticsModule=null,analyticsImport=null,analyticsError=false;
function matchAnalytics(match,options){
 if(!match)return null;
 if(analyticsModule)return analyticsModule.publicMatchAnalyticsPanel(match,teamName(),options);
 if(!analyticsImport&&!analyticsError){
  analyticsImport=import('./public-match-analytics.js').then(module=>{analyticsModule=module;},()=>{analyticsError=true;}).finally(()=>{if(data&&root.isConnected&&root.ownerDocument===globalThis.document)draw();});
 }
 const status=p(analyticsError?'Графики сейчас недоступны. Остальные данные матча сохранены.':'Загружаем графики…','notice');
 status.setAttribute('role','status');return status;
}
import {publicMomentum,publicMomentumPanel,publicBeginnerPanel,createPublicLiveVoice} from './public-live-insight.js';
import {readPublicCourt} from './public-court-data.js';
import {createMatchScoreboard} from './public-match-scoreboard.js';
import {readViewerSummary,writeViewerSummary,clearViewerSummary,summaryLifetime,viewerSummaryKey,viewerNoticeKinds,readViewerNotices,writeViewerNotices,noticeKind,mountViewerInstall} from './public-viewer-pwa.js';
const lab=rehearsalLab();
// The release and isolated browser acceptance both use this exact viewer
// lifecycle. This is read-only and stays disabled without working media.
let v7Session=null,v7Host=null,v7Pending=null,v7Latest=null,v7Unavailable=false;
function stopV7({dispose=false}={}){
 v7Latest=null;
 if(dispose){v7Session?.dispose();v7Session=null;v7Host=null;}
 else v7Session?.stop();
}
function updateV7(match,team,{fresh,incremental}){
 const canonical=primaryPage&&!testId&&location.origin===audienceOrigin;
 const rehearsal=!!(testId&&deviceTest&&(!lab||lab.releaseFxV7));
 const host=liveCourt?.node;
 if((!canonical&&!rehearsal)||!fresh||(!match?.courtMotion&&!(v7Session&&match?.status==='finished'))||!host?.isConnected||document.hidden||
    tab!=='overview'||!motionAllowed()||document.documentElement.dataset.motion!=='full'){
  stopV7({dispose:!host?.isConnected});return [];
 }
 v7Latest={host,match,team,fresh,incremental};
 if(v7Session&&v7Host===host)return v7Session.accept(match,team,{fresh,incremental});
 if(v7Unavailable||v7Pending)return [];
 if(v7Session){v7Session.dispose();v7Session=null;v7Host=null;}
 v7Pending=import('./volley26-fx-v7/session.js').then(m=>m.connectV7(host)).then(session=>{
  if(!session){v7Unavailable=true;return;}
  if(v7Latest?.host!==host||!host.isConnected){session.dispose();return;}
  v7Session=session;v7Host=host;
  // Do not play any events received while the module/assets were loading.
  const last=v7Latest;session.accept(last.match,last.team,{fresh:last.fresh,incremental:false});
 }).catch(()=>{v7Unavailable=true;}).finally(()=>{v7Pending=null;});
 return [];
}
const root=document.getElementById('portal'),connection=document.getElementById('connection'),nav=document.getElementById('portal-nav');
const el=(tag,cls,text,...children)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);n.append(...children.filter(Boolean));return n;};
const scoreboard=createMatchScoreboard({document,window});
const liveVoice=createPublicLiveVoice({document,window});
const clubCrest=new URL('../icons/fan-crest.svg',import.meta.url).href;
const genericCrest=new URL('../icons/fan-brand.svg',import.meta.url).href;
const flameWatch=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
 for(const entry of entries)entry.target.toggleAttribute('data-on-stage',entry.isIntersecting);
}):null;
function watchFlames(){
 if(!flameWatch)return;
 flameWatch.disconnect();
 for(const node of root.querySelectorAll('.arena-flames'))flameWatch.observe(node);
}
function arenaFlames(){
 const frame=el('span','arena-flames');frame.setAttribute('aria-hidden','true');
 const ns='http://www.w3.org/2000/svg';
 for(const shape of [
  'M0 104C15 61 39 88 47 50C60 66 66 67 72 57C79 43 78 28 93 9C89 42 110 40 112 62C126 57 130 45 131 27C147 43 143 67 156 72C165 78 177 66 187 44C186 74 203 71 224 104Z',
  'M0 104C18 67 42 93 56 63C66 83 83 75 84 54C86 42 101 49 103 25C114 40 110 64 125 71C139 87 154 65 159 56C168 70 169 89 190 84C208 77 218 91 224 104Z',
  'M0 104C20 87 28 96 48 78C53 88 70 94 82 75C84 71 87 64 88 51C104 58 100 72 115 82C124 91 135 77 142 69C147 94 174 94 190 86C206 81 212 95 224 104Z'
 ]){
  const flame=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  flame.setAttribute('viewBox','0 0 224 104');flame.setAttribute('preserveAspectRatio','none');
  path.setAttribute('d',shape);flame.append(path);frame.append(flame);
 }
 for(let i=0;i<5;i++){const ember=el('i');ember.style.setProperty('--ember-left',(12+i*18)+'%');ember.style.setProperty('--ember-delay',(-i*.86)+'s');frame.append(ember);}
 return frame;
}
function arenaReactionIcon(value){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 const d={
  cheer:'M4 13l4-1 1-8c.2-1.6 2.4-1.25 2.4.3L11 9h4.5a3 3 0 0 1 3 3.6l-1 5a4 4 0 0 1-4 3.4H8l-4-2v-6Zm4-1v9M18 5l2-2m-.3 5.5 2.7-.7',
  fire:'M12 2c2 5 6 6 7 11 1 4-2 8-7 8-4 0-7-3-7-7 0-3 2-5 4-7 0 3 1 4 2 4 2-3 1-5 1-9Zm0 10c-1 2-3 4-2 6a2.2 2.2 0 0 0 4 0c1-2-1-4-2-6Z',
  heart:'M12 21 3.7 12.5a5 5 0 0 1 7-7.1L12 6.7l1.3-1.3a5 5 0 0 1 7 7.1L12 21Z'
 };svg.setAttribute('viewBox','0 0 24 24');path.setAttribute('d',d[value]);svg.append(path);return svg;
}
function reactionBurst(button,value){
 if(!motionAllowed()||document.documentElement.dataset.motion!=='full'||document.hidden)return;
 button.parentElement?.querySelector('.arena-reaction-burst')?.remove();
 const fx=el('span','arena-reaction-burst');fx.setAttribute('aria-hidden','true');
 const symbol={cheer:'✦',fire:'◆',heart:'♥'}[value];
 for(let i=0;i<7;i++){
  const bit=el('i','',symbol),angle=(i*360/7-90)*Math.PI/180,r=25+(i%3)*10;
  bit.style.setProperty('--bx',Math.round(Math.cos(angle)*r)+'px');bit.style.setProperty('--by',Math.round(Math.sin(angle)*r)+'px');
  bit.style.setProperty('--bd',(i%3)*36+'ms');fx.append(bit);
 }
 button.append(fx);setTimeout(()=>fx.remove(),820);
}

const p=(t,c='muted')=>el('p',c,t),card=(...children)=>el('section','card',null,...children);
const format=(t,options)=>new Intl.DateTimeFormat('ru-RU',options).format(t);
const date=t=>format(t,{dateStyle:'long',timeStyle:'short'})+' · местное время';
const head=(title,detail='')=>el('div','section-head',null,el('h2','',title),detail?el('small','',detail):null);
let summary=null,summaryAllowed=false,viewerStorage=null,localFanCard=null;
try{viewerStorage=window.localStorage;}catch{}
let liveCourt=null,mountPublicMatchCourt=null,courtImport=null;
// Viewer identities are never stored in the score projection, local storage
// or a service-worker cache. The existing workspace capability is opt-in.
let identityClient=null,identityLoad=null,identityLease=null,identityView=null,identityAllowed=false;
let identityProbeAt=0,identityReadAt=0,identityLastRequestAt=0,identityRequest=null,identityTimer=null,identityTarget=null,identitySignal='';
function patchIdentityRoster(match){
 const list=root.querySelector('.v4-compact-rosters');
 if(list&&match){
  const next=compactLineupRoster(match);if(next)list.replaceWith(next);else list.remove();
 }
}
function clearIdentityDisplay(){
 const oldTarget=identityTarget,hadView=Boolean(identityView);
 identityTarget=null;identitySignal='';identityLease?.clear();identityView=null;liveCourt?.setIdentities(null);
 if(hadView)patchIdentityRoster(oldTarget);
 clearTimeout(identityTimer);identityTimer=null;
}
function identityWanted(match,fresh){
 return Boolean(primaryPage&&!testId&&clubViewerOrigin()&&fresh&&!document.hidden&&
  tab==='overview'&&/^match_\d{10,16}$/.test(match?.id??'')&&(match.court||match.spotlight?.kind==='mvp'));
}
function updateMatchIdentity(match,fresh){
 if(!identityWanted(match,fresh)){clearIdentityDisplay();return;}
 identityTarget=match;
 const nextSignal=JSON.stringify([match.id,match.status,match.set,match.score,match.courtMotion?.revision,match.spotlight]);
 if(nextSignal!==identitySignal){identitySignal=nextSignal;identityReadAt=Math.min(identityReadAt,identityLastRequestAt+850);}
 if(!identityClient){
  if(!identityLoad)identityLoad=import('./player-publication-client.js').then(module=>{
   identityClient=module;
   identityLease=module.createMatchIdentityLease({read:m=>module.readMatchIdentityView(m,{primary:true,fresh:true,origin:lab?.club===true?audienceOrigin:location.origin}),onChange:next=>{identityView=next;}});
   if(identityTarget)tickMatchIdentity();
  }).catch(()=>{});
  return;
 }
 identityView=identityLease.select(match,identityAllowed);
 liveCourt?.setIdentities(identityView);
 if(!identityTimer)identityTimer=setTimeout(tickMatchIdentity,0);
}
function tickMatchIdentity(){
 clearTimeout(identityTimer);identityTimer=null;
 const match=identityTarget;
 if(!match||!identityClient||!identityLease||!identityWanted(match,viewerFreshness(data,{connected,awaitingSnapshot}).fresh)){clearIdentityDisplay();return;}
 const now=Date.now(),before=identityView;
 identityView=identityLease.select(match,identityAllowed);
 liveCourt?.setIdentities(identityView);
 if(before&&!identityView)patchIdentityRoster(match);
 if(before?.mvp&&!identityView?.mvp)queueMicrotask(()=>{if(data&&root.isConnected)draw();});
 if(!identityRequest&&(identityAllowed?now>=identityReadAt:now>=identityProbeAt)){
  if(identityAllowed){
   identityLastRequestAt=now;identityReadAt=now+2900;
   identityRequest=identityLease.refresh(match,true).then(()=>{
    const target=identityTarget;
    if(!identityWanted(target,viewerFreshness(data,{connected,awaitingSnapshot}).fresh))return;
    // A heartbeat can replace the match object without changing its frame.
    identityView=identityLease.select(target,identityAllowed);
    liveCourt?.setIdentities(identityView);
    if(JSON.stringify([before?.onCourt,before?.starting])!==JSON.stringify([identityView?.onCourt,identityView?.starting]))patchIdentityRoster(target);
    if(target.status==='finished'&&JSON.stringify(before?.mvp??null)!==JSON.stringify(identityView?.mvp??null))draw();
   }).finally(()=>{identityRequest=null;});
  }else{
   identityProbeAt=now+60_000;
   identityRequest=identityClient.matchIdentityCapability().then(supported=>{identityAllowed=supported;}).finally(()=>{identityRequest=null;});
  }
 }
 if(identityTarget&&!identityTimer)identityTimer=setTimeout(tickMatchIdentity,identityAllowed?550:1200);
}
function loadMatchCourt(){
 if(courtImport)return;
 courtImport=import('./public-match-court.js').then(module=>{
  liveCourt=module.createLiveCourt(document);mountPublicMatchCourt=module.mountPublicMatchCourt;
  if(data&&root.isConnected&&root.ownerDocument===globalThis.document)draw();
 },()=>{ /* Score and archived results remain available without this enhancement. */ });
}
if(new URLSearchParams(location.search).has('match'))loadMatchCourt();
let data=null,connected=false,awaitingSnapshot=true,received=false,problem='',invalidLink=false,lastMode='',lastStale=false,tab='overview',lastMatchId=null,lastPaintedMatch=null,lastPaintedTab=null;
let paintedDay='',liveHeroMemo=null;
const seenSpotlights=new Set(),advanceFeedback=createLiveFeedbackGate();
let resultFilter='all',resultQuery='',resultLimit=40,primaryPage=false,lastStreakKey='',archiveRowsExtra=[],archiveCursor=null,archiveLoaded=false,archiveBusy=false,archiveMessage='',archiveAddress='',archiveRoute=null,directResult=null,directBusy=false,seasonFilter='all',archiveEpoch=0,archiveScope='all',archivePageEpoch=0,directError='',opponentFilter='';
let archiveTournamentSupported=null,tournamentLinks=null,tournamentFilter='',tournamentCheck=null,tournamentLoading=false,tournamentGeneration=0,tournamentExpiry=null,tournamentStatusMessage='';
let testId=null,deviceTest=false;
let mediaAddress='',media=null,mediaBusy=false,mediaError='',mediaEpoch=0,mediaLastRead=0,reconnectViewer=null;
let coachingAddress='',coachingRows=[],coachingRequest=null,coachingReadStamp=0,coachingExpiry=0,coachingEpoch=-1;
let aboutPublishedRoster=null,matchSeasonFilter='all',matchCompetitionFilter='',clubTournamentGroup=null;
let scheduleFilter='all',tournamentStatus='all',tournamentTeam='',tournamentGroup='all',newsType='all',newsQuery='';
const playerSelections=new Map(),seenPublicNews=new Set();
let spectatorPlayer=null;
const mediaVisible=()=>tab==='news'||tab==='tournaments';
const statSort={ours:'points',theirs:'points'};
const tabs=[['overview','Главная'],['matches','Матчи'],['tournaments','Турниры'],['teams','Команды'],['players','Игроки']];
const clubTabs=[['overview','Главная'],['matches','Матчи'],['teams','Команда'],['tournaments','Турнир'],['news','Медиа'],['about','О команде']];
const matchesTabs=['matches','schedule','results'];
const redesign=()=>primaryPage&&!testId;
const compactClubLayout=window.matchMedia?.('(max-width: 1329px)');
compactClubLayout?.addEventListener?.('change',()=>{if(redesign()&&data&&tab==='overview')draw();});
const activeTabs=()=>redesign()?clubTabs:tabs;
const redesignLabels={
 matches:['Матчи','Календарь, прямой счёт и результаты команды'],
 teams:['Состав команды','Женская волейбольная команда гимназии №26'],
 tournaments:['Турнир','Группы, таблица и результаты встреч'],
 news:['Медиацентр команды','Новости и опубликованные материалы Volley26'],
 about:['О команде','Женская волейбольная команда гимназии №26 · Челябинск']
};
function v4BannerArt(banner,key){
 if(!['teams','tournaments','news','about'].includes(key))return;
 const mark=el('img','v26-v4-banner-crest');
 Object.assign(mark,{src:clubCrest,alt:'',width:108,height:136,decoding:'async'});
 const object=el('div','v26-v4-banner-object');
 const art=el('div','v26-v4-banner-art',null,object,key==='news'?null:mark);
 if(key==='news')object.append(mark);
 art.dataset.variant=key;art.setAttribute('aria-hidden','true');banner.append(art);
}
function redesignBanner(key,title,detail){
 const [label,caption]=redesignLabels[key]??[];
 const banner=el('header','v26-design-banner',null,el('div','v26-design-copy',null,
  p('VOLLEY26 · ЧЕЛЯБИНСК','v26-design-eyebrow'),el('h1','v26-display',title||label),p(detail||caption)));
 banner.dataset.art=key;v4BannerArt(banner,key);
 return banner;
}
const shortcutIcons={
 match:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM10 7v10l7-5-7-5Z',
 schedule:'M4 5h16v16H4zM4 9h16M8 3v4m8-4v4M8 13h2m4 0h2m-8 4h2m4 0h2',
 tournaments:'M3 20h18M5 17v-6h3v6m3 0V7h3v10m3 0V3h3v14',
 teams:'M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5 8v-2a5 5 0 0 1 10 0v2M5 8a2 2 0 1 0 0 4m14-4a2 2 0 1 1 0 4M2 19v-2a4 4 0 0 1 3-4m17 6v-2a4 4 0 0 0-3-4',
 news:'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6m-5-10h.1',
};
function shortcutIcon(key){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.65','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
 path.setAttribute('d',shortcutIcons[key]);svg.append(path);return svg;
}
function homeRedesign(state,live,latest){
 const banner=redesignBanner('home','Болей за своих','Женская волейбольная команда гимназии №26 · Челябинск');
 const title=banner.querySelector('h1');
 title.replaceChildren(el('span','','Болей'),' ',el('span','','за своих'));
 const game=live||state.next||latest;
 if(game){
  const upcoming=game===state.next;
  const visit=el('a','v26-design-cta',live?'В матч-центр':upcoming?'Матч-центр':'Итоги матча');
  visit.href=upcoming?fixtureLink(shareLink,game.id):resultLink(shareLink,game);
  const started=upcoming?game.startAt:game.startedAt;
  const label=format(started,{weekday:'short',day:'numeric',month:'long'})+' · '+format(started,{timeStyle:'short'});
  const mark=el('time','v26-design-game-time',label);
  mark.dateTime=new Date(started).toISOString();mark.title=date(started);
  const rivals=el('div','v26-design-rivals',null,
   el('div','',null,teamIcon(teamName(),clubCrest),el('strong','',teamName())),
   el('span','v26-design-vs','VS'),
   el('div','',null,teamIcon(game.opponent,game.logos?.theirs),el('strong','',game.opponent)));
  banner.append(el('section','v26-design-next',null,el('h2','',live?'Текущий матч':upcoming?'Следующий матч':'Последний матч'),
   rivals,el('div','v26-design-game-footer',null,mark,visit)));
 }
 const rail=el('nav','v26-design-shortcuts');
 rail.setAttribute('aria-label','Быстрые переходы');
 for(const [key,label,note] of [
  ['match','Матч-центр','LIVE и статистика'],['schedule','Расписание','Все матчи команды'],
  ['tournaments','Турнирная таблица','Места и очки'],['teams','Команда','Состав и статистика'],['news','Медиа','Жизнь Volley26']
 ]){
  const control=el('button','v26-design-shortcut',null,el('span','v26-design-shortcut-icon',null,shortcutIcon(key)),el('span','v26-shortcut-label',null,el('strong','',label),el('small','',note)));
  control.type='button';control.dataset.shortcut=key;
  control.onclick=()=>key==='match'?focusViewerSection(root.querySelector('#volley26-home-match')):openSpectatorTab(key,{focus:true});
  rail.append(control);
 }
 return [banner,rail];
}
function homeClubRail(hub){
 const group=hub.tournament?.find(item=>item.own);
 const next=hub.upcoming.filter(item=>item.startAt>=Date.now()).sort((a,b)=>a.startAt-b.startAt).slice(0,3);
 const standings=group?.rows.length?card(head('Турнирная таблица'),
  el('table','v26-standings',null,el('thead','',null,el('tr','',null,...['Место','Команда','Очки'].map(label=>{
   const th=el('th','',label);th.scope='col';return th;
  }))),el('tbody','',null,...group.rows.slice(0,8).map(row=>el('tr',row.own?'own-team':'',null,
   el('td','',row.place||'—'),el('td','',row.name),el('td','',row.points)))))):null;
 if(standings){
  const button=el('button','archive-link','Вся таблица');button.type='button';
  button.onclick=()=>hub.choose('tournaments');standings.append(button);
 }
 const schedule=next.length?card(head('Ближайшие матчи'),...next.map(item=>{
  const link=el('a','v26-rail-match',null,teamIcon(item.opponent,item.logos?.theirs),el('strong','',item.opponent),el('small','',format(item.startAt,{day:'numeric',month:'short'})+' · '+format(item.startAt,{timeStyle:'short'})));
  link.href=hub.fixtureHref(item.id);return link;
 })):null;
 if(!standings&&!schedule)return spectatorOverview(el,hub);
 return el('aside','v26-rail-content',null,standings,schedule);
}
function focusViewerSection(node){
 if(!node)return;
 node.tabIndex=-1;node.focus({preventScroll:true});node.scrollIntoView({block:'start'});
}

function openSpectatorTab(key,{focus=false}={}){
 if(!data)return;
 closeSupportNote();
 if(tab==='results'&&key!=='results')forgetTournamentLinks();
 tab=key;if(key!=='overview')liveVoice.stop();draw();if(mediaVisible()||redesign()&&['about','matches','schedule','teams'].includes(key)&&!media||key==='teams'&&!media)void loadMedia();
 if(key==='teams')void refreshCoachingStaff();
 if(focus){
  const next=matchesTabs.includes(key)?root.querySelector('[data-tab="'+key+'"]'):null;
  (next||root).focus({preventScroll:true});
 }
}
document.getElementById('fan-open-news')?.addEventListener('click',()=>openSpectatorTab('news',{focus:true}));
const compactNav=document.getElementById('volley26-menu');
const setCompactNav=open=>{
 if(!compactNav||!nav)return;
 compactNav.setAttribute('aria-expanded',String(open));
 nav.toggleAttribute('data-menu-open',open);
};
compactNav?.addEventListener('click',()=>setCompactNav(!nav.hasAttribute('data-menu-open')));
nav?.addEventListener('keydown',e=>{if(e.key==='Escape'&&nav.hasAttribute('data-menu-open')){setCompactNav(false);compactNav?.focus();}});
function renderNav(){
 if(!nav)return;nav.hidden=!data;if(compactNav)compactNav.hidden=!data||!redesign();if(!data){setCompactNav(false);return;}
 if(!nav.childElementCount)for(const [key,label] of activeTabs()){
  const b=el('button','',label);b.type='button';b.dataset.tab=key;b.setAttribute('aria-controls','portal');
  b.onclick=()=>{const compact=nav.hasAttribute('data-menu-open');setCompactNav(false);openSpectatorTab(key,{focus:compact});};nav.append(b);
 }
 for(const b of nav.children){
  const active=b.dataset.tab===tab||b.dataset.tab==='matches'&&matchesTabs.includes(tab)||redesign()&&b.dataset.tab==='teams'&&tab==='players';
  b.setAttribute('aria-pressed',String(active));if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
 }
}
function scoreNode(match,side){const n=el('strong','team-score',match.status==='finished'?match.setsWon[side]:match.score[side]);n.dataset.scoreSide=side;return n;}
function teamIcon(name,source){
 const parts=name.match(/[\p{L}\p{N}]+/gu)||[];
 const distinctive=parts.filter(word=>!['команда','гимназия','лицей','сош','школа'].includes(word.toLocaleLowerCase('ru')));
 const initials=(distinctive[0]&&/^\d+$/.test(distinctive[0])?distinctive[0].slice(0,3):(distinctive.length?distinctive:parts).slice(0,2).map(word=>Array.from(word)[0]).join('')).toLocaleUpperCase('ru')||'•';
 const icon=el('div','team-icon',initials);
 icon.setAttribute('aria-hidden','true');
 if(source===clubCrest)icon.classList.add('club-crest');
 if(source){const image=el('img');image.alt='';image.width=64;image.height=64;image.onerror=()=>{if(image.parentNode===icon)icon.textContent=initials;};icon.replaceChildren(image);image.src=source;}
 return icon;
}
function teams(team,opponent,match,logos=match?.logos,{fresh=true}={}){
 function item(name,side){
  const icon=teamIcon(name,side==='ours'&&primaryPage&&!testId?clubCrest:logos?.[side]);
  const liveServe=fresh&&match?.status==='live'&&publicTimeoutRemaining(match)===null;
  const serving=liveServe&&match.serve===side;
  const label=el('div','team-label',null,el('span','team-name',name),liveServe?p(serving?'Подача':'Приём','serve-mark'+(serving?' active':'')):null);
  const n=el('div','team '+side,null,icon,label,match?scoreNode(match,side):null);
  const color=boardPalette[match?.colors?.[side]];
  if(color)n.style.setProperty('--team-color',color.start);
  return n;
 }
 return el('div','teams',null,item(team,'ours'),el('span','vs',match?':':'VS'),item(opponent,'theirs'));
}
function sets(m){const item=(x,i,active=false)=>el('span',active?'current':'',null,el('small','',active?'Сейчас · '+i:'Партия '+i),el('strong','',x.ours+':'+x.theirs));return el('div','sets',null,...m.sets.map((x,i)=>item(x,i+1)),m.status==='live'?item(m.score,m.set,true):null);}
function statTable(rows,side,team,matchId=''){const a=publicStatRows(rows,side,statSort[side]);if(!a.length)return null;const sort=el('select','fan-stat-sort');sort.setAttribute('aria-label','Показатель игроков · '+team);for(const [k,label] of Object.entries(publicStatMetrics)){const option=el('option','',label);option.value=k;sort.append(option);}sort.value=statSort[side];const table=el('table','',null,el('thead','',null,el('tr','',null,...['№','Очки','Атаки*','Скидки','Эйсы','Блоки'].map(x=>el('th','',x)))),el('tbody'));const lead=p('','fan-stat-lead'),profile=el('section','fan-player-profile');
 function playerNumber(player){
  const button=el('button','archive-link',player.number);
  button.type='button';
  button.setAttribute('aria-label','Статистика игрока №'+player.number+' · '+team);
  button.onclick=()=>{playerSelections.set(matchId+':'+side,player.number);if(playerSelections.size>20)playerSelections.delete(playerSelections.keys().next().value);showPlayer(player);for(const n of table.querySelectorAll('button'))n.setAttribute('aria-pressed',String(n===button));};
   button.setAttribute('aria-pressed',String(playerSelections.get(matchId+':'+side)===player.number));
  return el('td','',null,button);
 }
 profile.setAttribute('aria-live','polite');
 function showPlayer(player){profile.replaceChildren(...spectatorPlayerBreakdown(el,{row:player,side,team,heading:'h3'}));}
 const selected=a.find(x=>x.number===playerSelections.get(matchId+':'+side));if(selected)showPlayer(selected);
 function paint(){const sorted=publicStatRows(rows,side,statSort[side]),k=statSort[side],top=sorted[0][k];table.tBodies[0].replaceChildren(...sorted.map(x=>el('tr','',null,playerNumber(x),...[x.points,x.attack,x.tip,x.ace,x.block].map(v=>el('td','',v)))));lead.textContent=top>0?publicStatMetrics[k]+': '+top+' · '+sorted.filter(x=>x[k]===top).map(x=>'№'+x.number).join(', '):'Нет отмеченных действий по показателю.';}sort.onchange=()=>{statSort[side]=sort.value;paint();};paint();return card(head('Игроки · '+team),sort,lead,el('div','table-wrap',null,table),profile,p('* Результативные атаки включают скидки. Только опубликованные номера и отмеченные действия; сумма личных очков не равна счёту команды.'));}
const preMatchTitle=phase=>phase==='toss'?'Идёт жеребьёвка':'Матч подготовлен';
function scheduleRows(items){return items.map(x=>{
 const link=el('a','result-link',teamName()+' — '+x.opponent);link.href=fixtureLink(shareLink,x.id);
 const f=viewerFreshness(data,{connected,awaitingSnapshot}),stage=fixtureState(data,x.id,Date.now(),{allowPreMatch:f.transport&&!f.clockMismatch}).preMatch;
 return el('div','fixture',null,el('div','date-tile',null,el('strong','',format(x.startAt,{day:'numeric'})),el('small','',format(x.startAt,{month:'short'}))),el('div','',null,link,el('small','',date(x.startAt)),x.competition?p(x.competition,'fixture-competition'):null,stage?p(preMatchTitle(stage.state)):x.startAt<=Date.now()?p('Время прошло · начало или результат не опубликованы'):null,el('div','fixture-actions',null,calendarButton(x),shareFixture(x))));
 });}
function fanSelect(label,options,value,onchange){const n=el('select','season-filter');n.setAttribute('aria-label',label);for(const [v,t] of options){const o=el('option','',t);o.value=v;n.append(o);}n.value=options.some(([v])=>v===value)?value:options[0][0];n.onchange=()=>onchange(n.value);return n;}

function schedulePanel(){
 const groups=scheduleSections(data),current=data.match?.scheduledId&&['live','break'].includes(data.match.status)?data.match:null;

 const filter=fanSelect('Период расписания',[['all','Все встречи'],['today','Сегодня'],['future','Предстоящие'],['past','Без результата']],scheduleFilter,v=>{scheduleFilter=v;draw();});
 const liveLink=current?el('a','archive-link','Открыть текущий матч · '+current.opponent):null;if(liveLink)liveLink.href=fixtureLink(shareLink,current.scheduledId);
 const sections=[['Сегодня',groups.today],['Предстоящие встречи',groups.future],['Прошедшие даты без результата',groups.past]];
 const shown=sections.filter(([,rows],i)=>rows.length&&(scheduleFilter==='all'||scheduleFilter===['today','future','past'][i]));
 return card(head('Расписание'),filter,liveLink,teamCalendarButton([...groups.today,...groups.future]),...shown.flatMap(([label,rows])=>[el('h3','',label),...scheduleRows(rows)]),!shown.length?p('Нет встреч по выбранному периоду.'):null,p('Дата в прошлом не означает, что встреча состоялась. Счёт появляется только после публикации.'));
}
function glyph(kind){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('class','fan-glyph '+kind);const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',kind==='trophy'?'M7 3h10v5c0 4-2 6-5 6s-5-2-5-6V3ZM7 5H3v2c0 3 2 5 5 5m9-7h4v2c0 3-2 5-5 5M12 14v5m-5 2h10':'M12 2c2 5 6 6 6 11a6 6 0 0 1-12 0c0-3 2-5 3-7 0 3 1 4 2 4 2-3 1-5 1-8Z');svg.append(path);return svg;}
function teamName(){return testId?'ТЕСТ · Синие':primaryPage?'Гимназия №26':data?.team||'Команда';}
function matchLink(x){const a=el('a','result-link',teamName()+' — '+x.opponent);a.href=resultLink(shareLink,x);return a;}
function shareButton(url,title,label){
 const b=el('button','archive-link',label);b.type='button';b.onclick=async()=>{try{if(window.navigator.share){await window.navigator.share({title,url});return;}await window.navigator.clipboard.writeText(url);if(b.classList.contains('v3-live-icon')){b.title='Ссылка скопирована';b.setAttribute('aria-label','Ссылка скопирована');}else b.textContent='Ссылка скопирована';}catch(e){if(e.name==='AbortError')return;let input=b.nextElementSibling;if(!input?.classList.contains('share-fallback')){input=el('input','share-fallback');input.readOnly=true;input.setAttribute('aria-label','Ссылка матча');b.after(input);}input.value=url;input.focus();input.select();}};return b;
}
function shareMatch(x){return shareButton(resultLink(shareLink,x),teamName()+' — '+x.opponent,'Поделиться матчем');}
function shareFixture(x){return shareButton(fixtureLink(shareLink,x.scheduledId||x.id),teamName()+' — '+x.opponent,'Поделиться встречей');}
function resultDownload(row){
 // Snapshot of only the visible published result; no current player stats,
 // stored credentials or personal artwork. No download on a live score.
 const b=el('button','archive-link','Скачать карточку PNG');b.type='button';
 b.onclick=async()=>{
  if(b.disabled)return;b.disabled=true;const canvas=document.createElement('canvas');
  try{
   const {paintStudio,canvasPng}=await import('./media-studio.js');
   paintStudio(canvas,publicResultCard(teamName(),row));const blob=await canvasPng(canvas);
   // A stream update may revoke a result while rendering. Don't download from
   // a disconnected/replaced button or after the page is unpublished.
   if(!b.isConnected||!data)return;
   const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='teachapp-result.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
   b.textContent='Карточка подготовлена';
  }catch(e){b.textContent='Карточка недоступна';b.title=e.message;}
  finally{canvas.width=canvas.height=1;b.disabled=false;}
 };return b;
}
function calendarButton(x){const a=el('button','archive-link','В календарь');a.type='button';a.title='Добавить встречу с напоминанием за 30 минут';a.onclick=()=>{const u=URL.createObjectURL(new Blob([fixtureCalendar(teamName(),x,{reminderMinutes:30})],{type:'text/calendar;charset=utf-8'})),l=document.createElement('a');l.href=u;l.download='teachapp-match.ics';l.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};return a;}
function teamCalendarButton(items){
 const future=items.filter(x=>x.startAt>Date.now()&&x.startAt<=253402300799999);
 if(!future.length)return null;
 const b=el('button','archive-link','Скачать расписание (.ics)');b.type='button';
 b.onclick=()=>{
  const text=teamCalendar(teamName(),future,{source:archiveAddress,reminderMinutes:30});
  const u=URL.createObjectURL(new Blob([text],{type:'text/calendar;charset=utf-8'})),a=el('a');a.href=u;a.download='teachapp-schedule.ics';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
 };
 return el('div','fan-calendar',null,b,p('Копия ближайших встреч с напоминаниями. После переноса матча скачайте расписание заново.'));
}
function fixtureDownload(x){const b=el('button','archive-link','Афиша PNG');b.type='button';b.onclick=async()=>{if(b.disabled)return;b.disabled=true;const canvas=document.createElement('canvas');try{const {paintStudio,canvasPng}=await import('./media-studio.js');paintStudio(canvas,fixturePoster(teamName(),x));const blob=await canvasPng(canvas);if(!b.isConnected||!data)return;const u=URL.createObjectURL(blob),a=el('a');a.href=u;a.download='teachapp-fixture.png';a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);}catch{b.textContent='Афиша недоступна';}finally{canvas.width=canvas.height=1;b.disabled=false;}};return b;}
function forgetTournamentLinks(){
 tournamentGeneration++;clearTimeout(tournamentExpiry);tournamentLinks=null;tournamentFilter='';tournamentLoading=false;tournamentStatusMessage='';
}
function tournamentOnline(){return Boolean(data&&!testId&&connected&&!awaitingSnapshot&&tab==='results');}
function checkTournamentSupport(){
 if(!tournamentOnline()||archiveTournamentSupported!==null||tournamentCheck)return;
 const epoch=archiveEpoch;
 const check=supportsArchiveTournamentLinks(archiveAddress);tournamentCheck=check;
 void check.then(supported=>{
  if(tournamentCheck!==check)return;
  tournamentCheck=null;
  if(epoch!==archiveEpoch||!tournamentOnline())return;
  archiveTournamentSupported=supported;if(supported)draw();
 });
}
async function loadTournamentLinks(rows){
 if(!tournamentOnline()||tournamentLoading||!archiveTournamentSupported)return;
 forgetTournamentLinks();const revision=tournamentGeneration;
 tournamentLoading=true;draw();
 try{
  if(!await supportsArchiveTournamentLinks(archiveAddress)){if(revision===tournamentGeneration)archiveTournamentSupported=false;return;}
  if(revision!==tournamentGeneration||!tournamentOnline())return;
  const links=await fetchArchiveTournamentLinks(archiveAddress,rows);
  if(revision!==tournamentGeneration||!tournamentOnline())return;
  tournamentLinks=links;
  tournamentStatusMessage=links.size?'Фильтр учитывает до '+archiveTournamentLimit+' последних загруженных матчей.':'Среди проверенных матчей нет подтверждённых связей с турнирами.';
  tournamentExpiry=setTimeout(()=>{if(revision!==tournamentGeneration)return;forgetTournamentLinks();if(tournamentOnline())draw();},60000);
 }catch{if(revision===tournamentGeneration)tournamentStatusMessage='Связи с турнирами не удалось проверить.';}
 finally{if(revision===tournamentGeneration){tournamentLoading=false;if(tournamentOnline())draw();}}
}
async function loadMoreArchive(refresh=false){if(archiveBusy||!data)return;
 if(testId){
  archiveRowsExtra=lab?filterArchiveSeason([lab.examples(testId,data.match.startedAt).extended],archiveScope):[];
  archiveLoaded=true;archiveCursor=null;archiveMessage=lab?'Загружен вымышленный архив теста.':'У локального теста нет постоянного архива.';draw();return;
 }forgetTournamentLinks();const epoch=archivePageEpoch,scope=archiveScope;archiveBusy=true;archiveMessage='Загрузка…';draw();try{const route=await resolveArchiveRoute(archiveAddress,{previous:archiveRoute});if(epoch!==archivePageEpoch||!data)return;const changed=archiveRoute?.key!==route.key;if(changed){archiveRowsExtra=[];archiveCursor=null;archiveLoaded=false;}archiveRoute=route;const page=await routedArchivePage(route,{cursor:refresh||changed?null:archiveCursor,season:scope});if(epoch!==archivePageEpoch||!data)return;archiveRowsExtra=[...new Map([...(refresh||changed?[]:archiveRowsExtra),...page.rows].map(r=>[r.archiveKey,r])).values()];archiveCursor=page.cursor;archiveLoaded=true;archiveMessage=archiveCursor?'':scope==='all'?'Весь доступный архив загружен':'Все доступные записи выбранного сезона загружены';}catch(e){if(epoch===archivePageEpoch){archiveMessage=e.message;if(e.status===401||e.status===403){archiveRowsExtra=[];archiveCursor=null;archiveLoaded=false;}}}finally{if(epoch===archivePageEpoch){archiveBusy=false;draw();}}}
 function selectArchiveSeason(value){archiveSeasonBounds(value);seasonFilter=value;resultLimit=40;if(value!==archiveScope){archivePageEpoch++;archiveScope=value;archiveRowsExtra=[];archiveCursor=null;archiveLoaded=false;archiveBusy=false;archiveMessage='';}void loadMoreArchive(true);}
function resetArchive(){forgetTournamentLinks();archiveTournamentSupported=null;tournamentCheck=null;scheduleFilter='all';tournamentStatus='all';tournamentTeam='';tournamentGroup='all';newsType='all';newsQuery='';playerSelections.clear();spectatorPlayer=null;seenPublicNews.clear();mediaEpoch++;coachingRows=[];coachingExpiry=0;mediaLastRead=0;media=null;mediaBusy=false;mediaError='';archiveEpoch++;archivePageEpoch++;archiveScope='all';seasonFilter='all';archiveRowsExtra=[];archiveCursor=null;archiveLoaded=false;archiveBusy=false;archiveMessage='';archiveRoute=null;directResult=null;directBusy=false;directError='';opponentFilter='';resultQuery='';resultLimit=40;}
async function loadDirectArchive(){
 if(testId){if(!data||!lab)return;const older=lab.examples(testId,data.match.startedAt).extended;
  if(new URL(shareLink).searchParams.get('match')===older.id){directResult=older;draw();}return;
 }
 const params=new URL(shareLink).searchParams,k=params.get('archive'),id=params.get('match');if((!k&&!id)||!data||directBusy)return;if(!k&&(data.match?.id===id||fanResults(data).some(x=>x.id===id)))return;const epoch=archiveEpoch;directBusy=true;directError='';draw();try{const route=await resolveArchiveRoute(archiveAddress,{previous:archiveRoute});if(epoch!==archiveEpoch||!data)return;const row=await routedArchiveRecord(route,{archiveKey:k,matchId:id});if(epoch===archiveEpoch&&data){archiveRoute=route;directResult=row;}}catch(e){if(epoch===archiveEpoch){directResult=null;directError=e.status===401||e.status===403?'Постоянный архив недоступен.':'Не удалось прочитать архивную запись.';}}finally{if(epoch===archiveEpoch){directBusy=false;draw();}}}
 function archiveControls(){
  const b=el('button','archive-link',archiveLoaded?'Загрузить ещё':'Загрузить расширенный архив');b.type='button';b.disabled=archiveBusy||archiveLoaded&&!archiveCursor;b.onclick=()=>void loadMoreArchive();
  const refresh=el('button','archive-link','Обновить архив');refresh.type='button';refresh.disabled=archiveBusy;refresh.onclick=()=>void loadMoreArchive(true);
  const year=el('input','archive-season-year');year.type='number';year.min='1970';year.max='9998';year.step='1';year.value=archiveScope==='all'?String(archiveSeason(Date.now())):archiveScope;year.setAttribute('aria-label','Год начала спортивного сезона');
  const go=el('button','archive-link','Загрузить сезон');go.type='button';go.onclick=()=>{try{selectArchiveSeason(year.value);}catch(e){archiveMessage=e.message;draw();}};
  const all=el('button','archive-link','Загрузить все сезоны');all.type='button';all.onclick=()=>selectArchiveSeason('all');
  return card(head('Постоянный архив',archiveScope==='all'?'Все сезоны':archiveScope+' / '+(Number(archiveScope)+1)),p('Укажите год начала сезона (сентябрь). Можно открыть старый сезон сразу, не загружая более новые матчи.'),el('div','archive-search-row',null,year,go),archiveScope!=='all'?all:null,b,archiveLoaded?refresh:null,archiveMessage?p(archiveMessage):null,p('Поиск и сводка учитывают только загруженные результаты; архив может содержать дополнительные страницы.'));
 }
function updateHomeNews(){
 const slot=root.querySelector('.day-news-slot');
 if(!slot)return;
 const item=editionNews(el,media?.news,()=>openSpectatorTab('news',{focus:true}));
 slot.hidden=!item;
 if(item)slot.replaceChildren(item);else slot.replaceChildren();
}
async function loadMedia(){if(mediaBusy||!data)return;
 if(testId){media??=mediaProjection(lab?lab.media(testId,teamName(),data.match):{});mediaLastRead=Date.now();if(mediaVisible())draw();else updateHomeNews();return;}
 const epoch=mediaEpoch,previousTournament=media?.tournament;mediaLastRead=Date.now();mediaBusy=true;mediaError='';if(mediaVisible())draw();try{const next=await fetchPublicMedia(mediaAddress);
 if(epoch===mediaEpoch&&data){if(media?.tournament&&next.tournament&&JSON.stringify(media.tournament)===JSON.stringify(next.tournament))next.tournament=media.tournament;const fresh=viewerFreshness(data,{connected,awaitingSnapshot}),newsEvents=fanNewsNotices(media,next,seenPublicNews);if(!testId&&!document.hidden&&fresh.fresh&&!fresh.clockMismatch)showFanNotices(newsEvents);media=next;}}catch(e){if(epoch===mediaEpoch){media=null;mediaError=e.status===401||e.status===403?'Публикации пока недоступны: нет разрешения сервера.':'Не удалось загрузить публикации. Попробуйте обновить.';}}finally{if(epoch===mediaEpoch){mediaBusy=false;if(!root.isConnected||root.ownerDocument!==globalThis.document)return;if(mediaVisible()||['teams','about','matches','schedule'].includes(tab)||tab==='overview'&&previousTournament!==media?.tournament&&root.querySelector('.sport-dashboard,.v26-home-live-rail'))draw();else updateHomeNews();}}}
const scenarioPanels=new WeakMap();
function tournamentSimulator(t){
 if(t.system!=='groups')return null;
 const cached=scenarioPanels.get(t);if(cached)return cached;
 const groups=tournamentView(t).groups.filter(g=>tournamentScenarioSource(t,g.group));
 if(!groups.length)return null;
 const groupName=n=>'Группа '+(t.manual?(n===1?'А':'Б'):n);
 const choose=el('select','season-filter');choose.setAttribute('aria-label','Группа для расчёта');
 for(const g of groups){const o=el('option','',groupName(g.group));o.value=String(g.group);choose.append(o);}
 const owned=t.rows.find(r=>r.own)??t.rows.find(r=>nameEqual(r.name,teamName()));
 if(groups.some(g=>g.group===owned?.group))choose.value=String(owned.group);
 const settings=el('div','media-list'),result=el('div','media-list');
 const panel=el('details','media-news tournament-scenario',null,el('summary','','Симулятор группы · что если?'),
  p('Меняет только расчёт на этом экране. Опубликованная таблица остаётся прежней. Результат по очкам не подтверждает выход в плей-офф.'),
  choose,settings,result);
 const render=()=>{
  const group=Number(choose.value),source=tournamentScenarioSource(t,group);
  const qualifiers=el('select','season-filter');qualifiers.setAttribute('aria-label','Проходных мест в сценарии');
  const rankable=source.rows.filter(r=>r.place>0);
  for(const [v,title] of [['','Проходные места не заданы'],...rankable.map((_,i)=>[String(i+1),'Сценарий: мест '+(i+1)])]){const n=el('option','',title);n.value=v;qualifiers.append(n);}
  const awards=new Map(),additions=new Map();
  const field=(title,input)=>el('label','tournament-scenario-field',null,el('span','',title),input);
  const error=p('');error.setAttribute('role','status');
  const refresh=()=>{
   const scenario=tournamentScenario(t,group,{awards,additions,qualifiers:Number(qualifiers.value)||null});
   if(!scenario){result.replaceChildren(p('Проверьте параметры сценария.'));return;}
   const range=(lo,hi)=>lo===hi?String(lo):lo+'–'+hi;
   const body=scenario.rows.slice().sort((a,b)=>Number(b.eligible)-Number(a.eligible)||b.min-a.min||b.max-a.max||a.name.localeCompare(b.name,'ru'));
   const labels=['Команда','Очки в сценарии','Место по очкам','Проходная зона'];
   const table=el('table','tournament-public-table',null,
     el('thead','',null,el('tr','',null,...labels.map(title=>{const th=el('th','',title);th.scope='col';return th;}))),
     el('tbody','',null,...body.map(r=>el('tr',r.own||!t.rows.some(x=>x.own)&&nameEqual(r.name,teamName())?'own-team':'',null,...[
      r.name,scenario.unresolved?String(r.min)+' + ?':range(r.min,r.max),
      !r.eligible?'Вне зачёта':r.best===null?'Неизвестно':range(r.best,r.worst),
      ({inside:'В пределах зоны',outside:'За пределами зоны',uncertain:'Зависит от итогов и равенства'})[r.qualification]??'—'
     ].map(x=>el('td','',x))))));table.setAttribute('aria-label','Условная таблица группы');
   result.replaceChildren(p(source.manual?'Расчёт только по введённым прибавкам. Календарь группы не опубликован.':'Задано: '+scenario.selected+' · без исхода: '+scenario.unselected+' · без известных участников: '+scenario.unresolved),
    scenario.unresolved?p('Места не считаются: в оставшихся играх не определены участники.'):p('При равных очках указан диапазон. Критерии организатора и не опубликованные матчи не учитываются.'),
    el('div','table-wrap',null,table));
  };
  qualifiers.onchange=refresh;
  const inputs=source.manual?source.rows.flatMap((r,i)=>{
   if(!r.place)return [];
   const input=el('input');input.type='number';input.inputMode='numeric';input.min='0';input.max='1000';input.step='1';input.value='0';
   input.oninput=()=>{const v=input.value===''?0:input.valueAsNumber;if(!Number.isInteger(v)||v<0||v>1000){input.setAttribute('aria-invalid','true');additions.set(i,v);error.textContent='Прибавка должна быть целым числом от 0 до 1000.';refresh();return;}input.removeAttribute('aria-invalid');additions.set(i,v);error.textContent=[...settings.querySelectorAll('[aria-invalid=true]')].length?'Проверьте прибавки очков.':'';refresh();};
   return [field('Дополнительные очки · '+r.name,input)];
  }):source.fixtures.filter(f=>f.known).map(f=>{
   const input=el('select','season-filter'),g=f.game;
   for(const [v,label] of [['','Исход не задан'],...tournamentPointAwards(t.format).map(award=>[award,award.replace(':',' / ')+' турнирных очков'])]){const o=el('option','',label);o.value=v;input.append(o);}
   input.onchange=()=>{if(input.value)awards.set(f.index,input.value);else awards.delete(f.index);refresh();};
   return field(g.a+' — '+g.b+' · раунд '+g.round+(g.date?' · '+g.date:''),input);
  });
  const reset=el('button','archive-link','Сбросить сценарий');reset.type='button';reset.onclick=()=>{render();choose.focus({preventScroll:true});};
  settings.replaceChildren(field('Проходных мест (предположение)',qualifiers),
   p(t.manual?'Введите условную прибавку очков для каждой команды.':t.format==='volleyball'?'Выберите распределение турнирных очков, которое допускает регламент. Это не счёт по партиям.':'Выберите распределение турнирных очков, а не игровой счёт.'),
   el('div','tournament-scenario-inputs',null,...inputs),error,reset);
  refresh();
 };
 choose.onchange=render;render();scenarioPanels.set(t,panel);return panel;
}
const dossierPanels=new WeakMap();
function tournamentOpponent(t){
 const cached=dossierPanels.get(t);if(cached){cached.show();return cached.node;}
 const names=tournamentView(t).teams.filter(n=>!nameEqual(n,teamName())&&t.rows.filter(r=>nameEqual(r.name,n)).length===1&&!t.rows.some(r=>r.own&&nameEqual(r.name,n)));
 if(!names.length)return null;
 const choose=el('select','season-filter');choose.setAttribute('aria-label','Команда для досье');
 for(const n of ['',...names]){const o=el('option','',n||'Выберите соперника');o.value=n;choose.append(o);}
 const content=el('div','opponent-details');
 const show=()=>{
  if(!choose.value){content.replaceChildren(p('Досье показывает только опубликованные сведения.'));return;}
  const rows=t.rows.filter(r=>nameEqual(r.name,choose.value)),games=tournamentView(t,{team:choose.value}).games;
  const archive=opponentHistory(mergeLoadedArchive(fanResults(data),archiveRowsExtra).rows).find(g=>nameEqual(g.opponent,choose.value));
  const finished=games.filter(g=>g.status==='finished'&&(t.manual||g.date)).sort((a,b)=>b.date.localeCompare(a.date)||b.time.localeCompare(a.time));
  const future=games.filter(g=>g.status==='scheduled');
  const game=(g,pending)=>p(g.a+' — '+g.b+' · '+(g.date||'Дата не задана')+(pending?'':' · '+g.score));
  content.replaceChildren(
   ...rows.map(r=>p((r.group?'Группа '+(t.manual?(r.group===1?'А':'Б'):r.group)+' · ':'')+(r.place?'Место '+r.place:'Вне зачёта')+' · '+r.points+' оч.')),
   el('h4','','Форма в турнире'),...(finished.length?finished.slice(0,5).map(g=>game(g,false)):[p(t.manual?'Нет опубликованных результатов.':'Нет опубликованных результатов с датой.')]),
   el('h4','','Игры по расписанию'),...(future.length?future.slice(0,5).map(g=>game(g,true)):[p('Нет опубликованных предстоящих игр.')]),
   el('h4','','Наши встречи'),...(archive?[p('По загруженному архиву: '+archive.win+' побед · '+archive.loss+' поражений'+(archive.draw?' · '+archive.draw+' ничьих':'')),...archiveRows(archive.rows.slice(0,5))]:[p('Совпадений в загруженном архиве нет.')]));
 };
 choose.onchange=show;show();
 const node=el('details','media-news tournament-dossier',null,el('summary','','Досье соперника'),choose,content);
 dossierPanels.set(t,{node,show});return node;
}
function tournamentScoreMatrix(t,group){
 const matrix=tournamentCrossTable(t,group);
 if(!matrix.played)return null;
 const title=group.group?'Счёт встреч · Группа '+(t.manual?(group.group===1?'А':'Б'):group.group):'Счёт встреч';
 const th=(scope,value)=>{const n=el('th','',value);n.scope=scope;return n;};
 const table=el('table','tournament-matrix',null,
  el('caption','tournament-matrix-caption',title),
  el('thead','',null,el('tr','',null,th('col','Команда'),...matrix.rows.map(r=>th('col',r.name)))),
  el('tbody','',null,...matrix.rows.map(r=>el('tr',r.own?'own-team':'',null,th('row',r.name),...r.cells.map((c,i)=>{
   const opponent=matrix.rows[i].name;
   const cell=el('td','matrix-'+c.kind,null,el('span','',c.score??'—'),c.score?el('small','',c.difference>0?'+'+c.difference:c.difference<0?'−'+Math.abs(c.difference):'0'):null);
   cell.setAttribute('aria-label',c.score?opponent+': '+c.score+', разница '+c.difference:c.kind==='self'?'Своя команда':opponent+': нет опубликованного счёта');
   return cell;
  })))));
 const wrap=el('div','table-wrap tournament-matrix-wrap',null,table);
 wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label',title);
 const panel=el('details','tournament-matrix-panel',null,el('summary','','Счёт встреч'),p('В строке — счёт команды и разница '+(t.format==='volleyball'?'партий':'очков')+'. Прочерк — счёта нет.'),el('p','tournament-scroll-hint','Таблицу можно листать вбок.'),wrap);
 panel.open=group.own||!group.group;return panel;
}

function mediaPanel(){
 const tournamentMode=tab==='tournaments',title=tournamentMode?'Турниры':'Новости команды';
 const refresh=el('button','archive-link','Обновить');refresh.type='button';refresh.disabled=mediaBusy;refresh.onclick=()=>void loadMedia();

 const status=mediaBusy?'Загрузка…':mediaError||'Опубликованные материалы пока недоступны.';
 if(!media)return card(head(title),p(status),refresh);
 if(!tournamentMode){
  const filter=fanSelect('Тип новости',[['all','Все новости'],...Object.entries(newsTypes)],newsType,v=>{newsType=v;draw();});
  const search=el('input','archive-search news-search');search.type='search';search.maxLength=200;search.value=newsQuery;search.placeholder='Поиск новостей';search.setAttribute('aria-label','Поиск новостей');
  const list=el('div','media-list'),count=p('');count.setAttribute('role','status');
  const categories=redesign()?el('div','v26-media-categories'):null;
  if(categories){
   categories.setAttribute('role','group');categories.setAttribute('aria-label','Категории материалов');
   for(const [key,label] of [['all','Все материалы'],...Object.entries(newsTypes)]){
    const button=el('button','sport-segment',label);button.type='button';button.dataset.mediaCategory=key;
    button.setAttribute('aria-pressed',String(key===newsType));
    button.onclick=()=>{
     newsType=key;
     for(const chip of categories.children)chip.setAttribute('aria-pressed',String(chip===button));
     render();
    };
    categories.append(button);
   }
  }
  if(redesign())list.classList.add('v26-media-list');
  const render=()=>{
   const rows=filterNews(media.news,newsType,newsQuery);count.textContent='Найдено: '+rows.length;
   const articles=rows.map(n=>{
    const article=el('article','media-news',null,
     p(n.date.split('-').reverse().join('.')+' · '+newsTypes[n.type]),el('h3','',n.title),p(n.body,'media-body'));
    if(redesign()){article.dataset.mediaKind=n.type;article.dataset.mediaArt=mediaArtKind(n);}

    return article;
   });
   if(redesign()&&articles.length){
    const first=articles.shift();first.classList.add('v26-media-featured');
    first.prepend(mediaCover(first.dataset.mediaArt,'v26-media-feature-art'),
     el('span','v26-media-feature-tag','Главный материал'));
    const dressed=articles.map(item=>{
     const art=mediaCover(item.dataset.mediaArt,'v26-media-thumb');
     const copy=el('div','v26-media-row-copy',null,...Array.from(item.childNodes));item.append(art,copy);return item;
    });
    const recent=dressed.slice(0,3),more=dressed.slice(3);
    const others=recent.length?el('section','v26-media-other',null,el('h3','','Последние материалы'),...recent):null;
    const library=more.length?el('section','v26-media-library',null,el('h3','','Ещё публикации'),el('div','v26-media-archive-grid',null,...more)):null;
    list.replaceChildren(...[first,others,library].filter(Boolean));
   }else list.replaceChildren(...(articles.length?articles:[p('Новостей по фильтру нет.')]));
  };
  search.oninput=()=>{newsQuery=search.value;render();};
  render();
  if(categories){
   return el('section','card v26-media-studio',null,head(title),mediaBusy?p('Обновляем…'):null,
    el('div','v26-media-controls',null,categories,search),count,list,refresh);
  }
  return card(head(title),mediaBusy?p('Обновляем…'):null,el('div','fan-filter-row',null,filter,search),count,list,refresh);
 }
 const t=media.tournament;if(!t)return card(head(title),p('Турнир не опубликован.'),refresh);
 const all=tournamentView(t);if(!all.teams.includes(tournamentTeam))tournamentTeam='';
 if(tournamentGroup!=='all'&&!t.games.some(g=>String(g.group)===tournamentGroup))tournamentGroup='all';
 const view=tournamentView(t,{status:tournamentStatus,team:tournamentTeam,group:tournamentGroup});
 const groups=t.system==='knockout'?[]:clubTournamentGroups(t,teamName());
 const ownGroup=groups.find(g=>g.own),own=ownGroup?.rows.find(r=>r.name===ownGroup.ownName);
 const marks=(name)=>{
  if(nameEqual(name,teamName()))return clubCrest;
  const matching=[...(data?.schedule||[]),data?.match].filter(item=>item&&nameEqual(item.opponent,name));
  const images=[...new Set(matching.flatMap(item=>item.logos?.theirs?[item.logos.theirs]:[]))];
  return images.length===1?images[0]:null;
 };
 const groupTitle=g=>g.group?'Группа '+(t.manual||redesign()?(g.group===1?'А':'Б'):g.group):'Турнирная таблица';
 const standings=(group,index)=>{
  const isVolley=t.format==='volleyball',matrix=tournamentCrossTable(t,group);
  const includeDraw=t.format!=='volleyball'||group.rows.some(r=>r.draw>0)||matrix.rows.some(r=>r.cells.some(c=>c.kind==='draw'));
  const labels=['Место','Команда','И','В',...(includeDraw?['Н']:[]),'П',...(isVolley?['Партии']:[]),'Очки'];
  const header=el('thead','',null,el('tr','',null,...labels.map(label=>{const n=el('th','',label);n.scope='col';return n;})));
  const rows=group.rows.map((r,i)=>{
   const ours=group.own&&r.name===group.ownName;
   const rank=el('td','tournament-place',null,el('span',r.place?'tournament-rank-number':'tournament-rank-unranked',r.place||'Вне зачёта'));
   if(r.place>0&&r.place<=3)rank.dataset.podium=String(r.place);
   const teamNameSlot=el('strong','',r.name);
   const nameContent=r.name.length>26?el('details','v3-standing-name',null,el('summary','',null,teamNameSlot),
    el('p','v3-standing-full',r.name)):teamNameSlot;
   const headingNode=redesign()?el('div','v26-table-team',null,
    marks(r.name)?teamIcon(r.name,marks(r.name)):null,el('div','',null,nameContent,ours?el('span','tournament-own-tag','Наша команда'):null)):nameContent;
   const name=el('td','tournament-team-cell',null,headingNode,!redesign()&&ours?el('span','tournament-own-tag','Наша команда'):null);
   const confirmed=matrix.rows[i].cells.filter(c=>c.score);
   const count=kind=>confirmed.filter(c=>c.kind===kind).length;
   const totals=confirmed.reduce(([a,b],c)=>{const [x,y]=c.score.split(':').map(Number);return [a+x,b+y];},[0,0]);
   const metrics=t.manual?[confirmed.length,count('win'),...(includeDraw?[count('draw')]:[]),count('loss')]:
    [r.played,r.won,...(includeDraw?[r.draw]:[]),r.lost];
   const shown=t.manual&&!confirmed.length?metrics.map(()=>null):metrics;
   const cells=shown.map(x=>el('td','tournament-metric',x??'—'));
   if(isVolley)cells.push(el('td','tournament-sets',confirmed.length?totals.join(':'):'—'));
   return el('tr',ours?'own-team':'',null,rank,name,...cells,el('td','tournament-standing-points',r.points));
  });
  const table=el('table','tournament-public-table'+(t.manual?' tournament-public-table--manual':''),null,header,el('tbody','',null,...rows));
  table.setAttribute('aria-label',group.group?'Турнирная таблица · '+groupTitle(group):'Турнирная таблица');
  const tableRegion=el('div','table-wrap tournament-standings-wrap',null,table);
  tableRegion.id='tournament-standings-'+index;tableRegion.tabIndex=0;tableRegion.setAttribute('role','region');tableRegion.setAttribute('aria-label','Прокрутка: '+groupTitle(group));
  const expand=el('button','sport-segment tournament-metric-toggle','Все показатели');expand.type='button';
  expand.setAttribute('aria-controls',tableRegion.id);expand.setAttribute('aria-expanded','false');
  expand.onclick=()=>{const show=tableRegion.toggleAttribute('data-metrics-open');expand.setAttribute('aria-expanded',String(show));expand.textContent=show?'Краткая таблица':'Все показатели';if(!show)tableRegion.scrollLeft=0;};
  const label=el('h3','',groupTitle(group));label.id='standings-heading-'+index;label.tabIndex=-1;
  const strip=el('header','tournament-group-heading',null,label,group.own?el('span','tournament-group-club','Наша группа'):null);
  const note=t.manual?p('И, В, П и партии — по опубликованным счётам. Очки и места — из официальной таблицы.','tournament-totals-note'):
   isVolley?p('Партии суммируются только по опубликованным счётам группы.','tournament-totals-note'):null;
  const section=el('section','tournament-group',null,strip,expand,tableRegion,note,tournamentScoreMatrix(t,group));
  section.setAttribute('aria-labelledby',label.id);if(group.own)section.dataset.club='true';
  return {section,label};
 };
 const shownGroups=redesign()?[...groups].sort((a,b)=>Number(b.own)-Number(a.own)):groups;
 const tables=shownGroups.map(standings);
 const selectedGroup=Math.max(0,shownGroups.findIndex(g=>g.group===clubTournamentGroup));
 const chooser=groups.length>1?el('nav','tournament-jumps'):null;
 if(chooser){
  chooser.setAttribute('aria-label','Перейти к группе');
  for(const [index,g] of shownGroups.entries()){
   const button=el('button','sport-segment',groupTitle(g));button.type='button';
   if(g.own)button.dataset.club='true';
   if(redesign())button.setAttribute('aria-pressed',String(index===selectedGroup));
   button.onclick=()=>{
    if(redesign()){
     clubTournamentGroup=g.group;tables.forEach((entry,i)=>{entry.section.hidden=i!==index;});
     Array.from(chooser.children).forEach((item,i)=>item.setAttribute('aria-pressed',String(i===index)));
    }
    const {label,section}=tables[index];section.scrollIntoView({block:'start'});label.focus({preventScroll:true});
   };
   chooser.append(button);
  }
 }
 if(redesign()&&chooser)tables.forEach((entry,i)=>{entry.section.hidden=i!==selectedGroup;});
 const outlook=playoffOutlook(t,teamName()),simulator=tournamentSimulator(t),dossier=tournamentOpponent(t),history=t.system==='groups'?p('Динамика мест по турам недоступна: исторические снимки таблицы не опубликованы.'):null;
 const notes=el('div','tournament-hero-copy',null,el('p','sport-eyebrow',t.format==='volleyball'?'ТУРНИР · ВОЛЕЙБОЛ':'ТУРНИР'),el('h1','',t.name),
  p(t.manual?'Опубликованные турнирные очки и счёт встреч.':'Сыграно '+view.finished+' из '+view.total+' игр.','tournament-hero-meta'));
 const stat=(label,value)=>el('div','tournament-hero-stat',null,el('dt','',label),el('dd','',value));
 const crest=own&&primaryPage&&!testId?el('img','tournament-club-crest'):null;
 if(crest)Object.assign(crest,{src:clubCrest,alt:'',width:48,height:60,decoding:'async'});
 const snapshot=own?el('div','tournament-hero-snapshot',null,
  el('div','tournament-club-lockup',null,crest,el('div','',null,el('p','tournament-hero-group',groupTitle(ownGroup)),el('strong','tournament-hero-club',own.name))),
  el('dl','tournament-hero-stats',null,stat('Место',own.place||'Вне зачёта'),stat('Очки',own.points))):
  view.total>0?el('div','tournament-hero-snapshot',null,el('p','tournament-hero-group','Опубликованные матчи'),
   el('dl','tournament-hero-stats',null,stat('Сыграно',view.finished),stat('Всего',view.total))):null;
 const hero=el('header','tournament-hero',null,notes,redesign()?null:snapshot,refresh);
 if(crest)hero.dataset.club='true';
 const extras=simulator||dossier?el('div','tournament-tools-deck',null,simulator,dossier):null;
 const forthcoming=all.games.filter(g=>g.status==='scheduled'&&g.date&&
  g.date>=localDay(Date.now())).slice(0,4);
 const rail=forthcoming.length?el('aside','tournament-fixture-rail',null,el('h3','','Ближайшие матчи'),
  ...forthcoming.map(g=>{
   const when=el('time','v26-tournament-fixture-date',g.date.split('-').reverse().join('.')+(g.time?' · '+g.time:''));
   when.dateTime=g.date;
   if(!redesign())return el('article','tournament-rail-game',null,el('strong','',g.a+' — '+g.b),when,g.venue?p(g.venue):null);
   const rival=name=>el('span','v26-tournament-rival',null,
    teamIcon(name,marks(name)),el('strong','',name));
   return el('article','tournament-rail-game v26-tournament-fixture',null,
    el('div','v26-tournament-when',null,clubPageIcon('calendar'),when),
    el('div','v26-tournament-rivals',null,rival(g.a),el('span','v26-tournament-vs','VS'),rival(g.b)),g.venue?p(g.venue):null);
  })):null;
 const tournamentCard=(...children)=>{
  const progress=redesign()?el('section','card v26-cup-context',null,head('Ход турнира'),
   ownGroup?p(groupTitle(ownGroup)):null,
   own?el('div','v26-cup-standing',null,crest,el('div','',null,el('h3','','Положение гимназии №26'),
    el('dl','',null,stat('Место',own.place||'Вне зачёта'),stat('Очки',own.points)))):null,
   all.total>0?el('div','v26-cup-progress',null,el('h3','','Прогресс турнира'),
    el('div','v26-cup-progress-track',null,el('progress')),p(all.finished+' из '+all.total+' опубликованных матчей завершено')):null):null;
  const bar=progress?.querySelector('progress');if(bar){bar.max=all.total;bar.value=all.finished;bar.setAttribute('aria-label','Завершённые матчи турнира');}
  const standings=el('div','tournament-groups-stack',null,...tables.map(x=>x.section));
  const groupsDeck=redesign()?el('div','tournament-groups-deck v26-cup-deck',null,tables.length?standings:null,
   el('div','v26-cup-side',null,progress,rail)):
   tables.length?el('div','tournament-groups-deck',null,standings,rail):rail;
  const node=card(hero,chooser,groupsDeck,outlook?p(outlook,'tournament-outlook'):null,...children);node.classList.add('tournament-center');return node;
 };
 if(t.manual)return tournamentCard(!t.games.length?p('Счёт встреч пока не опубликован.'):null,extras,history);
 const bracket=redesign()?t.games.filter(g=>g.group===0&&t.system==='groups'||t.system==='knockout'):null;
 const stagedBracket=bracket?.length?el('section','card v26-playoff',null,head('Плей-офф'),
  ...[...new Set(bracket.map(g=>g.round))].sort((a,b)=>a-b).map(round=>el('div','v26-playoff-round',null,
   el('h3','','Раунд '+round),...bracket.filter(g=>g.round===round).map(g=>el('article','v26-playoff-game',null,
    el('span','',g.a||'Не определён'),el('strong','',g.status==='finished'?g.score:'—'),el('span','',g.b||'Не определён')))))):null;
 const statusFilter=fanSelect('Статус игры',[['all','Все игры'],['scheduled','Ожидаются'],['finished','Завершены'],['waiting','Участники не определены']],tournamentStatus,v=>{tournamentStatus=v;draw();});
 const teamFilter=fanSelect('Команда турнира',[['','Все команды'],...view.teams.map(n=>[n,n])],tournamentTeam,v=>{tournamentTeam=v;draw();});
 const groupFilter=t.system==='groups'?fanSelect('Этап турнира',[['all','Все этапы'],['1','Группа 1'],['2','Группа 2'],['0','Плей-офф']],tournamentGroup,v=>{tournamentGroup=v;draw();}):null;
 const game=g=>el('article','media-news tournament-public-game'+([g.a,g.b].some(n=>nameEqual(n,teamName()))?' own-team':''),null,el('div','tournament-game-line',null,el('strong','',g.a+' — '+g.b),el('strong','tournament-score',g.status==='finished'?g.score:'—')),p([g.group?'Группа '+g.group:t.system==='groups'?'Плей-офф':'', 'Раунд '+g.round,g.date||'Дата не задана',g.time,g.venue].filter(Boolean).join(' · ')),p(g.status==='finished'?'Завершён':g.status==='waiting'?'Ожидаются участники':'Ожидается игра'));
 return tournamentCard(stagedBracket,el('section','tournament-fixtures',null,el('h3','','Расписание и результаты'),
  el('div','fan-filter-row',null,statusFilter,teamFilter,groupFilter),p('Показано '+view.games.length+' игр'),
  ...view.games.slice(0,500).map(game),!view.games.length?p('Нет игр по выбранному фильтру.'):null),extras,history);
}
function nameEqual(a,b){return String(a).trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru')===String(b).trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');}
function sharedChoicePanel(kind,id,options,title){
 const status=p('Нажмите «Обновить», чтобы получить результаты.','fan-choice-status');status.setAttribute('role','status');
 const code=el('input');code.type='password';code.autocomplete='off';code.maxLength=64;code.setAttribute('aria-label','Одноразовый код голосования');
 const select=el('select');select.setAttribute('aria-label','Вариант голосования');for(const [v,label] of options){const o=el('option','',label);o.value=String(v);select.append(o);}
 const results=el('div','fan-choice-row'),refresh=el('button','archive-link','Обновить'),vote=el('button','archive-link','Проголосовать');refresh.type=vote.type='button';vote.disabled=true;let busy=false;
 const render=state=>{results.replaceChildren(...options.map(([v,label])=>p(label+' · '+state.counts[state.options.indexOf(v)]+(kind==='reaction'?'':' гол.'))));status.textContent=(kind==='reaction'?'Реакций: ':'Голосов: ')+state.total+(state.open?'':' · голосование закрыто');vote.disabled=!state.open;code.disabled=select.disabled=!state.open;};
 async function load(voting){if(busy||!status.isConnected)return;busy=true;refresh.disabled=vote.disabled=true;const secret=voting?code.value.trim():undefined;if(voting)code.value='';try{const state=await requestFanPoll(kind,id,options.map(([v])=>v),{origin:fanPollConfig.origin,...(voting?{code:secret,value:options.find(([v])=>String(v)===select.value)?.[0]}:{})});if(status.isConnected)render(state);}catch(e){if(status.isConnected)status.textContent=e.message+' · обновите результаты перед повтором.';}finally{busy=false;refresh.disabled=false;}}
 refresh.onclick=()=>void load(false);vote.onclick=()=>void load(true);return card(head(title),p(kind==='reaction'?'Общие реакции · один выданный код на реакцию. Это не число людей онлайн.':'Общее голосование · один выданный код на голос. Не официальный MVP или ставка.'),results,status,refresh,select,code,vote);
}
function choicePanel(kind,id,options,title,description){
 if(fanPollConfig&&archiveAddress===fanPollConfig.viewerAddress&&options.length>=2)return sharedChoicePanel(kind,id,options,title);
 const scope=archiveAddress;let storage;try{storage=window.localStorage;}catch{}
 let selected=storage?readFanChoice(scope,id,kind,storage):null;
 const status=p('','fan-choice-status');status.setAttribute('role','status');
 const buttons=options.map(([value,label])=>{
  const reaction=kind==='reaction',b=el('button','archive-link'+(reaction?' arena-reaction':''),reaction?null:label);
  b.type='button';
  if(reaction){
   b.dataset.reaction=value;b.setAttribute('aria-label',label);
   const icon=el('span','arena-reaction-symbol',null,arenaReactionIcon(value));icon.setAttribute('aria-hidden','true');
   b.append(icon,el('span','arena-reaction-label',label.slice(label.indexOf(' ')+1)));
  }
  b.onclick=()=>{try{
   if(!storage)throw Error('Хранилище недоступно');
   selected=saveFanChoice(scope,id,kind,value,storage);paint();
   if(reaction)reactionBurst(b,value);
  }catch{status.textContent='Не удалось сохранить выбор на устройстве.';}};
  b.dataset.matchControl=kind+':'+id+':'+value;return [value,b];
 });
 function paint(){for(const [value,b] of buttons)b.setAttribute('aria-pressed',String(value===selected));const chosen=options.find(([value])=>value===selected);status.textContent=chosen?'Ваш выбор: '+chosen[1]:'Выберите вариант.';}
 paint();return card(head(title),p(description),el('div','fan-choice-row',null,...buttons.map(([,b])=>b)),status);
}
let reactionDisplay=null;
function cloudAudience(){return primaryPage&&!testId&&audienceOrigin&&clubViewerOrigin()?createAudienceClient({origin:audienceOrigin,storage:viewerStorage}):null;}
function publicReactionPanel(match,client){
 const labels=Object.entries(fanReactions),status=p('Подключаем счётчики…','fan-choice-status'),nodes=new Map();
 let selected=null,inFlight=false,nextRead=0,model=null,usable=false;
 status.setAttribute('role','status');
 const buttons=labels.map(([value,label])=>{
  const b=el('button','archive-link arena-reaction');b.type='button';b.dataset.reaction=value;
  b.setAttribute('aria-label',label);b.setAttribute('aria-pressed','false');
  b.dataset.matchControl='reaction:'+match.id+':'+value;b.disabled=true;
  const count=el('strong','arena-reaction-count','—'),icon=el('span','arena-reaction-symbol',null,arenaReactionIcon(value));
  icon.setAttribute('aria-hidden','true');
  b.append(icon,el('span','arena-reaction-label',label.slice(label.indexOf(' ')+1)),count);nodes.set(value,{b,count,label});
  b.onclick=async()=>{
   if(!usable||inFlight)return;
   inFlight=true;paint();
   try{const response=await client.react(match.id,value);if(!response)throw Error('offline');model=response;selected=value;reactionBurst(b,value);}
   catch{status.textContent='Не удалось отправить реакцию. Попробуйте ещё раз.';}
   finally{inFlight=false;paint();}
  };
  return b;
 });
 const audience=el('span','volley-online-badge');audience.hidden=true;
 const node=card(el('div','volley-reaction-head',null,head('Поддержите команду'),audience),
  el('div','fan-choice-row',null,...buttons),status);
 const publishAudience=()=>{
  const online=usable&&Number.isSafeInteger(model?.online)&&model.online>=0?model.online:null;
  audience.hidden=online===null;
  if(online!==null&&audience.textContent!==online+' онлайн')audience.textContent=online+' онлайн';
  liveCourt?.setAudience(match.id,online);
 };
 function paint(){
  publishAudience();
  for(const [key,{b,count,label}] of nodes){
   const value=model?.counts?.[key],display=Number.isInteger(value)?String(value):'—';
   if(count.textContent!==display)count.textContent=display;
   b.setAttribute('aria-label',label+(display==='—'?'':', голосов: '+display));
   b.setAttribute('aria-pressed',String(key===selected));
   b.disabled=!usable||inFlight;
  }
 }
 const refresh=async()=>{
  if(inFlight||!node.isConnected||document.hidden||Date.now()<nextRead)return;
  nextRead=Date.now()+audienceIntervalMs;
  inFlight=true;
  try{
   const response=await client.heartbeat(match.id);
   if(!response)throw Error('offline');
   model=response;usable=response.phase==='live'||response.phase==='break';selected=response.choice??selected;
   status.textContent=usable?'Счётчики обновляются автоматически.':'Голосование закрыто.';
  }catch{usable=false;model=null;status.textContent='Общие счётчики сейчас недоступны.';}
  finally{inFlight=false;paint();}
 };
 return {node,refresh};
}
function reactionPanel(match){
 const shared=!!fanPollConfig&&archiveAddress===fanPollConfig.viewerAddress,client=cloudAudience();
 const key=archiveAddress+'|'+match.id+'|'+match.startedAt+'|'+shared+'|'+Boolean(client);
 if(reactionDisplay?.key!==key){
  const view=client?publicReactionPanel(match,client):{node:choicePanel('reaction',match.id,Object.entries(fanReactions),'Поддержите команду',
    'Реакция сохраняется только в этом браузере. Общего счётчика пока нет.')};
  view.node.classList.add('fan-reaction-panel');
  reactionDisplay={...view,key};
 }
 if(reactionDisplay.refresh)queueMicrotask(reactionDisplay.refresh);
 return reactionDisplay.node;
}
const predictionPanels=new Map();
function commonPrediction(fixture){const key=fixture.id+':'+fixture.opponent;let panel=predictionPanels.get(key);if(!panel){panel=publicPredictionPanel(fixture.id,[['ours',teamName()],['theirs',fixture.opponent]]);predictionPanels.set(key,panel);if(predictionPanels.size>4)predictionPanels.delete(predictionPanels.keys().next().value);}queueMicrotask(()=>{if(panel.isConnected)panel.refreshPrediction();});return panel;}
function predictionPanel(fixture){if(primaryPage&&clubViewerOrigin())return commonPrediction(fixture);if(primaryPage){const a=el('a','archive-link','Проголосовать на основном сайте');a.href=predictionHost+'/?fixture='+encodeURIComponent(fixture.id);return card(head('Кто победит?'),a);}return choicePanel('prediction',fixture.id,[['ours',teamName()],['theirs',fixture.opponent]],'Ваш прогноз','Кто победит? Выбор сохраняется только в этом браузере; общих результатов голосования нет.');}
function mvpPanel(m){const candidates=publishedMvpCandidates(m);return candidates.length?choicePanel('mvp',m.id,candidates.map(n=>[n,'№'+n]),'Игрок матча','Ваш выбор из опубликованных номеров с результативными действиями. Локальная отметка, не официальный MVP и не общий рейтинг.'):null;}
function matchCover(title,detail){
 const copy=el('div','cover-copy',null,p(data||primaryPage?'Волейбол · '+teamName():'Волейбол','cover-kicker'),el('h1','',title),detail?p(detail,'cover-detail'):null);
 return el('div','match-cover',null,copy);
}
function countdownRow(remaining,caption){
 const labels=['дней','часов','мин','сек'];
 const clock=el('div','clock',null,...countdown(remaining).map((n,i)=>el('div','',null,el('strong','',String(n).padStart(2,'0')),el('span','',labels[i]))));
 return el('div','countdown-row',null,el('span','board-caption',caption),clock);
}
function matchHero(state,latest,fresh,pinned){
 const match=state.match,next=state.next,prep=state.preMatch;
 const hero=el('section','card hero'+(next||prep?' arena-prematch':''));
 if(prep){
  const toss=prep.state==='toss';
  const timing=preparationTiming(data,prep);
  const tagline=toss?'Предматчевая разминка · команды определяют первую подачу и стороны площадки.':'Ожидаем начала матча.';
  hero.append(matchCover(preMatchTitle(prep.state),tagline),
   el('div','board-body prematch-status',null,el('div','board-meta',null,el('span','status-pill',toss?'ЖЕРЕБЬЁВКА':'ОЖИДАНИЕ')),teams(teamName(),prep.opponent,null,timing?.fixture.logos),
   timing?p('По расписанию: '+date(timing.fixture.startAt),'board-caption'):null,
   timing?.fixture.competition?p(timing.fixture.competition,'fixture-competition'):null,
   timing?.remaining>0?countdownRow(timing.remaining,'До времени по расписанию'):null));
  return hero;
 }
 if(!next&&!latest&&!match){
  hero.append(matchCover('Матч-центр','Предстоящих матчей пока нет.'));
  return hero;
 }
 const board=el('div','board-body'),actions=el('div','board-actions');
 if(next){
  const waiting=state.mode==='waiting';
  hero.append(matchCover(waiting?'Ожидаем начала матча':'Следующий матч',date(next.startAt)));
  board.append(el('div','board-meta',null,el('span','status-pill',waiting?'ОЖИДАНИЕ':'ПРЕДСТОЯЩАЯ ВСТРЕЧА')),teams(teamName(),next.opponent,null,next.logos),...(next.competition?[p(next.competition,'fixture-competition')]:[]));
  if(waiting)board.append(p('Счёт появится после старта матча.'));
  else board.append(countdownRow(state.remaining,'До начала'));
  actions.append(calendarButton(next),shareFixture(next));if(!waiting)actions.append(fixtureDownload(next));
 }else{
  const game=latest?{...latest,status:'finished'}:match;
  const done=game.status==='finished',live=game.status==='live';
  const title=latest?'Последний результат':done?'Матч завершён':live?'Партия '+game.set:'Перерыв · партия '+game.set;
  const inTimeout=live&&fresh&&publicTimeoutRemaining(game)!==null;
  const status=done?'ФИНАЛ':!fresh?'ПОСЛЕДНИЙ СЧЁТ':inTimeout?'ТАЙМ-АУТ':live?'LIVE':'ПЕРЕРЫВ';
  const when=format(game.startedAt,{dateStyle:'long',...(game.id.startsWith('result_')?{timeZone:'UTC'}:{})});
  const badge=el('span','status-pill'+(live&&fresh&&!inTimeout?' live':''),testId?'ТЕСТ · '+status:status);
  const caption=el('span','board-caption',done?'Итог по партиям':'Партии '+game.setsWon.ours+':'+game.setsWon.theirs);
  const lineup=teams(teamName(),game.opponent,game,game.logos,{fresh});
  if(done){
   if(isSweepWin(game)){hero.classList.add('arena-sweep-hero');lineup.querySelector('.team.ours')?.prepend(arenaFlames());}
   hero.append(matchCover(title,when));
   board.append(el('div','board-meta',null,badge,caption),lineup);
  }else{
   hero.classList.add('broadcast');
   const header=el('div','broadcast-heading',null,badge,el('h1','',title));
   const cover=el('div','match-cover broadcast-cover',null,
    el('div','broadcast-header',null,header,p(when,'broadcast-date')),lineup);
   hero.append(cover);
   board.append(caption);
  }
  if(game.sets.length||live)board.append(sets(game));
  if(done)actions.append(resultDownload(game));actions.append(pinned&&!latest?shareFixture(game):shareMatch(game));
 }
 const shown=next?{id:next.id,opponent:next.opponent,startedAt:next.startAt,status:state.mode==='waiting'?'waiting':'upcoming'}:latest?{...latest,status:'finished'}:match;
 if(shown)actions.append(scoreboard.button({team:teamName(),match:shown,fresh,rehearsal:Boolean(testId)}));
 hero.append(board,actions);
 return hero;
}
// Keep the event/protocol CTA visible. Calendar, download, sharing and
// scoreboard are still native buttons; the disclosure provides one tab stop.
function compactClubHeroActions(hero){
 const actions=hero.querySelector('.board-actions');if(!actions)return;
 const secondary=[...actions.children].filter(button=>!button.matches('.day-action'));
 if(!secondary.length)return;
 const menu=el('details','v6-club-actions');
 const summary=el('summary','', 'Ещё действия');
 const controls=el('div','v6-club-action-items',null,...secondary);
 menu.append(summary,controls);actions.append(menu);
 menu.addEventListener('keydown',event=>{
  if(menu.open&&event.key==='Escape'&&!document.body.classList.contains('fan-fullscreen')){
   event.preventDefault();menu.open=false;summary.focus();
  }
 });
}
// A new score alone doesn't need to recreate the hero, logos or buttons.
 // Any change to identity, service, timeout visibility, freshness or sets
 // takes the ordinary render path. Rebind the existing full-screen control.
function liveHomeHero(state,latest,fresh,pinned,edition,presentation){
 const m=state.match;
 const signature=!pinned&&!latest&&edition==='live'&&['live','break'].includes(m?.status)?[
  shareLink,teamName(),m.id,m.scheduledId,m.opponent,m.startedAt,m.status,m.set,m.serve,fresh,
  publicTimeoutRemaining(m)===null,m.colors?.ours,m.colors?.theirs,m.logos?.ours,m.logos?.theirs,
  m.setsWon.ours,m.setsWon.theirs,JSON.stringify(m.sets),presentation.connectionLabel
 ]:null;
 if(signature&&liveHeroMemo?.node.isConnected&&signature.every((value,i)=>value===liveHeroMemo.signature[i])){
  const node=liveHeroMemo.node,trigger=node.querySelector('.scoreboard-toggle');
  if(scoreboard.updateTrigger(trigger,{team:teamName(),match:m,fresh,rehearsal:false})){
   for(const side of ['ours','theirs']){
    const score=node.querySelector('[data-score-side="'+side+'"]'),value=String(m.score[side]);
    if(score&&score.textContent!==value)score.textContent=value;
   }
   return node;
  }
 }
 const node=matchHero(state,latest,fresh,pinned);
 if(!pinned){
  dressHomeHero(node,presentation);
  if(primaryPage&&!testId&&clubViewerOrigin())compactClubHeroActions(node);
  if(primaryPage&&!testId&&['club','matchday'].includes(edition)&&!state.preMatch){
   node.classList.add('club-poster');
   const mark=el('img','day-club-mark');
   Object.assign(mark,{src:clubCrest,alt:'',width:112,height:141,decoding:'async'});
   mark.setAttribute('aria-hidden','true');
   const copy=node.querySelector('.day-copy'),title=copy?.querySelector('h1'),eyebrow=copy?.querySelector('.day-label');
   if(copy&&title){
    const fixture=state.next,series=fixture?.competition||media?.tournament?.name;
    title.textContent='Гимназия №26';
    if(eyebrow)eyebrow.textContent='ВОЛЕЙБОЛ · ЧЕЛЯБИНСК';
    const lockup=el('div','volley-club-lockup',null,mark,el('div','',null,eyebrow,title));
    copy.prepend(lockup);
    if(series)lockup.after(p(series,'volley-club-competition'));
   }
  }
 }
 liveHeroMemo=signature?{signature,node}:null;
 return node;
}
function updateHomeMoment(hero,edition,moment,spotlightKey){
 const old=hero.querySelector('.day-moment');
 if(!moment){old?.remove();return;}
 if(old?.dataset.momentKey===moment.key&&old.textContent===moment.title+' · '+moment.detail&&!spotlightKey){
  old.classList.remove('day-moment-enter');old.removeAttribute('role');return;
 }
 const ribbon=el('div','day-moment',null,el('strong','',moment.title),el('span','',' · '+moment.detail));
 ribbon.dataset.momentKey=moment.key;
 if(spotlightKey===moment.key){ribbon.setAttribute('role','status');ribbon.classList.add('day-moment-enter');}
 if(old)old.replaceWith(ribbon);
 else (edition==='live'?hero.querySelector('.day-stage')||hero:hero).append(ribbon);
}
function formPanel(rows){
 const recent=rows.slice(0,5);
 const list=el('ol','form-list');
 const names={win:'Победа',loss:'Поражение',draw:'Ничья'};
 for(const row of recent){
  const outcome=resultOutcome(row),label=names[outcome],score=row.setsWon.ours+':'+row.setsWon.theirs;
  const link=el('a','form-match '+outcome,null,el('span','form-outcome',label),el('strong','',score),el('span','form-opponent',row.opponent));
  link.href=resultLink(shareLink,row);
  const day=format(row.startedAt,{dateStyle:'long',...(row.id.startsWith('result_')?{timeZone:'UTC'}:{})});
  link.title=label+' · '+teamName()+' — '+row.opponent+' · '+score+' · '+day;
  link.setAttribute('aria-label',link.title);
  list.append(el('li','',null,link));
 }
 return el('section','card form-panel',null,head('Форма команды'),p('Последние встречи по дате','form-caption'),list);
}
const fixtureTarget=()=>new URL(shareLink).searchParams.get('fixture');
function selectedState(value,now=Date.now()){
 if(testId&&!fixtureTarget())return value?.match?{mode:value.match.status,match:value.match}:{mode:'empty'};
 const f=viewerFreshness(value,{connected,awaitingSnapshot,now}),options={allowPreMatch:f.transport&&!f.clockMismatch};
 const id=tab==='overview'?fixtureTarget():null;
 return id?fixtureState(value,id,now,options):portalState(value,now,options);
}
function archiveRows(items){return items.map(x=>{
 const outcome=resultOutcome(x),sweep=isSweepWin(x),label=outcome==='win'?(x.setsWon.theirs===0&&x.setsWon.ours>=2?'Сухая победа':'Победа'):outcome==='loss'?'Поражение':'Ничья';
 const dateText=format(x.startedAt,{dateStyle:'long',...(x.id.startsWith('result_')?{timeZone:'UTC'}:{})});
 const chips=el('div','result-sets',null,...x.sets.map((s,i)=>el('div','set-chip '+(s.ours>s.theirs?'won':s.ours<s.theirs?'lost':''),null,el('small','','Партия '+(i+1)),el('strong','',s.ours+':'+s.theirs))));
 return el('article','result-card '+outcome+(sweep?' arena-sweep':''),null,el('div','result-info',null,el('div','result-meta',null,el('span','result-date',dateText),el('span','outcome-label '+outcome,label)),el('h3','result-title',null,matchLink(x)),chips),el('div','result-total '+outcome,null,sweep?arenaFlames():null,outcome==='win'?glyph(sweep?'flame':'trophy'):null,el('strong','',x.setsWon.ours+':'+x.setsWon.theirs),el('small','',sweep?'Без потери партии':'Итог')));
 });}
function clubArchiveRows(items){return items.map(x=>{
 const outcome=resultOutcome(x);
 const score=x.setsWon.ours+':'+x.setsWon.theirs,day=format(x.startedAt,{dateStyle:'short',...(x.id.startsWith('result_')?{timeZone:'UTC'}:{})});
 const rival=(name,logo)=>el('span','v26-season-rival',null,teamIcon(name,logo),el('b','',name));
 const overview=el('a','archive-link v26-season-overview','Обзор');overview.href=resultLink(shareLink,x);
 overview.setAttribute('aria-label','Обзор: '+teamName()+' — '+x.opponent+', '+score);
 const node=el('article','v26-season-row',null,el('div','v26-season-meta',null,el('strong','',day),el('small','','Завершён')),
  rival(teamName(),clubCrest),el('strong','v26-season-score '+outcome,score),rival(x.opponent,x.logos?.theirs),overview);
 node.dataset.matchState='finished';return node;
 });}
function historicalMatchPanel(row,rows){
 let s;try{s=archiveMatchSummary(row);}catch{return card(head('Результат матча'),...archiveRows([row]),p('Подробная статистика недоступна.')); }
 const season=archiveSeason(row.startedAt),opponent=opponentHistory([row,...rows]).find(g=>g.rows.some(x=>x.id===row.id));
 const panel=card(head('Протокол матча','Завершён · '+season+' / '+(season+1)),el('div','historical-score',null,el('div','',null,el('strong','',teamName()),el('span','',row.setsWon.ours)),el('span','historical-divider',':'),el('div','',null,el('strong','',row.opponent),el('span','',row.setsWon.theirs))),p(format(row.startedAt,{dateStyle:'long',...(row.id.startsWith('result_')?{timeZone:'UTC'}:{})})),el('h3','','Счёт по партиям'),el('div','historical-sets',null,...s.sets.map(x=>el('div','historical-set',null,el('strong','','Партия '+x.number),el('span','',x.ours+' : '+x.theirs),p('Разница '+(x.margin>0?'+':'')+x.margin)))),el('div','historical-totals',null,el('strong','','Всего очков: '+s.points.ours+' : '+s.points.theirs),p('Разница очков: '+(s.margin>0?'+':'')+s.margin)),p('Опубликован счёт партий. Хронология розыгрышей, индивидуальные показатели и игровое время не опубликованы.'),el('div','fixture-actions',null,shareMatch(row),resultDownload(row),scoreboard.button({team:teamName(),match:{...row,status:'finished'},fresh:true})));
 if(isSweepWin(row)){const score=panel.querySelector('.historical-score');score.classList.add('arena-sweep-detail');score.prepend(arenaFlames());}
 if(opponent&&opponent.played>1)panel.append(el('h3','','Другие встречи с соперником'),p('По загруженным результатам: '+opponent.win+' побед · '+opponent.loss+' поражений'+(opponent.draw?' · '+opponent.draw+' ничьих':'')),...archiveRows(opponent.rows.filter(x=>x.id!==row.id).slice(0,5)));
 return panel;
}
function opponentsPanel(rows){
 const groups=opponentHistory(rows),panel=card(head('История противостояний',groups.length+' соперников'),p('Только загруженные матчи выбранного сезона. Разные названия команд не объединяются автоматически.'));
 const select=el('select','season-filter');select.setAttribute('aria-label','Соперник для сравнения');for(const [value,label] of [['','Выберите соперника'],...groups.map(g=>[g.key,g.opponent+' · '+g.played])]){const o=el('option','',label);o.value=value;select.append(o);}
 if(!groups.some(g=>g.key===opponentFilter))opponentFilter='';select.value=opponentFilter;
 const details=el('div','opponent-details');const render=()=>{const g=groups.find(x=>x.key===opponentFilter);details.replaceChildren(...(g?[el('div','fan-record',null,...[['Матчи',g.played],['Победы',g.win],['Поражения',g.loss],...(g.draw?[['Ничьи',g.draw]]:[])].map(([k,n])=>el('div','record-stat',null,el('strong','',n),el('small','',k)))),p('Партии: '+g.sets.ours+':'+g.sets.theirs+' · очки: '+g.points.ours+':'+g.points.theirs),...archiveRows(g.rows.slice(0,10)),g.rows.length>10?p('Показаны 10 последних встреч. Все загруженные матчи доступны в поиске.'):null].filter(Boolean):[p('Выберите команду, чтобы увидеть баланс встреч.')]));};
 select.onchange=()=>{opponentFilter=select.value;render();};panel.append(select,details);render();return panel;
}
function seasonCentre(rows,year){
 const seasons=seasonRecords(rows);
 if(!seasons.length)return null;
 const current=seasons.find(s=>String(s.year)===year)||seasons[0];
 const pct=(n,total)=>Math.round(n*100/total)+'%';
 const comparison=el('table','tournament-public-table');
 comparison.setAttribute('aria-label','Сравнение загруженных сезонов');
 comparison.append(el('thead','',null,el('tr','',null,...['Сезон','Матчи','В–П','Победы','Партии выиграны'].map(label=>{const cell=el('th','',label);cell.scope='col';return cell;}))),
  el('tbody','',null,...seasons.map(s=>el('tr',s===current?'own-team':'',null,...[s.year+'/'+String(s.year+1).slice(-2),s.played,s.wins+'–'+s.losses,pct(s.wins,s.played),pct(s.setsWon,s.setsPlayed)].map(v=>el('td','',v))))));
 const best=current.played>=seasonRecordMinMatches?current.bestSet:null;
 const points=current.played>=seasonRecordMinMatches?current.mostTeamPoints:null;
 const trend=el('ul','season-months',null,...current.months.map(m=>el('li','',null,el('span','',format(Date.parse(m.month+'-15T12:00Z'),{month:'long',year:'numeric'})),el('strong','',m.wins+' из '+m.played),el('meter','',pct(m.wins,m.played)))));
 [...trend.querySelectorAll('meter')].forEach((m,i)=>{m.min=0;m.max=current.months[i].played;m.value=current.months[i].wins;m.setAttribute('aria-label','Победы за месяц');});
 return card(head('Центр сезона',current.year+' / '+(current.year+1)),p('По загруженным результатам. Для сравнения сезонов загрузите их в архиве.'),el('div','table-wrap',null,comparison),el('h3','','Победы по месяцам'),trend,
  points?el('h3','','Рекорды по загруженным матчам'):null,
  best?p('Наибольший перевес в партии: +'+best.lead+' · '+(current.bestSetCount>1?'одинаковый перевес в '+current.bestSetCount+' партиях':best.ours+':'+best.theirs+' против '+best.opponent)):null,
  points?p('Больше всего очков нашей команды за матч: '+points.points+' · '+(points.count>1?'одинаковый итог в '+points.count+' матчах':'против '+points.opponent)):null,
  formPanel(filterArchiveSeason(rows,String(current.year))));
}
function resultsOverview(rows){const s=resultSummary(rows),key=rows[0]?.id+':'+s.streak,animate=key!==lastStreakKey;lastStreakKey=key;return el('div','fan-record',null,...[['Матчи',s.total],['Победы',s.win],...(s.total?[['Доля побед',Math.round(100*s.win/s.total)+'%']]:[]),['Поражения',s.loss],...(s.draw?[['Ничьи',s.draw]]:[])].map(([label,n])=>el('div','record-stat',null,el('strong','',n),el('small','',label))),s.streak>=2?el('div','record-streak'+(animate?' streak-enter':''),null,glyph('flame'),el('div','',null,el('strong','',s.streak+' подряд'),el('small','','Серия побед · по архиву'))):null);}
function resultsPanel(rows,full=false){
 const panel=card(head(full?'Результаты':'Последние результаты',full?'Загружено: '+rows.length:'Опубликованные матчи'));panel.classList.add('results-panel');
 const list=el('div','result-list'),count=p(''),more=el('button','archive-link','Показать ещё результаты');more.type='button';
 const renderRows=()=>{
  const found=full?searchArchive(rows,{query:resultQuery,season:seasonFilter,outcome:resultFilter}):rows;
  const chosen=full&&tournamentOnline()&&tournamentLinks&&tournamentFilter?tournamentArchiveView(found,tournamentLinks,{tournament:tournamentFilter}).matches.map(x=>x.row):found;
  count.textContent='Найдено '+chosen.length+' из '+rows.length+' загруженных матчей.';
  const render=archiveRows;
  list.replaceChildren(...(chosen.length?render(chosen.slice(0,full?resultLimit:5)):[p('Нет результатов по выбранному фильтру.')]));
  more.hidden=chosen.length<=resultLimit;
 };
 if(full){
  const filters=el('div','result-filters');filters.setAttribute('role','group');filters.setAttribute('aria-label','Фильтр результатов');
  for(const [key,label] of [['all','Все'],['win','Победы'],['loss','Поражения'],['draw','Ничьи']]){
   if(key==='draw'&&!rows.some(x=>resultOutcome(x)==='draw'))continue;
   const b=el('button','',label);b.type='button';b.dataset.filter=key;b.setAttribute('aria-pressed',String(resultFilter===key));b.onclick=()=>{resultFilter=key;resultLimit=40;draw();root.querySelector('[data-filter="'+key+'"]')?.focus({preventScroll:true});};filters.append(b);
  }
  const season=el('select','season-filter');season.setAttribute('aria-label','Спортивный сезон');
  for(const [value,label] of [['all','Все сезоны'],...[...new Set([...archiveSeasons(rows),...(archiveScope==='all'?[]:[Number(archiveScope)])])].sort((a,b)=>b-a).map(y=>[String(y),y+' / '+(y+1)])]){const o=el('option','',label);o.value=value;season.append(o);}
  if(![...season.options].some(o=>o.value===seasonFilter))seasonFilter='all';
  season.value=seasonFilter;season.onchange=()=>{selectArchiveSeason(season.value);root.querySelector('.season-filter')?.focus({preventScroll:true});};
  const search=el('input','archive-search');search.type='search';search.maxLength=200;search.value=resultQuery;search.placeholder='Поиск по сопернику';search.setAttribute('aria-label','Поиск по сопернику');
  const clear=el('button','archive-link','Очистить поиск');clear.type='button';clear.onclick=()=>{resultQuery='';resultLimit=40;search.value='';renderRows();search.focus();};
  search.oninput=()=>{resultQuery=search.value;resultLimit=40;renderRows();};count.setAttribute('role','status');
  more.onclick=()=>{resultLimit+=40;renderRows();};
  if(tournamentOnline()&&archiveTournamentSupported){
   const action=el('button','archive-link',tournamentLoading?'Проверяем связи…':tournamentLinks?'Обновить связи с турнирами':'Проверить связи с турнирами');
   action.type='button';action.disabled=tournamentLoading;action.onclick=()=>void loadTournamentLinks(filterArchiveSeason(rows,seasonFilter));
   panel.append(action);
   const options=tournamentLinks?tournamentArchiveView(filterArchiveSeason(rows,seasonFilter),tournamentLinks).options:[];
   if(options.length){
    const select=el('select','season-filter');select.setAttribute('aria-label','Турнир');
    const all=el('option','','Все турниры');all.value='';select.append(all);
    for(const t of options){
     const label=options.filter(x=>x.name===t.name).length>1?t.name+' · '+t.id:t.name;
     const item=el('option','',label);item.value=t.id;select.append(item);
    }
    select.value=tournamentFilter;
    select.onchange=()=>{tournamentFilter=select.value;resultLimit=40;renderRows();};
    panel.append(select);
   }
   if(tournamentStatusMessage)panel.append(p(tournamentStatusMessage));
  }
  panel.append(filters,season,el('div','archive-search-row',null,search,clear),count,p('Поиск по загруженным матчам. Сезон: сентябрь — август. Сводка выше относится к загруженным матчам выбранного сезона.'));
 }
 renderRows();panel.append(list);if(full)panel.append(more);
 else {const b=el('button','archive-link','Все результаты');b.type='button';b.onclick=()=>{tab='results';resultFilter='all';resultQuery='';resultLimit=40;draw();nav?.querySelector('[data-tab=matches]')?.focus();};panel.append(b);}
 return panel;
}
// Viewer effects are opt-in, local, and never run for stale or replayed snapshots.
let fanSound=false,fanVibration=false,fanAudio=null;
const soundSupported=()=>typeof (window.AudioContext||window.webkitAudioContext)==='function';
const vibrationSupported=()=>typeof window.navigator.vibrate==='function';
function fanEffectButton(kind){
 const sound=kind==='sound',supported=sound?soundSupported():vibrationSupported();
 if(!supported)return null;
 const enabled=sound?fanSound:fanVibration,b=el('button','archive-link fan-effect-toggle',(sound?'Звук':'Вибрация')+': '+(enabled?'вкл.':'выкл.'));
 b.type='button';b.dataset.effect=kind;b.setAttribute('aria-pressed',String(enabled));
 b.onclick=async()=>{
  if(sound){
   if(fanSound){fanSound=false;void fanAudio?.suspend().catch(()=>{});}
   else try{fanAudio??=new (window.AudioContext||window.webkitAudioContext)();await fanAudio.resume();fanSound=fanAudio.state==='running';}catch{fanSound=false;}
  }else{fanVibration=!fanVibration;if(!fanVibration)try{window.navigator.vibrate(0);}catch{}}
  const current=sound?fanSound:fanVibration;
  const control=root.querySelector('[data-effect="'+kind+'"]');
  if(control){control.textContent=(sound?'Звук':'Вибрация')+': '+(current?'вкл.':'выкл.');control.setAttribute('aria-pressed',String(current));}
 };
 return b;
}
function fanTimeoutPanel(m,fresh,now,onCourt=false){
 const seconds=fresh?publicTimeoutRemaining(m,now):null;if(seconds===null)return null;
 const t=m.timeout,name=t.side==='ours'?teamName():m.opponent;
 const logo=t.side==='ours'&&primaryPage&&!testId?clubCrest:m.logos?.[t.side];
 const clock=el('strong','fan-timeout-clock','0:'+String(seconds).padStart(2,'0'));
 clock.setAttribute('role','timer');clock.setAttribute('aria-label','Осталось времени');
 const bar=el('span','fan-timeout-progress');bar.style.setProperty('--timeout-left',String(seconds/30));bar.setAttribute('aria-hidden','true');
 const copy=el('div','fan-timeout-copy',null,el('span','fan-timeout-kicker','ПАУЗА · ПАРТИЯ '+m.set),el('h2','', 'Тайм-аут'),el('p','',name));
 if(Number.isInteger(t.remaining)){
  copy.append(el('small','fan-timeout-remaining','Тайм-аутов осталось: '+t.remaining));
 }
 const brand=el('div','fan-timeout-brand',null,teamIcon(name,logo));
 brand.setAttribute('aria-hidden','true');
 const panel=el('section','fan-timeout',null,onCourt?brand:null,copy,clock,bar);panel.toggleAttribute('data-on-court',onCourt);panel.dataset.side=t.side;panel.dataset.started=String(t.startedAt);panel.dataset.remaining=String(t.remaining);
 return panel;
}
function tickFanTimeout(match,fresh,now=Date.now()){
 const node=root.querySelector('.fan-timeout');if(!node)return;
 const left=fresh?publicTimeoutRemaining(match,now):null;
 if(left===null){draw();return;}
 const clock=node.querySelector('.fan-timeout-clock'),value='0:'+String(left).padStart(2,'0');
 if(clock.textContent!==value){clock.textContent=value;node.querySelector('.fan-timeout-progress').style.setProperty('--timeout-left',String(left/30));}
}
function commentaryPanel(m,fresh){
 const active=fresh&&publicTimeoutRemaining(m)!==null?m.timeout:null;
 if(active){
  const {headline,detail}=timeoutCommentary({matchId:m.id,set:m.set,startedAt:active.startedAt,side:active.side,team:teamName(),opponent:m.opponent,remaining:active.remaining,ourStreak:active.ownStreak});
  const moment=el('div','fan-commentary-moment',null,el('strong','fan-commentary-score',m.score.ours+':'+m.score.theirs),el('div','',null,el('strong','fan-commentary-title',headline),p(detail)));
  moment.dataset.side=active.side;
  const panel=card(head('LIVE-комментатор','Партия '+m.set),moment);
  panel.classList.add('fan-commentary');panel.dataset.match=m.id;panel.dataset.kind='timeout';return panel;
 }
 const c=liveCommentary(m,teamName());if(!c)return null;
 const event=m.events.at(-1);
 const variant=['matchPoint','setPoint','comeback'].includes(c.kind)?null:rallyCommentaryVariant({matchId:m.id,set:c.set,score:c.score,kind:c.kind,side:c.side,cleanAttack:event?.cleanAttack,notes:c.notes,eventKind:event?.kind,actor:event?.actor});
 const panel=card(head('LIVE-комментатор',fresh?'Партия '+c.set:'Последнее опубликованное событие'));
 panel.classList.add('fan-commentary');panel.dataset.match=m.id;panel.dataset.kind=c.kind;
 const moment=el('div','fan-commentary-moment',null,el('strong','fan-commentary-score',c.score),el('div','',null,el('strong','fan-commentary-title',c.headline),p(c.detail),variant?p(variant,'fan-commentary-variant'):null,...c.notes.map(n=>el('span','moment-note',n))));
 moment.dataset.side=c.side;panel.append(moment);
 if(c.initiative.total>=3){
  const meter=el('div','fan-initiative',null,el('span','ours'),el('span','theirs'));
  meter.children[0].style.flexGrow=String(c.initiative.ours);meter.children[1].style.flexGrow=String(c.initiative.theirs);
  meter.setAttribute('aria-hidden','true');
  panel.append(p('Последние '+c.initiative.total+' непрерывных розыгрышей'),meter,p(teamName()+' '+c.initiative.ours+' : '+c.initiative.theirs+' '+m.opponent));
 }
 if(['live','break'].includes(m.status)){const buttons=[fanEffectButton('sound'),fanEffectButton('vibration')].filter(Boolean);if(buttons.length)panel.append(el('div','board-actions',null,...buttons));}
 return panel;
}
let rallyBanner=null,rallyTimer;
function clearRallyBanner(){
 clearTimeout(rallyTimer);rallyBanner?.remove();rallyBanner=null;
}
function showRallyBanner(event,title,winner,score,set){
 clearRallyBanner();
 const variant=event.kind==='kill'?'attack':event.kind;
 const art=el('div','rally-fx-art',null,...Array.from({length:5},()=>el('i','rally-fx-stroke')));
 art.setAttribute('aria-hidden','true');
 const kicker=el('span','rally-fx-kicker','LIVE / РОЗЫГРЫШ');
 kicker.setAttribute('aria-hidden','true');
 const scoreline=el('span','rally-fx-scoreline',null,el('span','rally-fx-team',winner),el('strong','rally-fx-score',score));
 const meta=el('span','rally-fx-set','ПАРТИЯ '+set);
 meta.setAttribute('aria-hidden','true');
 const caption=el('div','rally-fx-caption',null,kicker,el('strong','rally-fx-title',title),scoreline,meta);
 const banner=el('aside','fan-rally-banner',null,art,caption);
 banner.dataset.rally=variant;banner.setAttribute('role','status');
 document.body.append(banner);rallyBanner=banner;
 rallyTimer=setTimeout(clearRallyBanner,2400);
}
function playFanFeedback(c,matchId){
 const match=data?.match;
 const event=match?.events?.at(-1);
 const ending=['set','match'].includes(c.kind);
 if(ending||c.drama)clearRallyBanner();
 const title=ending||c.drama?null:event?.set===c.set&&event?.score===c.score?rallyHighlight(event):null;
 if(title&&match.id===matchId&&!document.hidden&&tab==='overview'){
  const winner=event.side==='ours'?teamName():match.opponent;
  if(liveCourt&&root.contains(liveCourt.node))liveCourt.commentOnly(c);
  else showRallyBanner(event,title,winner,c.score,c.set);
 }

 const panel=root.querySelector('.fan-commentary');
 if(!panel||panel.dataset.match!==matchId||document.hidden||tab!=='overview')return;
 const special=['ace','kill','tip','block','set','match','matchPoint','setPoint','comeback'].includes(c.kind);
 if(!special)return;
 animateOnce(panel.querySelector('.fan-commentary-moment'),c.kind==='set'||c.kind==='match'?'pulse':'score',{duration:440});
 if(fanVibration&&vibrationSupported())try{window.navigator.vibrate(c.kind==='set'||c.kind==='match'?[80,60,120]:65);}catch{}
 if(fanSound&&fanAudio?.state==='running')try{
  const osc=fanAudio.createOscillator(),gain=fanAudio.createGain(),t=fanAudio.currentTime;
  osc.type='sine';osc.frequency.setValueAtTime(c.kind==='set'||c.kind==='match'?660:440,t);
  osc.frequency.setValueAtTime(880,t+.08);gain.gain.setValueAtTime(.035,t);gain.gain.exponentialRampToValueAtTime(.001,t+.22);
  osc.connect(gain);gain.connect(fanAudio.destination);osc.start(t);osc.stop(t+.23);
 }catch{}
}

function eventsPanel(m){const events=publicMatchMoments(m);return card(head('Ход матча','Последние '+events.length+' розыгрышей'),p('Только опубликованные события. Серии и смена лидера отмечаются по непрерывному видимому отрезку.'),...events.slice().reverse().map(e=>el('div','event',null,el('span','point-side '+e.side),el('strong','',e.score),el('div','',null,el('span','event-name',e.kind==='point'?'Очко без детализации':reasons[e.kind]),el('small','',(e.actor==='ours'?teamName():m.opponent)+(e.number==null?'':' · №'+e.number)+' · партия '+e.set+' · очко: '+(e.side==='ours'?teamName():m.opponent)),...e.notes.map(n=>el('span','moment-note',n))))));}
function matchDetails(match,fresh){
 const court=el('div','fan-court-panel');
 if(!mountPublicMatchCourt&&readPublicCourt(match.court))loadMatchCourt();
 const available=mountPublicMatchCourt?.(court,{match,team:teamName(),opponent:match.opponent,fresh});
 const momentum=publicMomentumPanel(document,match,teamName(),{fresh,rehearsal:Boolean(testId)});
 return [available?court:null,momentum,fresh&&match.status==='live'?liveVoice.panel:null,
  matchAnalytics(match,{fresh,rehearsal:Boolean(testId)}),match.events?.length?eventsPanel(match):null,publicBeginnerPanel(document)];
}

// Keep detailed tools out of the first screen. The current score, connection
// and real timeout stay outside this optional section, so they are always visible.
const liveMatchTabKey='teachapp:viewer-live-section:v1';
let liveMatchChoice=null;
try{liveMatchChoice=JSON.parse(window.sessionStorage.getItem(liveMatchTabKey)||'null');}catch{}
const liveDetailLabels={overview:'Обзор',stats:'Статистика',lineup:'Составы',timeline:'Ход матча'};
function liveLeaders(match){
 const candidates=['ours','theirs'].flatMap(side=>publicStatRows(match.stats||[],side).map(row=>({...row,side})));
 const items=[['Очки','points'],['Атаки','attack'],['Эйсы','ace'],['Блоки','block']].flatMap(([label,key])=>{
  const high=Math.max(0,...candidates.map(r=>r[key]));
  if(!high)return [];
  const all=candidates.filter(r=>r[key]===high),names=all.slice(0,3).map(r=>'№'+r.number+' · '+(r.side==='ours'?teamName():match.opponent));
  const row=el('article','volley-leader',null,el('span','',label),el('strong','',high),
   el('p','',names.join(' / ')+(all.length>3?' и ещё '+(all.length-3):'')));
  row.dataset.metric=key;return [row];
 });
 if(!items.length)return null;
 return el('section','card volley-leader-board',null,el('h2','','Лидеры матча'),
  el('div','volley-leader-grid',null,...items),p('По опубликованной индивидуальной статистике матча.','muted'));
}
const mobileMatchMedia=window.matchMedia?.('(max-width: 700px)');
function compactClubMatch(match){
 return Boolean(primaryPage&&!testId&&clubViewerOrigin()&&match?.court&&mobileMatchMedia?.matches);
}
mobileMatchMedia?.addEventListener?.('change',()=>{
 if(data&&root.isConnected&&root.querySelector('.live-detail-tabs'))draw();
});
function compactLineupRoster(match){
 const court=readPublicCourt(match.court),labels={ours:teamName(),theirs:match.opponent};
 if(!court)return null;
 const roster=el('div','v4-compact-rosters');
 for(const side of ['ours','theirs']){
  const line=court[side];
  const section=el('section','v4-compact-roster',null,el('h3','','На площадке · '+labels[side]));
  section.dataset.side=side;
  if(!line)section.append(p('Состав соперника не опубликован.'));
  else section.append(el('ol','',null,...line.map((number,i)=>{
   const identity=side==='ours'?identityView?.onCourt?.[i]:null;
   const photo=identity?.photo?el('img','v4-compact-profile'):null;
   if(photo){Object.assign(photo,{src:identity.photo,alt:'',width:36,height:42,loading:'lazy',decoding:'async',referrerPolicy:'no-referrer'});photo.onerror=()=>photo.remove();}
   const label=identity?.name??(number>=0?'Игрок №'+number:'Номер не опубликован');
   const row=el('li','',null,photo??el('b','v4-jersey',number>=0?number:'•'),
    el('div','',null,el('strong','',label),el('p','muted',['Зона '+(i+1),identity?.position].filter(Boolean).join(' · '))),
    i===0&&match.serve===side&&!match.timeout?el('small','v4-server-pill','Подача'):null);
   return row;
  })));
  roster.append(section);
 }
 const starting=identityView?.starting;
 if(starting?.some(Boolean)){
  const fold=el('details','v4-starting-roster',null,el('summary','','Стартовая шестёрка команды'));
  const listed=starting.flatMap((card,i)=>card?[el('li','','Позиция '+(i+1)+' · '+card.name)]:[]);
  if(listed.length<6)fold.append(p('Показаны только разрешённые к публикации карточки.'));
  fold.append(el('ol','',null,...listed));roster.append(fold);
 }
 return roster;
}
function liveMatchSections(match,fresh){
 const binding=viewerPageLink(shareLink),hasEvents=!!match.events?.length;
 const hasMomentum=!!publicMomentum(match,{fresh});
 const hasStats=!!match.stats?.length||hasEvents||hasMomentum;
 const compact=compactClubMatch(match);
 const studio=redesign()&&liveCourt?.node.hasAttribute('data-v26-match');
 const hasCourt=match.status==='live'&&fresh&&!!readPublicCourt(match.court);
 const demoCourt=Boolean(lab&&testId&&match.status==='live'&&fresh&&!hasCourt);
 const entries=studio?
  ['overview',...(hasStats?['stats']:[]),...(hasCourt?['lineup']:[]),...(hasEvents?['timeline']:[])]:
  ['overview',...(hasCourt||demoCourt?['lineup']:[]),...(hasStats?['stats']:[]),...(hasEvents&&!compact?['timeline']:[])];
 const saved=liveMatchChoice?.binding===binding&&liveMatchChoice.id===match.id?liveMatchChoice.section:null;
 const selected=entries.includes(saved)?saved:compact&&saved==='timeline'&&hasStats?'stats':'overview';
 const voice=fresh&&match.status==='live'?liveVoice.panel:null;
 if(entries.length===1){if(studio)liveCourt.setPremiumTabs(null);return [voice,publicBeginnerPanel(document)].filter(Boolean);}
 const select=section=>{
  if(!entries.includes(section)||section===selected)return;
  liveMatchChoice={binding,id:match.id,section};
  try{window.sessionStorage.setItem(liveMatchTabKey,JSON.stringify(liveMatchChoice));}catch{}
  draw();
  root.querySelector('[data-live-match-tab="'+section+'"]')?.focus({preventScroll:true});
  if(studio||window.matchMedia?.('(max-width: 700px)')?.matches){
   const destination=section==='overview'?root.querySelector('.live-court-board'):root.querySelector('#fan-match-panel');
   destination?.scrollIntoView?.({block:'start',behavior:'instant'});
  }
 };
 const tabs=el('div','live-detail-tabs');
 tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Разделы матча');
 if(compact&&!studio)tabs.dataset.compactSection=selected;
 for(const [index,key] of entries.entries()){
  const button=el('button','',key==='overview'?null:studio&&key==='timeline'?'Аналитика':compact&&key==='lineup'?'Состав':liveDetailLabels[key]);button.type='button';button.id='fan-match-tab-'+key;button.dataset.liveMatchTab=key;
  button.setAttribute('role','tab');button.setAttribute('aria-controls','fan-match-panel');
  if(key==='overview'){if(studio)button.textContent='Матч';else button.append(el('span','live-detail-tab-wide','Обзор'),el('span','live-detail-tab-phone','Матч'));}
  button.setAttribute('aria-selected',String(key===selected));button.tabIndex=key===selected?0:-1;
  button.onclick=()=>select(key);button.onkeydown=event=>{
   const n=event.key==='Home'?0:event.key==='End'?entries.length-1:event.key==='ArrowRight'?(index+1)%entries.length:event.key==='ArrowLeft'?(index-1+entries.length)%entries.length:null;
   if(n!==null){event.preventDefault();select(entries[n]);}
  };
  tabs.append(button);
 }
 const panel=el('div','live-detail-panel');panel.id='fan-match-panel';panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','fan-match-tab-'+selected);
 if(selected==='overview'&&!compact)panel.append(publicBeginnerPanel(document));
 if(selected==='stats'){
  const stats=['ours','theirs'].map(side=>statTable(match.stats||[],side,side==='ours'?teamName():match.opponent,match.id)).filter(Boolean);
  const analytics=matchAnalytics(match,{fresh,compact:true,rehearsal:Boolean(testId),broadcast:primaryPage&&!testId&&clubViewerOrigin()});
  for(const node of [analytics,liveLeaders(match),hasMomentum?publicMomentumPanel(document,match,teamName(),{fresh}):null,stats.length?el('div','details-grid',null,...stats):null].filter(Boolean))panel.append(node);
 }
 if(selected==='lineup'){
  const court=el('div','fan-court-panel');
  if(demoCourt)panel.append(p('Пример на вымышленных номерах. Текущая расстановка этого матча не опубликована.'));
  panel.append(court);
  const projected=demoCourt?lab.exampleCourt(match):match;
  if(mountPublicMatchCourt)mountPublicMatchCourt(court,{match:projected,team:teamName(),opponent:match.opponent,fresh});
  else loadMatchCourt();
  if(compact&&!demoCourt){const roster=compactLineupRoster(match);if(roster)panel.append(roster);}
 }
 if(selected==='timeline'){const chart=matchAnalytics(match,{fresh,compact:true});if(chart)panel.append(chart);panel.append(eventsPanel(match));}
 if(studio)liveCourt.setPremiumTabs(tabs);
 return [studio?null:tabs,panel,selected==='overview'&&(!compact||studio)?voice:null].filter(Boolean);
}

function reconnectButton(){const b=el('button','archive-link','Обновить соединение');b.type='button';b.onclick=()=>reconnectViewer?.();return b;}
function ageText(f){return f.clockMismatch?'Время устройства отличается от времени сервера.':f.age===null?'':('Последняя публикация: '+(f.age<60?f.age+' сек. назад':Math.floor(f.age/60)+' мин. назад'));}
const finalSeen=new Set();
function rememberFinal(id){
 if(finalSeen.has(id))return null;
 finalSeen.add(id);if(finalSeen.size>24)finalSeen.delete(finalSeen.values().next().value);
 return id;
}
function appendFinalCelebration(parts,match){
 if(!match||match.status!=='finished')return;
 const victory=match.setsWon.ours>match.setsWon.theirs;
 const final=el('div','fan-final fan-final-enter'+(victory?'':' neutral'),null,
  el('strong','',victory?'Победа!':'Матч завершён'),
  el('span','',teamName()+' — '+match.opponent+' · '+match.setsWon.ours+':'+match.setsWon.theirs));
 final.setAttribute('role','status');
 if(victory&&document.documentElement.dataset.motion==='full'&&motionAllowed()){
  const sparks=el('div','fan-sparks');sparks.setAttribute('aria-hidden','true');
  for(let i=0;i<16;i++){
   const n=el('i'),a=i*Math.PI/8;
   n.style.setProperty('--x',Math.round(Math.cos(a)*(80+(i%3)*20))+'px');
   n.style.setProperty('--y',Math.round(Math.sin(a)*(44+(i%3)*12))+'px');
   n.style.setProperty('--turn',(i%2?1:-1)*(45+i*17)+'deg');
   n.style.setProperty('--spark',['#ffbd68','#fbe4d0','#f8fafc','#ff779c'][i%4]);
   n.style.setProperty('--delay',(i%4)*35+'ms');
   sparks.append(n);
  }
  final.append(sparks);
 }
 parts.push(final);
}
function animatePublishedScore(m,changes,tabChanged){if(!tabChanged&&m&&m.status!=='finished'){for(const [side,kind] of Object.entries(changes)){const n=root.querySelector('[data-score-side="'+side+'"]');if(n){animateOnce(n,kind,{duration:320});if(kind==='score'){animateOnce(n.parentElement,'pulse',{duration:250});animateOnce(root.querySelector('.event'),'slide',{duration:220});}}}}}
function showOfflineSummary(){
 updateSupport(false);
 root.removeAttribute('data-loading');
 const {data:cached,savedAt}=summary;
 if(nav)nav.hidden=true;
 const announcer=document.getElementById('score-announcement');if(announcer)announcer.textContent='';
 const status=el('div','notice',null,el('strong','','Сохранённые данные · не LIVE'),p('Снимок от '+date(savedAt)+'. Текущий счёт и изменения расписания недоступны.'),reconnectButton());
 const score=cached.match&&card(head('Последний сохранённый счёт'),el('span','status-pill','ПОСЛЕДНИЙ СЧЁТ'),p(teamName()+' — '+cached.match.opponent),el('strong','',cached.match.score.ours+':'+cached.match.score.theirs),p('Партия '+cached.match.set+' · не обновляется'),scoreboard.button({team:teamName(),match:cached.match,fresh:false}));
 const fixtures=cached.schedule.filter(x=>x.startAt>Date.now()&&x.id!==cached.match?.scheduledId);
 const schedule=card(head('Сохранённое расписание'),...(fixtures.length?fixtures.map(x=>p(x.opponent+' · '+date(x.startAt))):[p('Предстоящих встреч в снимке нет.')]));
 const results=card(head('Сохранённые результаты'),...(cached.archive.length?cached.archive.slice(0,8).map(x=>p(x.opponent+' · '+x.setsWon.ours+':'+x.setsWon.theirs+' · '+date(x.startedAt))):[p('Сохранённых результатов нет.')]));
 if(connection.textContent!=='Нет актуальной связи')connection.textContent='Нет актуальной связи';connection.dataset.state='offline';
 root.replaceChildren(...[status,score,schedule,results].filter(Boolean));scoreboard.sync(root);watchFlames();
}
function clubPageIcon(kind){
 const paths={calendar:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2m4 0h2',
  chart:'M4 3v17h17M8 16v-4m4 4V8m4 8V5',rise:'M4 19l7-7 4 3 6-7m-6 0h6v6',
  together:'M5 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0m8 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M3 19v-2a4 4 0 0 1 4-4H9a4 4 0 0 1 4 4v2m1-6h3a4 4 0 0 1 4 4v2',
  target:'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20m0 5a5 5 0 1 0 0 10a5 5 0 1 0 0-10m0 4h.01',
  fair:'M12 2l8 3v7c0 5-4 8-8 10-4-2-8-5-8-10V5zM8 12l3 3 5-6',win:'M5 12l5 5L20 6',
  loss:'M6 6l12 12M18 6L6 18',draw:'M5 10h14m-14 4h14',
  pin:'M12 22S5 14 5 10a7 7 0 1 1 14 0c0 4-7 12-7 12zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  team:'M5 10h14v10H5zM3 10l9-7 9 7M10 20v-6h4v6',news:'M5 4h14v16H5zM8 8h8m-8 4h8m-8 4h5',
  trophy:'M7 3h10v5c0 4-2 6-5 6s-5-2-5-6V3ZM7 5H3v2c0 3 2 5 5 5m9-7h4v2c0 3-2 5-5 5M12 14v5m-5 2h10'};
 const n=document.createElementNS('http://www.w3.org/2000/svg','svg');
 n.setAttribute('viewBox','0 0 24 24');n.setAttribute('aria-hidden','true');n.setAttribute('class','v26-club-icon');
 const path=document.createElementNS(n.namespaceURI,'path');path.setAttribute('d',paths[kind]||paths.news);n.append(path);return n;
}
function mediaArtKind(item){
 const title=item.title.toLocaleLowerCase('ru');
 if(item.type==='achievement')return 'achievement';
 if(item.type==='result')return 'result';
 if(/(?:^|\s)трениров/u.test(title))return 'training';
 if(/(?:^|\s)(?:видео|видеозапись|запись матча|трансляция)(?:\s|[.:,]|$)/u.test(title))return 'video';
 if(/(?:^|\s)(?:положение|регламент|турнир|первенство)(?:\s|[.:,]|$)/u.test(title))return 'tournament';
 return item.type==='announcement'?'announcement':'news';
}
function mediaCover(kind,className){
 const shapes={
  announcement:['M18 75L65 31 200 29 234 75zM128 30v45M82 40l-25 35m114-35 22 35','M0 80h240'],
  result:['M25 14h190v53H25zM103 24h34v34h-34zM40 26h46v29H40zm114 0h46v29h-46z','M48 40h29m84 0h29m-65-5v10'],
  achievement:['M91 13h58v28c0 18-12 30-29 30S91 59 91 41zM91 22H72v9c0 11 8 18 20 18m57-27h19v9c0 11-8 18-20 18m-28 22v14m-19 0h38','M120 24l4 8 9 2-6 6 1 9-8-4-8 4 1-9-6-6 9-2z'],
  news:['M99 19l-26 8-18 25 18 11 14-16v33h66V47l14 16 18-11-18-25-26-8c-5 8-12 11-21 11s-16-3-21-11z','M94 41v27m52-27v27M113 42h14m-8 0v19'],
  training:['M26 70h186M36 17v60m158-60v60M36 25h158v29H36zm20 0v29m20-29v29m20-29v29m20-29v29m20-29v29m20-29v29m20-29v29M36 34h158m-158 10h158','M70 59l-12 17h24zM151 62l-10 14h20z'],
  video:['M38 26h115v49H38zM153 43l42-19v55l-42-19m-91-48h67v14m46 4 25-12','M91 38a13 13 0 1 0 0 26a13 13 0 1 0 0-26zM208 14l16-9m-17 28 24-3'],
  tournament:['M103 11l17 11 17-11 9 13-9 12m-27 0-17-12 10-13M120 36a20 20 0 1 0 0 40a20 20 0 1 0 0-40z','M120 43l4 8 9 2-6 6 1 7-8-4-8 4 1-7-6-6 9-2zM29 79h182']
 };
 const art=el('span',className);art.dataset.cover=kind;art.setAttribute('aria-hidden','true');
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 240 90');
 for(const [i,d] of shapes[kind].entries()){
  const curve=document.createElementNS(ns,'path');curve.setAttribute('d',d);curve.setAttribute('class','v26-media-shape-'+i);svg.append(curve);
 }
 art.append(svg);return art;
}
function seasonStats(rows){
 const {total,win,loss,draw}=resultSummary(rows);
 return el('section','card v26-season-stats',null,head('Статистика сезона'),
  el('dl','v26-season-metrics',null,...[['Матчи',total,'calendar'],['Победы',win,'win'],['Поражения',loss,'loss'],
   ...(draw?[['Ничьи',draw,'draw']]:[]),['Доля побед',Math.round(win*100/total)+'%','rise']].map(([label,value,icon])=>
    el('div','v26-season-metric',null,clubPageIcon(icon),el('dt','',label),el('dd','',value)))),
  p('По опубликованной части архива.'));
}
function seasonMatchFeature(fixture,preMatch=null){
 const rival=(name,logo)=>el('div','v26-feature-team',null,teamIcon(name,logo),el('strong','v26-match-rival-name',name));
 const open=el('a','v26-design-cta','В матч-центр');open.href=fixtureLink(shareLink,fixture.id);
 const clock=el('time','v26-feature-clock',format(fixture.startAt,{hour:'2-digit',minute:'2-digit'}));clock.dateTime=new Date(fixture.startAt).toISOString();
 const feature=el('section','card v26-next-match v26-season-feature',null,head('Ближайший матч'),
  el('span','v26-match-state','Предстоящий'),
  el('div','v26-feature-grid',null,rival(teamName(),clubCrest),
   el('div','v26-feature-date',null,fixture.competition?p(fixture.competition):null,
    p(format(fixture.startAt,{day:'numeric',month:'long',weekday:'short'})),clock,el('span','v26-feature-vs','VS'),
    preMatch?p(preMatchTitle(preMatch.state)):el('small','','Местное время')),rival(fixture.opponent,fixture.logos?.theirs),
   el('div','v26-feature-actions',null,open,calendarButton(fixture))));
 feature.dataset.matchState='upcoming';return feature;
}
function clubSeasonSchedule(rows){
 const upcoming=rows.filter(x=>x.startAt>=Date.now()).sort((a,b)=>a.startAt-b.startAt);
 const start=new Date();start.setHours(0,0,0,0);start.setDate(start.getDate()-((start.getDay()+6)%7));
 const days=Array.from({length:7},(_,i)=>{
  const day=new Date(start);day.setDate(day.getDate()+i);const iso=localDay(day.getTime());
  const fixture=upcoming.find(x=>localDay(x.startAt)===iso);
  const label=format(day.getTime(),{weekday:'short',day:'numeric',month:'long'});
  const node=el(fixture?'a':'span','v26-week-day',null,el('small','',format(day.getTime(),{weekday:'short'})),el('strong','',day.getDate()));
  node.setAttribute('aria-label',fixture?label+': '+fixture.opponent:label);
  if(fixture){node.href=fixtureLink(shareLink,fixture.id);node.dataset.fixture='';}
  if(iso===localDay(Date.now()))node.setAttribute('aria-current','date');
  return node;
 });
 const all=el('button','archive-link','Всё расписание');all.type='button';all.onclick=()=>openSpectatorTab('schedule',{focus:true});
 return el('section','card v26-season-schedule',null,head('Расписание'),el('div','v26-week-grid',null,...days),
  ...upcoming.slice(0,2).map(item=>{
   const when=el('time','',format(item.startAt,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}));
   when.dateTime=new Date(item.startAt).toISOString();
   const link=el('a','v26-rail-match v26-side-fixture',null,clubPageIcon('calendar'),
    el('span','v26-side-fixture-copy',null,el('strong','v26-match-rival-name',item.opponent),when));
   link.href=fixtureLink(shareLink,item.id);return link;
  }),all);
}
function clubStandingCard(hub){
 const group=hub.tournament?.find(g=>g.own);if(!group?.rows.length)return null;
 const button=el('button','archive-link','Вся таблица');button.type='button';button.onclick=()=>hub.choose('tournaments');
 return card(head('Турнирная таблица'),el('table','v26-standings',null,
  el('thead','',null,el('tr','',null,...['Место','Команда','Очки'].map(label=>{const th=el('th','',label);th.scope='col';return th;}))),
  el('tbody','',null,...group.rows.slice(0,8).map(row=>el('tr',row.own?'own-team':'',null,el('td','',row.place||'—'),
   el('td','',row.name),el('td','',row.points))))),button);
}
function clubFacts(hub,title='О команде'){
 const group=hub.tournament?.find(g=>g.own),standing=group?.rows.find(r=>r.own);
 const facts=[['Город','Челябинск','pin'],['Гимназия','№26','team'],['Сезон',hub.season?.replace(/^Сезон /u,''),'calendar'],
  ['Место в группе',standing?.place?String(standing.place):null,'chart'],['Турнир',hub.competition,'trophy']];
 return el('section','card v26-club-facts',null,head(title),el('dl','v26-facts-grid',null,
  ...facts.filter(([,value])=>value).map(([label,value,icon])=>el('div','',null,clubPageIcon(icon),el('dt','',label),el('dd','',value)))));
}
function clubHonors(hub,source){
 if(!source)return null;
 const records=(hub.achievements||[]).slice(0,4);
 for(const [i,article] of [...source.querySelectorAll('.volley-club-honor')].entries()){
  const award=records[i],badge=article.querySelector('.volley-medal');
  // Do not infer a medal from an unrelated number in a date or article body.
  const rank=String(award?.title??'').match(/(?:^|\s)([1-9]\d?)(?:-е|-ое)?\s+место(?=\s|[.,!?:;]|$)/iu)?.[1];
  if(rank){badge.textContent=rank;badge.setAttribute('aria-label',rank+' место');badge.dataset.rank=rank;}
  else{badge.replaceChildren(clubPageIcon('trophy'));badge.setAttribute('aria-hidden','true');}
  article.classList.add('v26-honor-card');article.querySelector('h3')?.classList.add('v26-match-rival-name');
 }
 source.classList.add('v26-honor-deck');return source;
}
const staffPanelVersions=new WeakMap();
const coachingWanted=()=>primaryPage&&!testId&&!!coachingAddress&&!!data&&connected&&!awaitingSnapshot&&
 tab==='teams'&&!document.hidden&&root.isConnected&&root.ownerDocument===globalThis.document;
const currentCoachingRows=()=>coachingWanted()&&coachingEpoch===mediaEpoch&&Date.now()<coachingExpiry?coachingRows:[];
function repaintCoachingStaff(){
 const panel=root.querySelector('#volley-team-coaches');
 if(panel){
  const next=coachStaffPanel(currentCoachingRows());
  if(staffPanelVersions.get(next)!==staffPanelVersions.get(panel))panel.replaceWith(next);
 }
}
async function refreshCoachingStaff(){
 if(!coachingWanted())return;
 // Continue rendering the most recent bounded response while a refresh is
 // pending. No localStorage, no estimate from the private owner or roster.
 if(Date.now()>=coachingExpiry)repaintCoachingStaff();
 if(coachingRequest||coachingEpoch===mediaEpoch&&Date.now()-coachingReadStamp<10000)return;
 const epoch=mediaEpoch,address=coachingAddress;
 coachingReadStamp=Date.now();coachingEpoch=epoch;coachingRequest={};
 try{
  const fresh=await fetchPublicCoachingStaff(address);
  if(epoch!==mediaEpoch||address!==coachingAddress||!coachingWanted())return;
  coachingRows=fresh;coachingExpiry=Date.now()+15000;
 }catch{
  if(epoch!==mediaEpoch||address!==coachingAddress)return;
  coachingRows=[];coachingExpiry=0;
 }finally{
  coachingRequest=null;
  if(epoch===mediaEpoch)repaintCoachingStaff();
 }
}
// The caller must pass a staff list from an explicitly published public projection.
// No private profile data or implicit author attribution.
function coachStaffPanel(staff=[]){
 const list=Array.isArray(staff)?staff.filter(r=>typeof r?.name==='string'&&r.name.trim()&&typeof r?.role==='string'&&r.role.trim()):[];
 const panel=el('section','card v26-coach-staff',null,head('Тренерский штаб'));
 panel.id='volley-team-coaches';staffPanelVersions.set(panel,JSON.stringify(list));
 if(!list.length){panel.append(p('Информация о тренерском штабе пока не опубликована.','v26-coach-empty'));return panel;}
 panel.append(el('div','v26-coach-grid',null,...list.map(r=>{
  const mark=el('span','v26-coach-mark',null,clubPageIcon('team'));mark.setAttribute('aria-hidden','true');
  if(r.photoUrl){const photo=el('img','v26-coach-photo');photo.alt='';photo.width=64;photo.height=64;photo.decoding='async';photo.loading='lazy';
   photo.addEventListener('load',()=>mark.classList.add('has-photo'),{once:true});
   photo.addEventListener('error',()=>{mark.classList.remove('has-photo');photo.remove();},{once:true});
   mark.append(photo);photo.src=r.photoUrl;
  }
  return el('article','v26-coach-card',null,mark,el('div','',null,el('span','v26-coach-role',r.role),el('strong','',r.name)));
 })));
 return panel;
}
function teamStudio(parts,profile,roster,hub){
 if(!redesign()||!profile.length){parts.push(roster,...profile.filter(Boolean));return;}
 const [banner,sectionNav,...sections]=profile;
 const honor=clubHonors(hub,sections.find(node=>node.classList.contains('volley-club-honors')));
 parts.push(banner,sectionNav,coachStaffPanel(hub.coachStaff),el('div','v26-team-studio',null,
  el('aside','v26-page-side',null,clubFacts(hub),honor)),roster,...sections.filter(node=>node!==honor));
}
const premiumFanTools={match:null,open:new Map(),shells:new Map()};
function compactPremiumFanTools(parts,matchId){
 const labels=[['fan-commentary','Комментатор'],['fan-live-audio','Аудиокомментарий'],['fan-reaction-panel','Поддержать команду']];
 const matches=parts.flatMap((node,index)=>{
  const panel=labels.find(([cls])=>node.classList.contains(cls));
  return panel?[{node,index,cls:panel[0],title:panel[1]}]:[];
 });
 if(!matches.length)return parts;
 if(premiumFanTools.match!==matchId){
  premiumFanTools.match=matchId;premiumFanTools.open.clear();premiumFanTools.shells.clear();
 }
 const group=premiumFanTools.group??=el('section','v26-live-tools');
 group.setAttribute('aria-label','Дополнительно к матчу');
 const activeSummary=group.contains(document.activeElement)?document.activeElement?.dataset.fanTool:null;
 const wrapped=matches.map(({node,cls,title})=>{
  let fold=premiumFanTools.shells.get(cls);
  if(!fold){
   const summary=el('summary','',title);summary.dataset.fanTool=cls;
   fold=el('details','v26-live-tool',null,summary);
   fold.open=premiumFanTools.open.get(cls)===true;
   fold.addEventListener('toggle',()=>{if(premiumFanTools.match===matchId)premiumFanTools.open.set(cls,fold.open);});
   premiumFanTools.shells.set(cls,fold);
  }
  if(fold.lastElementChild!==node){
   if(fold.childElementCount>1)fold.lastElementChild.replaceWith(node);else fold.append(node);
  }
  return fold;
 });
 // Reconcile rather than moving every panel on each score update. This keeps
 // the focused audio slider, native details, and reaction controls attached.
 for(const child of [...group.children])if(!wrapped.includes(child))child.remove();
 for(const [index,fold] of wrapped.entries())if(group.children[index]!==fold)group.insertBefore(fold,group.children[index]??null);
 if(activeSummary&&document.activeElement?.dataset.fanTool!==activeSummary)group.querySelector('[data-fan-tool="'+activeSummary+'"]')?.focus({preventScroll:true});
 const moved=new Set(matches.map(item=>item.index));
 return parts.flatMap((node,index)=>!moved.has(index)?[node]:index===matches[0].index?[group]:[]);
}
let awardStage=null;
function draw({celebrate=null,spotlightKey=null}={}){
 if(tab!=='overview'||!viewerFreshness(data,{connected,awaitingSnapshot}).fresh)stopV7();
 if(summary&&(Date.now()<summary.savedAt||Date.now()-summary.savedAt>=summaryLifetime)){summary=null;clearViewerSummary(viewerStorage);}
 if(summary&&!data){showOfflineSummary();return;}

 const now=Date.now(),pinned=tab==='overview'?fixtureTarget():null,state=selectedState(data,now),f=viewerFreshness(data,{connected,awaitingSnapshot,now}),stale=f.stale,modeChanged=lastMode!==state.mode;lastMode=state.mode;lastStale=stale;const fresh=f.fresh;
 paintedDay=localDay(now);
 const previous=lastPaintedMatch,current=data?.match;const changes=scoreChanges(previous,current);lastPaintedMatch=current?{id:current.id,set:current.set,status:current.status,score:{...current.score}}:null;
 const matchId=state.match?.id;
 if(!fixtureTarget()&&matchId&&matchId!==lastMatchId&&['live','break'].includes(state.mode))tab='overview';
 lastMatchId=matchId;
 const tabChanged=lastPaintedTab!==tab;lastPaintedTab=tab;
 const mount=parts=>{
  parts=parts.filter(Boolean);
  if(redesign()){
   root.dataset.volleySection=tab;
   root.toggleAttribute('data-volley-live-home',parts.some(node=>node.classList.contains('v26-home-live-rail')));
   updateSupport(fresh);
  }
  document.body.toggleAttribute('data-broadcast-layout',Boolean(liveCourt)&&parts.includes(liveCourt.node)&&liveCourt.node.matches('[data-view=live],[data-view=break],[data-view=replay],[data-view=stale]'));
  const focusedSearch=document.activeElement?.classList.contains('archive-search')?document.activeElement.getAttribute('aria-label'):null,selection=focusedSearch?[document.activeElement.selectionStart,document.activeElement.selectionEnd]:null;
  const rallyFocused=document.activeElement?.matches('.rally-slider,.rally-latest');
  const matchControl=root.contains(document.activeElement)?document.activeElement?.getAttribute('data-match-control'):null;
  const effectFocused=document.activeElement?.dataset.effect;
  const boardFocused=document.activeElement?.matches('.scoreboard-toggle');
   const focusedSelect=root.contains(document.activeElement)&&document.activeElement?.matches('select')?document.activeElement.getAttribute('aria-label'):null;
  if(testId){
   const u=new URL(shareLink);u.search='';u.hash='';
   const home=el('a','archive-link','К основному матч-центру');home.href=u.href;
   const notice=el('div','notice rehearsal-notice',null,el('strong','','ТЕСТОВЫЙ МАТЧ'),p(deviceTest?'На этом устройстве: счёт и расстановка берутся из твоего открытого тестового матча. '+(lab?'Остальные разделы используют вымышленные примеры.':'Реальный архив и публикации не загружаются.'):'Вымышленные команды, расписание, архив, новости и турниры. Эти записи не входят в реальные результаты.'),home);
   const courtIndex=parts.indexOf(liveCourt?.node);
   if(courtIndex>=0&&parts[courtIndex].matches('[data-view=live],[data-view=break],[data-view=replay],[data-view=stale]'))parts.splice(courtIndex+1,0,notice);
   else parts.unshift(notice);
  }
  const stamps=[p('Последнее обновление: '+format(data.updatedAt,{dateStyle:'short',timeStyle:'medium'}),'portal-updated')];
  if(f.live)stamps.push(p(ageText(f),'portal-age'));
  // Every tab has one accessible page heading, including direct archive routes.
   if(!parts.some(part=>part.matches('h1')||part.querySelector('h1')))parts.unshift(el('h1','visually-hidden',activeTabs().find(([key])=>key===tab)?.[1]||'Матч-центр'));
   const oldTimeout=root.querySelector('.fan-timeout'),newTimeout=parts.find(p=>p.classList.contains('fan-timeout'));
  if(oldTimeout&&newTimeout&&oldTimeout.dataset.started===newTimeout.dataset.started&&oldTimeout.dataset.side===newTimeout.dataset.side)parts[parts.indexOf(newTimeout)]=oldTimeout;
  if(!parts.some(part=>part===reactionDisplay?.node))reactionDisplay=null;
  const matchTabFocused=root.contains(document.activeElement)?document.activeElement?.dataset.liveMatchTab:null;
  if(liveCourt?.node.hasAttribute('data-v26-match')&&parts.includes(liveCourt.node))parts=compactPremiumFanTools(parts,matchId);
  const ordered=[...parts,el('div','publication-time',null,...stamps)];
  // Keep existing interactive cards attached across score updates.
  const keep=new Set(ordered);
  if(awardStage?.node&&!ordered.some(node=>node===awardStage.node||node.contains(awardStage.node)))awardStage=null;
  if(liveCourt&&!keep.has(liveCourt.node))liveCourt.suspend();
  for(const n of [...root.children])if(!keep.has(n))n.remove();
  for(let i=0;i<ordered.length;i++)if(root.children[i]!==ordered[i])root.insertBefore(ordered[i],root.children[i]??null);
   if(focusedSelect)[...root.querySelectorAll('select')].find(n=>n.getAttribute('aria-label')===focusedSelect)?.focus({preventScroll:true});
  if(matchTabFocused)([...root.querySelectorAll('[data-live-match-tab]')].find(n=>n.dataset.liveMatchTab===matchTabFocused)||root.querySelector('[data-live-match-tab][aria-selected=true]'))?.focus({preventScroll:true});
  scoreboard.sync(root);watchFlames();
  if(!v7Session&&!v7Pending&&liveCourt&&keep.has(liveCourt.node)&&f.fresh&&!f.clockMismatch){
   const request=new URL(shareLink).searchParams;
   const candidate=data?.match;
   if(candidate&&!request.has('archive')&&
      (request.has('match')?request.get('match')===candidate.id:state.match?.id===candidate.id)){
    updateV7(candidate,teamName(),{fresh:true,incremental:false});
   }
  }
  if(matchControl)[...root.querySelectorAll('[data-match-control]')].find(n=>n.getAttribute('data-match-control')===matchControl)?.focus({preventScroll:true});
  else if(rallyFocused)root.querySelector('.rally-slider')?.focus({preventScroll:true});
  if(effectFocused)root.querySelector('[data-effect="'+effectFocused+'"]')?.focus({preventScroll:true});
  if(boardFocused)root.querySelector('.scoreboard-toggle')?.focus({preventScroll:true});
  if(focusedSearch){const search=[...root.querySelectorAll('.archive-search')].find(n=>n.getAttribute('aria-label')===focusedSearch);if(search){search.focus({preventScroll:true});try{search.setSelectionRange(...selection);}catch{}}}
  if(tabChanged||modeChanged){
   root.querySelector('.match-cover')?.classList.add('cover-enter');
   enterGroup(root.children);
  }
 };
 root.toggleAttribute('data-loading',!data&&!received&&!problem&&!invalidLink);
 updateBrand();
 const connectionLabel=invalidLink?'Неверная ссылка':f.transport?(stale?'Счёт не обновляется':'На связи'):problem||received?'Нет актуальной связи':'Подключение…';
  if(connection.textContent!==connectionLabel)connection.textContent=connectionLabel;
  connection.dataset.state=fresh?'online':'offline';renderNav();
  // Announce changed published scores only, never on a heartbeat or stale data.
  const announcer=document.getElementById('score-announcement');if(announcer){
   const m=state.match,score=m?.status==='finished'?m.setsWon:m?.score;
   const label=fresh&&tab==='overview'&&score?(m.status==='finished'?'Итог по партиям':(m.status==='break'?'Перерыв, партия ':'Партия ')+m.set)+': '+teamName()+' '+score.ours+', '+m.opponent+' '+score.theirs:state.preMatch&&tab==='overview'?preMatchTitle(state.preMatch.state):'';
   if(announcer.textContent!==label)announcer.textContent=label;
  }
 if(!data){
  clearIdentityDisplay();
  document.body.removeAttribute('data-broadcast-layout');
  liveCourt?.suspend();
  reactionDisplay=null;
  const unpublished=received&&f.transport;
   const title=testId?'ТЕСТ · '+(unpublished?(deviceTest?'Матч не открыт на этом устройстве':'Эфир не опубликован'):'Подключение к тесту'):invalidLink?'Неверная ссылка':problem?'Страница недоступна':unpublished?'Страница пока не опубликована':'Матч-центр';
   const shell=el('section','card hero',null,matchCover(title,problem||(unpublished?'Тренер пока не опубликовал страницу команды.':'Подключаемся к трансляции…')));
  if(reconnectViewer&&(problem||received))shell.append(el('div','board-actions',null,reconnectButton()));
  root.replaceChildren(shell);scoreboard.sync(root);watchFlames();return;
 }
 const m=state.match,upcoming=data.schedule.filter(x=>x.id!==data.match?.scheduledId),merged=mergeLoadedArchive(fanResults(data),archiveRowsExtra),past=merged.rows;
 if(seasonFilter!=='all'&&seasonFilter!==archiveScope&&!archiveSeasons(past).map(String).includes(seasonFilter))seasonFilter='all';
 if(resultFilter==='draw'&&!past.some(x=>resultOutcome(x)==='draw'))resultFilter='all';const latest=state.result||(!pinned&&!state.next&&!state.preMatch&&!['live','break'].includes(state.mode)&&past[0]&&(!m||past[0].id!==m.id)?past[0]:null);
 const requestedIdentity=new URL(shareLink).searchParams;
 const matchingIdentity=!requestedIdentity.has('archive')&&(!requestedIdentity.has('match')||requestedIdentity.get('match')===data.match?.id);
 updateMatchIdentity(matchingIdentity?data.match:null,fresh&&!f.clockMismatch);
 const parts=[];if(stale||!f.transport)parts.push(el('div','notice',null,p(!f.transport?'Соединение восстанавливается. Показаны последние данные.':f.clockMismatch?'Проверьте часы устройства. Актуальность счёта не подтверждена.':'Данные давно не обновлялись. Связь со страницей есть, но тренер давно не отправлял счёт. Показан последний полученный счёт.'),reconnectButton()));
 if(merged.conflicts.length&&['overview','results'].includes(tab))parts.push(el('div','notice','В архиве найдены противоречивые записи ('+merged.conflicts.length+'). Они исключены из сводки, если нет актуального опубликованного результата.'));
 const awardsFor=game=>{
  if(game.status!=='finished'||game.spotlight?.kind!=='mvp'){awardStage=null;return null;}
  const team=teamName(),crest=primaryPage&&!testId?clubCrest:null;
  const identity=fresh&&game.id===data.match?.id?identityView?.mvp??null:null;
  const key=JSON.stringify([game.id,game.startedAt,game.spotlight,game.stats,team,game.opponent,game.colors,game.logos,crest,identity]);
  if(awardStage?.key!==key){
   const reveal=fresh&&!document.hidden&&motionAllowed()&&document.documentElement.dataset.motion==='full'&&
    (celebrate===game.id||spotlightKey!=null&&spotlightKey===homeMoment(game,team)?.key);
   awardStage={key,node:spectatorAwards(el,game,team,{crest,reveal:Boolean(reveal),identity})};
   const node=awardStage.node;
   if(reveal&&node)node.addEventListener('animationend',e=>{if(e.animationName==='award-card-in'&&e.target===node.querySelector('.sport-award:last-child'))delete node.dataset.reveal;});
  }
  return awardStage.node;
 };
 const hasCourt=game=>{
  if(!game)return false;
  if(!liveCourt){if(game.court||game.courtMotion)loadMatchCourt();return false;}
  const selection=liveMatchChoice?.binding===viewerPageLink(shareLink)&&liveMatchChoice.id===game.id?liveMatchChoice.section:null;
  const premium=redesign()&&['live','break'].includes(game.status);
  liveCourt.setVisible(!document.hidden&&!(!premium&&compactClubMatch(game)&&['lineup','stats','timeline'].includes(selection)));
  return liveCourt.update({match:game,team:teamName(),fresh,deviceTest,premium,test:Boolean(testId),
   clubIdentity:primaryPage||Boolean(testId&&clubViewerOrigin()),logos:{...game.logos,...(primaryPage&&!testId?{ours:clubCrest}:{})},
   competition:data?.schedule?.find(f=>f.id===game.scheduledId)?.competition,commentary:liveCommentary(game,teamName()),timeoutActive:fresh&&publicTimeoutRemaining(game,now)!==null});
 };
 const courtPrimary=game=>['live','break'].includes(game?.status);
 const primaryCourt=(game,share=shareMatch)=>{
  const input={team:teamName(),match:game,fresh,rehearsal:Boolean(testId)};
  const trigger=liveCourt.scoreboardActions.querySelector('.scoreboard-toggle');
  if(liveCourt.actions.dataset.match!==game.id||!trigger){
   liveCourt.actions.replaceChildren(...[share(game)].filter(Boolean));
   liveCourt.scoreboardActions.replaceChildren(...[scoreboard.button(input)].filter(Boolean));
   liveCourt.actions.firstElementChild?.classList.add('v3-match-share');
   liveCourt.actions.dataset.match=game.id;
   liveCourt.prepareActions();
  }else if(!scoreboard.updateTrigger(trigger,input))trigger.remove();
  liveCourt.updateTimeout(fanTimeoutPanel(game,fresh,now,true));
  return liveCourt.node;
 };
 const params=new URL(shareLink).searchParams,requested=params.get('archive')||params.get('match');
 if(requested&&tab==='overview'){
  const detailed=data.match?.id===requested&&!params.has('archive')?data.match:null;
  const row=params.has('archive')?directResult:detailed||past.find(x=>x.id===requested)||directResult;
  const back=el('a','archive-link','← Все матчи');back.href=viewerPageLink(shareLink);parts.push(back);
  const retry=el('button','archive-link','Проверить архивную запись');
  retry.type='button';retry.disabled=directBusy;retry.onclick=()=>void loadDirectArchive();
  const court=hasCourt(detailed);
  if(court&&courtPrimary(detailed))parts.push(primaryCourt(detailed));
  else{
   parts.push(fanTimeoutPanel(detailed,fresh,now),row?(detailed?matchHero({match:detailed},null,fresh,false):historicalMatchPanel(row,past)):card(p(directBusy?'Загрузка результата…':directError||'Результат не найден или снят с публикации.')));
   if(court){liveCourt.updateTimeout(null);liveCourt.actions.replaceChildren();liveCourt.scoreboardActions.replaceChildren();parts.push(liveCourt.node);}
  }
  if(!detailed&&(params.has('archive')||!past.some(x=>x.id===requested)))parts.push(retry);
  if(fresh&&reactionMatch(detailed))parts.push(reactionPanel(detailed));
  if(detailed){
   const award=awardsFor(detailed);
   if(award&&detailed.status==='finished'&&parts.at(-1)?.matches('.hero,.fan-final'))parts.push(el('section','volley-finish-studio',null,parts.pop(),award));
   else if(award)parts.push(award);
   if(celebrate===detailed.id)appendFinalCelebration(parts,detailed);
   const comment=commentaryPanel(detailed,fresh);if(comment)parts.push(comment);
   parts.push(...(court&&courtPrimary(detailed)?liveMatchSections(detailed,fresh):matchDetails(detailed,fresh)));
  }
  if(detailed?.stats.length&&!(court&&courtPrimary(detailed)))parts.push(...[statTable(detailed.stats,'ours',teamName(),detailed.id),statTable(detailed.stats,'theirs',detailed.opponent,detailed.id)].filter(Boolean));
  if(fresh&&detailed?.status==='finished'){const poll=mvpPanel(detailed);if(poll)parts.push(poll);}
  mount(parts);return;
 }
 if(mediaVisible()){
  const panel=mediaPanel();
  if(redesign()){
   if(tab==='news'||!media?.tournament)parts.push(redesignBanner(tab));
   else{
    const tournamentBanner=panel.querySelector('.tournament-hero');
    if(tournamentBanner){tournamentBanner.classList.add('v26-tournament-banner');v4BannerArt(tournamentBanner,'tournaments');}
   }
  }
  parts.push(panel);mount(parts);return;
 }
 const hub={team:teamName(),upcoming,past,dayLabel:date,coachStaff:currentCoachingRows(),
  match:m,mode:state.mode,isClub:primaryPage&&!testId,crest:primaryPage&&!testId?clubCrest:genericCrest,
  awardIdentity:fresh&&m?.status==='finished'&&m.id===data.match?.id&&identityView?.mvp?{matchId:m.id,profile:identityView.mvp}:null,
  competition:state.next?.competition||media?.tournament?.name,
  achievements:(media?.news??[]).filter(n=>n.type==='achievement').sort((a,b)=>b.date.localeCompare(a.date)),
  season:(()=>{const year=archiveSeason(state.next?.startAt??past[0]?.startedAt);return year===null?null:'Сезон '+year+'/'+String(year+1).slice(-2);})(),
  fixtureHref:id=>fixtureLink(shareLink,id),resultHref:row=>resultLink(shareLink,row),
  choose:key=>openSpectatorTab(key,{focus:true}),tournament:media?.tournament?clubTournamentGroups(media.tournament,teamName()):null};
 if(matchesTabs.includes(tab)){
  const title=tab==='schedule'?'Расписание':tab==='results'?'Результаты':'Матчи';
  parts.push(redesign()?redesignBanner('matches',title):el('header','sport-plain-banner',null,el('p','sport-eyebrow','Матч-центр'),el('h1','',title)),
   spectatorMatchNav(el,tab,key=>openSpectatorTab(key,{focus:true})));
 }
 if(tab==='matches'){
  if(m&&['live','break'].includes(m.status)){
   const active=el('a','sport-primary','Открыть матч-центр');active.href=resultLink(shareLink,m);
   const liveHero=matchHero({match:m},null,fresh,false);
   if(redesign())liveHero.dataset.matchState=fresh?'live':'stale';
   parts.push(liveHero,active);
  }else if(state.preMatch&&!redesign())parts.push(matchHero(state,null,fresh,false));
  else if(!redesign())parts.push(card(head('Сейчас матчей нет'),p('Новые встречи появятся в расписании.')));
  if(redesign()){
   const competitions=[...new Set(upcoming.map(x=>x.competition).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
   if(!competitions.includes(matchCompetitionFilter))matchCompetitionFilter='';
   const scopedUpcoming=matchCompetitionFilter?upcoming.filter(x=>x.competition===matchCompetitionFilter):upcoming;
   const next=scopedUpcoming.filter(x=>x.startAt>=now).sort((a,b)=>a.startAt-b.startAt)[0];
   const options=[['all','Все сезоны результатов'],...archiveSeasons(past).map(y=>[String(y),y+'/'+String(y+1).slice(-2)])];
   if(!options.some(([key])=>key===matchSeasonFilter))matchSeasonFilter='all';
   const season=options.length>1?fanSelect('Сезон матчей',options,matchSeasonFilter,value=>{matchSeasonFilter=value;draw();}):null;
   const rows=filterArchiveSeason(past,matchSeasonFilter);
   const competition=competitions.length>1?fanSelect('Турнир расписания',
    [['','Все турниры расписания'],...competitions.map(value=>[value,value])],matchCompetitionFilter,value=>{matchCompetitionFilter=value;draw();}):null;
   const nav=parts.find(node=>node.classList?.contains('sport-subnav'));
   if(nav&&(season||competition))nav.append(el('div','v26-matches-filters',null,season,competition));
   const archive=el('section','card v26-season-results',null,
    head('Матчи сезона'),...clubArchiveRows(rows.slice(0,6)),
    !rows.length?p('Опубликованных результатов пока нет.'):null);
   const more=el('button','archive-link','Все результаты');more.type='button';more.onclick=()=>hub.choose('results');archive.append(more);
   const featured=next&&(!m||!['live','break'].includes(m.status))?seasonMatchFeature(next,state.preMatch):null;
   const record=rows.length?seasonStats(rows):null;
   parts.push(el('div','v26-page-columns',null,el('div','v26-page-main',null,featured,archive),
    el('aside','v26-page-side',null,clubSeasonSchedule(scopedUpcoming),record,clubStandingCard(hub))));
  }
  mount(parts);return;
 }
 if(tab==='about'&&redesign()){
  const shortcut=(label,key)=>{const b=el('button','archive-link',label);b.type='button';b.onclick=()=>hub.choose(key);return b;};
  const story=el('section','card v26-about-identity',null,head('История команды'),
   p('Женская волейбольная команда гимназии №26, Челябинск.'),
   hub.competition?p(hub.competition):null,shortcut('Матчи команды','matches'));
  const values=el('section','card v26-about-values',null,head('На площадке'),
   el('div','v26-values-grid',null,...[['Команда','Поддерживать друг друга','together'],['Развитие','Учиться в каждом матче','rise'],
    ['Результат','Играть каждое очко','target'],['Уважение','Соблюдать правила','fair']].map(([label,text,icon])=>
     el('div','',null,clubPageIcon(icon),el('strong','',label),el('small','',text)))));
  const honors=clubHonors(hub,spectatorTeam(el,hub).find(node=>node.classList.contains('volley-club-honors')));
  if(primaryPage&&!testId&&clubViewerOrigin()&&!rosterUnavailable){
   if(rosterModule){
    if(!aboutPublishedRoster?.isConnected)aboutPublishedRoster=rosterModule.mountPublishedRoster(el,{
     origin:lab?.club===true?audienceOrigin:location.origin,preview:4,onViewAll:()=>hub.choose('teams')});
   }else loadPublishedSquad();
  }
  parts.push(redesignBanner('about'),el('div','v26-about-grid',null,story,values,honors,clubFacts(hub,'Ключевые факты')),
   aboutPublishedRoster,el('section','card v26-about-support',null,head('Болей за своих!'),
    shortcut('К матчам','matches'),shortcut('В матч-центр','overview')));
  mount(parts);return;
 }
 if(tab==='teams'||tab==='players'){
  const profile=tab==='teams'?spectatorTeam(el,hub):[];
  if(redesign()&&profile.length){
   const banner=redesignBanner('teams',null,[hub.competition,hub.season].filter(Boolean).join(' · ')||null);
   banner.id=profile[0].id;
   profile[0]=banner;
  }
  if(primaryPage&&!testId&&clubViewerOrigin()&&!rosterUnavailable){
   if(!redesign()&&profile.length)parts.push(profile.shift(),profile.shift());
   let roster;
   if(rosterModule){
    const fallback=[...(m?.court?.ours??[]),...publicStatRows(m?.stats||[],'ours').map(row=>row.number)];
    if(!livePublishedRoster?.isConnected)livePublishedRoster=rosterModule.mountPublishedRoster(el,{fallback,origin:lab?.club===true?audienceOrigin:location.origin});
    roster=livePublishedRoster;
   }else{
    loadPublishedSquad();
    roster=card(head('Игроки'),p('Загружаем опубликованный состав…'));
   }
   teamStudio(parts,profile,roster,hub);mount(parts);return;
  }
  if(profile.length){teamStudio(parts,profile,null,hub);mount(parts);return;}
  const rows=Object.fromEntries(['ours','theirs'].map(side=>[side,publicStatRows(m?.stats||[],side)]));
  parts.push(...spectatorPlayerList(el,{...hub,rows,active:spectatorPlayer?.id===m?.id?spectatorPlayer:null,
   onSelect:(side,number)=>{spectatorPlayer={id:m.id,side,number};},openStats:()=>openSpectatorTab('overview',{focus:true})}));
  mount(parts);return;
 }
 if(tab==='schedule'){parts.push(schedulePanel());mount(parts);return;}
 if(tab==='results'){checkTournamentSupport();if(past.length||archiveScope!=='all')parts.push(seasonCentre(past,seasonFilter),resultsOverview(filterArchiveSeason(past,seasonFilter)),resultsPanel(past,true),opponentsPanel(filterArchiveSeason(past,seasonFilter)));else parts.push(el('section','card empty',null,el('h2','','Результаты'),p('Опубликованных результатов пока нет.')));parts.push(archiveControls());mount(parts);return;}
 if(pinned){const back=el('a','archive-link','← Все матчи');back.href=viewerPageLink(shareLink);parts.push(back);if(state.mode==='unavailable'){parts.push(card(head('Встреча недоступна'),p('Эта встреча больше не опубликована в расписании или текущем матче. Проверьте общий раздел результатов.')));mount(parts);return;}}
 const homeState=latest?{...state,match:null,result:latest}:state;
 const edition=homeEdition(homeState,now);
 const court=!latest&&hasCourt(m),courtHome=court&&courtPrimary(m);
 let hero=courtHome?null:liveHomeHero(state,latest,fresh,pinned,edition,{el,state:homeState,edition,team:teamName(),past,href:shareLink,
  fixtureHref:id=>fixtureLink(shareLink,id),connectionLabel,now,rehearsal:Boolean(testId)});

 let compactHome=[];
 if(redesign()&&!pinned){
  const active=!latest&&['live','break'].includes(m?.status)?m:null;
  const cards=homeRedesign(state,active,latest||(!state.next&&m?.status==='finished'?m:null));
  if(active&&compactClubLayout?.matches)compactHome=cards;
  else parts.push(...cards);
  const nextCard=cards[0].querySelector('.v26-design-next');
  if(hero&&nextCard&&state.next&&!active&&!state.preMatch){
   const actions=hero.querySelector('.board-actions'),clock=hero.querySelector('.countdown-row');
   if(clock)nextCard.append(clock);
   if(actions){
    // Use the fixture CTA from the redesigned card, not the old duplicate.
    actions.querySelector('.day-action')?.remove();
    if(actions.childElementCount)nextCard.append(actions);
   }
   if(state.mode==='waiting')nextCard.append(p('Счёт появится после старта матча.','v26-fixture-note'));
   nextCard.id='volley26-home-match';
   hero=null;
  }else if(courtHome||hero)(courtHome?liveCourt.node:hero).id='volley26-home-match';
  const subheading=hero?.querySelector('h1');
  if(subheading){
   const heading=el('h2','v26-match-heading');
   heading.append(...subheading.childNodes);subheading.replaceWith(heading);
  }
 }
 if(courtHome){
  parts.push(primaryCourt(m,pinned?shareFixture:shareMatch));
  if(redesign()&&!pinned){
   const side=homeClubRail(hub);
   side.classList.add('v26-home-live-rail');
   parts.push(side);
  }
 }else{
  parts.push(hero);
  if(court){liveCourt.updateTimeout(null);liveCourt.actions.replaceChildren();liveCourt.scoreboardActions.replaceChildren();parts.push(liveCourt.node);}
  if(tab==='overview')parts.push(fanTimeoutPanel(m,fresh,now));
 }
 parts.push(...compactHome);
 if(!latest&&m?.status==='finished'){
  const award=awardsFor(m),heroIndex=parts.indexOf(hero);
  if(award&&heroIndex>=0)parts.splice(heroIndex,1,el('section','volley-finish-studio',null,hero,award));
  else if(award)parts.push(award);
 }
 if(!['live','break'].includes(m?.status)&&!pinned&&!(!latest&&m?.status==='finished'))parts.push(spectatorOverview(el,hub));
 const predictionFixture=(state.mode==='upcoming'&&!state.preMatch)?state.next?.id:null;
 if(localFanCard&&(predictionFixture||localFanCard.enabled()))parts.push(localFanCardPanel(document,localFanCard,{
  snapshot:data,fixtureId:predictionFixture,team:teamName(),confirmed:f.transport&&!f.clockMismatch
 }));
 const moment=!pinned&&fresh&&!f.clockMismatch&&['live','final'].includes(edition)?homeMoment(m,teamName()):null;
 if(hero)updateHomeMoment(hero,edition,moment,spotlightKey);
 if(!pinned&&['club','final'].includes(edition)){
  const news=editionNews(el,media?.news,()=>openSpectatorTab('news',{focus:true}));
  const slot=el('div','day-news-slot',null,news);slot.hidden=!news;parts.push(slot);
 }
 if(!latest&&m){const comment=commentaryPanel(m,fresh);if(comment)parts.push(comment);}
 if(fresh&&!latest&&reactionMatch(m)){
  const reaction=reactionPanel(m);
  if(redesign()&&reaction)reaction.id='volley26-fan-reaction';
  parts.push(reaction);
 }
 if(fresh&&state.mode==='upcoming'&&state.next)parts.push(predictionPanel(state.next));
  else if(fresh&&primaryPage&&clubViewerOrigin()&&m?.scheduledId)parts.push(commonPrediction({id:m.scheduledId,opponent:m.opponent}));
 if(m?.id===celebrate||latest?.id===celebrate)appendFinalCelebration(parts,current);
 if(fresh&&!latest&&m?.status==='finished'){const poll=mvpPanel(m);if(poll)parts.push(poll);}
 const liveSections=!latest&&m&&['live','break'].includes(m.status);
 if(testId&&m?.status==='live'&&fresh&&!m.court)parts.push(el('div','notice',null,p('Расстановка ещё не опубликована. Тестовый счёт доступен без схемы площадки.')));
 if(!latest&&m)parts.push(...(liveSections?liveMatchSections(m,fresh):matchDetails(m,fresh)));
 if(liveSections&&!pinned&&primaryPage&&!testId&&clubViewerOrigin()&&!(redesign()&&courtHome)&&
    (upcoming.length||past.length||hub.tournament?.some(group=>group.rows?.some(row=>row.own)))){
  const clubhouse=spectatorOverview(el,hub);clubhouse.classList.add('v7-live-club-summary');parts.push(clubhouse);
 }
 if(!liveSections&&!pinned&&!latest&&m?.status==='finished')parts.push(spectatorOverview(el,hub));
 if(!liveSections&&!pinned&&past.length){
  const season=archiveSeason(now),rows=filterArchiveSeason(past,season);
  const record=el('section','card record-panel',null,head('Сезон '+season+'/'+String(season+1).slice(-2)),p('По опубликованным результатам','form-caption'),resultsOverview(rows));
  parts.push(el('div','club-overview',null,formPanel(past),record));
 }
 if(!liveSections&&!latest&&m?.stats.length)parts.push(el('div','details-grid',null,...[statTable(m.stats,'ours',teamName(),m.id),statTable(m.stats,'theirs',m.opponent,m.id)].filter(Boolean)));
 if(!liveSections&&!pinned&&past.length&&
    !(primaryPage&&!testId&&clubViewerOrigin()&&parts.some(section=>section?.querySelector('.sport-results-mini'))))parts.push(resultsPanel(past));
 mount(parts);
 animatePublishedScore(m,changes,tabChanged);
}
let shareLink=location.href;
const noticeControl=document.getElementById('fan-notices'),noticeBar=document.getElementById('fan-notice'),noticeSeen=new Set();
let noticeScope=null;
try{noticeScope=viewerTarget(location.href).testId??null;}catch{}
const noticeStorage=noticeScope&&viewerStorage?{
 getItem:key=>viewerStorage.getItem('rehearsal:'+noticeScope+':'+key),
 setItem:(key,value)=>viewerStorage.setItem('rehearsal:'+noticeScope+':'+key,value)
}:viewerStorage;
let noticePrefs=readViewerNotices(noticeStorage);
function hideFanNotice(){if(noticeBar){noticeBar.hidden=true;noticeBar.textContent='';}}
function showFanNotices(events){if(!noticePrefs.length||!noticeBar)return;const fresh=events.filter(event=>noticePrefs.includes(noticeKind(event))&&rememberFanNotice(noticeSeen,event));if(!fresh.length)return;noticeBar.textContent=fresh.map(x=>x.text).join(' · ');noticeBar.hidden=false;}
function checkFanReminder(){const fresh=viewerFreshness(data,{connected,awaitingSnapshot});if(noticePrefs.includes('reminder')&&fresh.fresh&&!fresh.clockMismatch)showFanNotices([fanNoticeReminder(data)]);}
const noticeOptions=document.getElementById('fan-notice-options');
if(noticeOptions)for(const [kind,title] of Object.entries(viewerNoticeKinds)){
 const input=el('input');input.type='checkbox';input.checked=noticePrefs.includes(kind);
 input.onchange=()=>{noticePrefs=input.checked?[...noticePrefs,kind]:noticePrefs.filter(k=>k!==kind);writeViewerNotices(noticeStorage,noticePrefs);hideFanNotice();checkFanReminder();};
 noticeOptions.append(el('label','',null,input,el('span','',title)));
}
const brand=document.querySelector('.brand'),brandMark=document.getElementById('fan-brand-mark'),favicon=document.getElementById('fan-favicon');
const arenaVisibility=()=>document.documentElement.toggleAttribute('data-arena-suspended',document.hidden);
arenaVisibility();document.addEventListener('visibilitychange',arenaVisibility);
// The club's domain always belongs to the club, even on a deep-linked
// match or an explicitly addressed feed. Match labels still use teamName().
const clubViewerOrigin=()=>lab?.club===true||location.origin===siteIdentity.origin;
const siteIdentity=Object.freeze({origin:'https://live.myteachapp.ru',name:'Гимназия №26',context:'Волейбол · Челябинск'});
function updateBrand(){
 const club=clubViewerOrigin()||primaryPage&&!testId;
 const name=club?siteIdentity.name:teamName();
 document.body.toggleAttribute('data-volley-redesign',redesign());
 updateSupport(viewerFreshness(data,{connected,awaitingSnapshot}).fresh);
 document.body.dataset.identity=club?'volley26':'guest';
 const contextLabel=club?siteIdentity.context:'Волейбольный матч-центр';
 for(const id of ['brand-context','footer-context']){
  const context=document.getElementById(id);const caption=redesign()&&id==='brand-context'?'Волейбольная команда гимназии №26 · Челябинск':contextLabel;
  if(context&&context.textContent!==caption)context.textContent=caption;
 }
 for(const id of ['brand-team','footer-team']){const n=document.getElementById(id);if(n){const label=redesign()&&id==='brand-team'?'VOLLEY26':name;if(n.textContent!==label)n.textContent=label;}}
 const title=name+' — волейбольный матч-центр';
 if(document.title!==title)document.title=title;
 if(brand)brand.setAttribute('aria-label',name+' — матч-центр');
 const crest=club?clubCrest:genericCrest;
 if(brandMark&&brandMark.src!==crest)brandMark.src=crest;
 if(favicon&&favicon.href!==crest)favicon.href=crest;
 const description=document.querySelector('meta[name="description"]');
 if(description)description.content='Волейбол: '+name+'. Прямой счёт, расписание встреч и результаты по партиям.';
}
const supportControl=document.getElementById('volley26-support');
const supportNote=document.getElementById('volley26-support-note');
function closeSupportNote(){if(supportNote)supportNote.hidden=true;supportControl?.setAttribute('aria-expanded','false');}
function updateSupport(fresh){
 if(!supportControl)return;
 supportControl.hidden=!redesign();
 const active=Boolean(fresh&&reactionMatch(data?.match));
 supportControl.dataset.reactionState=active?'live':'info';
 if(active)closeSupportNote();
}
supportControl?.addEventListener('click',()=>{
 if(supportControl.dataset.reactionState==='live'){
  let target=root.querySelector('#volley26-fan-reaction');
  if(!target&&tab!=='overview'){openSpectatorTab('overview');target=root.querySelector('#volley26-fan-reaction');}
  if(target){
   const fold=target.closest('.v26-live-tool');if(fold)fold.open=true;
   closeSupportNote();focusViewerSection(target);return;
  }
 }
 if(!supportNote)return;
 if(!supportNote.hidden){closeSupportNote();return;}
 if(supportControl.dataset.reactionState==='live'){
  const open=el('a','archive-link','Перейти к текущему матчу');
  open.href=viewerPageLink(shareLink);
  supportNote.replaceChildren('Реакции доступны в текущем матче. ',open);
 }else supportNote.textContent=!connected&&(received||summary||data)?
  'Нет актуального соединения. Реакции доступны во время LIVE-матча.':'Реакции доступны во время LIVE-матча. Сейчас отправить реакцию нельзя.';
 supportNote.hidden=false;supportControl.setAttribute('aria-expanded','true');
});
supportControl?.addEventListener('keydown',e=>{if(e.key==='Escape')closeSupportNote();});
supportNote?.addEventListener('keydown',e=>{if(e.key==='Escape'){closeSupportNote();supportControl?.focus();}});

const motionControl=document.getElementById('fan-motion');
function viewerMotion(value){const v=normalizeMotion(value);if(v!=='full')stopV7();document.documentElement.dataset.motion=v;if(motionControl){motionControl.textContent='Анимации: '+motionModes[v];motionControl.setAttribute('aria-label','Анимации: '+motionModes[v]+'; нажмите для смены режима');}try{window.localStorage.setItem('teachapp:viewer-motion',v);}catch{}}
try{viewerMotion(window.localStorage.getItem('teachapp:viewer-motion'));}catch{viewerMotion('full');}
if(motionControl)motionControl.onclick=()=>{const modes=['full','subtle','off'];viewerMotion(modes[(modes.indexOf(document.documentElement.dataset.motion)+1)%3]);};
const theme=document.getElementById('theme');
function setTheme(value){document.documentElement.dataset.theme=value;const label=value==='light'?'Включить тёмную тему':'Включить светлую тему';if(theme){theme.setAttribute('aria-label',label);theme.title=label;}const color=document.querySelector('meta[name="theme-color"]');if(color)color.content=value==='light'?'#f5f2ef':'#060d19';try{window.localStorage.setItem('teachapp:viewer-theme',value);}catch{}}
try{setTheme(window.localStorage.getItem('teachapp:viewer-theme')==='light'?'light':'dark');}catch{setTheme('dark');}
if(theme)theme.onclick=()=>setTheme(document.documentElement.dataset.theme==='light'?'dark':'light');
const share=document.getElementById('share');
if(share)share.onclick=async()=>{if(invalidLink)return;try{if(window.navigator.share){await window.navigator.share({title:teamName()+' — матчи и результаты',url:shareLink});return;}await window.navigator.clipboard.writeText(shareLink);share.dataset.copied='true';share.setAttribute('aria-label','Ссылка скопирована');setTimeout(()=>{delete share.dataset.copied;share.setAttribute('aria-label','Поделиться ссылкой');},1500);}catch(e){if(e.name==='AbortError')return;let input=document.querySelector('.share-fallback');if(!input){input=el('input','share-fallback');input.readOnly=true;input.setAttribute('aria-label','Ссылка для копирования');root.before(input);}input.value=shareLink;input.focus();input.select();}};
try{
 const target=viewerTarget(location.href);
 if(target.testId&&!lab&&!(target.deviceTest&&location.protocol==='https:')){const notice=el('div','notice',null,el('h2','','Тестовый матч доступен на закрытом стенде'));root.replaceChildren(notice);throw Error('rehearsal-disabled');}
 primaryPage=target.primary;testId=target.testId||null;deviceTest=target.deviceTest===true;shareLink=target.share;if(brand){const u=new URL(shareLink);if(testId)u.search='';brand.href=testId?u.href:viewerPageLink(shareLink);}if(testId)document.body.dataset.rehearsal='true';updateBrand();
 if(shareLink!==location.href){try{window.history.replaceState(window.history.state,'',shareLink);}catch{}}
 archiveAddress=target.address;mediaAddress=testId?'':mediaTarget(target.address);
 coachingAddress=target.primary&&!testId?coachingStaffTarget(target.address):'';
 summaryAllowed=target.primary&&!testId;
 if((target.primary||testId)&&viewerStorage)localFanCard=createLocalFanCard({storage:viewerStorage,scope:testId?'rehearsal:'+testId:'gym26-primary'});
 function settleFanCard(snapshot,confirmed){
  if(!localFanCard||!confirmed)return;
  // A local storage failure must never interrupt the public read-only feed.
  try{localFanCard.observe(snapshot,{confirmed:true});}catch{}
 }

 if(summaryAllowed){
  summary=readViewerSummary(viewerStorage);
  const scope=new URL('./',location.href);
  if(clubViewerOrigin()||scope.pathname.endsWith('/live/')){
   const manifest=el('link');manifest.rel='manifest';manifest.href=new URL('fan-viewer.webmanifest',scope).href;document.head.append(manifest);
   mountViewerInstall(window,document);
  }
 }

 let stream=null,current=null,generation=0,closed=false,retryTimer=null;
 function clearRetry(){if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null;}}
 function useOfflineSummary(){
  liveVoice.stop();hideFanNotice();
  if(summaryAllowed){summary=readViewerSummary(viewerStorage);data=null;resetArchive();}
 }
 function localTestFeed(){
  let open=true,previousRaw,snapshot;const handlers={};
  const source={addEventListener:(type,fn)=>{handlers[type]=fn;},close:()=>{
   open=false;clearTimeout(first);clearInterval(beat);window.removeEventListener('storage',change);
  }};
  const emit=()=>{if(!open)return;try{
   const raw=viewerStorage?.getItem(rehearsalStorageKey)??null;
   if(raw!==previousRaw){previousRaw=raw;snapshot=localRehearsalSnapshot({getItem:()=>raw},testId);}
   handlers.put?.({type:'put',data:JSON.stringify({path:'/',data:snapshot?{...snapshot,updatedAt:Date.now()}:null})});
  }catch{source.onerror?.();}};
  const change=e=>{if(e.storageArea===viewerStorage&&(e.key===rehearsalStorageKey||e.key===null))emit();};
  const first=setTimeout(()=>{if(open){source.onopen?.();emit();}},0),beat=setInterval(emit,15000);
  window.addEventListener('storage',change);return source;
 }
 function startStream(){
  if(closed)return;stopV7();liveVoice.stop();clearRetry();stream?.close();current=null;const token=++generation;connected=false;awaitingSnapshot=true;problem='';hideFanNotice();draw();
  if(!deviceTest&&navigator.onLine===false){problem='Нет интернета. Проверьте подключение.';draw();return;}
  const source=deviceTest?localTestFeed():new EventSource(target.address);stream=source;
  const active=()=>!closed&&generation===token;
  source.onopen=()=>{if(!active())return;liveVoice.stop();clearRallyBanner();connected=true;awaitingSnapshot=true;problem='';hideFanNotice();draw();};
  function receive(event){
   if(!active())return;
   try{
    const {path,data:value}=JSON.parse(event.data);
    if(typeof path!=='string')throw Error('Invalid path');
    const rootPut=path==='/'&&event.type==='put';
    // Never apply partial patches to an old or uninitialized root on reconnect.
    if(awaitingSnapshot&&!rootPut)return;
    if(rootPut)current=value;
    else{
     if(!current||typeof current!=='object')throw Error('Missing root');
     const assign=(key,v)=>{const parts=key.split('/').filter(Boolean);if(!parts.length||parts.some(k=>['__proto__','constructor','prototype'].includes(k)))return;let parent=current;for(const k of parts.slice(0,-1)){if(!Object.hasOwn(parent,k)||!parent[k]||typeof parent[k]!=='object')parent[k]=Object.create(null);parent=parent[k];}if(v===null)delete parent[parts.at(-1)];else parent[parts.at(-1)]=v;};
     if(event.type==='put')assign(path,value);else for(const [key,v] of Object.entries(value||{}))assign(path+'/'+key,v);
    }
    let next=testId?readRehearsalPortal(current,testId):readPortal(current);if(current!==null&&!next)throw Error('Invalid public snapshot');
    if(testId&&next&&lab){
     const samples=lab.examples(testId,next.match.startedAt);
     next={...next,schedule:[samples.next],archive:samples.archive};
     media??=mediaProjection(lab.media(testId,teamName(),next.match));
    }
    const previous=data,wasFresh=viewerFreshness(previous,{connected,awaitingSnapshot});const same=JSON.stringify(data&&{...data,updatedAt:0})===JSON.stringify(next&&{...next,updatedAt:0}),wasConnected=connected&&!awaitingSnapshot,hadData=!!data;data=next;summary=null;if(wasConnected&&previous&&next&&JSON.stringify(fanResults(previous))!==JSON.stringify(fanResults(next)))forgetTournamentLinks();if(summaryAllowed)writeViewerSummary(viewerStorage,next);if(!next)resetArchive();received=true;connected=true;awaitingSnapshot=false;
    const noticeFresh=viewerFreshness(next,{connected,awaitingSnapshot});if(!next)hideFanNotice();else if(wasConnected&&wasFresh.fresh&&!wasFresh.clockMismatch&&noticeFresh.fresh&&!noticeFresh.clockMismatch)showFanNotices(fanNoticeEvents(previous,next));checkFanReminder();
    settleFanCard(next,!next||noticeFresh.transport&&!noticeFresh.clockMismatch&&(!next.match||noticeFresh.fresh));
    const requested=new URL(shareLink).searchParams;
    const visibleMatch=tab==='overview'&&!requested.has('archive')&&
     (requested.has('match')?requested.get('match')===next?.match?.id:next?.match?.id===selectedState(next).match?.id);
    const newPoint=advanceFeedback(next?.match);
    const incremental=Boolean(previous&&next&&wasConnected&&wasFresh.fresh&&!wasFresh.clockMismatch&&noticeFresh.fresh&&!noticeFresh.clockMismatch&&next.updatedAt>=previous.updatedAt);
    const signal=incremental&&newPoint?liveFeedback(previous.match,next.match,teamName()):null;
    const onAir=visibleMatch&&next?.match&&!document.hidden;
    liveVoice.update({match:next?.match,team:teamName(),audible:Boolean(onAir),
     fresh:noticeFresh.fresh&&!noticeFresh.clockMismatch,incremental});
    const nextMode=selectedState(data).mode,nextStale=viewerFreshness(data,{connected,awaitingSnapshot}).stale;
    const finished=next?.match?.status==='finished';
    const freshFinal=incremental&&onAir&&finished&&previous.match?.id===next.match.id&&['live','break'].includes(previous.match.status);
    // A final result first observed via reconnect/archive is a silent baseline too.
    const unseenFinal=finished?rememberFinal(next.match.id):null;
    const celebrate=freshFinal?unseenFinal:null;
    const marker=homeMoment(next?.match,teamName());
    let spotlightKey=null,storyRepeated=false;
    if(marker){
     storyRepeated=seenSpotlights.has(marker.key);
     if(!storyRepeated){
      seenSpotlights.add(marker.key);
      if(seenSpotlights.size>256)seenSpotlights.delete(seenSpotlights.values().next().value);
      const dramaticRally=marker.kind!=='tight'&&(marker.kind!=='comeback'||marker.phase==='ahead')&&!!signal;
      // MVP is separately confirmed and can arrive after the final, without a new rally.
      if(incremental&&onAir&&previous.match?.id===next.match.id&&(dramaticRally||finished&&!celebrate))spotlightKey=marker.key;
     }
    }
    if(!same||!wasConnected||nextStale!==lastStale||nextMode!==lastMode)draw({celebrate,spotlightKey});else if(next){const updated=root.querySelector('.portal-updated');if(updated)updated.textContent='Последнее обновление: '+format(next.updatedAt,{dateStyle:'short',timeStyle:'medium'});const age=root.querySelector('.portal-age');if(age)age.textContent=ageText(viewerFreshness(data,{connected,awaitingSnapshot}));}
    // Run after draw so the court element is already in its final position.
    updateV7(next?.match,teamName(),{fresh:Boolean(onAir&&noticeFresh.fresh&&!noticeFresh.clockMismatch),incremental});
    if(onAir&&signal){
     const feedback=signal.drama&&storyRepeated?liveCommentary(next.match,teamName(),{includeDrama:false}):signal;
     if(feedback)playFanFeedback(feedback,next.match.id);
    }
    if(next&&(!hadData||!wasConnected)&&(mediaVisible()||redesign()&&clubViewerOrigin()))void loadMedia();if(next&&(!hadData||!wasConnected)&&(new URL(shareLink).searchParams.has('archive')||new URL(shareLink).searchParams.has('match')))void loadDirectArchive();else if(next&&!same&&!directResult&&new URL(shareLink).searchParams.has('match'))void loadDirectArchive();
   }catch{connected=false;awaitingSnapshot=true;problem='Не удалось прочитать обновление. Ожидаем повторного подключения.';useOfflineSummary();source.close();generation++;draw();retryTimer=setTimeout(startStream,2000);}
  }
  source.addEventListener('put',receive);source.addEventListener('patch',receive);
  source.onerror=()=>{if(!active())return;stopV7();liveVoice.stop();clearRallyBanner();connected=false;awaitingSnapshot=true;forgetTournamentLinks();current=null;problem='Не удалось подключиться. Проверьте ссылку или интернет.';useOfflineSummary();draw();};
  const revoked=message=>{if(!active())return;stopV7();liveVoice.stop();settleFanCard(null,true);source.close();generation++;connected=false;awaitingSnapshot=true;current=null;data=null;summary=null;if(summaryAllowed)clearViewerSummary(viewerStorage);resetArchive();hideFanNotice();received=true;problem=message;draw();};
  source.addEventListener('cancel',()=>revoked('Страница недоступна'));source.addEventListener('auth_revoked',()=>revoked('Доступ отозван'));
 }
 reconnectViewer=startStream;startStream();
 const offline=()=>{if(deviceTest)return;clearRetry();stream?.close();generation++;current=null;connected=false;awaitingSnapshot=true;forgetTournamentLinks();problem='Нет интернета';useOfflineSummary();draw();};
 const onSummaryChange=e=>{
  if(!summaryAllowed||data||e.storageArea!==viewerStorage||e.key!==viewerSummaryKey&&e.key!==null)return;
  summary=readViewerSummary(viewerStorage);draw();
 };
 window.addEventListener('storage',onSummaryChange);
 window.addEventListener('offline',offline);window.addEventListener('online',startStream);
 const visible=()=>{if(document.hidden){stopV7();const hadAward=!!identityView?.mvp;clearIdentityDisplay();liveCourt?.setVisible(false);if(hadAward)draw();liveVoice.stop();clearRallyBanner();return;}if(!connected||awaitingSnapshot)startStream();else draw();};document.addEventListener('visibilitychange',visible);
 window.addEventListener('pagehide',()=>{closed=true;stopV7({dispose:true});clearIdentityDisplay();liveCourt?.suspend();liveVoice.stop();clearRallyBanner();clearRetry();stream?.close();clearInterval(clock);if(fanAudio)void fanAudio.close().catch(()=>{});if(fanVibration&&vibrationSupported())try{window.navigator.vibrate(0);}catch{}window.removeEventListener('storage',onSummaryChange);window.removeEventListener('offline',offline);window.removeEventListener('online',startStream);document.removeEventListener('visibilitychange',visible);},{once:true});window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
 const clock=setInterval(()=>{if(tab==='teams')void refreshCoachingStaff();if(!data){if(summary&&Date.now()-summary.savedAt>=summaryLifetime)draw();return;}if(!document.hidden&&connected&&!awaitingSnapshot&&!mediaBusy&&Date.now()-mediaLastRead>=60000&&(mediaVisible()||!testId&&noticePrefs.includes('news')||root.querySelector('.matchday-home:is([data-edition="club"],[data-edition="final"])')))void loadMedia();if(!document.hidden)root.querySelector('.prediction-card')?.refreshPrediction?.();checkFanReminder();const state=selectedState(data),f=viewerFreshness(data,{connected,awaitingSnapshot}),stale=f.stale;if(localDay(Date.now())!==paintedDay||state.mode!==lastMode||stale!==lastStale){draw();return;}tickFanTimeout(data.match,f.fresh);void reactionDisplay?.refresh?.();const age=root.querySelector('.portal-age');if(age)age.textContent=ageText(f);if(tab==='overview'&&(state.mode==='upcoming'||state.preMatch)){const remaining=state.preMatch?preparationTiming(data,state.preMatch)?.remaining:state.remaining;const row=root.querySelector('.hero .countdown-row,.v26-design-next .countdown-row');if(row&&state.preMatch)row.hidden=!(remaining>0);if(row&&remaining>0)row.querySelectorAll('.clock strong').forEach((n,i)=>{const value=String(countdown(remaining)[i]).padStart(2,'0');if(n.textContent===value)return;n.textContent=value;if(i<3&&!document.hidden)animateOnce(n,'score',{duration:200});});}},1000);
}catch(error){if(error.message!=='rehearsal-disabled'){received=true;invalidLink=!archiveAddress;problem=invalidLink?'Откройте постоянную ссылку, которую отправил тренер.':'Не удалось подключиться. Проверьте интернет или обновите страницу.';if(invalidLink&&share)share.disabled=true;draw();}}
