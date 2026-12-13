import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executeOidcRefresh } from '../tools/candidates/hybrid-read/viewer/oidc-refresh.mjs';

const db = 'etnav4m1mcis29su88kg', folder = 'b1gdn80f643crgnvo9r4', writer = 'w'.repeat(20), reader = 'r'.repeat(20);
const env = {
  GITHUB_REPOSITORY: 'Forz1k/teachapp', GITHUB_REPOSITORY_ID: '1456225721',
  GITHUB_RUN_ATTEMPT: '1', GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_WORKFLOW_REF: 'Forz1k/teachapp/.github/workflows/yandex-cloud-refresh-pilot.yml@refs/heads/main',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://pipelines.actions.githubusercontent.com/owned?api-version=2.0',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'runner-token-private-value',
  YC_FOLDER_ID: folder, YC_REFRESH_TEST_DB_ID: db, YC_SERVICE_ACCOUNT_ID: reader,
  TA_REFRESH_MODE: 'verify',
};
const approvedWrite = { TA_REFRESH_MODE: 'refresh-one', TA_REFRESH_ALLOW_WRITE: 'true', YC_REFRESH_WRITER_ID: writer };
const nodeToken = 'yc-iam-not-for-output', idToken = 'github-id-token-private';
const data = { schema: 'teachapp-published-viewer-v1', archiveGrouped: false, standings: [], archive: [] };
const readView = async () => data;
const destination = { id: db, name: 'teachapp-13-ydb-261213', status: 'RUNNING', folderId: folder,
  endpoint: 'grpcs://ydb.serverless.yandexcloud.net:2135/?database=/ru-central1/' + 'b1gnjojn3k7n3h4kkq2m/' + db,
  serverlessDatabase: {} };
function setup({ account = reader, destinationOverride = {}, status = 200 } = {}) {
  const calls = [];
  return { calls, async fetcher(target, options) {
    calls.push(target);
    assert.equal(options.redirect, 'error');
    const url = new URL(target);
    if (url.hostname.endsWith('.actions.githubusercontent.com')) {
      assert.equal(options.headers.authorization, 'Bearer ' + env.ACTIONS_ID_TOKEN_REQUEST_TOKEN);
      assert.equal(url.searchParams.get('audience'), 'https://github.com/Forz1k');
      return Response.json({ value: idToken });
    }
    if (url.hostname === 'auth.yandex.cloud') {
      assert.equal(options.body.get('subject_token'), idToken);
      assert.equal(options.body.get('audience'), account);
      return Response.json({ access_token: nodeToken });
    }
    assert.equal(options.headers.authorization, 'Bearer ' + nodeToken);
    if (url.hostname === 'resource-manager.api.cloud.yandex.net')
      return Response.json({ name: 'teachapp', id: folder, status: 'ACTIVE' });
    if (url.hostname === 'ydb.api.cloud.yandex.net')
      return Response.json({ ...destination, ...destinationOverride }, { status });
    assert.fail('Unexpected endpoint');
  } };
}

test('manual OIDC verification proves both public Firebase and test YDB, without writes', async () => {
  const { calls, fetcher } = setup();
  let checked = 0, closed = 0;
  const result = await executeOidcRefresh(env, { fetcher, readView, async connect(config) {
    assert.equal(config.iamToken, nodeToken);
    assert.equal(config.databasePath.split('/').at(-1), db);
    return { async checkReadOnly() { checked++; }, close() { closed++; },
      writeImmutable() { assert.fail('read only'); }, compareAndPromote() { assert.fail('read only'); } };
  } });
  assert.equal(checked, 1); assert.equal(closed, 1); assert.equal(calls.length, 4);
  assert.equal(result.state, 'verified');
  assert.match(result.digest, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(result), /token-private|yc-iam/);
});

test('rejects bad workflow context, redirectable URL, and write mode without a separate writer before any request', async () => {
  const nope = () => assert.fail('no I/O');
  for (const [overwrite, stage] of [
    [{ GITHUB_REF: 'refs/heads/another' }, 'workflow_identity'],
    [{ GITHUB_EVENT_NAME: 'pull_request' }, 'workflow_identity'],
    [{ GITHUB_WORKFLOW_REF: 'another-workflow' }, 'workflow_identity'],
    [{ TA_REFRESH_MODE: 'writes' }, 'mode'],
    [{ TA_REFRESH_MODE: 'refresh-one', YC_REFRESH_WRITER_ID: writer }, 'write_not_approved'],
    [{ TA_REFRESH_MODE: 'refresh-one', TA_REFRESH_ALLOW_WRITE: 'true', YC_REFRESH_WRITER_ID: reader }, 'write_not_approved'],
    [{ ...approvedWrite, GITHUB_RUN_ATTEMPT: '2' }, 'write_rerun_refused'],
    [{ ...approvedWrite, YC_REFRESH_TEST_DB_ID: 'd'.repeat(20) }, 'write_destination_refused'],
    [{ ...approvedWrite, YC_FOLDER_ID: 'f'.repeat(20) }, 'write_destination_refused'],
    [{ ACTIONS_ID_TOKEN_REQUEST_URL: 'https://attacker.example/.actions.githubusercontent.com' }, 'oidc_endpoint'],
  ]) await assert.rejects(executeOidcRefresh({ ...env, ...overwrite }, { fetcher: nope, connect: nope, readView: nope }), { stage });
});

