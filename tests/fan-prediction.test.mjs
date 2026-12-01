import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{keyed,recordPrediction,verifyChallenge,PublicPredictions} from '../server/fan-prediction.mjs';
import {checkedPrediction,requestPrediction,predictionDevice} from '../js/public-prediction.js';
const storage=()=>{const rows=new Map();return {rows,kv:{get:k=>structuredClone(rows.get(k)),put:(k,v)=>rows.set(k,structuredClone(v)),list:()=>new Map(rows),delete:k=>rows.delete(k)},transactionSync:fn=>fn(),setAlarm:async()=>{}};};
const now=Date.now(),eligible={deadline:now+60000},a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64),siteKey='site';
const args={match:'f',eligible,updatedAt:now,now,deviceHash:a,networkHash:b,tokenHash:c,value:'ours',siteKey};
test('real totals, one browser one vote, same network multiple browsers, token replay',()=>{
 const s=storage();assert.equal(recordPrediction(s,args).total,1);
 assert.equal(recordPrediction(s,{...args,value:'theirs'}).selected,'ours');
 assert.throws(()=>recordPrediction(s,{...args,deviceHash:b}),/challenge-used/);
 assert.equal(recordPrediction(s,{...args,deviceHash:b,tokenHash:a,value:'theirs'}).total,2);
 assert.deepEqual(recordPrediction(s,{...args,value:undefined}).counts,[1,1]);
 assert.equal(recordPrediction(s,{...args,value:undefined,now:eligible.deadline}).open,false);
 assert.equal([...s.rows.keys()].some(k=>/^[vtn]:/.test(k)),false);
});
test('network burst cap permits 40 distinct browser votes, no single-IP lock',()=>{
 const s=storage();for(let i=0;i<40;i++){const h=i.toString(16).padStart(64,'0');recordPrediction(s,{...args,deviceHash:h,tokenHash:h});}
 assert.throws(()=>recordPrediction(s,{...args,deviceHash:a,tokenHash:a}),/network-limit/);
 assert.equal(recordPrediction(s,{...args,value:undefined}).total,40);
});
test('server verifies challenge hostname, action and match; digest scoped',async()=>{
 const env={TURNSTILE_SECRET:'private'},origin='https://live.myteachapp.ru';
 const verified={success:true,hostname:'live.myteachapp.ru',action:'prediction',cdata:'f'};
 await verifyChallenge(env,'token','f',origin,async()=>Response.json(verified));
 for(const field of ['hostname','action','cdata'])await assert.rejects(verifyChallenge(env,'token','f',origin,async()=>Response.json({...verified,[field]:'wrong'})),/challenge/);
 assert.notEqual(await keyed(a,'match1:'+b),await keyed(a,'match2:'+b));
});
test('automatic published fixture, fail closed when source unavailable, closes on live',async()=>{
 const s=storage(),origin='https://live.myteachapp.ru',source='https://synthetic-demo.firebaseio.com/publicTeams/test/club.json';
 const env={PREDICTION_MODE:'public',PREDICTION_TEST:'yes',PREDICTION_ORIGIN:origin,PREDICTION_SOURCE_URL:source,PREDICTION_HASH_KEY:a,TURNSTILE_SECRET:'secret',TURNSTILE_SITE_KEY:siteKey,PREDICTIONS:{},EDGE_LIMIT:{}};
 let raw={schema:1,team:'Synthetic',updatedAt:now,schedule:[{id:'f',opponent:'Guests',startAt:eligible.deadline}]},down=false;
 const d=new PublicPredictions({storage:s},env,async()=>{if(down)throw Error('down');return Response.json(raw);},()=>now);
 const call=(value)=>d.fetch(new Request('https://internal.invalid/prediction',{method:'POST',body:JSON.stringify({match:'f',deviceHash:a,networkHash:b,tokenHash:c,value})}));
 assert.equal((await (await call()).json()).total,0);
 down=true;assert.equal((await call('ours')).status,503);down=false;
 assert.equal((await (await call('ours')).json()).total,1);
 raw={...raw,updatedAt:now+1,schedule:[],match:{id:'m',scheduledId:'f',opponent:'Guests',startedAt:now,status:'live',set:1,score:{ours:0,theirs:0},setsWon:{ours:0,theirs:0},sets:[],serve:'ours'}};
 assert.equal((await call('theirs')).status,409);
 const final=await (await call()).json();assert.equal(final.open,false);assert.equal(final.total,1);
 assert.equal((await worker.fetch(new Request(origin+'/api/predictions/f'),{...env,PREDICTION_MODE:'off'})).status,404);
});
test('client uses server response and never silently counts locally',async()=>{
 const x={counts:[2,1],total:3,closesAt:now+1,open:true,selected:'ours',siteKey};
 assert.equal(checkedPrediction(x).total,3);assert.throws(()=>checkedPrediction({...x,total:5}));
 const read=await requestPrediction('f',{device:a,fetcher:async(url,opts)=>{assert.equal(url,'/api/predictions/f');assert.equal(opts.headers['X-Prediction-Device'],a);return Response.json(x);}});assert.equal(read.selected,'ours');
 await assert.rejects(requestPrediction('f',{fetcher:async()=>Response.json({}, {status:503})}));
 let cookie='',local=null;const win={crypto,document:{get cookie(){return cookie},set cookie(x){cookie=x.split(';')[0]}},localStorage:{getItem:()=>local,setItem:(_,v)=>{local=v;}}};
 assert.equal(predictionDevice(win,{create:false}),null);assert.equal(local,null);assert.equal(cookie,'');const first=predictionDevice(win);local=null;assert.equal(predictionDevice(win),first);cookie='';assert.equal(predictionDevice(win),first);
});
