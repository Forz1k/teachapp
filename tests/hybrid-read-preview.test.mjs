import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createShadowWorker } from '../tools/candidates/hybrid-read/worker.mjs';

const origin = 'https://preview.example.test';
const fixtures = {
  archive: [{ id: 'synthetic_match1', home: 'synthetic_26', away: 'synthetic_68', homeSets: 3, awaySets: 1 }],
  standings: [{ group: 'B', club: 'synthetic_26', played: 1, points: 3 }],
};
const sample = section => ({ schema: 'synthetic-v1', section, revision: 1, rows: fixtures[section] });
const lab = readOrigin => createShadowWorker({ readOrigin });
const get = (worker, path, init) => worker.fetch(new Request(origin + path, init));

test('both synthetic projections are served with identical HEAD and ETag', async () => {
  const worker = lab(section => Response.json(sample(section)));
  for (const section of Object.keys(fixtures)) {
    const path = '/v1/' + section;
    const response = await get(worker, path);
    assert.deepEqual(await response.json(), sample(section));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const etag = response.headers.get('etag');
    assert.match(etag, /^"[0-9a-f]{64}"$/);
    const head = await get(worker, path, { method: 'HEAD' });
    assert.equal(head.headers.get('etag'), etag);
    assert.equal(await head.text(), '');
    const conditional = await get(worker, path, { headers: { 'if-none-match': '"other", W/' + etag } });
    assert.equal(conditional.status, 304);
    assert.equal(await conditional.text(), '');
  }
});

test('wrong path, query and methods do not reach the origin', async () => {
  let calls = 0;
  const worker = lab(() => { calls++; });
  assert.equal((await get(worker, '/admin')).status, 404);
  assert.equal((await get(worker, '/v1/archive?uid=1')).status, 404);
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS']) {
    assert.equal((await get(worker, '/v1/standings', { method })).status, 405);
  }
  assert.equal(calls, 0);
});

test('rejects unknown fields, wrong section, real names, impossible scores and duplicate teams', async () => {
  for (const [section, transform] of [
    ['archive', item => { item.rows = [{ ...item.rows[0], player: 'Name' }]; }],
    ['archive', item => { item.section = 'standings'; }],
    ['archive', item => { item.rows = [{ ...item.rows[0], home: 'Surname' }]; }],
    ['archive', item => { item.rows = [{ ...item.rows[0], awaySets: 3 }]; }],
    ['standings', item => { item.rows = [...item.rows, ...item.rows]; }],
  ]) {
    const worker = lab(() => { const item = sample(section); transform(item); return Response.json(item); });
    const answer = await get(worker, '/v1/' + section);
    assert.equal(answer.status, 502);
    assert.equal(await answer.text(), '');
  }
});

test('oversize, wrong media type, origin error and upstream 403 do not leak an upstream body', async () => {
  for (const reply of [
    () => new Response(' '.repeat(65537), { headers: { 'content-type': 'application/json' } }),
    () => new Response('<html>upstream details</html>'),
    () => { throw Error('internal origin detail'); },
    () => Response.json({ secret: 'private' }, { status: 403 }),
  ]) {
    const result = await get(lab(reply), '/v1/archive');
    assert.equal(result.status, 502);
    assert.equal(await result.text(), '');
  }
});

test('Yandex handler rejects anonymous and ambiguous requests before database reads', async () => {
  const { createYandexPreviewHandler } = await import('../tools/candidates/hybrid-read/yandex-handler.mjs');
  const secret = 'x'.repeat(43);
  let reads = 0;
  const handler = createYandexPreviewHandler({ originKey: secret, readSnapshot() { reads++; } });
  const event = { version: '2.0', rawPath: '/shadow/v1/standings', rawQueryString: '',
    requestContext: { http: { method: 'GET' } } };
  assert.equal((await handler(event)).statusCode, 403);
  assert.equal((await handler({ ...event, headers: { authorization: 'Bearer ' + 'y'.repeat(43) } })).statusCode, 403);
  assert.equal((await handler({ ...event, headers: { Authorization: 'Bearer ' + secret, authorization: 'Bearer ' + secret } })).statusCode, 403);
  assert.equal((await handler({ ...event, rawQueryString: 'personal=1' })).statusCode, 404);
  assert.equal((await handler({ ...event, requestContext: { http: { method: 'POST' } } })).statusCode, 404);
  assert.equal(reads, 0);
});

