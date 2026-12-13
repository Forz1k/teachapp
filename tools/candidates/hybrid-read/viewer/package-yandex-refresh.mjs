import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const from = file => fileURLToPath(new URL(file, import.meta.url));
const root = from('../../../../');
const candidate = 'tools/candidates/hybrid-read/';
const files = [
  'public-archive', 'public-media', 'public-portal', 'match-protocol', 'public-court-data', 'court-time',
  'match-capture', 'match-rules', 'db', 'model',
].map(f => 'js/' + f + '.js').concat([
  'reconcile-public.mjs', 'public-score-snapshot.mjs', 'viewer/published-boundary.mjs',
  'viewer/published-model.mjs', 'viewer/prepare-refresh.mjs', 'viewer/published-refresh-runner.mjs',
  'viewer/ydb-published-store.mjs', 'viewer/refresh-preflight.mjs',
].map(f => candidate + f));

export async function stageYandexRefresh(output) {
  // A new staging directory only. Never copy a checkout, keys, or the database into the package.
  const path = resolve(output);
  if (!relative(root, path).startsWith('..')) throw Error('Stage the private package outside the checkout');
  await mkdir(path, { mode: 0o700 });
  const manifest = JSON.parse(await readFile(from('../package.json'), 'utf8'));
  manifest.type = 'commonjs';
  await mkdir(join(path, 'js'));
  await writeFile(join(path, 'js/package.json'), '{"type":"module"}\n', { flag: 'wx' });
  await writeFile(join(path, 'package.json'), JSON.stringify(manifest) + '\n', { flag: 'wx' });
  for (const [source, dest] of [
    ...files.map(f => [join(root, f), f]),
    [from('../package-lock.json'), 'package-lock.json'],
    [from('./refresh-yandex-entry.cjs'), 'index.js'],
  ]) {
    const target = join(path, dest);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(source, target);
  }
  return { entrypoint: 'index.handler', runtime: 'nodejs22' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw Error('Usage: package-yandex-refresh.mjs NEW_OUTPUT_DIRECTORY');
  console.log(JSON.stringify(await stageYandexRefresh(process.argv[2])));
}
