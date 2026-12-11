/* Offline contract for reading the active synthetic YDB revision. */
import {archiveQueries} from './yandex-archive-ydb-plan.mjs';
import {exportSyntheticArchive} from './yandex-archive-snapshot.mjs';
import {verifyYdbArchiveBatch} from './yandex-archive-batch.mjs';

const synthetic=/^synthetic_[A-Za-z0-9_-]{1,60}$/;
const digest=/^[a-f0-9]{64}$/;
const keyPattern=/^\d{16}_synthetic_[A-Za-z0-9_-]{1,60}$/;
const bounded=n=>Number.isSafeInteger(n)&&n>=0&&n<=200;

export async function readActiveYdbArchive(runTransaction,scope){
 const {owner,slug}=scope??{};
 if(typeof owner!=='string'||typeof slug!=='string'||!synthetic.test(owner)||!synthetic.test(slug))
  throw Error('Invalid synthetic archive scope');
 const keys={$owner:owner,$slug:slug};
 return runTransaction('snapshot-read-only',async tx=>{
  const heads=await tx.query(archiveQueries.head,keys);
  if(!Array.isArray(heads)||heads.length>1)throw Error('Ambiguous archive head');
  if(!heads.length)return null;
  const [head]=heads;
  if(!head||head.owner!==owner||head.slug!==slug||!Number.isSafeInteger(head.revision)||
     head.revision<0||typeof head.sha256!=='string'||!digest.test(head.sha256)||
     !bounded(head.visible_count)||!bounded(head.withdrawn_count)||
     head.visible_count+head.withdrawn_count>200)throw Error('Invalid active archive head');
  const stored=await tx.query(archiveQueries.read,{...keys,$revision:head.revision});
  if(!Array.isArray(stored)||stored.length!==head.visible_count+head.withdrawn_count)
   throw Error('Incomplete active archive');
  const rows=[],withdrawn=[];
  let size=0;
  for(const row of stored){
   if(!row||row.owner!==owner||row.slug!==slug||row.revision!==head.revision||
      typeof row.withdrawn!=='boolean'||typeof row.archive_key!=='string'||!keyPattern.test(row.archive_key))
    throw Error('Unrelated active archive row');
   const key=row.archive_key;
   if(row.withdrawn)withdrawn.push({key,id:key.slice(17)});
   else{
    if(typeof row.payload!=='string'||(size+=Buffer.byteLength(row.payload))>262144)
     throw Error('Invalid active archive payload');
    rows.push({key,value:JSON.parse(row.payload)});
   }
  }
  const {bytes,manifest}=exportSyntheticArchive({owner,slug,revision:head.revision,rows,withdrawn});
  verifyYdbArchiveBatch(bytes,manifest,{owner,slug},{head,rows:stored});
  return {bytes,manifest};
 });
}
