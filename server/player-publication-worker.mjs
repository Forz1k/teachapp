/* Dedicated, unprovisioned binding. No default namespace, credentials, or
 * connection to existing audience objects. Old gateway remains closed. */
import {primaryPortal} from '../js/public-portal.js';
import {firebaseIdentityConfig,verifyFirebaseAssertion,firebaseKeySource} from './platform-firebase-identity.mjs';
import {createPlayerPublicationService} from './player-publication-service.mjs';

const origin='https://live.myteachapp.ru';
const base='/api/player-publication/';
const unpublished=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
const keys=firebaseKeySource({coalesce:false});
const teamKey='private-team-binding-v1',teamId=v=>typeof v==='string'&&/^[\w-]{1,120}$/.test(v);
const scopeId=v=>typeof v==='string'&&/^[\w-]{16,80}$/.test(v);
const coachOrigins=['https://forz1k.github.io',origin];
const safeHeaders={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff'};
function json(status,body,cors){
 return new Response(body===null?null:JSON.stringify(body),{status,headers:{
  ...safeHeaders,'Content-Type':'application/json; charset=utf-8',...(cors?{'Access-Control-Allow-Origin':cors,'Vary':'Origin'}:{})
 }});
}
async function smallBody(request){
 const reader=request.body?.getReader();
 if(!reader)throw Error('Missing binding payload');
 const chunks=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;
  if(total>512){await reader.cancel();throw Error('Binding payload limit');}chunks.push(value);
 }}finally{reader.releaseLock();}
 const joined=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.length;}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(joined));
}
export function createCoachTeamEnrollment(storage,authorize){
 return async request=>{
  const u=new URL(request.url),cors=request.headers.get('Origin');
  if(u.origin!==origin||u.pathname!==base+'setup'||u.search||u.hash)return unpublished();
  if(!coachOrigins.includes(cors))return json(403,null);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...safeHeaders,Vary:'Origin','Access-Control-Allow-Origin':cors,
   'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Authorization, Content-Type'}});
  if(request.method!=='POST'||!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))return json(405,null,cors);
  const bearer=request.headers.get('Authorization')??'';
  try{if(!/^Bearer [A-Za-z0-9._-]{1,8192}$/.test(bearer)||!await authorize(bearer.slice(7)))return json(403,null,cors);}
  catch{return json(503,null,cors);}
  let input;
  try{input=await smallBody(request);}catch{return json(400,null,cors);}
  if(!input||Object.keys(input).sort().join('|')!=='confirmed|teamId'||input.confirmed!==true||!teamId(input.teamId))return json(400,null,cors);
  try{
   const status=await storage.transaction(async tx=>{
    const current=await tx.get(teamKey);
    if(current!==undefined)return current===input.teamId?200:409;
    await tx.put(teamKey,input.teamId);return 200;
   });
   return json(status,status===200?{bound:true}:null,cors);
  }catch{return json(503,null,cors);}
 };
}
export function createPrimaryCoachAuthorizer(config,{verify=verifyFirebaseAssertion,fetcher=globalThis.fetch}={}){
 const expected=crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([config.issuer,primaryPortal.owner])))
  .then(bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join(''));
 return async token=>{
  const verified=await verify(config,token,Date.now(),keys);
  if(!verified||verified.identityHash!==await expected)return false;
  const grant=new URL('/publishers/'+encodeURIComponent(primaryPortal.owner)+'.json',primaryPortal.origin);
  grant.searchParams.set('auth',token);
  // workerd supports manual redirects only for this fail-closed check.
  const response=await fetcher(grant,{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(5000)});
  return response.status===200&&(await response.text()).trim()==='true';
 };
}
export class PlayerPublicationObject{
 constructor(state,env){this.storage=state.storage;this.env=env;}
 async fetch(request){
  const cfg=firebaseIdentityConfig({provider:'firebase',projectId:'teachapp-96626',epoch:this.env.PLAYER_IDENTITY_EPOCH,apiKey:primaryPortal.apiKey});
  if(this.env.PLAYER_PUBLICATION_MODE!=='enabled'||!cfg||!scopeId(this.env.PLAYER_PUBLIC_TEAM))return unpublished();
  try{
   const {pathname,search}=new URL(request.url);
   const fixed=teamId(this.env.PLAYER_PRIVATE_TEAM)?this.env.PLAYER_PRIVATE_TEAM:null;
   // An invalid configured fixed binding never silently downgrades to enrolment.
   const enrollment=this.env.PLAYER_PRIVATE_TEAM===undefined&&this.env.PLAYER_TEAM_ENROLLMENT==='explicit';
   const authorize=createPrimaryCoachAuthorizer(cfg);
   if(pathname===base+'setup')return enrollment?createCoachTeamEnrollment(this.storage,authorize)(request):unpublished();
   const privateTeam=fixed??(enrollment?await this.storage.get(teamKey):null);
   if(!teamId(privateTeam)){
    if(!enrollment||request.method!=='GET'||search)return unpublished();
    if(pathname===base+'capability')return json(200,{schema:1,setup:1});
    if(pathname===base+'roster')return json(200,{players:[]});
    return unpublished();
   }
   return await createPlayerPublicationService({origin,coachOrigins,scope:this.env.PLAYER_PUBLIC_TEAM,
    privateTeam,storage:this.storage,authorize,requireRosterSync:enrollment})(request);
  }catch{return unpublished();}
 }
}
export default {fetch(request,env){
 const u=new URL(request.url);
 if(env.PLAYER_PUBLICATION_MODE!=='enabled'||u.origin!==origin||!u.pathname.startsWith(base)||!env.PLAYER_ROSTER)return unpublished();
 const response=env.PLAYER_ROSTER.get(env.PLAYER_ROSTER.idFromName('primary-player-publication-v1')).fetch(request);
 // Only the non-sensitive capability probe is shared with the teacher origin.
 // Roster, portraits and identity responses remain same-origin, and writes keep their own auth/CORS.
 const source=request.headers.get('Origin');
 if(request.method!=='GET'||u.pathname!==base+'capability'||u.search||!coachOrigins.includes(source))return response;
 return response.then(result=>{
  const headers=new Headers(result.headers);
  headers.set('Access-Control-Allow-Origin',source);
  headers.append('Vary','Origin');
  return new Response(result.body,{status:result.status,statusText:result.statusText,headers});
 });
}};
