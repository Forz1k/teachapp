import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rehearseReadRollback } from '../tools/candidates/hybrid-read/rollback-rehearsal.mjs';

const payload = '{"a":[[1,3,1,[[25,12]]]],"t":[],"r":[]}';
const sha256 = createHash('sha256').update(payload).digest('hex');

for (const [label, createReader, expected] of [
  ['verified candidate', () => ({ payload, sha256 }), 'matched'],
  ['bad stored checksum', () => ({ payload, sha256: '0'.repeat(64) }), 'mismatch'],
  ['modified payload', () => ({ payload: '{}', sha256 }), 'mismatch'],
  ['missing candidate row', () => null, 'mismatch'],
  ['YDB unavailable', () => { throw Error('fixture outage'); }, 'unavailable'],
]) {
  test('independent source read after ' + label, async () => {
    const calls = [];
    const result = await rehearseReadRollback({
      readFirebase() { calls.push('firebase'); return payload; },
      readYdb() { calls.push('ydb'); return createReader(); },
    });
    assert.deepEqual(result, { candidate: expected, rollback: 'firebase', sha256 });
    assert.deepEqual(calls, ['firebase', 'ydb', 'firebase']);
  });
}

test('rejects a changed or inaccessible source instead of claiming a safe rollback', async () => {
  for (const result of ['{}', null]) {
    let calls = 0;
    await assert.rejects(rehearseReadRollback({
      readFirebase() { return ++calls === 1 ? payload : result; },
      readYdb: () => ({ payload, sha256 }),
    }), /Firebase changed/);
  }
  await assert.rejects(rehearseReadRollback({
    readFirebase: () => null, readYdb: () => assert.fail('Read without a baseline'),
  }), /baseline unavailable/);
});
