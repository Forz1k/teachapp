// Offline rehearsal only. No configuration, network, database or deployment writes.
import { createHash } from 'node:crypto';

const checksum = bytes => createHash('sha256').update(bytes).digest('hex');
const valid = bytes => typeof bytes === 'string' && bytes.length > 0 &&
  Buffer.byteLength(bytes) <= 2 * 1024 * 1024;

export async function rehearseReadRollback({ readFirebase, readYdb }) {
  // Acquire the source independently, not from a YDB response or cached copy.
  const baseline = await readFirebase();
  if (!valid(baseline)) throw Error('Firebase baseline unavailable');
  const digest = checksum(baseline);

  async function checkCandidate() {
    try {
      const row = await readYdb();
      return valid(row?.payload) && row.sha256 === digest &&
        checksum(row.payload) === digest ? 'matched' : 'mismatch';
    } catch { return 'unavailable'; }
  }

  const before = await checkCandidate();

  // An operator rollback selects Firebase explicitly. There is deliberately
  // no automatic production fallback: this switch belongs to a rehearsal.
  const rollback = await readFirebase();
  if (!valid(rollback) || checksum(rollback) !== digest)
    throw Error('Firebase changed during rehearsal; cannot claim parity');
  return { candidate: before, rollback: 'firebase', sha256: digest };
}
