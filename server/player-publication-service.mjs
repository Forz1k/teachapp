/* One private roster, explicit owner authorization, CAS at the commit point.
 * The storage adapter is a private Durable Object or a synthetic transaction
 * store. This module never writes to the public Firebase match feeds. */
import {createPlayerPublicationGate,projectPlayerCard,projectProfilePhoto} from './player-publication-gate.mjs';
import {readPrivateMatchIdentity,resolveMatchIdentityView} from './public-match-identity-service.mjs';
import {inspectPortrait} from '../js/coach-portraits.js';
const base='/api/player-publication/';
const athleteKey=v=>typeof v==='string'&&/^[\w-]{1,120}$/.test(v);
const opaque=v=>typeof v==='string'&&/^[\w-]{16,80}$/.test(v);
const jersey=v=>Number.isInteger(v)&&v>=0&&v<=99;
const positions=new Set(['setter','outside','opposite','middle','libero','universal']);
const names=['points','attackKills','aces','blocks','assists'];
const secure={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff'};
const maxConsentAge=180*86400000;
const maxPortrait=96*1024,maxProfilePortrait=224*1024,maxBody=448*1024,chunkSize=112*1024;
const rosterKey='roster-v1',rosterVersionKey='roster-version-v1',rosterManagedKey='roster-managed-v1';
const revision=v=>Number.isSafeInteger(v)&&v>=0;
const matchStoreKey='match-identity-v1',matchPath=/^match_\d{10,16}$/;
const nowRecord=(r,clock)=>({allowed:r?.consent?.allowed===true&&r.consent.expiresAt>clock(),revision:r?.consent?.revision??0});
// The index never duplicates identity or photo metadata. Old closed-test
// snapshots with embedded rows remain readable until the next write.
const rosterEntry=row=>({publicSlot:row.publicSlot,number:row.number});
const readRoster=async tx=>{
 const index=await tx.get(rosterKey)??[];
 if(!Array.isArray(index)||index.length>48)throw Error('invalid roster');
 const rows=await Promise.all(index.map(item=>tx.get('slot:'+item.publicSlot)));
 if(rows.some(row=>!row))throw Error('incomplete roster');
 return rows;
};
const measured=v=>Number.isSafeInteger(v)&&v>=0&&v<=9999;
function profileHistory(rows){
 if(!Array.isArray(rows)||rows.length>24)return null;
 const result=[];
 for(const raw of rows){
  if(typeof raw?.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(raw.date)||
   new Date(raw.date+'T00:00:00Z').toJSON()?.slice(0,10)!==raw.date||
   typeof raw.opponent!=='string'||!raw.opponent.trim()||raw.opponent.length>120||/[\x00-\x1f\x7f]/.test(raw.opponent)||
   !/^([0-5]):([0-5])$/.test(raw.score??''))return null;
  const stats=Object.fromEntries(names.filter(k=>measured(raw.stats?.[k])).map(k=>[k,raw.stats[k]]));
  if(!Object.keys(stats).length&&raw.mvp!==true)continue;
  result.push({date:raw.date,opponent:raw.opponent.trim(),score:raw.score,stats,...(raw.mvp===true?{mvp:true}:{})});
 }
 return result.sort((a,b)=>b.date.localeCompare(a.date));
}
async function boundedJSON(request){
 const reader=request.body?.getReader();if(!reader)throw Error('missing body');
 let size=0,body='';const decoder=new TextDecoder('utf-8',{fatal:true});
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
  if(size>maxBody){await reader.cancel();throw Error('body too large');}body+=decoder.decode(value,{stream:true});
 }return JSON.parse(body+decoder.decode());}finally{reader.releaseLock();}
}
function picture(input,hq=false){
 const limit=hq?maxProfilePortrait:maxPortrait;
 if(input===undefined)return null;
 if(typeof input!=='string'||input.length>limit*4/3+4||!/^[-A-Za-z0-9+/]+={0,2}$/.test(input))throw Error('invalid portrait');
 const bytes=Uint8Array.from(atob(input),c=>c.charCodeAt(0));
 const p=inspectPortrait(bytes,{encoded:true});
 if(bytes.length>limit||p.type!=='image/webp'||(hq?(p.width!==512||p.height!==640):(p.width>256||p.height>320)))throw Error('invalid portrait');
 return bytes;
}
const hqKey=(asset,i)=>'profile-portrait:'+asset+':'+i;
async function deletePortraits(tx,row){
 if(row?.portrait)await tx.delete('portrait:'+row.portrait.assetKey);
 if(row?.profilePortrait)for(const i of [0,1])await tx.delete(hqKey(row.profilePortrait.assetKey,i));
}
async function readProfilePortrait(storage,key){
 const [first,second]=await Promise.all([storage.get(hqKey(key,0)),storage.get(hqKey(key,1))]);
 if(!(first instanceof Uint8Array)||!(second instanceof Uint8Array)||!first.length||
  first.length>chunkSize||second.length>chunkSize||(second.length&&first.length!==chunkSize))return null;
 const joined=new Uint8Array(first.length+second.length);
 joined.set(first);joined.set(second,first.length);
 return joined;
}
export function createPlayerPublicationService({origin,coachOrigins,scope,privateTeam,storage,authorize,requireRosterSync=false,matchIdentityEnabled=false,clock=Date.now,identifier=()=>crypto.randomUUID()}){
 if(new URL(origin).origin!==origin||!opaque(scope)||!athleteKey(privateTeam)||!Array.isArray(coachOrigins)||typeof authorize!=='function')throw TypeError('Invalid private roster binding');
 const readSlot=async(team,id)=>team!==scope?null:storage.get('slot:'+id);
 const gate=createPlayerPublicationGate({origin,readSlot,readPortrait:(key,variant)=>variant==='profilePortrait'?readProfilePortrait(storage,key):storage.get('portrait:'+key),clock});
 const response=(status,body,cors='')=>new Response(body===null?null:JSON.stringify(body),{status,headers:{
  ...secure,'Content-Type':'application/json; charset=utf-8',...(cors?{'Access-Control-Allow-Origin':cors,'Vary':'Origin'}:{})
 }});
 return async request=>{
  const u=new URL(request.url),cors=request.headers.get('Origin');
  if(u.origin!==origin||u.search||u.hash||!u.pathname.startsWith(base))return response(404,null);
  if(u.pathname===base+'coach'){
   if(!coachOrigins.includes(cors))return response(403,null);
   if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...secure,Vary:'Origin','Access-Control-Allow-Origin':cors,
    'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Authorization, Content-Type'}});
   if(request.method!=='POST'||!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')??''))return response(405,null,cors);
   const bearer=request.headers.get('Authorization')??'';
   try{if(!/^Bearer [A-Za-z0-9._-]{1,8192}$/.test(bearer)||!await authorize(bearer.slice(7)))return response(403,null,cors);}
   catch{return response(503,null,cors);}
   let input;
   try{input=await boundedJSON(request);}catch{return response(400,null,cors);}
   if(!input||input.teamId!==privateTeam)return response(404,null,cors);
   if(input.action==='match-version'){
    if(!matchIdentityEnabled||typeof input.match!=='string'||!matchPath.test(input.match))return response(404,null,cors);
    try{
     const current=(await storage.get(matchStoreKey)??[]).find(x=>x.frame?.match===input.match);
     return response(200,{version:current?.version??0},cors);
    }catch{return response(503,null,cors);}
   }
   if(input.action==='match-bind'){
    if(!matchIdentityEnabled)return response(404,null,cors);
    if(!Number.isSafeInteger(input.expected)||input.expected<0)return response(400,null,cors);
    const frame=readPrivateMatchIdentity(input.frame);
    if(!frame)return response(400,null,cors);
    try{
     const result=await storage.transaction(async tx=>{
      const now=clock(),existing=await tx.get(matchStoreKey)??[];
      const current=existing.find(x=>x.frame?.match===frame.match);
      const version=current?.version??0;
      if(version!==input.expected)return {status:409,data:{version}};
      const finished=JSON.parse(frame.key)[2]==='finished';
      const next={frame,version:version+1,finished,expiresAt:now+(finished?7*86400000:15_000)};
      // Retain a bounded set of unexpired archives; a new live frame replaces
      // any earlier live frame for this private team.
      const keep=existing.filter(x=>x.frame?.match!==frame.match&&x.expiresAt>now&&x.finished).slice(0,23);
      await tx.put(matchStoreKey,[next,...keep]);
      return {status:200,data:{version:next.version,expiresAt:next.expiresAt}};
     });
     return response(result.status,result.data,cors);
    }catch{return response(503,null,cors);}
   }
   if(input.action==='roster-version'||input.action==='roster-sync'){
    try{
     if(input.action==='roster-version')return response(200,{version:await storage.get(rosterVersionKey)??0},cors);
     if(!revision(input.expected)||!Array.isArray(input.players)||input.players.length>48)return response(400,null,cors);
     const players=new Map(),numbers=new Set();
     for(const item of input.players){
      if(!item||Object.keys(item).length!==2||!athleteKey(item.playerId)||!jersey(item.number)||players.has(item.playerId)||numbers.has(item.number))return response(400,null,cors);
      players.set(item.playerId,item.number);numbers.add(item.number);
     }
     const next=await storage.transaction(async tx=>{
      const version=await tx.get(rosterVersionKey)??0;
      if(version!==input.expected)return {status:409,data:{version}};
      const roster=await readRoster(tx),kept=[];
      for(const row of roster){
       const id=row.consent.playerId;
       if(players.get(id)===row.number){
        players.delete(id);
        if(!row.athlete||nowRecord(row,clock).allowed){kept.push(row);continue;}
        // Expired identity is discarded without dropping the assigned jersey.
        await deletePortraits(tx,row);
        const {athlete,portrait,profilePortrait,stats,history,...rest}=row;
        const clean={...rest,publicSlot:identifier(),consent:{playerId:id,allowed:false,revision:row.consent.revision+1}};
        await tx.delete('slot:'+row.publicSlot);await tx.put('player:'+id,clean.publicSlot);await tx.put('slot:'+clean.publicSlot,clean);kept.push(clean);
        continue;
       }
       await deletePortraits(tx,row);
       await tx.delete('slot:'+row.publicSlot);await tx.delete('player:'+id);
      }
      for(const [id,number] of players){
       const slot=identifier(),row={publicTeam:scope,publicSlot:slot,teamId:privateTeam,active:true,number,consent:{playerId:id,allowed:false,revision:1}};
       await tx.put('player:'+id,slot);await tx.put('slot:'+slot,row);kept.push(row);
      }
      await tx.put(rosterKey,kept.map(rosterEntry));await tx.put(rosterManagedKey,true);await tx.put(rosterVersionKey,version+1);
      return {status:200,data:{version:version+1}};
     });
     return response(next.status,next.data,cors);
    }catch{return response(503,null,cors);}
   }
   if(!athleteKey(input.playerId))return response(404,null,cors);
   try{
    if(input.action==='read'){
     const meta=await storage.transaction(async tx=>{
      const id=await tx.get('player:'+input.playerId);
      return {...nowRecord(id&&await tx.get('slot:'+id),clock),rosterVersion:await tx.get(rosterVersionKey)??0};
     });
     return response(200,meta,cors);
    }
    if(input.action==='roster-remove'){
     if(!revision(input.expected)||!revision(input.rosterExpected))return response(400,null,cors);
     const result=await storage.transaction(async tx=>{
      const id=await tx.get('player:'+input.playerId),prior=id&&await tx.get('slot:'+id),version=await tx.get(rosterVersionKey)??0;
      const previous={...nowRecord(prior,clock),rosterVersion:version};
      if(previous.revision!==input.expected||version!==input.rosterExpected)return {status:409,data:previous};
      if(!prior)return {status:200,data:previous};
      const rows=await readRoster(tx);
      await deletePortraits(tx,prior);
      await tx.delete('slot:'+id);await tx.delete('player:'+input.playerId);
      await tx.put(rosterKey,rows.filter(row=>row.publicSlot!==id).map(rosterEntry));
      await tx.put(rosterVersionKey,version+1);await tx.put(rosterManagedKey,true);
      return {status:200,data:{allowed:false,revision:0,rosterVersion:version+1}};
     });
     return response(result.status,result.data,cors);
    }
    const refresh=input.action==='refresh',allowed=refresh||input.allowed===true;
    if((!refresh&&(input.action!=='set'||typeof input.allowed!=='boolean'))||!revision(input.expected)||
      (refresh&&!revision(input.rosterExpected)))return response(400,null,cors);
    let name=null,photo=null,hq=null,position=null,stats={},history;
    if(allowed){
     if((!refresh&&(input.confirmed!==true||!revision(input.expiresAt)))||!jersey(input.number)||typeof input.name!=='string'||!input.name.trim()||input.name.length>120||/[\x00-\x1f\x7f]/.test(input.name))return response(400,null,cors);
     name=input.name.trim();position=positions.has(input.position)?input.position:null;
     stats=Object.fromEntries(names.filter(k=>Number.isInteger(input.stats?.[k])&&input.stats[k]>=0&&input.stats[k]<=9999).map(k=>[k,input.stats[k]]));
     try{photo=picture(input.photo);hq=picture(input.profilePhoto,true);if(hq&&!photo)throw Error('missing thumbnail');}catch{return response(400,null,cors);}
     if(input.history!==undefined){
      history=profileHistory(input.history);
      if(!history)return response(400,null,cors);
     }
    }
    const result=await storage.transaction(async tx=>{
     const priorId=await tx.get('player:'+input.playerId),prior=priorId&&await tx.get('slot:'+priorId);
     const version=await tx.get(rosterVersionKey)??0,managed=await tx.get(rosterManagedKey)===true;
     const previous={...nowRecord(prior,clock),rosterVersion:version};
     if(previous.revision!==input.expected||(refresh||managed||input.rosterExpected!==undefined)&&version!==input.rosterExpected)return {status:409,data:previous};
     if(refresh&&(!previous.allowed||prior.number!==input.number))return {status:409,data:previous};
     if(requireRosterSync&&allowed&&!managed)return {status:428,data:previous};
     if(managed&&allowed&&(!prior||prior.number!==input.number))return {status:409,data:previous};
     if(!prior&&!allowed)return {status:200,data:previous};
     const roster=await tx.get(rosterKey)??[];
     if(allowed&&(!prior&&roster.length>=48||roster.some(r=>r.publicSlot!==priorId&&r.number===input.number)))return {status:409,data:previous};
     const id=(!allowed||!refresh&&prior?.athlete&&!previous.allowed)?identifier():(priorId??identifier()),stamp=clock(),revision=previous.revision+1;
     if(allowed&&!refresh&&(input.expiresAt<=stamp||input.expiresAt>stamp+maxConsentAge))return {status:400,data:previous};
     const assetVersion=photo?identifier():null;
     const row={publicTeam:scope,publicSlot:id,teamId:privateTeam,active:true,number:allowed?input.number:prior.number,
      consent:allowed?{allowed,playerId:input.playerId,teamId:privateTeam,revision,grantedAt:refresh?prior.consent.grantedAt:stamp,expiresAt:refresh?prior.consent.expiresAt:input.expiresAt}:{allowed:false,playerId:input.playerId,revision}};
     if(allowed){row.athlete={id:input.playerId,teamId:privateTeam,number:input.number,name,position,archived:false};row.stats=stats;if(history?.length)row.history=history;}
     if(assetVersion){row.portrait={playerId:input.playerId,teamId:privateTeam,assetKey:assetVersion,version:assetVersion};await tx.put('portrait:'+assetVersion,photo);}
     if(hq){
      const asset=identifier();
      row.profilePortrait={playerId:input.playerId,teamId:privateTeam,assetKey:asset,version:asset};
      await tx.put(hqKey(asset,0),hq.slice(0,chunkSize));await tx.put(hqKey(asset,1),hq.slice(chunkSize));
     }
     await deletePortraits(tx,prior);
     if(priorId&&priorId!==id)await tx.delete('slot:'+priorId);
     await tx.put('player:'+input.playerId,id);await tx.put('slot:'+id,row);
     await tx.put(rosterKey,[...roster.filter(r=>r.publicSlot!==priorId).map(rosterEntry),rosterEntry(row)]);await tx.put(rosterVersionKey,version+1);
     return {status:200,data:{...nowRecord(row,clock),rosterVersion:version+1}};
    });
    return response(result.status,result.data,cors);
   }catch{return response(503,null,cors);}
  }
  if(request.method!=='GET')return response(405,null);
  if(u.pathname===base+'capability')return response(200,{schema:1,rosterSync:1,...(matchIdentityEnabled?{matchIdentity:1}:{})});
  if(u.pathname.startsWith(base+'match/')){
   const match=u.pathname.slice((base+'match/').length);
   if(!matchIdentityEnabled||!matchPath.test(match))return response(404,null);
   try{
    const view=await storage.transaction(async tx=>{
     const now=clock(),frame=(await tx.get(matchStoreKey)??[]).find(x=>x.frame?.match===match&&x.expiresAt>now)?.frame;
     return frame&&resolveMatchIdentityView(frame,{scope,privateTeam,now,readByPrivateId:async id=>{
      const slot=await tx.get('player:'+id);
      return opaque(slot)?tx.get('slot:'+slot):null;
     }});
    });
    return view?response(200,view):response(404,null);
   }catch{return response(503,null);}
  }
  if(u.pathname===base+'roster'){
   try{
    const {rows,managed}=await storage.transaction(async tx=>({rows:await readRoster(tx),managed:await tx.get(rosterManagedKey)===true}));
    const now=clock();
    const profiles=rows.filter(row=>row.publicTeam===scope).map(row=>{
     const card=projectPlayerCard(row,now);
     // A revoked roster entry only carries its number, not a stable identifier.
     return card?.name?{...card,profile:row.publicSlot}:card;
    });
    return response(200,{...(managed?{authoritative:true}:{}),players:profiles.filter(Boolean).sort((a,b)=>a.number-b.number)});
   }catch{return response(503,null);}
  }
  const publicId=u.pathname.startsWith(base+'profile/')?u.pathname.slice((base+'profile/').length):null;
  if(publicId!==null){
   if(!opaque(publicId))return response(404,null);
   try{
    const row=await readSlot(scope,publicId),now=clock(),card=projectPlayerCard(row,now);
    if(!card?.name||row.publicSlot!==publicId||row.publicTeam!==scope)return response(404,null);
    const profilePhoto=projectProfilePhoto(row,now);
    return response(200,{...card,profile:publicId,...(profilePhoto?{profilePhoto}:{}),history:profileHistory(row.history??[])??[]});
   }catch{return response(503,null);}
  }
  return gate(request);
 };
}
