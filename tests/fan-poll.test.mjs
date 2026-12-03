import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{FanPolls,pollCreate,pollVote,pollRead,pollClose,digest,limits} from '../server/fan-poll.mjs';
import {fanPollConfig,requestFanPoll,checkedPoll} from '../js/public-fan.js';
const storage=()=>{const rows=new Map();return {rows,kv:{get:k=>structuredClone(rows.get(k)),put:(k,v)=>rows.set(k,structuredClone(v))},transactionSync:fn=>fn()};};
const now=Date.now(),body={options:['ours','theirs'],closesAt:now+60000,ballots:2},a='a'.repeat(64),b='b'.repeat(64);
test('Vote is atomic, one-use, scoped, expires; totals do not expose credentials',()=>{
 const s=storage();pollCreate(s,'prediction','m1',body,[a,b],now);
 assert.throws(()=>pollCreate(s,'prediction','m1',body,[a,b],now));
 assert.throws(()=>pollVote(s,'prediction','m2','ours',a,now));
 assert.throws(()=>pollVote(s,'prediction','m1','draw',a,now));
 assert.deepEqual(pollVote(s,'prediction','m1','ours',a,now).counts,[1,0]);
 assert.throws(()=>pollVote(s,'prediction','m1','theirs',a,now));
 assert.throws(()=>pollVote(s,'prediction','m1','theirs',b,now+60000));
 assert.deepEqual(pollVote(s,'prediction','m1','theirs',b,now).counts,[1,1]);
 assert.equal(pollRead(s,'prediction','m1',now).total,2);
 assert.doesNotMatch(JSON.stringify(pollRead(s,'prediction','m1',now)),/remaining|aaaa|bbbb/);
 pollClose(s,'prediction','m1',now);assert.equal(pollRead(s,'prediction','m1',now).open,false);assert.deepEqual(s.rows.get('poll:prediction:m1').remaining,[]);
 assert.throws(()=>pollCreate(s,'mvp','m1',{...body,options:[1,1]},[a,b],now));
 assert.throws(()=>pollCreate(s,'mvp','m1',{...body,options:[1,2],ballots:limits.ballots+1},[],now));
});
test('Worker denies unauthorized creation, wrong origins, duplicates and stores only hashes',async()=>{
 const s=storage(),source='https://synthetic-demo.firebaseio.com/publicTeams/test/club.json',origin='https://preview.example.invalid',owner='c'.repeat(64),endpoint='https://poll.example.invalid';
 const env={FAN_POLL_MODE:'candidate',FAN_POLL_SOURCE_URL:source,FAN_POLL_ORIGIN:origin,FAN_POLL_SCOPE:'synthetic-team',FAN_POLL_OWNER_HASH:await digest(owner),EDGE_LIMIT:{limit:async()=>({success:true})},POLLS:{idFromName:v=>{assert.equal(v,'synthetic-team');return v;},get:()=>({fetch:(url,opts)=>d.fetch(new Request(url,opts))})}};
 const d=new FanPolls({storage:s},env,async url=>{assert.equal(url,source);return Response.json({schema:1,team:'Synthetic',updatedAt:now,schedule:[{id:'m1',opponent:'Guests',startAt:now+120000}]});});
 const req=(suffix='',data=null,auth=null,from=origin)=>new Request(endpoint+'/v1/polls/prediction/m1'+suffix,{method:data===null?'GET':'POST',headers:{Origin:from,'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{})},...(data===null?{}:{body:JSON.stringify(data)})});
 assert.equal((await worker.fetch(req(),{...env,FAN_POLL_MODE:'off'})).status,404);
 assert.equal((await worker.fetch(req('',null,null,'https://evil.invalid'),env)).status,403);
 assert.equal((await worker.fetch(req('/create',body),env)).status,401);
 const created=await worker.fetch(req('/create',body,owner),env);assert.equal(created.status,201);const {codes}=await created.json();assert.equal(codes.length,2);
 assert.equal(s.rows.get('poll:prediction:m1').remaining[0],await digest(codes[0]));assert.notEqual(s.rows.get('poll:prediction:m1').remaining[0],codes[0]);
 assert.equal((await worker.fetch(req('/vote',{choice:'ours',code:codes[0]}),env)).status,200);
 assert.equal((await worker.fetch(req('/vote',{choice:'theirs',code:codes[0]}),env)).status,409);
 const read=await worker.fetch(req(),env);assert.equal(read.headers.get('Access-Control-Allow-Origin'),origin);assert.equal((await read.json()).total,1);
 assert.equal((await worker.fetch(req('/close',{}),env)).status,401);
 assert.equal((await worker.fetch(req('/close',{},owner),env)).status,200);
 assert.equal((await worker.fetch(req('/vote',{choice:'ours',code:codes[1]}),env)).status,409);
 assert.equal((await worker.fetch(req(),{...env,EDGE_LIMIT:{limit:async()=>({success:false})}})).status,429);
});
test('Preview client validates authoritative totals and never sends viewer link or stores code',async()=>{
 assert.equal(fanPollConfig,null);const state={options:['ours','theirs'],counts:[1,2],total:3,closesAt:now+60000,open:true};
 const fetcher=async(url,opts)=>{assert.equal(url,'https://poll.example.invalid/v1/polls/prediction/m1/vote');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.referrerPolicy,'no-referrer');assert.deepEqual(JSON.parse(opts.body),{code:a,choice:'ours'});return Response.json(state);};
 assert.deepEqual(await requestFanPoll('prediction','m1',['ours','theirs'],{origin:'https://poll.example.invalid',code:a,value:'ours',fetcher}),state);
 assert.throws(()=>checkedPoll({...state,total:100},'prediction',['ours','theirs']));
 assert.throws(()=>checkedPoll({...state,options:['ours','ours']},'prediction',['ours','theirs']));
});

test('Publication gates prediction, permanently closes on start or reschedule and refuses unavailable source',async()=>{
 const s=storage(),source='https://synthetic-demo.firebaseio.com/publicTeams/test/club.json',env={FAN_POLL_MODE:'candidate',FAN_POLL_SOURCE_URL:source};
 let clock=now,unavailable=false;
 const fixture={id:'f',startAt:now+120000,opponent:'Guests'},initial={schema:1,team:'Synthetic',updatedAt:now,schedule:[fixture],archive:[]};let snapshot=initial;
 const d=new FanPolls({storage:s},env,async url=>{assert.equal(url,source);if(unavailable)throw Error('down');return Response.json(snapshot);},()=>clock);
 const call=(kind,id,action='',data=null)=>d.fetch(new Request('https://internal.invalid/v1/polls/'+kind+'/'+id+action,{method:data===null?'GET':'POST',headers:{'Content-Type':'application/json'},...(data===null?{}:{body:JSON.stringify(data)})}));
 assert.equal((await call('prediction','missing','/create',body)).status,409);
 assert.equal((await call('prediction','f','/create',{...body,closesAt:now+130000})).status,409);
 const created=await call('prediction','f','/create',body);assert.equal(created.status,201);const {codes}=await created.json();
 unavailable=true;assert.equal((await call('prediction','f','/vote',{choice:'ours',code:codes[0]})).status,503);assert.equal(s.rows.get('poll:prediction:f').remaining.length,2);
 unavailable=false;assert.equal((await call('prediction','f','/vote',{choice:'ours',code:codes[0]})).status,200);
 clock+=1000;snapshot={...initial,updatedAt:clock,match:{id:'m',scheduledId:'f',opponent:'Guests',startedAt:clock,status:'live',set:1,score:{ours:0,theirs:0},setsWon:{ours:0,theirs:0},sets:[],serve:'ours'}};
 assert.equal((await call('prediction','f','/vote',{choice:'theirs',code:codes[1]})).status,409);
 assert.equal((await (await call('prediction','f')).json()).open,false);assert.equal(s.rows.get('poll:prediction:f').remaining.length,0);
 snapshot=initial;assert.equal((await call('prediction','f')).status,503);
 clock+=1000;snapshot={...initial,updatedAt:clock};assert.equal((await (await call('prediction','f')).json()).open,false);
 const other={id:'f2',opponent:'Guests',startAt:now+180000};snapshot={...snapshot,schedule:[other]};
 const c=await call('prediction','f2','/create',body);assert.equal(c.status,201);
 clock+=1000;snapshot={...snapshot,updatedAt:clock,schedule:[{...other,startAt:now+240000}]};
 assert.equal((await (await call('prediction','f2')).json()).open,false);
 assert.equal(s.rows.get('poll:prediction:f2').remaining.length,0);
});
test('MVP accepts exactly published positive own-team numbers after a valid finish; revocation closes it',async()=>{
 const s=storage(),env={FAN_POLL_MODE:'candidate',FAN_POLL_SOURCE_URL:'https://synthetic-demo.firebaseio.com/publicTeams/test/club.json'};
 let clock=now;const stat=(number,side='ours',points=2)=>({number,side,points,attack:points,tip:0,ace:0,block:0});
 const match={id:'m',opponent:'Guests',startedAt:now-120000,status:'live',set:1,score:{ours:0,theirs:0},setsWon:{ours:0,theirs:0},sets:[],serve:'ours',stats:[stat(8),stat(2),stat(9,'theirs'),stat(3,'ours',0)]};
 let snapshot={schema:1,team:'Synthetic',updatedAt:clock,schedule:[],match};
 const d=new FanPolls({storage:s},env,async()=>Response.json(snapshot),()=>clock);
 const call=(action='',data=null)=>d.fetch(new Request('https://internal.invalid/v1/polls/mvp/m'+action,{method:data===null?'GET':'POST',headers:{'Content-Type':'application/json'},...(data===null?{}:{body:JSON.stringify(data)})}));
 const mvp={...body,options:[2,8]};
 assert.equal((await call('/create',mvp)).status,409);
 clock+=1000;snapshot={...snapshot,updatedAt:clock,match:{...match,status:'finished',setsWon:{ours:2,theirs:0},sets:[{ours:25,theirs:20},{ours:25,theirs:19}]}};
 assert.equal((await call('/create',{...mvp,options:[2,9]})).status,409);
 assert.equal((await call('/create',{...mvp,options:[2,8,9]})).status,409);
 const created=await call('/create',mvp);assert.equal(created.status,201);const {codes}=await created.json();
 assert.equal((await call('/vote',{choice:8,code:codes[0]})).status,200);
 clock+=1000;snapshot={...snapshot,updatedAt:clock,match:{...snapshot.match,stats:[stat(2)]}};
 assert.equal((await call('/vote',{choice:2,code:codes[1]})).status,409);
 assert.equal(s.rows.get('poll:mvp:m').remaining.length,0);
});
test('Publication read race cannot overwrite a newer observation or reopen a ballot',async()=>{
 const s=storage(),env={FAN_POLL_MODE:'candidate',FAN_POLL_SOURCE_URL:'https://synthetic-demo.firebaseio.com/publicTeams/test/club.json'};
 const raw={schema:1,team:'Synthetic',updatedAt:now,schedule:[{id:'f',opponent:'Guests',startAt:now+120000}]};let calls=0,release,started;
 const begun=new Promise(r=>started=r);
 const d=new FanPolls({storage:s},env,async()=>{calls++;if(calls===2){started();return new Promise(r=>release=()=>r(Response.json(raw)));}return Response.json(calls===1?raw:{...raw,updatedAt:now+1000,schedule:[]});},()=>now+1000);
 const req=(action='',data=null)=>d.fetch(new Request('https://internal.invalid/v1/polls/prediction/f'+action,{method:data===null?'GET':'POST',headers:{'Content-Type':'application/json'},...(data===null?{}:{body:JSON.stringify(data)})}));
 const c=await req('/create',body);assert.equal(c.status,201);const {codes}=await c.json();
 const pending=req('/vote',{choice:'ours',code:codes[0]});await begun;
 assert.equal((await (await req()).json()).open,false);release();assert.equal((await pending).status,503);
 assert.equal(s.rows.get('poll:prediction:f').counts[0],0);
});

test('Shared reactions accept exactly one fixed choice per code only for a fresh public LIVE match',async()=>{
 const s=storage(),env={FAN_POLL_MODE:'candidate',FAN_POLL_SOURCE_URL:'https://synthetic-demo.firebaseio.com/publicTeams/test/club.json'};
 let clock=now;
 const match={id:'match',opponent:'Guests',startedAt:now-120000,status:'live',set:1,score:{ours:0,theirs:0},setsWon:{ours:0,theirs:0},sets:[],serve:'ours'};
 let raw={schema:1,team:'Synthetic',updatedAt:clock,schedule:[],archive:[]};
 const d=new FanPolls({storage:s},env,async()=>Response.json(raw),()=>clock);
 const path='https://internal.invalid/v1/polls/reaction/match';
 const call=(action='',data=null)=>d.fetch(new Request(path+action,{method:data===null?'GET':'POST',headers:{'Content-Type':'application/json'},...(data===null?{}:{body:JSON.stringify(data)})}));
 const options=['cheer','fire','heart'],batch={options,ballots:3,closesAt:now+180000};
 assert.equal((await call('/create',batch)).status,409);
 raw={...raw,match};
 assert.equal((await call('/create',{...batch,options:['cheer','fire']})).status,409);
 assert.equal((await call('/create',{...batch,closesAt:now+10800001})).status,400);
 const response=await call('/create',batch);
 assert.equal(response.status,201);
 const {codes}=await response.json();
 assert.equal((await call('/vote',{choice:'cheer',code:codes[0]})).status,200);
 assert.equal((await call('/vote',{choice:'heart',code:codes[0]})).status,409);
 clock+=91000;
 assert.equal((await call('/vote',{choice:'heart',code:codes[1]})).status,503);
 assert.equal(s.rows.get('poll:reaction:match').remaining.length,2);
 raw={...raw,updatedAt:clock,match:{...match,status:'break'}};
 assert.equal((await call('/vote',{choice:'heart',code:codes[1]})).status,200);
 const state=await (await call()).json();
 assert.deepEqual(checkedPoll(state,'reaction',options),{options,counts:[1,0,1],total:2,closesAt:now+180000,open:true});
 raw={...raw,updatedAt:++clock,match:{...match,status:'finished',setsWon:{ours:2,theirs:0},sets:[{ours:25,theirs:20},{ours:25,theirs:21}]}};
 assert.equal((await call('/vote',{choice:'fire',code:codes[2]})).status,409);
 assert.equal(s.rows.get('poll:reaction:match').remaining.length,0);
 raw={...raw,updatedAt:++clock,match};
 assert.equal((await (await call()).json()).open,false);
});

test('Local reactions are a single replaceable selection, scoped to match and team',async()=>{
 const {readFanChoice,saveFanChoice,reactionMatch}=await import('../js/public-fan.js');
 const rows=new Map(),storage={getItem:k=>rows.get(k),setItem:(k,v)=>rows.set(k,v)};
 assert.equal(reactionMatch({id:'m',status:'live'}),true);
 assert.equal(reactionMatch({id:'m',status:'finished'}),false);
 assert.equal(reactionMatch({id:'m query',status:'live'}),false);
 assert.equal(readFanChoice('team','m','reaction',storage),null);
 saveFanChoice('team','m','reaction','cheer',storage);
 saveFanChoice('team','m','reaction','fire',storage);
 saveFanChoice('team','m','prediction','ours',storage);
 assert.equal(readFanChoice('team','m','reaction',storage),'fire');
 assert.equal(readFanChoice('team','m','prediction',storage),'ours');
 assert.equal(readFanChoice('team','m2','reaction',storage),null);
 assert.equal(readFanChoice('another','m','reaction',storage),null);
 assert.throws(()=>saveFanChoice('team','m','reaction','__proto__',storage));
 assert.throws(()=>checkedPoll({options:['cheer','heart','fire'],counts:[1,0,4],total:4,closesAt:now+1000,open:true},'reaction',['cheer','fire','heart']));
});

test('Burgundy fire is reserved for our exact 3:0, not other wins, losses or missing scores',async()=>{
 const {isSweepWin}=await import('../js/public-fan.js');
 assert.equal(isSweepWin({setsWon:{ours:3,theirs:0}}),true);
 for(const setsWon of [undefined,{ours:0,theirs:3},{ours:3,theirs:1},{ours:2,theirs:0},{ours:'3',theirs:0}]){
  assert.equal(isSweepWin({setsWon}),false);
 }
});
