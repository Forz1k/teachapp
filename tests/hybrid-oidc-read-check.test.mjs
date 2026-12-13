import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executeOidcReadCheck } from '../tools/candidates/hybrid-read/viewer/oidc-read-check.mjs';

const db = 'd'.repeat(20), folder = 'f'.repeat(20), writer = 'w'.repeat(20), reader = 'r'.repeat(20);
const env = {
  GITHUB_REPOSITORY: 'Forz1k/teachapp', GITHUB_REPOSITORY_ID: '1456225721',
  GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_WORKFLOW_REF: 'Forz1k/teachapp/.github/workflows/yandex-cloud-oidc-read-check.yml@refs/heads/main',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://pipelines.actions.githubusercontent.com/owned?api-version=2.0',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'runner-token-private-value',
  YC_FOLDER_ID: folder, YC_REFRESH_TEST_DB_ID: db, YC_SERVICE_ACCOUNT_ID: reader,
};
const nodeToken = 'yc-iam-not-for-output', idToken = 'github-id-token-private';
const data = { schema: 'teachapp-published-viewer-v1', archiveGrouped: false, standings: [], archive: [] };
const readView = async () => data;
const destination = { id: db, name: 'teachapp-13-ydb-261213', status: 'RUNNING', folderId: folder,
  endpoint: 'grpcs://ydb.serverless.yandexcloud.net:2135/?database=/ru-central1/' + 'c'.repeat(20) + '/' + db,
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
  const result = await executeOidcReadCheck(env, { fetcher, readView, async connect(config) {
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

test('rejects untrusted workflow context or redirectable endpoints before any request', async () => {
  const nope = () => assert.fail('no I/O');
  for (const [overwrite, stage] of [
    [{ GITHUB_REF: 'refs/heads/another' }, 'workflow_identity'],
    [{ GITHUB_EVENT_NAME: 'pull_request' }, 'workflow_identity'],
    [{ GITHUB_WORKFLOW_REF: 'another-workflow' }, 'workflow_identity'],
    [{ ACTIONS_ID_TOKEN_REQUEST_URL: 'https://attacker.example/.actions.githubusercontent.com' }, 'oidc_endpoint'],
  ]) await assert.rejects(executeOidcReadCheck({ ...env, ...overwrite }, { fetcher: nope, connect: nope, readView: nope }), { stage });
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
    await assert.rejects(executeOidcReadCheck(env, { fetcher, connect: () => assert.fail('do not connect'), readView }), { stage });
  }
  await assert.rejects(executeOidcReadCheck(env, { fetcher: setup({ status: 403 }).fetcher, readView }),
    { stage: 'read_test_database', http: 403 });
});

