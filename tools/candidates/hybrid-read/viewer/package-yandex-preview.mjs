import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const from = file => fileURLToPath(new URL(file, import.meta.url));

export async function stageYandexPreview(output) {
  // Reject existing output so cached archives or extra files cannot join the package.
  await mkdir(output, { mode: 0o700 });
  await mkdir(join(output, 'viewer'));
  const manifest = JSON.parse(await readFile(from('../package.json'), 'utf8'));
  manifest.type = 'commonjs';
  await writeFile(join(output, 'package.json'), JSON.stringify(manifest) + '\n', { flag: 'wx' });
  await Promise.all([
    ['../package-lock.json', 'package-lock.json'],
    ['yandex-preview-entry.cjs', 'index.js'],
    ['published-origin.mjs', 'viewer/published-origin.mjs'],
    ['published-boundary.mjs', 'viewer/published-boundary.mjs'],
  ].map(([source, destination]) => copyFile(from(source), join(output, destination))));
  return { entrypoint: 'index.handler', runtime: 'nodejs22' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw Error('Usage: package-yandex-preview.mjs NEW_OUTPUT_DIRECTORY');
  console.log(JSON.stringify(await stageYandexPreview(process.argv[2])));
}
