// Candidate metadata projection, separate from the legacy score-only archive.
// Nothing is inferred from dates, display names, a roster or private match tags.
import {archiveKey,archiveProjection} from '../../js/public-archive.js';

const publicId=/^[A-Za-z0-9_-]{1,100}$/;
const resultKey=/^\d{16}_[A-Za-z0-9_-]{1,100}$/;
const fields=(value,names)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===names.length&&names.every(name=>Object.hasOwn(value,name));
function checkTournament(t){
 if(!fields(t,['id','name'])||typeof t.id!=='string'||!publicId.test(t.id)||typeof t.name!=='string'||
   !t.name.trim()||t.name.length>100||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(t.name))throw Error('Некорректный публичный турнир');
 return {id:t.id,name:t.name.trim()};
}
export function archiveTournamentLink(row,tournament,{confirmed=false}={}){
 if(confirmed!==true)throw Error('Подтвердите публикацию связи с турниром');
 const result=archiveProjection(row);
 if(/^(?:test|rehearsal)[_-]/i.test(result.id))throw Error('Тестовый результат не публикуется');
 return {resultKey:archiveKey(result),tournament:checkTournament(tournament)};
}

/** Accept only complete, unambiguous records; match by public archive key. */
export function archiveTournamentIndex(raw){
 if(!fields(raw,['version','links'])||raw.version!==1||!Array.isArray(raw.links)||raw.links.length>200)
  throw Error('Некорректный каталог связей');
 const links=new Map(),names=new Map();
 for(const link of raw.links){
  if(!fields(link,['resultKey','tournament'])||typeof link.resultKey!=='string'||!resultKey.test(link.resultKey)||
     /^(?:test|rehearsal)[_-]/i.test(link.resultKey.slice(17))||links.has(link.resultKey))
   throw Error('Неоднозначная связь результата');
  const tournament=checkTournament(link.tournament);
  if(names.has(tournament.id)&&names.get(tournament.id)!==tournament.name)throw Error('Неоднозначное имя турнира');
  names.set(tournament.id,tournament.name);
  links.set(link.resultKey,tournament);
 }
 return links;
}
export function tournamentArchiveView(rows,links,{tournament='all'}={}){
 const options=new Map(),matches=[];
 for(const row of rows){
  let value=null;
  try{
   const key=archiveKey(row);
   if(row.archiveKey==null||row.archiveKey===key)value=links.get(key)??null;
  }catch{}
  if(value)options.set(value.id,value);
  if(tournament==='all'||value?.id===tournament)matches.push({row,tournament:value});
 }
 return {matches,options:[...options.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru')||a.id.localeCompare(b.id))};
}
