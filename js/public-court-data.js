/* Spectator court: a bounded public schema independent of player records.
 * The route capability authorizes wire encoding, never personal data. */
import {knownCourtLeft,visibleCourtLineup,reasons,replayDetailed} from './match-protocol.js';

export const COURT_CANDIDATE = Symbol('isolated TeachApp court candidate');
export const COURT_PUBLIC = Symbol('verified public Live Court route');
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
 if(![COURT_CANDIDATE,COURT_PUBLIC].includes(capability)||!d||!s||s.finished||s.setEnded)return null;
 const lineup=(ids,roster)=>{
  if(!Array.isArray(ids)||ids.length!==6||new Set(ids).size!==6||!Array.isArray(roster))return null;
  const records=new Map(roster.map(p=>[p.id,p]));
  if(!ids.every(id=>records.has(id)))return null;
  return ids.map(id=>{const n=records.get(id).number;return numbers===true&&validNumber(n)?n:COURT_ANONYMOUS;});
 };
 const ours=lineup(visibleCourtLineup(s,'ours'),d.ourPlayers),theirs=lineup(visibleCourtLineup(s,'theirs'),d.awayPlayers);
 if(!ours)return null;
 return {version:1,left:knownCourtLeft(d,s)??'unknown',ours,...(theirs?{theirs}:{})};
}

