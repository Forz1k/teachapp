// Direct, private one-viewer WebRTC lab. No TURN, STUN, cloud or public signaling.
export function createPeer({Peer = globalThis.RTCPeerConnection, onTrack=()=>{}, onState=()=>{}, onReplayChannel=null, timeoutMs=15000}={}) {
  if(typeof Peer!=='function')throw new Error('WebRTC unsupported');
  const pc=new Peer({iceServers:[]});
  let closed=false, role=null, busy=false, replayChannel=null;
  function attach(channel){if(!onReplayChannel||replayChannel||channel.label!=='volley26-replay-v1'){channel.close();return;}replayChannel=channel;channel.binaryType='arraybuffer';onReplayChannel(channel);}
  pc.ondatachannel=e=>{if(role==='viewer')attach(e.channel);else e.channel.close();};
  pc.ontrack=e=>{if(!closed&&role==='viewer')onTrack(e);};
  pc.onconnectionstatechange=()=>{if(!closed){onState(pc.connectionState);if(pc.connectionState==='failed'||pc.connectionState==='closed')close();}};
  function close(){if(closed)return;closed=true;try{replayChannel?.close();}catch{}pc.close();onState('closed');}
  function check(){if(closed)throw new Error('Peer closed');}
  async function gather(){
    check();
    if(pc.iceGatheringState==='complete')return;
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish(new Error('ICE timeout')),timeoutMs);
      function finish(error){clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',changed);error?reject(error):resolve();}
      function changed(){if(pc.iceGatheringState==='complete')finish();}
      pc.addEventListener('icegatheringstatechange',changed);changed();
    });
    check();
  }
  function parse(raw,type){
    if(typeof raw!=='string'||raw.length>65536)throw new Error('Invalid signal');
    const data=JSON.parse(raw);
    if(data?.type!==type||typeof data.sdp!=='string'||!data.sdp.startsWith('v=0')||data.sdp.length>60000)throw new Error('Invalid SDP');
    return {type,sdp:data.sdp};
  }
  function signal(){const {type,sdp}=pc.localDescription??{};return JSON.stringify({type,sdp});}
  async function run(fn){check();if(busy)throw new Error('Negotiation busy');busy=true;try{return await fn();}catch(e){close();throw e;}finally{busy=false;}}
  async function offer(stream){return run(async()=>{
    if(role||!stream?.getVideoTracks)throw new Error('Invalid publisher');
    const tracks=stream.getVideoTracks().filter(t=>t.readyState==='live');if(tracks.length!==1)throw new Error('One live video track required');
    role='camera';if(onReplayChannel)attach(pc.createDataChannel('volley26-replay-v1',{ordered:true}));pc.addTransceiver(tracks[0],{direction:'sendonly',streams:[stream]});
    await pc.setLocalDescription(await pc.createOffer());await gather();return signal();
  });}
  async function answer(raw){return run(async()=>{
    if(role)throw new Error('Already negotiated');const d=parse(raw,'offer');role='viewer';
    await pc.setRemoteDescription(d);
    for(const t of pc.getTransceivers())t.direction=t.receiver.track.kind==='video'?'recvonly':'inactive';
    await pc.setLocalDescription(await pc.createAnswer());await gather();return signal();
  });}
  async function accept(raw){return run(async()=>{if(role!=='camera'||pc.signalingState!=='have-local-offer')throw new Error('No pending offer');await pc.setRemoteDescription(parse(raw,'answer'));check();});}
  async function metrics(){
    if(closed)return {connection:'closed'};
    const out={connection:pc.connectionState};const report=await pc.getStats();
    const keys=['bytesReceived','bytesSent','packetsReceived','packetsLost','framesDecoded','framesDropped','framesPerSecond','frameWidth','frameHeight','freezeCount','totalFreezesDuration','jitter','framesEncoded','qualityLimitationReason'];
    report.forEach(r=>{
      if((r.type==='inbound-rtp'||r.type==='outbound-rtp')&&(r.kind==='video'||r.mediaType==='video'))for(const k of keys)if(typeof r[k]==='number'||(k==='qualityLimitationReason'&&typeof r[k]==='string'))out[k]=r[k];
      if(r.type==='candidate-pair'&&r.nominated&&r.state==='succeeded'&&typeof r.currentRoundTripTime==='number')out.rtt=r.currentRoundTripTime;
    });return out;
  }
  return {offer,answer,accept,close,metrics};
}
