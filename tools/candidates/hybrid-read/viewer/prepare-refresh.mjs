import { createHash } from 'node:crypto';
import { VALID_DIGEST, assertPinnedSnapshot } from './published-boundary.mjs';
import { readPublishedViewer } from './published-model.mjs';

const sha256 = s => createHash('sha256').update(s, 'utf8').digest('hex');
const digestOrEmpty = x => x === null || (typeof x === 'string' && VALID_DIGEST.test(x));

/**
 * Isolated production-design candidate. No writer, scheduler or deploy hook.
 * Read the active revision BEFORE reading Firebase so an older job cannot
 * overwrite a revision promoted by another job while this one was reading.
 */
export async function preparePublishedRefresh({ readActiveRevision, readView = readPublishedViewer }) {
  const expectedActive = await readActiveRevision();
  if (!digestOrEmpty(expectedActive)) throw new Error('Invalid active revision');
  const body = JSON.stringify(await readView());
  const digest = sha256(body);
  const bytes = await assertPinnedSnapshot(body, digest);
  return Object.freeze({ expectedActive, digest, bytes, body });
}

/**
 * Adapter contract: storage must independently re-read the immutable revision.
 * Promotion is a single CONDitional transaction (CAS), never a read+blind write.
 * A conflict must be discarded; operators start from a NEW source read.
 */
export async function verifyAndPromotePublishedRefresh(plan, { readImmutable, compareAndPromote }) {
  const { expectedActive, digest, bytes, body } = plan ?? {};
  if (!digestOrEmpty(expectedActive) || typeof digest !== 'string' ||
      await assertPinnedSnapshot(body, digest) !== bytes)
    throw new Error('Unverified refresh plan');

  const stored = await readImmutable(digest);
  if (typeof stored !== 'string' || await assertPinnedSnapshot(stored, digest) !== bytes || stored !== body)
    throw new Error('Immutable YDB readback does not match');
  const state = await compareAndPromote({ expectedActive, next: digest });
  if (!['promoted', 'unchanged', 'conflict'].includes(state))
    throw new Error('Invalid promotion proof');
  if (state === 'unchanged' && expectedActive !== digest)
    throw new Error('Promotion proof disagrees with pending revision');
  return state;
}
