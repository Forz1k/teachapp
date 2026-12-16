/* Foreground sync; never runs from service worker or while another updated tab is active. */
import {syncAreas,relayClient,syncPersonalArea} from './sync.js';
import {readSyncIdentity,identityCredentials,identityAreas} from './device-trust.js';
let last={phase:'idle',areas:[],at:null},activeSession=null;
export const withSyncSession=task=>activeSession?activeSession.exclusive(task):task();
export const autoSyncStatus=()=>({...last,areas:last.areas.map(x=>({...x}))});
// Bound individual network waits, not the database transaction or the lock lease.
// Even a transport that ignores abort cannot feed a late response to the exchange.
export function abortableSyncRequest(signal,task){
 if(!signal)return Promise.resolve().then(task);
 if(signal.aborted)return Promise.reject(signal.reason);
 return new Promise((resolve,reject)=>{
  const abort=()=>reject(signal.reason);
  signal.addEventListener('abort',abort,{once:true});
  Promise.resolve().then(()=>{
   if(signal.aborted)throw signal.reason;
   return task();
  }).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
 });
}
export function syncAttemptRuntime(runtime,signal){
 return {...runtime,request:(path,method,body)=>abortableSyncRequest(signal,()=>runtime.request(path,method,body,{signal}))};
}

export async function runPersonalSync({getCode=readSyncIdentity,online=()=>globalThis.navigator?.onLine!==false,clientFactory=relayClient,runArea=syncPersonalArea,initialize=false,permitted=()=>true,signal}={}){
 // Do not replace an active attempt with a concurrent offline/disconnected request.
 if(last.phase==='running')return autoSyncStatus();
 const code=getCode();
 if(!code){last={phase:'off',areas:[],at:null};return autoSyncStatus();}
 if(!online()){last={phase:'offline',areas:[],at:null};return autoSyncStatus();}
 if(signal?.aborted||!permitted()){last={phase:'interrupted',areas:[],at:null};return autoSyncStatus();}
 let scopes;
 try{scopes=identityAreas(code);}catch{last={phase:'interrupted',areas:[],at:null};return autoSyncStatus();}
 last={phase:'running',areas:[],at:null};
 const areas=[];let stopped=false;
 const stillAllowed=()=>{if(!stopped)stopped=signal?.aborted||getCode()!==code||!online()||!permitted();return !stopped;};
 for(const area of scopes){
  if(!stillAllowed()){areas.push({area,status:'paused'});continue;}
  try{
   const credentials=await identityCredentials(code,area);
   if(!stillAllowed()){areas.push({area,status:'paused'});continue;}
   const base=clientFactory(credentials.endpoint,area,credentials.token,{timeoutMs:7000,...(signal?{signal}:{}),...(credentials.protocolVersion===2?{protocolVersion:2}:{})});
   const client=signal?{...base,get:()=>abortableSyncRequest(signal,()=>base.get()),
    put:(...args)=>abortableSyncRequest(signal,()=>base.put(...args))}:base;
   const result=await runArea({...credentials,client,initialize,stillAllowed});
   areas.push(result.status==='synced'?{...result,successfulAt:new Date().toISOString()}:result);
  }catch(error){const allowed=stillAllowed();areas.push({area,status:allowed?'error':'paused',...(allowed&&error?.retryable===true?{retryable:true}:{}),...(error?.remoteMayHaveCommitted?{reason:'remote-unconfirmed'}:allowed&&error?.code==='packet-too-large'?{reason:'packet-too-large'}:allowed&&error?.code==='migration-binding'?{reason:'migration-binding'}:allowed&&error?.code==='delta-version-barrier'?{reason:'delta-version-barrier'}:allowed&&error?.code==='newer-backup-format'?{reason:'newer-backup-format'}:{})});}
 }
 last={phase:stillAllowed()?'finished':'interrupted',areas,at:new Date().toISOString()};
 return autoSyncStatus();
}
// At most two expedited attempts per transient outage; normal foreground polling
// remains responsible for longer outages. Always obtain a fresh revision on retry.
export function syncRetryDelay(report,attempt=0){
 if(report?.phase!=='finished'||!report.areas?.some(x=>x.status==='error'&&x.retryable===true)||!Number.isInteger(attempt)||attempt<0)return null;
 return [5000,15000][attempt]??null;
}
// Debounce a real local commit. One bounded timer; offline, hidden or busy
// clients fall back to the existing reconnect/foreground interval.
export function createCommitSyncTrigger({run,scope,allowed,now=()=>performance.now(),set=setTimeout,clear=clearTimeout}){
 let timer=null,first=null,lastStarted=-Infinity,owner=null,generation=0,dirty=false;
 function reset(){if(timer!==null)clear(timer);timer=null;first=null;lastStarted=-Infinity;owner=null;generation++;dirty=false;}
 function note(){
  const current=scope();if(!current)return;
  if(current!==owner){reset();owner=current;}
  dirty=true;const version=++generation,t=now();first??=t;
  if(timer!==null)clear(timer);
  timer=set(()=>{
   if(version!==generation)return;
   timer=null;first=null;
   if(scope()!==current||!allowed())return;
   lastStarted=now();
   void (async()=>run())().catch(()=>{}); // The next foreground tick remains available.
  },Math.max(0,lastStarted+8000-t,Math.min(1200,first+4000-t)));
 }
 return {note,reset,version:()=>generation,isDirty:()=>dirty,
  settle(version){if(version!==generation)return;if(timer!==null)clear(timer);timer=null;first=null;dirty=false;}};
}
// All updated tabs hold shared session locks before loading the database.
// To sync, temporarily release this tab's shared lock and acquire an exclusive lock.
// Browsers without Web Locks retain explicit manual synchronization.
export async function openSyncSession(locks=globalThis.navigator?.locks,scope='teachapp-db-v1'){
 if(!locks?.request)return null;
 let release,held,working=false;
 const acquire=()=>new Promise((resolve,reject)=>{
  held=locks.request(scope,{mode:'shared'},()=>new Promise(done=>{release=done;resolve();}));
  held.catch(reject);
 });
 await acquire();
 const session={async exclusive(task){
  if(working)return null;
  working=true;
  try{
   release();
   await held; // Wait until the browser has actually released this tab's shared lock.
   return await locks.request(scope,{mode:'exclusive',ifAvailable:true},lock=>lock?task():null);
  }finally{
   try{await acquire();}finally{working=false;}
  }
 }};
 activeSession=session;return session;
}
