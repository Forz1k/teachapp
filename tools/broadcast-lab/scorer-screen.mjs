import {createSignalClient} from './signal-client.mjs';
const $=id=>document.getElementById(id);
const endpoint=$('endpoint'),token=$('token'),consent=$('consent');
const kinds=['ace','block','kill','other','undo'];
let session=null;
const status=s=>{$('status').textContent=s;};
const info=s=>{$('info').textContent=s;};
function controls(){
  $('setup').hidden=!!session;$('actions').hidden=!session;$('disconnect').hidden=!session;
  $('connect').disabled=!!session||!consent.checked||!endpoint.value||token.value.length!==43||!globalThis.isSecureContext;
  for(const k of kinds)$(k).disabled=!session||session.busy||!session.id||(k==='undo'&&session.total===0);
}
function display(s,d){
  if(!d||!d.score||![d.score.ours,d.score.theirs].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=500)||!Number.isSafeInteger(d.revision)||d.revision<0||typeof d.id!=='string')throw Error('Invalid score');
  if(s.id&&d.id!==s.id)throw Error('Session changed');
  if(s.revision!==null&&d.revision<s.revision)throw Error('Revision moved backward');
  s.id=d.id;s.revision=d.revision;s.total=d.score.ours+d.score.theirs;
  $('ours').textContent=String(d.score.ours);$('theirs').textContent=String(d.score.theirs);
}
function disconnect(message='Отключено'){
  const old=session;session=null;if(old){clearInterval(old.timer);old.abort.abort();}
  token.value='';$('ours').textContent=$('theirs').textContent='0';status(message);controls();
}
async function refresh(s){
  if(session!==s||s.busy)return;
  s.busy=true;controls();
  try{
    const d=await s.client.request('read');if(session!==s)return;
    if(d.state==='idle'){if(s.id)disconnect('Матч завершён');else status('Ожидание запуска камеры');return;}
    if(d.state!=='open')throw Error('Invalid state');
    display(s,d);status('Счёт подтверждён');
  }catch{if(session===s){status('Нет связи');s.id=null;s.revision=null;}}
  finally{if(session===s){s.busy=false;controls();}}
}
async function connect(){
  if(session||!consent.checked)return;
  const abort=new AbortController();let client;
  try{client=createSignalClient({endpoint:endpoint.value.trim(),token:token.value,signal:abort.signal});}catch{info('Проверь сервер и ключ.');return;}
  token.value='';const s={client,abort,id:null,revision:null,total:0,busy:false,timer:null};session=s;controls();
  s.timer=setInterval(()=>void refresh(s),1500);await refresh(s);
}
async function commit(kind){
  const s=session;if(!s||s.busy||!s.id||!kinds.includes(kind))return;
  s.busy=true;controls();status('Подтверждение…');
  try{const d=await s.client.request('event',{id:s.id,revision:s.revision,kind});if(session!==s)return;display(s,d);status('Очко подтверждено');}
  catch{if(session===s){status('Действие не подтверждено');info('Не нажимай повторно до обновления счёта. Серверное состояние будет перечитано.');s.revision=null;s.id=null;}}
  finally{if(session===s){s.busy=false;controls();}}
}
for(const k of kinds)$(k).onclick=()=>void commit(k);
$('connect').onclick=()=>void connect();$('disconnect').onclick=()=>disconnect();consent.checked=false;
consent.onchange=()=>{if(!consent.checked)disconnect();controls();};endpoint.oninput=token.oninput=controls;
document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')disconnect('Страница скрыта');});
window.addEventListener('pagehide',()=>{disconnect();consent.checked=false;});window.addEventListener('pageshow',controls);controls();
