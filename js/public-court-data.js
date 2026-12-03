/* Spectator court: a bounded, opt-in schema independent of player records.
 * Only the isolated fixture supplies this capability; production call paths
 * omit it both when deriving the match and when constructing its wire payload. */
import {courtOrder} from './match-protocol.js';

export const COURT_CANDIDATE = Symbol('isolated TeachApp court candidate');
export const COURT_ANONYMOUS = -1;
const zones=['0','1','2','3','4','5'];
const validNumber=x=>Number.isInteger(x)&&x>=0&&x<=99;
const validSlot=x=>x===COURT_ANONYMOUS||validNumber(x);
const object=x=>x!==null&&typeof x==='object';
function readLine(value){
 if(!object(value)||Object.keys(value).length!==6||!zones.every(k=>Object.hasOwn(value,k)&&validSlot(value[k])))return null;
 return zones.map(k=>value[k]);
}

/** Keep only six zone entries per side, in rotational order P1…P6. */
export function readPublicCourt(value){
 if(!object(value)||Array.isArray(value)||!Object.hasOwn(value,'version')||value.version!==1||
    !Object.hasOwn(value,'left')||!['ours','theirs','unknown'].includes(value.left)||
    Object.keys(value).some(k=>!['version','left','ours','theirs'].includes(k)))return null;
 const ours=Object.hasOwn(value,'ours')?readLine(value.ours):null;
 const theirs=Object.hasOwn(value,'theirs')?readLine(value.theirs):null;
 if(!ours||(Object.hasOwn(value,'theirs')&&!theirs))return null;
 return {version:1,left:value.left,ours,...(theirs?{theirs}:{})};
}

export function projectPublicCourt(d,s,{capability,numbers=false}={}){
 if(capability!==COURT_CANDIDATE||!d||!s||s.finished||s.setEnded)return null;
 const lineup=(ids,roster)=>{
  if(!Array.isArray(ids)||ids.length!==6||new Set(ids).size!==6||!Array.isArray(roster))return null;
  const records=new Map(roster.map(p=>[p.id,p]));
  if(!ids.every(id=>records.has(id)))return null;
  return ids.map(id=>{const n=records.get(id).number;return numbers===true&&validNumber(n)?n:COURT_ANONYMOUS;});
 };
 const visible=s.lineup.map(id=>id===s.liberoFor?s.liberoId:id);
 const ours=lineup(visible,d.ourPlayers),theirs=lineup(s.awayLineup,d.awayPlayers);
 if(!ours)return null;
 return {version:1,left:['left','right'].includes(d.ourSide)?courtOrder(d,s)[0]:'unknown',ours,...(theirs?{theirs}:{})};
}
