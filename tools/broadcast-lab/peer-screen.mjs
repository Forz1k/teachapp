import {createPeer} from './direct-peer.mjs';
import {createCameraController} from './camera-controller.mjs';
import {ReplayBuffer,startRecorder} from './replay-buffer.mjs';
const $=id=>document.getElementById(id);
const video=$('video'), consent=$('consent'), incoming=$('incoming'), outgoing=$('outgoing');
const offer=$('offer'), answer=$('answer'), accept=$('accept'), stop=$('stop'), copy=$('copy');
const supported=globalThis.isSecureContext===true && typeof RTCPeerConnection==='function';
let peer=null, role=null, busy=false, awaitingAnswer=false, epoch=0;
function controls(){
  const allowed=supported&&consent.checked&&!busy;
  offer.disabled=!allowed||!!role||typeof navigator.mediaDevices?.getUserMedia!=='function'||typeof globalThis.MediaRecorder!=='function';
  answer.disabled=!allowed||!!role||!incoming.value.trim();
  accept.disabled=!allowed||role!=='camera'||!awaitingAnswer||!incoming.value.trim();
  stop.disabled=!role&&!busy;
  copy.disabled=!outgoing.value;
}
function status(s){$('status').textContent=s;}
function info(s){$('info').textContent=s;}
function clear(message='Отключено'){
  epoch++; const old=peer;peer=null;role=null;busy=false;awaitingAnswer=false;
  old?.close();controller.stop();try{video.pause();}catch{}video.srcObject=null;
  incoming.value='';outgoing.value='';status(message);controls();
}
const controller=createCameraController({mediaDevices:navigator.mediaDevices,preview:video,buffer:new ReplayBuffer(),startRecorder,Recorder:globalThis.MediaRecorder,isVisible:()=>document.visibilityState==='visible',onState:({status:s})=>{if(role==='camera'&&(s==='error'||s==='idle'))clear('Камера остановлена');}});
function make(token){
  return createPeer({onTrack:e=>{if(epoch!==token||role!=='viewer'||e.track?.kind!=='video')return;video.srcObject=e.streams?.[0]??new MediaStream([e.track]);void video.play().catch(()=>info('Нажми воспроизведение на видео.'));},onState:s=>{
    if(epoch!==token)return;
    const labels={new:'Ожидание',connecting:'Соединение',connected:'Видео подключено',disconnected:'Связь потеряна',failed:'Ошибка соединения',closed:'Отключено'};
    status(labels[s]??s);if(s==='failed'||s==='closed'||s==='disconnected')clear(labels[s]);
  }});
}
async function run(kind){
  if(busy||!consent.checked||!supported)return;
  if((kind==='offer'||kind==='answer')&&role)return;
  if(kind==='accept'&&(role!=='camera'||!awaitingAnswer))return;
  busy=true;const token=epoch;controls();
  try{
    if(kind==='offer'){
      role='camera';status('Доступ к камере');controls();
      const ok=await controller.start({confirmed:consent.checked});if(epoch!==token)return;if(!ok)throw new Error('camera');
      peer=make(token);const result=await peer.offer(video.srcObject);if(epoch!==token)return;outgoing.value=result;awaitingAnswer=true;status('Ожидание ответа');info('Передай предложение зрителю. Вставь его ответ и нажми «Принять ответ».');
    }else if(kind==='answer'){
      role='viewer';peer=make(token);const result=await peer.answer(incoming.value.trim());if(epoch!==token)return;outgoing.value=result;status('Ответ подготовлен');info('Передай ответ оператору камеры.');incoming.value='';
    }else{
      await peer.accept(incoming.value.trim());if(epoch!==token)return;awaitingAnswer=false;incoming.value='';outgoing.value='';info('Ожидаем прямое соединение.');
    }
  }catch{if(epoch===token){clear('Ошибка подключения');info('Проверь разрешения, код соединения и доступность локальной сети. Повтори обмен с начала.');}}
  finally{if(epoch===token){busy=false;controls();}}
}
offer.onclick=()=>void run('offer');answer.onclick=()=>void run('answer');accept.onclick=()=>void run('accept');stop.onclick=()=>clear();
consent.checked=false;consent.onchange=()=>{if(!consent.checked)clear();controls();};incoming.oninput=controls;
copy.onclick=async()=>{try{await navigator.clipboard.writeText(outgoing.value);info('Код скопирован. Передай только доверенному устройству.');}catch{outgoing.select();info('Скопируй выделенный код вручную.');}};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')clear('Страница скрыта');});
window.addEventListener('pagehide',()=>{clear();consent.checked=false;});
window.addEventListener('pageshow',controls);
if(!supported)info('WebRTC недоступен. Нужен современный браузер и HTTPS либо localhost.');
controls();
