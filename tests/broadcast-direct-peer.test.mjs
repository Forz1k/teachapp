import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPeer} from '../tools/broadcast-lab/direct-peer.mjs';
function registerTests(factory,test,assert){
  class FakePeer{
    constructor(config){this.config=config;this.iceGatheringState='complete';this.signalingState='stable';this.trans=[];FakePeer.instances.push(this);}
    addTransceiver(track,options){this.trans.push({track,options});}
    getTransceivers(){return this.trans;}
    async createOffer(){return {type:'offer',sdp:'v=0\r\n'};}
    async createAnswer(){return {type:'answer',sdp:'v=0\r\n'};}
    async setLocalDescription(d){this.localDescription=d;this.signalingState=d.type==='offer'?'have-local-offer':'stable';}
    async setRemoteDescription(d){this.remoteDescription=d;this.signalingState='stable';}
    close(){this.closed=true;}
  }
  FakePeer.instances=[];
  const stream={getVideoTracks:()=>[{readyState:'live'}]};
  const make=()=>factory({Peer:FakePeer});
  test('camera is send-only, viewer accepts offer and camera applies answer',async()=>{
    const a=make(),b=make();const o=await a.offer(stream),r=await b.answer(o);await a.accept(r);
    const [p,q]=FakePeer.instances.slice(-2);assert(p.config.iceServers.length===0);assert(p.trans[0].options.direction==='sendonly');assert(q.remoteDescription.type==='offer');assert(p.remoteDescription.type==='answer');a.close();b.close();assert(p.closed&&q.closed);
  });
  test('malformed or oversized signaling fails closed',async()=>{
    for(const raw of ['bad','x'.repeat(65537),JSON.stringify({type:'answer',sdp:'v=0'})]){
      const a=make();let bad=false;try{await a.answer(raw);}catch{bad=true;}assert(bad&&FakePeer.instances.at(-1).closed);
    }
  });
  test('camera cannot publish without live track',async()=>{const p=make();let bad=false;try{await p.offer({getVideoTracks:()=>[]});}catch{bad=true;}assert(bad&&FakePeer.instances.at(-1).closed);});
  test('closed connection cannot restart',async()=>{const p=make();p.close();let bad=false;try{await p.offer(stream);}catch{bad=true;}assert(bad);});
}
registerTests(createPeer,test,assert);
