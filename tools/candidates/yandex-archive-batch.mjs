/* Typed rows for a synthetic YDB candidate. This module has no storage client. */
import {verifySyntheticArchive} from './yandex-archive-snapshot.mjs';

export function ydbArchiveBatch(bytes,manifest,scope){
 const snapshot=verifySyntheticArchive(bytes,manifest,scope);
 const prefix={owner:snapshot.owner,slug:snapshot.slug,revision:snapshot.revision};
 const rows=[
  ...snapshot.rows.map(row=>({...prefix,archive_key:row.key,withdrawn:false,payload:JSON.stringify(row.value)})),
  ...snapshot.withdrawn.map(row=>({...prefix,archive_key:row.key,withdrawn:true,payload:null}))
 ].sort(compare);
 const head={...prefix,sha256:manifest.sha256,visible_count:manifest.visible,withdrawn_count:manifest.withdrawn};
 return {head,rows};
}

const compare=(a,b)=>a.archive_key<b.archive_key?-1:a.archive_key>b.archive_key?1:0;
const same=(a,b)=>a&&b&&Object.keys(a).length===Object.keys(b).length&&
 Object.keys(a).every(k=>Object.hasOwn(b,k)&&Object.is(a[k],b[k]));

/** Read back just one pinned revision before making it visible to a client. */
export function verifyYdbArchiveBatch(bytes,manifest,scope,received){
 const wanted=ydbArchiveBatch(bytes,manifest,scope);
 if(!same(wanted.head,received?.head)||!Array.isArray(received.rows)||received.rows.length!==wanted.rows.length||
  !received.rows.slice().sort(compare).every((row,i)=>same(wanted.rows[i],row)))
  throw Error('YDB archive readback differs from the verified snapshot');
 return {verified:true,revision:wanted.head.revision,sha256:wanted.head.sha256};
}
