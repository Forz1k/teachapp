import {sequence} from './sequence.js'
import {MODES} from './catalog.js'
import {captions,idOf} from './titles.js'
import {champion} from './champion.js'
export {ballAt} from './paths.js'
const assets=['owl','kit','medal']
const movie=e=>({ace:'gallery/0',attack:'gallery/1',block:'gallery/2',streak3:'gallery/3'})[idOf(e)]||'plates/'+idOf(e)
const full=m=>m==='Cinematic'||m==='Standard'
const url=f=>new URL('../../icons/volley26-fx-v7/'+f,import.meta.url).href
export async function makeVisual(canvas,mode='Standard',{logoFor=()=>null,maxVideos=3}={}){
 const ctx=canvas.getContext('2d',{alpha:true,willReadFrequently:false}),A={}
 await Promise.all(assets.map(async name=>{const im=new Image();im.src=url('models/'+name+'.png');await im.decode();A[name]=im}))
 const cache=new Map()
 let live,disposed=false,sought,software=false
 function release(entry){if(!entry)return;entry.control.abort();entry.done(false);entry.v.pause();entry.v.removeAttribute('src');entry.v.load();cache.delete(entry.key)}
 function clear(){ctx.clearRect(0,0,canvas.width,canvas.height);live?.pause();live=null;sought=null}
 function resize(m){
 let {w,h}=MODES[m]
 // Keep the 1080p master for fullscreen. Avoid supersampling a small match pane.
 if(m==='Cinematic'&&(software||(canvas.clientWidth&&canvas.clientWidth*(globalThis.devicePixelRatio||1)<=1280))){w=1280;h=720}
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
 if(!full(m)&&live){live.pause();live=null}
 }
 resize(mode)
 function prepare(e,m=mode){
 if(!full(m)||disposed)return Promise.resolve(false)
 let key=movie(e)
 if(cache.has(key))return cache.get(key).ready
 while(cache.size>=maxVideos){let old=[...cache.values()].find(x=>x.v!==live);if(!old)return Promise.resolve(false);release(old)}
 let v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';v.disablePictureInPicture=true
 let done,timer
 const control=new AbortController()
 const fallback=async()=>{
  clearTimeout(timer);v.onerror=v.onloadeddata=null
  try{
   const seq=await sequence(url('fallback/'+key.split('/').pop()+'.v26'),control.signal)
   if(control.signal.aborted)return
   software=true;cache.get(key).seq=seq;done(true)
  }catch{done(false)}
 }
 let ready=new Promise(r=>{done=x=>{clearTimeout(timer);v.onloadeddata=v.onerror=null;r(x)};v.onloadeddata=()=>done(true);v.onerror=fallback;timer=setTimeout(fallback,6000)})
 cache.set(key,{v,key,done,ready,control});v.src=url(key+'.mp4');return ready
 }
 async function seek(e,t,m){
 if(!full(m))return
 const stamp=sought={}
 if(!await prepare(e,m)||stamp!==sought||disposed)return
 const item=cache.get(movie(e));if(item?.seq)return item.seq.seek(t)
 const v=item?.v;if(!v)return
 v.pause();let target=Math.min(v.duration-.005,t)
 if(Math.abs(v.currentTime-target)<.001&&!v.seeking)return
 await new Promise(resolve=>{let done=()=>{clearTimeout(timer);v.removeEventListener('seeked',done);resolve()},timer=setTimeout(done,1500);v.addEventListener('seeked',done);v.currentTime=target})
 }
 function draw(o){
 if(disposed)return
 const {event:e,mode:m,time:t,people,format='wide'}=o,key=movie(e)
 const item=full(m)&&cache.get(key),seq=item?.seq
 let v=item?.v
 if(seq&&format==='wide'&&m==='Cinematic'&&canvas.width>1280)resize(m)
 if(seq&&!o.manual)seq.advance(t)
 const logo=o.logo||logoFor(e.team)||A.owl
 if(live&&live!==v){live.pause();live=null}
 if(!seq&&v?.readyState>=2&&!o.manual){
 if(!v.seeking&&Math.abs(v.currentTime-t)>.27)v.currentTime=Math.max(0,Math.min(v.duration-.01,t))
 live=v
 if(v.paused&&!v.ended)v.play().catch(()=>{})
 }
 const src=seq?.frame||(v?.readyState>=2?v:null)
 ctx.clearRect(0,0,canvas.width,canvas.height)
 if(e.type==='mvp'&&full(m)&&e.stats?.every(n=>n!==null)){
 const p=e.players[0],r=people.get(p.profile||'#'+p.number)||{name:'Игрок №'+p.number,number:p.number}
 const moving=!!src
 champion(ctx,{motion:moving,medal:src||A.medal,kit:A.kit,framed:!moving},format,t,{...r,role:r.role||'',logo,team:e.team,stats:e.stats,leaders:e.leaders});return}
 ctx.save();ctx.scale(canvas.width/1920,canvas.height/1080)
 if(src&&e.type!=='mvp'){
 ctx.drawImage(src,0,0,1920,1080);captions(ctx,{...o,logo},A)
 }else captions(ctx,{...o,logo,mode:m==='Broadcast'?m:'Lite'},A)
 ctx.restore()
 }
 function dispose(){if(disposed)return;disposed=true;clear();for(const obj of [...cache.values()])release(obj)}
 return {draw,resize,clear,prepare,seek,dispose,get capped(){return software},webgl:false,get resources(){return cache.size},source:e=>cache.get(movie(e))?.seq?.frame?"jpeg":cache.get(movie(e))?.v.readyState>=2?"h264":"lite",hasPlate:e=>!!cache.get(movie(e))?.seq?.frame||cache.get(movie(e))?.v.readyState>=2}
}
