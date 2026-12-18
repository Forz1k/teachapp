/* Only the RTDB rules endpoint. Production runs use a short-lived WIF token. */
import {createCipheriv,createDecipheriv,createHash,createPrivateKey,createPublicKey,privateDecrypt,publicEncrypt,randomBytes,constants} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';

export const endpoint='https://teachapp-96626-default-rtdb.europe-west1.firebasedatabase.app/.settings/rules.json';
const fields=['side','startedAt','deadline','remaining','ownStreak'];
const isObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const check=(condition,message)=>{if(!condition)throw Error(message);};
const matches=(obj,keys)=>isObj(obj)&&Object.keys(obj).sort().join('|')===[...keys].sort().join('|');
function matchRules(doc){
 check(isObj(doc?.rules)&&doc.rules['.read']===false&&doc.rules['.write']===false&&isObj(doc.rules.publishers),'Unrecognized RTDB rules; review manually.');
 const teams=doc.rules.publicTeams?.$uid?.$slug;
 check(typeof teams?.['.write']==='string'&&teams['.write'].includes("child('publishers')")&&isObj(teams.match),'Missing reviewed publicTeams match structure.');
 return teams.match;
}
function canonical(value){
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(isObj(value))return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
export const digest=value=>createHash('sha256').update(canonical(value)).digest('hex');
export function timeoutRule(template){
 const node=matchRules(template).timeout;
 check(matches(node,['.validate',...fields,'$other'])&&typeof node['.validate']==='string'&&node['.validate'].includes('30000')&&node['.validate'].includes("'live'"),'Reviewed timeout rules missing or unexpected; merge PR #257 before using this operation.');
 for(const f of fields)check(matches(node[f],['.validate'])&&typeof node[f]['.validate']==='string','Unexpected timeout child rule.');
 check(matches(node.$other,['.validate'])&&node.$other['.validate']===false,'Unknown timeout children must be rejected.');
 return node;
}
export function prepareTimeoutRules(current,template){
 const match=matchRules(current),node=timeoutRule(template);
 if(Object.hasOwn(match,'timeout')){
  check(digest(match.timeout)===digest(node),'Production timeout rule already exists but differs; review manually.');
  return {changed:false,document:current};
 }
 const document=structuredClone(current);
 matchRules(document).timeout=structuredClone(node);
 return {changed:true,document};
}
export function sealRules(document,pem){
 const publicKey=createPublicKey(pem);
 check(publicKey.asymmetricKeyType==='rsa'&&publicKey.asymmetricKeyDetails?.modulusLength>=3072,'Backup requires an RSA public key of at least 3072 bits.');
 const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
 const body=Buffer.concat([cipher.update(JSON.stringify(document),'utf8'),cipher.final()]);
 const encryptedKey=publicEncrypt({key:publicKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key);
 const b64=x=>x.toString('base64');
 return {format:'teachapp-rtdb-backup-v1',sha256:digest(document),encryptedKey:b64(encryptedKey),iv:b64(iv),tag:b64(cipher.getAuthTag()),ciphertext:b64(body)};
}
export function unsealRules(backup,pem){
 check(backup?.format==='teachapp-rtdb-backup-v1','Unsupported encrypted backup.');
 const bytes=k=>Buffer.from(backup[k],'base64');
 const key=privateDecrypt({key:createPrivateKey(pem),padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},bytes('encryptedKey'));
 const decipher=createDecipheriv('aes-256-gcm',key,bytes('iv'));
 decipher.setAuthTag(bytes('tag'));
 const doc=JSON.parse(Buffer.concat([decipher.update(bytes('ciphertext')),decipher.final()]).toString('utf8'));
 check(digest(doc)===backup.sha256,'Backup fingerprint mismatch.');
 matchRules(doc);return doc;
}
const staffSection='publicCoachingStaff';
const staffClosed={'.read':false,'.write':false};
export function prepareCoachingStaffRules(current,template,{rollback=false}={}){
 matchRules(current);matchRules(template);
 const reviewed=template.rules[staffSection],row=reviewed?.$uid?.$slug?.coaches?.$i,photo=row?.photo;
 check(matches(reviewed,['$uid'])&&matches(reviewed.$uid,['$slug'])&&matches(photo,['.validate','consentConfirmed','webp','$other'])&&photo.$other?.['.validate']==='false'&&photo.consentConfirmed?.['.validate']==='newData.val() === true'&&photo.webp?.['.validate']?.includes('32768'),'Missing reviewed coaching staff photo rules.');
 const legacy=structuredClone(reviewed);delete legacy.$uid.$slug.coaches.$i.photo;
 const actual=current.rules[staffSection],target=rollback?staffClosed:reviewed;
 if(actual!==undefined)check([reviewed,legacy,staffClosed].some(node=>digest(actual)===digest(node)),'Production coaching staff subtree differs; review manually.');
 if((actual===undefined&&rollback)||(actual!==undefined&&digest(actual)===digest(target)))return {changed:false,document:current};
 const document=structuredClone(current);
 document.rules[staffSection]=structuredClone(target);
 return {changed:true,document};
}
async function prepareReviewedRules(current,template,operation){
 if(operation==='coaching-staff'||operation==='coaching-staff-rollback')return prepareCoachingStaffRules(current,template,{rollback:operation==='coaching-staff-rollback'});
 if(operation==='timeout')return prepareTimeoutRules(current,template);
 if(operation==='live-court'){const {prepareLiveCourtRules}=await import('./prepare-live-court-rules.mjs');return prepareLiveCourtRules(current);}
 if(operation==='site-admin'){const {prepareTournamentScoreRules}=await import('./prepare-tournament-score-rules.mjs');return prepareTournamentScoreRules(current);}
 check(operation==='prematch','Unknown rules operation.');
 const {preparePreMatchRules}=await import('./prepare-prematch-candidate.mjs');
 return preparePreMatchRules(current);
}
export async function makePlan({template,token,publicKey,output,request=fetch,operation='timeout'}){
 const send=rulesConnection(token,request);
 const current=await send('GET'),{changed,document}=await prepareReviewedRules(current,template,operation);
 const before=digest(current),after=digest(document);
 // Store only authenticated ciphertext in public GitHub artifacts.
 const sealed=sealRules(current,publicKey);
 await mkdir(output,{recursive:true});
 await writeFile(join(output,'rules-backup.encrypted.json'),JSON.stringify(sealed,null,2)+'\n',{flag:'wx'});
 return {before,after,changed};
}
function rulesConnection(token,request){
 check(typeof token==='string'&&token.trim()&&!/\s/.test(token),'Missing WIF access token.');
 return async(method,document)=>{
  let response;try{
   response=await request(endpoint,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Cache-Control':'no-store'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000),...(method==='PUT'?{body:JSON.stringify(document)}:{})});
  }catch{throw Error(method+' rules request failed; verify current state before retrying.');}
  check(response.ok,method+' rules request returned HTTP '+response.status+'.');
  if(method==='GET'){
   let parsed;try{parsed=await response.json();}catch{throw Error('Rules endpoint did not return valid JSON.');}
   matchRules(parsed);return parsed;
  }
 };
}
export async function applyTimeout(args){return applyReviewedRules({...args,operation:'timeout'});}
export async function applyReviewedRules({template,token,expectedBefore,expectedAfter,request=fetch,operation='timeout'}){
 check([expectedBefore,expectedAfter].every(s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)),'Missing reviewed rule fingerprints.');
 const send=rulesConnection(token,request),current=await send('GET');
 check(digest(current)===expectedBefore,'Production rules changed since the plan; stop and make a new plan.');
 const {changed,document}=await prepareReviewedRules(current,template,operation);
 check(digest(document)===expectedAfter,'Candidate rules changed since the plan; stop.');
 if(!changed)return {changed:false,sha256:expectedAfter};
 await send('PUT',document);
 const actual=await send('GET');
 check(digest(actual)===expectedAfter,'Published rules do not match the candidate; inspect before retrying.');
 return {changed:true,sha256:expectedAfter};
}
async function main(){
 const [command,...args]=process.argv.slice(2);
 if(command==='decrypt'&&args.length===3){
  const [backup,key,output]=args;
  const doc=unsealRules(JSON.parse(await readFile(backup,'utf8')),await readFile(key,'utf8'));
  await writeFile(output,JSON.stringify(doc,null,2)+'\n',{flag:'wx',mode:0o600});return;
 }
 const operation=process.env.FIREBASE_RULES_OPERATION||'timeout';
 check(['timeout','prematch','live-court','site-admin','coaching-staff','coaching-staff-rollback'].includes(operation),'Unknown rules operation.');
 if(command==='preview'&&!args.length){
  const rules=JSON.parse(await readFile('firebase-portal.rules.json','utf8'));
  const subtree=operation==='coaching-staff'?rules.rules[staffSection]:operation==='coaching-staff-rollback'?staffClosed:operation==='timeout'?timeoutRule(rules):operation==='live-court'?(await import('./prepare-live-court-rules.mjs')).liveCourtRulePreview():operation==='site-admin'?(await import('./prepare-tournament-score-rules.mjs')).tournamentScoreRulesPreview():(await prepareReviewedRules(rules,rules,operation)).document.rules.publicTeams.$uid.$slug.preMatch;
  console.log(JSON.stringify(subtree,null,2));return;
 }
 check(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY==='Forz1k/teachapp'&&process.env.GITHUB_REF==='refs/heads/main'&&process.env.GITHUB_EVENT_NAME==='workflow_dispatch','Production command is limited to the manual main workflow.');
 const template=JSON.parse(await readFile('firebase-portal.rules.json','utf8'));
 const token=process.env.FIREBASE_RULES_TOKEN;
 if(command==='plan'&&args.length===1){const result=await makePlan({template,token,publicKey:process.env.FIREBASE_RULES_BACKUP_PUBLIC_KEY,output:resolve(args[0]),operation});console.log(JSON.stringify(result));return;}
 if(command==='apply'&&args.length===2){console.log(JSON.stringify(await applyReviewedRules({template,token,expectedBefore:args[0],expectedAfter:args[1],operation})));return;}
 throw Error('Expected preview, plan OUTPUT, or apply BEFORE_SHA256 AFTER_SHA256.');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(e.message);process.exitCode=1;});
