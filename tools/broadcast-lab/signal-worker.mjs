import {createSignalState} from './signal-state.mjs';
const response=(status,data,origin)=>new Response(JSON.stringify(data??{error:'request-rejected'}),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':origin,'Vary':'Origin','X-Content-Type-Options':'nosniff'}});
async function roleOf(request,env){
  const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  const roles=[['camera',env.CAMERA_TOKEN_HASH],['viewer',env.VIEWER_TOKEN_HASH],['scorer',env.SCORER_TOKEN_HASH]];
  if(!token||roles.some(([,hash])=>typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))||new Set(roles.map(([,hash])=>hash)).size!==3)return null;
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)));
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  const eq=(a,b)=>{if(!/^[a-f0-9]{64}$/.test(b))return false;let d=0;for(let i=0;i<64;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
  return roles.find(([,hash])=>eq(hex,hash))?.[0]??null;
}
export default {async fetch(request,env){
  const origin=request.headers.get('Origin');
  if(!env.LAB_ORIGIN||origin!==env.LAB_ORIGIN)return new Response('Forbidden',{status:403});
  const path=new URL(request.url).pathname;
  if(path!=='/signal')return response(404,null,origin);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Vary':'Origin','Cache-Control':'no-store'}});
  if(!['GET','POST'].includes(request.method))return response(405,null,origin);
  const role=await roleOf(request,env);if(!role)return response(401,null,origin);
  let body={};
  if(request.method==='POST'){
    const reader=request.body?.getReader();if(!reader)return response(400,null,origin);
    let n=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>70000){await reader.cancel();return response(413,null,origin);}chunks.push(value);}const all=new Uint8Array(n);let i=0;for(const c of chunks){all.set(c,i);i+=c.length;}body=JSON.parse(new TextDecoder().decode(all));}catch{return response(400,null,origin);}
  }
  if(!body||typeof body!=='object'||Array.isArray(body))return response(400,null,origin);
  const action=request.method==='GET'?'read':body.action;
  if(!['read','offer','answer','close','event'].includes(action))return response(400,null,origin);
  const result=await env.SIGNAL_ROOM.get(env.SIGNAL_ROOM.idFromName('private-lab')).fetch('https://internal/signal',{method:'POST',body:JSON.stringify({role,action,body})});
  return response(result.status,await result.json(),origin);
}};
export class SignalRoom {
  constructor(_ctx,env){const ttlMs=env?.LAB_SOAK_MODE==='120MIN' ? 9000000 : 600000;this.room=createSignalState({ttlMs});}
  async fetch(request){const data=await request.json();const result=this.room.apply({...data,now:Date.now()});return Response.json(result.data??{error:'request-rejected'},{status:result.status});}
}
