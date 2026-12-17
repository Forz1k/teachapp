/* One portrait only. Closed rehearsal: no public publisher, credentials,
 * network transport, source file, consent, or legacy store migration. */
import {decryptBackup,encryptBackup,encryptedEnvelopeBytes} from '../js/privacy.js';
import {coachPortraitRepository,portraitVariantMaxBytes,portraitWidths,portraitFrames,normalizePortraitFrames,normalizePortraitCrop,inspectPortrait} from '../js/coach-portraits.js';
const app='teachapp-private-portrait-lab',version=1,maxFile=10*1024*1024;
const invalid=()=>Error('Некорректная или чужая копия локального портрета.');
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=x=>typeof x==='string'&&x.length>=1&&x.length<=200;
const bind=(team,player)=>{
 if(!(id(team?.id)&&id(player?.id)&&team.id===player.teamId&&!team.archived&&!player.archived))throw invalid();
 return [team.id,player.id];
};
async function pack({width,height,blob}){
 if(blob?.type!=='image/webp'||blob.size>portraitVariantMaxBytes)throw invalid();
 const bytes=new Uint8Array(await blob.arrayBuffer());let binary='';
 for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return {width,height,data:btoa(binary)};
}
function unpack(v){
 if(!exact(v,['width','height','data'])||typeof v.data!=='string'||v.data.length<16||v.data.length>Math.ceil(portraitVariantMaxBytes/3)*4||v.data.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(v.data))throw invalid();
 const bytes=Uint8Array.from(atob(v.data),c=>c.charCodeAt(0));
 if(bytes.length>portraitVariantMaxBytes)throw invalid();
 return bytes;
}
// Shared LAB codec for encrypted files and isolated encrypted-at-rest
// storage. Only bounded normalized derivatives cross either boundary.
export async function packLabPortrait(prepared){
 if(!Array.isArray(prepared?.variants)||prepared.variants.length!==portraitWidths.length||
    prepared.frames&&!exact(prepared.frames,['chip','action','award']))throw invalid();
 const row=await Promise.all(prepared.variants.map(pack)),frames=prepared.frames?Object.fromEntries(await Promise.all(Object.entries(prepared.frames).map(async([k,v])=>[k,await pack(v)]))):null;
 const data={crop:prepared?.crop,variants:row,...(frames?{frameCrops:prepared.frameCrops,frames}:{})};
 openLabPortrait(data);return data;
}
export function openLabPortrait(row){
 const hasFrames=row&&Object.hasOwn(row,'frames'),frameKeys=['chip','action','award'];
 if(!exact(row,hasFrames?['crop','variants','frameCrops','frames']:['crop','variants'])||!Array.isArray(row.variants)||row.variants.length!==portraitWidths.length||
    hasFrames&&(!exact(row.frames,frameKeys)||!exact(row.frameCrops,[...frameKeys,'profile'])))throw invalid();
 const checked=(record,width,height)=>{
  const bytes=unpack(record),info=inspectPortrait(bytes,{encoded:true});
  if(info.width!==width||info.height!==height||record.width!==width||record.height!==height)throw invalid();
  return {width,height,blob:new Blob([bytes],{type:'image/webp'})};
 };
 const crop=normalizePortraitCrop(row.crop),variants=row.variants.map((v,i)=>checked(v,portraitWidths[i],portraitWidths[i]*5/4));
 if(!hasFrames)return {crop,variants};
 const frameCrops=normalizePortraitFrames(row.frameCrops);
 if(['x','y','zoom'].some(key=>crop[key]!==frameCrops.profile[key]))throw invalid();
 return {crop,variants,frameCrops,frames:Object.fromEntries(frameKeys.map(k=>[k,checked(row.frames[k],portraitFrames[k].width,portraitFrames[k].height)]))};
}
export function coachPortraitRecoveryLab({indexedDB,permitted=()=>false}={}){
 const repo=coachPortraitRepository({indexedDB,permitted});
 const guard=()=>{if(!permitted())throw Error('Доступ к копии закрыт.');};
 const context=(team,player,password)=>{
  guard();if(typeof password!=='string'||password.length<12||password.length>1024)throw Error('Используйте независимый пароль не короче 12 символов.');
  return bind(team,player);
 };
 return {
  async export({team,player,password}={}){
   const ids=context(team,player,password),row=await repo.read(team,player);guard();
   if(!row||row.visibility!=='private'||row.schema!==1)throw invalid();
   const payload={app,version,ids,portrait:await packLabPortrait(row)};
   if(encryptedEnvelopeBytes(payload)>maxFile)throw invalid();
   guard();const envelope=await encryptBackup(payload,password);guard();
   return JSON.stringify(envelope);
  },
  async restore({team,player,password,file,confirmed=false}={}){
   const ids=context(team,player,password);
   if(confirmed!==true||typeof file!=='string'||file.length>maxFile)throw invalid();
   const data=await decryptBackup(JSON.parse(file),password);guard();
   if(!exact(data,['app','version','ids','portrait'])||data.app!==app||data.version!==version||!Array.isArray(data.ids)||data.ids.length!==2||data.ids.some((v,i)=>v!==ids[i]))throw invalid();
   const prepared=openLabPortrait(data.portrait);
   guard();await repo.addIfAbsent(team,player,prepared);
   return {restored:true,visibility:'private'};
  }
 };
}
