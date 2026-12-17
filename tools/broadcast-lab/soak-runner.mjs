// Windows/Node 24. Actual tablet UI via ADB-forwarded Chrome DevTools; viewer in an isolated desktop Chrome.
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,mkdir,appendFile,writeFile,rm,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {makeSoakPlan,expectedScore,evaluateSoak} from './soak-plan.mjs';
const env=process.env,plan=makeSoakPlan(Number(env.BROADCAST_MINUTES||120));
const adb=env.ADB_EXE||'D:\\platform-tools\\adb.exe',serial=env.ADB_SERIAL;
const chrome=env.CHROME_EXE;
const candidate=env.BROADCAST_CANDIDATE_SHA;if(!/^[a-f0-9]{40}$/.test(candidate??''))throw Error('Pin exact candidate commit SHA');
const base=new URL(env.BROADCAST_LAB_BASE||'https://invalid.invalid/');
const endpoint=new URL(env.BROADCAST_SIGNAL_URL||'https://invalid.invalid/signal');
const scorerToken=env.BROADCAST_SCORER_TOKEN,viewerToken=env.BROADCAST_VIEWER_TOKEN;
if(base.protocol!=='https:'||base.hostname==='invalid.invalid'||base.username||base.password||base.search||base.hash||!base.pathname.endsWith('/')||!/^https:\/\/[A-Za-z0-9.:-]+\/[A-Za-z0-9_./-]*$/.test(base.href)||endpoint.protocol!=='https:'||endpoint.hostname==='invalid.invalid'||endpoint.pathname!=='/signal'||endpoint.search||endpoint.hash||endpoint.username||endpoint.password||!chrome||![scorerToken,viewerToken].every(t=>/^[A-Za-z0-9_-]{43}$/.test(t??''))||scorerToken===viewerToken)throw Error('Set trusted lab URLs, distinct role tokens and CHROME_EXE in process environment');
if(env.BROADCAST_FAULTS!=='1')throw Error('Explicit opt-in required: BROADCAST_FAULTS=1 enables temporary tablet Wi-Fi interruption');
const scorerUrl=new URL('scorer.html',base).href,viewerUrl=new URL('auto.html',base).href;
const out=resolve(env.BROADCAST_REPORT_DIR||'artifacts/broadcast-soak',new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(out,{recursive:true});
const profile=await mkdtemp(join(tmpdir(),'volley26-soak-'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let aborted=false;process.on('SIGINT',()=>{aborted=true;});process.on('SIGTERM',()=>{aborted=true;});
function cmd(args){
 const r=spawnSync(adb,[...(serial?['-s',serial]:[]),...args],{encoding:'utf8',timeout:15000,windowsHide:true});
 if(r.status!==0)throw Error('ADB command failed: '+args.slice(0,2).join(' '));
 return r.stdout.trim();
}
async function waitFor(fn,timeout=30000,interval=350){
 const until=Date.now()+timeout;
 while(Date.now()<until&&!aborted){const x=await fn();if(x)return x;await sleep(interval);}
 throw Error(aborted?'Interrupted':'Timeout waiting for condition');
}
async function cdp(port,url){
 const target=await waitFor(async()=>{try{return (await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json())).find(x=>x.type==='page'&&x.url===url);}catch{return null;}},60000);
 const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((ok,bad)=>{ws.onopen=ok;ws.onerror=bad;});
 let id=0;const pending=new Map();
 ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error('CDP error')):p.resolve(m.result);};
 function send(method,params={}){return new Promise((resolve,reject)=>{const i=++id,timer=setTimeout(()=>{pending.delete(i);reject(Error('CDP timeout'));},15000);pending.set(i,{resolve,reject,timer});ws.send(JSON.stringify({id:i,method,params}));});}
 return {async eval(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('Browser evaluation failed');return r.result.value;},async screenshot(){return Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64');},close(){ws.close();}};
}
async function setup(tab,role,token){
 await waitFor(()=>tab.eval('typeof document.getElementById("'+role+'")!=="undefined"&&!!document.getElementById("'+role+'")&&document.readyState==="complete"'));
 // No credentials in URL, CLI arguments, reports or console. DevTools is local-only.
 const expr='(()=>{const e=document.getElementById("endpoint"),t=document.getElementById("token"),c=document.getElementById("consent");e.value='+JSON.stringify(endpoint.href)+';t.value='+JSON.stringify(token)+';e.dispatchEvent(new Event("input"));t.dispatchEvent(new Event("input"));c.checked=true;c.dispatchEvent(new Event("change"));const b=document.getElementById('+JSON.stringify(role)+');if(b.disabled)return false;b.click();return true})()';
 if(!await tab.eval(expr))throw Error('Lab controls not enabled');
}
const samples=[],failures=[],events=[];let passedFaults=0,confirmed=0,start=null,last=null,latest=null,proc,tablet,viewer,forward,stayOriginal,wifiChanged=false,viewerRecording=false,recordPath,recordBytes=0;
const log=async(kind,data={})=>{await appendFile(join(out,'timeline.ndjson'),JSON.stringify({time:new Date().toISOString(),kind,...data})+'\n');};
const getScore=()=>tablet.eval('window.__volley26ScorerMetrics()');
const getViewer=()=>viewer.eval('window.__volley26LabMetrics()');
async function snapshot(name){if(env.BROADCAST_SCREENSHOTS==='1')try{await writeFile(join(out,name+'.png'),await viewer.screenshot());}catch{}}
async function startRecording(){
 if(env.BROADCAST_RECORD!=='1')return;
 recordPath=join(out,'synthetic-live.webm');
 const ok=await viewer.eval(`(()=>{const v=document.getElementById('video');if(!v.srcObject||!MediaRecorder.isTypeSupported('video/webm;codecs=vp8'))return false;const chunks=[];let bytes=0,error=false,done=false;const r=new MediaRecorder(v.srcObject,{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:1200000});r.ondataavailable=e=>{if(e.data.size){chunks.push(e.data);bytes+=e.data.size;if(bytes>33554432){error=true;if(r.state==='recording')r.stop();}}};r.onerror=()=>{error=true;};r.onstop=()=>{done=true;};window.__soakRecording={stop:()=>{if(r.state==='recording')r.stop();},async drain(){const all=chunks.splice(0);bytes=0;const result=[];for(const b of all)result.push(await new Promise((a,z)=>{const f=new FileReader();f.onload=()=>a(f.result.split(',')[1]);f.onerror=z;f.readAsDataURL(b);}));return {result,error,done};}};r.start(5000);return true;})()`);
 if(!ok)throw Error('Optional synthetic recording unsupported');viewerRecording=true;
}
async function drainRecording(){
 if(!viewerRecording)return;
 const d=await viewer.eval('window.__soakRecording.drain()');
 for(const s of d.result){const b=Buffer.from(s,'base64');recordBytes+=b.length;if(recordBytes>2*1024*1024*1024)throw Error('Recording disk cap exceeded');await appendFile(recordPath,b);}
 if(d.error)throw Error('Recording error');
 return d.done;
}
async function sample(){
 const m=await getViewer();latest=m;const t=Date.now()-start;const previous=samples.at(-1);
 const advancing=last===null||(m?.rtc?.framesDecoded??m?.video?.time??-1)>(last?.rtc?.framesDecoded??last?.video?.time??-1);
 const healthy=m?.role==='viewer'&&m.rtc?.connection==='connected'&&m.video?.ready>=2&&!m.video?.paused&&m.video?.width>=640&&m.video?.height>=360&&advancing&&m.camera?.recording==='recording'&&Date.now()-m.camera.receivedAt<=20000;
 const fps=m?.rtc?.framesPerSecond??(previous&&last&&Number.isFinite(m?.rtc?.framesDecoded)&&Number.isFinite(last?.rtc?.framesDecoded)?(m.rtc.framesDecoded-last.rtc.framesDecoded)*1000/Math.max(1,t-previous.t):null);
 samples.push({healthy:Boolean(healthy),t,fps,gapMs:previous?t-previous.t:0});last=m;
 await log('viewer',{healthy:Boolean(healthy),metrics:m});
 await drainRecording();
}
async function verifyScore(target){
 await waitFor(async()=>{const v=await getViewer();return v?.score===target.ours+' : '+target.theirs;},10000);
}
async function commit(kind){
 if(kind==='undo'&&!events.length)return;
 const b=await waitFor(async()=>{const m=await getScore();return m.synced&&!m.busy?m:null;},15000);
 if(b.revision!==confirmed)throw Error('Unexpected scorer revision before action');
 const before=expectedScore(events);if(b.ours!==before.ours||b.theirs!==before.theirs)throw Error('Unexpected scorer score before action');
 const ok=await tablet.eval('(()=>{const b=document.getElementById('+JSON.stringify(kind)+');if(b.disabled)return false;b.click();return true;})()');
 if(!ok)throw Error('Scorer button not enabled');
 const afterEvents=kind==='undo'?events.slice(0,-1):[...events,kind],target=expectedScore(afterEvents);
 await waitFor(async()=>{const m=await getScore();if(m.revision>b.revision+1)throw Error('Duplicate revision');return m.synced&&m.revision===b.revision+1&&m.ours===target.ours&&m.theirs===target.theirs;},15000);
 events.splice(0,events.length,...afterEvents);confirmed++;await verifyScore(target);
 await log('confirmed',{action:kind,revision:confirmed,score:target});
}
async function wifiFault(ms){
 const baseline=await getScore();if(!baseline.synced)throw Error('Scorer not ready for fault');
 await log('fault-start',{type:'tablet-wifi',duration:ms,revision:baseline.revision});
 cmd(['shell','svc','wifi','disable']);wifiChanged=true;
 const until=Date.now()+ms;let sawOffline=false,blocked=false;
 try{
   while(Date.now()<until&&!aborted){
     const m=await getScore();if(!m.synced){sawOffline=true;blocked=await tablet.eval('document.getElementById("ace").disabled');}
     await sample();await sleep(Math.min(5000,Math.max(0,until-Date.now())));
   }
 }finally{cmd(['shell','svc','wifi','enable']);wifiChanged=false;}
 if(!sawOffline||!blocked)throw Error('Tablet offline state was not observed');
 const resumed=await waitFor(async()=>{const m=await getScore();return m.synced&&!m.busy?m:null;},45000);
 if(resumed.revision!==baseline.revision||resumed.ours!==baseline.ours||resumed.theirs!==baseline.theirs)throw Error('Score changed during network outage');
 await verifyScore(expectedScore(events));passedFaults++;await log('fault-recovered',{type:'tablet-wifi',revision:resumed.revision});
}
try{
 const deployed=await fetch(new URL('candidate.json',base),{cache:'no-store',redirect:'error'}).then(r=>{if(!r.ok)throw Error('Candidate manifest unavailable');return r.json();});
 if(deployed.commit!==candidate||deployed.mode!=='private-soak')throw Error('Wrong deployed candidate manifest');
 if(cmd(['get-state'])!=='device')throw Error('ADB device not authorized');
 if(cmd(['shell','settings','get','global','wifi_on'])!=='1')throw Error('Tablet Wi-Fi must initially be on');
 stayOriginal=cmd(['shell','settings','get','global','stay_on_while_plugged_in']);
 if(!/^\d+$/.test(stayOriginal))throw Error('Cannot safely restore original wake setting');
 cmd(['shell','settings','put','global','stay_on_while_plugged_in','2']);
 cmd(['shell','am','start','-a','android.intent.action.VIEW','-d',scorerUrl,'-p','com.android.chrome']);
 forward=cmd(['forward','tcp:0','localabstract:chrome_devtools_remote']);if(!/^\d+$/.test(forward))throw Error('ADB forwarding failed');
 tablet=await cdp(Number(forward),scorerUrl);
 proc=spawn(chrome,['--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows',viewerUrl],{stdio:'ignore',windowsHide:false});
 const port=await waitFor(async()=>{try{return Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);}catch{return null;}});
 viewer=await cdp(port,viewerUrl);
 console.log('Tablet and desktop viewer prepared. Start the iPhone camera on the trusted lab page now.');
 await setup(tablet,'connect',scorerToken);
 // Viewer connection is started when the camera-created room is visible from the tablet.
 await waitFor(async()=>{const m=await getScore();return m.synced&&!m.busy&&m.revision===0;},180000);
 await setup(viewer,'viewer',viewerToken);
 await waitFor(async()=>{const m=await getViewer();return m.rtc?.connection==='connected'&&m.video?.ready>=2&&m.camera?.recording==='recording';},60000);
 await startRecording();
 start=Date.now();await log('start',{minutes:plan.minutes,candidate:env.BROADCAST_CANDIDATE_SHA||null,recording:viewerRecording});console.log('Soak started; results are saved locally.');
 let nextSample=0,nextDevice=0;
 for(const action of [...plan.actions,{at:plan.duration,type:'end'}]){
   while(!aborted&&Date.now()-start<action.at){
     const t=Date.now()-start;
     if(t>=nextSample){await sample();nextSample=t+5000;}
     if(t>=nextDevice){
       const battery=cmd(['shell','dumpsys','battery']).split(/\r?\n/).filter(l=>/^\s*(level|temperature|status):/.test(l)).join(';');
       const memory=cmd(['shell','dumpsys','meminfo','com.android.chrome']).split(/\r?\n/).filter(l=>/^\s*TOTAL\s|TOTAL PSS:/.test(l)).slice(0,2).join(';');
       await log('tablet-resources',{battery,memory});nextDevice=t+60000;
     }
     await sleep(Math.min(500,Math.max(0,action.at-(Date.now()-start))));
   }
   if(aborted)throw Error('Interrupted');
   if(action.type==='end')break;
   try{if(action.type==='wifi')await wifiFault(action.duration);else await commit(action.kind);}catch(e){failures.push(e.message);await log('failure',{message:e.message,action:action.type});throw e;}
 }
 await sample();await snapshot('final-viewer');
}catch(e){failures.push(e.message);await log('fatal',{message:e.message});}
finally{
 const durationMs=start===null?0:Date.now()-start;
 const result=evaluateSoak({durationMs,targetMs:plan.duration,samples,events:confirmed,failures,passedFaults,final:latest});
 if(viewerRecording){try{await viewer.eval('window.__soakRecording.stop()');await waitFor(async()=>await drainRecording(),15000,500);}catch{result.pass=false;result.errors.push('Recording did not finalize');}}
 if(result.pass){
   try{
     await viewer.eval('document.getElementById("stop").click()');
     await waitFor(async()=>{const m=await getScore();return !m.connected&&!m.synced;},45000);
     await log('viewer-disconnect',{verified:true});
   }catch{result.pass=false;result.errors.push('Viewer disconnect did not safely close camera session');}
 }
 if(viewerRecording&&recordPath){
   try{
     const ffprobe=env.FFPROBE_EXE||'ffprobe';
     const probe=spawnSync(ffprobe,['-v','error','-select_streams','v:0','-show_entries','packet=pts_time','-of','csv=p=0',recordPath],{encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024,windowsHide:true});
     if(probe.status!==0)throw Error('ffprobe unavailable or unreadable recording');
     const pts=probe.stdout.split(/\r?\n/).map(x=>Number(x.trim())).filter((x,i)=>Number.isFinite(x)&&i<1000000);
     if(pts.length<2||Math.max(...pts.slice(-100))-Math.min(...pts.slice(0,100))<plan.duration/1000*.98)throw Error('Recorded video duration below 98% of target');
     await log('recording-probe',{packets:pts.length,lastPts:Math.max(...pts.slice(-100)),bytes:recordBytes});
   }catch(e){result.pass=false;result.errors.push('Recording verification: '+e.message);}
 }
 if(wifiChanged)try{cmd(['shell','svc','wifi','enable']);}catch{result.pass=false;result.errors.push('Wi-Fi restoration failed');}
 if(stayOriginal!==undefined&&/^\d+$/.test(stayOriginal))try{cmd(['shell','settings','put','global','stay_on_while_plugged_in',stayOriginal]);}catch{result.pass=false;result.errors.push('Wake setting restoration failed');}
 try{await tablet?.eval('document.getElementById("disconnect").click()');}catch{}
 try{await viewer?.eval('document.getElementById("stop").click()');}catch{}
 tablet?.close();viewer?.close();if(forward)try{cmd(['forward','--remove','tcp:'+forward]);}catch{}
 proc?.kill();await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});
 await writeFile(join(out,'summary.json'),JSON.stringify({...result,durationMs,targetMs:plan.duration,confirmed,passedFaults,recordBytes,candidate:env.BROADCAST_CANDIDATE_SHA||null,final:latest},null,2));
 console.log(result.pass?'LAB PASS (not production approval)':'LAB FAIL; inspect local report');
 process.exitCode=result.pass?0:1;
}
