/* Isolated UI preview of the exact reviewed static package. No production bindings.
 * Only public, immutable GitHub blobs from the explicit release allowlist.
 * Every upstream response is verified against its Git blob identity before use. */
import {files,sourceRevision} from './ui-acceptance-manifest.mjs';
const types={html:'text/html; charset=utf-8',js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',webmanifest:'application/manifest+json',svg:'image/svg+xml',png:'image/png'};
export const csp="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob: data:; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'";
function headers(type,extra={}){
 return {'Content-Type':type,'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':csp,'Referrer-Policy':'no-referrer','X-TeachApp-Preview-SHA':sourceRevision,'Cache-Control':'no-store',...extra};
}
function json(value,status=200){return new Response(JSON.stringify(value),{status,headers:headers('application/json; charset=utf-8')});}
const home='<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TeachApp 9.9 · Визуальная приёмка</title><style>body{font:17px system-ui;background:#10141c;color:#f1f5fa;max-width:660px;margin:32px auto;padding:0 20px;line-height:1.55}h1{font-size:28px}a{display:inline-block;padding:12px 16px;border-radius:10px;background:#3165ac;color:white;text-decoration:none}small{color:#acb8c8}</style></head><body><small>ИЗОЛИРОВАННЫЙ ТЕСТ · 9.9.0</small><h1>Визуальная приёмка TeachApp</h1><p>Это точные статические файлы кандидата PR #244. Рабочие аккаунты, Firebase и синхронизация недоступны. Используйте только вымышленные данные. Хранилище браузера отдельное.</p><p><a href="/">Открыть приложение</a></p><p>В тренерском кабинете откройте команду и «Тестовый LIVE-матч». Можно проверить оформление, начисление очков, эйс, атаку, статистику и сохранность локального черновика.</p><p>Облачная приёмка проводится отдельно. Не используйте эту страницу для реальных матчей.</p></body></html>';
export function fileFor(path){
 if(path==='/')return 'index.html';if(path==='/live/')return 'live/index.html';
 if(!path.startsWith('/')||path.includes('%')||path.includes('\\'))return null;
 const p=path.slice(1);return Object.hasOwn(files,p)?p:null;
}
export async function blobMatches(bytes,meta){
 if(bytes.byteLength!==meta.size)return false;
 const prefix=new TextEncoder().encode('blob '+bytes.byteLength+'\0'),all=new Uint8Array(prefix.length+bytes.byteLength);
 all.set(prefix);all.set(bytes,prefix.length);
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1',all)),b=>b.toString(16).padStart(2,'0')).join('');
 return sha===meta.sha;
}
export async function servePreview(request,env,ctx,upstream=fetch,cache=globalThis.caches?.default,now=Date.now()){
 const u=new URL(request.url),expires=Number(env.UI_PREVIEW_EXPIRES_AT);
 if(env.UI_PREVIEW_MODE!=='isolated'||u.origin!==env.UI_PREVIEW_ORIGIN||!Number.isSafeInteger(expires)||now>=expires)return json({error:'preview-disabled'},404);
 if(!['GET','HEAD'].includes(request.method))return json({error:'method'},405);
 if(u.pathname==='/__health')return json({status:'isolated-ui-preview',version:'9.9.0',revision:sourceRevision,files:Object.keys(files).length,expiresAt:expires,production:false});
 if(u.pathname==='/preview-info')return new Response(request.method==='HEAD'?null:home,{headers:headers(types.html)});
 const file=fileFor(u.pathname);if(!file)return json({error:'not-found'},404);
 const meta=files[file],type=types[file.split('.').at(-1)];
 if(!type)return json({error:'type'},404);
 const cacheKey=new Request(u.origin+'/'+file+'?immutable='+sourceRevision),opts=headers(type,{'Cache-Control':'public, max-age=900'});
 try{
  // Do not let a caller provide any origin, credentials, path or redirect.
  let response=await cache?.match(cacheKey);
  if(!response){
   const url='https://raw.githubusercontent.com/Forz1k/teachapp/'+sourceRevision+'/'+file;
   const r=await upstream(url,{method:'GET',redirect:'error',headers:{Accept:'*/*'}});
   if(!r.ok||!r.body)throw Error('upstream');
   const reader=r.body.getReader(),bytes=new Uint8Array(meta.size);let used=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;if(used+value.byteLength>bytes.byteLength){await reader.cancel();throw Error('size');}bytes.set(value,used);used+=value.byteLength;}}finally{reader.releaseLock();}
   if(used!==meta.size||!await blobMatches(bytes,meta))throw Error('integrity');
   response=new Response(bytes,{headers:opts});
   if(cache&&ctx?.waitUntil)ctx.waitUntil(cache.put(cacheKey,response.clone()).catch(()=>{}));
  }
  return new Response(request.method==='HEAD'?null:response.body,{status:200,headers:opts});
 }catch{return json({error:'verified-asset-unavailable'},503);}
}
export default {fetch:servePreview};
