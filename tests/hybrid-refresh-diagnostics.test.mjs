import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePrivateRefreshResult } from '../tools/candidates/hybrid-read/viewer/published-refresh-runner.mjs';
import { refreshPreflight } from '../tools/candidates/hybrid-read/viewer/refresh-preflight.mjs';

const timer = 'a'.repeat(20);
const env = { TEACHAPP_REFRESH_ENABLED: 'true', TEACHAPP_REFRESH_TIMER_ID: timer };
const context = { token: { access_token: 'fixture-private-value' } };
const event = { messages: [{ event_metadata: { event_type: 'yandex.cloud.events.serverless.triggers.TimerMessage' },
  details: { trigger_id: timer, payload: 'raw-message-not-for-logs' } }] };
const view = { schema: 'teachapp-published-viewer-v1', archiveGrouped: false, standings: [], archive: [] };
const readView = async () => view;
const throwPrivate = () => { throw Error('private service error'); };

function storage(damages = '') {
  let payload;
  return {
    readActiveRevision: async () => { if (damages === 'ydb_pointer') throwPrivate(); return null; },
    writeImmutable: async ({ body }) => { if (damages === 'ydb_stage') throwPrivate(); payload = body; },
    readImmutable: async () => {
      if (damages === 'ydb_readback') throwPrivate();
      return damages === 'verify_snapshot' ? payload + ' ' : payload;
    },
    compareAndPromote: async () => { if (damages === 'ydb_promote') throwPrivate(); return 'promoted'; },
    close() {},
  };
}

test('timer reports the entry point even when the message or identity is refused', async () => {
  const traces = [];
  const noConnect = () => assert.fail('refused event must not connect');
  for (const [e, ctx, expectedState, expectedStage, outcome] of [
    [{ messages: [] }, context, 'refused', 'timer_gate', 'refused'],
    [event, {}, 'failed', 'runtime_identity', 'failed'],
  ]) {
    traces.length = 0;
    const result = await makePrivateRefreshResult(e, ctx, env, noConnect, readView, x => traces.push(x));
    assert.equal(result.state, expectedState);
    assert.deepEqual(traces[0], { mode: 'timer', stage: 'entry', outcome: 'start' });
    assert.deepEqual(traces.at(-1), { mode: 'timer', stage: expectedStage, outcome });
  }
});

test('each failed step emits one fixed code, without raw request or service errors', async () => {
  for (const fail of ['firebase_read', 'ydb_connect', 'ydb_pointer', 'ydb_stage', 'ydb_readback', 'verify_snapshot', 'ydb_promote']) {
    const traces = [];
    const result = await makePrivateRefreshResult(event, context, env, async () => {
      if (fail === 'ydb_connect') throwPrivate();
      return storage(fail);
    }, fail === 'firebase_read' ? throwPrivate : readView, x => traces.push(x));
    assert.deepEqual(result, { state: 'failed' });
    assert.deepEqual(traces.at(-1), { mode: 'timer', stage: fail, outcome: 'failed' });
    assert.doesNotMatch(JSON.stringify(traces), /private service error|fixture-private-value|raw-message-not-for-logs/);
  }
  const OK = [];
  const result = await makePrivateRefreshResult(event, context, env, async () => storage(), readView, v => {
    OK.push(v); throw Error('logging must not affect publication');
  });
  assert.equal(result.state, 'promoted');
  assert.deepEqual(OK.at(-1), { mode: 'timer', stage: 'complete', outcome: 'promoted' });
});

test('preflight is disabled by default and rejects wrong keys, unknown modes and expired windows without I/O', async () => {
  const key = 'x'.repeat(43), now = Date.parse('2026-12-13T21:00:00Z');
  const probe = { mode: 'read-only-preflight', key };
  const config = { TEACHAPP_REFRESH_PREFLIGHT: 'true', TEACHAPP_REFRESH_PREFLIGHT_KEY: key,
    TEACHAPP_REFRESH_PREFLIGHT_EXPIRES_AT: new Date(now + 60000).toISOString() };
  const nope = () => assert.fail('Invalid preflight must not do I/O');
  assert.deepEqual(await refreshPreflight(probe, context, {}, nope, nope, () => now), { state: 'disabled' });
  assert.deepEqual(await refreshPreflight({ ...probe, key: 'y'.repeat(43) }, context, config, nope, nope, () => now), { state: 'refused' });
  assert.deepEqual(await refreshPreflight({ ...probe, action: 'write' }, context, config, nope, nope, () => now), { state: 'refused' });
  assert.deepEqual(await refreshPreflight(probe, context, config, nope, nope, () => now + 60000), { state: 'refused' });
});

test('preflight diagnoses Firebase and YDB independently and cannot write even with the update flag on', async () => {
  const key = 'x'.repeat(43), now = Date.parse('2026-12-13T21:00:00Z');
  const probe = { mode: 'read-only-preflight', key };
  const config = { TEACHAPP_REFRESH_ENABLED: 'true', TEACHAPP_REFRESH_PREFLIGHT: 'true',
    TEACHAPP_REFRESH_PREFLIGHT_KEY: key, TEACHAPP_REFRESH_PREFLIGHT_EXPIRES_AT: new Date(now + 60000).toISOString() };
  let reads = 0, closed = 0;
  const connect = async () => ({
    readActiveRevision: async () => { reads++; return null; },
    close: () => { closed++; },
    writeImmutable: () => assert.fail('Probe cannot write'),
    compareAndPromote: () => assert.fail('Probe cannot update pointer'),
  });
  const healthy = await refreshPreflight(probe, context, config, connect, readView, () => now);
  assert.equal(healthy.state, 'ready');
  assert.equal(healthy.ydb, 'empty');
  assert.match(healthy.source.digest, /^[0-9a-f]{64}$/);
  assert.equal(healthy.source.bytes, Buffer.byteLength(JSON.stringify(view)));
  assert.deepEqual(await refreshPreflight(probe, context, config, connect, throwPrivate, () => now),
    { state: 'failed', ydb: 'empty', source: null });
  assert.deepEqual(await refreshPreflight(probe, {}, config, connect, readView, () => now),
    { state: 'failed', ydb: 'unavailable', source: healthy.source });
  assert.equal(reads, 2);
  assert.equal(closed, 2);
});
