/* Separate bounded public media projection. No local IDs, notes, participants, or live credentials. */
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const text=(v,max,min=0)=>{if(typeof v!=='string'||v.length>max||v.trim().length<min)throw Error('Некорректный текст публикации');return v.trim();};
const integer=(v,max=999999)=>{if(!Number.isInteger(v)||v<0||v>max)throw Error('Некорректное число');return v;};
const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw Error('Некорректная дата');return v;};
const arr=(v,max)=>{const a=Array.isArray(v)?v:v&&typeof v==='object'?Object.keys(v).filter(k=>/^(0|[1-9]\d{0,2})$/.test(k)).sort((a,b)=>+a-+b).map(k=>v[k]):[];if(a.length>max)throw Error('Превышен предел публикации');return a;};
export const newsTypes={news:'Новости',announcement:'Анонс',achievement:'Достижение',result:'Итоги'};
export function newsProjection(r){
 if(!r||!id(r.publicId)||!Object.hasOwn(newsTypes,r.type))throw Error('Некорректная новость');
 return {publicId:r.publicId,type:r.type,title:text(r.title,120,1),body:text(r.body,2000,1),date:date(r.date)};
}
export function readPublicTournament(t){
 if(!t||!['league','knockout','groups'].includes(t.system)||!['volleyball','score'].includes(t.format))throw Error('Некорректный турнир');
 if(Object.hasOwn(t,'manual')&&(t.manual!==true||t.system!=='groups'))throw Error('Некорректная ручная таблица');
 const projected={name:text(t.name,200,1),system:t.system,format:t.format,...(t.manual===true?{manual:true}:{}),rows:arr(t.rows,32).map(r=>({name:text(r.name,200,1),...(r.own===true?{own:true}:{}),place:integer(r.place,32),group:integer(r.group,2),played:integer(r.played,32),won:integer(r.won,32),draw:integer(r.draw,32),lost:integer(r.lost,32),points:integer(r.points,1000)})),games:arr(t.games,500).map(g=>{
  if(!['finished','scheduled','waiting'].includes(g.status))throw Error('Некорректный статус игры');
  const time=text(g.time,5);if(time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('Некорректное время');
  const score=g.status==='finished'?text(g.score,9,1):null;if(score&&!/^\d{1,3}:\d{1,3}$/.test(score))throw Error('Некорректный счёт');
  return {round:integer(g.round,32),group:integer(g.group,2),a:text(g.a,200,1),b:text(g.b,200,1),date:g.date?date(g.date):'',time,venue:text(g.venue,200),status:g.status,...(score?{score}:{})};
 })};
 if(projected.manual&&projected.games.length){
  const teams=new Map(projected.rows.map(r=>[r.name,r.group])),pairs=new Set();
  if(projected.format!=='volleyball'||teams.size!==projected.rows.length)throw Error('Некорректные команды ручной таблицы');
  for(const g of projected.games){
   const key=JSON.stringify([g.a,g.b].sort());
   if(g.status!=='finished'||g.round!==0||![1,2].includes(g.group)||g.a===g.b||teams.get(g.a)!==g.group||teams.get(g.b)!==g.group||g.date||g.time||g.venue||!/^(3:[012]|[012]:3)$/.test(g.score)||pairs.has(key))throw Error('Некорректный результат ручной таблицы');
   pairs.add(key);
  }
 }
 return projected;
}
export function mediaProjection(raw){
 const news=arr(raw?.news,20).map(newsProjection);if(new Set(news.map(n=>n.publicId)).size!==news.length)throw Error('Повтор новости');
 return {schema:1,news:news.sort((a,b)=>b.date.localeCompare(a.date)||a.publicId.localeCompare(b.publicId)),...(raw?.tournament?{tournament:readPublicTournament(raw.tournament)}:{})};
}
export function mediaTarget(address){const u=new URL(address);if(u.protocol!=='https:'||u.username||u.password||u.port||!/^([a-z0-9-]+\.)+(firebaseio\.com|firebasedatabase\.app)$/.test(u.hostname)||!/^\/publicTeams\/[A-Za-z0-9_-]{1,100}\/[A-Za-z0-9_-]{1,100}\.json$/.test(u.pathname)||u.search||u.hash)throw Error('Некорректный адрес медиацентра');u.pathname=u.pathname.replace('/publicTeams/','/publicMedia/');return u.href;}
async function request(url,options,fetcher){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);try{const r=await fetcher(url,{cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal,...options});if(!r.ok)throw Object.assign(Error(r.status===412?'Публикация изменилась на другом устройстве':r.status===401||r.status===403?'Firebase отклонил доступ. Проверьте вход владельца, публикацию страницы команды и правила publicMedia':'Ошибка медиацентра '+r.status),{status:r.status});return {value:await r.json(),etag:r.headers.get('ETag')};}finally{clearTimeout(timer);}}

