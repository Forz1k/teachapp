/* Durable local transaction rehearsal; SQLite is not a YDB substitute. */
import {DatabaseSync} from 'node:sqlite';
import {stageSyntheticArchive} from './yandex-archive-snapshot.mjs';

export function sqliteArchiveRehearsal(file){
 const db=new DatabaseSync(file);
 db.exec(`
   PRAGMA busy_timeout=1000;
   CREATE TABLE IF NOT EXISTS checkpoint(
     owner TEXT NOT NULL, slug TEXT NOT NULL, revision INTEGER NOT NULL,
     digest TEXT NOT NULL, withdrawn TEXT NOT NULL, PRIMARY KEY(owner,slug)
   );
   CREATE TABLE IF NOT EXISTS public_score(
     owner TEXT NOT NULL, slug TEXT NOT NULL, archive_key TEXT NOT NULL,
     score TEXT NOT NULL, PRIMARY KEY(owner,slug,archive_key)
   );
 `);
 const pointer=db.prepare('SELECT revision,digest,withdrawn FROM checkpoint WHERE owner=? AND slug=?');
 const change=db.prepare(`INSERT INTO checkpoint(owner,slug,revision,digest,withdrawn) VALUES(?,?,?,?,?)
   ON CONFLICT(owner,slug) DO UPDATE SET revision=excluded.revision,digest=excluded.digest,withdrawn=excluded.withdrawn`);
 const clear=db.prepare('DELETE FROM public_score WHERE owner=? AND slug=?');
 const put=db.prepare('INSERT INTO public_score(owner,slug,archive_key,score) VALUES(?,?,?,?)');
 const lookup=db.prepare('SELECT score FROM public_score WHERE owner=? AND slug=? AND archive_key=?');

 function install(bytes,manifest,scope){
  const {owner,slug}=scope;
  db.exec('BEGIN IMMEDIATE');
  try{
   const prev=pointer.get(owner,slug);
   const current=prev?{owner,slug,revision:prev.revision,sha256:prev.digest,
    withdrawn:JSON.parse(prev.withdrawn)}:null;
   const {applied,archive}=stageSyntheticArchive(current,bytes,manifest,scope);
   if(applied){
    change.run(owner,slug,archive.revision,archive.sha256,JSON.stringify(archive.withdrawn));
    clear.run(owner,slug);
    for(const row of archive.rows)put.run(owner,slug,row.key,JSON.stringify(row.value));
   }
   db.exec('COMMIT');
   return {applied,revision:archive.revision,sha256:archive.sha256};
  }catch(error){db.exec('ROLLBACK');throw error;}
 }
 const read=(scope,key)=>{const row=lookup.get(scope.owner,scope.slug,key);return row?JSON.parse(row.score):null;};
 return Object.freeze({install,read,close:()=>db.close()});
}
