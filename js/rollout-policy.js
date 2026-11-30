/* Native migration is permitted only on loopback or the separate reviewed
 * 8.2 pilot or an explicitly reviewed production config. Default remains off. */
import {teachappIdConfig} from './teachapp-id-config.js';
export const TID82_PILOT=Object.freeze({origin:'https://teachapp-tid82-preview.pages.dev',apiOrigin:'https://teachapp-platform-8-2-pilot.forzik.workers.dev',workspace:'teachapp-82-pilot',projectId:'teachapp-96626'});
export const TID82_PRODUCTION=Object.freeze({origin:'https://forz1k.github.io',apiOrigin:'https://teachapp-platform-https-candidate.forzik.workers.dev',workspace:'teachapp',projectId:'teachapp-96626',appPath:'/teachapp/'});
export function tidV2ProductionClientAllowed(config,location=globalThis.location){
 const p=TID82_PRODUCTION;
 return config?.tidV2Production===true&&/^[a-f0-9]{64}$/.test(config.tidV2Review??'')&&config.tidSync===true&&config.origin===p.origin&&config.apiOrigin===p.apiOrigin&&config.workspace===p.workspace&&config.appPath===p.appPath&&config.firebase?.projectId===p.projectId&&location?.origin===p.origin&&[p.appPath,p.appPath+'index.html'].includes(location.pathname);
}
export function tidV2PilotClientAllowed(config,location=globalThis.location){
 return config?.tidV2Pilot===true&&config.tidSync===true&&config.origin===TID82_PILOT.origin&&config.apiOrigin===TID82_PILOT.apiOrigin&&config.workspace===TID82_PILOT.workspace&&config.appPath==='/'&&config.firebase?.projectId===TID82_PILOT.projectId&&location?.origin===TID82_PILOT.origin&&['/','/index.html'].includes(location.pathname);
}
export function migrationLabAllowed(location=globalThis.location,config=teachappIdConfig){
 try{
  const u=new URL(location.href);
  return ['http:','https:'].includes(u.protocol)&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&!u.username&&!u.password||tidV2PilotClientAllowed(config,u)||tidV2ProductionClientAllowed(config,u);
 }catch{return false;}
}
