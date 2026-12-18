/* A schematic of published rotational zones, not live positional tracking. */
import {COURT_ANONYMOUS,readPublicCourt,readPublicCourtMotion} from './public-court-data.js';
import {publicMatchMoments} from './public-portal.js';
import {createPublicArenaReplay} from './public-arena-replay.js';
import {createSpectatorLineups,spectatorLivePalette,spectatorIdentityScope,exactLineupPlayer} from './public-spectator.js';
import {courtDisplayZones,reasons} from './match-protocol.js';
const front=zone=>zone===2||zone===3||zone===4;
const label=zone=>front(zone)?'передняя линия':'задняя линия';
let remembered=null,rosterView=null;
const el=(doc,tag,cls,value)=>{
 const node=doc.createElement(tag);if(cls)node.className=cls;if(value!==undefined)node.textContent=value;return node;
};

/** Render current rotation from a fresh LIVE snapshot; never make up missing zones. */
export function mountPublicMatchCourt(container,{match,team,opponent,fresh=true}={}){
 const court=match?.status==='live'&&fresh===true?readPublicCourt(match.court):null;
 container.replaceChildren();
 if(!court)return false;
 const doc=container.ownerDocument,teams={ours:team||'Наша команда',theirs:opponent||match.opponent||'Соперник'};
 const section=el(doc,'section','card fan-court'),title=el(doc,'h2','','Расстановка на площадке');
 const view=el(doc,'div','fan-court-layout'),switcher=el(doc,'div','fan-court-team-switch');
 switcher.setAttribute('role','group');switcher.setAttribute('aria-label','Чья расстановка');
 const chosen=rosterView?.matchId===match.id?rosterView.side:'ours';
 const show=side=>{
  view.dataset.activeSide=side;
  for(const b of switcher.children)b.setAttribute('aria-pressed',String(b.dataset.side===side));
 };
 for(const side of ['ours','theirs']){
  const b=el(doc,'button','sport-segment',teams[side]);b.type='button';b.dataset.side=side;b.dataset.matchControl='roster-'+side;
  b.onclick=()=>{rosterView={matchId:match.id,side};remembered=null;for(const btn of buttons.values())btn.setAttribute('aria-pressed','false');show(side);detail.textContent='Выбрана расстановка: '+teams[side]+'.';};
  switcher.append(b);
 }
 show(chosen);
 const legend=el(doc,'p','fan-court-note',court.left==='unknown'?
  'Стороны площадки не опубликованы. На схеме показан условный порядок команд.':
  'Схема зон P1–P6, а не фактические координаты игроков.');
 const detail=el(doc,'p','fan-court-detail','Нажмите на зону, чтобы увидеть её номер и линию.');
 detail.setAttribute('aria-live','polite');
 const buttons=new Map();
 function select(side,zone,slot,server){
  remembered={matchId:match.id,side,zone};
  for(const [key,b] of buttons)b.setAttribute('aria-pressed',String(key===side+zone));
  detail.textContent=teams[side]+' · зона P'+zone+' · '+label(zone)+' · '+(slot===COURT_ANONYMOUS?'номер не опубликован':'№'+slot)+(server?' · подача':'');
 }
 const left=court.left==='theirs'?'theirs':'ours',right=left==='ours'?'theirs':'ours';
 for(const [index,side] of [left,right].entries()){
  const zones=courtDisplayZones(index);
  const half=el(doc,'div','fan-court-half');half.dataset.side=side;
  const serving=match.serve===side&&!match.timeout;
  half.append(el(doc,'h3','fan-court-team',teams[side]+(serving?' · подача':'')));
  const line=court[side];
  if(!line){half.append(el(doc,'p','fan-court-unknown','Расстановка не опубликована'));view.append(half);continue;}
  const grid=el(doc,'div','fan-court-grid');grid.setAttribute('role','group');grid.setAttribute('aria-label',teams[side]+' · зоны площадки');
  for(const zone of zones){
   const slot=line[zone-1],server=serving&&zone===1,btn=el(doc,'button','fan-court-zone');
   btn.type='button';btn.dataset.zone=String(zone);btn.dataset.matchControl='court-'+side+'-'+zone;btn.setAttribute('aria-pressed','false');
   btn.setAttribute('aria-label','Зона P'+zone+', '+label(zone)+', '+(slot===COURT_ANONYMOUS?'номер не опубликован':'номер '+slot)+(server?', подача':''));
   btn.append(el(doc,'small','','P'+zone),el(doc,'strong','',slot===COURT_ANONYMOUS?'•':'№'+slot));
   if(server){
    btn.classList.add('fan-court-serving');
    const ball=el(doc,'span','fan-court-ball','🏐');ball.setAttribute('aria-hidden','true');btn.append(ball);
   }
   btn.onclick=()=>select(side,zone,slot,server);buttons.set(side+zone,btn);grid.append(btn);
  }
  half.append(grid);view.append(half);
 }
 section.append(title,switcher,view,detail,legend);container.append(section);
 if(remembered?.matchId===match.id){const b=buttons.get(remembered.side+remembered.zone);if(b)b.onclick();}
 return true;
}

/* Live Court: the same viewer works with the original court payload and the
 * opt-in historical feed. It owns presentation only, never the match score. */
const svgNS='http://www.w3.org/2000/svg';
const pairs=['ours','theirs'];
const playNames={ace:'Эйс',kill:'Атака',tip:'Скидка',block:'Блок',point:'Очко',serveError:'Ошибка подачи',
 receiveError:'Ошибка приёма',defenseError:'Ошибка защиты',attackError:'Ошибка атаки'};
const moves={sub:'Замена',libero:'Вышел или сменился либеро',changeEnds:'Смена сторон',courtFix:'Уточнена расстановка',
 next:'Новая партия',timeout:'Тайм-аут',timeoutEnd:'Тайм-аут завершён'};
