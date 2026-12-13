import { createHash, timingSafeEqual } from 'node:crypto';
import { verifyEnvelope } from './worker.mjs';

const sections = new Map([
  ['/shadow/v1/archive', 'archive'],
  ['/shadow/v1/standings', 'standings'],
]);
const digest = value => createHash('sha256').update(value, 'utf8').digest();
const response = (statusCode, body = '') => ({
  statusCode,
  headers: { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' },
  body,
});

// Only the version 2.0 API Gateway event shape is accepted. A private function
// IAM policy is still required; this key does not represent a YC credential.
export function createYandexPreviewHandler({ originKey, readSnapshot }) {
  if (typeof originKey !== 'string' || !/^[a-zA-Z0-9_-]{43,128}$/.test(originKey) ||
      typeof readSnapshot !== 'function') throw Error('Invalid synthetic gateway configuration');
  const expected = digest('Bearer ' + originKey);
  return async event => {
    const section = sections.get(event?.rawPath);
    if (event?.version !== '2.0' || event?.rawQueryString !== '' || !section ||
        event.requestContext?.http?.method !== 'GET' || event.body) return response(404);
    const candidates = Object.entries(event.headers ?? {}).filter(([key]) => key.toLowerCase() === 'authorization');
    const auth = candidates.length === 1 ? candidates[0][1] : null;
    if (typeof auth !== 'string' || !/^Bearer [a-zA-Z0-9_-]{43,128}$/.test(auth) ||
        !timingSafeEqual(digest(auth), expected)) return response(403);
    try {
      const body = await readSnapshot(section);
      if (typeof body !== 'string' || Buffer.byteLength(body) > 65_536) return response(502);
      return response(200, JSON.stringify(verifyEnvelope(JSON.parse(body), section)));
    } catch { return response(502); }
  };
}
