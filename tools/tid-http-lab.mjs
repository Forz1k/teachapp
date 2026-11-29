/* Synthetic-only HTTP transport. No configurable remote endpoint or stored token. */
const UI='https://platform-ui.example.invalid',API='https://platform-api.example.invalid';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const token=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rid=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const LIMIT=8*1024*1024+4096;
export function createTidHttpLab({workspace,credential,location=globalThis.location,fetcher=globalThis.fetch}){
 check(location?.origin===UI&&id(workspace)&&token(credential),'isolated TID LAB origin and synthetic grant required');
 let closed=false,secret=credential;const pending=new Set();
 async function request(path,method='GET',body){
  check(!closed,'session closed');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);pending.add(controller);
  try{
   const response=await fetcher(API+'/v1/workspaces/'+workspace+'/account-sync/'+path,{method,headers:{Authorization:'Bearer '+secret,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:controller.signal,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
   check(!closed&&!response.redirected,'session closed or redirect');
   const reader=response.body?.getReader();check(reader,'empty response');
   const decoder=new TextDecoder('utf-8',{fatal:true});let count=0,text='';
   try{for(;;){const r=await reader.read();if(r.done)break;count+=r.value.byteLength;if(count>LIMIT){await reader.cancel();throw Error('response too large');}text+=decoder.decode(r.value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}
   check(!closed&&!controller.signal.aborted,'session interrupted');
   return {status:response.status,body:JSON.parse(text)};
  }finally{clearTimeout(timer);pending.delete(controller);}
 }
 const transition=(path,body)=>request('v2/'+path,'POST',body);
 return {status:()=>request('v2/status'),key:()=>request('v2/key'),v1Key:()=>request('key'),v1Snapshot:()=>request('snapshot'),head:()=>request('v2/head'),entry:r=>{check(Number.isSafeInteger(r)&&r>0,'invalid revision');return request('v2/entry/'+r);},append:p=>request('v2/append','PUT',p),list:()=>request('v2/backups'),copy:id=>{check(rid(id),'invalid copy');return request('v2/backup/'+id);},put:p=>request('v2/backup','PUT',p),migrate:b=>transition('migrate',b),compact:b=>transition('compact',b),rollback:b=>transition('rollback',b),prune:b=>request('v2/backup/prune','POST',b),close(){closed=true;secret='';for(const c of pending)c.abort();pending.clear();}};
}