test('local Worker to gateway to snapshot integration, including origin failures', async () => {
  const { createYandexPreviewHandler } = await import('../tools/candidates/hybrid-read/yandex-handler.mjs');
  const secret = 'k'.repeat(43);
  let fault = false;
  const handler = createYandexPreviewHandler({ originKey: secret, readSnapshot: async section =>
    fault ? JSON.stringify({ ...sample(section), unrelated: 'forbidden' }) : JSON.stringify(sample(section)) });
  const worker = lab(async section => {
    const result = await handler({ version: '2.0', rawPath: '/shadow/v1/' + section, rawQueryString: '',
      requestContext: { http: { method: 'GET' } }, headers: { Authorization: 'Bearer ' + secret } });
    return new Response(result.body, { status: result.statusCode, headers: result.headers });
  });
  assert.deepEqual(await (await get(worker, '/v1/archive')).json(), sample('archive'));
  assert.deepEqual(await (await get(worker, '/v1/standings')).json(), sample('standings'));
  fault = true;
  const rejected = await get(worker, '/v1/archive');
  assert.equal(rejected.status, 502);
  assert.equal(await rejected.text(), '');
});

test('runtime pins provider TLS endpoint and reads exactly one record with the invocation identity', async () => {
  const { createRuntime } = await import('../tools/candidates/hybrid-read/yandex-runtime.mjs');
  const dbId = 'c'.repeat(20);
  const databasePath = '/ru-central1/' + 'b'.repeat(20) + '/' + dbId;
  const secret = 'v'.repeat(43);
  const options = { databasePath, databaseId: dbId, originKey: secret };
  let opens = 0, closures = 0, mode = 'ok';
  const runtime = createRuntime({ ...options, async connect(config) {
    opens++;
    assert.deepEqual(config, { endpoint: 'grpcs://ydb.serverless.yandexcloud.net:2135' + databasePath,
      iamToken: 'synthetic-context-token', timeoutMs: 1800 });
    return { async select(section) {
      assert.equal(section, 'standings');
      if (mode === 'throw') throw Error('internal details');
      if (mode === 'duplicate') return [{ payload: 'unused' }, { payload: 'unused' }];
      return [{ payload: JSON.stringify(sample(section)) }];
    }, close() { closures++; } };
  } });
  assert.throws(() => createRuntime({ ...options, databaseId: 'd'.repeat(20) }));
  assert.throws(() => createRuntime({ ...options, databasePath: databasePath + '?token=unexpected' }));
  const event = { version: '2.0', rawPath: '/shadow/v1/standings', rawQueryString: '',
    requestContext: { http: { method: 'GET' } }, headers: { authorization: 'Bearer ' + secret } };
  const ctx = { token: { access_token: 'synthetic-context-token' }, getRemainingTimeInMillis: () => 2300 };
  assert.equal((await runtime({ ...event, headers: {} }, ctx)).statusCode, 403);
  assert.equal((await runtime(event, {})).statusCode, 502);
  assert.equal((await runtime(event, { ...ctx, getRemainingTimeInMillis: () => 650 })).statusCode, 502);
  assert.equal(opens, 0);
  assert.deepEqual(JSON.parse((await runtime(event, ctx)).body), sample('standings'));
  for (const bad of ['throw', 'duplicate']) {
    mode = bad;
    const rejected = await runtime(event, ctx);
    assert.equal(rejected.statusCode, 502);
    assert.equal(rejected.body, '');
  }
  assert.equal(opens, 3);
  assert.equal(closures, 3);
});

test('deployed Worker entry requires a separate edge key and strips client headers', async () => {
  const { fetchPreview } = await import('../tools/candidates/hybrid-read/worker.mjs');
  const edge = 'e'.repeat(43), originKey = 'o'.repeat(43);
  const env = { PREVIEW_EDGE_KEY: edge, PREVIEW_ORIGIN_KEY: originKey,
    YC_PREVIEW_GATEWAY: 'https://test.apigw.yandexcloud.net/' };
  const makeRequest = (key = '') => new Request(origin + '/v1/archive', {
    headers: { authorization: 'Bearer ' + key, cookie: 'private=1', 'cf-connecting-ip': '192.0.2.1' },
  });
  let calls = 0;
  const stub = (url, options) => {
    calls++;
    assert.equal(url.href, env.YC_PREVIEW_GATEWAY + 'shadow/v1/archive');
    assert.deepEqual(options.headers, { accept: 'application/json', authorization: 'Bearer ' + originKey });
    assert.equal(options.redirect, 'error');
    return Response.json(sample('archive'));
  };
  assert.equal((await fetchPreview(makeRequest(), env, stub)).status, 403);
  assert.equal((await fetchPreview(makeRequest(originKey), env, stub)).status, 403);
  assert.equal((await fetchPreview(makeRequest(edge), { ...env, PREVIEW_ORIGIN_KEY: edge }, stub)).status, 503);
  assert.equal((await fetchPreview(makeRequest(edge), { ...env, YC_PREVIEW_GATEWAY: 'https://other.invalid/' }, stub)).status, 502);
  assert.equal(calls, 0);
  assert.deepEqual(await (await fetchPreview(makeRequest(edge), env, stub)).json(), sample('archive'));
  assert.equal(calls, 1);
});
