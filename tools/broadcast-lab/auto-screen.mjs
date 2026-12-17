import {createPeer} from './direct-peer.mjs';
import {createCameraController} from './camera-controller.mjs';
import {ReplayBuffer,startRecorder} from './replay-buffer.mjs';
import {createSignalClient,awaitSignal,randomSessionId} from './signal-client.mjs';
const $=id=>document.getElementById(id);
const video=$('video'), consent=$('consent'), endpoint=$('endpoint'), token=$('token');
let session=null, sequence=0;
const supported=globalThis.isSecureContext===true&&typeof RTCPeerConnection==='function';
const status=s=>{$('status').textContent=s;};
const info=s=>{$('info').textContent=s;};
function controls(){
  const allowed=supported&&!session&&consent.checked&&!!endpoint.value&&token.value.length===43;
  $('camera').disabled=!allowed||typeof navigator.mediaDevices?.getUserMedia!=='function'||typeof globalThis.MediaRecorder!=='function';
  $('viewer').disabled=!allowed;$('stop').disabled=!session;endpoint.disabled=!!session;token.disabled=!!session;
}
function stop(message='Отключено'){
  const old=session;session=null;sequence++;if(old){
    clearTimeout(old.expiryTimer);old.abort.abort();old.peer?.close();
    if(old.role==='camera'&&old.id){
      void old.cleanupClient.request('close',{id:old.id}).catch(()=>{});
    }
  }
  controller.stop();try{video.pause();}catch{}video.srcObject=null;
  token.value='';status(message);controls();
}
const controller=createCameraController({mediaDevices:navigator.mediaDevices,preview:video,buffer:new ReplayBuffer(),startRecorder,Recorder:globalThis.MediaRecorder,isVisible:()=>document.visibilityState==='visible',onState:({status:s})=>{if(session?.role==='camera'&&(s==='error'||s==='idle'))stop('Камера остановлена');}});
async function start(role){
  if(session||!supported||!consent.checked)return;
  const abort=new AbortController(), config={endpoint:endpoint.value.trim(),token:token.value};
  let client,cleanupClient;try{client=createSignalClient({...config,signal:abort.signal});cleanupClient=createSignalClient(config);}catch{info('Проверь адрес сервера и ключ.');return;}
  token.value='';
  const active={role,abort,cleanupClient,id:null,peer:null,expiryTimer:null};
  session=active;const generation=++sequence;controls();
  const current=()=>session===active&&sequence===generation;
  try{
    if(role==='camera'){
      status('Запрос камеры');
      if(!await controller.start({confirmed:consent.checked})||!current())throw new Error('Camera unavailable');
    }
    const p=createPeer({onTrack:e=>{if(current()&&role==='viewer'&&e.track?.kind==='video'){video.srcObject=e.streams?.[0]??new MediaStream([e.track]);void video.play().catch(()=>info('Нажми воспроизведение на видео.'));}},onState:s=>{
      if(!current())return;
      if(s==='connected')status('Эфир подключён');
      else if(s==='failed'||s==='closed'||s==='disconnected')stop('Связь завершена');
      else if(s==='connecting')status('Соединение…');
    }});
    active.peer=p;
    let expires;
    if(role==='camera'){
      active.id=randomSessionId();status('Подготовка видео');
      const offer=await p.offer(video.srcObject);if(!current())return;
      const created=await client.request('offer',{id:active.id,signal:offer});if(!current())return;
      expires=created.expires;
      status('Ожидание зрителя');
      const result=await awaitSignal(client,d=>d.id===active.id&&typeof d.answer==='string',{signal:abort.signal});
      if(!current())return;await p.accept(result.answer);
    }else{
      status('Ожидание камеры');
      const result=await awaitSignal(client,d=>d.state==='open'&&typeof d.offer==='string',{signal:abort.signal});
      if(!current())return;active.id=result.id;expires=result.expires;
      const answer=await p.answer(result.offer);if(!current())return;
      await client.request('answer',{id:active.id,signal:answer});
    }
    if(!current())return;
    if(!Number.isFinite(expires))throw new Error('Invalid expiry');
    const duration=Math.min(600000,Math.max(0,expires-Date.now()));
    if(!duration)throw new Error('Expired');
    active.expiryTimer=setTimeout(()=>{if(current())stop('Время тестовой сессии истекло');},duration);
    info('Сессия ограничена 10 минутами. При потере связи или уходе со страницы эфир остановится.');
  }catch{if(current()){stop('Не удалось подключиться');info('Проверь ключ роли, сервер и сеть. Начни новую тестовую сессию.');}}
}
$('camera').onclick=()=>void start('camera');$('viewer').onclick=()=>void start('viewer');$('stop').onclick=()=>stop();
consent.checked=false;consent.onchange=()=>{if(!consent.checked)stop();controls();};endpoint.oninput=token.oninput=controls;
document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')stop('Страница скрыта');});
window.addEventListener('pagehide',()=>{stop();consent.checked=false;});
window.addEventListener('pageshow',controls);controls();
