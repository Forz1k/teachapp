import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  preparePublishedRefresh, verifyAndPromotePublishedRefresh,
} from '../tools/candidates/hybrid-read/viewer/prepare-refresh.mjs';

const initial = 'a'.repeat(64);
const fixture = { schema: 'teachapp-published-viewer-v1', archiveGrouped: false, standings: [], archive: [] };
const prepare = (active = initial) => preparePublishedRefresh({
  readActiveRevision: async () => active, readView: async () => fixture,
});

test('prepares an immutable revision only after reading the current pointer', async () => {
  const order = [];
  const plan = await preparePublishedRefresh({
    readActiveRevision: async () => { order.push('active'); return initial; },
    readView: async () => { order.push('source'); return fixture; },
  });
  assert.deepEqual(order, ['active', 'source']);
  assert.equal(plan.expectedActive, initial);
  assert.match(plan.digest, /^[a-f0-9]{64}$/);
  assert.equal(plan.bytes, Buffer.byteLength(plan.body));
  assert.equal(Object.isFrozen(plan), true);
  assert.equal((await prepare()).digest, plan.digest);
});

test('requires a clean independent readback before passing exact arguments to atomic promotion', async () => {
  const plan = await prepare();
  const order = [];
  const api = {
    readImmutable: async key => { order.push('verify'); assert.equal(key, plan.digest); return plan.body; },
    compareAndPromote: async request => {
      order.push('promote');
      assert.deepEqual(request, { expectedActive: initial, next: plan.digest });
      return 'promoted';
    },
  };
  assert.equal(await verifyAndPromotePublishedRefresh(plan, api), 'promoted');
  assert.deepEqual(order, ['verify', 'promote']);

  for (const payload of [null, '{}', plan.body + ' '])
    await assert.rejects(verifyAndPromotePublishedRefresh(plan, {
      readImmutable: async () => payload,
      compareAndPromote: () => assert.fail('invalid readback cannot promote'),
    }));
});

test('on a concurrent update discards rather than retries the old candidate', async () => {
  const a = await prepare();
  let requests = 0;
  assert.equal(await verifyAndPromotePublishedRefresh(a, {
    readImmutable: async () => a.body,
    compareAndPromote: async () => { requests++; return 'conflict'; },
  }), 'conflict');
  assert.equal(requests, 1);
  await assert.rejects(verifyAndPromotePublishedRefresh(a, {
    readImmutable: async () => a.body,
    compareAndPromote: async () => 'unchanged',
  }), /disagrees/);
});

test('permits an empty pointer on first publish and verifies unchanged revisions', async () => {
  const first = await prepare(null);
  assert.equal(first.expectedActive, null);
  const same = await prepare(first.digest);
  assert.equal(await verifyAndPromotePublishedRefresh(same, {
    readImmutable: async () => same.body,
    compareAndPromote: async input => {
      assert.equal(input.expectedActive, input.next); return 'unchanged';
    },
  }), 'unchanged');
  await assert.rejects(prepare('github-sha-not-a-revision'), /Invalid active revision/);
});