const how='Условная реконструкция по записям тренера, не видео и не трекинг мяча.';
export function liveCourtPoint(court,side,zone){
 if(!pairs.includes(side)||!Number.isInteger(zone)||zone<1||zone>6)return null;
 const left=court?.left==='theirs'?'theirs':'ours',half=side===left?0:1,index=courtDisplayZones(half).indexOf(zone);
 return {x:(half===0?[40,85]:[115,160])[index%2],y:[26,56,86][Math.floor(index/2)]};
}
function locationText(point){return point?'P'+point.zone:null;}
const signature=m=>m?JSON.stringify(m):'';
/** A correction, undo, reconnect, or jump is never a new animation. */
export function liveCourtAdvance(previous,next){
 const a=previous?.moments.at(-1),b=next?.moments.at(-1);
 return !!a&&!!b&&next.revision===previous.revision+1&&next.transition==='rally'&&b.seq===a.seq+1;
}
const COMMENT_HOLD_MS=2200,COMMENT_MS=2600,AUTO_REPLAY_MS=2500,MANUAL_REPLAY_MS=5000;
function confirmedStreak(moments){
 const last=moments.at(-1);if(!last)return 0;
 let run=1;
 for(let i=moments.length-2;i>=0;i--){
  const a=moments[i],b=moments[i+1];
  if(a.set!==last.set||a.winner!==last.winner||pairs.some(k=>a.after[k]!==b.before[k]))break;
  run++;
 }
 return run;
}
export function createLiveCourt(doc){
 const make=(tag,cls,value)=>el(doc,tag,cls,value);
 const svg=(tag,attrs={})=>{const n=doc.createElementNS(svgNS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
 const button=(value,click)=>{const n=make('button','live-court-button',value);n.type='button';n.onclick=click;return n;};
 const nodes=new Map(),moving=[],win=doc.defaultView;
 let current=null,currentMotion=null,activeMoment=null,replaying=false,selected=null,previousCourt=null,frameSuspended=true,animation=null,autoReplay=false,hiddenMoment='';
 let displayEnabled=true,identities=null,shownActor=null;
 let previousMatch=null,previousFresh=false,renderEpoch=0,directorTimer=null,directorExitTimer=null,replayTimer=null;
 const host=make('section','card live-court');
 host.setAttribute('aria-label','Интерактивная площадка');host.tabIndex=-1;
 const title=make('h2','', 'Площадка'),tag=make('span','live-court-tag');
 const bar=make('div','live-court-head');bar.append(title);
 const studioHeader=make('div','live-v26-studio-header');studioHeader.hidden=true;
 const heading=make('h2','live-v26-studio-title','Матч-центр'),upperStatus=make('span','live-v26-studio-status'),upperLeague=make('span','live-v26-studio-league');
 const detailTabs=make('div','live-v26-studio-tabs');
 studioHeader.append(make('div','live-v26-studio-heading'),detailTabs);
 studioHeader.firstElementChild.append(heading,upperStatus,upperLeague);
 const board=make('header','live-court-board');
 const block=()=>{
  const node=make('div','live-court-side'),team=make('strong','live-court-side-name'),sets=make('small','live-court-sets');
  const emblem=make('img','live-court-emblem');emblem.alt='';emblem.width=56;emblem.height=56;emblem.hidden=true;
  emblem.onerror=()=>{emblem.hidden=true;};
  const label=make('div','live-court-side-label');label.append(team,sets);
  const points=make('strong','live-court-points');
  const monogram=make('span','live-court-monogram');monogram.setAttribute('aria-hidden','true');
  const won=make('strong','live-won');
  node.append(emblem,monogram,label,won);
  return {node,team,sets,points,emblem,monogram,won};
 };
 const leftBoard=block(),rightBoard=block(),meta=make('div','live-court-board-meta');
 const stage=make('span','live-court-stage'),setsLine=make('span','live-court-series');
 const league=make('span','live-court-league'),online=make('span','volley-online-badge');online.hidden=true;
 let audienceMatch=null;
 const scorePair=make('div','live-score-pair'),status=make('div','live-score-status');
 scorePair.append(leftBoard.points,make('span','live-score-colon',':'),rightBoard.points);
 status.append(tag,stage);
 meta.append(status,scorePair,setsLine,league,online);
 board.append(leftBoard.node,meta,rightBoard.node);
 const controls=make('div','live-court-controls'),actions=make('div','live-court-actions');
 controls.setAttribute('role','group');controls.setAttribute('aria-label','Управление площадкой');
 const more=make('details','v3-live-more'),moreMenu=make('div','v3-live-menu'),moreLabel=make('summary','live-court-button'),scoreboardActions=make('div','live-court-actions');
 const shapes={
  full:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  small:'M9 4v5H4m16 0h-5V4m0 16v-5h5m-16 0h5v5',
  replay:'M4 10a8 8 0 1 1 1 7m-1-12v5h5m2-1 5 3-5 3Z',
  more:'M5 12h.1m6.9 0h.1m6.9 0h.1',
  share:'M12 16V3m-4 4 4-4 4 4m3 5v8H5v-8'
 };
 function icon(node,kind,label){
  const symbol=svg('svg',{viewBox:'0 0 24 24',width:20,height:20,'aria-hidden':'true',fill:'none',stroke:'currentColor','stroke-width':kind==='more'?3:1.75,'stroke-linecap':'round','stroke-linejoin':'round'});
  symbol.append(svg('path',{d:shapes[kind]}));
  node.replaceChildren(symbol);node.setAttribute('aria-label',label);node.title=label;
  node.classList.add('v3-live-icon');
 }
 icon(moreLabel,'more','Дополнительные действия');
 more.append(moreLabel,moreMenu);moreMenu.append(scoreboardActions);
 more.addEventListener('keydown',e=>{if(e.key==='Escape'&&more.open){e.stopPropagation();more.open=false;moreLabel.focus();}});
 doc.addEventListener('pointerdown',e=>{if(more.open&&!more.contains(e.target))more.open=false;});

 const wide=button('На весь экран',()=>{try{
  if(doc.fullscreenElement===host){Promise.resolve(doc.exitFullscreen?.()).catch(()=>{});return;}
  if(host.classList.contains('live-court-expanded')){host.classList.remove('live-court-expanded');syncWide();return;}
  if(typeof host.requestFullscreen==='function')Promise.resolve(host.requestFullscreen()).catch(()=>expand());
  else expand();
 }catch{expand();}});
 const syncWide=()=>{const on=doc.fullscreenElement===host||host.classList.contains('live-court-expanded');icon(wide,on?'small':'full',on?'Свернуть':'На весь экран');wide.setAttribute('aria-pressed',String(on));};
 const expand=()=>{host.classList.add('live-court-expanded');syncWide();};
 host.addEventListener('fullscreenchange',syncWide);
 syncWide();
 controls.append(wide,actions,more);bar.append(controls);
 const timeoutSlot=make('div','live-court-timeout');
 const arena=createPublicArenaReplay(doc,{onOpen:()=>{if(replaying)exitReplay();ground.hidden=true;},onClose:()=>{ground.hidden=false;}});moreMenu.prepend(arena.button);
 const ground=make('div','live-court-ground'),lines=svg('svg',{viewBox:'0 0 200 112',preserveAspectRatio:'none','aria-hidden':'true',class:'live-court-lines'});
 const defs=svg('defs'),light=svg('linearGradient',{id:'live-court-light',x1:'0%',x2:'0%',y1:'0%',y2:'100%'});
 // A small repeat tile keeps the timber joints fixed when the score changes.
 const planks=svg('pattern',{id:'live-court-oak',patternUnits:'userSpaceOnUse',width:60,height:24});
 for(let i=0;i<12;i++){
  const y=i*2,joint=(i*17)%49+3;
  planks.append(svg('path',{d:'M0 '+y+'h'+joint+'v2H0Z',fill:i%3?'#fff4c9':'#923c1d',opacity:.05+i%4*.019}),
   svg('path',{d:'M0 '+y+'h60M'+joint+' '+y+'v2',stroke:'#783811','stroke-width':.12,opacity:.32}),
   svg('path',{d:'M0 '+(y+.28)+'h60',stroke:'#fff8cc','stroke-width':.1,opacity:.42}));
 }
 defs.append(planks);
 light.append(svg('stop',{offset:'0%','stop-color':'#fff3df','stop-opacity':.14}),
  svg('stop',{offset:'48%','stop-color':'#fff3df','stop-opacity':.025}),
  svg('stop',{offset:'100%','stop-color':'#100b1b','stop-opacity':.22}));
 const mesh=svg('pattern',{id:'live-court-net-mesh',patternUnits:'userSpaceOnUse',width:1.55,height:1.55});
 mesh.append(svg('path',{d:'M0 0H1.55M0 0v1.55',fill:'none',stroke:'#c3cfda','stroke-width':.26,opacity:.78}));
 const netShade=svg('linearGradient',{id:'live-court-net-depth',x1:'0%',x2:'100%',y1:'0%',y2:'0%'});
 netShade.append(svg('stop',{offset:'0%','stop-color':'#141b2e','stop-opacity':.6}),svg('stop',{offset:'100%','stop-color':'#192944','stop-opacity':.05}));
 defs.append(light,mesh,netShade);lines.append(defs);
 lines.append(svg('rect',{x:10,y:11,width:90,height:90,class:'live-court-surface left'}),
  svg('rect',{x:100,y:11,width:90,height:90,class:'live-court-surface right'}),
  svg('rect',{x:10,y:11,width:180,height:90,fill:'url(#live-court-light)'}),
  svg('rect',{x:10,y:11,width:180,height:90,fill:'url(#live-court-oak)'}),
  svg('rect',{x:10,y:11,width:180,height:90,class:'live-court-outline'}),
  svg('path',{d:'M70 11v90m60-90v90',class:'live-court-three'}),
  svg('path',{d:'M100 6v100l5 2V9Z',fill:'#642f19',opacity:.26}),
  svg('path',{d:'M97.3 5.7h5.2v100.6h-5.2Z',fill:'url(#live-court-net-depth)'}),
  svg('path',{d:'M97.3 5.7h5.2v100.6h-5.2Z',fill:'url(#live-court-net-mesh)'}),
  svg('path',{d:'M97.3 5.7v100.6',class:'live-court-net'}),
  svg('path',{d:'M102.5 5.7v100.6',stroke:'#fff4d7','stroke-width':.52,opacity:.88}));
 for(const y of [5,105]){
  lines.append(svg('rect',{x:96.6,y:y-1,width:5,height:3.5,rx:.92,fill:'#14345c',stroke:'#8fceff','stroke-width':.35}),
   svg('path',{d:'M98 '+(y+1)+'v-5',stroke:'#fff','stroke-width':.65}),
   svg('path',{d:'M98 '+(y+1)+'v-5',stroke:'#c52748','stroke-width':.7,'stroke-dasharray':'1 1'}));
 }
 const zoneLabels=svg('g',{class:'live-court-zone-labels'});
 for(let half=0;half<2;half++)for(const [i,n] of courtDisplayZones(half).entries()){
  const x=[13.4,73.4,126.6,186.6][half*2+i%2];
  const mark=svg('text',{x,y:17+30*Math.floor(i/2),'text-anchor':half?'end':'start'});
  mark.textContent=String(n);zoneLabels.append(mark);
 }
 lines.append(zoneLabels);
 const overlays=svg('svg',{viewBox:'0 0 200 112',preserveAspectRatio:'none','aria-hidden':'true',class:'live-court-overlay'}),ghosts=svg('g'),assistLine=svg('path',{class:'live-court-assist-path'}),arrow=svg('path',{class:'live-court-arrow'});
 const trail=svg('path',{class:'live-court-trail'}),impact=svg('circle',{r:5.5,class:'live-court-impact'});
 const ball=svg('g',{class:'live-court-ball'});ball.append(svg('circle',{r:5.1,class:'live-court-ball-halo'}),svg('circle',{r:3,class:'live-court-ball-shell'}),svg('path',{d:'M-2.7 0c2-1 3-.8 4.9 1.6M0-2.8c1 1.2 1.5 2 1.2 3.9m-3.1 1c.3-1.6.1-2.7-.5-3.6',class:'live-court-ball-seam'}));
 const impactRing=svg('circle',{r:5.5,class:'live-court-impact-ring'});
 overlays.append(ghosts,assistLine,trail,arrow,impact,impactRing,ball);
 const highlight=make('div','live-court-highlight');highlight.setAttribute('aria-hidden','true');
 highlight.append(make('small','','РОЗЫГРЫШ'),make('strong'));
 const commentator=make('aside','live-court-comment');
 commentator.hidden=true;
 const commentKicker=make('small','','КОММЕНТАТОР'),commentTitle=make('strong'),commentDetail=make('span'),commentPoint=make('span','live-comment-point');
 const heroNumber=make('b','live-event-number'),eventArt=make('div','live-event-art'),accent=make('div','live-event-accent');
 eventArt.setAttribute('aria-hidden','true');accent.setAttribute('aria-hidden','true');
 const jersey=make('div','live-event-kit'),vectorKit=svg('svg',{viewBox:'0 0 124 126',class:'live-event-jersey',focusable:'false'});
 vectorKit.append(
  svg('path',{d:'M43 10 54 16 Q62 19 70 16L81 10 107 21 121 51 98 62 91 51 93 118Q62 126 31 118L33 51 26 62 3 51 17 21Z',class:'event-shirt-shell'}),
  svg('path',{d:'M43 10Q51 35 62 35T81 10M17 21l17 30M107 21 90 51M22 56 10 51M102 56l12-5M31 113Q62 121 93 113',class:'event-shirt-trim'}),
  svg('path',{d:'M41 54 37 108M83 54l4 54M45 77l-3 32M79 77l3 32',class:'event-shirt-fold'}));
 const crest=make('img','live-event-crest');crest.alt='';crest.width=112;crest.height=112;
 crest.onerror=()=>{crest.hidden=true;heroNumber.hidden=false;};
 const sign=svg('svg',{viewBox:'0 0 100 100',focusable:'false'});
 const signPath=svg('path',{class:'live-event-sign'});sign.append(signPath);
 const planet=svg('svg',{viewBox:'0 0 128 128',class:'v3-volley-ball',focusable:'false'});
 const shade=svg('radialGradient',{id:'volley-broadcast-ball',cx:'35%',cy:'26%',r:'76%'});
 shade.append(svg('stop',{offset:'0%',class:'v3-ball-glint'}),svg('stop',{offset:'50%',class:'v3-ball-main'}),svg('stop',{offset:'100%',class:'v3-ball-shadow'}));
 const panel=svg('defs');panel.append(shade);planet.append(panel,
  svg('circle',{cx:64,cy:64,r:53,fill:'url(#volley-broadcast-ball)'}),
  svg('path',{class:'v3-ball-seams',d:'M23 32q44-14 65 21m-73 1q43-14 64 11m-65 9q28-14 52 3M103 28q-4 44-37 49m50-27q-4 42-38 49m26 5q-17 1-27-5m-11-22q-5 24-31 31m53-55q-7-8-22-12'}));
 const signs={
  ace:'M11 78q18-17 36-19m-24 24Q35 72 49 69m18-56a24 24 0 1 0 0 48 24 24 0 1 0 0-48m-22 18q23-7 39 15m-16-33q10 16 7 28m-21 17q2-15 17-22',
  kill:'M8 79 63 53m-40 7 57-30M37 87l46-22M54 23l25 9-5 24M72 55l20 9-6 14',
  block:'M32 84V60L14 44q-3-7 5-9l16 16V17q0-9 7-5l6 30 1-30q2-7 8-2l3 33 4-24q4-6 8 0l-2 34 8-13q5-4 9 2l-5 18-12 14v10M11 73h12m55 0h12',
  tip:'M14 78q21-70 66-59M69 14l15 5-9 12m-32 40a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
  streak:'M54 8q2 19-16 34-3-9-5-13-24 29-19 47 4 17 30 19-13-8-7-22l13-17q-1 16 10 21 6-14 3-32 9 7 12 20 7 21-11 30 31-4 26-35Q85 40 54 8Z',
  error:'M50 14a36 36 0 1 0 0 72 36 36 0 1 0 0-72m0 16v25m0 12v2',
 };
 const portrait=make('img','v4-event-portrait');portrait.alt='';portrait.hidden=true;portrait.decoding='async';portrait.referrerPolicy='no-referrer';
 portrait.onerror=()=>{portrait.hidden=true;jersey.removeAttribute('hidden');};
 function optionalArt(name,parent,cls){
  const img=make('img',cls);img.alt='';img.decoding='async';img.draggable=false;img.hidden=true;
  img.onload=()=>{parent.setAttribute('data-art-loaded','');img.hidden=false;};
  img.onerror=()=>{parent.removeAttribute('data-art-loaded');img.hidden=true;};
  return {img,load:()=>{if(!img.hasAttribute('src'))img.src=new URL('../icons/'+name,import.meta.url).href;}};
 }
 const rasterKit=optionalArt('volley26-v5-kit.webp',jersey,'v5-kit-raster'),rasterBall=optionalArt('volley26-v5-ball.webp',accent,'v5-ball-raster');
 jersey.append(vectorKit,rasterKit.img);
 eventArt.append(jersey,crest,portrait,heroNumber);accent.append(sign,planet,rasterBall.img);
 const v5Plate=make('span','v5-motion-plate'),v5Sweep=make('span','v5-motion-sweep');
 v5Plate.setAttribute('aria-hidden','true');v5Sweep.setAttribute('aria-hidden','true');
 const commentCopy=make('div','live-comment-copy');commentCopy.setAttribute('role','status');commentCopy.append(commentKicker,commentTitle,commentDetail);
 const closeComment=button('×',()=>cancelDirector());
 closeComment.classList.add('live-comment-close');closeComment.setAttribute('aria-label','Закрыть игровую плашку');closeComment.hidden=true;
 const eventRail=make('div','v6-event-rail');
 eventRail.append(closeComment,commentPoint,accent);
 commentator.append(v5Plate,v5Sweep,eventArt,commentCopy,eventRail);
 const markers=make('div','live-court-players'),missing=make('span','live-court-missing','Расстановка соперника не опубликована');
 ground.append(lines,overlays,markers,missing,highlight,timeoutSlot);
 const detail=make('p','live-court-player-info','Нажми на номер, чтобы увидеть игрока и зону.');detail.setAttribute('aria-live','polite');
 const event=make('div','live-court-event'),eventName=make('strong'),eventInfo=make('span','live-court-event-info'),eventScore=make('strong','live-court-event-score');
 const expandedEvent=make('details','live-v3-event-details');
 expandedEvent.hidden=true;expandedEvent.append(make('summary','','Подробности последнего действия'));
 const eventCopy=make('div','live-court-event-copy');eventCopy.append(make('small','','ПОСЛЕДНЕЕ ДЕЙСТВИЕ'),eventName,eventInfo);
 const replay=button('Повтор',()=>{const m=activeMoment??currentMotion?.moments.at(-1);if(m)startReplay(m);});
 const resume=button('Вернуться к LIVE',()=>exitReplay());
 const hideEvent=button('Скрыть действие',()=>{hiddenMoment=hiddenMoment?'':signature(currentMotion?.moments.at(-1)??current.match.events?.at(-1));stop();paint(false);});
 icon(replay,'replay','Повтор');
 controls.prepend(replay,resume);
 moreMenu.append(hideEvent);
 event.append(eventCopy,eventScore);
 const historySymbols={
  ace:'M11 2L5 12h6l-1 10 8-12h-6l1-8Z',
  kill:'M4 20L19 5m-8 0h8v8M4 10l5-5m5 15l5-5',
  clean:'M4 20L19 5m-8 0h8v8M4 6h2m-1-1v2m11 10h4m-2-2v4',
  block:'M4 12h16M8 5v14m8-14v14M4 16h16M12 3v16',
  tip:'M4 17q6-12 16-9m-4-4l4 4-4 4M4 20h13',
  error:'M12 3L2 20h20L12 3Zm0 6v5m0 3h.01',
  point:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 5v10M7 12h10'
 };
 const historySymbol=kind=>{
  const glyph=svg('svg',{class:'live-v3-rally-symbol',viewBox:'0 0 24 24',width:20,height:20,'aria-hidden':'true',
   fill:'none',stroke:'currentColor','stroke-width':1.7,'stroke-linecap':'round','stroke-linejoin':'round'});
  glyph.append(svg('path',{d:historySymbols[kind]??(/error/i.test(kind)?historySymbols.error:historySymbols.point)}));return glyph;
 };
 const history=make('details','live-court-history');history.open=true;history.append(make('summary','','Последние розыгрыши'));const historyItems=make('ol');history.append(historyItems);
 host.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!commentator.hidden){cancelDirector();e.preventDefault();}else if(replaying)resume.click();else if(host.classList.contains('live-court-expanded')){host.classList.remove('live-court-expanded');syncWide();}}});
 const historyEmpty=make('p','live-v26-history-empty','Розыгрыши ещё не опубликованы.');historyEmpty.hidden=true;
 const historyAll=button('Вся история',()=>{
  const expanded=historyAll.getAttribute('aria-expanded')==='true';
  historyAll.setAttribute('aria-expanded',String(!expanded));
  historyItems.toggleAttribute('data-expanded',!expanded);
  text(historyAll,expanded?'Вся история':'Свернуть историю');
 });
 historyAll.classList.add('live-v26-history-all');historyAll.hidden=true;historyAll.setAttribute('aria-expanded','false');
 historyAll.setAttribute('aria-controls','live-v26-history-list');historyItems.id='live-v26-history-list';
 history.append(historyEmpty,historyAll);
 const note=make('p','live-court-footnote',how),series=make('div','live-court-set-strip');
 series.setAttribute('aria-label','Результаты партий');
 const studio=make('div','live-studio'),center=make('div','live-studio-center'),feed=make('div','live-studio-feed'),lineups=createSpectatorLineups(doc);
 center.append(bar,ground,arena.node,event,detail);feed.append(history,note,expandedEvent);
 studio.append(center,lineups.toolbar,lineups.left,lineups.right,feed);
 host.append(studioHeader,board,series,studio,commentator);
 let seriesKey='',scorePaint=null;

 const mediaReduced=()=>Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
 const motionOK=()=>displayEnabled&&!doc.hidden&&!mediaReduced();
 const text=(n,t)=>{if(n.textContent!==t)n.textContent=t;};
 function stop(){
  renderEpoch++;
  delete ground.dataset.setWin;
  animation?.cancel();animation=null;
  for(const a of moving.splice(0))a.cancel();
  overlays.classList.remove('is-playing');ground.classList.remove('is-celebrating');
  ball.style.visibility='hidden';
 }
 function name(side){return side==='ours'?current?.team:current?.match?.opponent;}
 function syntheticName(side,number){
  return current?.deviceTest&&number>=0?'Игрок '+(side==='ours'?'А':'Б')+' '+number:'';
 }
 const isSame=(a,side,zone)=>a?.side===side&&a.zone===zone;
 function currentIdentityScope(){
  return current?.clubIdentity===true&&current.fresh===true&&!current.test&&!current.deviceTest&&!replaying&&!doc.hidden?
   spectatorIdentityScope(identities,current.match):null;
 }
 function markerName(scope,side,zone,number){
  const exact=current?.match.status==='live'?exactLineupPlayer(scope,side,{zone,number}):null;
  return exact?.name||syntheticName(side,number);
 }
 function drawPlayerInfo(view){
  const n=selected?view?.[selected.side]?.[selected.zone-1]:null;
  if(n==null){text(detail,'Нажми на номер, чтобы увидеть игрока и зону.');return;}
  const extra=(!replaying&&n>=0)?current.match.stats?.find(r=>r.side===selected.side&&r.number===n):null;
  const who=markerName(currentIdentityScope(),selected.side,selected.zone,n);
  text(detail,[name(selected.side),'P'+selected.zone,n<0?'номер не опубликован':'№'+n,who,
   extra?'Очки: '+extra.points+' · Атаки: '+extra.attack+' · Эйсы: '+extra.ace+' · Блоки: '+extra.block:''].filter(Boolean).join(' · '));
 }
 function drawBoard(view){
  const {match,fresh}=current,final=match.status==='finished',left=view.left==='theirs'?'theirs':'ours';
  if(audienceMatch!==match.id||!fresh||final)online.hidden=true;
  const score=final?match.setsWon:match.score;
  const leader=current.premium&&fresh&&!final&&score?.ours!==score?.theirs?
   (score.ours>score.theirs?'ours':'theirs'):null;
  const serving=fresh&&match.status==='live'&&!current.timeoutActive?match.serve:null;
  host.toggleAttribute('data-test-colors',Boolean(current.test||current.deviceTest));
  const colors=spectatorLivePalette(match.colors,{club:current.clubIdentity===true});
  host.toggleAttribute('data-alternate-kits',colors.similar);
  host.style.setProperty('--home-disk',colors.ours);
  host.style.setProperty('--away-disk',colors.theirs);
  host.style.setProperty('--kit-home',colors.ours);
  host.style.setProperty('--kit-away',colors.theirs);
  host.style.setProperty('--home-disk-ink','#fff');
  host.style.setProperty('--away-ink','#fff');
  host.style.setProperty('--lc-ours','color-mix(in srgb,'+colors.ours+' 30%,#fff)');
  host.style.setProperty('--lc-theirs','color-mix(in srgb,'+colors.theirs+' 30%,#fff)');
  for(const [side,slot] of [[left,leftBoard],[left==='ours'?'theirs':'ours',rightBoard]]){
   slot.node.dataset.side=side;
   slot.points.dataset.side=side;
   slot.node.toggleAttribute('data-point-leader',leader===side);
   slot.points.toggleAttribute('data-point-leader',leader===side);
   const title=name(side)||'Команда',n=score?.[side];
   text(slot.monogram,Array.from(title.replace(/^команда\s+/iu,'').replace(/^[^\p{L}\p{N}]+/u,''))[0]?.toLocaleUpperCase('ru')||'•');
   text(slot.team,title);slot.team.title=title;
   const won=match.setsWon?.[side];
   slot.won.hidden=final||!Number.isInteger(won);
   text(slot.won,slot.won.hidden?'':String(won));
   slot.won.setAttribute('aria-label',title+' · выиграно партий '+slot.won.textContent);
   slot.points.setAttribute('aria-label',title+' · '+(final?'партий ':'очков ')+(n??'–')+(leader===side?' · ведёт в партии':''));
   const crest=current.logos?.[side]||match.logos?.[side]||null;
   if(crest!==slot.emblem.getAttribute('src')){
    slot.emblem.hidden=!crest;
    if(crest)slot.emblem.src=crest;else slot.emblem.removeAttribute('src');
   }
   const newText=Number.isInteger(n)?String(n):'–',oldText=slot.points.textContent;
   text(slot.points,newText);
   if(scorePaint?.matchId===match.id&&scorePaint.left===left&&oldText!==newText&&!replaying&&fresh&&motionOK())
    slot.points.animate?.([{transform:'translateY(3px)',opacity:.68},{transform:'none',opacity:1}],{duration:220,easing:'ease-out'});
   text(slot.sets,current.premium?
    [serving===side?'◉ Подача':null,leader===side?'▲ Лидер':null].filter(Boolean).join(' · '):serving===side?'● Подача':'');
   slot.node.classList.toggle('is-serving',serving===side);
  }
  text(tag,!fresh?'НЕ ОБНОВЛЯЕТСЯ':final?'ФИНАЛ':current.timeoutActive?'ТАЙМ-АУТ':match.status==='break'?'ПЕРЕРЫВ':(current.test||current.deviceTest?'ТЕСТ · LIVE':'LIVE'));
  text(league,current.competition||'');league.hidden=!current.competition;
  text(stage,final?'По партиям':((replaying?'Счёт сейчас · партия ':'Партия ')+match.set));
  const sets=match.setsWon,right=left==='ours'?'theirs':'ours';
  text(setsLine,!final&&Number.isInteger(sets?.[left])&&Number.isInteger(sets?.[right])?sets[left]+' : '+sets[right]+' по партиям':'');
  tag.classList.toggle('is-live',fresh&&match.status==='live'&&!current.timeoutActive);
  if(current.premium){
   text(upperStatus,tag.textContent);upperStatus.classList.toggle('is-live',tag.classList.contains('is-live'));
   text(upperLeague,current.competition||'');
  }
  const played=match.sets||[],spot=(!final&&fresh&&!current.timeoutActive&&['point','setPoint'].includes(match.spotlight?.kind))?match.spotlight:null;
  const activeSet=!final&&match.status==='live'&&match.set>played.length?match.set:null;
  const key=JSON.stringify([left,played,activeSet,spot?.kind,spot?.ours,spot?.theirs]);
  if(key!==seriesKey){
   seriesKey=key;
   series.replaceChildren(...played.map((s,i)=>make('span','live-set-chip','П'+(i+1)+' · '+s[left]+':'+s[right])));
   if(activeSet){
    const chip=make('span','live-set-chip is-current','П'+activeSet);
    chip.setAttribute('aria-label','Идёт партия '+activeSet);chip.setAttribute('aria-current','step');
    series.append(chip);
   }
   if(spot){
    const pressure=make('span','live-set-chip is-pressure',(spot.kind==='point'?'Матчбол':'Сетбол')+' · '+pairs.filter(side=>spot[side]).map(name).join(' / '));
    series.append(pressure);
   }
   series.hidden=!series.childElementCount;
  }
  scorePaint={matchId:match.id,left};

 }
 function drawMarkers(view,moment,animate,scope){
  const left=view.left==='theirs'?'theirs':'ours';
  missing.hidden=!!view.theirs;missing.dataset.side=left==='theirs'?'left':'right';
  const keep=new Set();
  let selectedHere=false;
  for(const side of pairs){
   const line=view[side]??[],counts=new Map();
   for(const n of line)counts.set(n,(counts.get(n)??0)+1);
   for(const [i,n] of line.entries()){
    const zone=i+1,key=side+':'+(n>=0&&counts.get(n)===1?'n'+n:'z'+zone),coord=liveCourtPoint(view,side,zone);
    keep.add(key);
    let entry=nodes.get(key);const entering=!entry;
    if(entering){
     const nbtn=make('button','live-court-player');nbtn.type='button';
     const shirt=make('strong','live-court-number'),label=make('span','live-court-name'),server=make('span','live-court-server','🏐');
     shirt.setAttribute('aria-hidden','true');label.setAttribute('aria-hidden','true');server.setAttribute('aria-hidden','true');
     nbtn.append(shirt,label,server);
     nbtn.onclick=()=>{selected={side,zone:Number(nbtn.dataset.zone),key};drawPlayerInfo(replaying?activeMoment.history:current.view);for(const x of nodes.values())x.btn.setAttribute('aria-pressed',String(x.btn===nbtn));};
     entry={btn:nbtn,x:coord.x,y:coord.y};nodes.set(key,entry);markers.append(nbtn);
    }
    const {btn}=entry;
    btn.dataset.side=side;btn.dataset.zone=String(zone);
    btn.dataset.screenHalf=coord.x<100?'left':'right';
    btn.toggleAttribute('data-net-adjacent',Math.abs(coord.x-100)<=15);
    btn.toggleAttribute('data-back-row-screen',coord.y===86);
    const serving=(replaying?moment.serve:current.fresh&&current.match.status==='live'&&!current.timeoutActive?current.match.serve:null)===side&&zone===1;
    const isAuthor=isSame(moment?.author,side,zone),isAssist=isSame(moment?.assist,side,zone);
    btn.classList.toggle('is-serving',serving);btn.classList.toggle('is-author',isAuthor);btn.classList.toggle('is-assist',isAssist);
    btn.classList.toggle('is-target',isSame(moment?.to,side,zone));
    if(selected?.key===key){selected.zone=zone;selectedHere=true;}
    btn.setAttribute('aria-pressed',String(selected?.key===key));
    const fullName=markerName(scope,side,zone,n);
    const isTarget=isSame(moment?.to,side,zone);
    const plainLabel=[name(side),'P'+zone,n<0?'номер не опубликован':'номер '+n].filter(Boolean).join(', ');
    entry.plainLabel=plainLabel;
    btn.setAttribute('aria-label',[plainLabel,fullName,serving?'Подача':'',isAuthor?'Участник розыгрыша':'',isAssist?'Ассист':'',isTarget?'Цель розыгрыша':''].filter(Boolean).join(', '));
    if(isAuthor||isAssist||isTarget)btn.dataset.rallyMark=isAuthor?'author':isAssist?'assist':'target';else delete btn.dataset.rallyMark;
    btn.dataset.matchControl='live-court-'+key;
    btn.style.left=coord.x/2+'%';btn.style.top=coord.y/112*100+'%';
    text(btn.children[0],n<0?'•':String(n));
    const label=btn.children[1],words=fullName?.trim().split(/\s+/);
    // Keep the full label on roomy courts. Tiny layouts show an abbreviated
    // visual label; the button's accessible name and details are still exact.
    text(label,fullName);
    if(words?.length>1)label.dataset.compact=words[0]+' '+Array.from(words[1])[0]+'.';else delete label.dataset.compact;
    btn.children[2].hidden=!serving;
    if(animate&&motionOK()&&typeof btn.animate==='function'&&(entry.x!==coord.x||entry.y!==coord.y)){
     const dx=(entry.x-coord.x)*ground.clientWidth/200,dy=(entry.y-coord.y)*ground.clientHeight/112;
     // Staggering and a lift keep two changing markers from crossing on one flat line.
     if(ground.clientWidth)moving.push(btn.animate([{transform:'translate(-50%, -50%) translate('+dx+'px,'+dy+'px)'},{transform:'translate(-50%, -50%) translate('+dx/2+'px,'+(dy/2-(zone%2?7:-7))+'px)'},{transform:'translate(-50%, -50%)'}],{duration:570+zone*17,easing:'ease-in-out'}));
    }
    if(entering&&animate&&motionOK()&&typeof btn.animate==='function')moving.push(btn.animate([{opacity:0,scale:.82},{opacity:1,scale:1}],{duration:420,easing:'ease-out'}));
    entry.x=coord.x;entry.y=coord.y;
   }
  }
  for(const [key,v] of nodes)if(!keep.has(key)){
   nodes.delete(key);
   // A changing lineup can animate briefly. Clear identity before the old
   // shirt fades so a frame change/revocation never leaves its label visible.
   text(v.btn.children[1],'');delete v.btn.children[1].dataset.compact;
   v.btn.setAttribute('aria-label',v.plainLabel);
   if(animate&&motionOK()&&typeof v.btn.animate==='function'){
    v.btn.disabled=true;v.btn.setAttribute('aria-hidden','true');v.btn.style.pointerEvents='none';
    const fade=v.btn.animate([{opacity:.55},{opacity:0}],{duration:260,easing:'ease-out'});
    fade.onfinish=fade.oncancel=()=>v.btn.remove();moving.push(fade);
   }else v.btn.remove();
  }
  if(!selectedHere)selected=null;
  drawPlayerInfo(view);
 }
 function pathFor(m){
  if(!m?.from||!m?.to||m.history.left==='unknown')return null;
  const a=liveCourtPoint(m.history,m.from.side,m.from.zone),b=liveCourtPoint(m.history,m.to.side,m.to.zone);
  if(!a||!b||a.x===b.x&&a.y===b.y)return null;
  const lift=m.kind==='tip'?20:m.kind==='ace'?13:7;
  const mid={x:(a.x+b.x)/2,y:Math.max(3,(a.y+b.y)/2-lift)};
  return {a,b,mid,path:'M'+a.x+' '+a.y+' Q'+mid.x+' '+mid.y+' '+b.x+' '+b.y};
 }
 function drawTrail(moment){
  const drawing=pathFor(moment);
  trail.setAttribute('d',drawing?.path??'');
  let head='';
  if(drawing){const {b,mid}=drawing,theta=Math.atan2(b.y-mid.y,b.x-mid.x);
   const p=(a)=>[b.x-3.5*Math.cos(a),b.y-3.5*Math.sin(a)].join(' ');
   head='M'+p(theta-.55)+' L'+b.x+' '+b.y+' L'+p(theta+.55);
  }
  arrow.setAttribute('d',head);
  for(const k of ['cx','cy'])for(const n of [impact,impactRing])n.setAttribute(k,drawing?(k==='cx'?drawing.b.x:drawing.b.y):-25);
  overlays.classList.toggle('has-trajectory',!!drawing);
  const old=moment?.history,end=moment?.from??moment?.author,actor=end&&liveCourtPoint(old,end.side,end.zone);
  const setter=moment?.assist&&liveCourtPoint(old,moment.assist.side,moment.assist.zone);
  assistLine.setAttribute('d',old?.left!=='unknown'&&actor&&setter?
   'M'+setter.x+' '+setter.y+' L'+actor.x+' '+actor.y:'');
  const ghostsNeeded=old&&!replaying&&signature(old)!==signature(current.view);
  const marks=ghostsNeeded&&old.left!=='unknown'?[moment.author,moment.to,moment.assist].filter(Boolean).map(p=>liveCourtPoint(old,p.side,p.zone)):[];
  ghosts.replaceChildren(...marks.map(p=>svg('circle',{cx:p.x,cy:p.y,r:5,class:'live-court-ghost'})));
  return drawing;
 }
 function momentLabel(m){return m.clean?'В чистое поле':playNames[m.kind]??reasons[m.kind]??'Розыгрыш';}
 function play(m){
  stop();
  if(!motionOK())return;
  const drawing=drawTrail(m),epoch=renderEpoch;
  ground.classList.add('is-celebrating');overlays.classList.add('is-playing');
  host.dataset.effect=m.clean?'clean':m.kind;
  ground.style.setProperty('--lc-hit-delay',((m.kind==='ace'?650:m.kind==='tip'?640:420)+(m.assist&&drawing&&m.assist.side===m.from.side?180:0))+'ms');
  text(highlight.lastElementChild,momentLabel(m));
  // A tiny transient CSS effect even for sparse observations. A ball only
  // flies if the source and destination were both recorded.
  if(!drawing||typeof ball.animate!=='function'){
   finishPlay(epoch,950);
   return;
  }
  const {a,b,mid}=drawing;
  const setter=m.assist&&liveCourtPoint(m.history,m.assist.side,m.assist.zone);
  const lead=setter&&m.assist.side===m.from.side?[{transform:'translate('+setter.x+'px,'+setter.y+'px)',opacity:1}]:[];
  const frames=Array.from({length:13},(_,i)=>{
   const t=i/12,u=1-t,x=u*u*a.x+2*u*t*mid.x+t*t*b.x,y=u*u*a.y+2*u*t*mid.y+t*t*b.y;
   return {transform:'translate('+x+'px,'+y+'px) rotate('+i*24+'deg)',opacity:i===12?.35:1};
  });
  const duration=(m.kind==='ace'?650:m.kind==='tip'?640:420);
  ball.style.visibility='visible';
  animation=ball.animate([...lead,...frames],{duration:duration+(lead.length?180:0),easing:'linear'});
  animation.onfinish=()=>{if(epoch===renderEpoch){ball.style.visibility='hidden';finishPlay(epoch,560);}};
 }
 function finishPlay(epoch,delay){
  doc.defaultView?.setTimeout(()=>{if(epoch===renderEpoch){overlays.classList.remove('is-playing');ground.classList.remove('is-celebrating');}},delay);
 }
 function outsideDismiss(event){
  if(event.key==='Escape'&&!event.defaultPrevented&&!host.contains(event.target)&&!commentator.hidden)cancelDirector();
 }
 function cancelDirector(){
  win?.clearTimeout(directorTimer);directorTimer=null;
  win?.clearTimeout(directorExitTimer);directorExitTimer=null;
  delete commentator.dataset.leaving;
  doc.removeEventListener('keydown',outsideDismiss);
  doc.removeEventListener('visibilitychange',hideDirectorInBackground);
  if(!commentator.hidden&&doc.activeElement===closeComment&&host.isConnected)host.focus({preventScroll:true});
  commentator.hidden=true;
  if(shownActor)text(commentDetail,shownActor.defaultText);
  shownActor=null;portrait.hidden=true;portrait.removeAttribute('src');ground.removeAttribute('data-broadcast-live');
 }
 function hideDirectorInBackground(){if(doc.hidden)cancelDirector();}
 function hideReplayInBackground(){if(doc.hidden)exitReplay();}
 function resetReplay(){
  cancelDirector();win?.clearTimeout(replayTimer);replayTimer=null;
  doc.removeEventListener('visibilitychange',hideReplayInBackground);
  replaying=false;autoReplay=false;activeMoment=null;stop();
 }
 function exitReplay(){resetReplay();paint(false);}
 function startReplay(m,manual=true){
  if(!current?.fresh||current.timeoutActive||!currentMotion?.moments.some(x=>signature(x)===signature(m)))return;
  cancelDirector();win?.clearTimeout(replayTimer);
  replaying=true;autoReplay=!manual;activeMoment=m;paint(false);play(m);
  doc.addEventListener('visibilitychange',hideReplayInBackground);
  replayTimer=win?.setTimeout(exitReplay,manual?MANUAL_REPLAY_MS:AUTO_REPLAY_MS);
 }
 function direct(m,comment){
  if(!displayEnabled||!current?.fresh||current.timeoutActive||current.match.status!=='live'||doc.hidden||!host.isConnected)return;
  cancelDirector();
  const run=m?confirmedStreak(currentMotion?.moments??[]):0,streak=[3,5,7].includes(run);
  const error=Boolean(m&&m.actor!==m.winner&&/Error$/.test(m.kind));
  const individual=Boolean(m&&m.actor===m.winner&&['ace','kill','attack','block','tip'].includes(m.kind));
  const hero=streak||individual||error;
  const kind=streak?'streak':error?'error':m?.clean?'clean':m?.kind||'commentary';
  commentator.dataset.kind=kind;
  commentator.dataset.side=(error?m.actor:m?.winner)||'neutral';
  commentator.toggleAttribute('data-broadcast',hero);
  const number=individual&&Number.isInteger(m.number)?'№'+m.number:'';
  const mark=streak?current.logos?.[m.winner]??current.match.logos?.[m.winner]:null;
  eventArt.hidden=!hero||error;
  heroNumber.hidden=Boolean(mark)||(!number&&!streak);
  jersey.toggleAttribute('hidden',Boolean(mark)||streak);
  crest.hidden=!mark;
  if(mark&&crest.getAttribute('src')!==mark)crest.src=mark;
  else if(!mark)crest.removeAttribute('src');
  text(heroNumber,streak?String(run):number);
  accent.hidden=!hero;
  if(individual&&!streak)rasterKit.load();
  if(['ace','kill','attack','clean','tip'].includes(kind))rasterBall.load();
  ground.toggleAttribute('data-broadcast-live',hero);
  commentator.dataset.run=streak?String(run):'';
  signPath.setAttribute('d',signs[kind==='attack'||kind==='clean'?'kill':kind]??'');
  text(commentKicker,hero?'ПАРТИЯ '+m.set:'КОММЕНТАТОР');
  text(commentTitle,streak?'Серия!':individual?momentLabel(m)+'!':error?momentLabel(m):comment?.headline||(m&&momentLabel(m))||'Розыгрыш');
  text(commentDetail,streak?run+' подряд · '+name(m.winner):individual?[number,name(m.actor)].filter(Boolean).join(' · '):error?name(m.actor):comment?.detail||[m?name(m.actor):'',m?.number!=null?'№'+m.number:''].filter(Boolean).join(' · '));
  shownActor=individual&&!streak&&m.actor==='ours'?{seq:m.seq,defaultText:commentDetail.textContent}:null;
  patchPortrait();
  text(commentPoint,m&&!streak&&!error?'+1':'');
  closeComment.hidden=!hero;
  (hero?ground:host).append(commentator);
  commentator.hidden=false;
  doc.addEventListener('keydown',outsideDismiss);
  doc.addEventListener('visibilitychange',hideDirectorInBackground);
  if(hero&&motionOK())directorExitTimer=win?.setTimeout(()=>{commentator.dataset.leaving='';},COMMENT_HOLD_MS);
  directorTimer=win?.setTimeout(()=>{
   cancelDirector();
   if(!error&&m?.from&&m.to&&motionOK()&&!replaying&&signature(m)===signature(currentMotion?.moments.at(-1)))startReplay(m,false);
  },COMMENT_MS);
 }
 function patchPortrait(){
  const scope=currentIdentityScope();
  const view=shownActor&&scope?.actorSeq===shownActor.seq?scope.actor:null;
  if(!shownActor)return;
  text(commentDetail,view?.name?view.name+' · '+shownActor.defaultText:shownActor.defaultText);
  if(!view?.photo){portrait.hidden=true;portrait.removeAttribute('src');jersey.removeAttribute('hidden');return;}
  if(portrait.getAttribute('src')===view.photo)return;
  portrait.hidden=true;jersey.removeAttribute('hidden');
  portrait.onload=()=>{if(shownActor&&currentIdentityScope()?.actor?.photo===view.photo&&portrait.getAttribute('src')===view.photo){portrait.hidden=false;jersey.setAttribute('hidden','');}};
  portrait.src=view.photo;
 }
 function paint(animate,animateEvent=false){
  if(!current)return;
  host.dataset.motion=mediaReduced()?'minimal':'cinema';
  const latest=currentMotion?.moments.at(-1),legacy=current.match.events?.at(-1);
  const showLatest=!hiddenMoment||hiddenMoment!==signature(latest??legacy);
  const moment=current.timeoutActive?null:replaying?activeMoment:showLatest?latest:null;
  const view=replaying?activeMoment.history:current.view;
  if(!view)return;
  host.dataset.effect=moment?.clean?'clean':(moment?.kind??'');
  host.dataset.view=replaying?'replay':current.fresh?current.match.status:'stale';
  text(title,replaying?'Повтор розыгрыша':'Площадка');
  drawBoard(view);
  host.dataset.currentLeft=view.left;
  const scope=currentIdentityScope();
  patchPortrait();
  lineups.update({match:current.match,team:current.team,view,moment,identities:scope,showMoment:current.fresh&&!replaying,animateEvent,premium:current.premium,
   serving:replaying?moment?.serve:current.fresh&&current.match.status==='live'&&!current.timeoutActive?current.match.serve:null});
  drawMarkers(view,replaying||moment&&signature(moment.history)===signature(view)?moment:null,animate,scope);
  drawTrail(moment);
  const fallback=showLatest?legacy:null;
  const number=moment?.number??fallback?.number;
  text(eventName,moment?momentLabel(moment):fallback?(playNames[fallback.kind]??reasons[fallback.kind]):showLatest?'Ожидаем розыгрыш':'Действие скрыто');
  const route=moment?.from&&moment?.to?[locationText(moment.from),'→',locationText(moment.to)].join('\u00a0'):
   moment?.from?'Исходная зона '+locationText(moment.from):moment?.to?'Зона назначения '+locationText(moment.to):'';
  text(eventInfo,[moment?name(moment.actor):fallback?name(fallback.actor):'',number!=null?'№'+number:'',
   route||((moment||fallback)?'Траектория не записана':''),moment?.assist?'Ассист · P'+moment.assist.zone:''].filter(Boolean).join(' · '));
  text(eventScore,moment?moment.before.ours+':'+moment.before.theirs+' → '+moment.after.ours+':'+moment.after.theirs:fallback?.score??'');
  replay.hidden=!latest||replaying||current.timeoutActive||!current.fresh;resume.hidden=!replaying;
  hideEvent.hidden=replaying||!(latest||legacy)||current.timeoutActive;text(hideEvent,showLatest?'Скрыть действие':'Показать действие');
  more.hidden=!current.fresh||current.timeoutActive;
  if(more.hidden)more.open=false;
  const historyData=currentMotion?.moments??[];
  // The animation log can be shorter than the public rally log. Use it only
  // to add a supported replay to a matching public score, never to invent one.
  const keyOf=(set,score)=>set+':'+score;
  const motionByScore=new Map(historyData.map(m=>[keyOf(m.set,m.after.ours+':'+m.after.theirs),m]));
  const publicLog=current.premium?publicMatchMoments(current.match):[];
  const toItem=(m,e)=>{
   const identity=m&&scope?.actorSeq===m.seq&&scope?.actor?.number===m.number?scope.actor:null;
   return {motion:m,score:e?.score??m.after.ours+':'+m.after.theirs,set:e?.set??m.set,
    kind:(m?.clean||e?.cleanAttack)?'clean':(m?.kind??e.kind),
    action:m?momentLabel(m):e?.cleanAttack?'Атака в чистое поле':playNames[e.kind]??reasons[e.kind]??'Очко',
    actor:name(m?.actor??e.actor),number:m?.number??e?.number,player:identity?.name??null,
    winner:m?.winner??e.side};
  };
  const fullHistory=publicLog.length?publicLog.map(e=>{
   const motion=motionByScore.get(keyOf(e.set,e.score));
   const exact=motion?.actor===e.actor&&motion.winner===e.side&&motion.kind===e.kind&&
    (motion.number==null||e.number==null||motion.number===e.number);
   return toItem(exact?motion:null,e);
  }):historyData.map(m=>toItem(m));
  const key=signature([Boolean(current.premium),fullHistory]),canReview=current.fresh&&!current.timeoutActive;
  if(historyItems.dataset.key!==key){
   const focused=historyItems.contains(doc.activeElement)?doc.activeElement.dataset.historyKey:null;
   const scrolled=historyItems.scrollLeft;
   historyItems.dataset.key=key;
   historyItems.replaceChildren(...fullHistory.slice().reverse().map(item=>{
    const row=make('li');
    const card=item.motion?button('',()=>startReplay(item.motion)):make('div','live-feed-static');
    const cardKey=keyOf(item.set,item.score),label=item.action+' · '+item.actor+(item.number!=null?' №'+item.number:'')+(item.player?' · '+item.player:'');
    row.dataset.side=item.winner;card.dataset.historyKey=cardKey;
    if(item.motion)card.setAttribute('aria-label','Партия '+item.set+' · '+item.score+' · '+item.action);
    if(current.premium){
     card.dataset.replay=item.motion?'available':'unavailable';
     card.dataset.rallyKind=item.kind;
     const origin=[item.player,item.number!=null?'№'+item.number:null,item.actor].filter(Boolean).join(' · ');
     const state=make('small','live-v3-rally-replay',item.motion?'↻ Повтор':'Без повтора');
     state.setAttribute('aria-hidden',item.motion?'true':'false');
     const actor=make('span','live-v3-rally-actor',origin);actor.title=origin;
     card.append(historySymbol(item.kind),make('strong','live-feed-score',item.score),make('span','live-feed-action',item.action),actor,state);
    }else card.append(make('strong','live-feed-score',item.score),make('span','live-feed-action',label),make('small','live-feed-point','+1'));
    row.append(card);return row;
   }));
   if(scrolled)historyItems.scrollLeft=scrolled;
   if(focused)Array.from(historyItems.querySelectorAll('button')).find(node=>node.dataset.historyKey===focused)?.focus({preventScroll:true});
  }
  history.hidden=(!current.premium&&fullHistory.length===0)||!canReview;
  historyEmpty.hidden=!current.premium||fullHistory.length!==0;
  historyAll.hidden=!current.premium||fullHistory.length<=6;
  const transition=currentMotion?.transition;
  const last=historyData.at(-1),streak=last?historyData.slice().reverse().findIndex(m=>m.set!==last.set||m.winner!==last.winner):-1;
  const run=streak<0?historyData.length:streak;
  const pressure=current.fresh&&!replaying&&['point','setPoint'].includes(current.match.spotlight?.kind)?
   (current.match.spotlight.kind==='point'?'Матчбол':'Сетбол'):null;
  const mvp=current.match.status==='finished'&&current.match.spotlight?.kind==='mvp'?
   pairs.filter(side=>Number.isInteger(current.match.spotlight[side])).map(side=>'MVP '+name(side)+' · №'+current.match.spotlight[side]):[];
  host.dataset.streak=String(run>=7?7:run>=5?5:run>=3?3:0);
  text(note,[pressure,moves[transition],!replaying&&run>=3?name(last.winner)+' · '+run+' подряд':null,...mvp,how].filter(Boolean).join(' · '));
 }
 return {node:host,setIdentities(value){if(value===identities)return;identities=value;patchPortrait();if(current)paint(false);},setAudience(id,count){
  if(current?.match.id!==id)return;
  audienceMatch=id;
  online.hidden=!current.fresh||count===null;
  if(!online.hidden)text(online,count+' онлайн');
 },actions,scoreboardActions,setPremiumTabs(tabs){
  const active=detailTabs.contains(doc.activeElement)?doc.activeElement.dataset.liveMatchTab:null;
  detailTabs.replaceChildren(...(tabs?[tabs]:[]));
  if(active)Array.from(detailTabs.querySelectorAll('button')).find(node=>node.dataset.liveMatchTab===active)?.focus({preventScroll:true});
 },prepareActions(){const share=actions.querySelector('.v3-match-share');if(share&&!share.classList.contains('v3-live-icon')){icon(share,'share',share.textContent);}},commentOnly(comment){if(!currentMotion&&comment?.headline)direct(null,comment);},updateTimeout(panel){
  const old=timeoutSlot.firstElementChild;
  if(panel&&old?.dataset.started===panel.dataset.started&&old?.dataset.side===panel.dataset.side&&old?.dataset.remaining===panel.dataset.remaining)return;
  timeoutSlot.replaceChildren(...(panel?[panel]:[]));
  ground.toggleAttribute('data-timeout',Boolean(panel));
 },update(input){
  const {match,fresh}=input??{};
  const next=match?readPublicCourtMotion(match.courtMotion,match):null;
  const supplied=match?readPublicCourt(match.court):null;
  const view=supplied??(match?.status!=='live'?next?.moments.at(-1)?.history:null);
  if(!match||!view||match.status==='live'&&!supplied){host.removeAttribute('data-v26-match');studioHeader.hidden=true;this.suspend();return false;}
  const old=previousMatch===match.id?currentMotion:null;
  const continuous=!frameSuspended&&previousMatch===match.id&&previousFresh&&fresh===true;
  const newer=continuous&&liveCourtAdvance(old,next??{moments:[],revision:0});
  const firstPoint=continuous&&old?.moments.length===0&&next?.moments.length===1&&next.revision===old.revision+1&&next.transition==='rally'&&next.moments[0].seq===1;
  const finishedSet=continuous&&current?.match?.setsWon&&match.setsWon&&pairs.some(k=>match.setsWon[k]>current.match.setsWon[k]);
  if(autoReplay&&(newer||firstPoint))resetReplay();
  const switched=previousCourt!==signature(view),wasReplaying=replaying;
  const newRevision=old?.revision!==next?.revision;
  if(previousMatch!==match.id){
   hiddenMoment='';historyItems.removeAttribute('data-expanded');historyAll.setAttribute('aria-expanded','false');text(historyAll,'Вся история');
  }
  studioHeader.hidden=!input.premium;
  host.toggleAttribute('data-v26-match',Boolean(input.premium));
  if(input.premium){
   if(series.parentElement!==meta)meta.append(series);
   if(event.parentElement!==expandedEvent)expandedEvent.append(event);
   expandedEvent.hidden=false;
  }else{
   if(series.parentElement!==host)host.insertBefore(series,studio);
   if(event.parentElement!==center)center.insertBefore(event,detail);
   expandedEvent.hidden=true;
  }
  if(previousMatch!==match.id||!continuous||input.timeoutActive){selected=null;resetReplay();}
  if(replaying&&(!activeMoment||!next?.moments.some(m=>signature(m)===signature(activeMoment))))resetReplay();
  if(newRevision&&!(replaying&&wasReplaying)){cancelDirector();stop();}
  current={...input,view};currentMotion=next;previousMatch=match.id;previousFresh=fresh===true;frameSuspended=false;previousCourt=signature(view);
  paint(continuous&&switched&&!replaying,!replaying&&(newer||firstPoint));
  if(input.timeoutActive)arena.suspend();else arena.update(input);
  if(!replaying&&arena.button.getAttribute('aria-expanded')!=='true'&&(newer||firstPoint))direct(next.moments.at(-1),input.commentary);
  if(finishedSet&&motionOK())ground.dataset.setWin=match.status==='finished'?'match':'set';
  return true;
 },suspend(){
  identities=null;frameSuspended=true;previousFresh=false;arena.suspend();resetReplay();
  if(current){current={...current,fresh:false};paint(false);}
 },setVisible(visible){if(displayEnabled===visible)return;displayEnabled=visible;arena.setVisible(visible);if(!visible)exitReplay();}};
}
