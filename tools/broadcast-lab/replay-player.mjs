// Independent segment playback, with hard expiry and immediate return to live.
export function createReplayPlayer({video,onVisible=()=>{},onError=()=>{}}){
 let generation=0,url=null,timer=null,abort=null;
 function stop(){
   generation++;abort?.abort();abort=null;clearTimeout(timer);timer=null;
   try{video.pause();video.removeAttribute('src');video.load();}catch{}
   if(url){URL.revokeObjectURL(url);url=null;}onVisible(false);
 }
 function wait(event,signal,timeout=4000){
   return new Promise((resolve,reject)=>{
     if(signal.aborted){reject(Error('Cancelled'));return;}
     const done=(error)=>{clearTimeout(t);video.removeEventListener(event,ok);video.removeEventListener('error',bad);signal.removeEventListener('abort',cancel);error?reject(error):resolve();};
     const ok=()=>done(),bad=()=>done(Error('Media error')),cancel=()=>done(Error('Cancelled'));
     const t=setTimeout(()=>done(Error('Media timeout')),timeout);video.addEventListener(event,ok,{once:true});video.addEventListener('error',bad,{once:true});signal.addEventListener('abort',cancel,{once:true});
   });
 }
 async function play({clips}){
   stop();const current=generation;abort=new AbortController();const signal=abort.signal;
   timer=setTimeout(()=>{if(current===generation)stop();},20000);
   try{
     if(!Array.isArray(clips)||!clips.length||clips.length>8)throw Error('Invalid clips');
     for(const clip of clips){
       if(signal.aborted)return false;
       if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(clip.blob);
       video.muted=true;video.playsInline=true;const metadata=wait('loadedmetadata',signal);video.src=url;video.load();await metadata;
       const start=clip.fromMs/1000,end=clip.toMs/1000;
       if(!Number.isFinite(video.duration)||start<0||end<=start||end>video.duration+.12)throw Error('Actual video duration differs');
       if(Math.abs(video.currentTime-start)>.03){const seek=wait('seeked',signal);video.currentTime=start;await seek;}
       if(signal.aborted)return false;
       await video.play();if(signal.aborted)return false;onVisible(true);
       await new Promise((resolve,reject)=>{
         const cancel=()=>{clearInterval(t);signal.removeEventListener('abort',cancel);reject(Error('Cancelled'));};
         const t=setInterval(()=>{if(video.currentTime>=end-.025||video.ended){clearInterval(t);signal.removeEventListener('abort',cancel);video.pause();resolve();}else if(video.error){clearInterval(t);signal.removeEventListener('abort',cancel);reject(Error('Playback failed'));}},25);
         signal.addEventListener('abort',cancel,{once:true});
       });
     }
     if(current===generation)stop();return true;
   }catch(error){if(current===generation){stop();onError(error);}return false;}
 }
 return {play,stop};
}
