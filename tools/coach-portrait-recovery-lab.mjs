/* One portrait only. Closed rehearsal: no public publisher, credentials,
 * network transport, source file, consent, or legacy store migration. */
import {decryptBackup,encryptBackup,encryptedEnvelopeBytes} from '../js/privacy.js';
import {coachPortraitRepository,portraitVariantMaxBytes} from '../js/coach-portraits.js';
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
 return {width:v.width,height:v.height,blob:new Blob([bytes],{type:'image/webp'})};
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
   const variants=await Promise.all(row.variants.map(pack)),frames=row.frames?Object.fromEntries(await Promise.all(Object.entries(row.frames).map(async([k,v])=>[k,await pack(v)]))):null;
   const payload={app,version,ids,portrait:{crop:row.crop,variants,...(frames?{frameCrops:row.frameCrops,frames}:{})}};
   if(encryptedEnvelopeBytes(payload)>maxFile)throw invalid();
   guard();const envelope=await encryptBackup(payload,password);guard();
   return JSON.stringify(envelope);
  },
  async restore({team,player,password,file,confirmed=false}={}){
   const ids=context(team,player,password);
   if(confirmed!==true||typeof file!=='string'||file.length>maxFile)throw invalid();
   const data=await decryptBackup(JSON.parse(file),password);guard();
   const row=data?.portrait,hasFrames=row&&Object.hasOwn(row,'frames');
   if(!exact(data,['app','version','ids','portrait'])||data.app!==app||data.version!==version||!Array.isArray(data.ids)||data.ids.length!==2||data.ids.some((v,i)=>v!==ids[i])||
      !exact(row,hasFrames?['crop','variants','frameCrops','frames']:['crop','variants'])||!Array.isArray(row.variants)||row.variants.length!==4||
      hasFrames&&!exact(row.frames,['chip','action','award']))throw invalid();
   const prepared={crop:row.crop,variants:row.variants.map(unpack),...(hasFrames?{frameCrops:row.frameCrops,frames:Object.fromEntries(Object.entries(row.frames).map(([k,v])=>[k,unpack(v)]))}:{})};
   guard();await repo.addIfAbsent(team,player,prepared);
   return {restored:true,visibility:'private'};
  }
 };
}
