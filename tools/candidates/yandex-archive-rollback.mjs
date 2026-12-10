/* Offline rollback rehearsal. The caller supplies one confirmed frozen synthetic fence. */
import {exportSyntheticArchive,verifySyntheticArchive,stageSyntheticArchive} from './yandex-archive-snapshot.mjs';

function checkFence(fence,scope){
 if(!scope||!fence||fence.owner!==scope.owner||fence.slug!==scope.slug||
    !Number.isSafeInteger(fence.revision)||fence.revision<0||
    typeof fence.sha256!=='string'||!/^[a-f0-9]{64}$/.test(fence.sha256))
  throw Error('Invalid rollback fence');
}
const same=(a,b)=>a.revision===b.revision&&a.sha256===b.sha256;

/** Plan only: does not route traffic, mutate a database, or claim a verified rollback. */
export function planSyntheticArchiveReplay(base,chain,fence,scope){
 checkFence(fence,scope);
 if(!Array.isArray(chain)||chain.length>200)throw Error('Invalid rollback replay length');
 const snapshot=verifySyntheticArchive(base?.bytes,base?.manifest,scope);
 let current={...snapshot,sha256:base.manifest.sha256};
 if(current.revision>fence.revision)throw Error('Base exceeds rollback fence');
 for(const item of chain){
  if(!item||!same(item.from??{},current)||item.snapshot?.manifest?.revision!==current.revision+1||
     item.snapshot.manifest.revision>fence.revision)
   throw Error('Invalid rollback replay order or fork');
  const next=item.snapshot;
  const staged=stageSyntheticArchive(current,next.bytes,next.manifest,scope).archive;
  const accounted=new Set([...staged.rows,...staged.withdrawn].map(row=>row.key));
  if(current.rows.some(row=>!accounted.has(row.key)))throw Error('Missing withdrawal for disappeared score');
  current=staged;
 }
 if(!same(fence,current))throw Error('Replay did not reach the frozen rollback fence');
 return exportSyntheticArchive(current);
}

/** Accept only an independent exact readback at the freeze fence before switching back. */
export function verifySyntheticRollbackReadback(readback,fence,scope){
 checkFence(fence,scope);
 const result=verifySyntheticArchive(readback?.bytes,readback?.manifest,scope);
 if(!same(fence,readback.manifest)||result.revision!==fence.revision)
  throw Error('Restored archive differs from rollback fence');
 return {verified:true,revision:fence.revision,sha256:fence.sha256};
}
