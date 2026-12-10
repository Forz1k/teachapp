/* Synthetic only. A future adapter must commit iff work returns, or roll back on throw. */
import {ydbArchiveBatch,verifyYdbArchiveBatch} from './yandex-archive-batch.mjs';

const key='DECLARE $owner AS Utf8; DECLARE $slug AS Utf8;';
const scopeWhere='owner=$owner AND slug=$slug';
const columns='owner,slug,revision,archive_key,withdrawn,payload';
const headFields='owner,slug,revision,sha256,visible_count,withdrawn_count';
export const archiveQueries=Object.freeze({
 head:key+' SELECT '+headFields+' FROM synthetic_archive_head WHERE '+scopeWhere+';',
 read:key+' DECLARE $revision AS Uint64; SELECT '+columns+' FROM synthetic_archive_revision WHERE '+scopeWhere+' AND revision=$revision LIMIT 201;',
 insert:'DECLARE $rows AS List<Struct<owner:Utf8,slug:Utf8,revision:Uint64,archive_key:Utf8,withdrawn:Bool,payload:Utf8?>>; INSERT INTO synthetic_archive_revision ('+columns+') SELECT '+columns+' FROM AS_TABLE($rows);',
 publish:key+' DECLARE $revision AS Uint64; DECLARE $sha256 AS Utf8; DECLARE $visible_count AS Uint32; DECLARE $withdrawn_count AS Uint32; UPSERT INTO synthetic_archive_head ('+headFields+') VALUES ($owner,$slug,$revision,$sha256,$visible_count,$withdrawn_count);'
});

export async function publishYdbArchive(runTransaction,bytes,manifest,scope){
 const {head,rows}=ydbArchiveBatch(bytes,manifest,scope);
 const binding=row=>Object.fromEntries(Object.entries(row).map(([k,v])=>['$'+k,v]));
 const keys=binding({owner:head.owner,slug:head.slug});
 return runTransaction('serializable-read-write',async tx=>{
  const loadHead=async()=>{
   const r=await tx.query(archiveQueries.head,keys);
   if(r.length>1)throw Error('Ambiguous archive head');
   return r[0];
  };
  const loadRevision=revision=>tx.query(archiveQueries.read,{...keys,$revision:revision});
  const old=await loadHead();
  if(old){
   if(old.owner!==head.owner||old.slug!==head.slug||!Number.isSafeInteger(old.revision)||
     old.revision<0||old.revision>head.revision)throw Error('Stale or unrelated archive');
   const previous=await loadRevision(old.revision);
   if(old.revision===head.revision){
    verifyYdbArchiveBatch(bytes,manifest,scope,{head:old,rows:previous});
    return {applied:false,revision:head.revision};
   }
   const removed=new Set(rows.filter(r=>r.withdrawn).map(r=>r.archive_key));
   const markers=previous.filter(r=>r.withdrawn);
   if(previous.length!==old.visible_count+old.withdrawn_count||markers.length!==old.withdrawn_count||
     markers.some(r=>r.owner!==head.owner||r.slug!==head.slug||r.revision!==old.revision||
       r.payload!==null||!removed.has(r.archive_key)))throw Error('Invalid prior withdrawal markers');
  }
  if(rows.length)await tx.query(archiveQueries.insert,{$rows:rows});
  await tx.query(archiveQueries.publish,binding(head));
  verifyYdbArchiveBatch(bytes,manifest,scope,{head:await loadHead(),rows:await loadRevision(head.revision)});
  return {applied:true,revision:head.revision};
 });
}
