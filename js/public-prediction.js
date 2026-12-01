/* First-party anonymous prediction identity; server is the sole source of totals. */
const key='teachapp_prediction_device',valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const predictionHost='https://live.myteachapp.ru';
export function predictionDevice(win=window,{create=true}={}){
 let local,cookie;try{local=win.localStorage.getItem(key);}catch{}
 try{cookie=win.document.cookie.split(';').map(x=>x.trim()).find(x=>x.startsWith(key+'='))?.slice(key.length+1);}catch{}
 if(!create)return valid(cookie)?cookie:valid(local)?local:null;
 const value=valid(cookie)?cookie:valid(local)?local:Array.from(win.crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
 let saved=false;try{win.localStorage.setItem(key,value);saved=win.localStorage.getItem(key)===value;}catch{}
 try{win.document.cookie=key+'='+value+'; Max-Age=31536000; Path=/; Secure; SameSite=Lax';saved=win.document.cookie.split(';').some(x=>x.trim()===key+'='+value)||saved;}catch{}
 if(!saved)throw Error('Разрешите сохранение данных сайта для голосования.');
 return value;
}
export function checkedPrediction(x){
 if(!x||!Array.isArray(x.counts)||x.counts.length!==2||!x.counts.every(n=>Number.isSafeInteger(n)&&n>=0)||x.total!==x.counts[0]+x.counts[1]||typeof x.open!=='boolean'||!Number.isSafeInteger(x.closesAt)||![null,'ours','theirs'].includes(x.selected)||typeof x.siteKey!=='string'||x.siteKey.length>100||x.open&&!x.siteKey)throw Error('Некорректный ответ голосования');
 return x;
}
export async function requestPrediction(id,{device,choice,token,fetcher=fetch}={}){
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(id))throw Error('Некорректный матч');
 const headers={...(device?{'X-Prediction-Device':device}:{}),...(choice?{'Content-Type':'application/json'}:{})};
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{const r=await fetcher('/api/predictions/'+id,{method:choice?'POST':'GET',headers,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,...(choice?{body:JSON.stringify({choice,token})}:{})});
 if(!r.ok)throw Error(r.status===409?'Голосование закрыто или проверка уже использована.':r.status===429?'Слишком много голосов или запросов. Попробуйте позже.':r.status===403?'Проверка не пройдена. Попробуйте снова.':r.status===404?'Голосование пока недоступно.':'Не удалось связаться с голосованием.');
 return checkedPrediction(await r.json());}finally{clearTimeout(timer);}
}
let turnstileScript;
function loadChallenge(){
 if(window.turnstile)return Promise.resolve(window.turnstile);
 if(!turnstileScript)turnstileScript=new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';s.async=true;s.referrerPolicy='no-referrer';
  const timer=setTimeout(()=>{s.remove();reject(Error('Проверка Cloudflare недоступна'));},15000);
  s.onload=()=>{clearTimeout(timer);window.turnstile?resolve(window.turnstile):reject(Error('Проверка Cloudflare недоступна'));};
  s.onerror=()=>{clearTimeout(timer);s.remove();reject(Error('Проверка Cloudflare недоступна'));};document.head.append(s);
 }).catch(e=>{turnstileScript=null;throw e;});
 return turnstileScript;
}
export async function challenge(container,siteKey,id){
 const api=await loadChallenge();
 return new Promise((resolve,reject)=>{
  let widget,done=false;const finish=(error,token)=>{if(done)return;done=true;clearTimeout(timer);if(widget!==undefined)api.remove(widget);error?reject(error):resolve(token);};
  const timer=setTimeout(()=>finish(Error('Время проверки истекло. Попробуйте снова.')),90000);
  try{widget=api.render(container,{sitekey:siteKey,action:'prediction',cData:id,appearance:'interaction-only',callback:token=>finish(null,token),'error-callback':()=>finish(Error('Проверка не пройдена. Попробуйте снова.')),'expired-callback':()=>finish(Error('Проверка истекла. Попробуйте снова.'))});}catch(e){finish(e);}
 });
}
export function publicPredictionPanel(id,options){
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const root=el('section','card prediction-card'),title=el('h2','','Кто победит?'),status=el('p','fan-choice-status','Загрузка голосов…'),box=el('div','prediction-challenge'),rows=el('div','prediction-rows'),retry=el('button','archive-link','Обновить');
 status.setAttribute('role','status');retry.type='button';root.append(title,rows,status,box,retry,el('small','muted','Один голос на браузер. Для защиты от накрутки сохраняется случайный идентификатор браузера и используется проверка Cloudflare.'));
 let busy=false,state=null,device=null,lastRead=0;
 try{device=predictionDevice(window,{create:false});}catch(e){status.textContent=e.message;}
 const buttons=options.map(([value,label],i)=>{const b=el('button','prediction-option'),caption=el('span','prediction-label',label),percent=el('strong','prediction-percent','—'),bar=el('span','prediction-track'),fill=el('span','prediction-fill '+value);b.type='button';b.disabled=true;bar.append(fill);b.append(caption,percent,bar);rows.append(b);b.onclick=()=>void vote(value);return {b,percent,fill,value,i};});
 function paint(){for(const {b,percent,fill,value,i} of buttons){const n=state?.total?Math.round(state.counts[i]*100/state.total):0;percent.textContent=state?n+'%':'—';fill.style.width=n+'%';b.disabled=busy||!state?.open||state.selected!==null;b.setAttribute('aria-pressed',String(state?.selected===value));}retry.disabled=busy;}
 function setState(next){state=next;lastRead=Date.now();status.textContent='Голосов: '+next.total+(next.selected?' · Ваш голос учтён':!next.open?' · Голосование закрыто' :'');paint();}
 async function read(){if(busy)return;busy=true;lastRead=Date.now();paint();try{setState(await requestPrediction(id,{device}));}catch(e){state=null;status.textContent=e.message;}finally{busy=false;paint();}}
 async function vote(value){if(busy||!state?.open||state.selected)return;busy=true;paint();status.textContent='Проверка голоса…';try{device=predictionDevice();const token=await challenge(box,state.siteKey,id);setState(await requestPrediction(id,{device,choice:value,token}));}catch(e){status.textContent=e.message;try{const next=await requestPrediction(id,{device});if(next.selected||!next.open)setState(next);else state=next;}catch{state=null;}}finally{busy=false;paint();}}
 retry.onclick=()=>void read();root.refreshPrediction=()=>{if(!busy&&Date.now()-lastRead>35000)void read();};return root;
}
