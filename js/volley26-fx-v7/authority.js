/* Only consecutive verified scorer publications. If the optional match
 * projection is absent the existing spectator graphics still work. */
const sameScore=(x,y)=>x?.ours===y?.ours&&x?.theirs===y?.theirs;
const eventKey=e=>JSON.stringify([e?.set,e?.score,e?.side,e?.actor,e?.kind,e?.number??null,e?.cleanAttack===true]);
function appended(before,after,key,capacity){
 if(!Array.isArray(before)||!Array.isArray(after)||!after.length||
    after.length!==Math.min(before.length+1,capacity))return false;
 const prefix=after.slice(0,-1),prior=before.slice(before.length-prefix.length);
 return prefix.every((e,i)=>key(e)===key(prior[i]));
}
const momentKey=m=>JSON.stringify([m?.seq,m?.set,m?.kind,m?.actor,m?.winner,m?.number??null,m?.before?.ours,m?.before?.theirs,m?.after?.ours,m?.after?.theirs,m?.clean===true]);
export function verifiedV7Rally(before,after,signal){
 if(!signal||!before||!after||before.id!==after.id||before.status!=='live'||before.set!==after.set||
    !appended(before.events,after.events,eventKey,30))return false;
 const old=before.courtMotion,current=after.courtMotion;
 // The deployed feed intentionally omits court motion from final results.
 // A single appended point with a new official won set is sufficient to
 // show the result, but never to guess a player or alter the scoreboard.
 if(after.status==='finished'&&!current){
  return signal.kind==='match'&&old?.version===1&&after.sets.length===before.sets.length+1&&
   before.sets.every((set,i)=>sameScore(set,after.sets[i]))&&
   sameScore(after.sets.at(-1),after.score)&&
   after.setsWon.ours===before.setsWon.ours+1&&after.setsWon.theirs===before.setsWon.theirs&&
   after.events.at(-1)?.side==='ours';
 }
 if(!old||old.version!==1||!Number.isSafeInteger(old.revision)||
    !current||current.version!==1||current.revision!==old.revision+1||current.transition!=='rally'||
    !appended(old.moments,current.moments,momentKey,8))return false;
 const row=after.events.at(-1),last=current.moments.at(-1),prior=old.moments.at(-1);
 return (prior?last.seq===prior.seq+1:last.seq===1)&&
  last.set===row.set&&last.kind===row.kind&&last.actor===row.actor&&last.winner===row.side&&
  (row.number==null||last.number===row.number)&&Boolean(last.clean)===Boolean(row.cleanAttack)&&
  sameScore(last.before,before.score)&&sameScore(last.after,after.score);
}
