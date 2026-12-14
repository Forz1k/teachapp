const root='/api/player-publication/';
export const playerPublicationOrigin='https://live.myteachapp.ru';
const jersey=v=>Number.isInteger(v)&&v>=0&&v<=99;
const metrics={points:'Очки',attackKills:'Атаки',aces:'Эйсы',blocks:'Блоки',assists:'Ассисты'};
const positions={setter:'Связующая',outside:'Доигровщица',opposite:'Диагональная',middle:'Центральная блокирующая',libero:'Либеро',universal:'Универсальная'};
const requestOptions=()=>({cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(4500)});
const photoPath=/^\/api\/player-publication\/[\w-]{16,80}\/[\w-]{16,80}\/portrait\/[1-9][0-9]{0,15}\/[\w-]{16,80}$/;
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
  const stats=Object.fromEntries(Object.keys(metrics).filter(k=>Number.isInteger(raw.stats?.[k])&&raw.stats[k]>=0&&raw.stats[k]<=9999).map(k=>[k,raw.stats[k]]));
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
 let authority=null,expected=0;
 return {
  get online(){return authority==='server';},
  async read(teamId,playerId){
   if(disabled())throw Error('Редактирование недоступно.');
   authority=await available(teamId)?'server':'local';
   if(authority==='local')return drafts.read(teamId,playerId);
   const answer=await command(teamId,{action:'read',teamId,playerId});
   expected=answer.revision;return answer.allowed;
  },
  async set(teamId,playerId,allowed,confirmed){
   if(disabled()||!authority)throw Error('Откройте карточку заново.');
   if(authority==='local')return drafts.set(teamId,playerId,allowed,confirmed);
   const extra=allowed?await describe():{};
   if(disabled())throw Error('Редактирование недоступно.');
   const answer=await command(teamId,{...extra,action:'set',teamId,playerId,expected,allowed,confirmed});
   expected=answer.revision;
   return answer.allowed;
  }
 };
}
export function renderPublicRoster(el,rows){
 return el('div','sport-player-grid',null,...rows.map(row=>{
  const title='№ '+row.number;
  return el('article','card sport-player',null,el('h3','',title+(row.name?' · '+row.name:'')),
   row.photo?Object.assign(el('img','sport-profile-photo'),{src:row.photo,alt:'',width:96,height:120,loading:'lazy',referrerPolicy:'no-referrer'}):null,
   row.position?el('p','muted',row.position):null,
   row.stats?el('dl','sport-metrics',null,...Object.entries(row.stats).map(([k,v])=>el('div','',null,el('dt','',metrics[k]),el('dd','',v)))):null);
 }));
}
export function mountPublishedRoster(el,{fallback=[],origin=location.origin,doc=document,fetcher=globalThis.fetch}={}){
 const panel=el('section','card sport-player-list');
 const win=doc.defaultView;
 let numbers=[...new Set(fallback.filter(jersey))],interval=null,expiry=null,generation=0,pending=false,observer;
 const render=rows=>panel.replaceChildren(el('h2','','Игроки'),renderPublicRoster(el,rows));
 const anonymize=()=>render(numbers.map(number=>({number})));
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
   // Never join the separate team catalogue to any match by jersey.
   if(rows.length){numbers=rows.map(row=>row.number);render(rows);}else anonymize();
   win.clearTimeout(expiry);expiry=win.setTimeout(anonymize,15000);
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
