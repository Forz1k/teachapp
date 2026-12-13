/* A schematic of published rotational zones, not live positional tracking. */
import {courtSquads,localPlayer,portrait} from './public-squads.js';
import {COURT_ANONYMOUS,readPublicCourt,readPublicCourtMotion} from './public-court-data.js';
import {courtDisplayZones,reasons,boardPalette} from './match-protocol.js';
const front=zone=>zone===2||zone===3||zone===4;
const label=zone=>front(zone)?'передняя линия':'задняя линия';
let remembered=null;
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
 const view=el(doc,'div','fan-court-layout'),legend=el(doc,'p','fan-court-note',court.left==='unknown'?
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
 section.append(title,view,detail,legend);container.append(section);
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
const how='Схема по записям тренера, не видеоповтор и не трекинг мяча.';
export function liveCourtPoint(court,side,zone){
 if(!pairs.includes(side)||!Number.isInteger(zone)||zone<1||zone>6)return null;
 const left=court?.left==='theirs'?'theirs':'ours',half=side===left?0:1,index=courtDisplayZones(half).indexOf(zone);
 return {x:(half===0?[40,85]:[115,160])[index%2],y:[26,56,86][Math.floor(index/2)]};
}
// One projection for the painted lines, player hit targets and replay paths.
// Use SVG coordinates directly so a flattened CSS 3D layer cannot skew the net.
function floorPoint(x,y){
 const t=(y-11)/90;
 const depth=t/(1.28-.28*t);
 return {x:100+(x-100)*(74+20*depth)/90,y:28+74*depth};
}
function stagePoint(court,side,zone){
 const point=liveCourtPoint(court,side,zone);
 return point?floorPoint(point.x,point.y):null;
}
function locationText(point){return point?'Зона '+point.zone:null;}
const signature=m=>m?JSON.stringify(m):'';
/** A correction, undo, reconnect, or jump is never a new animation. */
export function liveCourtAdvance(previous,next){
 const a=previous?.moments.at(-1),b=next?.moments.at(-1);
 return !!a&&!!b&&next.revision===previous.revision+1&&next.transition==='rally'&&b.seq===a.seq+1;
}
const COMMENT_MS=1250,AUTO_REPLAY_MS=2500,MANUAL_REPLAY_MS=5000;
export function createLiveCourt(doc){
 const make=(tag,cls,value)=>el(doc,tag,cls,value);
 const svg=(tag,attrs={})=>{const n=doc.createElementNS(svgNS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
 const button=(value,click)=>{const n=make('button','live-court-button',value);n.type='button';n.onclick=click;return n;};
 const nodes=new Map(),moving=[],win=doc.defaultView;
 let current=null,currentMotion=null,activeMoment=null,replaying=false,selected=null,previousCourt=null,frameSuspended=true,animation=null,hiddenMoment='';
 let previousMatch=null,previousFresh=false,renderEpoch=0,directorTimer=null,replayTimer=null;
 const host=make('section','card live-court');
 host.setAttribute('aria-label','Интерактивная площадка');
 const title=make('h2','', 'Площадка'),tag=make('span','live-court-tag');
 const bar=make('div','live-court-head');bar.append(title);
 const board=make('header','live-court-board');
 const block=()=>{
  const node=make('div','live-court-side'),team=make('strong','live-court-side-name'),sets=make('small','live-court-sets');
  const label=make('div','live-court-side-label');label.append(team,sets);
  const points=make('strong','live-court-points');
  const logo=make('img','sport-logo');logo.alt='';logo.hidden=true;logo.onerror=()=>{logo.hidden=true;};
  const badge=make('span','sport-crest');
  badge.setAttribute('aria-hidden','true');
  node.append(logo,badge,label,points);
  return {node,team,sets,points,logo,badge};
 };
 const leftBoard=block(),rightBoard=block(),meta=make('div','live-court-board-meta');
 const stage=make('span','live-court-stage'),setsLine=make('span','live-court-series');
 const scores=make('small','sport-sets');
 meta.append(tag,stage,setsLine,scores);
 board.append(leftBoard.node,meta,rightBoard.node);
 const controls=make('div','live-court-controls'),actions=make('div','live-court-actions');
 const wide=button('На весь экран',()=>{try{
  if(doc.fullscreenElement===host){Promise.resolve(doc.exitFullscreen?.()).catch(()=>{});return;}
  if(host.classList.contains('live-court-expanded')){host.classList.remove('live-court-expanded');syncWide();return;}
  if(typeof host.requestFullscreen==='function')Promise.resolve(host.requestFullscreen()).catch(()=>expand());
  else expand();
 }catch{expand();}});
 const syncWide=()=>{const on=doc.fullscreenElement===host||host.classList.contains('live-court-expanded');wide.textContent=on?'Свернуть':'На весь экран';wide.setAttribute('aria-pressed',String(on));};
 const expand=()=>{host.classList.add('live-court-expanded');syncWide();};
 host.addEventListener('fullscreenchange',syncWide);
 syncWide();
 controls.append(wide,actions);bar.append(controls);
 const timeoutSlot=make('div','live-court-timeout');
 const ground=make('div','live-court-ground'),lines=svg('svg',{viewBox:'0 0 200 112','aria-hidden':'true',class:'live-court-lines'});
 const defs=svg('defs'),light=svg('linearGradient',{id:'live-court-light',x1:'0%',x2:'0%',y1:'0%',y2:'100%'});
 light.append(svg('stop',{offset:'0%','stop-color':'#fff3df','stop-opacity':.14}),
  svg('stop',{offset:'48%','stop-color':'#fff3df','stop-opacity':.025}),
  svg('stop',{offset:'100%','stop-color':'#100b1b','stop-opacity':.22}));
 const plank=svg('pattern',{id:'sport-maple',width:32,height:8,patternUnits:'userSpaceOnUse'});
 for(let i=0;i<8;i++){
  const x=(i*13)%31;
  plank.append(svg('path',{d:'M0 '+i+'h32 M'+x+' '+i+'v1',stroke:'#9d4725','stroke-width':.08,opacity:.48}),
   svg('rect',{x:0,y:i,width:x,height:.97,fill:i%2?'#ffdc90':'#c86327',opacity:.12}));
 }
 defs.append(light,plank);lines.append(defs);
 const xy=(x,y)=>{const a=floorPoint(x,y);return a.x+','+a.y;};
 const surface=(a,b)=>[xy(a,11),xy(b,11),xy(b,101),xy(a,101)].join(' ');
 lines.append(svg('polygon',{points:surface(10,100),class:'live-court-surface left'}),
  svg('polygon',{points:surface(100,190),class:'live-court-surface right'}),
  svg('polygon',{points:surface(10,190),fill:'url(#sport-maple)'}),
  svg('polygon',{points:surface(10,190),fill:'url(#live-court-light)'}),
  svg('polygon',{points:surface(10,190),class:'live-court-outline'}),
  svg('path',{d:[70,130].map(x=>'M'+xy(x,11)+'L'+xy(x,101)).join(' '),class:'live-court-three'}),
  svg('path',{d:'M100 24v82',class:'live-court-net'}));
 const overlays=svg('svg',{viewBox:'0 0 200 112','aria-hidden':'true',class:'live-court-overlay'}),ghosts=svg('g'),assistLine=svg('path',{class:'live-court-assist-path'}),arrow=svg('path',{class:'live-court-arrow'});
 const trail=svg('path',{class:'live-court-trail'}),impact=svg('circle',{r:5.5,class:'live-court-impact'});
 const ball=svg('g',{class:'live-court-ball'});ball.append(svg('circle',{r:5.1,class:'live-court-ball-halo'}),svg('circle',{r:3,class:'live-court-ball-shell'}),svg('path',{d:'M-2.7 0c2-1 3-.8 4.9 1.6M0-2.8c1 1.2 1.5 2 1.2 3.9m-3.1 1c.3-1.6.1-2.7-.5-3.6',class:'live-court-ball-seam'}));
 const impactRing=svg('circle',{r:5.5,class:'live-court-impact-ring'});
 overlays.append(ghosts,assistLine,trail,arrow,impact,impactRing,ball);
 const highlight=make('div','live-court-highlight');highlight.setAttribute('aria-hidden','true');
 highlight.append(make('small','','РОЗЫГРЫШ'),make('strong'));
 const commentator=make('aside','live-court-comment');
 commentator.setAttribute('role','status');commentator.hidden=true;
 const commentTitle=make('strong'),commentDetail=make('span');
 commentator.append(make('small','','КОММЕНТАТОР'),commentTitle,commentDetail);
 const markers=make('div','live-court-players'),missing=make('span','live-court-missing','Расстановка соперника не опубликована');
 const floor=make('div','sport-floor');
 const net=make('div','sport-net');net.setAttribute('aria-hidden','true');
 const lights=make('div','sport-lights');lights.setAttribute('aria-hidden','true');
 lights.append(make('i'),make('i'));
 for(const layer of [lines,overlays])layer.setAttribute('preserveAspectRatio','none');
 floor.append(lines,net,overlays);
 ground.append(lights,floor,markers,missing,highlight,timeoutSlot);
 const detail=make('p','live-court-player-info','Нажми на номер, чтобы увидеть игрока и зону.');detail.setAttribute('aria-live','polite');
 const event=make('div','live-court-event'),eventName=make('strong'),eventInfo=make('span','live-court-event-info'),eventScore=make('strong','live-court-event-score');
 const eventCopy=make('div','live-court-event-copy');eventCopy.append(make('small','','ПОСЛЕДНЕЕ ДЕЙСТВИЕ'),eventName,eventInfo);
 const replay=button('Повтор',()=>{const m=activeMoment??currentMotion?.moments.at(-1);if(m)startReplay(m);});
 const resume=button('Вернуться к LIVE',()=>exitReplay());
 const hideEvent=button('Скрыть действие',()=>{hiddenMoment=hiddenMoment?'':signature(currentMotion?.moments.at(-1)??current.match.events?.at(-1));stop();paint(false);});
 const actorPhoto=make('button','sport-event-face');actorPhoto.type='button';
 event.append(actorPhoto,eventCopy,eventScore,replay,resume,hideEvent);
 const rallies=make('section','sport-feed');
 const history=make('details','live-court-history');history.append(make('summary','','Все доступные повторы'));const historyItems=make('ol');history.append(historyItems);
 host.addEventListener('keydown',e=>{if(e.key==='Escape'){if(replaying)resume.click();else if(host.classList.contains('live-court-expanded')){host.classList.remove('live-court-expanded');syncWide();}}});
 const note=make('p','live-court-footnote',how);host.append(board,ground,bar,event,detail,rallies,history,note,commentator);
 const updateSquads=courtSquads(doc,host);
 const mediaReduced=()=>Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
 const motionOK=()=>!doc.hidden&&!mediaReduced();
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
 function drawPlayerInfo(view){
  host.toggleAttribute('data-selected',!!selected);
  const n=selected?view?.[selected.side]?.[selected.zone-1]:null;
  if(n==null){text(detail,'Нажми на номер, чтобы увидеть игрока и зону.');return;}
  const extra=(!replaying&&n>=0)?current.match.stats?.find(r=>r.side===selected.side&&r.number===n):null;
  const who=localPlayer(current.match,selected.side,n)?.name||syntheticName(selected.side,n);
  text(detail,[name(selected.side),'Зона '+selected.zone,n<0?'номер не опубликован':'№'+n,who,
   extra?'Очки: '+extra.points+' · Атаки: '+extra.attack+' · Эйсы: '+extra.ace+' · Блоки: '+extra.block:''].filter(Boolean).join(' · '));
 }
 function drawBoard(view){
  const {match,fresh}=current,final=match.status==='finished',left=view.left==='theirs'?'theirs':'ours';
  const score=final?match.setsWon:match.score;
  const serving=fresh&&match.status==='live'&&!current.timeoutActive?match.serve:null;
  host.toggleAttribute('data-test-colors',Boolean(current.test||current.deviceTest));
  for(const [side,slot] of [[left,leftBoard],[left==='ours'?'theirs':'ours',rightBoard]]){
   slot.node.dataset.side=side;
   slot.points.dataset.scoreSide=side;
   const source=side==='ours'&&current.crest?current.crest:match.logos?.[side];
   slot.badge.hidden=!!source;
   slot.logo.onerror=()=>{slot.logo.hidden=true;slot.badge.hidden=false;};
   text(slot.badge,(name(side)||'').split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('').toUpperCase());
   slot.logo.hidden=!source;
   if(source&&slot.logo.getAttribute('src')!==source)slot.logo.src=source;
   if(!source)slot.logo.removeAttribute('src');
   const color=boardPalette[match.colors?.[side]]?.start;
   if(color&&match.colors.ours!==match.colors.theirs)host.style.setProperty('--club-'+side,color);
   else host.style.removeProperty('--club-'+side);
   const title=name(side)||'Команда',n=score?.[side];
   text(slot.team,title);slot.team.title=title;
   text(slot.points,Number.isInteger(n)?String(n):'–');
   text(slot.sets,serving===side?'● Подача':'');
   slot.node.classList.toggle('is-serving',serving===side);
  }
  text(tag,!fresh?'НЕ ОБНОВЛЯЕТСЯ':final?'ФИНАЛ':current.timeoutActive?'ТАЙМ-АУТ':match.status==='break'?'ПЕРЕРЫВ':(current.test||current.deviceTest?'ТЕСТ · LIVE':'LIVE'));
  const pressure=fresh&&match.status==='live'&&({point:'Матчбол',setPoint:'Сетбол'})[match.spotlight?.kind];
  text(stage,pressure|| (final?'По партиям':((replaying?'Счёт сейчас · партия ':'Партия ')+match.set)));
  const sets=match.setsWon,right=left==='ours'?'theirs':'ours';
  text(scores,(match.sets||[]).map(s=>s[left]+':'+s[right]).join('  ·  '));
  scores.hidden=!scores.textContent;
  text(setsLine,!final&&Number.isInteger(sets?.[left])&&Number.isInteger(sets?.[right])?sets[left]+' : '+sets[right]+' по партиям':'');
  tag.classList.toggle('is-live',fresh&&match.status==='live'&&!current.timeoutActive);
 }
 function drawMarkers(view,moment,animate){
  const left=view.left==='theirs'?'theirs':'ours';
  missing.hidden=!!view.theirs;missing.dataset.side=left==='theirs'?'left':'right';
  const keep=new Set();
  let selectedHere=false;
  for(const side of pairs){
   const line=view[side]??[],counts=new Map();
   for(const n of line)counts.set(n,(counts.get(n)??0)+1);
   for(const [i,n] of line.entries()){
    const zone=i+1,key=side+':'+(n>=0&&counts.get(n)===1?'n'+n:'z'+zone),coord=stagePoint(view,side,zone);
    keep.add(key);
    let entry=nodes.get(key);const entering=!entry;
    if(entering){
     const nbtn=make('button','live-court-player');nbtn.type='button';
     nbtn.append(make('strong','live-court-number'),make('span','live-court-name'),make('span','live-court-server','🏐'));
     nbtn.onclick=()=>{selected={side,zone:Number(nbtn.dataset.zone),key};drawPlayerInfo(replaying?activeMoment.history:current.view);for(const x of nodes.values())x.btn.setAttribute('aria-pressed',String(x.btn===nbtn));};
     entry={btn:nbtn,x:coord.x,y:coord.y};nodes.set(key,entry);markers.append(nbtn);
    }
    const {btn}=entry;
    btn.dataset.side=side;btn.dataset.zone=String(zone);
    const serving=(replaying?moment.serve:current.fresh&&current.match.status==='live'&&!current.timeoutActive?current.match.serve:null)===side&&zone===1;
    const isAuthor=isSame(moment?.author,side,zone),isAssist=isSame(moment?.assist,side,zone);
    btn.classList.toggle('is-serving',serving);btn.classList.toggle('is-author',isAuthor);btn.classList.toggle('is-assist',isAssist);
    btn.classList.toggle('is-target',isSame(moment?.to,side,zone));
    if(selected?.key===key){selected.zone=zone;selectedHere=true;}
    btn.setAttribute('aria-pressed',String(selected?.key===key));
    const fullName=syntheticName(side,n);
    btn.setAttribute('aria-label',[name(side),'P'+zone,n<0?'номер не опубликован':'номер '+n,fullName,serving?'Подача':''].filter(Boolean).join(', '));
    btn.dataset.matchControl='live-court-'+key;
    btn.style.left=coord.x/2+'%';btn.style.top=coord.y/112*100+'%';
    text(btn.children[0],n<0?'•':String(n));text(btn.children[1],fullName);btn.children[2].hidden=!serving;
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
  const a=stagePoint(m.history,m.from.side,m.from.zone),b=stagePoint(m.history,m.to.side,m.to.zone);
  if(!a||!b||a.x===b.x&&a.y===b.y)return null;
  const lift=m.kind==='tip'?25:m.kind==='ace'?26:16;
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
  const old=moment?.history,end=moment?.from??moment?.author,actor=end&&stagePoint(old,end.side,end.zone);
  const setter=moment?.assist&&stagePoint(old,moment.assist.side,moment.assist.zone);
  assistLine.setAttribute('d',old?.left!=='unknown'&&actor&&setter?
   'M'+setter.x+' '+setter.y+' L'+actor.x+' '+actor.y:'');
  const ghostsNeeded=old&&!replaying&&signature(old)!==signature(current.view);
  const marks=ghostsNeeded&&old.left!=='unknown'?[moment.author,moment.to,moment.assist].filter(Boolean).map(p=>stagePoint(old,p.side,p.zone)):[];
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
  const setter=m.assist&&stagePoint(m.history,m.assist.side,m.assist.zone);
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
 function cancelDirector(){
  win?.clearTimeout(directorTimer);directorTimer=null;commentator.hidden=true;
 }
 function resetReplay(){
  cancelDirector();win?.clearTimeout(replayTimer);replayTimer=null;
  replaying=false;activeMoment=null;stop();
 }
 function exitReplay(){resetReplay();paint(false);}
 function startReplay(m,manual=true){
  if(!current?.fresh||current.timeoutActive||!currentMotion?.moments.some(x=>signature(x)===signature(m)))return;
  cancelDirector();win?.clearTimeout(replayTimer);
  replaying=true;activeMoment=m;paint(false);play(m);
  replayTimer=win?.setTimeout(exitReplay,manual?MANUAL_REPLAY_MS:AUTO_REPLAY_MS);
 }
 function direct(m,comment){
  if(!current?.fresh||current.timeoutActive||current.match.status!=='live'||doc.hidden||!host.isConnected)return;
  cancelDirector();
  text(commentTitle,comment?.headline||(m&&momentLabel(m))||'Розыгрыш');
  text(commentDetail,comment?.detail||(m&&name(m.actor))||'');
  commentator.hidden=false;
  directorTimer=win?.setTimeout(()=>{
   cancelDirector();
   if(m&&motionOK()&&!replaying&&signature(m)===signature(currentMotion?.moments.at(-1)))startReplay(m,false);
  },COMMENT_MS);
 }
 function paint(animate){
  if(!current)return;
  host.dataset.motion=mediaReduced()?'minimal':'cinema';
  const latest=currentMotion?.moments.at(-1),legacy=current.match.events?.at(-1);
  const showLatest=!hiddenMoment||hiddenMoment!==signature(latest??legacy);
  const moment=current.timeoutActive?null:replaying?activeMoment:showLatest?latest:null;
  const view=replaying?activeMoment.history:current.view;
  host.toggleAttribute('data-selected',!!selected);
  if(!view)return;
  host.dataset.effect=moment?.clean?'clean':(moment?.kind??'');
  host.dataset.view=replaying?'replay':current.fresh?current.match.status:'stale';
  text(title,replaying?'Повтор розыгрыша':'Площадка');
  drawBoard(view);
  host.dataset.currentLeft=view.left;
  drawMarkers(view,replaying||moment&&signature(moment.history)===signature(view)?moment:null,animate);
  drawTrail(moment);
  const fallback=showLatest?legacy:null;
  updateSquads(current,view,replaying,moment??fallback);
  const number=moment?.number??fallback?.number;
  text(eventName,moment?momentLabel(moment):fallback?(playNames[fallback.kind]??reasons[fallback.kind]):showLatest?'Ожидаем розыгрыш':'Действие скрыто');
  const route=moment?.from&&moment?.to?[locationText(moment.from),'→',locationText(moment.to)].join(' '):
   moment?.from?'Исходная зона '+locationText(moment.from):moment?.to?'Зона назначения '+locationText(moment.to):'';
  const actor=(moment||fallback)?.actor,player=localPlayer(current.match,actor,number);
  const eventKey=[current.match.id,actor,number].join('/');
  if(actorPhoto.dataset.key!==eventKey){
   actorPhoto.dataset.key=eventKey;
   actorPhoto.replaceChildren(...(number!=null?[portrait(doc,player,number)]:[]));
  }
  actorPhoto.hidden=number==null;
  event.dataset.side=actor||'';
  event.classList.toggle('has-actor',!!actor&&number!=null);
  actorPhoto.onclick=()=>{
   if(!pairs.includes(actor)||!Number.isInteger(number))return;
   host.querySelector('.sport-squad[data-side="'+actor+'"] [data-jersey="'+number+'"]')?.click();
  };
  event.dataset.kind=(moment||fallback)?.kind||'';
  text(eventInfo,[player?.name||(actor&&name(actor)),number!=null?'№'+number:'',
   route,moment?.assist?'Ассист · P'+moment.assist.zone:''].filter(Boolean).join(' · '));
  text(eventScore,moment?moment.before.ours+':'+moment.before.theirs+' → '+moment.after.ours+':'+moment.after.theirs:fallback?.score??'');
  replay.hidden=!latest||replaying||current.timeoutActive||!current.fresh;resume.hidden=!replaying;
  hideEvent.hidden=replaying||!(latest||legacy);text(hideEvent,showLatest?'Скрыть действие':'Показать действие');
  const historyData=currentMotion?.moments??[];
  const key=signature(historyData);
  if(historyItems.dataset.key!==key){
   historyItems.dataset.key=key;
   historyItems.replaceChildren(...historyData.slice().reverse().map(m=>{
    const row=make('li'),b=button('Партия '+m.set+' · '+m.after.ours+':'+m.after.theirs+' · '+momentLabel(m),()=>startReplay(m));row.append(b);return row;
   }));
  }
  history.hidden=historyData.length===0||current.timeoutActive||!current.fresh;
  actorPhoto.disabled=!(pairs.includes(actor)&&Number.isInteger(number)&&host.querySelector('.sport-squad[data-side="'+actor+'"] [data-jersey="'+number+'"]'));
  if(!actorPhoto.disabled)actorPhoto.setAttribute('aria-label','Статистика игрока №'+number);
  else actorPhoto.removeAttribute('aria-label');
  const events=current.match.events?.slice(-4)??[];
  const stamp=signature([current.match.id,events,current.team,current.match.opponent,current.fresh,historyData]);
  rallies.hidden=!events.length||current.timeoutActive||replaying||!showLatest;
  if(rallies.dataset.stamp!==stamp){
   rallies.dataset.stamp=stamp;rallies.replaceChildren(make('h3','','Последние розыгрыши'));
   for(const e of events.slice().reverse()){
    const m=current.fresh&&historyData.find(item=>item.set===e.set&&item.after.ours+':'+item.after.theirs===e.score&&item.kind===e.kind);
    const row=make(m?'button':'div','sport-rally');
    if(m){row.type='button';row.onclick=()=>startReplay(m);}
    row.dataset.side=e.side;
    const person=localPlayer(current.match,e.actor,e.number);
    row.append(make('b','',e.score),make('strong','',e.cleanAttack?'В чистое поле':playNames[e.kind]||reasons[e.kind]),
     make('span','',person?.name||[name(e.actor),e.number!=null?'№'+e.number:''].filter(Boolean).join(' · ')),
     make('small','','+1 '+name(e.side)),make('span','',m?'▶':''));
    rallies.append(row);
   }
  }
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
 return {node:host,actions,commentOnly(comment){if(!currentMotion&&comment?.headline)direct(null,comment);},updateTimeout(panel){
  const old=timeoutSlot.firstElementChild;
  if(panel&&old?.dataset.started===panel.dataset.started&&old?.dataset.side===panel.dataset.side)return;
  timeoutSlot.replaceChildren(...(panel?[panel]:[]));
  ground.toggleAttribute('data-timeout',Boolean(panel));
 },update(input){
  const {match,fresh}=input??{};
  const next=match?readPublicCourtMotion(match.courtMotion,match):null;
  const supplied=match?readPublicCourt(match.court):null;
  const view=supplied??(match?.status!=='live'?next?.moments.at(-1)?.history:null);
  if(!match||!view||match.status==='live'&&!supplied){this.suspend();return false;}
  const old=previousMatch===match.id?currentMotion:null;
  const continuous=!frameSuspended&&previousMatch===match.id&&previousFresh&&fresh===true;
  const newer=continuous&&liveCourtAdvance(old,next??{moments:[],revision:0});
  const firstPoint=continuous&&old?.moments.length===0&&next?.moments.length===1&&next.revision===old.revision+1&&next.transition==='rally'&&next.moments[0].seq===1;
  const finishedSet=continuous&&current?.match?.setsWon&&match.setsWon&&pairs.some(k=>match.setsWon[k]>current.match.setsWon[k]);
  const switched=previousCourt!==signature(view),wasReplaying=replaying;
  const newRevision=old?.revision!==next?.revision;
  if(previousMatch!==match.id)hiddenMoment='';
  if(previousMatch!==match.id||!continuous||input.timeoutActive){selected=null;resetReplay();}
  if(replaying&&(!activeMoment||!next?.moments.some(m=>signature(m)===signature(activeMoment))))resetReplay();
  if(newRevision&&!(replaying&&wasReplaying)){cancelDirector();stop();}
  current={...input,view};currentMotion=next;previousMatch=match.id;previousFresh=fresh===true;frameSuspended=false;previousCourt=signature(view);
  paint(continuous&&switched&&!replaying);
  if(!replaying&&(newer||firstPoint))direct(next.moments.at(-1),input.commentary);
  if(finishedSet&&motionOK())ground.dataset.setWin=match.status==='finished'?'match':'set';
  return true;
 },suspend(){frameSuspended=true;previousFresh=false;resetReplay();},setVisible(visible){if(!visible)exitReplay();}};
}
