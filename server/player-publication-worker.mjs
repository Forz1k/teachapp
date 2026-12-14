/* Dedicated, unprovisioned binding. No default namespace, credentials, or
 * connection to existing audience objects. Old gateway remains closed. */
import {primaryPortal} from '../js/public-portal.js';
import {firebaseIdentityConfig,verifyFirebaseAssertion,firebaseKeySource} from './platform-firebase-identity.mjs';
import {createPlayerPublicationService} from './player-publication-service.mjs';

const origin='https://live.myteachapp.ru';
const base='/api/player-publication/';
const unpublished=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
const keys=firebaseKeySource({coalesce:false});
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
  if(this.env.PLAYER_PUBLICATION_MODE!=='enabled'||!cfg)return unpublished();
  try{return await createPlayerPublicationService({origin,coachOrigins:['https://forz1k.github.io',origin],
   scope:this.env.PLAYER_PUBLIC_TEAM,privateTeam:this.env.PLAYER_PRIVATE_TEAM,storage:this.storage,
   authorize:createPrimaryCoachAuthorizer(cfg)})(request);}catch{return unpublished();}
 }
}
export default {fetch(request,env){
 const u=new URL(request.url);
 if(env.PLAYER_PUBLICATION_MODE!=='enabled'||u.origin!==origin||!u.pathname.startsWith(base)||!env.PLAYER_ROSTER)return unpublished();
 return env.PLAYER_ROSTER.get(env.PLAYER_ROSTER.idFromName('primary-player-publication-v1')).fetch(request);
}};
