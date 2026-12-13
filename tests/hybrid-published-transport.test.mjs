import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fetchPublishedViewer } from '../tools/candidates/hybrid-read/viewer/published-edge.mjs';
import { createPublishedOrigin } from '../tools/candidates/hybrid-read/viewer/published-origin.mjs';
import { PATH, ORIGIN_PATH } from '../tools/candidates/hybrid-read/viewer/published-boundary.mjs';

const now = Date.parse('2026-12-13T18:43:00Z');
const expiresAt = new Date(now + 600000).toISOString();
const fixture = '{"schema":"teachapp-published-viewer-v1","archiveGrouped":false,"standings":[],"archive":[]}';
const expected = createHash('sha256').update(fixture).digest('hex');
const edge = 'A'.repeat(43), boundary = 'B'.repeat(43), invoker = 'C'.repeat(43);
const databaseId = 'c'.repeat(20), databasePath = '/ru-central1/' + 'b'.repeat(20) + '/' + databaseId;
const env = { PREVIEW_EDGE_KEY: edge, PREVIEW_ORIGIN_KEY: boundary, PREVIEW_INVOKER_API_KEY: invoker,
  PREVIEW_FUNCTION_ID: 'd4e' + 'x'.repeat(17), PREVIEW_EXPECTED_DIGEST: expected, PREVIEW_EXPIRES_AT: expiresAt };
const event = { version: '2.0', rawPath: ORIGIN_PATH, rawQueryString: '', requestContext: { http: { method: 'GET' } },
  headers: { authorization: 'Bearer ' + boundary } };
const context = { token: { access_token: 'fixture-only-iam' }, getRemainingTimeInMillis: () => 1800 };
const req = (auth = 'Bearer ' + edge, path = PATH, method = 'GET') => new Request('https://isolated.example' + path,
  { method, headers: { authorization: auth, cookie: 'fixture=user', 'x-forwarded-for': '10.0.0.1' } });

test('authenticates closed Worker and origin separately, verifies bytes, and never forwards browser credentials', async () => {
  const calls = [];
  const fn = createPublishedOrigin({ databaseId, databasePath, expected, expiresAt, originKey: boundary },
    async config => { calls.push(config); return fixture; }, () => now);
  const remote = async (target, options) => {
    assert.equal(target, 'https://functions.yandexcloud.net/' + env.PREVIEW_FUNCTION_ID + '?integration=raw');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.authorization, 'Api-Key ' + invoker);
    assert.deepEqual(Object.keys(options.headers).sort(), ['accept', 'authorization', 'content-type']);
    assert.deepEqual(JSON.parse(options.body), event);
    return Response.json(await fn(JSON.parse(options.body), context));
  };
  const res = await fetchPublishedViewer(req(), env, remote, now);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('access-control-allow-origin'), null);
  assert.equal(await res.text(), fixture);
  assert.deepEqual(calls, [{ endpoint: 'grpcs://ydb.serverless.yandexcloud.net:2135' + databasePath,
    iamToken: context.token.access_token, id: 'preview-' + expected, timeoutMs: 1300 }]);
});

test('refuses anonymous requests, wrong URLs/methods, bad pin and expired window before outbound I/O', async () => {
  const never = () => assert.fail('Unexpected outbound call');
  for (const [request, settings, clock, status] of [
    [req(''), env, now, 403],
    [req('Bearer ' + boundary), env, now, 403],
    [req(undefined, PATH + '?target=x'), env, now, 404],
    [req(undefined, PATH, 'POST'), env, now, 405],
    [req(), { ...env, PREVIEW_EXPECTED_DIGEST: 'bad' }, now, 503],
    [req(), env, now + 600000, 503],
    [req(), env, now - 900000, 503],
  ]) assert.equal((await fetchPublishedViewer(request, settings, never, clock)).status, status);
});

