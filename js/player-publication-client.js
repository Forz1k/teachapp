const root='/api/player-publication/';
export const playerPublicationOrigin='https://live.myteachapp.ru';
const jersey=v=>Number.isInteger(v)&&v>=0&&v<=99;
const metrics={points:'Очки',attackKills:'Атаки',aces:'Эйсы',blocks:'Блоки',assists:'Ассисты'};
const positions={setter:'Связующая',outside:'Доигровщица',opposite:'Диагональная',middle:'Центральная блокирующая',libero:'Либеро',universal:'Универсальная'};
const requestOptions=()=>({cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(4500)});
const photoPath=/^\/api\/player-publication\/[\w-]{16,80}\/[\w-]{16,80}\/portrait\/[1-9][0-9]{0,15}\/[\w-]{16,80}$/;
const profileKey=value=>typeof value==='string'&&/^[\w-]{16,80}$/.test(value);
const publicMetrics=s=>Object.fromEntries(Object.keys(metrics).filter(k=>Number.isSafeInteger(s?.[k])&&s[k]>=0&&s[k]<=9999).map(k=>[k,s[k]]));
export function publicRosterRows(value){
 if(!Array.isArray(value?.players)||value.players.length>48)return null;
 const used=new Set(),out=[];
 for(const raw of value.players){
  if(!jersey(raw?.number)||used.has(raw.number))return null;
  const row={number:raw.number};used.add(row.number);
  // A number-only response cannot acquire identity through untrusted URLs or
  // cached/live match rows. Extra fields are accepted from the roster API only.
  if(typeof raw.name==='string'&&raw.name.trim()&&raw.name.length<=120)row.name=raw.name.trim();
  if(Object.hasOwn(positions,raw.position))row.position=positions[raw.position];
  if(typeof raw.photo==='string'&&photoPath.test(raw.photo))row.photo=raw.photo;
  if(row.name&&profileKey(raw.profile))row.profile=raw.profile;
  const stats=publicMetrics(raw.stats);
  if(Object.keys(stats).length)row.stats=stats;
  out.push(row);
 }
 return out;
}
export async function rosterCapability(fetcher=globalThis.fetch,origin=playerPublicationOrigin){
 const response=await fetcher(origin+root+'capability',requestOptions());
 if(response.status===404)return false;
 if(!response.ok||(await response.json()).schema!==1)throw Error('Сервер разрешений недоступен.');
 return true;
}
export async function encodeCoachPortrait(blob){
 if(!(blob instanceof Blob)||blob.type!=='image/webp'||blob.size>96*1024)throw Error('Не удалось подготовить публичную миниатюру.');
 const bytes=new Uint8Array(await blob.arrayBuffer());let result='';
 for(let i=0;i<bytes.length;i+=4096)result+=String.fromCharCode(...bytes.subarray(i,i+4096));
 return btoa(result);
}
export function createCoachPublicationBinding({drafts,available,command,describe=async()=>({}),disabled=()=>false}){
 let authority=null,expected=0,target=null,unavailable=false;
 return {
  get online(){return authority==='server';},
  get localOnly(){return authority==='local';},
  get capabilityUnavailable(){return unavailable;},
  async read(teamId,playerId){
   authority=null;target=null;unavailable=false;
   if(disabled())throw Error('Редактирование недоступно.');
   let server=false;
   try{server=await available(teamId);}catch{unavailable=true;}
   if(disabled())throw Error('Редактирование недоступно.');
   // A failed capability probe permits only a labelled private draft, never
   // a public grant/revocation. Errors after authoritative read attempt stay hard failures.
   if(!server){
    const value=await drafts.read(teamId,playerId);
    if(disabled())throw Error('Редактирование недоступно.');
    target=[teamId,playerId];authority='local';return value;
   }
   const answer=await command(teamId,{action:'read',teamId,playerId});
   if(disabled())throw Error('Редактирование недоступно.');
   target=[teamId,playerId];authority='server';
   expected=answer.revision;return answer.allowed;
  },
  async set(teamId,playerId,allowed,confirmed){
   if(disabled()||!authority||target?.[0]!==teamId||target?.[1]!==playerId)throw Error('Откройте карточку заново.');
   if(authority==='local')return drafts.set(teamId,playerId,allowed,confirmed);
   const extra=allowed?await describe():{};
   if(disabled())throw Error('Редактирование недоступно.');
   const answer=await command(teamId,{...extra,action:'set',teamId,playerId,expected,allowed,confirmed});
   expected=answer.revision;
   return answer.allowed;
  }
 };
}
function parseProfile(value,id){
 const row=publicRosterRows({players:[value]})?.[0];
 if(row?.profile!==id||!Array.isArray(value.history)||value.history.length>24)return null;
 row.history=value.history.flatMap(item=>{
  if(typeof item?.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(item.date)||
   typeof item.opponent!=='string'||!item.opponent.trim()||item.opponent.length>120||!/^([0-5]):([0-5])$/.test(item.score??''))return [];
  return [{date:item.date,opponent:item.opponent.trim(),score:item.score,stats:publicMetrics(item.stats),mvp:item.mvp===true}];
 });
 return row;
}
function profilePanel(el,row,back){
 const go=el('button','sport-link','← К составу');
 go.type='button';go.onclick=back;
 const art=el('div','volley-profile-picture',null,el('span','squad-number','№ '+row.number));
 if(row.photo){
  const photo=el('img','sport-profile-photo');
  Object.assign(photo,{alt:'',width:256,height:320,decoding:'async',referrerPolicy:'no-referrer'});
  photo.onerror=()=>photo.remove();
  art.prepend(photo);photo.src=row.photo;
 }
 const description=el('div','volley-profile-copy',null,el('p','sport-eyebrow','Гимназия №26 · Волейбол'),
  el('h1','',row.name),el('p','',('№ '+row.number+(row.position?' · '+row.position:''))));
 const hero=el('header','volley-profile-banner',null,art,description);
 const summaries=Object.entries(row.stats??{});
 const counts=el('dl','volley-profile-metrics',null,...[
  ...summaries.map(([key,value])=>[metrics[key],value]),
  ...(row.history.length?[['Матчи в истории',row.history.length],['MVP в истории',row.history.filter(g=>g.mvp).length]]:[])
 ].map(([label,value])=>el('div','',null,el('dt','',label),el('dd','',value))));
 const matches=el('section','volley-profile-games',null,el('h2','','История матчей'));
 if(!row.history.length)matches.append(el('p','muted','История не опубликована.'));
 else{
  const ordered=[...row.history].reverse(),values=ordered.map(g=>g.stats.points).filter(Number.isSafeInteger);
  if(values.length>=2){
   const high=Math.max(1,...values),bars=el('ol','volley-profile-trend');
   bars.setAttribute('aria-label','Очки по опубликованным матчам');
   for(const game of ordered){
    const value=game.stats.points,known=Number.isSafeInteger(value),text=known?String(value):'—';
    const bar=el('li','',null,el('strong','',text),el('span','',''));
    bar.title=game.date+' · '+game.opponent+' · '+(known?value+' очк.':'очки не опубликованы');
    bar.setAttribute('aria-label',bar.title);bar.style.setProperty('--level',known?String(value/high):'0');
    bars.append(bar);
   }
   matches.append(el('h3','','Набранные очки'),bars);
  }
  for(const game of row.history)matches.append(el('article','volley-profile-game',null,el('div','',null,
   el('strong','',game.opponent),el('p','muted',game.date.split('-').reverse().join('.')+(game.mvp?' · MVP':''))),
   el('b','',game.score),el('small','muted',Object.entries(game.stats).map(([k,n])=>metrics[k]+': '+n).join(' · '))));
 }
 return [go,hero,counts.childElementCount?counts:null,matches].filter(Boolean);
}
export function renderPublicRoster(el,rows,{openProfile=null}={}){

 const grid=el('div','sport-player-grid published-squad');
 for(const row of rows){
  const jersey='№ '+row.number;
  const badge=el('span','squad-number',jersey);
  if(row.name)badge.setAttribute('aria-hidden','true');
  const art=el('div','squad-art',null,badge);
  const card=el('article','squad-card',null,art);
  if(row.photo){
   const image=el('img','sport-profile-photo');
   Object.assign(image,{alt:'',width:256,height:320,loading:'lazy',decoding:'async',referrerPolicy:'no-referrer'});
   image.onload=()=>art.classList.add('has-photo');
   image.onerror=()=>{art.classList.remove('has-photo');image.remove();};
   art.prepend(image);image.src=row.photo;
  }
  if(row.name||row.position)card.append(el('div','squad-caption',null,
   row.name?el('h3','',null,el('span','squad-prefix',jersey+' · '),row.name):null,row.position?el('p','',row.position):null));
  if(row.stats){
   const list=el('dl','squad-stats');
   for(const [key,value] of Object.entries(row.stats))list.append(el('div','',null,el('dt','',metrics[key]),el('dd','',value)));
   card.append(list);
  }
  if(row.name||row.position||row.photo||row.stats){
   const toggle=el('button','squad-expand','↗');
   toggle.type='button';
   toggle.setAttribute('aria-label','Профиль · '+[jersey,row.name].filter(Boolean).join(' · '));
   toggle.setAttribute('aria-expanded','false');
   toggle.onclick=()=>{
    if(row.profile&&openProfile){openProfile(row.profile);return;}
    const expand=toggle.getAttribute('aria-expanded')!=='true';
    for(const button of grid.querySelectorAll('.squad-expand')){
     const open=button===toggle&&expand;
     button.setAttribute('aria-expanded',String(open));
     button.textContent=open?'×':'↗';
    }
    toggle.focus({preventScroll:true});
    card.scrollIntoView?.({block:'nearest'});
   };
   toggle.onkeydown=e=>{
    if(e.key==='Escape'&&toggle.getAttribute('aria-expanded')==='true'){e.preventDefault();toggle.click();}
   };
   card.append(toggle);
  }
  grid.append(card);
 }
 return grid;
}
export function mountPublishedRoster(el,{fallback=[],origin=location.origin,doc=document,fetcher=globalThis.fetch}={}){
 const panel=el('section','card sport-player-list');panel.id='volley-published-roster';
 const win=doc.defaultView;
 let numbers=[...new Set(fallback.filter(jersey))],interval=null,expiry=null,generation=0,pending=false,observer;
 let previous=null,selected=null,renderedProfile=null,latestRows=[];
 const gridArea=el('div','volley-public-squad'),detailArea=el('div','volley-public-profile');
 detailArea.hidden=true;detailArea.tabIndex=-1;
 panel.append(gridArea,detailArea);
 function closeProfile(focus=false){
  selected=null;renderedProfile=null;detailArea.hidden=true;detailArea.replaceChildren();gridArea.hidden=false;
  if(focus)gridArea.querySelector('.squad-expand')?.focus({preventScroll:true});
 }
 function displayProfile(row){
  const key=JSON.stringify(row);
  if(key!==renderedProfile){detailArea.replaceChildren(...profilePanel(el,row,()=>closeProfile(true)));renderedProfile=key;}
  gridArea.hidden=true;detailArea.hidden=false;
 }
 async function open(id){
  if(!latestRows.some(row=>row.profile===id)||doc.hidden||win.navigator.onLine===false)return;
  selected=id;renderedProfile=null;detailArea.hidden=false;
  detailArea.replaceChildren(el('p','muted','Загружаем профиль…'));gridArea.hidden=true;
  detailArea.focus({preventScroll:true});
  generation++;pending=false;await refresh();
 }
 const render=rows=>{
  latestRows=rows;
  const key=JSON.stringify(rows);
  if(key===previous&&gridArea.querySelectorAll('img').length===rows.filter(r=>r.photo).length)return;
  previous=key;
  const heading=el('div','sport-section-heading',null,el('h2','','Игроки'),el('span','muted','Состав · '+rows.length));
  gridArea.replaceChildren(heading,rows.length?renderPublicRoster(el,rows,{openProfile:open}):el('p','muted','Состав пока не опубликован.'));
 };
 const anonymize=()=>{closeProfile();render(numbers.map(number=>({number})));};
 const clear=()=>{generation++;pending=false;win.clearTimeout(expiry);anonymize();};
 async function refresh(){
  if(!panel.isConnected||doc.hidden||win.navigator.onLine===false||pending)return;
  const g=++generation;pending=true;
  try{
   const response=await fetcher(origin+root+'roster',requestOptions());
   if(response.status===404&&g===generation){win.clearInterval(interval);clear();return;}
   if(!response.ok)throw Error('unavailable');
   const rows=publicRosterRows(await response.json());
   if(!rows)throw Error('invalid profile');
   if(g!==generation||!panel.isConnected||doc.hidden)return;
   // No match-local jersey cross-link; profiles use scoped public identifiers.
   if(rows.length){numbers=rows.map(row=>row.number);render(rows);}else{anonymize();return;}
   win.clearTimeout(expiry);expiry=win.setTimeout(anonymize,15000);
   const id=selected;
   if(id){
    if(!rows.some(r=>r.profile===id)){closeProfile(true);return;}
    const profile=await fetcher(origin+root+'profile/'+id,requestOptions());
    const row=profile.ok?parseProfile(await profile.json(),id):null;
    if(g!==generation||!panel.isConnected||doc.hidden||selected!==id)return;
    if(row)displayProfile(row);else closeProfile(true);
   }
  }catch{if(g===generation)clear();}
  finally{if(g===generation)pending=false;}
 }
 function onVisibility(){if(doc.hidden)clear();else void refresh();}
 function stop(){
  clear();win.clearInterval(interval);observer?.disconnect();
  win.removeEventListener('pagehide',clear);win.removeEventListener('pageshow',refresh);win.removeEventListener('offline',clear);win.removeEventListener('online',refresh);doc.removeEventListener('visibilitychange',onVisibility);
 }
 anonymize();
 queueMicrotask(()=>{
  if(!panel.isConnected)return;
  win.addEventListener('pagehide',clear);win.addEventListener('pageshow',refresh);win.addEventListener('offline',clear);win.addEventListener('online',refresh);doc.addEventListener('visibilitychange',onVisibility);
  observer=new win.MutationObserver(()=>{if(!panel.isConnected)stop();});
  observer.observe(doc.body,{childList:true,subtree:true});
  interval=win.setInterval(refresh,10000);void refresh();
 });
 return panel;
}
