/* Private, loopback-only run of the real static app. No production credentials. */
import {createServer} from 'node:http';
import {readFile,lstat,realpath} from 'node:fs/promises';
import {extname,join,resolve,sep} from 'node:path';
import {withRehearsal} from './harness.mjs';
import {makeRehearsal,rehearsalMedia} from './fixtures.mjs';
import {detailEvent} from '../../js/match-protocol.js';
import {primaryPortal,rehearsalProjection} from '../../js/public-portal.js';
import {COURT_CANDIDATE} from '../../js/public-court-data.js';

const root=await realpath(resolve(process.argv[2]??''));
if(!process.argv[2]||!(await lstat(join(root,'.nojekyll'))).isFile())throw Error('Use a clean static release directory');
const port=Number(process.argv[3]??8098);
if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid port');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const csp="default-src 'self'; connect-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; worker-src 'self' blob:; frame-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'";
const client=`
 globalThis.__teachappRehearsal=Object.freeze({...globalThis.__teachappRehearsal, club:true,releaseFxV7:true});
 const choice=new URL(location.href).searchParams.get('lab-view')||sessionStorage.getItem('volley-lab-view')||'upcoming';
 sessionStorage.setItem('volley-lab-view',choice);
 globalThis.turnstile={render(_target,opts){queueMicrotask(()=>opts.callback('volley-lab-token'));return 'lab';},remove(){}};
 const NativeStream=globalThis.EventSource, localFetch=globalThis.fetch.bind(globalThis);
 function labURL(value){
  const u=new URL(value instanceof Request?value.url:value,location.href);
  if(u.origin===location.origin)return u.href;
  return '/__volley_lab/mock?origin='+encodeURIComponent(u.hostname)+'&path='+encodeURIComponent(u.pathname)+'&scenario='+encodeURIComponent(choice);
 }
 globalThis.EventSource=class extends NativeStream{constructor(url,opts){super(labURL(url),opts);}};
 globalThis.fetch=(value,init)=>localFetch(labURL(value),init);
`;
function snapshot(scenario){
 const now=Date.now(),id='match_1900000000000';
 let d=makeRehearsal({short:true,id:'demo',now:new Date(now-300000),ourSide:'left',bestOf:3});
 for(const type of ['ace','kill','block'])d=detailEvent(d,{type:'rally',side:'ours',kind:type,player:type==='block'?'test-a-2':'test-a-1'});
 const live={...rehearsalProjection(d,now,{courtCapability:COURT_CANDIDATE}).match,id,opponent:'Команда стенда'};
 const final={...live,id:'match_1899999999999',status:'finished',sets:[{ours:25,theirs:18},{ours:25,theirs:21},{ours:25,theirs:16}],setsWon:{ours:3,theirs:0},score:{ours:25,theirs:16},serve:null,spotlight:{kind:'mvp',side:'ours',number:1}};
 const fixture={id:'lab_fixture',opponent:'Команда стенда',startAt:now+3600000,competition:'Закрытый тест'};
 return {schema:1,team:'Гимназия №26',updatedAt:now,schedule:[fixture],archive:scenario==='upcoming'?[]:[final],
   match:scenario==='live'?live:scenario==='final'?final:null};
}
const publications=new Map(), listeners=new Map(), votes=new Map(), predictions=new Map();
const profileId='volley_lab_player_01', stubProfile={number:1,name:'Спортсменка стенда',position:'outside',profile:profileId,stats:{points:7,aces:2}};
async function payload(req){
 let bytes=0,body='';for await(const chunk of req){bytes+=chunk.length;if(bytes>200000)throw Error('Payload too large');body+=chunk;}
 return JSON.parse(body);
}
async function localApi(req,res,path,scenario){
 if(path==='/api/player-publication/capability')return json(res,{schema:1,matchIdentity:0});
 if(path==='/api/player-publication/roster')return json(res,{players:[stubProfile,{number:2}]});
 if(path==='/api/player-publication/profile/'+profileId)return json(res,{...stubProfile,history:[{date:'2026-12-01',opponent:'Команда стенда',score:'3:0',stats:stubProfile.stats,mvp:true}]});
 if(path==='/api/predictions/lab_fixture'){
  const device=req.headers['x-prediction-device'];
  if(req.method==='POST'){
   const x=await payload(req);if(!['ours','theirs'].includes(x?.choice)||x.token!=='volley-lab-token'||!/^[a-f0-9]{64}$/.test(device))return json(res,null,400);
   if(predictions.size<64||predictions.has(device))predictions.set(device,x.choice);
  }
  const counts=['ours','theirs'].map(side=>[...predictions.values()].filter(x=>x===side).length);
  return json(res,{counts,total:counts[0]+counts[1],open:true,closesAt:Date.now()+3600000,selected:predictions.get(device)??null,siteKey:'loopback'});
 }
 const audience=/^\/api\/fan-live\/audience\/(match_\d+)(?:\/(heartbeat|reaction))?$/.exec(path);
 if(audience){
  const [,matchId,action]=audience;let choice=null;
  const phase=scenario==='final'?'finished':'live';
  if(action&&req.method==='POST'){
   const x=await payload(req);if(!/^[a-f0-9]{32}$/.test(x?.token)||phase==='finished')return json(res,null,400);
   if(action==='reaction'&&['cheer','fire','heart'].includes(x.choice)&&(votes.size<64||votes.has(x.token)))votes.set(x.token,x.choice);
   choice=votes.get(x.token)??null;
  }
  const counts=Object.fromEntries(['cheer','fire','heart'].map(side=>[side,[...votes.values()].filter(x=>x===side).length]));
  return json(res,{matchId,phase,online:phase==='live'?1:0,average:1,peak:1,counts,asOf:Date.now(),observedMs:60000,choice});
 }
 return json(res,null,404);
}
const json=(res,x,code=200,extra={})=>{res.writeHead(code,{'Content-Type':'application/json',...extra});res.end(JSON.stringify(x));};
const mainPath='/publicTeams/'+primaryPortal.owner+'/'+primaryPortal.slug+'.json';
function findData(path,scenario){
 if(path===mainPath)return snapshot(scenario);
 if(path.startsWith('/publicMedia/')){const {match}=snapshot('live');return rehearsalMedia('test-lab','Гимназия №26',match);}
 return publications.get(path)??null;
}
const isTestPath=path=>path.startsWith(mainPath.slice(0,-5)+'-rehearsal-test-')&&/^[\w/-]+\.json$/.test(path)&&path.length<240;
async function mock(req,res,q){
 const host=q.get('origin')??'', path=q.get('path')??'',scenario=q.get('scenario')??'upcoming';
 if(host!==new URL(primaryPortal.origin).hostname){
  // Optional backend calls stay entirely inside the bench. No upstream proxy.
  return host==='live.myteachapp.ru'?localApi(req,res,path,scenario):json(res,null,404);
 }
 if(['GET','HEAD'].includes(req.method)){
  if((req.headers.accept??'').includes('text/event-stream')){
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});
   const put=data=>res.write('event: put\ndata: '+JSON.stringify({path:'/',data})+'\n\n');
   put(findData(path,scenario));const list=listeners.get(path)??new Set();list.add(put);listeners.set(path,list);
   const ping=setInterval(()=>res.write(': lab\n\n'),12000);
   res.on('close',()=>{clearInterval(ping);list.delete(put);if(!list.size)listeners.delete(path);});
   return;
  }
  return json(res,findData(path,scenario),200,{ETag:'"loopback"'});
 }
 if(req.method!=='PUT'||!isTestPath(path))return json(res,null,403);
 const value=await payload(req);
 if(value!==null&&(value?.team!=='ТЕСТ · Синие'||value?.match?.opponent!=='ТЕСТ · Красные'))return json(res,null,400);
 if(value===null)publications.delete(path);else{if(publications.size>=64&&!publications.has(path))return json(res,null,429);publications.set(path,value);}
 for(const put of listeners.get(path)??[])put(value);
 json(res,value);
}
const server=createServer(async(req,res)=>{
 res.setHeader('Content-Security-Policy',csp);res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');
 const host='127.0.0.1:'+server.address().port;
 if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)return json(res,null,403);
 try{
  const u=new URL(req.url,'http://'+host);
  if(u.pathname.startsWith('/api/'))return await localApi(req,res,u.pathname,u.searchParams.get('scenario'));
  if(u.pathname==='/__volley_lab/mock')return await mock(req,res,u.searchParams);
  if(!['GET','HEAD'].includes(req.method))return json(res,null,405);
  // The exact published static package with normal video capabilities.
  if(u.pathname.startsWith('/icons/volley26-fx-v7/')){
   const file=resolve(root,'.'+u.pathname);
   const mime={'.mp4':'video/mp4','.v26':'application/octet-stream','.png':'image/png','.woff':'font/woff'};
   const type=mime[extname(file)];
   if(!file.startsWith(resolve(root,'icons/volley26-fx-v7')+sep)||!type||file!==await realpath(file))return json(res,null,404);
   if(type==='video/mp4'&&req.method==='GET'&&process.env.VOLLEY_V7_REQUIRE_JPEG==='1'){
    res.writeHead(415);res.end();return;
   }
   const bytes=await readFile(file),headers={'Content-Type':type};
   if(extname(file)==='.mp4'){
    headers['Accept-Ranges']='bytes';
    if(req.headers.range){
     const m=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
     const start=m?Number(m[1]):-1,end=m?Math.min(m[2]?Number(m[2]):bytes.length-1,bytes.length-1):-1;
     if(!Number.isSafeInteger(start)||start<0||start>=bytes.length||end<start){res.writeHead(416,{...headers,'Content-Range':'bytes */'+bytes.length});res.end();return;}
     res.writeHead(206,{...headers,'Content-Range':`bytes ${start}-${end}/${bytes.length}`,'Content-Length':end-start+1});res.end(req.method==='HEAD'?null:bytes.subarray(start,end+1));return;
    }
   }
   res.writeHead(200,{...headers,'Content-Length':bytes.length});res.end(req.method==='HEAD'?null:bytes);return;
  }
  const rel=decodeURIComponent(u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname);
  const file=resolve(root,'.'+rel);
  if(!file.startsWith(root+sep)||!mime[extname(file)]||file!==await realpath(file))return json(res,null,404);
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]});res.end(req.method==='HEAD'?null:withRehearsal(file,bytes,client));
 }catch{if(!res.headersSent)json(res,null,404);else res.end();}
});
server.listen(port,'127.0.0.1',()=>console.log('Closed Volley26 LAB: http://127.0.0.1:'+server.address().port+'/live/?lab-view=live'));
