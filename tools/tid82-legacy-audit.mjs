/* Operator-only retirement audit for explicitly inventoried old relays.
 * GET/OPTIONS only; never revokes, uploads, rotates, or logs bearer values,
 * personal codes, device names/IDs, snapshots, or response bodies.
 * A mistakenly still-active v2 grant may update its last-seen metadata.
 * This verifies listed grants, not completeness of the Cloudflare inventory. */
import {readFileSync,lstatSync,realpathSync} from 'node:fs';
import {resolve,relative,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parsePersonalCode,personalCredentials} from '../js/personal-sync.js';
import {listTrustedDevices} from '../js/device-trust.js';
import {readSyncResponse} from '../js/sync.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const areas=['school','coach'],token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(x);
function httpsOrigin(s){
 try{const u=new URL(s);return typeof s==='string'&&u.origin===s&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.includes('.')&&!/^[0-9.]+$/.test(u.hostname)&&!u.hostname.startsWith('[');}catch{return false;}
}
export function validateLegacyAuditInput(input){
 check(exact(input,['app','version','inventoryConfirmed','relays'])&&input.app==='teachapp-legacy-audit'&&input.version===1&&input.inventoryConfirmed===true&&Array.isArray(input.relays)&&input.relays.length>0&&input.relays.length<=8,'Explicit complete operator relay inventory required');
 const endpoints=new Set();
 for(const r of input.relays){
  check(exact(r,['endpoint','origin','adminToken','tap1','devices','sharedHashesRetired'])&&httpsOrigin(r.endpoint)&&httpsOrigin(r.origin)&&r.endpoint!==r.origin&&!endpoints.has(r.endpoint)&&r.sharedHashesRetired===true,'Invalid reviewed relay or missing shared-hash retirement confirmation');
  check(r.adminToken===null||token(r.adminToken),'Invalid admin credential');
  check(Array.isArray(r.tap1)&&r.tap1.length<=32&&new Set(r.tap1).size===r.tap1.length&&r.tap1.every(c=>parsePersonalCode(c).endpoint===r.endpoint),'Invalid TAP1 inventory');
  check(Array.isArray(r.devices)&&r.devices.length<=256&&r.devices.every(d=>exact(d,['area','token'])&&areas.includes(d.area)&&token(d.token)&&d.token!==r.adminToken)&&new Set(r.devices.map(d=>d.area+':'+d.token)).size===r.devices.length,'Invalid individual grant inventory');
  endpoints.add(r.endpoint);
 }
 return input;
}
export async function auditRetiredLegacyRelays(input,{fetcher=globalThis.fetch}={}){
 validateLegacyAuditInput(input);
 const rows=[];
 for(const r of input.relays){
  // All URLs are exact known paths on the operator-reviewed origin. Never
  // follow redirects or send any credentials to a different origin.
  const request=async(path,{method='GET',bearer}={})=>{
   check(method==='GET'||method==='OPTIONS','Read-only audit');
   const url=r.endpoint+path;
   const response=await fetcher(url,{method,headers:{Origin:r.origin,...(bearer?{Authorization:'Bearer '+bearer}:{}),...(method==='OPTIONS'?{'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization'}:{})},redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)});
   check(!response.redirected&&(!response.url||response.url===url),'Relay redirected');
   return response;
  };
  const health=await request('/healthz');
  check(health.status===200&&(await readSyncResponse(health,4096,{requireStream:true})).status==='ready','Relay health not confirmed');
  const result={endpoint:r.endpoint,areas:{},knownTap1:r.tap1.length,knownIndividual:r.devices.length};
  async function denied(path,bearer,status=401){
   const response=await request(path,{bearer});
   // Do not read an unexpected successful response; it may contain records.
   if(response.status!==status){await response.body?.cancel();throw Error('Known legacy grant not confirmed retired (HTTP '+response.status+')');}
   const body=await readSyncResponse(response,4096,{requireStream:true});
   check(body.error===(status===401?'unauthorized':'route'),'Unexpected denial');
  }
  for(const area of areas){
   const preflight=await request('/v1/snapshot/'+area,{method:'OPTIONS'});
   check(preflight.status===204&&preflight.headers.get('Access-Control-Allow-Origin')===r.origin,'Relay origin not confirmed');
   await denied('/v1/snapshot/'+area,undefined);
   for(const c of r.tap1){const {token:bearer}=await personalCredentials(c,area);await denied('/v1/snapshot/'+area,bearer);}
   let count=0;
   if(r.adminToken!==null){
    const list=await listTrustedDevices(r.endpoint,r.adminToken,area,(url,init)=>{
     check(url===r.endpoint+'/v2/devices/'+area&&init.method==='GET','Unexpected inventory route');
     return request('/v2/devices/'+area,{bearer:r.adminToken});
    });
    check(new Set(list.map(d=>d.id)).size===list.length&&list.every(d=>d.revokedAt!==null),'Active individual grants remain');
    count=list.length;
   }else{
    // The route is available (401) when v2 admin is configured. Only exact
    // 404 route confirms it is disabled; not a proof of erased device rows.
    await denied('/v2/devices/'+area,undefined,404);
   }
   for(const d of r.devices.filter(d=>d.area===area))await denied('/v2/snapshot/'+area,d.token,r.adminToken===null?404:401);
   result.areas[area]={registeredRevoked:count,adminMode:r.adminToken===null?'disabled':'inventory-verified',knownGrantsDenied:true};
  }
  rows.push(result);
 }
 return {app:'teachapp-legacy-audit-report',version:1,operatorInventoryConfirmed:true,relays:rows,verifiedAt:new Date().toISOString(),writes:false,productionAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [path,...extra]=process.argv.slice(2);check(path&&!extra.length,'Usage: node tools/tid82-legacy-audit.mjs PRIVATE_INVENTORY_JSON');
  const root=realpathSync(process.cwd()),file=resolve(path),rel=relative(root,file),st=lstatSync(file);
  check((rel==='..'||rel.startsWith('..'+sep))&&st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&realpathSync(file)===file&&st.size<=262144&&(process.platform==='win32'||(st.mode&0o077)===0&&(!process.getuid||st.uid===process.getuid())),'Private inventory file outside checkout required');
  const report=await auditRetiredLegacyRelays(JSON.parse(readFileSync(file,'utf8')));
  console.log(JSON.stringify(report,null,2));
 }catch(e){console.error('Legacy audit refused: '+(typeof e.message==='string'&&/^(Explicit complete|Invalid reviewed|Invalid admin|Invalid TAP1|Invalid individual|Read-only|Relay |Known legacy|Unexpected denial|Active individual|Private inventory|Usage)/.test(e.message)?e.message:'check failed; inspect local inventory without sharing secrets'));process.exitCode=1;}
}
