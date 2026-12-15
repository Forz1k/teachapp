/** Closed V4 contract: use only exact match-local positions and the private
 * athlete IDs from the persisted protocol. No identity in the public score.
 * Send this projection only to the scoped, authenticated consent service. */
import {confirmedMatchMvp,replayDetailed,visibleCourtLineup,reasons} from './match-protocol.js';

const id=v=>typeof v==='string'&&/^[\w-]{1,120}$/.test(v);
const limit=8;
const phases=['live','break','finished'];
const score=value=>Number.isSafeInteger(value?.ours)&&Number.isSafeInteger(value?.theirs)&&
 value.ours>=0&&value.ours<=999&&value.theirs>=0&&value.theirs<=999;
const publicPoint=(row)=>{
 if(!Number.isInteger(row?.set)||row.set<1||row.set>5||!/^\d{1,3}:\d{1,3}$/.test(row.score??'')||
    !['ours','theirs'].includes(row.side)||!['ours','theirs'].includes(row.actor)||typeof row.kind!=='string'||!Object.hasOwn(reasons,row.kind))return null;
 return [row.set,row.score,row.side,row.actor,row.kind];
};
/** Same key for coach and viewer; excludes envelope heartbeat, private metadata,
 * and jersey numbers. A corrected tally, court or point suffix is a new frame. */
export function publicIdentityFrameKey(match){
 if(!id(match?.id)||!phases.includes(match.status)||!Number.isInteger(match.set)||match.set<1||match.set>5||
    !score(match.score)||!score(match.setsWon)||!['ours','theirs'].includes(match.serve))return null;
 const suffix=(Array.isArray(match.events)?match.events:[]).slice(-limit).map(publicPoint);
 if(suffix.some(x=>x===null))return null;
 const theSeq=match.courtMotion?.moments?.at(-1)?.seq??null;
 const motion=match.courtMotion?.version===1&&Number.isSafeInteger(match.courtMotion.revision)&&match.courtMotion.revision>=0?
  [match.courtMotion.revision,theSeq]:null;
 if(motion&&theSeq!==null&&(!Number.isInteger(theSeq)||theSeq<1||theSeq>5000))return null;
 const court=match.court?.version===1&&['ours','theirs','unknown'].includes(match.court.left)?
  [match.court.left,match.court.ours,match.court.theirs??null]:null;
 if(court&&(!Array.isArray(court[1])||court.slice(1).some(line=>line!==null&&(!Array.isArray(line)||line.length!==6||line.some(n=>!Number.isInteger(n)||n< -1||n>99)))))return null;
 const mvp=match.spotlight?.kind==='mvp'?[match.spotlight.ours??null,match.spotlight.theirs??null]:null;
 if(mvp&&mvp.some(n=>n!==null&&(!Number.isInteger(n)||n<0||n>99)))return null;
 return JSON.stringify([1,match.id,match.status,match.set,match.score.ours,match.score.theirs,
  match.setsWon.ours,match.setsWon.theirs,match.serve,suffix,motion,court,mvp]);
}

/** Output contains IDs and must remain inside the coach-to-consent boundary.
 * Only for authored, non-imported matches on the configured private team.
 * Never accept a historic lookup by jersey or name, even if unique today. */
export function privateMatchIdentityFrame({detail,publication,privateTeam,trustArchive=false}={}){
 if(!id(privateTeam)||privateTeam==='test-rehearsal'||detail?.teamId!==privateTeam||
    detail.mode!=='dual'||detail.test===true||detail.rehearsal===true||detail.imported===true||
    publication?.id!=='match_'+Date.parse(detail.startedAt)||publication.status==='finished'&&trustArchive!==true)return null;
 const key=publicIdentityFrameKey(publication);
 if(!key)return null;
 try{
  const s=replayDetailed(detail),team=detail.ourPlayers.map(p=>p.id),known=new Set(team);
  if(team.length!==known.size||!team.every(id))return null;
  const verified=pid=>known.has(pid)?pid:null;
  const phase=s.finished?'finished':s.setEnded?'break':'live';
  if(publication.status!==phase||publication.set!==(s.setEnded?s.sets.length:s.sets.length+1)||
     publication.score.ours!==s.score.ours||publication.score.theirs!==s.score.theirs||publication.serve!==s.serve)return null;
  const points=s.timeline.filter(e=>e.type==='rally'),raw=Array.isArray(publication.events)?publication.events.slice(-limit):[];
  const actual=raw.length?points.slice(-raw.length):[];
  if(actual.length!==raw.length||actual.some((e,i)=>JSON.stringify(publicPoint(e))!==JSON.stringify(publicPoint(raw[i]))))return null;
  const last=actual.at(-1),seq=publication.courtMotion?.moments?.at(-1)?.seq;
  const actor=detail.revision===publication.courtMotion?.revision&&last?.actor==='ours'&&last.before?.lineups?.ours?.includes(last.player)&&Number.isInteger(seq)&&seq===points.length?
   {seq,player:verified(last.player)}:null;
  let mvp=null;
  if(s.finished&&publication.spotlight?.kind==='mvp'&&detail.mvp){
   const v=confirmedMatchMvp(detail,s,detail.mvp).ours?.playerId;
   // Number is only a final consistency check after the unique private lookup.
   if(verified(v)&&detail.ourPlayers.find(p=>p.id===v)?.number===publication.spotlight.ours)mvp=v;
  }
  const starting=s.setDetails[0]?.lineups?.ours??detail.lineup;
  return {schema:1,match:publication.id,key,starting:starting.map(verified),
   onCourt:phase==='live'?visibleCourtLineup(s,'ours').map(verified):[],
   roster:team,actor:actor?.player?actor:null,mvp};
 }catch{return null;}
}
