import {test} from 'node:test';
import assert from 'node:assert/strict';
import probe from '../tools/candidates/yandex-pilot/index.js';

function event(extra = {}) {
  return {
    httpMethod: 'GET', requestContext: {httpMethod: 'GET'},
    headers: {}, multiValueHeaders: {}, queryStringParameters: {},
    multiValueQueryStringParameters: {}, body: '', isBase64Encoded: false,
    ...extra
  };
}

test('direct Cloud Functions HTTPS event returns fixture without a gateway', async () => {
  const read = await probe.handler(event());
  assert.equal(read.statusCode, 200);
  assert.deepEqual(JSON.parse(read.body).setScore, [3, 2]);
  const tag = read.headers.ETag;
  const cached = await probe.handler(event({
    headers: {'If-None-Match': tag}, multiValueHeaders: {'If-None-Match': [tag]}
  }));
  assert.equal(cached.statusCode, 304);
  assert.equal(cached.body, '');
  assert.equal((await probe.handler(event({
    headers: {'If-None-Match': tag}, multiValueHeaders: {'If-None-Match': ['"stale"', tag]}
  }))).statusCode, 400);
});

test('direct invocation denies writes, params, bodies and ambiguous envelopes', async () => {
  const write = event({httpMethod: 'POST', requestContext: {httpMethod: 'POST'}});
  assert.equal((await probe.handler(write)).statusCode, 405);
  for (const extra of [
    {httpMethod: 'POST'}, {requestContext: {}}, {version: '2.0'}, {rawPath: '/health'},
    {body: 'QQ==', isBase64Encoded: true},
    {multiValueQueryStringParameters: {key: ['fixture', 'other']}}
  ]) {
    const response = await probe.handler(event(extra));
    assert.equal(response.statusCode, 400);
    assert.equal(response.body, '');
  }
});
