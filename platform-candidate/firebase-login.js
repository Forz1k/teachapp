/* Password sign-in for the separately reviewed HTTPS candidate only.
 * The Firebase session stays in memory; no raw JWT in DOM or storage.
 * The server verifies the ID token and assigns role, never this client. */
import {firebaseSignIn} from '../js/firebase-portal.js';
import {platformCandidateIdentityClient} from '../js/platform-client.js';
const project=x=>typeof x==='string'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const code=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const loopback=new Set(['localhost','127.0.0.1','[::1]']);
export function candidateFirebaseConfig(config,location=globalThis.location){
 try{
  const origin=new URL(config.origin),api=new URL(config.apiOrigin),firebase=config.firebase;
  if(origin.protocol!=='https:'||api.protocol!=='https:'||origin.origin!==config.origin||api.origin!==config.apiOrigin||origin.origin===api.origin||origin.username||api.username||loopback.has(origin.hostname)||loopback.has(api.hostname)||location.origin!==origin.origin||! /\/platform-candidate\/(?:index\.html)?$/.test(location.pathname)||location.search||location.hash)return null;
  if(!firebase||Object.keys(firebase).sort().join(',')!=='apiKey,projectId'||!project(firebase.projectId)||typeof firebase.apiKey!=='string'||! /^[A-Za-z0-9_-]{10,150}$/.test(firebase.apiKey))return null;
  return {apiKey:firebase.apiKey,projectId:firebase.projectId};
 }catch{return null;}
}
export async function exchangeFirebaseCandidate({config,workspace,email,password,mode,credential='',name='',location=globalThis.location,fetcher=globalThis.fetch,permitted=()=>true}){
 const firebase=candidateFirebaseConfig(config,location);
 if(!firebase||!id(workspace)||!['identity/session','identity/redeem','identity/bootstrap','identity/recover'].includes(mode)||mode!=='identity/session'&&!code(credential))throw Error('Кандидат TeachApp ID не настроен или неверный код доступа');
 if(typeof permitted!=='function'||!permitted())throw Error('Вход прерван');
 let session=null,client=null;
 try{
  session=await firebaseSignIn(firebase.apiKey,email,password,(url,options)=>fetcher(url,{...options,redirect:'error',credentials:'omit'}));
  if(!permitted())throw Error('Вход прерван');
  const token=await session.getToken();if(!permitted())throw Error('Вход прерван');
  client=platformCandidateIdentityClient(config,workspace,token,{location,fetcher});
  const body=mode==='identity/session'?{}:mode==='identity/bootstrap'?{credential,name}:{credential};
  const issued=await client.request(mode,'POST',body);
  if(!permitted())throw Error('Вход прерван');
  if(!code(issued?.token)||issued.workspaceId!==workspace)throw Error('Неожиданный ответ сервера');
  return issued;
 }finally{client?.close();session?.close();}
}