// A small, optional read-only feed for Live Court. Never contains roster IDs,
// names, permissions, raw touch records or coaching notes.
export const COURT_MOTION = Symbol('isolated Live Court motion');
const sides=['ours','theirs'];
const zone=n=>Number.isInteger(n)&&n>=1&&n<=6;
const own=(o,keys)=>object(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const numberOrNull=n=>n===null||validNumber(n);
const fraction=(s)=>own(s,['ours','theirs'])&&sides.every(k=>Number.isInteger(s[k])&&s[k]>=0&&s[k]<=999);
const point=x=>x===null||own(x,['side','zone'])&&sides.includes(x.side)&&zone(x.zone);
const actions=['rally','sub','libero','changeEnds','courtFix','next','timeout','timeoutEnd'];
const ordinalKeys=['seq','set','kind','actor','winner','history','serve','before','after','clean'];
const optionalKeys=['number','from','to','author','assist'];
const shaped=(value,required,optional)=>object(value)&&!Array.isArray(value)&&required.every(k=>Object.hasOwn(value,k))&&Object.keys(value).every(k=>required.includes(k)||optional.includes(k));
function readMoment(raw){
 // Realtime Database drops null fields, including inside array rows.
 if(!shaped(raw,ordinalKeys,optionalKeys))return null;
 const m={number:null,from:null,to:null,author:null,assist:null,...raw};
 if(!Number.isInteger(m.seq)||m.seq<1||m.seq>5000||!Number.isInteger(m.set)||m.set<1||m.set>5||
  typeof m.kind!=='string'||!Object.hasOwn(reasons,m.kind)||!sides.includes(m.actor)||!sides.includes(m.winner)||!sides.includes(m.serve)||
  !numberOrNull(m.number)||![m.from,m.to,m.author,m.assist].every(point)||!fraction(m.before)||!fraction(m.after)||typeof m.clean!=='boolean'||
  m.clean&&m.kind!=='kill'||sides.some(k=>m.after[k]!==m.before[k]+(k===m.winner?1:0)))return null;
 const history=readPublicCourt(m.history);
 if(!history||m.author&&(m.author.side!==m.actor||!history[m.actor])||
  m.assist&&(m.assist.side!==m.actor||!history[m.actor])||
  m.number!==null&&(!m.author||history[m.actor]?.[m.author.zone-1]!==m.number)||
  m.kind==='point'&&(m.from||m.to||m.author||m.assist))return null;
 return {...m,history};
}
export function readPublicCourtMotion(raw,match){
 if(!shaped(raw,['version','revision'],['transition','moments'])||raw.version!==1||!Number.isSafeInteger(raw.revision)||raw.revision<0||
  !(raw.transition==null||actions.includes(raw.transition)))return null;
 const rows=raw.moments??[];
 if(!object(rows)||Object.keys(rows).length>8)return null;
 const keys=Object.keys(rows);
 if(keys.some((k,i)=>k!==String(i))||Array.isArray(rows)&&rows.length!==keys.length)return null;
 const moments=keys.map(k=>readMoment(rows[k]));
 if(moments.some((m,i)=>!m||m.set>match.set||i>0&&m.seq!==moments[i-1].seq+1))return null;
 // A public event may be a whole set behind after a zero-score next-set start.
 const last=moments.at(-1);
 if(last?.set===match.set&&sides.some(k=>last.after[k]!==match.score[k]))return null;
 return {version:1,revision:raw.revision,transition:raw.transition??null,moments};
}
const other=side=>side==='ours'?'theirs':'ours';
const on=(side,z)=>zone(z)?{side,zone:z}:null;
function historicalCourt(d,before,numbers){
 const line=side=>{
  const ids=before.lineups[side],roster=side==='ours'?d.ourPlayers:d.awayPlayers;
  if(ids?.length!==6)return null;
  return ids.map(id=>{const n=roster.find(p=>p.id===id)?.number;return numbers&&validNumber(n)?n:COURT_ANONYMOUS;});
 };
 const ours=line('ours'),theirs=line('theirs');
 return ours?{version:1,left:before.left??'unknown',ours,...(theirs?{theirs}:{})}:null;
}
function projectMoment(d,event,seq,numbers){
 const prior=event.before,history=historicalCourt(d,prior,numbers);
 if(!history)return null;
 const actor=event.actor,winner=event.side;
 const known=(side,player)=>on(side,player&&history[side]?prior.lineups[side].indexOf(player)+1:0);
 const author=known(actor,event.player),assist=known(actor,event.assist);
 const number=author?history[actor]?.[author.zone-1]:null;
 const terminal=event.touches?.at(-1);
 const attack=terminal?.action==='attack'&&terminal?.side===actor&&terminal?.player===event.player?terminal:null;
 let from=null,to=null;
 if(['ace','kill','tip'].includes(event.kind)){
  from=event.kind==='ace'?on(actor,1):on(actor,attack?.originZone)??author;
  // A placement records the receiving zone. A named secondary recipient
  // is only its schematic pre-rally position, not a measured landing point.
  to=on(other(actor),event.placement)??known(other(actor),event.secondary?.player);
 }else if(event.kind==='block'){
  const touches=event.touches??[];
  const x=touches.at(-2);
  if(terminal?.action==='block'&&terminal.player===event.player&&x?.action==='attack'&&x.side!==actor){
   from=on(x.side,x.originZone)??known(x.side,x.player);to=author;
  }
 }else if(event.kind==='receiveError'&&prior.serve!==actor){
  from=on(prior.serve,1);to=on(actor,event.placement)??author;
 }else if(event.kind==='serveError')from=on(actor,1);
 else if(event.kind==='attackError')from=on(actor,attack?.originZone)??author;
 const [ours,theirs]=event.score.split(':').map(Number),after={ours,theirs},before={...after,[winner]:after[winner]-1};
 return readMoment({seq,set:event.set,kind:event.kind,actor,winner,number:validNumber(number)?number:null,from,to,author,assist,history,serve:prior.serve,before,after,clean:event.kind==='kill'&&event.ending==='clean'});
}
const redactLine=values=>values.map(()=>COURT_ANONYMOUS);
function anonymousCourt(view){return {...view,ours:redactLine(view.ours),...(view.theirs?{theirs:redactLine(view.theirs)}:{})};}
export function restrictPublicCourt(match,{numbers=false,events=true}={}){
 if(!match?.court&&!match?.courtMotion)return match;
 const {court,courtMotion,...safe}=match;
 const verified=readPublicCourt(court),motion=events?readPublicCourtMotion(courtMotion,match):null;
 if(verified)safe.court=numbers?verified:anonymousCourt(verified);
 if(motion)safe.courtMotion=numbers?motion:{...motion,moments:motion.moments.map(m=>({...m,number:null,history:anonymousCourt(m.history)}))};
 return safe;
}
export function projectPublicCourtMotion(d,match,capability,{numbers=false,state}={}){
 const isolated=capability===COURT_MOTION&&d?.teamId==='test-rehearsal';
 const publicLive=capability===COURT_PUBLIC&&d?.mode==='dual'&&d?.teamId!=='test-rehearsal'&&['live','break'].includes(match?.status);
 if(!isolated&&!publicLive||!Number.isSafeInteger(d?.revision)||d.revision<0)return null;
 const rallies=(state??replayDetailed(d)).timeline.filter(e=>e.type==='rally');
 const from=Math.max(0,rallies.length-8),moments=rallies.slice(from).map((e,i)=>projectMoment(d,e,from+i+1,isolated||numbers===true));
 if(moments.some(m=>!m))return null;
 const type=d.events.at(-1)?.type;
 return readPublicCourtMotion({version:1,revision:d.revision,transition:actions.includes(type)?type:null,moments},match);
}
