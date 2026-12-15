/** Private sidecar contract. Never copy a private athlete ID into a viewer response. */
import {publicIdentityFrameKey} from '../js/public-match-identity.js';
import {projectPlayerCard} from './player-publication-gate.mjs';

const athlete=v=>typeof v==='string'&&/^[\w-]{1,120}$/.test(v);
const matchId=v=>typeof v==='string'&&/^match_\d{10,16}$/.test(v);
const owned=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));

export function readPrivateMatchIdentity(value){
 if(!owned(value,['schema','match','key','roster','starting','onCourt','actor','mvp'])||value.schema!==1||
    !matchId(value.match)||typeof value.key!=='string'||value.key.length>2500||
    !Array.isArray(value.roster)||value.roster.length<6||value.roster.length>48||
    !value.roster.every(athlete)||new Set(value.roster).size!==value.roster.length)return null;
 try{
  const k=JSON.parse(value.key);
  if(!Array.isArray(k)||k.length!==13||k[0]!==1||k[1]!==value.match||
    !['live','break','finished'].includes(k[2]))return null;
  const [,,status,set,ours,theirs,wonOurs,wonTheirs,serve,events,motion,court,mvp]=k;
  if(!Array.isArray(events)||events.length>8||events.some(r=>!Array.isArray(r)||r.length!==5)||
     motion!==null&&(!Array.isArray(motion)||motion.length!==2)||
     court!==null&&(!Array.isArray(court)||court.length!==3)||
     mvp!==null&&(!Array.isArray(mvp)||mvp.length!==2))return null;
  const canonical=publicIdentityFrameKey({id:value.match,status,set,score:{ours,theirs},setsWon:{ours:wonOurs,theirs:wonTheirs},serve,
   events:events.map(([set,score,side,actor,kind])=>({set,score,side,actor,kind})),
   courtMotion:motion&&{version:1,revision:motion[0],moments:[{seq:motion[1]}]},
   court:court&&{version:1,left:court[0],ours:court[1],theirs:court[2]},
   spotlight:mvp&&{kind:'mvp',ours:mvp[0],theirs:mvp[1]}});
  if(canonical!==value.key)return null;
  const roster=new Set(value.roster);
  const six=line=>Array.isArray(line)&&line.length===6&&line.every(p=>roster.has(p))&&new Set(line).size===6;
  if(!six(value.starting)||(k[2]==='live'?!six(value.onCourt):!Array.isArray(value.onCourt)||value.onCourt.length!==0))return null;
  const author=value.actor;
  if(author!==null&&(!owned(author,['seq','player'])||!Number.isInteger(author.seq)||author.seq<1||author.seq>5000||
    !roster.has(author.player)||!Array.isArray(k[10])||k[10][1]!==author.seq))return null;
  if(value.mvp!==null&&(k[2]!=='finished'||!roster.has(value.mvp)))return null;
  return value;
 }catch{return null;}
}

/** Call within a consistent private read, scoped to one configured team. */
export async function resolveMatchIdentityView(raw,{scope,privateTeam,readByPrivateId,now=Date.now()}){
 const value=readPrivateMatchIdentity(raw);
 if(!value||typeof readByPrivateId!=='function')return null;
 const rows=new Map(await Promise.all(value.roster.map(async id=>{
  const slot=await readByPrivateId(id);
  if(slot?.publicTeam!==scope||slot?.teamId!==privateTeam||
     slot?.consent?.playerId!==id||slot?.athlete?.id!==id)return [id,null];
  const card=projectPlayerCard(slot,now);
  return [id,card?.name?{...card,profile:slot.publicSlot}:null];
 })));
 return {schema:1,match:value.match,key:value.key,
  roster:value.roster.map(id=>rows.get(id)).filter(Boolean),
  starting:value.starting.map(id=>rows.get(id)),
  onCourt:value.onCourt.map(id=>rows.get(id)),
  actor:value.actor&&rows.get(value.actor.player)?{seq:value.actor.seq,card:rows.get(value.actor.player)}:null,
  mvp:rows.get(value.mvp)??null};
}
