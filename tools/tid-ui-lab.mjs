/* Test-only interface; never imported by the production PWA. */
import {createTidHttpLab} from './tid-http-lab.mjs';
import {createTidClientLab,createTidClientLabScheduler} from './tid-client-lab.mjs';
import {openTidClientLabStore} from './tid-client-store-lab.mjs';
import {createTidBackupLab,verifyTidBackup,restoreTidRecordsLab} from './tid-backup-client-lab.mjs';
import {recoverTidLedger} from './tid-ledger-recovery-lab.mjs';
import {SCHEMA} from '../js/db.js';
import {defaultSettings} from '../js/model.js';
import {projectTidData} from '../js/tid-sync.js';
import {tidDataDigest,checkedTidProjection} from './tid-delta-lab.mjs';
import {decryptBackup} from '../js/privacy.js';
import {BACKUP_VERSION} from '../js/backup.js';
const q=id=>document.getElementById(id),text=(id,v)=>{q(id).textContent=v;};
const blank=()=>projectTidData(Object.fromEntries(Object.keys(SCHEMA).map(n=>[n,n==='meta'?[defaultSettings()]:[]])));
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
let transport,store,scheduler,ctx,run,locked=false,review=null,restoreReview=null,migration=null,epoch=0;
const setBusy=value=>{locked=value;document.body.dataset.busy=String(value);};setBusy(false);
const report=r=>text('status',r.status+(r.revision?' · ревизия '+r.revision:'')+(r.reason?' · '+r.reason:''));
function close(){epoch++;scheduler?.stop();transport?.close();store?.close();transport=store=scheduler=ctx=run=null;review=restoreReview=migration=null;q('credential').value='';q('records').replaceChildren();q('copies').replaceChildren();q('conflicts').replaceChildren();q('restore-id').value='';q('record-name').value='';q('backup-confirm').checked=false;text('status','Сессия закрыта');}
const allowed=e=>()=>epoch===e&&!!ctx;
async function refresh(){
 const row=await store.read();q('records').replaceChildren(...row.local.classes.map(r=>{
  const li=document.createElement('li'),label=document.createElement('span'),btn=document.createElement('button');label.textContent=r.name+' · '+r.id;btn.textContent='Удалить';btn.onclick=()=>action(async()=>{await store.edit(d=>{d.classes=d.classes.filter(x=>x.id!==r.id);});await refresh();});li.append(label,btn);return li;
 }));
}
async function history(){
 const response=await transport.list();check(response.status===200,'history denied');
 q('copies').replaceChildren(...response.body.copies.map(c=>{const o=document.createElement('option');o.value=c.id;o.textContent='Ревизия '+c.revision+' · '+new Date(c.createdAt).toLocaleString('ru-RU');return o;}));
}
const ledger=()=>({getHead:async()=>{const r=await transport.head();check(r.status===200,'head denied');return r.body;},getEntry:r=>transport.entry(r)});
async function backup(manual=false){const r=await createTidBackupLab({...ctx,transport,ledger:ledger(),manual,permitted:allowed(epoch)});if(manual)report(r);await history();return r;}
async function synced(r){report(r);await refresh();if(r.status==='synced')await backup();}
async function action(fn){
 if(locked)return;setBusy(true);try{await fn();}catch(e){console.warn('TID UI LAB operation failed',String(e?.message??'error').slice(0,200));text('status','Операция не завершена. Проверьте состояние и повторите.');}finally{setBusy(false);}
}
async function connect(){
 close();const e=epoch;transport=createTidHttpLab({workspace:q('workspace').value,credential:credential}); // credential captured before close
 const s=await transport.status();check(s.status===200,'status denied '+s.status+' '+String(s.body?.error??''));
 if(s.body.mode!=='v2'){text('status','Протокол: '+s.body.mode);return;}
 await openV2(e);
}
let credential='';
async function openV2(e){
 const info=await transport.key();check(info.status===200,'key denied');ctx={binding:info.body.binding,key:info.body.key};
 store=await openTidClientLabStore({indexedDB,name:'teachapp-tid-lab-'+q('device').value,seed:blank(),binding:ctx.binding});
 run=createTidClientLab({...ctx,store,transport,permitted:allowed(e),online:()=>navigator.onLine});
 scheduler=createTidClientLabScheduler({run:async()=>{if(locked)return {status:'busy'};setBusy(true);try{const r=await run();await synced(r);return r;}finally{setBusy(false);}},events:window,clock:window,onError:()=>text('status','Обмен не завершён; очередь сохранена')});
 await refresh();await history();text('status','TID v2 подключён');const current=scheduler;setTimeout(()=>{if(scheduler===current&&epoch===e)current.start();},0);
}
q('connect').onclick=()=>action(async()=>{credential=q('credential').value;try{await connect();}finally{credential='';}});
q('disconnect').onclick=()=>{if(!locked)close();};
q('migration-review').onclick=()=>action(async()=>{
 check(transport&&!ctx,'migration requires v1');const k=await transport.v1Key(),r=await transport.v1Snapshot();check(k.status===200&&r.status===200&&r.body.revision>0,'source denied');
 const p=await decryptBackup(r.body.envelope,k.body.key);check(p.app==='teachapp-tid-sync'&&p.version===1&&p.backupVersion===BACKUP_VERSION&&p.binding===k.body.binding&&p.revision===r.body.revision,'source mismatch');
 const data=checkedTidProjection(p.data);migration={expectedRevision:r.body.revision,expectedDigest:await tidDataDigest(data),confirmed:true,backupVerified:true};text('status','Проверен снимок 8.1 · ревизия '+r.body.revision);
});
q('migrate').onclick=()=>action(async()=>{check(migration&&q('backup-confirm').checked,'confirmation required');const r=await transport.migrate(migration);check(r.status===201,'migration rejected');migration=null;await openV2(epoch);});
q('sync').onclick=()=>action(async()=>{check(run,'connect first');await synced(await run({initialize:q('import-confirm').checked}));});
q('add').onclick=()=>action(async()=>{const id=q('record-id').value.trim(),name=q('record-name').value.trim();check(store&&/^[a-z0-9-]{1,64}$/.test(id)&&name&&name.length<=100,'invalid record');await store.edit(d=>{const old=d.classes.find(r=>r.id===id);if(old)old.name=name;else d.classes.push({id,name,gradeLevel:7});});await refresh();text('status','Локальные изменения');});
q('review').onclick=()=>action(async()=>{review=await run({review:true,initialize:q('import-confirm').checked});q('conflicts').replaceChildren();for(const c of review.details??[]){const l=document.createElement('label'),s=document.createElement('select');s.dataset.key=c.key;for(const [v,n] of [['','Выбрать'],['local','Локальная версия'],['remote','Облачная версия']]){const o=document.createElement('option');o.value=v;o.textContent=n;s.append(o);}l.append(document.createTextNode(c.store+' · '+c.id+' · локально: '+JSON.stringify(c.local??null)+' · облако: '+JSON.stringify(c.remote??null)+' '),s);q('conflicts').append(l);}report(review);});
q('resolve').onclick=()=>action(async()=>{check(review?.fingerprint,'review required');const choices=Object.fromEntries([...q('conflicts').querySelectorAll('select')].map(s=>[s.dataset.key,s.value]));check(Object.values(choices).every(Boolean),'choice required');const r=await run({initialize:q('import-confirm').checked,resolution:{fingerprint:review.fingerprint,choices,allowDeletes:q('delete-confirm').checked}});review=null;await synced(r);});
q('backup').onclick=()=>action(()=>backup(true));q('history').onclick=()=>action(history);
q('restore-review').onclick=()=>action(async()=>{restoreReview=await restoreTidRecordsLab({...ctx,store,transport,copyId:q('copies').value,selection:[{store:'classes',id:q('restore-id').value}],permitted:allowed(epoch)});report(restoreReview);});
q('restore').onclick=()=>action(async()=>{check(restoreReview?.fingerprint,'review required');const r=await restoreTidRecordsLab({...ctx,store,transport,copyId:q('copies').value,selection:[{store:'classes',id:q('restore-id').value}],confirm:restoreReview.fingerprint,permitted:allowed(epoch)});restoreReview=null;report(r);await refresh();});
q('compact').onclick=()=>action(async()=>{check(q('backup-confirm').checked,'independent copy required');const r=await backup(true);check(r.status==='verified','backup not verified');const current=await recoverTidLedger({...ctx,...ledger()});const response=await transport.compact({expectedRevision:current.revision,expectedDigest:current.digest,confirmed:true,backupVerified:true});check(response.status===201,'compaction rejected');report({status:'compacted',revision:response.body.revision});});
window.addEventListener('pagehide',close);
