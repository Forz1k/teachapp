import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createReplayReceiver,sendReplay} from '../tools/broadcast-lab/replay-channel.mjs';
function tests(receiver,sender,test,assert){
 const id='a'.repeat(32),clip={blob:new Blob(['abcd'],{type:'video/mp4'}),fromMs:100,toMs:800};
 test('ordered data channel reconstructs exact clip and cancellation stops presentation',async()=>{
   let replay,cancelled;
   const r=receiver({onReplay:v=>{replay=v;},onCancel:v=>{cancelled=v;}});
   const channel={readyState:'open',bufferedAmount:0,send:data=>assert(r.accept(data))};
   await sender({channel,id,clips:[clip]});assert(replay.id===id);assert(await replay.clips[0].blob.text()==='abcd');assert(replay.clips[0].fromMs===100);assert(r.accept(JSON.stringify({type:'cancel',id})));assert(cancelled===id);
 });
 test('oversized and invalid replay metadata rejected',()=>{
   const r=receiver({maxBytes:3});assert(!r.accept(JSON.stringify({type:'start',id,clips:[{size:4,mime:'video/mp4',fromMs:0,toMs:1000}]})));assert(!r.accept(JSON.stringify({type:'start',id,clips:[{size:1,mime:'text/html',fromMs:0,toMs:1000}]})));
 });
 test('incomplete or expired data never produces playback',()=>{
   let now=0,shown=0;const r=receiver({clock:()=>now,onReplay:()=>shown++});
   assert(r.accept(JSON.stringify({type:'start',id,clips:[{size:4,mime:'video/mp4',fromMs:0,toMs:1000}]})));assert(!r.accept(JSON.stringify({type:'end',id})));now=16000;assert(!r.accept(new ArrayBuffer(4)));assert(shown===0);
 });
 test('sender respects cancellation and never sends end',async()=>{
   const messages=[];let valid=true;
   const channel={readyState:'open',bufferedAmount:0,send:x=>{messages.push(x);valid=false;}};
   let failed=false;try{await sender({channel,id,clips:[clip],isCurrent:()=>valid});}catch{failed=true;}
   assert(failed);assert(messages.length===2);assert(JSON.parse(messages[1]).type==='cancel');
 });
}
tests(createReplayReceiver,sendReplay,test,assert);
