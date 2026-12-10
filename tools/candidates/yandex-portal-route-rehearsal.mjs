/* Local 13.0 rehearsal: no network, credentials, DNS, writes or real workspace IDs. */
import {createHash} from 'node:crypto';
import {viewerTarget,portalAddress} from '../../js/public-portal.js';

const publicPaths=new Map([
 ['https://live.synthetic.test',new Set(['/', '/live/', '/live/index.html'])],
 ['https://pages.synthetic.test',new Set(['/teachapp/live/', '/teachapp/live/index.html'])],
]);
const targetPaths=new Set(['match','archive','fixture']);
const parameters=new Set(['db','owner','team',...targetPaths]);

export function syntheticPortalRoute({firebaseHost,owner,slug,backupBytes,candidateBytes}={}){
 const address=portalAddress(firebaseHost,owner,slug);
 if(new URL(address).origin!=='https://demo-teachapp-migration.firebaseio.com'||
    !owner.startsWith('synthetic_')||!slug.startsWith('synthetic_'))
  throw Error('Только синтетическая страница');
 const checksum=value=>{
  if(!(value instanceof Uint8Array)||!value.byteLength||value.byteLength>1024*1024)
   throw Error('Нужны ограниченные байты снимка');
  return createHash('sha256').update(value).digest('hex');
 };
 const sourceDigest=checksum(backupBytes),restoredDigest=checksum(candidateBytes);
 if(sourceDigest!==restoredDigest)throw Error('Копия не совпадает с исходным снимком');
 let revision=0,backend='firebase';
 const read=()=>Object.freeze({revision,backend,address,sha256:sourceDigest});
 function switchTo(next,{expectedRevision,observedDigest}={}){
  if(!['firebase','yandex-candidate'].includes(next)||expectedRevision!==revision)throw Error('Ревизия маршрута не подтверждена');
  if(observedDigest!==sourceDigest)throw Error('Контрольная сумма не подтверждена');
  if(backend!==next){backend=next;revision++;}
  return read();
 }
 function resolve(input){
  const u=new URL(input),path=publicPaths.get(u.origin);
  if(!path?.has(u.pathname)||u.username||u.password||u.hash)throw Error('Неизвестный публичный адрес');
  const q=u.searchParams,params=[...q.keys()];
  if(params.some(k=>!parameters.has(k)||q.getAll(k).length!==1))throw Error('Некорректная публичная ссылка');
  const explicit=params.some(k=>['db','owner','team'].includes(k));
  // Bare primary viewer links resolve to the one preconfigured synthetic
  // portal instead of using the production default in viewerTarget.
  if(!explicit){q.set('db',firebaseHost);q.set('owner',owner);q.set('team',slug);}
  if(viewerTarget(u.href).address!==address)throw Error('Другая публичная страница');
  const targets=params.filter(k=>targetPaths.has(k));
  if(targets.length>1)throw Error('Неоднозначная ссылка');
  const kind=targets[0]??'home',key=targets.length?q.get(kind):null;
  if(key!==null&&!(kind==='archive'?/^\d{16}_[A-Za-z0-9_-]{1,100}$/:/^[A-Za-z0-9_-]{1,100}$/).test(key))
   throw Error('Некорректный ключ');
  return {...read(),kind,key};
 }
 return Object.freeze({read,resolve,switchTo});
}
