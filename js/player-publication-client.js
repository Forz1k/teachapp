import {publicIdentityFrameKey} from './public-match-identity.js';
const root='/api/player-publication/';
export const playerPublicationOrigin='https://live.myteachapp.ru';
const jersey=v=>Number.isInteger(v)&&v>=0&&v<=99;
const metrics={points:'Очки',attackKills:'Атаки',aces:'Эйсы',blocks:'Блоки',assists:'Ассисты'};
const positions={setter:'Связующая',outside:'Доигровщица',opposite:'Диагональная',middle:'Центральная блокирующая',libero:'Либеро',universal:'Универсальная'};
const requestOptions=()=>({cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(4500)});
const photoPath=/^\/api\/player-publication\/[\w-]{16,80}\/[\w-]{16,80}\/portrait\/[1-9][0-9]{0,15}\/[\w-]{16,80}$/;
const profileKey=value=>typeof value==='string'&&/^[\w-]{16,80}$/.test(value);
const publicMetrics=s=>Object.fromEntries(Object.keys(metrics).filter(k=>Number.isSafeInteger(s?.[k])&&s[k]>=0&&s[k]<=9999).map(k=>[k,s[k]]));
// Only an authoritative cohort response can define the comparison context.
const contextKey=v=>typeof v==='string'&&/^[A-Za-z0-9_/-]{1,80}$/.test(v);
function rosterStatsContext(value){
 const {period,competition,snapshot}=value?.statsContext??{};
 if(value?.authoritative!==true||![period,competition,snapshot].every(contextKey))return null;
 return {key:JSON.stringify([period,competition,snapshot]),snapshot};
}
export function publicRosterRows(value){
 if(!Array.isArray(value?.players)||value.players.length>48)return null;
 const cohort=rosterStatsContext(value);
 const used=new Set(),out=[];
 for(const raw of value.players){
  if(!jersey(raw?.number)||used.has(raw.number))return null;
  const row={number:raw.number};used.add(row.number);
  // A number-only response cannot acquire identity through untrusted URLs or
  // cached/live match rows. Extra fields are accepted from the roster API only.
  if(typeof raw.name==='string'&&raw.name.trim()&&raw.name.length<=120)row.name=raw.name.trim();
  if(!row.name){out.push(row);continue;}
  if(Object.hasOwn(positions,raw.position))row.position=positions[raw.position];
  if(typeof raw.photo==='string'&&photoPath.test(raw.photo))row.photo=raw.photo;
  if(row.name&&profileKey(raw.profile))row.profile=raw.profile;
  const stats=publicMetrics(raw.stats);
  if(Object.keys(stats).length){
   row.stats=stats;
   if(cohort&&raw.statsSnapshot===cohort.snapshot)row.statsScope=cohort.key;
  }
  out.push(row);
 }
 return out;
}
function frameCard(raw){
 if(raw===null)return null;
 const card=publicRosterRows({players:[raw]})?.[0];
 if(!card?.name||!card.profile)return null;
 if(card.photo&&card.photo.split('/')[4]!==card.profile)delete card.photo;
 return card;
}
/** Available only on the canonical primary page, never from generic or
 * rehearsal links. The caller expires the displayed result on a short lease. */
export async function readMatchIdentityView(match,{origin=globalThis.location?.origin,primary=false,fresh=false,fetcher=globalThis.fetch}={}){
 if(!primary||!fresh||origin!==playerPublicationOrigin||!/^match_\d{10,16}$/.test(match?.id??''))return null;
 const key=publicIdentityFrameKey(match);
 if(!key)return null;
 try{
  const result=await fetcher(origin+root+'match/'+match.id,requestOptions());
  if(!result.ok)return null;
  const raw=await result.json(),seq=match.courtMotion?.moments?.at(-1)?.seq??null;
  if(raw?.schema!==1||raw.match!==match.id||raw.key!==key||!Array.isArray(raw.roster)||raw.roster.length>48||
     !Array.isArray(raw.onCourt)||raw.onCourt.length!==(match.status==='live'?6:0)||
     !Array.isArray(raw.starting)||raw.starting.length!==6)return null;
  return {key,roster:raw.roster.map(frameCard).filter(Boolean),
   starting:raw.starting.map(frameCard),onCourt:raw.onCourt.map(frameCard),
   actorSeq:seq,actor:seq!==null&&raw.actor?.seq===seq?frameCard(raw.actor.card):null,
   mvp:match.status==='finished'&&match.spotlight?.kind==='mvp'?frameCard(raw.mvp):null};
 }catch{return null;}
}

