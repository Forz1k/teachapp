// Deterministic two-hour lab plan. No production events or device actions here.
export function makeSoakPlan(minutes=120){
 if(![60,120].includes(minutes))throw Error('Use 60 or 120 minutes');
 const duration=minutes*60000, actions=[];
 const faults=[.18,.43,.70,.87].map((p,i)=>({at:Math.floor(duration*p),duration:[12000,30000,20000,45000][i]}));
 const kinds=['ace','other','block','other','kill','other','other','ace','undo','block','other','kill','other','undo'];
 let i=0;
 for(let at=20000;at<duration-35000;at+=22000){
  if(faults.some(f=>at>=f.at-4000&&at<=f.at+f.duration+18000))continue;
  actions.push({at,type:'event',kind:kinds[i++%kinds.length]});
 }
 for(const f of faults)actions.push({at:f.at,type:'wifi',duration:f.duration});
 // Explicit cancellation challenge: undo an eligible point before its post-roll.
 for(const p of [.11,.56,.78]){
  const target=Math.floor(duration*p);
  const event=actions.filter(a=>a.type==='event'&&['ace','block','kill'].includes(a.kind)&&!faults.some(f=>Math.abs(a.at-f.at)<f.duration+20000)).sort((a,b)=>Math.abs(a.at-target)-Math.abs(b.at-target))[0];
  if(event)actions.push({at:event.at+4500,type:'event',kind:'undo',challenge:true});
 }
 return {minutes,duration,actions:actions.sort((a,b)=>a.at-b.at)};
}
export function expectedScore(events){
 let ours=0,theirs=0;for(const k of events)k==='other'?theirs++:ours++;
 return {ours,theirs};
}
export function evaluateSoak({durationMs,targetMs,samples,events,failures,requiredFaults=4,passedFaults,final}){
 const errors=[...failures];
 if(durationMs<targetMs)errors.push('incomplete duration');
 if(passedFaults!==requiredFaults)errors.push('fault scenarios incomplete');
 if(samples.length<Math.floor(targetMs/10000))errors.push('insufficient viewer samples');
 const healthy=samples.filter(s=>s.healthy).length;
 if(!samples.length||healthy/samples.length<.99)errors.push('viewer health below 99%');
 const fps=samples.map(s=>s.fps).filter(Number.isFinite).sort((a,b)=>a-b);
 if(!fps.length||fps[Math.floor(fps.length/2)]<15)errors.push('median decoded FPS below 15 or unavailable');
 if(samples.some(s=>s.gapMs>15000))errors.push('viewer monitoring gap exceeded 15 seconds');
 const received=final?.rtc?.packetsReceived,lost=final?.rtc?.packetsLost;
 if(!Number.isFinite(received)||!Number.isFinite(lost)||received<1||Math.max(0,lost)/(received+Math.max(0,lost))>.01)errors.push('packet loss above 1% or unavailable');
 if(events<Math.floor(targetMs/35000))errors.push('insufficient confirmed scoring actions');
 if(!final?.camera||final.camera.recording!=='recording')errors.push('missing camera telemetry');
 const requested=final?.camera?.replays?.requested??0;
 const completed=final?.replays?.completed??0,cancelled=final?.replays?.cancelled??0,failed=final?.replays?.failed??0;
 if(requested<10||completed<10||completed/Math.max(1,requested-cancelled)<.90||failed>0)errors.push('playable replay acceptance failed');
 if((final?.camera?.bufferBytes??Infinity)>32*1024*1024)errors.push('buffer retention budget exceeded');
 return {pass:errors.length===0,errors,healthySamples:healthy,totalSamples:samples.length,requested,completed,cancelled,failed};
}
