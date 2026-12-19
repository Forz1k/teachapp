import {makeVisual} from './player.js';
import {Engine} from './engine.js';
import {TeachAppPublicAdapter} from './teachapp-adapter.js';
import {verifiedV7Rally} from './authority.js';
import {liveFeedback,createLiveFeedbackGate,liveDrama,publicMatchMoments} from '../public-portal.js';

const plate=new URL('../../icons/volley26-fx-v7/gallery/0.mp4',import.meta.url);
export async function connectV7(host,{requireMedia=true}={}){
 const arena=host.querySelector('.live-studio-center .live-court-ground');
 if(!arena)return null;
 // During rollout/rollback an absent media route cannot replace the original
 // UI, fetch cross-origin resources, or affect the score transport.
 if(requireMedia){
  try{
   const r=await fetch(plate,{method:'HEAD',redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(2300)});
   if(!r.ok||!/^video\/mp4(?:;|$)/i.test(r.headers.get('content-type')||''))return null;
  }catch{return null;}
 }
 await Promise.all(['bold 48px Volley','bold 48px Oswald'].map(s=>document.fonts.load(s))).catch(()=>{});
 const canvas=document.createElement('canvas');
 canvas.dataset.volleyFxV7='';canvas.hidden=true;canvas.setAttribute('aria-hidden','true');
 const visual=await makeVisual(canvas,'Standard');
 const renderer={...visual,get capped(){return visual.capped;},draw(frame){
  canvas.hidden=false;canvas.dataset.source=visual.source(frame.event);visual.draw(frame);
 },clear(){canvas.hidden=true;delete canvas.dataset.effect;delete canvas.dataset.source;visual.clear();},
 dispose(){visual.dispose();canvas.remove();}};
 arena.append(canvas);
 const engine=new Engine({renderer,mode:'Standard',onState(x){if(x.status==='playing')canvas.dataset.effect=x.type;}});
 // Do not infer identity from a jersey number or call a general roster
 // endpoint. Existing on-court and MVP cards retain their scoped lease.
 const adapter=new TeachAppPublicAdapter({engine,profileFor:()=>null,
  liveFeedback: (a,b,team)=>{
   const signal=liveFeedback(a,b,team);return verifiedV7Rally(a,b,signal)?signal:null;
  },createLiveFeedbackGate,liveDrama,publicMatchMoments});
 let lastTrustedLive=false;
 function stop(){lastTrustedLive=false;adapter.disconnect();}
 function accept(match,team,{fresh,incremental}){
  if(!fresh||!match||!canvas.isConnected||arena.hidden){stop();return [];}
  if(!incremental)stop();
  const playable=match.courtMotion?.version===1||(lastTrustedLive&&match.status==='finished');
  if(!playable){stop();return [];}
  if(!lastTrustedLive){lastTrustedLive=true;return adapter.accept(match,team,{fresh:true});}
  return adapter.accept(match,team,{fresh:true});
 }
 return {accept,stop,dispose(){stop();engine.dispose();}};
}
