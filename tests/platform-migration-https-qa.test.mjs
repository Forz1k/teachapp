import test from 'node:test';
import assert from 'node:assert/strict';
import {createMigrationQaGate} from '../tools/platform-migration-https-qa.mjs';

test('closed migration gate is loopback-only, rejects anonymous and foreign workspaces, and never forwards the gateway secret',async t=>{
 const seen=[];
 const gate=await createMigrationQaGate((path,init)=>{seen.push({path,init});return new Response('{"ok":true}');});
 t.after(gate.close);
 const route='/v1/workspaces/tid-migrate/account-sync/v2/status';
 const key={'x-teachapp-qa-guard':gate.secret};
 assert.equal(new URL(gate.base).hostname,'127.0.0.1');
 const missing=await fetch(gate.base+route);assert.equal(missing.status,401);assert.deepEqual(await missing.json(),{code:'unauthorized',proof:gate.proof});
 assert.equal((await fetch(gate.base+route,{headers:{...key,'x-teachapp-qa-guard':'0'.repeat(64)}})).status,401);
 assert.equal((await fetch(gate.base+route+'?private=1',{headers:key})).status,404);
 const other=await fetch(gate.base+'/v1/workspaces/foreign/account-sync/v2/status',{headers:key});assert.equal(other.status,404);assert.deepEqual(await other.json(),{code:'outside-fixture',proof:gate.proof});
 assert.equal((await fetch(gate.base+route,{method:'POST',headers:key})).status,404);
 assert.deepEqual(seen,[]);
 const r=await fetch(gate.base+route,{headers:{...key,Authorization:'Bearer synthetic'}});
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.deepEqual(await r.json(),{ok:true});
 assert.deepEqual(seen,[{path:route,init:{method:'GET',headers:{Authorization:'Bearer synthetic'}}}]);
 gate.close();
 await assert.rejects(fetch(gate.base+route,{headers:key}));
});