test('edge and origin both reject altered responses; no raw metadata leaks', async () => {
  const fn = createPublishedOrigin({ databaseId, databasePath, expected, expiresAt, originKey: boundary },
    async () => fixture + ' ', () => now);
  assert.equal((await fn(event, context)).statusCode, 503);
  const res = await fetchPublishedViewer(req(), env, async () =>
    Response.json({ statusCode: 200, body: fixture + ' ', internal: 'not for output' }), now);
  assert.equal(res.status, 503);
  assert.equal(await res.text(), '');
});

test('origin refuses ambiguous auth and missing scoped identity before its only SELECT', async () => {
  const fn = createPublishedOrigin({ databaseId, databasePath, expected, expiresAt, originKey: boundary },
    async () => assert.fail('Unexpected database read'), () => now);
  assert.equal((await fn({ ...event, headers: {} }, context)).statusCode, 403);
  assert.equal((await fn({ ...event, headers: { ...event.headers, Authorization: event.headers.authorization } }, context)).statusCode, 403);
  assert.equal((await fn(event, {})).statusCode, 503);
});

test('operator bridge probes without key first, then consumes exactly one authenticated attempt', async () => {
  const { makeClosedWorkerRead } = await import('../tools/candidates/hybrid-read/viewer/read-closed-worker.mjs');
  const calls = [];
  const read = makeClosedWorkerRead({ address: 'https://teachapp-private-check.sample.workers.dev', key: edge,
    async fetcher(target, options) {
      calls.push({ target, auth: options.headers.authorization ?? null, redirect: options.redirect });
      return calls.length === 1 ? new Response(null, { status: 403 })
        : new Response(fixture, { headers: { 'content-type': 'application/json' } });
    } });
  assert.equal(await read(), fixture);
  await assert.rejects(read(), /already consumed/);
  const target = 'https://teachapp-private-check.sample.workers.dev' + PATH;
  assert.deepEqual(calls, [{ target, auth: null, redirect: 'error' }, { target, auth: 'Bearer ' + edge, redirect: 'error' }]);
  assert.throws(() => makeClosedWorkerRead({ address: 'https://example.net/', key: edge }), /disposable/);
});

test('operator bridge refuses to send credentials if the route allowed unkeyed access', async () => {
  const { makeClosedWorkerRead } = await import('../tools/candidates/hybrid-read/viewer/read-closed-worker.mjs');
  let calls = 0;
  const read = makeClosedWorkerRead({ address: 'https://teachapp-private-check.sample.workers.dev', key: edge,
    async fetcher(_target, options) { calls++; assert.equal(options.headers.authorization, undefined); return Response.json({}); } });
  await assert.rejects(read(), /did not refuse/);
  assert.equal(calls, 1);
});

test('authorized diagnostics separate YC IAM, a malformed envelope, and YDB read failure', async () => {
  for (const [response, expectedStage] of [
    [new Response(null, { status: 403 }), 'yc_iam'],
    [new Response('private upstream text', { status: 502 }), 'yc_http_5xx'],
    [new Response('private upstream text', { status: 404 }), 'yc_http_4xx'],
    [Response.redirect('https://never-follow.invalid/', 302), 'yc_http_3xx'],
    [new Response(null, { status: 204 }), 'yc_http_other'],
    [new Response(null, { status: 200 }), 'yc_no_body'],
    [new Response('private upstream text', { headers: { 'content-type': 'text/html' } }), 'yc_content_type'],
    [new Response('not json even if text/plain'), 'yc_envelope'],
    [Response.json({ unexpected: true }), 'yc_handler'],
    [Response.json({ statusCode: 503, stage: 'ydb_read', message: 'do not forward this' }), 'ydb_read'],
    [Response.json({ statusCode: 503, stage: 'unexpected secret details' }), 'yc_handler'],
  ]) {
    const result = await fetchPublishedViewer(req(), env, async () => response, now);
    assert.equal(result.status, 503);
    assert.equal(result.headers.get('x-teachapp-preview-stage'), expectedStage);
    assert.equal(await result.text(), '');
  }
  const denied = await fetchPublishedViewer(req(''), env, () => assert.fail('Unexpected outbound call'), now);
  assert.equal(denied.headers.get('x-teachapp-preview-stage'), null);
});
