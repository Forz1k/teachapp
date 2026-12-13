export const PATH = '/v1/published-viewer';
export const ORIGIN_PATH = '/shadow/v1/published-viewer';
export const VALID_DIGEST = /^[a-f0-9]{64}$/;
export const MAX_PAYLOAD = 24 * 1024;

export function insideWindow(expiresAt, now) {
  const cutoff = Date.parse(expiresAt ?? '');
  return Number.isFinite(cutoff) && cutoff > now && cutoff - now <= 900_000;
}

export async function assertPinnedSnapshot(body, expected) {
  if (typeof body !== 'string' || typeof expected !== 'string' || !VALID_DIGEST.test(expected))
    throw new Error('Invalid pinned viewer settings');
  const bytes = new TextEncoder().encode(body);
  if (!bytes.length || bytes.length > MAX_PAYLOAD) throw new Error('Invalid viewer size');
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    octet => octet.toString(16).padStart(2, '0')).join('');
  if (digest !== expected) throw new Error('Viewer snapshot changed');
  const model = JSON.parse(body);
  if (model?.schema !== 'teachapp-published-viewer-v1' || model.archiveGrouped !== false ||
      !Array.isArray(model.archive) || !Array.isArray(model.standings))
    throw new Error('Unexpected public view');
  return bytes.length;
}

// Allow for an 8-second YC cold start/execution and each enclosing hop.
export const YC_FETCH_TIMEOUT_MS = 12000;
export const OPERATOR_FETCH_TIMEOUT_MS = 16000;
