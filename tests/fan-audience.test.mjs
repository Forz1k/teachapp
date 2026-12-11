import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{FanAudience} from '../server/fan-audience.mjs';
import {portalAddress,primaryPortal} from '../js/public-portal.js';
import {audienceOrigin,audiencePath,createAudienceClient,checkedAudience} from '../js/public-audience.js';

const SOURCE='https://audience-candidate-default-rtdb.europe-west1.firebasedatabase.app/publicTeams/coach/team.json';
const V='https://view.example.org';
const H='https://live.myteachapp.ru';
const primaryAudienceSource=portalAddress(primaryPortal.origin,primaryPortal.owner,primaryPortal.slug);
const now=Date.UTC(2026,11,11,8),ID='volley_1',A='a'.repeat(32),B='b'.repeat(32),C='c'.repeat(32);
const clone=value=>value===undefined?undefined:structuredClone(value);
function storage(){
 const data=new Map();let alarm=null;
 function restore(entries){data.clear();for(const [k,v] of entries)data.set(k,v);}
 return {data,kv:{get:k=>clone(data.get(k)),put:(k,v)=>data.set(k,clone(v)),delete:k=>data.delete(k)},
  transactionSync(fn){const previous=clone([...data]);try{return fn();}catch(e){restore(previous);throw e;}},
  async getAlarm(){return alarm;},async setAlarm(n){alarm=n;}};
}
function snapshot(at,status='live',id=ID){
 return {schema:1,team:'Тест',updatedAt:at,schedule:[],archive:[],match:{id,opponent:'Команда теста',startedAt:now-600, status,set:1,
  sets:status==='finished'?[{ours:25,theirs:12}]:[],setsWon:{ours:status==='finished'?1:0,theirs:0},score:{ours:25,theirs:12},serve:'ours'}};
}
function fixture(){
 let time=now,snap=snapshot(now),reads=0,limit=true,allowSource=true;
 const s=storage(),env={AUDIENCE_MODE:'candidate',AUDIENCE_SOURCE_URL:SOURCE,AUDIENCE_ORIGINS:V,
  EDGE_LIMIT:{limit:async()=>({success:limit})}};
 let object;function reboot(){object=new FanAudience({storage:s},env,async(url,init)=>{
  assert.equal(url,env.AUDIENCE_SOURCE_URL);assert.equal(init.method,'GET');assert.equal(init.redirect,'manual');reads++;
  return allowSource?Response.json(snap):new Response('no source',{status:503});
 },()=>time);}
 const calls=[];
 env.AUDIENCE={idFromName(x){assert.equal(x,'configured-team-v1');return x;},get(){return {fetch(url,init){
  calls.push([String(url),structuredClone(init)]);return object.fetch(new Request(url,init));
 }};}};
 const fetcher=(url,init)=>{const h=new Headers(init?.headers);h.set('Origin',V);return worker.fetch(new Request(url,{...init,headers:h}),env);};
 const req=(id=ID,action='',body,origin=V)=>worker.fetch(new Request(V+audiencePath+id+(action?'/'+action:''),{method:action?'POST':'GET',headers:{Origin:origin,...(action?{'Content-Type':'application/json'}:{})},...(action?{body:JSON.stringify(body)}:{})}),env);
 const timeAt=(n,s=snapshot(n))=>{time=n;snap=s;};
 reboot();return {s,env,req,fetcher,calls,timeAt,reboot,alarm:()=>object.alarm(),reads:()=>reads,limit:v=>{limit=v;},allowSource:v=>{allowSource=v;}};
}
test('count separate browser profiles, expire idle leases and time-weight average rather than averaging samples',async()=>{
 const x=fixture();let state=await (await x.req(ID,'heartbeat',{token:A})).json();
 assert.equal(state.online,1);assert.equal(state.average,1);assert.equal(state.peak,1);
 x.timeAt(now+20_000);state=await (await x.req(ID,'heartbeat',{token:A})).json();assert.equal(state.online,1);
 state=await (await x.req(ID,'heartbeat',{token:B})).json();assert.equal(state.online,2);assert.equal(state.peak,2);
 x.timeAt(now+40_000);state=await (await x.req()).json();
 assert.deepEqual([state.online,state.average,state.peak,state.observedMs],[2,1.5,2,40_000]);assert.equal(state.choice,null);
 x.reboot();x.timeAt(now+120_000);state=await (await x.req()).json();
 assert.deepEqual([state.online,state.average,state.peak],[0,1.5,2]);
 assert.ok(x.reads()<=4,'short source cache coalesces shared requests');
});
test('all browsers see the same reaction totals; a repeated key cannot increase them',async()=>{
 const x=fixture();
 for(const [token,choice] of [[A,'cheer'],[A,'cheer'],[B,'heart'],[A,'fire'],[C,'fire']]){
  const r=await x.req(ID,'reaction',{token,choice});assert.equal(r.status,200);assert.equal((await r.json()).choice,choice);
 }
 const state=await (await x.req()).json();
 assert.deepEqual(state.counts,{cheer:0,fire:2,heart:1});assert.equal(state.online,0,'reacting is not a heartbeat');
 assert.ok(!JSON.stringify([...x.s.data.values()]).includes(A));
 assert.ok(!JSON.stringify([...x.s.data.values()]).includes('Команда теста'));
 assert.equal(x.calls.length,6);
});
test('freeze verified final stats, purge browser identifiers and redact withdrawn match',async()=>{
 const x=fixture();
 await x.req(ID,'heartbeat',{token:A});await x.req(ID,'reaction',{token:A,choice:'fire'});
 x.timeAt(now+30_000,snapshot(now+30_000,'finished'));
 const state=await (await x.req()).json();
 assert.deepEqual([state.phase,state.online,state.average,state.peak,state.observedMs,state.counts.fire],['finished',0,1,1,30_000,1]);
 assert.equal(x.s.data.has('audience:active'),false);
 assert.equal((await x.req(ID,'reaction',{token:C,choice:'cheer'})).status,409);
 x.reboot();x.timeAt(now+90_001,{...snapshot(now+90_001,'live','next'),archive:[{...snapshot(now+30_000,'finished').match}]});
 assert.equal((await (await x.req()).json()).peak,1,'confirmed archive retains the aggregate after the active match changed');
 x.reboot();x.timeAt(now+130_000,snapshot(now+130_000,'live','next'));
 assert.equal((await x.req()).status,404);
 x.timeAt(now+30*86400000+31_000,snapshot(now+30*86400000+31_000,'live','next'));
 await x.alarm();assert.deepEqual(x.s.data.get('audience:archive'),[]);
});
test('reject unrelated, stale, unavailable or regressed publication and unknown reaction',async()=>{
 const x=fixture();
 assert.equal((await x.req('other','heartbeat',{token:A})).status,404);
 assert.equal(x.s.data.has('audience:active'),false);
 assert.equal((await x.req(ID,'reaction',{token:A,choice:'alien'})).status,400);
 x.timeAt(now+100_000,snapshot(now));assert.equal((await x.req(ID,'heartbeat',{token:A})).status,503);
 x.timeAt(now+150_000,snapshot(now+150_000));assert.equal((await x.req()).status,200);
 x.timeAt(now+170_000,snapshot(now+130_000));assert.equal((await x.req()).status,503);
 x.allowSource(false);x.timeAt(now+200_000);assert.equal((await x.req()).status,503);
});
test('check host/method/origins, bound JSON and never forward an address or client headers to durable storage',async()=>{
 const x=fixture();
 assert.equal((await x.req(ID,'heartbeat',{token:A},'https://unknown.example.org')).status,403);
 assert.equal((await x.req(ID,'heartbeat',{token:A,padding:'x'.repeat(512)})).status,413);
 x.limit(false);assert.equal((await x.req()).status,429);x.limit(true);
 x.env.AUDIENCE_MODE='live';x.env.AUDIENCE_SOURCE_URL=primaryAudienceSource;x.env.AUDIENCE_ORIGINS=H+',https://app.myteachapp.ru,https://forz1k.github.io';
 const liveReq=(host,headers)=>worker.fetch(new Request(host+audiencePath+ID,{headers}),x.env);
 assert.equal((await liveReq(V,{Origin:H})).status,403);
 assert.equal((await liveReq(H,{Origin:'https://unknown.example.org'})).status,403);
 const same=await liveReq(H,{'Sec-Fetch-Site':'same-origin','CF-Connecting-IP':'203.0.113.8',Cookie:'unrelated=secret'});
 assert.equal(same.status,200);assert.equal(same.headers.get('Access-Control-Allow-Origin'),H);
 const cross=await liveReq(H,{Origin:'https://app.myteachapp.ru'});
 assert.equal(cross.status,200);assert.equal(cross.headers.get('Access-Control-Allow-Origin'),'https://app.myteachapp.ru');
 const github=await liveReq(H,{Origin:'https://forz1k.github.io'});
 assert.equal(github.status,200);assert.equal(github.headers.get('Access-Control-Allow-Origin'),'https://forz1k.github.io');
 const rejected=await worker.fetch(new Request(H+audiencePath+ID+'/heartbeat',{method:'POST',headers:{Origin:'https://forz1k.github.io','Content-Type':'application/json'},body:JSON.stringify({token:'a'.repeat(32)})}),x.env);
 assert.equal(rejected.status,403);

 assert.doesNotMatch(JSON.stringify(x.calls),/203\.0\.113\.8|unrelated|Authorization|Cookie/i);
 x.env.AUDIENCE_MODE='off';assert.equal((await liveReq(H,{Origin:H})).status,404);
});
test('two client audiences have shared totals, tabs reuse browser identity and corrupt responses fail closed',async()=>{
 const x=fixture();
 const store=()=>{const map=new Map();return {setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k)??null,removeItem:k=>map.delete(k)};};
 const together=store(),a=createAudienceClient({origin:V,storage:together,fetcher:x.fetcher});
 const tab=createAudienceClient({origin:V,storage:together,fetcher:x.fetcher});
 const b=createAudienceClient({origin:V,storage:store(),fetcher:x.fetcher});
 assert.equal((await a.heartbeat(ID)).online,1);
 assert.equal((await tab.heartbeat(ID)).online,1);
 assert.equal((await b.heartbeat(ID)).online,2);
 await a.react(ID,'heart');await b.react(ID,'cheer');
 assert.deepEqual((await b.get(ID)).counts,{cheer:1,fire:0,heart:1});
 assert.deepEqual((await tab.heartbeat(ID)).choice,'heart');
 assert.throws(()=>checkedAudience({...(x.s.data.get('audience:active')??{}),counts:{cheer:-1}},ID),/Некорректная/);
 const broken=createAudienceClient({origin:V,fetcher:async()=>new Response(' '.repeat(2050))});
 await assert.rejects(broken.get(ID),/Ответ превышает лимит/);
 const off=createAudienceClient({origin:null,fetcher:()=>{throw Error('must not fetch');}});
 assert.equal(audienceOrigin,H);assert.equal(off.enabled,false);await assert.rejects(off.heartbeat(ID),/не подключена/);
});
