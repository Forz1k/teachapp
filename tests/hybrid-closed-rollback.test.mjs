import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifyClosedRollback } from '../tools/candidates/hybrid-read/verify-closed-rollback.mjs';

const payload = '{"v":1,"a":[[1,3,1,[[25,12]]]],"t":[],"r":[]}';
const proof = { bytes: Buffer.byteLength(payload), sha256: createHash('sha256').update(payload).digest('hex') };
const source = () => ({ payload, etags: { archive: '"arc1"', standings: '"tbl1"' } });
const responses = () => ({
  unauthenticated: { status: 403 }, healthy: { status: 200, proof: { ...proof } },
  'injected-fault': { status: 503 },
});
const flow = ['firebase', 'unauthenticated', 'healthy', 'injected-fault', 'firebase'];

async function run({ baseline = source(), rollback = source(), replies = responses() } = {}) {
  const calls = [];
  let reads = 0;
  const result = await verifyClosedRollback({
    readFirebase() {
      calls.push('firebase');
      const value = ++reads === 1 ? baseline : rollback;
      if (value instanceof Error) throw value;
      return value;
    },
    probe(mode) {
      calls.push(mode);
      if (replies[mode] instanceof Error) throw replies[mode];
      return replies[mode];
    },
  });
  return { result, calls };
}

test('closed rehearsal uses a fresh source read after a separately injected fault', async () => {
  assert.deepEqual(await run(), { result: { passed: true, stage: 'verified', ...proof }, calls: flow });
});

for (const [label, stage, stop, change] of [
  ['source unavailable', 'baseline', 1, { baseline: new Error('not exposed') }],
  ['absence of either source ETag', 'baseline', 1, { baseline: { payload, etags: { archive: '"arc1"' } } }],
  ['cached or empty source tag', 'baseline', 1, { baseline: { payload, etags: { archive: 'W/"arc1"', standings: '"tbl1"' } } }],
  ['anonymous request not refused', 'access', 2, { replies: { ...responses(), unauthenticated: { status: 200 } } }],
  ['modified checksum', 'parity', 3, { replies: { ...responses(), healthy: { status: 200, proof: { ...proof, sha256: '0'.repeat(64) } } } }],
  ['wrong byte count', 'parity', 3, { replies: { ...responses(), healthy: { status: 200, proof: { ...proof, bytes: proof.bytes + 1 } } } }],
  ['unapproved fields in the proof', 'parity', 3, { replies: { ...responses(), healthy: { status: 200, proof: { ...proof, payload } } } }],
  ['transport exception is not evidence of injected fault', 'fault', 4, { replies: { ...responses(), 'injected-fault': new Error('not exposed') } }],
  ['healthy answer in fault mode', 'fault', 4, { replies: { ...responses(), 'injected-fault': { status: 200 } } }],
  ['changed source bytes', 'rollback', 5, { rollback: { ...source(), payload: '{}' } }],
  ['changed source ETag with identical projected bytes', 'rollback', 5, { rollback: { payload, etags: { ...source().etags, standings: '"tbl2"' } } }],
  ['rollback source unavailable', 'rollback', 5, { rollback: new Error('not exposed') }],
]) {
  test('closed rehearsal rejects ' + label, async () => {
    assert.deepEqual(await run(change), { result: { passed: false, stage }, calls: flow.slice(0, stop) });
  });
}
