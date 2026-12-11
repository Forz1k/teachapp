/* Offline synthetic compare at the viewer boundary. It never certifies capture,
 * consent, or cutover; callers must supply already completed observations. */
import {isDeepStrictEqual as equal} from 'node:util';
import {archiveMatch,readPortal,MAX_ARCHIVE,MAX_EVENTS,MAX_SCHEDULE} from '../../js/public-portal.js';
import {defaultBoardColors,validBoardLogos} from '../../js/match-protocol.js';
import {archiveKey,archiveProjection} from '../../js/public-archive.js';
import {readMediaWire} from '../../js/public-media.js';
import {planSyntheticPublicSource} from './yandex-firebase-public-inventory.mjs';

const parts=['team','live','schedule','shortArchive','extendedArchive','withdrawals','news','tournament'];
const record=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const id=/^[A-Za-z0-9_-]{1,100}$/;
const snapshotFields=['scope','before','after','complete','portal','archive','withdrawals','media'];
function invalid(){throw Error('Invalid public comparison input');}
function list(x,max){
 if((!record(x)&&!Array.isArray(x))||Object.keys(x).length>max)invalid();
 const keys=Object.keys(x);
 if(keys.some((k,i)=>k!==String(i))||(Array.isArray(x)&&x.length!==keys.length))invalid();
 return keys.map(k=>x[k]);
}
const optionalList=(x,k,n)=>Object.hasOwn(x,k)?list(x[k],n):[];
function unique(rows,field='id'){
 if(new Set(rows.map(r=>r[field])).size!==rows.length)invalid();
 return rows;
}
function logos(raw){
 if(!record(raw)||Object.keys(raw).some(k=>!['ours','theirs'].includes(k)))invalid();
 const pair={ours:raw.ours??null,theirs:raw.theirs??null};
 if(!validBoardLogos(pair))invalid();
 return pair;
}
function archived(raw){
 if(!record(raw))invalid();
 const row={...raw,sets:list(raw.sets,5)}, projected=archiveProjection(row);
 if(!equal(row,projected))invalid();
 return projected;
}
function portal(raw){
 if(!record(raw))invalid();
 const expected={...raw};
 const shortArchive=unique(optionalList(raw,'archive',MAX_ARCHIVE).map(archived));
 const schedule=optionalList(raw,'schedule',MAX_SCHEDULE).map(row=>{
  if(!record(row))invalid();
  return Object.hasOwn(row,'logos')?{...row,logos:logos(row.logos)}:row;
 });
 expected.schedule=schedule.toSorted((a,b)=>a.startAt-b.startAt||(a.id??'').localeCompare(b.id??''));
 expected.archive=shortArchive;
 const boardLogos=Object.hasOwn(raw,'logos')?logos(raw.logos):{ours:null,theirs:null};
 delete expected.logos;
 if(raw.match==null){
  if(Object.hasOwn(raw,'match')&&raw.match!==null)invalid();
  if(boardLogos.ours||boardLogos.theirs)invalid();
  expected.match=null;
 }else{
  const match=raw.match;
  if(!record(match)||Object.hasOwn(match,'logos'))invalid();
  const colors=Object.hasOwn(match,'colors')?match.colors:defaultBoardColors;
  const wire={...match,logos:boardLogos,colors,sets:optionalList(match,'sets',5),
   events:optionalList(match,'events',MAX_EVENTS),stats:optionalList(match,'stats',100)};
  if(Object.hasOwn(match,'court')){
   if(!record(match.court))invalid();
   wire.court={...match.court,ours:list(match.court.ours,6),
    ...(Object.hasOwn(match.court,'theirs')?{theirs:list(match.court.theirs,6)}:{})};
  }
  expected.match=wire;
 }
 const current=readPortal(raw);
 if(!equal(expected,current))invalid(); // The viewer may silently drop or clip malformed fields.
 unique(current.schedule);
 return current;
}
function checkedRoute(scope,route){
 if(!record(route)||Object.keys(route).length!==2||!Object.hasOwn(route,'phase')||!Object.hasOwn(route,'generation'))invalid();
 return planSyntheticPublicSource(scope,route);
}
function readSnapshot(scope,value,route){
 if(!record(value)||Object.keys(value).length!==snapshotFields.length||
  !snapshotFields.every(k=>Object.hasOwn(value,k))||!record(value.scope)||!equal(value.scope,scope)||
  value.complete!==true||!equal(value.before,route)||!equal(value.after,route))invalid();
 const {team,updatedAt,match,schedule,preMatch=null,archive:shortArchive}=portal(value.portal);
 const extendedArchive=unique(list(value.archive,5000).map(raw=>{
  if(!record(raw)||Object.keys(raw).length!==2||!Object.hasOwn(raw,'key')||!Object.hasOwn(raw,'value'))invalid();
  const projected=archived(raw.value);
  if(raw.key!==archiveKey(projected))invalid();
  return {...projected,key:raw.key};
 }));
 const withdrawals=unique(list(value.withdrawals,5000).map(raw=>{
  if(!record(raw)||Object.keys(raw).length!==2||typeof raw.id!=='string'||!id.test(raw.id)||
   typeof raw.key!=='string'||raw.key.slice(16)!=='_'+raw.id||!/^\d{16}$/.test(raw.key.slice(0,16))||Number(raw.key.slice(0,16))>8640000000000000)invalid();
  return raw;
 }));
 const visible=new Map(extendedArchive.map(({key,...row})=>[row.id,row]));
 // A finished current match is also a result; neither it nor the short
 // archive may resurrect a removed or contradictory result.
 for(const row of [...shortArchive,...(match?.status==='finished'?[archived(archiveMatch(match))]:[])]){
  if(visible.has(row.id)&&!equal(visible.get(row.id),row))invalid();
  visible.set(row.id,row);
 }
 if(withdrawals.some(x=>visible.has(x.id)||match?.id===x.id))invalid();
 const {news,tournament=null}=readMediaWire(value.media);
 const sorted=rows=>rows.toSorted((a,b)=>a.id.localeCompare(b.id));
 return {team,live:{match,preMatch,updatedAt},schedule,shortArchive:sorted(shortArchive),
  extendedArchive:sorted(extendedArchive),withdrawals:sorted(withdrawals),news,tournament};
}

export function compareSyntheticPublicMigration({scope,route,source,destination}={}){
 try{if(!record(scope)||Object.keys(scope).length!==2)invalid();checkedRoute(scope,route);}
 catch{return {ok:false,code:'unconfirmed-scope-or-route',different:[]};}
 let a,b;
 try{a=readSnapshot(scope,source,route);}catch{return {ok:false,code:'invalid-source',different:[]};}
 try{b=readSnapshot(scope,destination,route);}catch{return {ok:false,code:'invalid-destination',different:[]};}
 const different=parts.filter(k=>!equal(a[k],b[k]));
 return {ok:different.length===0,code:different.length?'public-content-differs':'matches',different};
}