test('rejects a wrong database or endpoint before giving the IAM token to any driver', async () => {
  for (const [destinationOverride, stage] of [
    [{ name: 'teachapp-prod' }, 'wrong_database'],
    [{ dedicatedDatabase: {} }, 'wrong_database'],
    [{ folderId: 'n'.repeat(20) }, 'wrong_database'],
    [{ endpoint: destination.endpoint.replace('ydb.serverless.yandexcloud.net', 'attacker.example') }, 'wrong_database_endpoint'],
    [{ endpoint: destination.endpoint.replace(db, 'p'.repeat(20)) }, 'wrong_database_endpoint'],
  ]) {
    const { fetcher } = setup({ destinationOverride });
    await assert.rejects(executeOidcRefresh(env, { fetcher, connect: () => assert.fail('do not connect'), readView }), { stage });
  }
  await assert.rejects(executeOidcRefresh(env, { fetcher: setup({ status: 403 }).fetcher, readView }),
    { stage: 'read_test_database', http: 403 });
});

test('one approved write independently reads back the committed pointer', async () => {
  const flags = { ...env, ...approvedWrite };
  const time = Date.parse('2026-12-13T21:15:00Z');
  const ops = [];
  let staged, checkedAt;
  const store = {
    checkReadOnly: async () => { ops.push('health'); },
    readActiveRevision: async () => { ops.push('pointer'); return null; },
    writeImmutable: async x => { ops.push('stage'); staged = x; },
    readImmutable: async () => { ops.push('readback'); return staged.body; },
    compareAndPromote: async args => { ops.push('promote'); checkedAt = args.checkedAt; return 'promoted'; },
    readCurrentSnapshot: async () => { ops.push('current'); return { ...staged, checkedAt }; },
    close: () => ops.push('close'),
  };
  const { calls, fetcher } = setup({ account: writer });
  const options = { fetcher, connect: async () => store, now: () => time, readView };
  const ok = await executeOidcRefresh(flags, options);
  assert.deepEqual(ops, ['health', 'pointer', 'stage', 'readback', 'promote', 'current', 'close']);
  assert.equal(ok.state, 'promoted');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(url => !url.includes('resource-manager.api')));
  assert.equal(ok.checkedAt, new Date(time).toISOString());
  await assert.rejects(executeOidcRefresh(flags, { ...options, connect: async () => ({
    ...store, readCurrentSnapshot: async () => ({ ...staged, checkedAt, body: '{}' }),
  }) }), { stage: 'readback_current' });
});

test('write diagnostics distinguish session, pointer permissions and deadlines without serializing errors', async () => {
  const identity = { ...env, ...approvedWrite };
  for (const [failAt, code, name, reason] of [
    ['write_session_health', 16, 'ClientError', 'authentication'],
    ['ydb_pointer', 400020, 'Error', 'permission'],
    ['ydb_pointer', 400070, 'Error', 'schema'],
    ['ydb_pointer', 4, 'ClientError', 'deadline'],
    ['ydb_pointer', 'do-not-log-this-code', 'Error', 'unknown'],
  ]) {
    const error = Object.assign(new Error('do-not-log-this-message'), { code, name });
    const nested = new Error('do-not-log-this-wrapper', { cause: error });
    const connect = async () => ({
      checkReadOnly: async () => { if (failAt === 'write_session_health') throw nested; },
      readActiveRevision: async () => { throw nested; },
      writeImmutable: () => assert.fail('must not write'),
      close() {},
    });
    await assert.rejects(executeOidcRefresh(identity, {
      fetcher: setup({ account: writer }).fetcher, connect, readView,
    }), safe => {
      assert.equal(safe.stage, failAt);
      assert.equal(safe.reason, reason);
      assert.equal(safe.cause, undefined);
      assert.doesNotMatch(JSON.stringify(safe), /do-not-log/);
      return true;
    });
  }
});
