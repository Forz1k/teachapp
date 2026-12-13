// Input is restricted to public match fields. Jersey numbers are match-scoped.
const sides=['ours','theirs'];
const metrics={points:'Очки',attack:'Атаки',ace:'Эйсы',block:'Блоки',tip:'Скидки'};
const numberOK=n=>Number.isInteger(n)&&n>=0&&n<=99;
export function squadRows(match,side,court=match.court){
 const line=court?.[side]||[];
 const stats=new Map((match.stats||[]).filter(r=>r.side===side&&numberOK(r.number)).map(r=>[r.number,r]));
 const award=match.status==='finished'&&match.spotlight?.kind==='mvp'?match.spotlight[side]:null;
 const numbers=new Set([...line,...stats.keys(),award].filter(numberOK));
 return [...numbers].map(number=>({number,row:stats.get(number),zone:line.indexOf(number)+1,mvp:number===award}));
}
function node(doc,tag,cls,label){
 const el=doc.createElement(tag);el.className=cls;
 if(label!=null)el.textContent=label;
 return el;
}
// Private previews are bound to an in-memory object, never to an ID from the wire.
// JSON received from the viewer transport cannot grant access to this registry.
const previews=new WeakMap();
export function attachLocalRoster(match,roster){
 previews.set(match,roster);
}
export function localPlayer(match,side,number){
 return previews.get(match)?.[side]?.get(number);
}
export function portrait(doc,person,number){
 const avatar=node(doc,'span','sport-avatar');
 if(person?.image?.startsWith('blob:')||person?.image?.startsWith('data:image/webp;base64,')){
  const image=node(doc,'img','');
  image.alt='';image.decoding='async';image.loading='lazy';
  image.onerror=()=>image.remove();image.src=person.image;avatar.append(image);
 }
 avatar.append(node(doc,'span','sport-jersey',number));
 return avatar;
}
function profile(doc,team,player,match,side){
 const person=localPlayer(match,side,player.number);
 const dialog=node(doc,'dialog','sport-profile');
 dialog.dataset.snapshot=JSON.stringify([match.id,match.stats,match.spotlight]);
 const close=node(doc,'button','sport-close','Закрыть');
 close.type='button';close.onclick=()=>dialog.close();
 dialog.setAttribute('aria-label',team+' · №'+player.number);
 dialog.dataset.side=side;
 const identity=node(doc,'div','sport-identity'),copy=node(doc,'div','');
 copy.append(node(doc,'small','',team),node(doc,'h2','',person?.name||'Игрок №'+player.number),
  node(doc,'p','', [person?.position,player.mvp?'MVP матча':player.zone?'Зона '+player.zone:null].filter(Boolean).join(' · ')));
 identity.append(portrait(doc,person,player.number),copy);dialog.append(identity);
 dialog.append(node(doc,'h3','','Статистика матча'));
 if(player.row){
  const grid=node(doc,'dl','sport-metrics');
  for(const [key,label] of Object.entries(metrics)){
   if(!Number.isFinite(player.row[key]))continue;
   const cell=node(doc,'div','');
   cell.append(node(doc,'dt','',label),node(doc,'dd','',player.row[key]));grid.append(cell);
  }
  dialog.append(grid);
  if(player.row.points>0){
   const breakdown=node(doc,'div','sport-breakdown');
   for(const [key,title] of Object.entries(metrics)){
    if(key==='points'||!player.row[key])continue;
    const bar=node(doc,'div','sport-bar');
    const fill=node(doc,'i','');fill.style.width=Math.min(100,100*player.row[key]/player.row.points)+'%';
    bar.append(node(doc,'span','',title),fill,node(doc,'b','',player.row[key]));breakdown.append(bar);
   }
   if(breakdown.childElementCount)dialog.append(breakdown);
  }
 }else dialog.append(node(doc,'p','','Индивидуальная статистика не опубликована.'));
 dialog.append(close);dialog.onclose=()=>dialog.remove();(doc.fullscreenElement||doc.body).append(dialog);
 dialog.onclick=e=>{
  const box=dialog.getBoundingClientRect();
  if(e.target===dialog&&(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom))dialog.close();
 };
 dialog.showModal();
}
export function squad(doc,match,side,team,{court=match.court,fresh=false,awardOnly=false,replay=false}={}){
 const group=node(doc,'section','sport-squad'+(awardOnly?' sport-award':''));
 group.dataset.side=side;
 const head=node(doc,'h3','',team);
 if(!awardOnly&&court?.[side])head.append(node(doc,'small','',replay?'Повтор':fresh?'На площадке':'Состав'));
 group.append(head);
 let split=false;
 for(const player of squadRows(match,side,court)){
  if(awardOnly&&!player.mvp)continue;
  if(!awardOnly&&!player.zone&&!split){
   split=true;group.append(node(doc,'small','sport-sub',court?'Другие участники':'По протоколу'));
  }
  const serving=fresh&&!replay&&match.status==='live'&&match.serve===side&&!(match.timeout?.deadline>Date.now())&&player.zone===1;
  const btn=node(doc,'button','sport-player');btn.type='button';btn.dataset.jersey=player.number;
  if(serving)btn.classList.add('serving');
  if(player.mvp)btn.classList.add('awarded');
  const label=player.mvp?'MVP':serving?'Подаёт':player.zone?'Зона '+player.zone:'№'+player.number;
  const person=localPlayer(match,side,player.number);
  const identity=node(doc,'span','sport-player-copy');
  const title=person?.name||'Игрок №'+player.number;
  if(awardOnly)identity.append(node(doc,'strong','sport-mvp-title','MVP'));
  identity.append(node(doc,'strong','sport-player-name',title));
  const subtitle=[person?.position,serving?'Подаёт':player.zone?'Зона '+player.zone:null,player.mvp&&!awardOnly?'MVP':null].filter(Boolean).join(' · ');
  if(subtitle)identity.append(node(doc,'small','',subtitle));
  btn.append(portrait(doc,person,player.number),identity);
  if(awardOnly&&player.row){
   const details=node(doc,'span','sport-detail');
   for(const k of ['attack','ace','block','tip'])if(Number.isFinite(player.row[k]))details.append(node(doc,'span','',metrics[k]+' · '+player.row[k]));
   btn.append(details);
  }
  if(player.row){
   const total=node(doc,'span','sport-total',player.row.points);
   total.append(node(doc,'small','','очк.'));btn.append(total);
  }
  btn.setAttribute('aria-label',team+' · '+title+' · '+label+' · Статистика');
  btn.onclick=()=>profile(doc,team,player,match,side);group.append(btn);
 }
 return group.querySelector('button')?group:null;
}
export function squadPage(doc,match,team,options={}){
 const grid=node(doc,'div','sport-pair');
 if(options.celebrate)grid.classList.add('sport-podium');
 if(match)for(const side of sides){
  const panel=squad(doc,match,side,side==='ours'?team:match.opponent,options);
  if(panel)grid.append(panel);
 }
 return grid.childElementCount?grid:null;
}
export function courtSquads(doc,host){
 let key='',previous=null;
 const group=node(doc,'div','sport-rails');
 host.append(group);
 return ({match,team,fresh},view,replaying,moment)=>{
  const left=view.left==='theirs'?'theirs':'ours';
  const next=JSON.stringify([match.id,team,match.opponent,view,match.stats,match.serve,match.status,!!match.timeout,match.spotlight,fresh,replaying]);
  if(key!==next){
   key=next;
   const focus=doc.activeElement;
   const jersey=focus?.dataset?.jersey,side=focus?.parentNode?.dataset?.side;
   const panels=sides.map(s=>squad(doc,match,s,s==='ours'?team:match.opponent,{court:view,fresh,replay:replaying}));
   group.replaceChildren(...panels.filter(Boolean));
   for(const panel of group.children)panel.dataset.edge=panel.dataset.side===left?'left':'right';
   host.classList.toggle('has-squads',panels.every(Boolean));
   if(jersey&&side&&sides.includes(side)&&/^\d+$/.test(jersey))group.querySelector('[data-side="'+side+'"] [data-jersey="'+jersey+'"]')?.focus({preventScroll:true});
  }
  const score=match.score?.ours+match.score?.theirs;
  const aligned=moment?.after
   ?moment.after.ours===match.score?.ours&&moment.after.theirs===match.score?.theirs
   :moment?.set===match.set&&moment?.score===match.score?.ours+':'+match.score?.theirs;
  const motion=doc.documentElement.dataset.motion==='full'&&!doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const live=fresh&&!replaying&&match.status==='live'&&!doc.hidden;
  if(live&&motion&&previous?.live&&previous.id===match.id&&previous.set===match.set&&score===previous.score+1&&moment&&aligned&&sides.includes(moment.actor)&&numberOK(moment.number)){
   const player=group.querySelector('[data-side="'+moment.actor+'"] [data-jersey="'+moment.number+'"]');
   const color=({ace:'#2585ff',block:'#8b5cf6',kill:'#22c97a',tip:'#f4c76a'})[moment.kind]||'#ef5350';
   if(moment.kind!=='point')player?.animate?.([{boxShadow:'inset 4px 0 '+color,backgroundColor:color+'58'},{boxShadow:'inset 0 0 transparent'}],{duration:1350});
  }
  previous={live,id:match.id,score,set:match.set};
 };
}
