/* Firebase owner/coach sessions. Member identity and permission scope stay
 * unchanged; each device has a distinct short-lived bearer and LIVE lease. */
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const DAY=86400000;
// Only the verified Firebase owner receives durable membership. Coach/athlete/assistant scopes remain bounded.
export const OWNER_MEMBERSHIP_UNTIL=Date.UTC(9999,11,31);
export const OWNER_DEVICE_IDLE_MS=30*DAY;
const grantUntil=(m,now)=>Math.min(m.expiresAt,now+(m.role==='owner'?OWNER_DEVICE_IDLE_MS:7*DAY));
const active=(m,now)=>m.revokedAt===null&&m.expiresAt>now;
const rows=m=>Array.isArray(m.deviceSessions)?m.deviceSessions:[];
export function deviceByHash(m,auth,now,epoch){
 if(!active(m,now)||!hash(auth)||!hash(m.identityHash))return null;
 return rows(m).find(d=>d.tokenHash===auth&&d.until>now&&(epoch===undefined||d.epoch===epoch))??null;
}
export function deviceInfo(d,current){return {id:d.id,name:d.name,createdAt:d.createdAt,expiresAt:d.until,grantUntil:d.grantUntil,current:d.id===current};}
export function releaseDeviceLeases(s,memberId,deviceId){
 for(const m of s.matches)if(m.lease?.holderId===memberId&&(m.lease.holderDeviceId??null)===deviceId){m.lease=null;m.generation++;}
}
export function issueDevice(s,m,{name,issued,now,epoch,expiresAt,rootHash}){
 if(!['owner','coach'].includes(m.role)||!hash(epoch)||!hash(m.identityHash)||!Number.isSafeInteger(expiresAt)||expiresAt<=now||typeof name!=='string'||name.trim()!==name||!name.length||name.length>60||/[\x00-\x1f\x7f]/.test(name)||!id(issued?.id)||!hash(issued?.hash)||!hash(issued?.secret))return {status:400,body:{error:'device'}};
 if(m.role==='owner'&&!hash(s.recoveryHash))return {status:409,body:{error:'recovery-required'}};
 if(issued.hash===rootHash||issued.hash===s.recoveryHash||s.invites.some(i=>i.hash===issued.hash)||s.members.some(x=>x.tokenHash===issued.hash||rows(x).some(d=>d.tokenHash===issued.hash||d.id===issued.id)))return {status:409,body:{error:'collision'}};
 if(m.role==='owner')m.expiresAt=OWNER_MEMBERSHIP_UNTIL;
 // Expired/old-epoch sessions never regain access. Limit applies to live sessions.
 m.deviceSessions=rows(m).filter(d=>{const keep=d.grantUntil>now&&d.epoch===epoch;if(!keep)releaseDeviceLeases(s,m.id,d.id);return keep;});
 if(m.deviceSessions.length>=8)return {status:409,body:{error:'device-limit'}};
 const device={id:issued.id,name,tokenHash:issued.hash,epoch,createdAt:now,grantUntil:grantUntil(m,now),until:Math.min(expiresAt,m.expiresAt,now+900000)};
 m.deviceSessions.push(device);
 return {status:201,body:{workspaceId:s.id,token:issued.secret,device:deviceInfo(device,device.id)},changed:true};
}
export function listDevices(m,now,epoch,current){return rows(m).filter(d=>d.grantUntil>now&&d.epoch===epoch).map(d=>deviceInfo(d,current));}
export function revokeDevice(s,m,deviceId,now,epoch){
 const d=rows(m).find(d=>d.id===deviceId&&d.epoch===epoch&&d.grantUntil>now);
 if(!d)return {status:404,body:{error:'device'}};
 m.deviceSessions=rows(m).filter(x=>x.id!==d.id);releaseDeviceLeases(s,m.id,d.id);
 return {status:200,body:{revoked:true},changed:true};
}

// Atomic workspace-scoped revocation, including expired-but-renewable grants.
export function revokeAllDevices(s,m){
 const devices=rows(m);
 for(const d of devices)releaseDeviceLeases(s,m.id,d.id);
 m.deviceSessions=[];
 delete m.syncPairing;
 return devices.length;
}

/** A fresh signed account token plus the previously issued device secret
 * is required to renew even after bearer expiry. Revocation removes this grant. */
export function renewDevice(s,m,{credentialHash,issued,now,epoch,expiresAt,rootHash}){
 const d=rows(m).find(x=>x.tokenHash===credentialHash&&x.epoch===epoch&&x.grantUntil>now);
 if(!d||!active(m,now)||!hash(m.identityHash)||!hash(epoch)||!Number.isSafeInteger(expiresAt)||expiresAt<=now||!hash(issued?.hash)||!hash(issued?.secret))return {status:401,body:{error:'unauthorized'}};
 if(m.role==='owner'&&!hash(s.recoveryHash))return {status:409,body:{error:'recovery-required'}};
 if(issued.hash===rootHash||issued.hash===s.recoveryHash||s.invites.some(i=>i.hash===issued.hash)||s.members.some(x=>x.tokenHash===issued.hash||rows(x).some(y=>y.tokenHash===issued.hash)))return {status:409,body:{error:'collision'}};
 if(m.role==='owner')m.expiresAt=OWNER_MEMBERSHIP_UNTIL;
 d.grantUntil=grantUntil(m,now);
 d.tokenHash=issued.hash;d.until=Math.min(expiresAt,m.expiresAt,now+900000,d.grantUntil);
 return {status:200,body:{workspaceId:s.id,token:issued.secret,device:deviceInfo(d,d.id)},changed:true};
}
