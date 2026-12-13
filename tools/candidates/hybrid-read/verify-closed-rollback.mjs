import { createHash } from 'node:crypto';

const KEYS = ['archive', 'standings'];
const MAX_BYTES = 2 * 1024 * 1024;
const fingerprint = payload => createHash('sha256').update(payload, 'utf8').digest('hex');

function sourceProof(input) {
  const { payload, etags } = input ?? {};
  if (typeof payload !== 'string' || typeof etags !== 'object' || etags === null ||
      Object.keys(etags).length !== KEYS.length ||
      KEYS.some(key => !Object.hasOwn(etags, key) ||
        typeof etags[key] !== 'string' || !/^"[^"\s]{1,256}"$/.test(etags[key]))) return null;
  const bytes = Buffer.byteLength(payload, 'utf8');
  if (bytes < 1 || bytes > MAX_BYTES) return null;
  return { bytes, sha256: fingerprint(payload), etags: KEYS.map(key => etags[key]) };
}

function matchesCandidate(candidate, expected) {
  return candidate !== null && typeof candidate === 'object' &&
    Object.keys(candidate).length === 2 &&
    Object.hasOwn(candidate, 'bytes') && Object.hasOwn(candidate, 'sha256') &&
    candidate.bytes === expected.bytes && candidate.sha256 === expected.sha256;
}

/**
 * Operator-only acceptance check for a closed scores-only read rehearsal.
 * The injected reader obtains a normalized projection and two fresh Firebase
 * ETags, bypassing caches on each call. Probe adapters return only status and,
 * on 200, { bytes, sha256 }; no secret, endpoint, or live switch is owned here.
 * Each probe mode is called at most once. Errors never expose upstream data.
 */
export async function verifyClosedRollback({ readFirebase, probe }) {
  async function freshProof() {
    try { return sourceProof(await readFirebase()); }
    catch { return null; }
  }
  async function request(mode) {
    try { return await probe(mode); }
    catch { return null; }
  }

  const before = await freshProof();
  if (!before) return { passed: false, stage: 'baseline' };
  const denied = await request('unauthenticated');
  if (denied?.status !== 403) return { passed: false, stage: 'access' };
  const healthy = await request('healthy');
  if (healthy?.status !== 200 || !matchesCandidate(healthy.proof, before))
    return { passed: false, stage: 'parity' };
  const fault = await request('injected-fault');
  if (fault?.status !== 503) return { passed: false, stage: 'fault' };

  const after = await freshProof();
  if (!after || after.sha256 !== before.sha256 || after.bytes !== before.bytes ||
      after.etags.some((etag, index) => etag !== before.etags[index]))
    return { passed: false, stage: 'rollback' };
  return { passed: true, stage: 'verified', sha256: before.sha256, bytes: before.bytes };
}
