import {createPeer} from './direct-peer.mjs';
import {createCameraController} from './camera-controller.mjs';
import {ReplayBuffer,startRecorder,createReplayTrigger} from './replay-buffer.mjs';
import {createSignalClient,awaitSignal,randomSessionId} from './signal-client.mjs';
import {createReplayCoordinator} from './replay-coordinator.mjs';
import {createReplayReceiver,sendReplay} from './replay-channel.mjs';
import {createReplayPlayer} from './replay-player.mjs';
const $=id=>document.getElementById(id);
const video=$('video'), consent=$('consent'), endpoint=$('endpoint'), token=$('token');
let session=null, sequence=0;
const buffer=new ReplayBuffer(), cameraClock=()=>performance.timeOrigin+performance.now();
const eventKey=e=>JSON.stringify([e?.type,e?.at,e?.side,e?.kind,e?.ending]);
const replayInfo=s=>{$('replayState').textContent=s;};
const player=createReplayPlayer({video:$('replay'),onVisible:v=>{$('replay').hidden=!v;$('replayBadge').hidden=!v;},onError:()=>replayInfo('Формат повтора не воспроизводится. Возврат к эфиру.')});
function score(ours=0,theirs=0){$('score').textContent=ours+' : '+theirs;}
function sendScore(active){
  const ours=active.events.filter(e=>e.side==='ours').length,theirs=active.events.length-ours;score(ours,theirs);
  if(active.channel?.readyState==='open')try{active.channel.send(JSON.stringify({type:'score',ours,theirs}));}catch{}
}
function cancelReplay(active){
  active.coordinator?.cancel();if(active.lastReplay&&active.channel?.readyState==='open')try{active.channel.send(JSON.stringify({type:'cancel',id:active.lastReplay}));}catch{}
  active.lastReplay=null;
}
function event(kind){
  const a=session;if(a?.role!=='camera'||!a.coordinator||a.channel?.readyState!=='open'||a.events.length>=5000)return;
  if(kind==='undo'){
    if(a.events.length){a.events.pop();cancelReplay(a);a.trigger({matchId:a.id,events:a.events,now:cameraClock()});sendScore(a);replayInfo('Последнее тестовое событие отменено.');}
    return;
  }
  const now=cameraClock(),e={type:'rally',at:new Date(now).toISOString(),side:kind==='other'?'theirs':'ours',kind:kind==='other'?'point':kind,...(kind==='kill'?{ending:'clean'}:{})};
  a.events.push(e);sendScore(a);
  const request=a.trigger({matchId:a.id,events:a.events,now});
  if(request&&a.coordinator.submit({...request,session:a.id,eventKey:eventKey(a.events[request.eventIndex])},now))replayInfo('Подготовка автоматического повтора…');
}
function pollReplay(a){
  if(session!==a||a.sending||a.channel?.readyState!=='open'||!a.coordinator)return;
  const r=a.coordinator.poll(cameraClock());
  if(r.status==='discarded'){replayInfo('Повтор пропущен: фрагмент недоступен.');return;}
  if(r.status!=='ready')return;
  a.sending=true;const id=randomSessionId();a.lastReplay=id;
  void sendReplay({channel:a.channel,id,clips:r.media.clips,isCurrent:()=>session===a&&a.coordinator.canPresent(r.request)}).then(()=>{if(session===a)replayInfo('Повтор передан зрителю.');}).catch(()=>{if(session===a)replayInfo('Повтор пропущен, эфир продолжается.');}).finally(()=>{a.sending=false;});
}
function attachReplay(a,channel){
  if(session!==a){channel.close();return;}
  a.channel=channel;
  if(a.role==='viewer'){
    a.receiver=createReplayReceiver({onReplay:r=>{if(session===a){replayInfo('Автоматический повтор');void player.play(r).then(()=>{if(session===a)replayInfo('Прямой эфир');});}},onCancel:()=>player.stop()});
    channel.onmessage=e=>{
      if(session!==a)return;
      if(typeof e.data==='string'&&e.data.length<150){try{const m=JSON.parse(e.data);if(m.type==='score'&&[m.ours,m.theirs].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=5000)){score(m.ours,m.theirs);return;}}catch{}}
      a.receiver.accept(e.data);
    };
  }
  channel.onopen=()=>{if(session===a){if(a.role==='camera')sendScore(a);replayInfo('Канал повторов готов.');controls();}};
  channel.onclose=()=>{if(session===a){a.receiver?.cancel();player.stop();replayInfo('Канал повторов отключён.');controls();}};
}

