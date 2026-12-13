import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { createPublishedStore, SCAN_CURRENT, SCAN_REVISION, ADD_REVISION, SET_CURRENT } from '../tools/candidates/hybrid-read/viewer/ydb-published-store.mjs';
import { runPublishedRefresh, chooseCurrentPublishedViewer, makePrivateRefreshResult } from '../tools/candidates/hybrid-read/viewer/published-refresh-runner.mjs';
import { stageYandexRefresh } from '../tools/candidates/hybrid-read/viewer/package-yandex-refresh.mjs';

const asView = name => ({ schema: 'teachapp-published-viewer-v1', archiveGrouped: false,
  standings: [{ group: 'B', rows: [{ name }] }], archive: [] });
const at = Date.parse('2026-12-13T20:20:00.000Z');
function fakeYdb() {
  const calls = [], data = { active: null, revisions: new Map() };
  let tail = Promise.resolve();
  function make(tx) {
    return statement => {
      const bound = {};
      const object = {
        parameter(key, value) { bound[key] = value; return this; },
        async timeout(ms) {
          calls.push({ statement, bound, tx, ms });
          assert.equal(ms, 2500);
          switch (statement) {
            case SCAN_CURRENT: return [data.active ? [{ ...data.active }] : []];
            case SCAN_REVISION: return [data.revisions.has(bound.digest) ?
              [{ payload: data.revisions.get(bound.digest) }] : []];
            case ADD_REVISION:
              assert.equal(tx, 'serializableReadWrite');
              assert.equal(data.revisions.has(bound.digest), false);
              data.revisions.set(bound.digest, bound.payload); return [];
            case SET_CURRENT:
              assert.equal(tx, 'serializableReadWrite');
              assert.equal(data.revisions.has(bound.digest), true);
              data.active = { digest: bound.digest, checked_at: bound.checked }; return [];
            default: assert.fail('Unexpected SQL');
          }
        },
      };
      return object;
    };
  }
  const sql = make(null);
  sql.begin = (options, task) => {
    const { isolation, idempotent, timeout } = options;
    assert.equal(timeout, 6000);
    assert.equal(idempotent, isolation === 'snapshotReadOnly');
    const run = tail.then(() => task(make(isolation)));
    tail = run.catch(() => {});
    return run;
  };
  return { calls, data, store: createPublishedStore(sql, value => value) };
}

test('refresh stores only immutable data, independently reads it, and promotes within one RW transaction', async () => {
  const { store, calls, data } = fakeYdb();
  const view = asView('Гимназия');
  const r = await runPublishedRefresh({ store, readView: async () => view, now: () => at });
  assert.equal(r.state, 'promoted');
  assert.equal(r.digest, data.active.digest);
  assert.equal(data.revisions.get(r.digest), JSON.stringify(view));
  assert.deepEqual(calls.map(x => [x.statement, x.tx]), [
    [SCAN_CURRENT, null], [SCAN_REVISION, 'serializableReadWrite'],
    [ADD_REVISION, 'serializableReadWrite'], [SCAN_REVISION, null],
    [SCAN_CURRENT, 'serializableReadWrite'], [SCAN_REVISION, 'serializableReadWrite'],
    [SET_CURRENT, 'serializableReadWrite'],
  ]);
  assert.equal(JSON.stringify(r).includes('Гимназия'), false);
  assert.equal((await runPublishedRefresh({ store, readView: async () => view, now: () => at + 1000 })).state, 'unchanged');
  assert.equal(data.revisions.size, 1);
  assert.equal(data.active.checked_at, new Date(at + 1000).toISOString());
  assert.equal((await runPublishedRefresh({ store, readView: async () => view, now: () => at })).state, 'conflict');
  assert.equal(data.active.checked_at, new Date(at + 1000).toISOString());
  assert.equal((await store.readCurrentSnapshot()).body, JSON.stringify(view));
  assert.deepEqual(calls.slice(-2).map(x => x.tx), ['snapshotReadOnly', 'snapshotReadOnly']);
});

test('older concurrent refresh cannot replace newer pointer and source failure performs no writes', async () => {
  const { store, data, calls } = fakeYdb();
  await assert.rejects(runPublishedRefresh({ store, readView: async () => { throw Error('unstable source'); }, now: () => at }));
  assert.deepEqual(calls.map(c => c.statement), [SCAN_CURRENT]);
  let release, started;
  const wait = new Promise(r => { release = r; });
  const began = new Promise(r => { started = r; });
  const slow = runPublishedRefresh({ store, readView: async () => { started(); await wait; return asView('older'); }, now: () => at });
  await began;
  const newer = await runPublishedRefresh({ store, readView: async () => asView('newer'), now: () => at + 500 });
  release();
  assert.equal((await slow).state, 'conflict');
  assert.equal(data.active.digest, newer.digest);
});

