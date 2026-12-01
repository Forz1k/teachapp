/* Isolated candidate only. No public deployment, no storage or logging. */
import {validCloudPacket,allowedCloudTopics,checkedModelSelection,modelId} from '../js/teach-ai-cloud.js';
export {TeachAiBudget} from './teach-ai-budget.mjs';
const exactOrigin=v=>{try{const u=new URL(v);return u.protocol==='https:'&&u.origin===v&&!u.port&&!u.username&&!u.password?v:null;}catch{return null;}};
const json=(status,value,origin=null)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(origin?{'Access-Control-Allow-Origin':origin,Vary:'Origin'}:{})}});
async function authorized(request,hash){
 const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{32,128})$/)?.[1];if(!token||!/^[a-f0-9]{64}$/.test(hash||''))return false;
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),actual=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');let mismatch=0;for(let i=0;i<64;i++)mismatch|=actual.charCodeAt(i)^hash.charCodeAt(i);return mismatch===0;
}
async function boundedBody(request){
 const reader=request.body?.getReader();if(!reader)throw Error('body');const decoder=new TextDecoder('utf-8',{fatal:true});let text='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();throw Error('limit');}text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}finally{reader.releaseLock();}
}
export function modelRequest(packet){
 if(!validCloudPacket(packet))throw Error('invalid packet');
 const allowed=allowedCloudTopics(packet);
 return {messages:[{role:'system',content:'You are an evidence selector for volleyball match review. Select up to three distinct allowed topic IDs, in order of importance to the requested focus. Select only allowed IDs. Do not write prose, invent facts, identify players, or suggest conclusions from missing observations. Return only JSON {"topics":[...]}.'},{role:'user',content:JSON.stringify({allowed,packet})}],temperature:0,max_tokens:256,response_format:{type:'json_schema',json_schema:{type:'object',additionalProperties:false,required:['topics'],properties:{topics:{type:'array',minItems:1,maxItems:3,items:{type:'string',enum:allowed}}}}}};
}
export function parseProviderSelection(response,packet){
 let raw;
 if(response&&Object.hasOwn(response,'choices')){
  if(Object.hasOwn(response,'response')||!Array.isArray(response.choices)||response.choices.length!==1)throw Error('model response');
  const choice=response.choices[0],message=choice?.message;
  if(choice.index!==0||choice.finish_reason!=='stop'||message?.role!=='assistant'||message.refusal||message.function_call||message.tool_calls&&(!Array.isArray(message.tool_calls)||message.tool_calls.length))throw Error('model response');
  raw=message.content;
  if(typeof raw!=='string')throw Error('model response');
 }else raw=response?.response;
 if(typeof raw==='string'&&raw.length>1000)throw Error('model output');
 return checkedModelSelection(typeof raw==='string'?JSON.parse(raw):raw,packet);
}
export async function selectWithModel(packet,AI){
 if(!AI||typeof AI.run!=='function')throw Error('model unavailable');
 return parseProviderSelection(await AI.run(modelId,modelRequest(packet)),packet);
}
export default {async fetch(request,env){
 const origin=exactOrigin(env.TEACH_AI_ORIGIN);if(env.TEACH_AI_MODE!=='candidate'||!origin||!env.AI||!env.RATE_LIMIT||!env.AI_BUDGET||!/^[a-f0-9]{64}$/.test(env.TEACH_AI_TOKEN_HASH||''))return json(404,{error:'disabled'});
 if(request.headers.get('Origin')!==origin)return json(403,{error:'origin'});const url=new URL(request.url);if(url.pathname!=='/v1/review'||url.search)return json(404,{error:'route'},origin);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Cache-Control':'no-store',Vary:'Origin'}});
 if(request.method!=='POST')return json(405,{error:'method'},origin);
 if(!await authorized(request,env.TEACH_AI_TOKEN_HASH))return json(401,{error:'authorization'},origin);
 let permit;try{permit=await env.RATE_LIMIT.limit({key:'candidate-owner'});}catch{return json(503,{error:'limit-unavailable'},origin);}
 if(permit?.success!==true)return json(429,{error:'rate-limit'},origin);
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))return json(415,{error:'content-type'},origin);
 let packet;try{packet=await boundedBody(request);if(!validCloudPacket(packet))throw Error('packet');}catch{return json(400,{error:'packet'},origin);}
 // Reserve globally before inference; no refund on provider failure or timeout.
 let budget;try{const id=env.AI_BUDGET.idFromName('owner-global-v1');budget=await env.AI_BUDGET.get(id).fetch('https://internal.invalid/reserve',{method:'POST'});}catch{return json(503,{error:'budget-unavailable'},origin);}
 if(budget.status===429)return json(429,{error:'budget-exhausted'},origin);
 if(budget.status!==204)return json(503,{error:'budget-unavailable'},origin);
 try{return json(200,await selectWithModel(packet,env.AI),origin);}catch{return json(502,{error:'model-unavailable'},origin);}
}};
