import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSignalClient,awaitSignal} from '../tools/broadcast-lab/signal-client.mjs';
const token='a'.repeat(43),endpoint='https://lab.example/signal';
test('signal client sends bearer only in header and rejects redirects',async()=>{
  let captured;
  const c=createSignalClient({endpoint,token,fetcher:async(url,options)=>{captured={url,options};return {ok:true,json:async()=>({state:'idle'})};}});
  assert.equal((await c.request('read')).state,'idle');
  assert.equal(captured.url,endpoint);assert.equal(captured.options.headers.Authorization,'Bearer '+token);assert.equal(captured.options.redirect,'error');assert.equal(captured.options.method,'GET');
});
test('reject invalid endpoint and token',()=>{for(const e of ['http://lab.example/signal','https://lab.example/signal?token=x','https://lab.example/other'])assert.throws(()=>createSignalClient({endpoint:e,token}));assert.throws(()=>createSignalClient({endpoint,token:'short'}));});
test('polling resolves only matching data and times out',async()=>{
 let time=0,count=0;
 const c={request:async()=>({state:++count===2?'open':'idle'})};
 const sleep=async()=>{time+=1200;};
 assert.equal((await awaitSignal(c,d=>d.state==='open',{clock:()=>time,sleep})).state,'open');
 await assert.rejects(awaitSignal(c,()=>false,{clock:()=>time,sleep,timeoutMs:1000}));
});
