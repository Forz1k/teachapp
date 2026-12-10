import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewPrivateProbe} from '../tools/candidates/yandex-pilot/plan.mjs';
import probe from '../tools/candidates/yandex-pilot/index.js';

const path = '/v1/public/match/synthetic_match';
function event(rawPath = path, extra = {}) {
  return {version: '2.0', rawPath, requestContext: {http: {method: 'GET', path: rawPath}}, ...extra};
}

test('probe plan can target only its separate active pilot catalog', () => {
  const pilotFolder = {id: 't'.repeat(20), name: 'teachapp-13-pilot', status: 'ACTIVE'};
  const cfg = {productionFolderId: 'p'.repeat(20), pilotFolder, commit: 'a'.repeat(40)};
  const plan = reviewPrivateProbe(cfg);
  for (const hash of Object.values(plan.sourceSha256)) assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(plan.sourceCommit, cfg.commit);
  assert.deepEqual(plan.creates.map(item => item.service), ['Cloud Functions']);
  assert.equal(plan.creates[0].request.folderId, pilotFolder.id);
  for (const key of ['createsPublicIngress', 'changesIam', 'usesNetwork', 'usesRealData']) assert.equal(plan[key], false);
  for (const change of [{id: cfg.productionFolderId}, {name: 'teachapp'}, {status: 'DELETING'}, {id: 'bad'}]) {
    assert.throws(() => reviewPrivateProbe({...cfg, pilotFolder: {...pilotFolder, ...change}}));
  }
  assert.throws(() => reviewPrivateProbe({...cfg, commit: 'main'}));
  assert.throws(() => reviewPrivateProbe({...cfg, productionFolderId: undefined}));
});

test('read-only score probe returns a deterministic validator', async () => {
  const health = await probe.handler(event('/health'));
  assert.equal(JSON.parse(health.body).mode, 'synthetic-private');
  const read = await probe.handler(event());
  assert.equal(read.statusCode, 200);
  assert.deepEqual(JSON.parse(read.body).setScore, [3, 2]);
  const cached = await probe.handler(event(path, {headers: {'If-None-Match': read.headers.ETag}}));
  assert.equal(cached.statusCode, 304);
  assert.equal(cached.body, '');
  assert.equal(cached.headers['Cache-Control'], 'no-store');
});

test('rejects mutating methods, unknown paths and query/body input', async () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
    assert.equal((await probe.handler(event(path, {requestContext: {http: {method, path}}}))).statusCode, 405);
  }
  assert.equal((await probe.handler(event('/v1/owner'))).statusCode, 404);
  for (const extra of [{rawQueryString: 'auth=test'}, {queryStringParameters: {token: 'test'}}, {body: 'test'}]) {
    assert.equal((await probe.handler(event(path, extra))).statusCode, 400);
  }
});
