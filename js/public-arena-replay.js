/* A lazy UI enhancement over the verified public court, never an alternate feed. */
import {readPublicCourt,readPublicCourtMotion} from './public-court-data.js';

const asset=new URL('../css/public-arena-replay.css',import.meta.url);
const styles=new WeakMap();
function loadStyle(doc){
 if(styles.has(doc))return styles.get(doc);
 const link=doc.createElement('link');link.rel='stylesheet';link.href=asset.href;
 const ready=new Promise((resolve,reject)=>{
  link.addEventListener('load',resolve,{once:true});
  link.addEventListener('error',()=>{link.remove();styles.delete(doc);reject(Error('Arena style unavailable'));},{once:true});
 });
 styles.set(doc,ready);doc.head.append(link);return ready;
}

const sides=['ours','theirs'];
const number=n=>Number.isInteger(n)&&n>=0&&n<=99;
const count=n=>Number.isInteger(n)&&n>=0&&n<=9999;
function publicStats(stats){
 if(!Array.isArray(stats))return [];
 return stats.slice(0,200).filter(r=>r&&sides.includes(r.side)&&number(r.number)&&
  ['points','attack','block','ace'].every(k=>count(r[k])))
  .map(({side,number,points,attack,block,ace})=>({side,number,points,attack,block,ace}));
}
function label(value,fallback){
 return typeof value==='string'&&value.trim()?value.trim().slice(0,160):fallback;
}

/** Keep only validated snapshots and already-published jersey/count metadata. */
export function publicArenaState(input){
 const {match,team,fresh,timeoutActive}=input??{};
 if(fresh!==true||timeoutActive||!['live','break'].includes(match?.status)||
  typeof match.id!=='string'||!match.id||!Number.isInteger(match.set)||match.set<1||match.set>5||
  !sides.every(side=>count(match.score?.[side])))return null;
 const motion=readPublicCourtMotion(match.courtMotion,match);
 if(!motion)return null;
 const view=readPublicCourt(match.court)??(match.status==='break'?motion.moments.at(-1)?.history:null);
 if(!view||view.left==='unknown')return null;
 const moments=motion.moments.filter(row=>row.history.left!=='unknown');
 if(!moments.length)return null;
 return {id:match.id,view,motion:{...motion,moments},status:match.status,
  names:{ours:label(team,'Наша команда'),theirs:label(match.opponent,'Соперник')},
  stats:publicStats(match.stats),serve:match.status==='live'&&sides.includes(match.serve)?match.serve:null};
}

/** Insert button within the court's actions and node before/after existing 2D ground.
 * update on each public snapshot; suspend off route. No fetch/GL before click. */
export function createPublicArenaReplay(doc,{
 load=()=>import('./arena.js'),style=loadStyle,
 onOpen=()=>{},onClose=()=>{},
}={}){
 const win=doc.defaultView;
 const button=doc.createElement('button');button.type='button';button.className='live-court-button arena-toggle';
 button.textContent='3D-повтор';button.hidden=true;button.setAttribute('aria-expanded','false');
 const node=doc.createElement('section');node.className='arena-root';node.hidden=true;
 node.setAttribute('aria-label','Условная 3D-реконструкция розыгрыша');
 const notice=doc.createElement('p');notice.className='arena-status';notice.setAttribute('role','status');notice.hidden=true;
 const mount=doc.createElement('div');mount.className='arena-content';mount.hidden=true;
 node.append(notice,mount);
 let state=null,engine=null,opening=false,generation=0,key='',visible=true,returnTimer=null;
 const arm=()=>!doc.hidden&&visible&&state!==null;
 function close(reason='',restoreFocus=false){
  generation++;opening=false;
  if(returnTimer!==null){win.clearTimeout(returnTimer);returnTimer=null;}
  const previous=engine,wasOpen=!!previous,focusInside=node.contains(doc.activeElement);
  engine=null;previous?.dispose();
  mount.replaceChildren();mount.hidden=true;notice.textContent=reason;notice.hidden=!reason;node.hidden=!reason;
  button.textContent='3D-повтор';button.setAttribute('aria-expanded','false');
  if(wasOpen)onClose();
  if((restoreFocus||focusInside)&&!button.hidden)button.focus({preventScroll:true});
 }
 function fail(){close('3D-просмотр недоступен. Схема 2D и счёт по-прежнему доступны.');}
 button.addEventListener('click',async()=>{
  if(engine||opening){close('',true);return;}
  if(!arm())return;
  const id=state.id,token=++generation;
  opening=true;notice.hidden=false;notice.textContent='Загружаем реконструкцию…';node.hidden=false;
  button.textContent='Отменить 3D-повтор';
  try {
   const [{mountArena}]=await Promise.all([load(),style(doc)]);
   if(token!==generation||!arm()||state.id!==id)return;
   mount.hidden=false;
   engine=mountArena(mount,()=>{if(token===generation)fail();},()=>{if(token===generation)close('',true);});
   engine.update(state,false);
   engine.replayLatest?.();
   if(token!==generation)return;
   notice.hidden=true;
   button.textContent='Закрыть 3D-повтор';button.setAttribute('aria-expanded','true');
   // This deadline is independent of requestAnimationFrame, rendering speed
   // and visibility of the stage within the viewport.
   returnTimer=win.setTimeout(()=>{if(token===generation)close('');},4900);
   onOpen();
  } catch { if(token===generation)fail(); }
  finally { if(token===generation)opening=false; }
 });
 node.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();close('',true);}});
 return {button,node,update(input){
  const next=publicArenaState(input);
  const oldId=state?.id;
  state=next;
  button.hidden=!arm();
  if(!arm()||oldId&&next.id!==oldId){key='';close();if(!arm())return;}
  const stamp=JSON.stringify(next);
  if(stamp===key)return;
  key=stamp;
  try {engine?.update(next,false);} catch {fail();}
 },suspend(){state=null;key='';button.hidden=true;close();},setVisible(value){
  visible=Boolean(value);button.hidden=!arm();if(!visible)close();
 }};
}