const supported=globalThis.isSecureContext===true&&typeof RTCPeerConnection==='function';
const status=s=>{$('status').textContent=s;};
const info=s=>{$('info').textContent=s;};
function controls(){
  const allowed=supported&&!session&&consent.checked&&!!endpoint.value&&token.value.length===43;
  $('camera').disabled=!allowed||typeof navigator.mediaDevices?.getUserMedia!=='function'||typeof globalThis.MediaRecorder!=='function';
  $('viewer').disabled=!allowed;$('stop').disabled=!session;$('events').hidden=session?.role!=='camera'||session.channel?.readyState!=='open';endpoint.disabled=!!session;token.disabled=!!session;
}
function stop(message='Отключено'){
  const old=session;session=null;sequence++;if(old){
    clearTimeout(old.expiryTimer);clearInterval(old.replayTimer);cancelReplay(old);old.receiver?.cancel();old.abort.abort();old.peer?.close();
    if(old.role==='camera'&&old.id){
      void old.cleanupClient.request('close',{id:old.id}).catch(()=>{});
    }
  }
  player.stop();score();replayInfo('Повторы ожидают видео.');controller.stop();try{video.pause();}catch{}video.srcObject=null;
  token.value='';status(message);controls();
}
const controller=createCameraController({mediaDevices:navigator.mediaDevices,preview:video,buffer,startRecorder,Recorder:globalThis.MediaRecorder,isVisible:()=>document.visibilityState==='visible',onState:({status:s})=>{if(session?.role==='camera'&&(s==='error'||s==='idle'))stop('Камера остановлена');}});
async function start(role){
  if(session||!supported||!consent.checked)return;
  const abort=new AbortController(), config={endpoint:endpoint.value.trim(),token:token.value};
  let client,cleanupClient;try{client=createSignalClient({...config,signal:abort.signal});cleanupClient=createSignalClient(config);}catch{info('Проверь адрес сервера и ключ.');return;}
  token.value='';
  const active={role,abort,cleanupClient,id:null,peer:null,expiryTimer:null,events:[],channel:null,replayTimer:null,coordinator:null,trigger:null,sending:false,lastReplay:null};
  session=active;const generation=++sequence;controls();
  const current=()=>session===active&&sequence===generation;
  try{
    if(role==='camera'){
      status('Запрос камеры');
      if(!await controller.start({confirmed:consent.checked})||!current())throw new Error('Camera unavailable');
    }
    const p=createPeer({onReplayChannel:channel=>attachReplay(active,channel),onTrack:e=>{if(current()&&role==='viewer'&&e.track?.kind==='video'){video.srcObject=e.streams?.[0]??new MediaStream([e.track]);void video.play().catch(()=>info('Нажми воспроизведение на видео.'));}},onState:s=>{
      if(!current())return;
      if(s==='connected')status('Эфир подключён');
      else if(s==='failed'||s==='closed'||s==='disconnected')stop('Связь завершена');
      else if(s==='connecting')status('Соединение…');
    }});
    active.peer=p;
    let expires;
    if(role==='camera'){
      active.id=randomSessionId();active.trigger=createReplayTrigger({toCameraTime:t=>t});
      active.trigger({matchId:active.id,events:[],now:cameraClock()});
      active.coordinator=createReplayCoordinator({buffer,isCurrent:r=>session===active&&r.session===active.id&&eventKey(active.events[r.eventIndex])===r.eventKey});
      active.coordinator.reset(active.id);active.replayTimer=setInterval(()=>pollReplay(active),250);status('Подготовка видео');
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
for(const kind of ['ace','block','kill','other','undo'])$(kind).onclick=()=>event(kind);
$('camera').onclick=()=>void start('camera');$('viewer').onclick=()=>void start('viewer');$('stop').onclick=()=>stop();
consent.checked=false;consent.onchange=()=>{if(!consent.checked)stop();controls();};endpoint.oninput=token.oninput=controls;
document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')stop('Страница скрыта');});
window.addEventListener('pagehide',()=>{stop();consent.checked=false;});
window.addEventListener('pageshow',controls);controls();
