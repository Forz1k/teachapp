/* Closed rehearsal for two canonical coachLive histories. No writes, no
 * scoreboard projection or Firebase calls. Non-matching generations and
 * diverging histories must never be treated as an appendable batch. */
import {replayDetailed} from '../js/match-protocol.js';
import {syncValuesEqual as equal} from '../js/sync.js';

const count=n=>Number.isSafeInteger(n)&&n>=0;
const basis=d=>Object.fromEntries(Object.entries(d).filter(([k])=>!['events','revision','boardColors','boardLogos'].includes(k)));
function checked(d){
 if(!d||typeof d.id!=='string'||!d.id||!count(d.revision)||!Array.isArray(d.events)||d.revision<d.events.length)throw Error('Непроверенный журнал LIVE');
 const state=replayDetailed(d);
 return {revision:d.revision,events:d.events.length,score:state.score,sets:state.sets,finished:state.finished};
}
export function reviewLiveBranches({confirmed,local,active,localGeneration,activeGeneration}={}){
 if(!count(localGeneration)||!count(activeGeneration)||activeGeneration<localGeneration)throw Error('Непроверенное поколение LIVE');
 const base=checked(confirmed),left=checked(local),right=checked(active);
 if(!equal(basis(confirmed),basis(local))||!equal(basis(confirmed),basis(active))||
   left.revision<base.revision||right.revision<base.revision)throw Error('Журналы разных матчей или поколений контрольной точки');
 const hasBase=d=>confirmed.events.length<=d.events.length&&confirmed.events.every((e,i)=>equal(e,d.events[i]));
 const preservesBaseline=hasBase(local)&&hasBase(active);
 const sameHistory=equal(local.events,active.events);
 // Only a new controller's explicit view can clear a divergent old log.
 // This helper returns summaries, not a patch and not permission to publish.
 const reason=!preservesBaseline?'corrected-confirmed-history':
  sameHistory?'same-history':
  activeGeneration!==localGeneration?'controller-changed':'local-difference';
 return {status:sameHistory&&preservesBaseline?'identical':'review-required',reason,base,left,right};
}
