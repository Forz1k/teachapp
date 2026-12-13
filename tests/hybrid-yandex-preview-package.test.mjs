import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { stageYandexPreview } from '../tools/candidates/hybrid-read/viewer/package-yandex-preview.mjs';

test('closed YC source package loads the actual CommonJS entrypoint and pins dependencies', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'teachapp-yc-pack-'));
  const out = join(temp, 'archive-root');
  const originals = { ...process.env };
  try {
    assert.deepEqual(await stageYandexPreview(out), { entrypoint: 'index.handler', runtime: 'nodejs22' });
    await assert.rejects(stageYandexPreview(out), { code: 'EEXIST' });
    assert.deepEqual((await readdir(out)).sort(), ['index.js', 'package-lock.json', 'package.json', 'viewer']);
    assert.deepEqual((await readdir(join(out, 'viewer'))).sort(), ['published-boundary.mjs', 'published-origin.mjs']);
    const manifest = JSON.parse(await readFile(join(out, 'package.json')));
    const lock = JSON.parse(await readFile(join(out, 'package-lock.json')));
    assert.equal(manifest.type, 'commonjs');
    assert.deepEqual(manifest.dependencies, lock.packages[''].dependencies);
    const { handler } = createRequire(import.meta.url)(join(out, 'index.js'));
    Object.assign(process.env, {
      PREVIEW_YDB_PATH: '/ru-central1/' + 'a'.repeat(20) + '/' + 'b'.repeat(20),
      PREVIEW_YDB_ID: 'b'.repeat(20),
      PREVIEW_ORIGIN_KEY: 'c'.repeat(48),
      PREVIEW_EXPECTED_DIGEST: '0'.repeat(64),
      PREVIEW_EXPIRES_AT: new Date(Date.now() + 60000).toISOString(),
    });
    const envelope = { version: '2.0', rawPath: '/shadow/v1/published-viewer', rawQueryString: '',
      requestContext: { http: { method: 'GET' } }, headers: { authorization: 'Bearer ' + 'c'.repeat(48) } };
    assert.equal((await handler('{}', {})).statusCode, 404);
    assert.equal((await handler('x'.repeat(2049), {})).statusCode, 404);
    assert.equal((await handler({ ...envelope, headers: {} }, {})).statusCode, 403);
    for (const input of [envelope, JSON.stringify(envelope)]) {
      const result = await handler(input, {});
      assert.deepEqual(result, { statusCode: 503, body: '', headers: { 'cache-control': 'no-store' },
        stage: 'runtime_identity' });
    }
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in originals)) delete process.env[k];
    Object.assign(process.env, originals);
    await rm(temp, { recursive: true, force: true });
  }
});