/** A server response is not a local draft: never silently drop unknown fields
 * or sparse collection entries before a confirmed replacement. Firebase may
 * omit an empty news collection or return contiguous numeric-key objects. */
function wireFields(value,required,optional=[]){
 if(!value||typeof value!=='object'||Array.isArray(value)||required.some(k=>!Object.hasOwn(value,k))||Object.keys(value).some(k=>!required.includes(k)&&!optional.includes(k)))throw Error('Некорректная структура медиацентра');
}
function wireArray(value,max){
 if(!value||typeof value!=='object')throw Error('Некорректная коллекция медиацентра');
 const keys=Object.keys(value);
 if(keys.length>max||keys.some((k,i)=>k!==String(i))||Array.isArray(value)&&value.length!==keys.length)throw Error('Некорректная коллекция медиацентра');
 return keys.map(k=>value[k]);
}
export function readMediaWire(raw){
 if(raw===null)return mediaProjection(null);
 wireFields(raw,['schema'],['news','tournament']);
 if(raw.schema!==1)throw Error('Неизвестная версия медиацентра');
 if(Object.hasOwn(raw,'news'))for(const row of wireArray(raw.news,20))wireFields(row,['publicId','type','title','body','date']);
 if(Object.hasOwn(raw,'tournament')){
  const t=raw.tournament;wireFields(t,['name','system','format','rows',...(t.manual===true?[]:['games'])],['manual',...(t.manual===true?['games']:[])]);
  const rows=wireArray(t.rows,32);for(const row of rows){wireFields(row,['name','place','group','played','won','draw','lost','points'],['own']);if(Object.hasOwn(row,'own')&&row.own!==true)throw Error('Некорректная отметка команды');}if(rows.filter(row=>row.own===true).length>1)throw Error('Выберите одну свою команду');
  for(const game of wireArray(t.games??[],500))wireFields(game,['round','group','a','b','date','time','venue','status',...(game?.status==='finished'?['score']:[])]);
 }
 return mediaProjection(raw);
}
function checkedMediaTarget(target){
 const u=new URL(target);
 if(!u.pathname.startsWith('/publicMedia/')||mediaTarget(u.href.replace('/publicMedia/','/publicTeams/'))!==u.href)throw Error('Некорректный адрес медиацентра');
 return u;
}
function ownerMediaTarget(target,token){
 const u=checkedMediaTarget(target);
 if(typeof token!=='string'||!token)throw Error('Нужна авторизация владельца');
 u.searchParams.set('auth',token);return u.href;
}
export async function readMediaVersion(target,fetcher=fetch,token=null){
 const url=token===null?checkedMediaTarget(target).href:ownerMediaTarget(target,token);
 const r=await request(url,{headers:{'X-Firebase-ETag':'true'}},fetcher);
 if(!r.etag)throw Error('Нет версии медиацентра');
 return {etag:r.etag,exists:r.value!==null,value:readMediaWire(r.value)};
}
export async function fetchPublicMedia(target,fetcher=fetch){
 const r=await request(checkedMediaTarget(target).href,{},fetcher);return readMediaWire(r.value);
}
/** Do not acknowledge a write just because its HTTP response succeeded. */
export async function writePublicMedia(target,value,token,etag,fetcher=fetch){
 if(typeof etag!=='string'||!etag)throw Error('Нужна авторизация и версия');
 const next=mediaProjection(value),url=ownerMediaTarget(target,token);
 await request(url,{method:'PUT',headers:{'If-Match':etag,'Content-Type':'application/json'},body:JSON.stringify(next,(key,value)=>Array.isArray(value)&&value.length===0?undefined:value)},fetcher);
 const after=await readMediaVersion(target,fetcher,token);
 if(!after.exists||JSON.stringify(after.value)!==JSON.stringify(next))throw Object.assign(Error('Не удалось подтвердить опубликованную версию медиацентра'),{status:412});
 return after;
}
/** Explicit CAS purge, including a retained hidden media node. No recreation. */
export async function removePublicMedia(target,token,etag,fetcher=fetch){
 if(typeof etag!=='string'||!etag)throw Error('Нужна авторизация и версия');
 const url=ownerMediaTarget(target,token);
 await request(url,{method:'DELETE',headers:{'If-Match':etag}},fetcher);
 const after=await readMediaVersion(target,fetcher,token);
 if(after.exists)throw Object.assign(Error('Не удалось подтвердить удаление медиацентра'),{status:412});
 return after;
}