/** Short in-memory lease only. Clear synchronously on network loss, frame
 * mismatch, hidden page or dispose. Never recover a cached private card. */
export function createMatchIdentityLease({read,onChange=()=>{},clock=Date.now,maxAge=4500}={}){
 if(typeof read!=='function')throw TypeError('Expected a scoped identity reader');
 let generation=0,key=null,current=null,validUntil=0;
 function set(value){
  if(current===value)return;
  current=value;onChange(value);
 }
 function clear(){generation++;key=null;validUntil=0;set(null);}
 function select(match,allowed){
  const next=allowed?publicIdentityFrameKey(match):null;
  if(!next){clear();return null;}
  if(next!==key){generation++;key=next;validUntil=0;set(null);}
  if(current&&clock()>=validUntil)set(null);
  return current;
 }
 async function refresh(match,allowed){
  select(match,allowed);
  if(!allowed||!key)return null;
  const stamp=++generation,wanted=key;
  let next;
  try{next=await read(match);}catch{next=null;}
  if(generation!==stamp||key!==wanted)return null;
  if(next?.key!==wanted){validUntil=0;set(null);return null;}
  validUntil=clock()+maxAge;set(next);
  return next;
 }
 return {select,refresh,clear};
}

export async function matchIdentityCapability(fetcher=globalThis.fetch,origin=playerPublicationOrigin){
 if(origin!==playerPublicationOrigin)return false;
 try{
  const response=await fetcher(origin+root+'capability',requestOptions());
  if(!response.ok)return false;
  const result=await response.json();
  return result?.schema===1&&result.matchIdentity===1;
 }catch{return false;}
}
export async function rosterAvailability(fetcher=globalThis.fetch,origin=playerPublicationOrigin){
 const response=await fetcher(origin+root+'capability',requestOptions());
 if(response.status===404)return 'unavailable';
 if(!response.ok)throw Error('Сервер разрешений недоступен.');
 const result=await response.json();
 if(result?.schema!==1)throw Error('Сервер разрешений недоступен.');
 return result.setup===1?'setup':'ready';
}
export async function rosterCapability(fetcher=globalThis.fetch,origin=playerPublicationOrigin){
 return await rosterAvailability(fetcher,origin)==='ready';
}
const thumbBytes=96*1024, profileBytes=224*1024;
const publicPortraitBlob=(blob,max)=>blob instanceof Blob&&blob.type==='image/webp'&&blob.size>=12&&blob.size<=max;
export async function encodeCoachPortrait(blob,{profile=false}={}){
 if(!publicPortraitBlob(blob,profile?profileBytes:thumbBytes))throw Error('Не удалось подготовить публичное фото.');
 const bytes=new Uint8Array(await blob.arrayBuffer());let result='';
 for(let i=0;i<bytes.length;i+=4096)result+=String.fromCharCode(...bytes.subarray(i,i+4096));
 return btoa(result);
}
export async function prepareCoachPublicPortraits(record){
 // The list stays light, and the large profile keeps the independently edited crop.
 const variants=Array.isArray(record?.variants)?record.variants:[];
 const thumb=[256,96].map(w=>variants.find(v=>v.width===w&&v.height===w*5/4&&publicPortraitBlob(v.blob,thumbBytes))).find(Boolean);
 if(!thumb)return {};
 const profile=[record?.frames?.profile, ...variants.filter(v=>v.width===512)].find(v=>v?.width===512&&v.height===640&&publicPortraitBlob(v.blob,profileBytes));
 return {photo:await encodeCoachPortrait(thumb.blob),...(profile?{profilePhoto:await encodeCoachPortrait(profile.blob,{profile:true})}:{})};
}
export function createCoachPublicationBinding({drafts,available,command,describe=async()=>({}),disabled=()=>false}){
 let authority=null,expected=0,rosterExpected,target=null,unavailable=false;
 return {
  get online(){return authority==='server';},
  get canRefresh(){return authority==='server'&&Number.isSafeInteger(rosterExpected);},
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
   expected=answer.revision;rosterExpected=answer.rosterVersion;return answer.allowed;
  },
  async set(teamId,playerId,allowed,confirmed,expiresAt){
   if(disabled()||!authority||target?.[0]!==teamId||target?.[1]!==playerId)throw Error('Откройте карточку заново.');
   if(authority==='local')return drafts.set(teamId,playerId,allowed,confirmed);
   const extra=allowed?await describe():{};
   if(disabled())throw Error('Редактирование недоступно.');
   const answer=await command(teamId,{...extra,action:'set',teamId,playerId,expected,rosterExpected,allowed,confirmed,expiresAt});
   expected=answer.revision;rosterExpected=answer.rosterVersion;
   return answer.allowed;
  },
  async refresh(teamId,playerId){
   if(disabled()||!this.canRefresh||target?.[0]!==teamId||target?.[1]!==playerId)throw Error('Откройте карточку заново.');
   const extra=await describe();
   if(disabled())throw Error('Редактирование недоступно.');
   const answer=await command(teamId,{...extra,action:'refresh',teamId,playerId,expected,rosterExpected});
   expected=answer.revision;rosterExpected=answer.rosterVersion;
   return answer.allowed;
  }
 };
}
function parseProfile(value,id){
 const row=publicRosterRows({players:[value]})?.[0];
 if(row?.profile!==id||!Array.isArray(value.history)||value.history.length>24)return null;
 const profilePhoto=value.profilePhoto;
 if(row.photo&&typeof profilePhoto==='string'&&photoPath.test(profilePhoto)&&profilePhoto.split('/').slice(0,-1).join('/')===row.photo.split('/').slice(0,-1).join('/')&&
  profilePhoto.split('/')[4]===id&&profilePhoto!==row.photo)row.profilePhoto=profilePhoto;
 row.history=value.history.flatMap(item=>{
  if(typeof item?.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(item.date)||
   typeof item.opponent!=='string'||!item.opponent.trim()||item.opponent.length>120||!/^([0-5]):([0-5])$/.test(item.score??''))return [];
  return [{date:item.date,opponent:item.opponent.trim(),score:item.score,stats:publicMetrics(item.stats),mvp:item.mvp===true}];
 });
 return row;
}
// Use only the already validated 4:5 public derivative. It keeps the crop
// saved by the coach; display does not recrop or derive new identity data.
function portraitArt(el,art,row,badge,{lazy=false,profile=false,ready='has-photo'}={}){
 const jersey=el('span','v6-squad-jersey');jersey.setAttribute('aria-hidden','true');
 art.append(jersey,badge);
 if(!row.photo)return;
 const image=el('img','sport-profile-photo');
 let large=profile&&Boolean(row.profilePhoto);
 Object.assign(image,{alt:'',width:large?512:256,height:large?640:320,loading:lazy?'lazy':'eager',decoding:'async',referrerPolicy:'no-referrer'});
 image.onload=()=>art.classList.add(ready);
 image.onerror=()=>{
  if(large&&row.photo){large=false;image.width=256;image.height=320;image.src=row.photo;return;}
  art.classList.remove(ready);image.remove();
 };
 art.prepend(image);image.src=large?row.profilePhoto:row.photo;
}
function profilePanel(el,row,back){
 const go=el('button','sport-link','← К составу');
 go.type='button';go.onclick=back;
 const art=el('div','volley-profile-picture v6-profile-art');
 art.setAttribute('aria-hidden','true');
 portraitArt(el,art,row,el('span','squad-number','№ '+row.number),{ready:'v3-has-photo',profile:true});
 const emblem=el('img','v3-profile-crest');
 Object.assign(emblem,{src:new URL('../icons/fan-crest.svg',import.meta.url).href,alt:'',width:36,height:45,decoding:'async'});
 const mvp=row.history.filter(g=>g.mvp);
 const club=el('p','sport-eyebrow v3-profile-club',null,emblem,el('span','','Гимназия №26 · Волейбол'));
 const description=el('div','volley-profile-copy',null,club,el('h1','',row.name),
  el('p','',('№ '+row.number+(row.position?' · '+row.position:''))),
  mvp.length?el('span','v3-profile-mvp','MVP · '+mvp.length):null);
 const summaries=Object.entries(row.stats??{});
 const counts=el('dl','volley-profile-metrics',null,...[
  ...summaries.map(([key,value])=>[metrics[key],value]),
  ...(row.history.length?[['Матчи в истории',row.history.length],['MVP в истории',mvp.length]]:[])
 ].map(([label,value])=>el('div','',null,el('dt','',label),el('dd','',value))));
 const hero=el('header','volley-profile-banner v6-profile-banner',null,art,description,counts.childElementCount?counts:null);
 const gameCard=g=>{
  const stats=Object.entries(g.stats);
  const opponent=el('strong','',g.opponent);opponent.title=g.opponent;
  return el('article','volley-profile-game v6-profile-game',null,el('div','',null,
   opponent,el('p','muted',g.date.split('-').reverse().join('.')+(g.mvp?' · MVP':''))),
   el('b','',g.score),stats.length?el('small','muted',stats.map(([k,n])=>metrics[k]+': '+n).join(' · ')):null);
 };
 const none=message=>el('p','muted',message);
 const chart=()=>{
  const games=[...row.history].reverse(),values=games.map(g=>g.stats.points).filter(Number.isSafeInteger);
  if(values.length<2)return none('Недостаточно опубликованных данных для графика очков.');
  const high=Math.max(4,Math.ceil(Math.max(...values)/4)*4),axis=el('ol','v3-profile-yaxis');
  const graph=el('div','v4-profile-line'),doc=graph.ownerDocument,ns='http://www.w3.org/2000/svg';
  const svg=(tag,attrs)=>{const n=doc.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
  axis.setAttribute('aria-hidden','true');
  [high,high*.75,high*.5,high*.25,0].forEach(value=>axis.append(el('li','',value)));
  const w=Math.max(280,(games.length-1)*49+36),h=144,x=i=>18+(w-36)*i/(games.length-1),y=n=>h-12-(h-22)*n/high;
  const mesh=svg('svg',{viewBox:'0 0 '+w+' '+h,preserveAspectRatio:'none','aria-hidden':'true'});
  for(const n of [high,high*.75,high*.5,high*.25,0]){
   mesh.append(svg('line',{x1:0,x2:w,y1:y(n),y2:y(n),class:'v4-profile-axis'}));
  }
  const average=values.length>=4?values.reduce((sum,n)=>sum+n,0)/values.length:null;
  if(average!==null)mesh.append(svg('line',{x1:0,x2:w,y1:y(average),y2:y(average),class:'v4-profile-average'}));
  let path='',prior=false;
  for(const [i,g] of games.entries()){
   const n=g.stats.points;if(!Number.isSafeInteger(n)){prior=false;continue;}
   path+=(prior?'L':'M')+x(i)+' '+y(n)+' ';prior=true;
  }
  mesh.append(svg('path',{d:path,class:'v4-profile-series',fill:'none'}));
  for(const [i,g] of games.entries())if(Number.isSafeInteger(g.stats.points)){
   mesh.append(svg('circle',{cx:x(i),cy:y(g.stats.points),r:3.2,class:'v4-profile-dot'}));
  }
  const bars=el('ol','v4-profile-points'),readout=el('p','v3-profile-chart-note','Выбери матч, чтобы увидеть соперника и очки.');
  bars.setAttribute('aria-label','Очки по опубликованным матчам');readout.setAttribute('role','status');
  for(const [i,game] of games.entries()){
   const value=game.stats.points,known=Number.isSafeInteger(value);
   const detail=game.date.split('-').reverse().join('.')+' · '+game.opponent+' · '+(known?value+' очк.':'очки не опубликованы');
   const point=el('button','v3-profile-chart-point',null,el('small','',game.date.slice(5).split('-').reverse().join('.')));
   point.type='button';point.setAttribute('aria-label',detail);point.title=detail;
   const update=()=>{readout.textContent=detail;};
   point.onfocus=point.onpointerenter=point.onclick=update;
   point.style.setProperty('--x',100*x(i)/w+'%');
   bars.append(el('li','',null,point));
  }
  graph.style.minWidth=Math.min(w,1040)+'px';graph.append(mesh,bars);
  const viewport=el('div','v4-profile-chart-scroll',null,graph);viewport.tabIndex=0;
  viewport.setAttribute('role','region');viewport.setAttribute('aria-label','График очков по матчам');
  return el('div','v3-profile-chart',null,el('h3','','Набранные очки'),
   el('div','v3-profile-plot',null,axis,viewport),
   average!==null?el('p','muted v4-profile-average-label','Среднее по опубликованным матчам: '+average.toLocaleString('ru-RU',{maximumFractionDigits:1})+' очк.'):null,
   readout);
 };
 const sections=[
  ['Обзор',()=>[el('h2','','Последние встречи'),...(row.history.length?[el('div','v6-profile-recent',null,...row.history.slice(0,3).map(gameCard))]:[none('Публичной истории матчей пока нет.')])]],
  ['Статистика',()=>[el('h2','','Статистика игрока'),chart()]],
  ['Матчи',()=>[el('h2','','История матчей'),...(row.history.length?row.history.map(gameCard):[none('История не опубликована.')])]],
  ['Достижения',()=>[el('h2','','Награды MVP'),...(mvp.length?mvp.map(gameCard):[none('Подтверждённых наград в опубликованной истории пока нет.')])]],
 ];
 const nav=el('div','sport-subnav v3-profile-tabs'),content=el('section','volley-profile-games');
 nav.setAttribute('role','tablist');nav.setAttribute('aria-label','Разделы профиля');
 content.id='volley-public-profile-content';content.setAttribute('role','tabpanel');content.tabIndex=0;
 const buttons=sections.map(([label],i)=>{
  const button=el('button','sport-segment',label);button.type='button';button.id='volley-profile-tab-'+i;
  button.setAttribute('role','tab');button.setAttribute('aria-controls',content.id);button.onclick=()=>select(i);
  button.onkeydown=e=>{
   const index=e.key==='Home'?0:e.key==='End'?sections.length-1:e.key==='ArrowRight'?(i+1)%sections.length:e.key==='ArrowLeft'?(i+sections.length-1)%sections.length:null;
   if(index!==null){e.preventDefault();select(index);buttons[index].focus();}
  };
  nav.append(button);return button;
 });
 function select(i){
  buttons.forEach((b,j)=>{b.setAttribute('aria-selected',String(i===j));b.tabIndex=i===j?0:-1;});
  content.setAttribute('aria-labelledby',buttons[i].id);content.replaceChildren(...sections[i][1]());
 }
 select(0);
 return [go,hero,nav,content];
}
// Compare the same published statistic only; never infer missing/withheld values.
// Ties are all leaders; a zero maximum does not earn gold.
export function publicRosterMetricLeaders(rows){
 const result=Object.create(null);
 const measured=(rows??[]).filter(row=>row?.name&&Object.keys(row.stats??{}).length);
 const cohort=measured[0]?.statsScope;
 // Legacy permission snapshots can be published at different times. Never
 // award leaders from totals without the same server-declared cohort.
 if(typeof cohort!=='string'||!cohort||measured.some(row=>row.statsScope!==cohort))return result;
 for(const row of measured){
  for(const key of Object.keys(metrics)){
   const value=row.stats?.[key];
   if(Number.isSafeInteger(value)&&value>0&&value<=9999)result[key]=Math.max(result[key]??0,value);
  }
 }
 return result;
}
export function renderPublicRoster(el,rows,{openProfile=null,leaderRows=rows}={}){
 const leaders=publicRosterMetricLeaders(leaderRows);
 const grid=el('div','sport-player-grid published-squad v6-published-squad');
 for(const row of rows){
  const jersey='№ '+row.number;
  const badge=el('span','squad-number',jersey);
  if(row.name)badge.setAttribute('aria-hidden','true');
  const art=el('div','squad-art');art.dataset.jersey=String(row.number);
  portraitArt(el,art,row,badge,{lazy:true});
  const name=row.name?el('h3','',null,el('span','squad-prefix',jersey+' · '),row.name):null;
  if(name)name.title=row.name;
  const info=row.name||row.position?el('div','squad-caption',null,name,row.position?el('p','',row.position):null):null;
  const list=row.stats?el('dl','squad-stats'):null;
  const card=el('article','squad-card',null,art,info,list);
  card.dataset.publicFields=info||list?'details':'number';
  if(list){
   for(const [key,value] of Object.entries(row.stats)){
    const metric=el('div','',null,el('dt','',metrics[key]),el('dd','',value));
    if(row.name&&value>0&&value===leaders[key]){
     metric.dataset.v26Leader=key;
     metric.title='Лидер по опубликованным показателям: '+metrics[key];
     metric.append(el('span','v26-leader-label','✦ Лидер'));
     metric.firstElementChild.setAttribute('aria-label',metrics[key]+' — лидер среди опубликованных показателей');
    }
    list.append(metric);
   }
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
export function mountPublishedRoster(el,{fallback=[],origin=location.origin,doc=document,fetcher=globalThis.fetch,preview=0,onViewAll=null}={}){
 const panel=el('section','card sport-player-list');panel.id=preview?'volley-published-roster-preview':'volley-published-roster';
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
  const leaderRows=rows;
  if(preview)rows=rows.slice(0,preview);
  latestRows=rows;
  const key=JSON.stringify([rows,publicRosterMetricLeaders(leaderRows)]);
  // Failed image decoding deliberately leaves a jersey in place. A fresh
  // unchanged roster must not replace the entire grid every polling tick.
  // Revocation, expiry and changed derivative URLs still change the row key.
  if(key===previous)return;
  previous=key;
  const viewAll=preview&&onViewAll?el('button','archive-link','Весь состав'):null;
  if(viewAll){viewAll.type='button';viewAll.onclick=onViewAll;}
  const heading=el('div','sport-section-heading',null,el('h2','',preview?'Состав команды':'Игроки'),
   !preview?el('span','muted','Состав · '+rows.length):null,viewAll);
  const scopeNote=Object.keys(publicRosterMetricLeaders(leaderRows)).length
   ?[el('p','muted v26-leader-scope','Лидеры по опубликованным показателям одного периода.')]:[];
  gridArea.replaceChildren(heading,...scopeNote,rows.length?renderPublicRoster(el,rows,{openProfile:open,leaderRows}):el('p','muted','Состав пока не опубликован.'));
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
   const payload=await response.json(),rows=publicRosterRows(payload);
   if(!rows)throw Error('invalid profile');
   if(g!==generation||!panel.isConnected||doc.hidden)return;
   // No match-local jersey cross-link; profiles use scoped public identifiers.
   if(rows.length||payload.authoritative===true){numbers=rows.map(row=>row.number);render(rows);}else{anonymize();return;}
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
