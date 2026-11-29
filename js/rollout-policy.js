/* Native migration is permitted only on loopback or the separate reviewed
 * 8.2 pilot. Production v10 workflows and public preview remain unchanged. */
import {teachappIdConfig} from './teachapp-id-config.js';
export const TID82_PILOT=Object.freeze({origin:'https://teachapp-tid82-preview.pages.dev',apiOrigin:'https://teachapp-platform-8-2-pilot.forzik.workers.dev',workspace:'teachapp-82-pilot',projectId:'teachapp-96626'});
export function tidV2PilotClientAllowed(config,location=globalThis.location){
 return config?.tidV2Pilot===true&&config.tidSync===true&&config.origin===TID82_PILOT.origin&&config.apiOrigin===TID82_PILOT.apiOrigin&&config.workspace===TID82_PILOT.workspace&&config.appPath==='/'&&config.firebase?.projectId===TID82_PILOT.projectId&&location?.origin===TID82_PILOT.origin&&['/','/index.html'].includes(location.pathname);
}
export function migrationLabAllowed(location=globalThis.location,config=teachappIdConfig){
 try{
  const u=new URL(location.href);
  return ['http:','https:'].includes(u.protocol)&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&!u.username&&!u.password||tidV2PilotClientAllowed(config,u);
 }catch{return false;}
}
