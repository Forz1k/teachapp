/* Coach-only local derivatives. No public/network/export path. */
export const portraitWidths=Object.freeze([96,256,512,1024]);
export const portraitMaxBytes=8*1024*1024;
const maxPixels=16_000_000,maxSide=6000;
export const portraitVariantMaxBytes=768*1024;
const formats=['image/jpeg','image/png','image/webp'];
const reject=()=>{throw Error('Нужен корректный статичный JPEG, PNG или WebP.');};
const dimensions=(type,width,height)=>{
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>maxSide||height>maxSide||width*height>maxPixels)
  throw Error('Размер изображения превышает допустимый предел.');
 return {type,width,height};
};
const str=(a,i,n)=>String.fromCharCode(...a.subarray(i,i+n));
export function inspectPortrait(bytes,{encoded=false}={}){
 if(!(bytes instanceof Uint8Array)||bytes.length<12||bytes.length>portraitMaxBytes)reject();
 const n=bytes.length,d=new DataView(bytes.buffer,bytes.byteOffset,n);
 if(str(bytes,0,4)==='RIFF'&&str(bytes,8,4)==='WEBP'){
  if(d.getUint32(4,true)!==n-8)reject();
  let extended=null,frame=null,pos=12;
  for(;pos+8<=n;){
   const kind=str(bytes,pos,4),len=d.getUint32(pos+4,true),b=pos+8;
   if(b+len+(len%2)>n)reject();
   if(['ANIM','ANMF'].includes(kind)||(encoded&&!['VP8X','ALPH','VP8 ','VP8L'].includes(kind)))reject();
   if(kind==='VP8X'){
    // VP8X flags: ICC (32), alpha (16), EXIF (8), XMP (4), animated (2).
    if(extended||len!==10||(bytes[b]&(encoded?(32|8|4|2):2)))reject();
    const length=i=>1+(bytes[i]|bytes[i+1]<<8|bytes[i+2]<<16);
    extended=dimensions('image/webp',length(b+4),length(b+7));
   }else if(kind==='VP8 '||kind==='VP8L'){
    if(frame)reject();
    if(kind==='VP8 '){
     if(len<10||(bytes[b]&1)!==0||bytes[b+3]!==157||bytes[b+4]!==1||bytes[b+5]!==42)reject();
     frame=dimensions('image/webp',d.getUint16(b+6,true)&16383,d.getUint16(b+8,true)&16383);
    }else{
     if(len<5||bytes[b]!==47)reject();
     const bits=d.getUint32(b+1,true);
     frame=dimensions('image/webp',(bits&16383)+1,((bits>>>14)&16383)+1);
    }
   }
   pos=b+len+(len%2);
  }
  if(pos!==n||!frame||extended&&(frame.width!==extended.width||frame.height!==extended.height))reject();
  return frame;
 }
 if(encoded)reject();
 if(bytes[0]===137&&str(bytes,1,7)==='PNG\r\n\u001a\n'){
  if(n<33||d.getUint32(8)!==13||str(bytes,12,4)!=='IHDR')reject();
  const result=dimensions('image/png',d.getUint32(16),d.getUint32(20));
  for(let pos=33;pos+12<=n;){
   const size=d.getUint32(pos),kind=str(bytes,pos+4,4);
   if(pos+12+size>n||kind==='acTL')reject();
   if(kind==='IEND')return size===0&&pos+12===n?result:reject();
   pos+=12+size;
  }
  reject();
 }
 if(bytes[0]===255&&bytes[1]===216){
  for(let pos=2;pos+3<n;){
   if(bytes[pos++]!==255)reject();
   while(pos<n&&bytes[pos]===255)pos++;
   if(pos+2>=n)break;
   const mark=bytes[pos++],size=d.getUint16(pos);
   if(mark===218||mark===217||size<2||pos+size>n)reject();
   if((mark>=192&&mark<=195)||[197,198,199,201,202,203,205,206,207].includes(mark)){
    if(size<8)reject();
    return dimensions('image/jpeg',d.getUint16(pos+5),d.getUint16(pos+3));
   }
   pos+=size;
  }
 }
 reject();
}
// Some canvas encoders include an sRGB ICC chunk. Keep only the rendered
// still image chunks and clear extension flags for omitted metadata.
export function stripCanvasWebpMetadata(bytes){
 const info=inspectPortrait(bytes);
 if(info.type!=='image/webp')reject();
 const allowed=new Set(['VP8X','ALPH','VP8 ','VP8L']);
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),parts=[];
 let size=12;
 for(let p=12;p+8<=bytes.length;){
  const n=d.getUint32(p+4,true),end=p+8+n+(n%2),name=str(bytes,p,4);
  if(allowed.has(name)){
   const part=bytes.slice(p,end);
   if(name==='VP8X')part[8]&=16;
   parts.push(part);size+=part.length;
  }
  p=end;
 }
 const result=new Uint8Array(size);result.set(bytes.subarray(0,12));
 new DataView(result.buffer).setUint32(4,size-8,true);
 let pos=12;for(const chunk of parts){result.set(chunk,pos);pos+=chunk.length;}
 inspectPortrait(result,{encoded:true});return result;
}
export function normalizePortraitCrop({x=50,y=40,zoom=100}={}){
 const valid=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
 if(!valid(x,0,100)||!valid(y,0,100)||!valid(zoom,100,200))throw Error('Некорректное кадрирование.');
 return {x,y,zoom};
}
export function portraitSourceRect(width,height,crop={},aspect=4/5){
 const {x,y,zoom}=normalizePortraitCrop(crop);
 if(![width,height,aspect].every(v=>Number.isFinite(v)&&v>0))throw Error('Некорректные размеры.');
 const w=Math.min(width,height*aspect)*100/zoom,h=w/aspect;
 return {x:(width-w)*x/100,y:(height-h)*y/100,width:w,height:h};
}
export const portraitFrames=Object.freeze({
 chip:Object.freeze({label:'В составе',width:320,height:200,y:20}),
 profile:Object.freeze({label:'Профиль',width:512,height:640,y:40}),
 action:Object.freeze({label:'Событие',width:512,height:320,y:20}),
 award:Object.freeze({label:'MVP',width:1024,height:1280,y:36})
});
export function normalizePortraitFrames(crops={}){
 if(!crops||typeof crops!=='object'||Array.isArray(crops)||Object.keys(crops).some(k=>!Object.hasOwn(portraitFrames,k)))
  throw Error('Неизвестный формат кадра.');
 return Object.fromEntries(Object.entries(portraitFrames).map(([k,f])=>[k,normalizePortraitCrop(crops[k]??{y:f.y})]));
}
export function localPortraitFrame(record,slot){
 if(!Object.hasOwn(portraitFrames,slot))return undefined;
 return record?.frames?.[slot]??record?.variants?.find(v=>v.width===portraitFrames[slot].width)
  ??record?.variants?.find(v=>v.width===256);
}
async function decodePortrait(file,decode){
 if(typeof file?.arrayBuffer!=='function'||!Number.isInteger(file.size)||file.size<12||file.size>portraitMaxBytes)
  throw Error('Выберите изображение до 8 МБ.');
 const source=await file.arrayBuffer();
 if(source.byteLength!==file.size)reject();
 const {type}=inspectPortrait(new Uint8Array(source));
 if(file.type&&(!formats.includes(file.type)||file.type!==type))reject();
 const bitmap=await decode(new Blob([source],{type}),{imageOrientation:'from-image'});
 try{dimensions(type,bitmap.width,bitmap.height);return {bitmap,type};}
 catch(e){bitmap.close?.();throw e;}
}
async function paintPortrait(canvas,bitmap,type,rect,width,height){
 canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext('2d',{alpha:type!=='image/jpeg'});
 if(!ctx)throw Error('Обработка изображения недоступна.');
 if(type==='image/jpeg'){ctx.fillStyle='#111c30';ctx.fillRect(0,0,width,height);}
 ctx.drawImage(bitmap,rect.x,rect.y,rect.width,rect.height,0,0,width,height);
 const blob=await new Promise(r=>canvas.toBlob(r,'image/webp',0.84));
 if(blob?.type!=='image/webp'||blob.size>portraitVariantMaxBytes)throw Error('Браузер не создал подходящее изображение WebP.');
 const bytes=stripCanvasWebpMetadata(new Uint8Array(await blob.arrayBuffer())),info=inspectPortrait(bytes,{encoded:true});
 if(info.width!==width||info.height!==height)reject();
 return {width,height,blob:new Blob([bytes],{type:'image/webp'})};
}
export async function preparePortraitPreview(file,{decode=(b,o)=>createImageBitmap(b,o),canvas=()=>document.createElement('canvas')}={}){
 const {bitmap,type}=await decodePortrait(file,decode);
 try{
  const w=bitmap.width,h=bitmap.height,ratio=Math.min(1,768/Math.max(w,h));
  return await paintPortrait(canvas(),bitmap,type,{x:0,y:0,width:w,height:h},Math.max(1,Math.round(w*ratio)),Math.max(1,Math.round(h*ratio)));
 }finally{bitmap.close?.();}
}
export async function makeCoachPortrait(file,{crop={},frameCrops,preview=false,decode=(b,o)=>createImageBitmap(b,o),canvas=()=>document.createElement('canvas')}={}){
 const crops=frameCrops==null?null:normalizePortraitFrames(frameCrops),selection=crops?.profile??normalizePortraitCrop(crop);
 const {bitmap,type}=await decodePortrait(file,decode),variants=[];
 try{
  const c=canvas(),rect=portraitSourceRect(bitmap.width,bitmap.height,selection);
  for(const width of preview?[256]:portraitWidths)variants.push(await paintPortrait(c,bitmap,type,rect,width,width*5/4));
  if(!crops||preview)return {crop:selection,variants};
  const frames={};
  for(const key of ['chip','action','award']){
   const {width,height}=portraitFrames[key],area=portraitSourceRect(bitmap.width,bitmap.height,crops[key],width/height);
   frames[key]=await paintPortrait(c,bitmap,type,area,width,height);
  }
  return {crop:selection,variants,frameCrops:crops,frames};
 }finally{bitmap.close?.();}
}