/** Coaching staff uses a separate owner-scoped node. Old media viewers and
 * editors never see these cards as news and cannot overwrite them. */
const staffId=v=>typeof v==='string'&&/^coach_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const staffText=v=>{
 const value=text(v,80,1);
 if(/[\x00-\x1f\x7f]/.test(v)||!/^[A-Za-zÀ-ÖØ-öø-ÿĀ-žА-яЁёӘәӨөҮүҖҗҢңҺһ0-9 .,'’()—–-]{1,80}$/u.test(value))throw Error('Имя и должность должны быть однострочными; используйте обычные знаки названия.');
 return value;
};
const coachPhotoMaxBase64=32768,coachPhotoMaxDimension=256,coachPhotoMinDimension=48;
const photoError=()=>Error('Некорректная миниатюра тренера.');
const bytesText=(v,offset,len)=>String.fromCharCode(...v.subarray(offset,offset+len));
const little32=(v,i)=>v[i]+v[i+1]*256+v[i+2]*65536+v[i+3]*16777216;
function coachPhotoBase64(value){
 if(typeof value!=='string'||value.length<48||value.length>coachPhotoMaxBase64||!/^UklGR[A-Za-z0-9+/]+={0,2}$/.test(value)||value.length%4)throw photoError();
 const binary=atob(value),v=Uint8Array.from(binary,c=>c.charCodeAt(0)),length=little32(v,16);
 if(btoa(binary)!==value||bytesText(v,0,4)!=='RIFF'||bytesText(v,8,8)!=='WEBPVP8 '||little32(v,4)!==v.length-8||length<10||20+length+length%2!==v.length||v[20]&1||bytesText(v,23,3)!=='\x9d\x01\x2a')throw photoError();
 const dimensions=[(v[26]+v[27]*256)&16383,(v[28]+v[29]*256)&16383];
 if(dimensions.some(n=>n<coachPhotoMinDimension||n>coachPhotoMaxDimension))throw photoError();
 return value;
}
export function coachPhotoUrl(photo){
 try{return photo?.consentConfirmed===true?'data:image/webp;base64,'+coachPhotoBase64(photo.webp):'';}catch{return '';}
}
function simpleCoachWebp(source){
 const v=Uint8Array.from(atob(source),c=>c.charCodeAt(0));
 if(bytesText(v,0,4)!=='RIFF'||bytesText(v,8,4)!=='WEBP'||little32(v,4)!==v.length-8)throw photoError();
 // Browsers may add an ICC profile container even to a newly drawn opaque canvas.
 // Retain just the lossy bitmap chunk, dropping every metadata/extended chunk.
 for(let start=12;start+8<=v.length;){
  const length=little32(v,start+4),end=start+8+length+length%2;
  if(end>v.length)throw photoError();
  if(bytesText(v,start,4)==='VP8 '){
   const image=new Uint8Array(12+end-start),riffSize=image.length-8;
   if(image.length>24576)throw photoError();
   image.set(v.subarray(0,12));image.set(v.subarray(start,end),12);
   new DataView(image.buffer).setUint32(4,riffSize,true);
   return coachPhotoBase64(btoa(String.fromCharCode(...image)));
  }
  start=end;
 }
 throw photoError();
}
function inputPhotoDimensions(bytes,format){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(format==='image/png'&&bytes.length>=24&&bytesText(bytes,12,4)==='IHDR')
  return [view.getUint32(16),view.getUint32(20)];
 if(format==='image/webp'&&bytes.length>=30){
  const formatCode=bytesText(bytes,12,4);
  if(formatCode==='VP8X')return [24,27].map(i=>1+bytes[i]+256*bytes[i+1]+65536*bytes[i+2]);
  if(formatCode==='VP8 '&&bytesText(bytes,23,3)==='\x9d\x01\x2a')return [view.getUint16(26,true)&16383,view.getUint16(28,true)&16383];
  if(formatCode==='VP8L'&&bytes[20]===47){const packed=view.getUint32(21,true);return [1+(packed&16383),1+((packed>>>14)&16383)];}
 }
 if(format==='image/jpeg'){
  for(let i=2;i+4<bytes.length;){
   if(bytes[i++]!==255)break;
   while(bytes[i]===255)i++;
   const marker=bytes[i++];
   if(marker===0xda||marker===0xd9||i+1>=bytes.length)break;
   const length=view.getUint16(i);
   if(length<2||i+length>bytes.length)break;
   if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&length>=8)
    return [view.getUint16(i+5),view.getUint16(i+3)];
   i+=length;
  }
 }
 return [];
}
const coachSourceSize=(w,h)=>Number.isInteger(w)&&Number.isInteger(h)&&Math.min(w,h)>=coachPhotoMinDimension&&w*h<=24000000;
export async function prepareCoachPhoto(file,{doc=document,decode=globalThis.createImageBitmap}={}){
 if(!file||!Number.isInteger(file.size)||file.size<16||file.size>6*1024*1024)throw Error('Выберите JPG, PNG или WebP размером до 6 МБ.');
 const header=new Uint8Array(await file.arrayBuffer()),signature=bytesText(header,0,4);
 const format=header[0]===255&&header[1]===216&&header[2]===255?'image/jpeg':signature==='\x89PNG'&&bytesText(header,4,4)==='\r\n\x1a\n'?'image/png':signature==='RIFF'&&bytesText(header,8,4)==='WEBP'?'image/webp':'';
 if(!format||(file.type&&file.type!==format))throw Error('Содержимое файла не соответствует формату JPG, PNG или WebP.');
 if(!coachSourceSize(...inputPhotoDimensions(header,format)))throw Error('Фото должно быть не меньше 48×48 и не больше 24 мегапикселей.');
 if(typeof decode!=='function')throw Error('Для подготовки фото нужен актуальный браузер.');
 let image;try{image=await decode(file);}catch{throw Error('Не удалось прочитать изображение.');}
 const canvas=doc.createElement('canvas');
 try{
  if(!coachSourceSize(image.width,image.height))throw Error('Фото должно быть не меньше 48×48 и не больше 24 мегапикселей.');
  const crop=Math.min(image.width,image.height),side=Math.min(coachPhotoMaxDimension,crop);
  canvas.width=canvas.height=side;
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw photoError();
  ctx.fillStyle='#2c1a28';ctx.fillRect(0,0,side,side);
  ctx.drawImage(image,(image.width-crop)/2,(image.height-crop)/2,crop,crop,0,0,side,side);
  for(const quality of [.84,.72,.56,.42]){
   const encoded=canvas.toDataURL('image/webp',quality);
   if(!encoded.startsWith('data:image/webp;base64,'))break;
   try{return simpleCoachWebp(encoded.slice('data:image/webp;base64,'.length));}catch{}
  }
  throw Error('Не удалось подготовить WebP до 24 КБ. Попробуйте другое фото или актуальный Chromium.');
 }finally{image?.close?.();canvas.width=canvas.height=0;}
}
function coachPhotoProjection(photo){
 wireFields(photo,['consentConfirmed','webp']);
 if(photo.consentConfirmed!==true)throw photoError();
 return {consentConfirmed:true,webp:coachPhotoBase64(photo.webp)};
}
function coachProjection(r){
 if(!r||!staffId(r.publicId)||r.consentConfirmed!==true)throw Error('Проверьте карточку и согласие на её публикацию.');
 return {publicId:r.publicId,name:staffText(r.name),role:staffText(r.role),publishedOn:date(r.publishedOn),consentConfirmed:true,...(Object.hasOwn(r,'photo')?{photo:coachPhotoProjection(r.photo)}:{})};
}
export function readCoachingStaff(raw){
 if(raw==null)return {schema:1,coaches:[]};
 wireFields(raw,['schema'],['coaches']);
 if(raw.schema!==1)throw Error('Неизвестная версия списка тренеров.');
 const coaches=Object.hasOwn(raw,'coaches')?wireArray(raw.coaches,8).map(r=>{
  wireFields(r,['publicId','name','role','publishedOn','consentConfirmed'],['photo']);
  return coachProjection(r);
 }):[];
 if(new Set(coaches.map(r=>r.publicId)).size!==coaches.length)throw Error('Повтор карточки тренера.');
 return {schema:1,coaches:coaches.sort((a,b)=>a.publicId.localeCompare(b.publicId))};
}
export function planCoach(value,id,card){
 const current=readCoachingStaff(value);
 if(!staffId(id))throw Error('Неверный код карточки.');
 const coaches=current.coaches.filter(r=>r.publicId!==id);
 if(card!==null)coaches.push(coachProjection({...card,publicId:id}));
 return readCoachingStaff({schema:1,coaches});
}
export function coachingStaffTarget(address){
 return mediaTarget(address).replace('/publicMedia/','/publicCoachingStaff/');
}
function checkedStaffTarget(target,token=null){
 const u=new URL(target);
 if(!u.pathname.startsWith('/publicCoachingStaff/')||coachingStaffTarget(u.href.replace('/publicCoachingStaff/','/publicTeams/'))!==u.href)throw Error('Некорректный адрес списка тренеров.');
 if(token!==null){
  if(typeof token!=='string'||!token)throw Error('Нужна авторизация владельца.');
  u.searchParams.set('auth',token);
 }
 return u.href;
}
export async function fetchPublicCoachingStaff(target,fetcher=fetch){
 const {value}=await request(checkedStaffTarget(target),{credentials:'omit',redirect:'error'},fetcher);
 // Invalid or revoked portrait never hides valid textual cards.
 const projected=value?.coaches&&typeof value.coaches==='object'?Object.fromEntries(Object.entries(value.coaches).map(([id,row])=>{
  if(!row||!Object.hasOwn(row,'photo'))return [id,row];
  const {photo,...rest}=row,photoUrl=coachPhotoUrl(photo),safe=photoUrl&&Object.keys(photo).length===2;
  return [id,safe?row:rest];
 })):null;
 return readCoachingStaff(projected?{...value,coaches:projected}:value).coaches.map(({name,role,photo})=>({name,role,...(photo?{photoUrl:coachPhotoUrl(photo)}:{})}));
}
export async function readCoachingStaffVersion(target,token,fetcher=fetch){
 if(typeof token!=='string'||!token)throw Error('Нужна авторизация владельца.');
 const {value,etag}=await request(checkedStaffTarget(target,token),{headers:{'X-Firebase-ETag':'true'}},fetcher);
 if(!etag)throw Error('Не получена версия списка тренеров.');
 return {value:readCoachingStaff(value),etag};
}
export async function writeCoachingStaff(target,value,token,etag,fetcher=fetch){
 if(typeof token!=='string'||!token||typeof etag!=='string'||!etag)throw Error('Нужна авторизация и версия.');
 const next=readCoachingStaff(value),url=checkedStaffTarget(target,token);
 // Keep an empty schema as a real record; deletion never recreates withdrawn rows.
 const body=JSON.stringify(next.coaches.length?next:{schema:1});
 await request(url,{method:'PUT',headers:{'If-Match':etag,'Content-Type':'application/json'},body},fetcher);
 const after=await readCoachingStaffVersion(target,token,fetcher);
 if(JSON.stringify(after.value)!==JSON.stringify(next))throw Object.assign(Error('Не удалось подтвердить опубликованный список тренеров.'),{status:412});
 return after;
}
/** Build the exact public replacement before operator confirmation. */
export function planMediaNews(value,draft){
 const current=readMediaWire(value),item=newsProjection(draft),previous=current.news.find(n=>n.publicId===item.publicId)||null;
 const next=mediaProjection({...current,news:[item,...current.news.filter(n=>n.publicId!==item.publicId)]});
 return {previous,item,next,changed:!previous||JSON.stringify(previous)!==JSON.stringify(item)};
}
export function planMediaTournament(value,tournament){
 const current=readMediaWire(value),item=readPublicTournament(tournament);
 return {previous:current.tournament||null,item,next:mediaProjection({...current,tournament:item}),changed:JSON.stringify(current.tournament||null)!==JSON.stringify(item)};
}

/** The local draft is never sent automatically; unread is not unpublished. */
export function newsDraftStatus(draft,version){
 const item=newsProjection(draft);
 if(!version)return 'unknown';
 const old=readMediaWire(version.value).news.find(n=>n.publicId===item.publicId);
 return !old?'local':JSON.stringify(old)===JSON.stringify(item)?'published':'changed';
}

/** Portable public-only recovery snapshot, bound to the exact portal.
 * Checksum detects accidental corruption, not a malicious file author. */
async function mediaBackupDigest(value){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function createMediaBackup(address,version){
 const target=mediaTarget(address);
 if(!version||typeof version.exists!=='boolean'||typeof version.etag!=='string'||!version.etag)throw Error('Сначала получите серверную версию');
 const value=readMediaWire(version.value);
 if(!version.exists&&(value.news.length||value.tournament))throw Error('Некорректная версия медиацентра');
 const payload={format:'teachapp-public-media-backup',schema:1,target,exists:version.exists,value};
 return {...payload,sha256:await mediaBackupDigest(payload)};
}
export async function verifyMediaBackup(address,backup){
 wireFields(backup,['format','schema','target','exists','value','sha256']);
 if(backup.format!=='teachapp-public-media-backup'||backup.schema!==1||backup.target!==mediaTarget(address)||typeof backup.exists!=='boolean'||typeof backup.sha256!=='string'||!/^[a-f0-9]{64}$/.test(backup.sha256))throw Error('Некорректная копия или другой портал');
 const value=readMediaWire(backup.value);
 if(!backup.exists&&(value.news.length||value.tournament))throw Error('Некорректная пустая копия');
 const payload={format:backup.format,schema:1,target:backup.target,exists:backup.exists,value};
 if(await mediaBackupDigest(payload)!==backup.sha256)throw Error('Контрольная сумма копии не совпадает');
 return payload;
}
/** Restore is additive only. Never overwrite a changed public ID or tournament,
 * silently truncate at the 20-news limit, or purge from an empty backup. */
export async function planMediaRecovery(address,version,backup){
 if(!version||typeof version.etag!=='string'||!version.etag)throw Error('Сначала получите серверную версию');
 const saved=await verifyMediaBackup(address,backup),current=readMediaWire(version.value);
 const news=current.news.slice(),added=[],conflicts=[];
 for(const item of saved.value.news){
  const old=news.find(n=>n.publicId===item.publicId);
  if(!old){news.push(item);added.push(item);}
  else if(JSON.stringify(old)!==JSON.stringify(item))conflicts.push(item.publicId);
 }
 const tournamentConflict=!!(current.tournament&&saved.value.tournament&&JSON.stringify(current.tournament)!==JSON.stringify(saved.value.tournament));
 const addTournament=!current.tournament&&!!saved.value.tournament;
 const blocked=conflicts.length>0||tournamentConflict||news.length>20;
 return {added,conflicts,tournamentConflict,addTournament,overLimit:news.length>20,changed:!blocked&&(added.length>0||addTournament),next:blocked?null:mediaProjection({news,tournament:current.tournament||saved.value.tournament})};
}
