import {ReplayBuffer,startRecorder} from './replay-buffer.mjs';
import {createCameraController} from './camera-controller.mjs';
const $=id=>document.getElementById(id);
const preview=$('preview'),consent=$('consent'),start=$('start'),stop=$('stop');
const buffer=new ReplayBuffer();
const supported=globalThis.isSecureContext===true && typeof navigator.mediaDevices?.getUserMedia==='function' && typeof globalThis.MediaRecorder==='function';
const states={idle:'Камера выключена',requesting:'Запрос доступа',recording:'Локальная запись',error:'Камера остановлена'};
const details={'consent-or-visibility':'Подтверди условия теста и открой страницу.','unsupported':'Браузер или контекст не поддерживает запись. Нужен HTTPS или localhost.','camera-unavailable':'Нет активного видеопотока.','hidden':'Запись остановлена при уходе со страницы.','track-ended':'Камера отключилась. Запусти её снова вручную.','recorder-failed':'Ошибка видеозаписи. Буфер очищен.','recorder-inactive':'Запись не запустилась.','permission-denied':'Доступ к камере отклонён.','camera-failed':'Не удалось запустить камеру.','manual':'Запись остановлена. Буфер очищен.','consent-revoked':'Подтверждение отозвано. Камера выключена.'};
function metrics(){
  const s=preview.srcObject?.getVideoTracks()[0]?.getSettings?.()??{};
  $('resolution').textContent=s.width&&s.height?s.width+' × '+s.height+(s.frameRate?' / '+Math.round(s.frameRate)+' FPS':''):'—';
  $('storage').textContent=(buffer.size/1048576).toFixed(1)+' МиБ';
  $('segments').textContent=String(buffer.count);
}
function controls(status){
  const busy=status==='requesting'||status==='recording';
  start.disabled=!supported||!consent.checked||busy;
  stop.disabled=!busy;
}
const controller=createCameraController({mediaDevices:navigator.mediaDevices,preview,buffer,startRecorder,Recorder:globalThis.MediaRecorder,isVisible:()=>document.visibilityState==='visible',onState:({status,detail})=>{
  $('state').textContent=states[status];$('indicator').dataset.state=status;
  $('detail').textContent=details[detail]??(status==='recording'?'Видео остаётся в памяти телефона. Не сворачивай страницу.':'Микрофон отключён. Видео не отправляется в сеть.');
  controls(status);metrics();
}});
consent.checked=false;
consent.addEventListener('change',()=>{if(!consent.checked)controller.stop('consent-revoked');controls(controller.status);});
start.addEventListener('click',()=>{void controller.start({confirmed:consent.checked});});
stop.addEventListener('click',()=>controller.stop('manual'));
document.addEventListener('visibilitychange',()=>controller.visibilityChanged());
window.addEventListener('pagehide',()=>{controller.stop('hidden');consent.checked=false;controls(controller.status);});
window.addEventListener('pageshow',()=>{controls(controller.status);metrics();});
setInterval(metrics,1000);
if(!supported)$('detail').textContent=details.unsupported;
controls(controller.status);metrics();
