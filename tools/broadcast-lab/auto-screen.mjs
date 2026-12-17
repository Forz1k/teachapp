import {createPeer} from './direct-peer.mjs';
import {createCameraController} from './camera-controller.mjs';
import {ReplayBuffer,startRecorder,createReplayTrigger} from './replay-buffer.mjs';
import {createSignalClient,awaitSignal,randomSessionId,delay} from './signal-client.mjs';
import {createReplayCoordinator} from './replay-coordinator.mjs';
import {createReplayReceiver,sendReplay} from './replay-channel.mjs';
import {createReplayPlayer} from './replay-player.mjs';
const $=id=>document.getElementById(id);
const video=$('video'), consent=$('consent'), endpoint=$('endpoint'), token=$('token');
let session=null, sequence=0;
const buffer=new ReplayBuffer(), cameraClock=()=>performance.timeOrigin+performance.now();
const eventKey=e=>JSON.stringify([e?.type,e?.at,e?.side,e?.kind,e?.ending,e?.eventId]);
const counts={received:0,completed:0,failed:0,cancelled:0,requested:0,sent:0,skipped:0};let remoteHealth=null;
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
async function followScorer(a,client){
  try{
    while(session===a&&!a.abort.signal.aborted){
      const before=cameraClock(),snapshot=await client.request('read'),now=cameraClock();
      if(session!==a)return;
      if(snapshot.state!=='open'||snapshot.id!==a.id)throw Error('Lease lost');
      if(!Number.isSafeInteger(snapshot.revision)||snapshot.revision<a.revision||!Array.isArray(snapshot.events)||snapshot.events.length>500||!Number.isFinite(snapshot.serverNow))throw Error('Invalid event snapshot');
      const events=snapshot.events;
      if(events.some(e=>!e||e.type!=='rally'||!Number.isSafeInteger(e.eventId)||e.eventId<1||!['ours','theirs'].includes(e.side)||!['ace','block','kill','point'].includes(e.kind)||typeof e.at!=='string'||!Number.isFinite(Date.parse(e.at))))throw Error('Invalid event metadata');
      if(snapshot.revision===a.revision&&a.revision>=0&&(events.length!==a.events.length||events.some((e,i)=>eventKey(e)!==eventKey(a.events[i]))))throw Error('Revision reused');
      if(snapshot.revision!==a.revision){
        const append=a.events.length<=events.length&&a.events.every((e,i)=>eventKey(e)===eventKey(events[i]));
        if(!append){cancelReplay(a);replayInfo('Событие отменено или исправлено.');}
        // Only a fresh single committed mutation may trigger a replay; missed revisions never replay history.
        a.clockOffset=a.revision>=0&&snapshot.revision===a.revision+1&&append&&now-before<=1200?(before+now)/2-snapshot.serverNow:null;
        a.events=events;a.revision=snapshot.revision;sendScore(a);
        const request=a.trigger({matchId:a.id,events,now});
        if(request&&a.coordinator.submit({...request,session:a.id,eventKey:eventKey(events[request.eventIndex])},now)){counts.requested++;replayInfo('Подготовка автоматического повтора…');}
      }
      await delay(1200,a.abort.signal);
    }
  }catch{if(session===a){stop('Связь с судейским контуром потеряна');info('Эфир остановлен. Основной счёт TeachApp не затронут.');}}
}
function pollReplay(a){
  if(session!==a||a.sending||a.channel?.readyState!=='open'||!a.coordinator)return;
  const r=a.coordinator.poll(cameraClock());
  if(r.status==='discarded'){counts.skipped++;replayInfo('Повтор пропущен: фрагмент недоступен.');return;}
  if(r.status!=='ready')return;
  a.sending=true;const id=randomSessionId();a.lastReplay=id;
  void sendReplay({channel:a.channel,id,clips:r.media.clips,isCurrent:()=>session===a&&a.coordinator.canPresent(r.request)}).then(()=>{if(session===a){counts.sent++;replayInfo('Повтор передан зрителю.');}}).catch(()=>{if(session===a){counts.skipped++;replayInfo('Повтор пропущен, эфир продолжается.');}}).finally(()=>{a.sending=false;});
}
function attachReplay(a,channel){
  if(session!==a){channel.close();return;}
  a.channel=channel;
  if(a.role==='viewer'){
    a.receiver=createReplayReceiver({onReplay:r=>{if(session===a){counts.received++;const cancellation=counts.cancelled;replayInfo('Автоматический повтор');void player.play(r).then(ok=>{if(session===a){if(ok)counts.completed++;else if(cancellation===counts.cancelled)counts.failed++;a.receiver.finish(r.id);replayInfo('Прямой эфир');}});}},onCancel:()=>{counts.cancelled++;player.stop();}});
    channel.onmessage=e=>{
      if(session!==a)return;
      if(typeof e.data==='string'&&e.data.length<1200){try{const m=JSON.parse(e.data);if(m.type==='health'&&typeof m.data==='object'&&m.data){remoteHealth={...m.data,receivedAt:Date.now()};return;}if(m.type==='score'&&[m.ours,m.theirs].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=5000)){score(m.ours,m.theirs);return;}}catch{}}
      a.receiver.accept(e.data);
    };
  }
  channel.onopen=()=>{if(session===a){if(a.role==='camera'){sendScore(a);a.healthTimer=setInterval(()=>sendHealth(a),5000);void sendHealth(a);}replayInfo('Канал повторов готов.');controls();}};
  channel.onclose=()=>{if(session===a){a.receiver?.cancel();player.stop();replayInfo('Канал повторов отключён.');controls();}};
}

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
    clearTimeout(old.expiryTimer);clearInterval(old.replayTimer);clearInterval(old.healthTimer);cancelReplay(old);old.receiver?.cancel();old.abort.abort();old.peer?.close();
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
  const active={role,abort,cleanupClient,id:null,peer:null,expiryTimer:null,events:[],revision:-1,clockOffset:null,channel:null,replayTimer:null,coordinator:null,trigger:null,sending:false,lastReplay:null};
  remoteHealth=null;for(const k of Object.keys(counts))counts[k]=0;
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
    let expires,serverNow;
    if(role==='camera'){
      active.id=randomSessionId();active.trigger=createReplayTrigger({toCameraTime:t=>active.clockOffset===null?NaN:t+active.clockOffset});
      active.trigger({matchId:active.id,events:[],now:cameraClock()});
      active.coordinator=createReplayCoordinator({buffer,isCurrent:r=>session===active&&r.session===active.id&&eventKey(active.events[r.eventIndex])===r.eventKey});
      active.coordinator.reset(active.id);active.replayTimer=setInterval(()=>pollReplay(active),250);status('Подготовка видео');
      const offer=await p.offer(video.srcObject);if(!current())return;
      const created=await client.request('offer',{id:active.id,signal:offer});if(!current())return;
      expires=created.expires;
      status('Ожидание зрителя');
      const result=await awaitSignal(client,d=>d.id===active.id&&typeof d.answer==='string',{signal:abort.signal});
      if(!current())return;serverNow=result.serverNow;await p.accept(result.answer);if(current())void followScorer(active,client);
    }else{
      status('Ожидание камеры');
      const result=await awaitSignal(client,d=>d.state==='open'&&typeof d.offer==='string',{signal:abort.signal});
      if(!current())return;active.id=result.id;expires=result.expires;serverNow=result.serverNow;
      const answer=await p.answer(result.offer);if(!current())return;
      await client.request('answer',{id:active.id,signal:answer});
    }
    if(!current())return;
    if(!Number.isFinite(expires)||!Number.isFinite(serverNow))throw new Error('Invalid expiry');
    const duration=Math.min(9000000,Math.max(0,expires-serverNow-2000));
    if(!duration)throw new Error('Expired');
    active.expiryTimer=setTimeout(()=>{if(current())stop('Время тестовой сессии истекло');},duration);
    info('Сессия ограничена сервером. При потере связи или уходе со страницы эфир остановится.');
  }catch{if(current()){stop('Не удалось подключиться');info('Проверь ключ роли, сервер и сеть. Начни новую тестовую сессию.');}}
}
$('camera').onclick=()=>void start('camera');$('viewer').onclick=()=>void start('viewer');$('stop').onclick=()=>stop();
consent.checked=false;consent.onchange=()=>{if(!consent.checked)stop();controls();};endpoint.oninput=token.oninput=controls;
document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')stop('Страница скрыта');});
window.addEventListener('pagehide',()=>{stop();consent.checked=false;});
window.addEventListener('pageshow',controls);controls();

async function sendHealth(a){
 if(session!==a||a.channel?.readyState!=='open'||a.channel.bufferedAmount>131072)return;
 try{
   const t=video.srcObject?.getVideoTracks()[0];const s=t?.getSettings?.()??{};
   const rtc=await a.peer.metrics();
   if(session!==a||a.channel?.readyState!=='open')return;
   a.channel.send(JSON.stringify({type:'health',data:{revision:a.revision,bufferBytes:buffer.size,segments:buffer.count,recording:controller.status,sourceWidth:s.width??null,sourceHeight:s.height??null,sourceFps:s.frameRate??null,replays:{...counts},rtc}}));
 }catch{}
}
window.__volley26LabMetrics=async()=>{
 const a=session;let rtc=null;
 try{rtc=await a?.peer?.metrics()??null;}catch{}
 return {role:a?.role??null,status:$('status').textContent,score:$('score').textContent,rtc,video:{width:video.videoWidth,height:video.videoHeight,time:video.currentTime,ready:video.readyState,paused:video.paused},replayVisible:!$('replay').hidden,replays:{...counts},camera:remoteHealth};
};
