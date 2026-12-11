// Candidate metadata projection, separate from the legacy score-only archive.
// Nothing is inferred from dates, display names, a roster or private match tags.
import {archiveKey,archiveProjection,archiveTarget} from './public-archive.js';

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
export function tournamentArchiveView(rows,links,{tournament=null}={}){
 const options=new Map(),matches=[];
 for(const row of rows){
  let value=null;
  try{
   const key=archiveKey(row);
   if(row.archiveKey==null||row.archiveKey===key)value=links.get(key)??null;
  }catch{}
  if(value)options.set(value.id,value);
  if(tournament===null||value?.id===tournament)matches.push({row,tournament:value});
 }
 return {matches,options:[...options.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru')||a.id.localeCompare(b.id))};
}

function scope(address){
 // Use the archive URL validator for the same portal binding.
 return new URL(archiveTarget(address));
}
function endpoint(address,id){
 if(typeof id!=='string'||!publicId.test(id))throw Error('Некорректный ID результата');
 const u=scope(address);
 u.pathname=u.pathname.replace('/publicMatchArchive/','/publicMatchTournaments/').replace(/\.json$/,'/'+id+'.json');
 return u;
}
async function request(fetcher,url,options={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
 try{
  const response=await fetcher(url,{...options,signal:controller.signal,cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
  if(!response.ok)throw Object.assign(Error('Связь с турниром: запрос не подтверждён'),{status:response.status});
  return {value:response.status===204?null:await response.json(),etag:response.headers.get('ETag')};
 }finally{clearTimeout(timer);}
}
function parseLink(raw,id){
 if(raw===null)return null;
 if(!fields(raw,['version','resultKey','tournament'])||raw.version!==1||typeof raw.resultKey!=='string'||raw.resultKey.slice(17)!==id)
  throw Error('Некорректная связь с турниром');
 const {resultKey,tournament}=raw;
 const index=archiveTournamentIndex({version:1,links:[{resultKey,tournament}]});
 return {version:1,resultKey,tournament:index.get(resultKey)};
}
export async function supportsArchiveTournamentLinks(address,fetcher=fetch){
 const url=new URL('/publicPortalCapabilities/archiveTournamentLinks.json',scope(address));
 try{return (await request(fetcher,url.href)).value===true;}
 catch{return false;}
}
export async function fetchArchiveTournamentLink(address,row,{fetcher=fetch}={}){
 const value=archiveProjection(row),key=archiveKey(value);
 if(/^(?:test|rehearsal)[_-]/i.test(value.id)||row.archiveKey!=null&&row.archiveKey!==key)return null;
 const url=endpoint(address,value.id);
 try{
  const link=parseLink((await request(fetcher,url.href)).value,value.id);
  return link?.resultKey===key?link:null;
 }catch(error){if([401,403,404].includes(error.status))return null;throw error;}
}
const ownerVersions=new WeakMap();
export async function readArchiveTournamentVersion(address,id,{token,fetcher=fetch}={}){
 const url=endpoint(address,id);
 if(typeof token!=='string'||!token)throw Error('Нужен вход владельца');
 if(!await supportsArchiveTournamentLinks(address,fetcher))return null;
 url.searchParams.set('auth',token);
 const {value,etag}=await request(fetcher,url.href,{headers:{'X-Firebase-ETag':'true'}});
 if(typeof etag!=='string'||!etag)throw Error('Нет подтверждённой версии связи');
 const link=parseLink(value,id);
 if(link)Object.freeze(link.tournament),Object.freeze(link);
 const version=Object.freeze({value:link,etag});
 url.search='';
 ownerVersions.set(version,url.href);
 return version;
}
export async function saveArchiveTournamentLink(address,row,tournament,{expected,confirmed=false,token,fetcher=fetch}={}){
 const {id}=archiveProjection(row),url=endpoint(address,id);
 if(confirmed!==true||ownerVersions.get(expected)!==url.href||typeof token!=='string'||!token)
  throw Error('Нужна подтверждённая связь, версия и вход владельца');
 const next=tournament===null?null:{version:1,...archiveTournamentLink(row,tournament,{confirmed})};
 if(!await supportsArchiveTournamentLinks(address,fetcher))throw Error('Сервер не поддерживает связи с турнирами');
 url.searchParams.set('auth',token);
 const method=next===null?'DELETE':'PUT';
 await request(fetcher,url.href,{method,headers:{'If-Match':expected.etag,'Content-Type':'application/json'},...(next===null?{}:{body:JSON.stringify(next)})});
 const received=await readArchiveTournamentVersion(address,id,{token,fetcher});
 if(!received||JSON.stringify(received.value)!==JSON.stringify(next))
  throw Object.assign(Error('Не удалось подтвердить связь с турниром'),{status:412});
 return received;
}

export const archiveTournamentLimit=40;
/** Read a bounded set of exact public result IDs, with no background polling. */
export async function fetchArchiveTournamentLinks(address,rows,{fetcher=fetch}={}){
 const batch=[...new Map(rows.map(row=>[row.id,row])).values()].slice(0,archiveTournamentLimit);
 const links=[];
 let cursor=0;
 await Promise.all(Array.from({length:Math.min(4,batch.length)},async()=>{
  while(cursor<batch.length){
   const recorded=await fetchArchiveTournamentLink(address,batch[cursor++],{fetcher});
   if(recorded){const {resultKey,tournament}=recorded;links.push({resultKey,tournament});}
  }
 }));
 return archiveTournamentIndex({version:1,links});
}
