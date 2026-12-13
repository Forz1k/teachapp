import { authorizePreview, parseBounded } from '../worker.mjs';
import { ORIGIN_PATH, PATH, VALID_DIGEST, assertPinnedSnapshot, insideWindow } from './published-boundary.mjs';

const base = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const empty = status => new Response(null, { status, headers: base });

export async function fetchPublishedViewer(request, env, cloudFetch = fetch, now = Date.now()) {
  const url = new URL(request.url);
  if (url.pathname !== PATH || url.search || url.hash) return empty(404);
  if (request.method !== 'GET') return empty(405);
  const functionId = env?.PREVIEW_FUNCTION_ID, key = env?.PREVIEW_INVOKER_API_KEY;
  const expected = env?.PREVIEW_EXPECTED_DIGEST;
  if (!insideWindow(env?.PREVIEW_EXPIRES_AT, now) || typeof functionId !== 'string' ||
      !/^d4e[a-z0-9]{17}$/.test(functionId) || typeof key !== 'string' ||
      !/^[a-zA-Z0-9._-]{32,128}$/.test(key) || typeof expected !== 'string' ||
      !VALID_DIGEST.test(expected)) return empty(503);

  const verified = await authorizePreview(request, env);
  if (verified instanceof Response) return verified;
  try {
    const signal = AbortSignal.timeout(7000);
    const reply = await cloudFetch('https://functions.yandexcloud.net/' + functionId + '?integration=raw', {
      method: 'POST', redirect: 'manual', signal,
      headers: { authorization: 'Api-Key ' + key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ version: '2.0', rawPath: ORIGIN_PATH, rawQueryString: '',
        requestContext: { http: { method: 'GET' } }, headers: { authorization: 'Bearer ' + verified.originKey } }),
    });
    const envelope = await parseBounded(reply, ['application/json', 'text/plain']);
    if (envelope?.statusCode !== 200) return empty(503);
    const length = await assertPinnedSnapshot(envelope.body, expected);
    signal.throwIfAborted();
    return new Response(envelope.body, { headers: { ...base, 'content-type': 'application/json; charset=utf-8',
      'content-length': String(length), etag: '"' + expected + '"' } });
  } catch { return empty(503); }
}
export default { fetch: (request, env) => fetchPublishedViewer(request, env) };
