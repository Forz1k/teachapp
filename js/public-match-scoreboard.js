import {publicTimeoutRemaining} from './public-portal.js';

const matchStates=['live','break','finished','upcoming','waiting'];
const beforeServe=match=>['upcoming','waiting'].includes(match?.status);
const sameMatch=(a,b)=>a?.id===b.id||(beforeServe(a)&&a.id===b.scheduledId);
function upcomingStage(match){
 const start=Number.isFinite(match.startedAt)?new Date(match.startedAt):null;
 if(!start||!Number.isFinite(start.getTime()))return 'Счёт появится после начала матча';
 return new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeStyle:'short'}).format(start);
}

export function scoreboardSnapshot({team,match,fresh=false,rehearsal=false}={},now=Date.now()){
 if(!match?.id||!matchStates.includes(match.status))return null;
 const names=[team||'Наша команда',match.opponent||'Соперник'];
 if(beforeServe(match))return {id:match.id,status:match.status==='waiting'?'ОЖИДАНИЕ':'ПРЕДСТОЯЩИЙ МАТЧ',state:match.status,
   stage:upcomingStage(match),names,scores:['—','—'],serve:null,timeout:null,rehearsal};
 if(!match.setsWon)return null;
 const done=match.status==='finished', live=match.status==='live', scores=done?match.setsWon:match.score;
 if(!scores)return null;
 const seconds=fresh&&live?publicTimeoutRemaining(match,now):null;
 const timeout=seconds!==null?{team:match.timeout.side==='ours'?team:match.opponent,seconds}:null;
 const serve=fresh&&live&&!timeout&&['ours','theirs'].includes(match.serve)?match.serve:null;
 const stage=done?'Итог по партиям':((match.set>0?'Партия '+match.set:'Текущая партия')+' · Партии '+match.setsWon.ours+':'+match.setsWon.theirs);
 return {id:match.id,status:done?'ФИНАЛ':!fresh?'ПОСЛЕДНИЙ СЧЁТ':live?'LIVE':'ПЕРЕРЫВ',state:done?'finished':!fresh?'stale':live?'live':'break',
   stage,names,scores:[scores.ours,scores.theirs],serve,timeout,rehearsal};
}

/** The scoreboard is detached from the portal subtree: rerendered match cards
 * cannot interrupt native fullscreen, reset the timer or steal focus. */
