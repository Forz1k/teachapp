import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {archiveKey} from '../js/public-archive.js';
import {exportSyntheticArchive} from '../tools/candidates/yandex-archive-snapshot.mjs';
import {planSyntheticArchiveReplay as replay,verifySyntheticRollbackReadback as verify}
 from '../tools/candidates/yandex-archive-rollback.mjs';

const scope={owner:'synthetic_owner',slug:'synthetic_team'};
const value={id:'synthetic_match',opponent:'Synthetic rival',startedAt:1700000000000,
 setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:17}]};
const key=archiveKey(value);
const tombstone={key,id:value.id};
const v=(revision,rows=[],withdrawn=[])=>exportSyntheticArchive({...scope,revision,rows,withdrawn});
const a=v(1,[{key,value}]),b=v(2,[],[tombstone]),c=v(3,[],[tombstone]);
const step=(previous,snapshot)=>({from:previous.manifest,snapshot});

test('replay reaches the frozen revision without restoring withdrawn scores',t=>{
 const planned=replay(a,[step(a,b),step(b,c)],c.manifest,scope);
 assert.deepEqual(planned,c);
 assert.deepEqual(JSON.parse(planned.bytes).rows,[]);
 assert.deepEqual(JSON.parse(planned.bytes).withdrawn,[tombstone]);
 const dir=mkdtempSync(join(tmpdir(),'teachapp-replay-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'restored.json');
 writeFileSync(path,JSON.stringify(planned),{flag:'wx',mode:0o600});
 assert.equal(verify(JSON.parse(readFileSync(path,'utf8')),c.manifest,scope).verified,true);
 assert.deepEqual(replay(c,[],c.manifest,scope),c);
 assert.throws(()=>verify(b,c.manifest,scope),/differs/);
 assert.throws(()=>verify({...c,bytes:c.bytes+' '},c.manifest,scope),/digest/);
});

test('gaps, forks, missing withdrawals and unchecked replay tails refuse rollback',()=>{
 const stale=v(2,[{key,value}]);
 assert.throws(()=>replay(a,[step(a,c)],c.manifest,scope),/order/);
 assert.throws(()=>replay(a,[step(a,b),step(stale,c)],c.manifest,scope),/fork/);
 assert.throws(()=>replay(a,[step(a,b)],c.manifest,scope),/reach/);
 assert.throws(()=>replay(a,[step(a,v(2))],v(2).manifest,scope),/disappeared score/);
 assert.throws(()=>replay(b,[step(b,v(3))],v(3).manifest,scope),/withdrawal marker/);
 assert.throws(()=>replay(c,[],b.manifest,scope),/exceeds/);
 assert.throws(()=>replay(a,[],{...a.manifest,slug:'synthetic_other'},scope),/fence/);
});
