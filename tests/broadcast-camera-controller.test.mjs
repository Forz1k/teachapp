import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCameraController} from '../tools/broadcast-lab/camera-controller.mjs';
function registerTests(factory,test,assert){
  function fixture(){
    let visible=true, requests=0, stopped=0, recorderStops=0, clears=0, callback, resolve, reject, constraints;
    const handlers=new Set();
    const track={readyState:'live',stop(){stopped++;this.readyState='ended';},addEventListener(n,f){handlers.add(f);},removeEventListener(n,f){handlers.delete(f);}};
    const stream={getTracks:()=>[track],getVideoTracks:()=>[track]};
    const preview={srcObject:null,play:async()=>{},pause(){}};
    const states=[];
    const c=factory({mediaDevices:{getUserMedia(o){constraints=o;requests++;return new Promise((a,b)=>{resolve=a;reject=b;});}},preview,buffer:{clear(){clears++;}},Recorder:function(){},startRecorder(o){callback=o.onError;return {active:true,stop(){recorderStops++;}};},onState:s=>states.push(s),isVisible:()=>visible});
    return {c,preview,stream,states,grant:()=>resolve(stream),deny:()=>reject({name:'NotAllowedError'}),hide:()=>{visible=false;c.visibilityChanged();},end:()=>{for(const f of [...handlers])f();},fail:()=>callback(),stats:()=>({requests,stopped,recorderStops,clears,constraints,handlers:handlers.size})};
  }
  test('requires explicit confirmation and never requests microphone',async()=>{
    const f=fixture();assert(!await f.c.start());assert(f.stats().requests===0);const p=f.c.start({confirmed:true});assert(f.stats().constraints.audio===false);f.grant();assert(await p);assert(f.preview.srcObject===f.stream);assert(f.c.status==='recording');f.c.stop();assert(f.stats().stopped===1&&f.stats().recorderStops===1&&f.preview.srcObject===null&&f.stats().handlers===0);
  });
  test('late permission grant after stop releases tracks',async()=>{const f=fixture();const p=f.c.start({confirmed:true});f.c.stop();f.grant();assert(!await p);assert(f.stats().stopped===1&&f.preview.srcObject===null&&f.c.status==='idle');});
  test('denied permission leaves no stream',async()=>{const f=fixture();const p=f.c.start({confirmed:true});f.deny();assert(!await p);assert(f.c.status==='error'&&f.states.at(-1).detail==='permission-denied'&&f.preview.srcObject===null);});
  test('hidden page cancels pending acquisition',async()=>{const f=fixture();const p=f.c.start({confirmed:true});f.hide();f.grant();assert(!await p);assert(f.stats().stopped===1&&f.c.status==='idle');});
  test('hidden page releases active camera and recording',async()=>{const f=fixture();const p=f.c.start({confirmed:true});f.grant();assert(await p);f.hide();assert(f.c.status==='idle'&&f.stats().recorderStops===1&&f.stats().stopped===1);});
  test('ended track and encoder failure fail closed',async()=>{for(const action of ['end','fail']){const f=fixture();const p=f.c.start({confirmed:true});f.grant();assert(await p);f[action]();assert(f.c.status==='error'&&f.stats().stopped===1&&f.stats().recorderStops===1&&f.preview.srcObject===null);}});
  test('double start does not acquire a second camera',async()=>{const f=fixture();const p=f.c.start({confirmed:true});assert(!await f.c.start({confirmed:true}));f.grant();assert(await p);assert(f.stats().requests===1);f.c.stop();});
}
registerTests(createCameraController,test,assert);
