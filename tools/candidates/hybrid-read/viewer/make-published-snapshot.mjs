import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { readPublishedViewer } from './published-model.mjs';
import { assertPinnedSnapshot } from './published-boundary.mjs';

const [path, ...extra] = process.argv.slice(2);
if (!path || extra.length) throw Error('Usage: node make-published-snapshot.mjs NEW_LOCAL_JSON_FILE');
try {
  const serialized = JSON.stringify(await readPublishedViewer());
  const sha256 = createHash('sha256').update(serialized).digest('hex');
  const bytes = await assertPinnedSnapshot(serialized, sha256);
  writeFileSync(path, serialized, { mode: 0o600, flag: 'wx' });
  console.log(JSON.stringify({ snapshotId: 'preview-' + sha256, sha256, bytes }));
} catch {
  console.error('Snapshot refused: no stable public source or output already exists.');
  process.exitCode = 1;
}