const key=(team,player)=>{
 if(team?.archived!==false||player?.archived!==false||typeof team?.id!=='string'||!team.id||team.id==='test-rehearsal'||typeof player?.id!=='string'||!player.id||player.teamId!==team.id)
  throw Error('Выберите игрока действующей команды.');
 return JSON.stringify([team.id,player.id]);
};
export function coachPortraitRepository({indexedDB=globalThis.indexedDB,permitted=()=>false}={}){
 const run=async(mode,f)=>{
  if(!permitted()||!indexedDB)throw Error('Локальное хранилище фотографий недоступно.');
  const db=await new Promise((ok,fail)=>{
   const open=indexedDB.open('teachapp-coach-portraits',1);
   open.onupgradeneeded=()=>open.result.createObjectStore('portraits');
   open.onerror=()=>fail(open.error);
   open.onsuccess=()=>ok(open.result);
  });
  db.onversionchange=()=>db.close();
  try{
   if(!permitted())throw Error('Доступ к локальному редактору закрыт.');
   return await new Promise((ok,fail)=>{
    const tx=db.transaction('portraits',mode),req=f(tx.objectStore('portraits'));
    tx.oncomplete=()=>ok(req.result);
    tx.onabort=()=>fail(tx.error??Error('Операция отменена.'));
    tx.onerror=event=>fail(event.target?.error??tx.error??Error('Операция отменена.'));
   });
  }finally{db.close();}
 };
 // WebKit can leave an IndexedDB write pending when a structured clone
 // contains several canvas-encoded Blobs. Persist only validated WebP bytes
 // and recreate Blobs for display; existing Blob rows remain readable.
 const displayVariant=({bytes,blob,width,height})=>({width,height,blob:bytes instanceof ArrayBuffer?new Blob([bytes],{type:'image/webp'}):blob});
 const forDisplay=value=>value?{...value,variants:value.variants.map(displayVariant),
  ...(value.frames?{frames:Object.fromEntries(Object.entries(value.frames).map(([key,v])=>[key,displayVariant(v)]))}:{})
 }:value;
 const encode=async(item,width,height)=>{
  if(item?.width!==width||item.height!==height||item.blob?.type!=='image/webp'||item.blob.size>portraitVariantMaxBytes)reject();
  const bytes=await item.blob.arrayBuffer(),info=inspectPortrait(new Uint8Array(bytes),{encoded:true});
  if(info.width!==width||info.height!==height)reject();
  return {width,height,bytes};
 };
 async function encodeRecord(prepared){
   const crop=normalizePortraitCrop(prepared?.crop);
   if(prepared?.variants?.length!==portraitWidths.length)reject();
   const variants=[];
   for(const [i,width] of portraitWidths.entries())variants.push(await encode(prepared.variants[i],width,width*5/4));
   const value={schema:1,visibility:'private',crop,variants};
   if(prepared.frameCrops||prepared.frames){
    value.frameCrops=normalizePortraitFrames(prepared.frameCrops);
    if(['x','y','zoom'].some(k=>value.frameCrops.profile[k]!==crop[k]))reject();
    value.frames={};
    const keys=['chip','action','award'];
    if(Object.keys(prepared.frames??{}).sort().join(',')!==keys.slice().sort().join(','))reject();
    for(const k of keys){const {width,height}=portraitFrames[k];value.frames[k]=await encode(prepared.frames[k],width,height);}
   }
   return value;
 }
 return {
  read:async(team,player)=>{const id=key(team,player),value=await run('readonly',s=>s.get(id));if(!permitted())throw Error('Доступ к локальному редактору закрыт.');return forDisplay(value);},
  remove:(team,player)=>{const id=key(team,player);return run('readwrite',s=>s.delete(id));},
  async addIfAbsent(team,player,prepared){
   const id=key(team,player),value=await encodeRecord(prepared);
   // add(), not a read followed by put(): the same slot may have changed
   // while the copy was being authenticated or encoded.
   await run('readwrite',s=>s.add(value,id));
   return forDisplay(value);
  },
  async replace(team,player,prepared){
   const id=key(team,player),value=await encodeRecord(prepared);
   await run('readwrite',s=>s.put(value,id));
   return forDisplay(value);
  }
 };
}
