/* A schematic of published rotational zones, not live positional tracking. */
import {COURT_ANONYMOUS,readPublicCourt} from './public-court-data.js';
import {courtDisplayZones} from './match-protocol.js';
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
