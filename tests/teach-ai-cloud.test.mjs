import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeMatch} from '../js/teach-ai.js';
import {cloudPacket,validCloudPacket,checkedModelSelection,fetchCloudSelection,modelId,cloudFocus} from '../js/teach-ai-cloud.js';
import worker,{selectWithModel,parseProviderSelection} from '../server/teach-ai-model.mjs';
import {teachAiCloudConfig} from '../js/teach-ai-cloud-config.js';
const token='A'.repeat(43),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
const origin='https://preview.example.invalid',endpoint='https://model.example.invalid';
const report=analyzeMatch({opponent:'PRIVATE_NAME',date:'2026-12-01',sets:[{ours:25,theirs:20}],roster:['SECRET_ID'],stats:{SECRET_ID:{points:8}}});
const packet=cloudPacket(report);
test('Cloud model disabled in production, strict numeric projection, no names/IDs/dates/questions',()=>{
 assert.equal(teachAiCloudConfig,null);assert.ok(validCloudPacket(packet));assert.doesNotMatch(JSON.stringify(packet),/PRIVATE_NAME|SECRET_ID|2026-12-01/);
 assert.equal(validCloudPacket({...packet,player:'SECRET'}),false);assert.equal(validCloudPacket({...packet,focus:'raw text'}),false);assert.equal(validCloudPacket({...packet,ownErrors:{serveError:1}}),false);
 assert.throws(()=>checkedModelSelection({topics:['players']},packet));assert.throws(()=>checkedModelSelection({topics:['summary','summary']},packet));assert.throws(()=>checkedModelSelection({topics:['summary'],text:'invented'},packet));
});
test('Provider receives only aggregate and bounded IDs; rejects invalid model response',async()=>{
 const good={run:async(id,body)=>{assert.equal(id,modelId);assert.match(body.messages[1].content,/"allowed"/);assert.doesNotMatch(JSON.stringify(body),/PRIVATE_NAME|SECRET_ID|2026-12-01/);assert.equal(body.max_tokens,256);return {response:{topics:['summary','coverage']}};}};
 assert.deepEqual(await selectWithModel(packet,good),{topics:['summary','coverage']});
 assert.deepEqual(await selectWithModel(packet,{run:async()=>({response:'{"topics":["coverage"]}'})}),{topics:['coverage']});
 await assert.rejects(selectWithModel(packet,{run:async()=>({response:{topics:['training']}})}));
});
test('Isolated Worker fail-closed, CORS, owner authentication, rate limiting, packet validation',async()=>{
 let runs=0;const env={TEACH_AI_MODE:'candidate',TEACH_AI_ORIGIN:origin,TEACH_AI_TOKEN_HASH:hash,RATE_LIMIT:{limit:async()=>({success:true})},AI_BUDGET:{idFromName:name=>{assert.equal(name,'owner-global-v1');return name;},get:()=>({fetch:async(url,opts)=>{assert.equal(url,'https://internal.invalid/reserve');assert.equal(opts.method,'POST');return new Response(null,{status:204});}})},AI:{run:async()=>{runs++;return {response:{topics:['summary']}};}}};
 const req=(body=packet,{from=origin,key=token,method='POST',path='/v1/review'}={})=>new Request(endpoint+path,{method,headers:{Origin:from,Authorization:'Bearer '+key,'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify(body)}:{})});
 assert.equal((await worker.fetch(req(),{...env,TEACH_AI_MODE:'off'})).status,404);
 assert.equal((await worker.fetch(req(packet,{from:'https://evil.invalid'}),env)).status,403);
 assert.equal((await worker.fetch(req(packet,{key:'B'.repeat(43)}),env)).status,401);
 assert.equal((await worker.fetch(req(packet,{method:'OPTIONS'}),env)).headers.get('Access-Control-Allow-Origin'),origin);
 assert.equal((await worker.fetch(req(packet,{path:'/v1/review?x=1'}),env)).status,404);
 assert.equal((await worker.fetch(req(),{...env,RATE_LIMIT:{limit:async()=>({success:false})}})).status,429);
 assert.equal((await worker.fetch(req({...packet,private:'x'}),env)).status,400);
 assert.equal((await worker.fetch(req({...packet,private:'x'.repeat(5000)}),env)).status,400);
 const deny={idFromName:()=>1,get:()=>({fetch:async()=>new Response(null,{status:429})})};
 assert.equal((await worker.fetch(req(),{...env,AI_BUDGET:deny})).status,429);
 assert.equal((await worker.fetch(req(),{...env,AI_BUDGET:undefined})).status,404);
 assert.equal((await worker.fetch(req(),{...env,AI_BUDGET:{...deny,get:()=>({fetch:async()=>{throw Error('down');}})}})).status,503);
 assert.equal(runs,0);const good=await worker.fetch(req(),env);assert.equal(good.status,200);assert.deepEqual(await good.json(),{topics:['summary']});assert.equal(runs,1);assert.equal(good.headers.get('Cache-Control'),'no-store');
 assert.equal((await worker.fetch(req(),{...env,AI:{run:async()=>({response:{topics:['players']}})}})).status,502);
});
test('Client requires explicit consent, no persistence, strict model output, redirects rejected',async()=>{
 let calls=0;const fetcher=async(url,opts)=>{calls++;assert.equal(url,endpoint+'/v1/review');assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.equal(opts.headers.Authorization,'Bearer '+token);assert.deepEqual(JSON.parse(opts.body),packet);return Response.json({topics:['summary']});};
 await assert.rejects(fetchCloudSelection(packet,{origin:endpoint,token,fetcher}));assert.equal(calls,0);
 assert.deepEqual(await fetchCloudSelection(packet,{origin:endpoint,token,confirmed:true,fetcher}),{topics:['summary']});assert.equal(calls,1);
 await assert.rejects(fetchCloudSelection(packet,{origin:'https://evil.invalid/path',token,confirmed:true,fetcher}));assert.equal(calls,1);
 await assert.rejects(fetchCloudSelection(packet,{origin:endpoint,token,confirmed:true,fetcher:async()=>Response.json({topics:['players']})}));
});

test('Actual GPT-OSS-20B chat completion envelope is accepted without leaking reasoning; incomplete or ambiguous output fails closed',async()=>{
 const provider={object:'chat.completion',model:modelId,choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:'{"topics":["summary"]}',reasoning_content:'not displayed',tool_calls:[],refusal:null}}],usage:{prompt_tokens:229,completion_tokens:63}};
 assert.deepEqual(parseProviderSelection(provider,packet),{topics:['summary']});
 assert.deepEqual(await selectWithModel(packet,{run:async()=>provider}),{topics:['summary']});
 for(const patch of [{finish_reason:'length'},{message:{role:'assistant',content:'{"topics":["summary"]}',tool_calls:[{}]}},{message:{role:'assistant',content:'{"topics":["players"]}'}},{message:{role:'assistant',content:'{"topics":["summary"]}',refusal:'no'}}])assert.throws(()=>parseProviderSelection({...provider,choices:[{...provider.choices[0],...patch}]},packet));
 assert.throws(()=>parseProviderSelection({...provider,response:{topics:['summary']}},packet));
 assert.equal(cloudFocus('phases'),'phases');assert.equal(cloudFocus('PRIVATE FREE TEXT'),'summary');assert.equal(cloudFocus('players'),'summary');
});
test('Cloud client distinguishes quota denial and bounds response bytes',async()=>{
 await assert.rejects(fetchCloudSelection(packet,{origin:endpoint,token,confirmed:true,fetcher:async()=>new Response(null,{status:429})}),/Лимит/);
 await assert.rejects(fetchCloudSelection(packet,{origin:endpoint,token,confirmed:true,fetcher:async()=>new Response('x'.repeat(1001))}),/лимит/);
});
