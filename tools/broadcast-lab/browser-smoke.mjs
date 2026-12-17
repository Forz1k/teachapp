// Real Chromium loopback media transport; only a generated canvas, no external traffic.
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,basename} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const dir=resolve('tools/broadcast-lab'),profile=await mkdtemp(join(tmpdir(),'volley26-broadcast-'));
const binary=[process.env.CHROME_BIN,'google-chrome','google-chrome-stable','chromium','chromium-browser'].filter(Boolean).find(p=>spawnSync(p,['--version'],{stdio:'ignore'}).status===0);
if(!binary)throw Error('Chromium not found');
const server=createServer(async(req,res)=>{
  try{
    if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><meta charset=utf-8><title>Private synthetic smoke</title>');return;}
    const name=basename(req.url??'');if(!/^[a-z-]+\.mjs$/.test(name))throw Error('path');
    res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});res.end(await readFile(join(dir,name)));
  }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const proc=spawn(binary,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,origin],{stdio:'ignore'});
let ws;
async function wait(fn,ms=20000){const end=Date.now()+ms;while(Date.now()<end){try{const x=await fn();if(x)return x;}catch{}await sleep(100);}throw Error('Timed out');}
try{
  const port=await wait(async()=>Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]));
  const page=await wait(async()=>(await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json())).find(x=>x.type==='page'));
  ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
  let id=0;const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data);const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error('CDP timeout '+method));},60000);pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));});
  await send('Page.enable');await send('Page.navigate',{url:origin});
  await wait(async()=>{const r=await send('Runtime.evaluate',{expression:'document.readyState==="complete"&&location.origin==='+JSON.stringify(origin),returnByValue:true});return r.result.value;});
  const result=await send('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`(async()=>{
    const {createPeer}=await import('/direct-peer.mjs');
    const {createReplayReceiver,sendReplay}=await import('/replay-channel.mjs');
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d');
    document.body.append(canvas);let frame=0;const draw=()=>{ctx.fillStyle=frame++%2?'#9e294f':'#eef';ctx.fillRect(0,0,320,180);};draw();const timer=setInterval(draw,100);
    const stream=canvas.captureStream(10);const video=document.createElement('video');video.muted=true;video.playsInline=true;document.body.append(video);
    let sendChannel,receiveChannel,replay;
    const receiver=createReplayReceiver({onReplay:r=>{replay=r;}});
    const camera=createPeer({onReplayChannel:c=>{sendChannel=c;}});
    const viewer=createPeer({onTrack:e=>{video.srcObject=e.streams[0]??new MediaStream([e.track]);void video.play().catch(()=>{});},onReplayChannel:c=>{receiveChannel=c;c.onmessage=e=>receiver.accept(e.data);}});
    const wait=async(fn,ms=20000)=>{const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await new Promise(r=>setTimeout(r,100));}throw Error('Browser wait timed out');};
    try{
      const offer=await camera.offer(stream),answer=await viewer.answer(offer);await camera.accept(answer);
      await wait(()=>video.videoWidth===320&&video.readyState>=2&&sendChannel?.readyState==='open'&&receiveChannel?.readyState==='open');
      const blob=new Blob(['synthetic integrity fixture'],{type:'video/mp4'});
      await sendReplay({channel:sendChannel,id:'a'.repeat(32),clips:[{blob,fromMs:0,toMs:1000}]});
      await wait(()=>!!replay);
      return {width:video.videoWidth,height:video.videoHeight,received:await replay.clips[0].blob.text(),channel:sendChannel.readyState};
    }finally{camera.close();viewer.close();stream.getTracks().forEach(t=>t.stop());clearInterval(timer);}
  })()`});
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);
  assert.deepEqual(result.result.value,{width:320,height:180,received:'synthetic integrity fixture',channel:'open'});
  console.log('PASS real Chromium WebRTC synthetic canvas + ordered replay byte transfer');
}finally{
  ws?.close();proc.kill();await new Promise(r=>server.close(r));await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
