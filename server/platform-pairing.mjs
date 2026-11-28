/* Account-scoped opaque rendezvous. Only authenticated owner devices of the
 * same member can pair. No decryption key, relay credential or data snapshot
 * reaches this service. The source must compare the target fingerprint. */
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const b64=(x,n)=>typeof x==='string'&&x.length===n&&/^[A-Za-z0-9_-]+$/.test(x);
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k;
const key=x=>exact(x,'crv,kty,x,y')&&x.crv==='P-256'&&x.kty==='EC'&&b64(x.x,43)&&b64(x.y,43);
const envelope=x=>exact(x,'ciphertext,iv,key')&&key(x.key)&&b64(x.iv,16)&&typeof x.ciphertext==='string'&&x.ciphertext.length>=24&&x.ciphertext.length<=4096&&/^[A-Za-z0-9_-]+$/.test(x.ciphertext);
const err=(status,error)=>({status,body:{error}});
const ok=(body,status=200,changed=false)=>({status,body,changed});
const live=(m,d,now,epoch)=>m.deviceSessions?.some(x=>x.id===d&&x.epoch===epoch&&x.grantUntil>now);
const metadata=r=>({id:r.id,target:r.target,source:r.source,key:r.key,expiresAt:r.expiresAt,ready:!!r.envelope});
export function dispatchAccountPairing(s,actor,device,{path,method,body,now,epoch,issued,identityProvider}){
 if(identityProvider!=='firebase'||actor.role!=='owner'||!device||device.epoch!==epoch)return err(403,'forbidden');
 const before=Array.isArray(actor.syncPairing)?actor.syncPairing:[];
 const rows=before.filter(r=>r.epoch===epoch&&r.expiresAt>now&&live(actor,r.target,now,epoch)&&(!r.source||live(actor,r.source,now,epoch)));
 if(path==='sync-pairing'&&method==='GET')return ok({requests:rows.map(metadata)});
 if(path==='sync-pairing/request'&&method==='POST'){
  if(!exact(body,'key,source')||!key(body.key)||!id(issued?.id)||!id(body.source)||body.source===device.id||!live(actor,body.source,now,epoch))return err(400,'pairing');
  if(rows.some(r=>r.target===device.id))return err(409,'pairing-exists');
  if(rows.length>=8)return err(409,'pairing-limit');
  const row={id:issued.id,target:device.id,source:body.source,key:body.key,epoch,expiresAt:Math.min(now+600000,device.grantUntil)};
  actor.syncPairing=[...rows,row];return ok(metadata(row),201,true);
 }
 if(!['sync-pairing/approve','sync-pairing/receive','sync-pairing/cancel'].includes(path)||method!=='POST')return err(404,'route');
 if(!exact(body,path==='sync-pairing/approve'?'envelope,id':'id')||!id(body.id))return err(400,'pairing');
 const r=rows.find(x=>x.id===body.id);if(!r)return err(404,'pairing');
 if(path==='sync-pairing/approve'){
  if(r.source!==device.id)return err(403,'forbidden');
  if(r.target===device.id||r.envelope)return err(409,'pairing');
  if(!envelope(body.envelope))return err(400,'pairing');
  r.envelope=body.envelope;actor.syncPairing=rows;return ok({approved:true},200,true);
 }
 if(r.target!==device.id)return err(403,'forbidden');
 if(path==='sync-pairing/receive'&&!r.envelope)return err(409,'pairing-pending');
 actor.syncPairing=rows.filter(x=>x!==r);
 return ok(path==='sync-pairing/receive'?{envelope:r.envelope,source:r.source}:{cancelled:true},200,true);
}