test('stale, damaged, future, or unreadable YDB falls back to fresh independent public data', async () => {
  const { store } = fakeYdb();
  const old = asView('old'), fresh = asView('fresh');
  await runPublishedRefresh({ store, readView: async () => old, now: () => at });
  const good = await store.readCurrentSnapshot();
  const fail = async () => { throw Error('sensitive backend reason'); };
  const withoutFirebase = () => assert.fail('should not read Firebase');
  assert.deepEqual(await chooseCurrentPublishedViewer({ readYdb: async () => good, enabled: true,
    readFirebase: withoutFirebase, now: () => at + 1 }), { source: 'ydb', model: old });
  for (const [readYdb, now, reason] of [
    [async () => good, () => at + 600001, 'stale'],
    [async () => good, () => at - 1, 'stale'],
    [async () => ({ ...good, checkedAt: '2026-12-13' }), () => at + 1, 'stale'],
    [async () => ({ ...good, body: JSON.stringify(fresh) }), () => at + 1, 'unverified'],
    [fail, () => at + 1, 'unverified'],
  ]) assert.deepEqual(await chooseCurrentPublishedViewer({ enabled: true, readYdb, now,
    readFirebase: async () => fresh }), { source: 'firebase', reason, model: fresh });
  assert.deepEqual(await chooseCurrentPublishedViewer({ readYdb: () => assert.fail('YDB disabled'), readFirebase: async () => fresh }),
    { source: 'firebase', reason: 'disabled', model: fresh });
  assert.deepEqual(await chooseCurrentPublishedViewer({ enabled: true, readYdb: fail, readFirebase: fail }),
    { source: 'unavailable', reason: 'unverified', model: null });
});

test('scheduled writer is off by default, checks the exact timer, and only returns safe metadata', async () => {
  const timer = 'a'.repeat(20), { store } = fakeYdb();
  let closed = 0;
  const context = { token: { access_token: 'fixture' } };
  const event = { messages: [{ event_metadata: { event_type: 'yandex.cloud.events.serverless.triggers.TimerMessage' },
    details: { trigger_id: timer } }] };
  const env = { TEACHAPP_REFRESH_ENABLED: 'true', TEACHAPP_REFRESH_TIMER_ID: timer };
  const denied = () => assert.fail('must not connect');
  assert.deepEqual(await makePrivateRefreshResult(event, context, {}, denied), { state: 'disabled' });
  assert.deepEqual(await makePrivateRefreshResult({}, context, env, denied), { state: 'refused' });
  assert.deepEqual(await makePrivateRefreshResult({ messages: [...event.messages, ...event.messages] }, context, env, denied),
    { state: 'refused' });
  const connector = async ({ iamToken }) => {
    assert.equal(iamToken, 'fixture');
    return { ...store, close: () => closed++ };
  };
  const result = await makePrivateRefreshResult(event, context, env, connector, async () => asView('hidden'));
  assert.equal(result.state, 'promoted');
  assert.equal(JSON.stringify(result).includes('hidden'), false);
  assert.equal(closed, 1);
  assert.deepEqual(await makePrivateRefreshResult(event, context, env, connector, async () => { throw Error('secret'); }),
    { state: 'failed' });
  assert.equal(closed, 2);
});

test('real staged refresh entrypoint imports its complete dependency closure without starting a deployment', async () => {
  const root = await mkdtemp(join(tmpdir(), 'teachapp-yc-refresh-'));
  const env = process.env.TEACHAPP_REFRESH_ENABLED;
  delete process.env.TEACHAPP_REFRESH_ENABLED;
  try {
    const output = join(root, 'staged');
    assert.deepEqual(await stageYandexRefresh(output), { entrypoint: 'index.handler', runtime: 'nodejs22' });
    assert.deepEqual((await readdir(output)).sort(), ['index.js', 'js', 'package-lock.json', 'package.json', 'tools']);
    const { handler } = createRequire(import.meta.url)(join(output, 'index.js'));
    assert.deepEqual(await handler({}, {}), { state: 'disabled' });
    assert.deepEqual(await handler(JSON.stringify({ mode: 'read-only-preflight' }), {}), { state: 'disabled' });
    assert.deepEqual(await handler('ignored non-JSON input', {}), { state: 'refused' });
  } finally {
    if (env === undefined) delete process.env.TEACHAPP_REFRESH_ENABLED;
    else process.env.TEACHAPP_REFRESH_ENABLED = env;
    await rm(root, { recursive: true, force: true });
  }
});
