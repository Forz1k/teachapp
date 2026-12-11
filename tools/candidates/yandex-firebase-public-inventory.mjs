/* Maps the public-only migration scope. Synthetic input; builds no network client. */
import {portalAddress} from '../../js/public-portal.js';
import {archiveTarget,archiveV3Target,archiveRouteTarget} from '../../js/public-archive.js';
import {mediaTarget} from '../../js/public-media.js';

const synthetic=/^synthetic_[A-Za-z0-9_-]{1,60}$/;
const origin='https://teachapp-synthetic.firebaseio.com';
function route(info){
 if(!info||!Number.isSafeInteger(info.generation)||info.generation<0||info.generation>1000000||
    !['legacy','frozen','v3'].includes(info.phase)||info.generation===0&&info.phase!=='legacy')
  throw Error('Unconfirmed public archive route');
 if(info.phase==='frozen')throw Error('Archive migration is already frozen; inspect its backup separately');
 return info.phase==='v3'?3:2;
}
/** Only the listed branch paths; managing grants and resolving identities are separate tasks. */
export function planSyntheticPublicSource(scope,state,{previous=null}={}){
 const {owner,slug}=scope??{};
 if(typeof owner!=='string'||typeof slug!=='string'||!synthetic.test(owner)||!synthetic.test(slug))
  throw Error('Invalid synthetic public scope');
 const version=route(state);
 if(previous&&(route(previous)>version||previous.generation>state.generation||
    previous.generation===state.generation&&previous.phase!==state.phase))
  throw Error('Stale or inconsistent source generation');
 const portal=portalAddress(origin,owner,slug);
 const match=(kind,address,limit=null,order=null)=>({kind,path:new URL(address).pathname,limit,order});
 return {
  generation:state.generation,version,
  reads:[
   match('team-live-fixtures',portal),
   match('news-and-tournaments',mediaTarget(portal)),
   match('archive-phase',archiveRouteTarget(portal)),
   version===3?match('active-archive',archiveV3Target(portal),42,'sortKey'):
     match('active-archive',archiveTarget(portal),42,'$key')
  ],
  opensDatabase:false, writes:false
 };
}
