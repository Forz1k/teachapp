import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {planSyntheticPublicSource as plan} from '../tools/candidates/yandex-firebase-public-inventory.mjs';

const scope={owner:'synthetic_owner',slug:'synthetic_team'};
const legacy={phase:'legacy',generation:0},modern={phase:'v3',generation:3};
const rules=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8')).rules;
const shard='/synthetic_owner/synthetic_team.json';

test('inventory reuses the portal paths and never includes root, grants or inactive archive',()=>{
 const old=plan(scope,legacy),next=plan(scope,modern,{previous:legacy});
 assert.equal(old.writes,false);
 assert.equal(old.opensDatabase,false);
 assert.deepEqual(next.reads.map(r=>r.path),[
  '/publicTeams'+shard,'/publicMedia'+shard,'/archiveMigration'+shard,'/publicMatchArchiveV3'+shard
 ]);
 assert.deepEqual(old.reads.at(-1),{kind:'active-archive',path:'/publicMatchArchive'+shard,limit:42,order:'$key'});
 assert.deepEqual(next.reads.at(-1),{kind:'active-archive',path:'/publicMatchArchiveV3'+shard,limit:42,order:'sortKey'});
 assert.doesNotMatch(JSON.stringify(next),/publishers|credentials|https?:|auth=/);
 const candidate=rules('firebase-portal-v2.rules.json');
 const previous=rules('firebase-portal.rules.json');
 assert.equal(previous['.read'],false);
 assert.equal(previous.publicMatchArchive,undefined);
 assert.ok(next.reads.every(({path})=>candidate[path.split('/')[1]]?.['$uid']?.['$slug']));
 assert.match(candidate.publicMatchArchive['$uid']['$slug']['.read'],/query\.limitToLast <= 42/);
 assert.match(candidate.publicMatchArchiveV3['$uid']['$slug']['.read'],/query\.limitToLast <= 42/);
});

test('inventory blocks drift, unrelated identities, unconfirmed routes and a second freeze',()=>{
 assert.throws(()=>plan(scope,legacy,{previous:modern}),/Stale/);
 assert.throws(()=>plan(scope,{phase:'legacy',generation:3},{previous:modern}),/Stale/);
 assert.throws(()=>plan(scope,{phase:'v3',generation:0}),/Unconfirmed/);
 assert.throws(()=>plan(scope,{phase:'unknown',generation:1}),/Unconfirmed/);
 assert.throws(()=>plan(scope,{phase:'frozen',generation:1}),/already frozen/);
 assert.throws(()=>plan({...scope,slug:'synthetic_bad/path'},legacy),/Invalid/);
 assert.throws(()=>plan({...scope,owner:'user_credentials'},legacy),/Invalid/);
});
