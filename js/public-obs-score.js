/* One read-only, fixed public portal; no auth, writes, media or saved score. */
import {primaryPortal,portalAddress,readPortal,viewerFreshness} from './public-portal.js';
import {scoreboardSnapshot} from './public-match-scoreboard.js';

const address=portalAddress(primaryPortal.origin,primaryPortal.owner,primaryPortal.slug);
const columns=['ours','theirs'];
const compareKeys=new Set(['team','updatedAt','match']);
const unsafeKeys=new Set(['__proto__','prototype','constructor']);

function writeAt(object,path,value){
 const keys=path.split('/').filter(Boolean);
 if(!keys.length||keys.length>12||!compareKeys.has(keys[0])||keys.some(k=>unsafeKeys.has(k)))return;
 let target=object;
 for(const key of keys.slice(0,-1)){
  if(!Object.hasOwn(target,key)||!target[key]||typeof target[key]!=='object')target[key]=Object.create(null);
  target=target[key];
 }
 if(value===null)delete target[keys.at(-1)];
 else target[keys.at(-1)]=value;
}
function apply(snapshot,path,value,type){
 if(type==='put'&&path==='/'){
  if(value===null)return null;
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Malformed public snapshot');
  const match=value.match;
  return {schema:value.schema,team:value.team,updatedAt:value.updatedAt,match};
 }
 if(!snapshot)return snapshot;
 if(type==='put')writeAt(snapshot,path,value);
 else{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Malformed public patch');
  for(const [key,child] of Object.entries(value))writeAt(snapshot,path+'/'+key,child);
 }
 return snapshot;
}

export function obsDisplay(publicTeam,{online=false,confirmed=false,received=false,revoked=false,invalid=false,now=Date.now()}={}){
 const f=viewerFreshness(publicTeam,{connected:online,awaitingSnapshot:!confirmed,now});
 const base={names:[publicTeam?.team||'Гимназия №26',publicTeam?.match?.opponent||'Соперник'],scores:['—','—']};
 if(invalid)return {...base,state:'error',status:'НЕКОРРЕКТНАЯ ССЫЛКА',detail:'Откройте ссылку без параметров'};
 if(revoked)return {...base,state:'empty',status:'ЭФИР НЕДОСТУПЕН',detail:'Табло снято с публикации или доступ закрыт'};
 const snap=scoreboardSnapshot({team:publicTeam?.team,match:publicTeam?.match,fresh:f.fresh&&!f.clockMismatch},now);
 if(!online||!confirmed){
  if(snap)return {...base,scores:snap.scores,state:'stale',status:'НЕТ СВЯЗИ',detail:'Последний полученный счёт'};
  return {...base,state:received?'error':'connecting',status:received?'НЕТ СВЯЗИ':'ПОДКЛЮЧЕНИЕ',detail:'Ожидаем подтверждения'};
 }
 if(!snap)return {...base,state:'empty',status:'ОЖИДАНИЕ МАТЧА',detail:'Опубликованного счёта пока нет'};
 if(f.stale||f.clockMismatch)return {...base,scores:snap.scores,state:'stale',status:'СЧЁТ НЕ ОБНОВЛЯЕТСЯ',detail:'Последний полученный счёт'};
 return {...base,scores:snap.scores,state:snap.state,status:snap.status,detail:snap.stage};
}

export function mountObsScore({win=globalThis.window,doc=win.document,connect=url=>new win.EventSource(url,{withCredentials:false}),clock=Date.now}={}){
 const ui=doc.querySelector('.obs-board');
 const status=ui.querySelector('[data-status]'),detail=ui.querySelector('[data-detail]');
 const names=columns.map(x=>ui.querySelector('[data-name='+x+']')),scores=columns.map(x=>ui.querySelector('[data-score='+x+']'));
 const invalid=!!(win.location.search||win.location.hash||win.location.username||win.location.password);
 let current=null,data=null,source=null,online=false,confirmed=false,received=false,revoked=false,closed=false,retry=null,timer;
 const label=(n,v)=>{if(n.textContent!==String(v))n.textContent=String(v);};
 function draw(){
  const s=obsDisplay(data,{online,confirmed,received,revoked,invalid,now:clock()});
  ui.dataset.state=s.state;label(status,s.status);label(detail,s.detail);
  columns.forEach((_,i)=>{label(names[i],s.names[i]);label(scores[i],s.scores[i]);});
 }
 function clearRetry(){if(retry!==null){win.clearTimeout(retry);retry=null;}}
 function disconnect(){clearRetry();source?.close();source=null;online=confirmed=false;current=null;draw();}
 function reinit(){
  received=true;disconnect();
  if(!closed&&!revoked&&win.navigator.onLine!==false)retry=win.setTimeout(start,2000);
 }
 function start(){
  if(invalid||closed||revoked)return;
  disconnect();
  if(win.navigator.onLine===false){received=true;draw();return;}
  try{
   const stream=connect(address);source=stream;
   const active=()=>!closed&&stream===source;
   stream.onopen=()=>{if(active()){online=true;confirmed=false;current=null;draw();}};
   stream.onerror=()=>{if(active()){online=confirmed=false;received=true;current=null;draw();}};
   function receive(e){
    if(!active())return;
    try{
     if(typeof e.data!=='string'||e.data.length>6_000_000)throw Error('Malformed public event');
     const {path,data:value}=JSON.parse(e.data);
     if(typeof path!=='string'||!path.startsWith('/')||path.length>800)throw Error('Malformed public path');
     if(!confirmed&&!(path==='/'&&e.type==='put'))return;
     current=apply(current,path,value,e.type);
     const packet=readPortal(current);
     if(current&&(!packet||(current.match&&!packet.match)))throw Error('Malformed public score');
     if(confirmed&&data&&packet&&packet.updatedAt<data.updatedAt)throw Error('Regressive public score timestamp');
     data=packet;online=confirmed=received=true;draw();
    }catch{reinit();}
   }
   function revoke(){if(active()){data=null;revoked=received=true;disconnect();}}
   stream.addEventListener('put',receive);stream.addEventListener('patch',receive);
   stream.addEventListener('cancel',revoke);stream.addEventListener('auth_revoked',revoke);
  }catch{reinit();}
 }
 function offline(){received=true;disconnect();}
 function stop(){closed=true;disconnect();win.clearInterval(timer);win.removeEventListener('online',start);win.removeEventListener('offline',offline);}
 function restore(e){if(e.persisted){closed=false;revoked=false;activate();}}
 function activate(){win.addEventListener('online',start);win.addEventListener('offline',offline);timer=win.setInterval(draw,1000);start();draw();}
 if(!invalid){win.addEventListener('pagehide',stop);win.addEventListener('pageshow',restore);activate();}
 else draw();
 return {stop(){stop();win.removeEventListener('pagehide',stop);win.removeEventListener('pageshow',restore);}};
}

if(typeof window!=='undefined'&&window.document.querySelector('.obs-board'))mountObsScore();
