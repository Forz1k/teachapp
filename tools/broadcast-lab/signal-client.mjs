// Closed-lab pairing client. Credentials live only in this page's memory.
export function createSignalClient({endpoint,token,fetcher=globalThis.fetch,signal}={}){
  const u=new URL(endpoint);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/signal'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw new Error('Invalid private signaling configuration');
  async function request(action,body={}){
    const c=new AbortController();const abort=()=>c.abort();if(signal?.aborted)throw new Error('Cancelled');signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,8000);
    try{
      const options={method:action==='read'?'GET':'POST',headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:c.signal};
      if(action!=='read'){options.headers['Content-Type']='application/json';options.body=JSON.stringify({...body,action});}
      const r=await fetcher(u.href,options);
      if(!r.ok)throw new Error('Signaling HTTP '+r.status);
      const data=await r.json();if(!data||typeof data!=='object')throw new Error('Invalid signaling response');return data;
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  return {request};
}
export function delay(ms,signal){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(new Error('Cancelled'));return;}
    const abort=()=>{clearTimeout(timer);reject(new Error('Cancelled'));};
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
    signal?.addEventListener('abort',abort,{once:true});
  });
}
export async function awaitSignal(client,predicate,{signal,timeoutMs=45000,clock=Date.now,sleep=delay}={}){
  const deadline=clock()+timeoutMs;
  while(clock()<deadline&&!signal?.aborted){
    const data=await client.request('read');
    if(signal?.aborted||clock()>=deadline)break;
    if(predicate(data))return data;
    await sleep(1200,signal);
  }
  throw new Error('Pairing timed out or cancelled');
}
export function randomSessionId(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
}