export function createMatchScoreboard({document:doc=globalThis.document,window:win=globalThis.window}={}){
 const models=new WeakMap();
 let opened=null,activation=0;
 const build=(tag,className,value='')=>{
  const n=doc.createElement(tag);n.className=className;
  if(value)n.textContent=value;
  return n;
 };
 const describe=(node,value)=>{const label=String(value);if(node.textContent!==label)node.textContent=label;};
 const fullscreenElement=()=>doc.fullscreenElement||doc.webkitFullscreenElement||null;
 function exitNative(target){
  if(fullscreenElement()!==target)return;
  try{const method=doc.exitFullscreen||doc.webkitExitFullscreen;Promise.resolve(method?.call(doc)).catch(()=>{});}catch{}
 }
 function buttonModel(root){const trigger=root?.querySelector('.scoreboard-toggle');return {trigger,input:models.get(trigger)};}
 function sync(root){
  if(!opened)return;
  const {trigger,input}=buttonModel(root);
  if(!input||!sameMatch(opened.input.match,input.match)){close(root);return;}
  opened.root=root;opened.input=input;opened.trigger=trigger;
  trigger.setAttribute('aria-pressed','true');paint(opened);
 }
 function paint(view){
  const next=scoreboardSnapshot(view.input);
  if(!next)return;
  const {board,status,stage,labels,numbers,serveLabels,timeout,timer,timeoutTeam,rehearsal}=view;
  board.dataset.state=next.state;
  describe(status,next.status);describe(stage,next.stage);rehearsal.hidden=!next.rehearsal;
  for(let i=0;i<2;i++){
   describe(labels[i],next.names[i]);describe(numbers[i],next.scores[i]);
   serveLabels[i].hidden=next.serve!==(i===0?'ours':'theirs');
  }
  timeout.hidden=!next.timeout;
  if(next.timeout){
   describe(timeoutTeam,next.timeout.team);
   describe(timer,'0:'+String(next.timeout.seconds).padStart(2,'0'));
  }
  const msg=[next.rehearsal?'Тестовый матч':'',next.status,next.stage,
    next.names[0]+' '+next.scores[0],next.names[1]+' '+next.scores[1],
    next.timeout?'Тайм-аут: '+next.timeout.team:next.serve?'Подаёт '+next.names[next.serve==='ours'?0:1]:''].filter(Boolean).join('. ');
  describe(view.announcement,msg);
 }
 function keepFocus(event){
  const view=opened;
  if(view&&!view.board.contains(event.target))view.exit.focus({preventScroll:true});
 }
 function key(event){
  if(!opened)return;
  if(event.key==='Escape'){event.preventDefault();close();}
  // Exit is the only control; keep Tab within the scoreboard while it's modal.
  else if(event.key==='Tab'){event.preventDefault();opened.exit.focus({preventScroll:true});}
 }
 function fullscreenChanged(){
  const view=opened;if(!view)return;
  if(fullscreenElement()===view.board)view.native=true;
  else if(view.native)close();
 }
 function close(root=opened?.root){
  const view=opened;if(!view)return;
  opened=null;++activation;
  win.clearInterval(view.interval);
  view.observer?.disconnect();
  doc.removeEventListener('keydown',key,true);doc.removeEventListener('focusin',keepFocus,true);
  for(const name of ['fullscreenchange','webkitfullscreenchange'])doc.removeEventListener(name,fullscreenChanged);
  exitNative(view.board);
  view.board.remove();
  for(const n of view.newInert)n.removeAttribute('inert');
  doc.body.classList.remove('match-scoreboard-open','fan-fullscreen');
  const current=buttonModel(root).trigger || (view.trigger?.isConnected?view.trigger:null);
  current?.setAttribute('aria-pressed','false');
  (current||root)?.focus({preventScroll:true});
 }
 function open(trigger,input){
  if(opened||!scoreboardSnapshot(input))return;
  const id=++activation;
  const board=build('section','match-scoreboard');
  board.id='match-scoreboard';
  board.setAttribute('role','dialog');board.setAttribute('aria-modal','true');
  board.setAttribute('aria-labelledby','match-scoreboard-title');
  const header=build('header','match-scoreboard-header'), title=build('h2','match-scoreboard-title','Матч-центр · Табло');
  title.id='match-scoreboard-title';
  const exit=build('button','match-scoreboard-exit','Выйти из табло');exit.type='button';exit.onclick=()=>close();
  header.append(title,exit);
  const grid=build('div','match-scoreboard-grid'), labels=[],numbers=[],serveLabels=[];
  const announce=build('div','visually-hidden');announce.setAttribute('role','status');announce.setAttribute('aria-atomic','true');
  for(const side of ['ours','theirs']){
   const group=build('div','match-scoreboard-team'), label=build('p','match-scoreboard-name'), points=build('strong','match-scoreboard-points'), serve=build('span','match-scoreboard-serve','Подача');
   group.dataset.side=side;labels.push(label);numbers.push(points);serveLabels.push(serve);group.append(label,points,serve);grid.append(group);
  }
  const status=build('p','match-scoreboard-status'),stage=build('p','match-scoreboard-stage'),rehearsal=build('p','match-scoreboard-rehearsal','ТЕСТОВЫЙ МАТЧ');
  const timeout=build('div','match-scoreboard-timeout'),timer=build('strong','match-scoreboard-timer'),timeoutTeam=build('span','match-scoreboard-timeout-team');
  timer.setAttribute('role','timer');timer.setAttribute('aria-label','До конца тайм-аута');
  const copy=build('div','match-scoreboard-timeout-copy');copy.append(build('strong','match-scoreboard-timeout-title','Тайм-аут'),timeoutTeam);
  timeout.append(copy,timer);board.append(header,rehearsal,status,stage,grid,timeout,announce);doc.body.append(board);
  const view={board,root:trigger.closest('#portal'),input,trigger,exit,status,stage,labels,numbers,serveLabels,timeout,timer,timeoutTeam,rehearsal,announcement:announce,newInert:new Set(),native:false};
  opened=view;
  const isolate=()=>{for(const n of doc.body.children){if(n===board||n.matches('script, style, link, noscript')||n.hasAttribute('inert'))continue;n.setAttribute('inert','');view.newInert.add(n);}};
  isolate();
  if(win.MutationObserver){view.observer=new win.MutationObserver(isolate);view.observer.observe(doc.body,{childList:true});}
  doc.body.classList.add('match-scoreboard-open','fan-fullscreen');trigger.setAttribute('aria-pressed','true');
  doc.addEventListener('keydown',key,true);doc.addEventListener('focusin',keepFocus,true);
  for(const name of ['fullscreenchange','webkitfullscreenchange'])doc.addEventListener(name,fullscreenChanged);
  paint(view);exit.focus({preventScroll:true});view.interval=win.setInterval(()=>{if(view.input.fresh&&view.input.match.timeout)paint(view);},250);
  if(fullscreenElement()||doc.fullscreenEnabled===false)return;
  // iPhone and embeds may not implement/allow element fullscreen; the same
  // board remains usable as a full-viewport overlay when native entry fails.
  const request=board.requestFullscreen||board.webkitRequestFullscreen;
  if(request)try{
   Promise.resolve(request.call(board)).then(()=>{
    if(activation!==id)exitNative(board);
    else if(fullscreenElement()===board)view.native=true;
   }).catch(()=>{});
  }catch{}
 }
 function updateTrigger(trigger,input){
  if(!trigger||!scoreboardSnapshot(input))return false;
  trigger.setAttribute('aria-pressed',String(sameMatch(opened?.input.match,input.match)));
  models.set(trigger,input);return true;
 }
 function button(input){
  const trigger=build('button','archive-link scoreboard-toggle','Табло на весь экран');trigger.type='button';
  if(!updateTrigger(trigger,input))return null;
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.onclick=()=>open(trigger,models.get(trigger));
  return trigger;
 }
 return {button,updateTrigger,sync,close};
}
