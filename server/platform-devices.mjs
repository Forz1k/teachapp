/* Firebase owner/coach sessions. Member identity and permission scope stay
 * unchanged; each device has a distinct short-lived bearer and LIVE lease. */
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const active=(m,now)=>m.revokedAt===null&&m.expiresAt>now;
const rows=m=>Array.isArray(m.deviceSessions)?m.deviceSessions:[];
export function deviceByHash(m,auth,now,epoch){
 if(!active(m,now)||!hash(auth)||!hash(m.identityHash))return null;
 return rows(m).find(d=>d.tokenHash===auth&&d.until>now&&(epoch===undefined||d.epoch===epoch))??null;
}
export function deviceInfo(d,current){return {id:d.id,name:d.name,createdAt:d.createdAt,expiresAt:d.until,current:d.id===current};}
export function releaseDeviceLeases(s,memberId,deviceId){
 for(const m of s.matches)if(m.lease?.holderId===memberId&&(m.lease.holderDeviceId??null)===deviceId){m.lease=null;m.generation++;}
}
export function issueDevice(s,m,{name,issued,now,epoch,expiresAt,rootHash}){
 if(!['owner','coach'].includes(m.role)||!hash(epoch)||!hash(m.identityHash)||!Number.isSafeInteger(expiresAt)||expiresAt<=now||typeof name!=='string'||name.trim()!==name||!name.length||name.length>60||/[\x00-\x1f\x7f]/.test(name)||!id(issued?.id)||!hash(issued?.hash)||!hash(issued?.secret))return {status:400,body:{error:'device'}};
 if(m.role==='owner'&&!hash(s.recoveryHash))return {status:409,body:{error:'recovery-required'}};
 if(issued.hash===rootHash||issued.hash===s.recoveryHash||s.invites.some(i=>i.hash===issued.hash)||s.members.some(x=>x.tokenHash===issued.hash||rows(x).some(d=>d.tokenHash===issued.hash||d.id===issued.id)))return {status:409,body:{error:'collision'}};
 // Expired/old-epoch sessions never regain access. Limit applies to live sessions.
 m.deviceSessions=rows(m).filter(d=>{const keep=d.until>now&&d.epoch===epoch;if(!keep)releaseDeviceLeases(s,m.id,d.id);return keep;});
 if(m.deviceSessions.length>=8)return {status:409,body:{error:'device-limit'}};
 const device={id:issued.id,name,tokenHash:issued.hash,epoch,createdAt:now,until:Math.min(expiresAt,m.expiresAt,now+900000)};
 m.deviceSessions.push(device);
 return {status:201,body:{workspaceId:s.id,token:issued.secret,device:deviceInfo(device,device.id)},changed:true};
}
export function listDevices(m,now,epoch,current){return rows(m).filter(d=>d.until>now&&d.epoch===epoch).map(d=>deviceInfo(d,current));}
export function revokeDevice(s,m,deviceId,now,epoch){
 const d=rows(m).find(d=>d.id===deviceId&&d.epoch===epoch&&d.until>now);
 if(!d)return {status:404,body:{error:'device'}};
 m.deviceSessions=rows(m).filter(x=>x.id!==d.id);releaseDeviceLeases(s,m.id,d.id);
 return {status:200,body:{revoked:true},changed:true};
}
