/* Read-side candidate, not installed on a deployed route. An adapter must read
 * the public lineup slot and authoritative consent atomically from private
 * storage. Never pass a browser draft, public RTDB, or cached consent here. */
import {inspectPortrait} from '../js/coach-portraits.js';

const base='/api/player-publication/';
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{16,80}$/.test(v);
const number=v=>Number.isInteger(v)&&v>=0&&v<=99;
const count=v=>Number.isInteger(v)&&v>=0&&v<=9999;
const revision=v=>Number.isSafeInteger(v)&&v>0;
const clean=(v,max)=>typeof v==='string'&&v.trim()&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v)?v.trim():null;
const metrics=['points','attackKills','aces','blocks','assists'];
const positions=new Set(['setter','outside','opposite','middle','libero','universal']);
const reply=(body,status,type='application/json; charset=utf-8')=>new Response(body,{status,headers:{
 'Content-Type':type,'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff',
 'Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer'
}});
const missing=()=>reply(null,404);

function approved(slot,now){
 const p=slot.athlete,c=slot.consent;
 if(slot.active!==true||p?.archived!==false||!clean(p.id,200)||!clean(p.teamId,200)||p.teamId!==slot.teamId||
   p.number!==slot.number||c?.allowed!==true||c.playerId!==p.id||c.teamId!==p.teamId||!revision(c.revision)||
   !revision(c.grantedAt)||c.grantedAt>now||!revision(c.expiresAt)||c.expiresAt<=now)return null;
 return c;
}
function portraitFor(slot,variant='portrait'){
 const p=slot[variant];
 return p?.playerId===slot.athlete?.id&&p?.teamId===slot.teamId&&key(p.assetKey)&&key(p.version)?p:null;
}
export function projectProfilePhoto(slot,now){
 const consent=slot&&approved(slot,now),asset=consent&&portraitFor(slot,'profilePortrait');
 return asset?base+slot.publicTeam+'/'+slot.publicSlot+'/portrait/'+consent.revision+'/'+asset.version:null;
}
export function projectPlayerCard(slot,now){
 if(slot?.active!==true||!opaqueSlot(slot)||!number(slot.number))return null;
 const data={number:slot.number};
 const c=approved(slot,now);
 if(c){
  const athlete=slot.athlete,name=clean(athlete.name,120),portrait=portraitFor(slot);
  if(name)data.name=name;
  if(positions.has(athlete.position))data.position=athlete.position;
  const stats=Object.fromEntries(metrics.filter(k=>count(slot.stats?.[k])).map(k=>[k,slot.stats[k]]));
  if(Object.keys(stats).length)data.stats=stats;
  if(portrait)data.photo=base+slot.publicTeam+'/'+slot.publicSlot+'/portrait/'+c.revision+'/'+portrait.version;
 }
 return data;
}
const opaqueSlot=slot=>key(slot.publicTeam)&&key(slot.publicSlot);
export function createPlayerPublicationGate({origin,readSlot,readPortrait,clock=Date.now}){
 const canonical=new URL(origin);
 if(canonical.origin!==origin||typeof readSlot!=='function'||typeof readPortrait!=='function')throw TypeError('A scoped private data adapter is required');
 return async function handle(request){
  const u=new URL(request.url);
  if(u.origin!==origin||u.search||u.hash||request.method!=='GET'||!u.pathname.startsWith(base))return missing();
  const [team,id,photo,version,asset,...extra]=u.pathname.slice(base.length).split('/');
  if(!key(team)||!key(id)||extra.length||photo!==undefined&&(photo!=='portrait'||!/^([1-9][0-9]{0,15})$/.test(version??'')||!key(asset)))return missing();
  async function lookup(){
   const value=await readSlot(team,id);
   return value?.active===true&&value.publicTeam===team&&value.publicSlot===id&&number(value.number)?value:null;
  }
  try{
   const slot=await lookup();
   if(!slot)return missing();
   const c=approved(slot,clock());
   if(photo===undefined)return reply(JSON.stringify(projectPlayerCard(slot,clock())),200);
   const variant=portraitFor(slot)?.version===asset?'portrait':'profilePortrait';
   const p=c&&portraitFor(slot,variant),hq=variant==='profilePortrait';
   if(!p||String(c.revision)!==version||p.version!==asset)return missing();
   const raw=await readPortrait(p.assetKey,variant);
   if(!(raw instanceof Uint8Array)||raw.length>(hq?224:768)*1024)return missing();
   const image=Uint8Array.from(raw);
   const picture=inspectPortrait(image,{encoded:true});
   if(picture.type!=='image/webp'||(hq?(picture.width!==512||picture.height!==640):(picture.width>1024||picture.height>2048)))return missing();
   // An in-flight private read must not outlive a revocation/replacement.
   const after=await lookup(),fresh=after&&approved(after,clock()),current=fresh&&portraitFor(after,variant);
   if(!current||fresh.revision!==c.revision||after.athlete.id!==slot.athlete.id||current.version!==asset||current.assetKey!==p.assetKey)return missing();
   return reply(image,200,'image/webp');
  }catch{return missing();}
 };
}
