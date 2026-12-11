/* Durable local transaction rehearsal; SQLite is not a YDB substitute. */
import {DatabaseSync} from 'node:sqlite';
import {exportSyntheticArchive,stageSyntheticArchive} from './yandex-archive-snapshot.mjs';

export function sqliteArchiveRehearsal(file){
 const db=new DatabaseSync(file);
 db.exec(`
   PRAGMA busy_timeout=1000;
   CREATE TABLE IF NOT EXISTS checkpoint(
     owner TEXT NOT NULL, slug TEXT NOT NULL, revision INTEGER NOT NULL,
     digest TEXT NOT NULL, withdrawn TEXT NOT NULL, PRIMARY KEY(owner,slug)
   );
   CREATE TABLE IF NOT EXISTS frozen_archive(
     owner TEXT NOT NULL, slug TEXT NOT NULL, revision INTEGER NOT NULL,
     digest TEXT NOT NULL, PRIMARY KEY(owner,slug)
   );
   CREATE TABLE IF NOT EXISTS public_score(
     owner TEXT NOT NULL, slug TEXT NOT NULL, archive_key TEXT NOT NULL,
     score TEXT NOT NULL, PRIMARY KEY(owner,slug,archive_key)
   );
 `);
 const pointer=db.prepare('SELECT revision,digest,withdrawn FROM checkpoint WHERE owner=? AND slug=?');
 const change=db.prepare(`INSERT INTO checkpoint(owner,slug,revision,digest,withdrawn) VALUES(?,?,?,?,?)
   ON CONFLICT(owner,slug) DO UPDATE SET revision=excluded.revision,digest=excluded.digest,withdrawn=excluded.withdrawn`);
 const frozen=db.prepare('SELECT revision,digest FROM frozen_archive WHERE owner=? AND slug=?');
 const seal=db.prepare('INSERT INTO frozen_archive(owner,slug,revision,digest) VALUES(?,?,?,?)');
 const scores=db.prepare('SELECT archive_key,score FROM public_score WHERE owner=? AND slug=?');
 const clear=db.prepare('DELETE FROM public_score WHERE owner=? AND slug=?');
 const put=db.prepare('INSERT INTO public_score(owner,slug,archive_key,score) VALUES(?,?,?,?)');
 const lookup=db.prepare('SELECT score FROM public_score WHERE owner=? AND slug=? AND archive_key=?');

 function transaction(fn){
  db.exec('BEGIN IMMEDIATE');
  try{
   const result=fn();
   db.exec('COMMIT');
   return result;
  }catch(error){db.exec('ROLLBACK');throw error;}
 }

 function freeze(scope,expected){
  const {owner,slug}=scope;
  return transaction(()=>{
   const curr=pointer.get(owner,slug);
   if(!curr||expected?.owner!==owner||expected?.slug!==slug||
      expected?.revision!==curr.revision||expected?.sha256!==curr.digest)
    throw Error('Archive changed before freeze');
   const rows=scores.all(owner,slug).map(r=>({key:r.archive_key,value:JSON.parse(r.score)}));
   const snapshot=exportSyntheticArchive({owner,slug,revision:curr.revision,rows,withdrawn:JSON.parse(curr.withdrawn)});
   if(snapshot.manifest.sha256!==curr.digest)throw Error('Archive content differs before freeze');
   const existing=frozen.get(owner,slug);
   if(existing&&(existing.revision!==curr.revision||existing.digest!==curr.digest))
    throw Error('Archive freeze differs from checkpoint');
   if(!existing)seal.run(owner,slug,curr.revision,curr.digest);
   return {owner,slug,revision:curr.revision,sha256:curr.digest};
  });
 }

 function install(bytes,manifest,scope){
  const {owner,slug}=scope;
  return transaction(()=>{
   if(frozen.get(owner,slug))throw Error('Archive is frozen');
   const prev=pointer.get(owner,slug);
   const current=prev?{owner,slug,revision:prev.revision,sha256:prev.digest,
    withdrawn:JSON.parse(prev.withdrawn)}:null;
   const {applied,archive}=stageSyntheticArchive(current,bytes,manifest,scope);
   if(applied){
    change.run(owner,slug,archive.revision,archive.sha256,JSON.stringify(archive.withdrawn));
    clear.run(owner,slug);
    for(const row of archive.rows)put.run(owner,slug,row.key,JSON.stringify(row.value));
   }
   return {applied,revision:archive.revision,sha256:archive.sha256};
  });
 }
 const read=(scope,key)=>{const row=lookup.get(scope.owner,scope.slug,key);return row?JSON.parse(row.score):null;};
 return Object.freeze({install,freeze,read,close:()=>db.close()});
}
