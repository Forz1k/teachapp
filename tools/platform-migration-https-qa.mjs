/* Ephemeral synthetic QA only. No account credentials, data, DNS or deploy. */
import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';

const pathRoot='/v1/workspaces/tid-migrate/';
const span=180_000,maxBytes=128*1024;
const tokenHeader='x-teachapp-qa-guard';
const denial=(code,proof)=>JSON.stringify({code,proof});
const routes={
 GET:/^(?:account-sync\/(?:key|snapshot|v2\/(?:status|key|head|backups|backup\/[a-f0-9]{32}|watch\/0)))$/,
 POST:/^(?:identity\/(?:setup|device)|account-sync\/v2\/(?:migrate|rollback))$/,
 PUT:/^account-sync\/(?:snapshot|v2\/append)$/
};
const permitted=(method,path)=>typeof path==='string'&&path.startsWith(pathRoot)&&Object.hasOwn(routes,method)&&routes[method].test(path.slice(pathRoot.length));

export async function createMigrationQaGate(dispatch,{milliseconds=span}={}){
 const secret=randomBytes(32).toString('hex'),expected=Buffer.from(secret),proof=randomBytes(16).toString('hex');
 let closed=false,active=0,accepted=0;
 const until=Date.now()+milliseconds;
 const headers={'cache-control':'private, no-store','x-robots-tag':'noindex, nofollow'};
 const server=createServer({requestTimeout:12000,headersTimeout:8000,maxHeaderSize:16000},async(req,res)=>{
  const reply=(status,body='')=>{res.writeHead(status,{...headers,'content-type':'application/json'});res.end(body);};
  if(closed||Date.now()>=until)return reply(503);
  const given=req.headers[tokenHeader];
  if(typeof given!=='string'||!/^[a-f0-9]{64}$/.test(given)||!timingSafeEqual(expected,Buffer.from(given)))return reply(401,denial('unauthorized',proof));
  if(!permitted(req.method,req.url))return reply(404,denial('outside-fixture',proof));
  if(active>=2||accepted>=48)return reply(429);
  active++;accepted++;
  try{
   const frames=[];let total=0;
   for await(const part of req){total+=part.length;if(total>maxBytes){reply(413);return;}frames.push(part);}
   if(closed||Date.now()>=until)return reply(503);
   const answer=await dispatch(req.url,{
    method:req.method,
    headers:{Authorization:typeof req.headers.authorization==='string'?req.headers.authorization:'',...(total?{'Content-Type':'application/json'}:{})},
    ...(total?{body:Buffer.concat(frames)}:{})
   });
   const body=await answer.text();
   if(Buffer.byteLength(body)>maxBytes)return reply(502);
   reply(answer.status,body);
  }catch{if(!res.headersSent)reply(502);}
  finally{active--;}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port;
 const close=()=>{if(!closed){closed=true;clearTimeout(timer);server.closeAllConnections();server.close();}};
 const timer=setTimeout(close,milliseconds);timer.unref();
 return {base,secret,proof,close};
}

export async function startMigrationQaHttps(executable,dispatch){
 const gate=await createMigrationQaGate(dispatch);
 let egress,log='',httpsOrigin=null,dead=false,registered=false,providerError=false,lastStatus=null,lastFailure=null,originProofSeen=false;
 const close=()=>{gate.close();egress?.kill('SIGTERM');};
 try{
  egress=spawn(executable,['tunnel','--url',gate.base,'--no-autoupdate'],{stdio:['ignore','pipe','pipe']});
  egress.once('error',()=>{dead=true;});egress.once('exit',()=>{dead=true;});
  for(const s of [egress.stdout,egress.stderr])s.on('data',data=>{
   log=(log+data.toString()).slice(-8192);
   registered ||= /Registered tunnel connection/i.test(log);
   providerError ||= /ERR |failed to|timeout|refused/i.test(log);
   httpsOrigin??=log.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/)?.[0]??null;
  });
  const raw=(url,init={})=>fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(8000)});
  const until=Date.now()+60000;
  let ready=false;
  while(Date.now()<until&&!dead){
   if(httpsOrigin){
    try{
     const r=await raw(httpsOrigin+pathRoot+'account-sync/v2/status');
     lastStatus=r.status;
     if(r.status===401){
      originProofSeen=(await r.text())===denial('unauthorized',gate.proof);
      ready=originProofSeen;
     }else await r.body?.cancel();
     if(ready)break;
    }catch(e){lastFailure=e.name==='TimeoutError'?'timeout':'network';}
   }
   await sleep(350);
  }
  if(!ready)throw Error('Closed external HTTPS test endpoint did not become reachable: '+JSON.stringify({assigned:!!httpsOrigin,registered,providerError,processExited:dead,lastStatus,lastFailure,originProofSeen}));
  const fetchQa=(path,{headers,...init})=>raw(httpsOrigin+path,{...init,headers:{
   ...(headers?.Authorization?{Authorization:headers.Authorization}:{}),
   ...(headers?.['Content-Type']?{'Content-Type':headers['Content-Type']}:{}),
   [tokenHeader]:gate.secret
  }});
  const denied=await fetchQa('/v1/workspaces/foreign/account-sync/v2/status',{method:'GET'});
  if(denied.status!==404||await denied.text()!==denial('outside-fixture',gate.proof))throw Error('Unexpected response outside the synthetic workspace');
  console.log('External HTTPS verified: anonymous 401, foreign workspace 404.');
  return {fetch:fetchQa,close};
 }catch(e){close();throw e;}
}
