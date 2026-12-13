import { authorizePreview, parseBounded } from '../worker.mjs';
import { ORIGIN_PATH, PATH, VALID_DIGEST, assertPinnedSnapshot, insideWindow, YC_FETCH_TIMEOUT_MS } from './published-boundary.mjs';

const base = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const empty = (status, stage) => new Response(null, { status,
  headers: stage ? { ...base, 'x-teachapp-preview-stage': stage } : base });
const originStages = new Set(['runtime_load', 'runtime_handler', 'runtime_identity', 'ydb_read', 'snapshot_pin', 'expired']);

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
  let stage = 'yc_transport';
  try {
    const signal = AbortSignal.timeout(YC_FETCH_TIMEOUT_MS);
    const reply = await cloudFetch('https://functions.yandexcloud.net/' + functionId + '?integration=raw', {
      method: 'POST', redirect: 'manual', signal,
      headers: { authorization: 'Api-Key ' + key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ version: '2.0', rawPath: ORIGIN_PATH, rawQueryString: '',
        requestContext: { http: { method: 'GET' } }, headers: { authorization: 'Bearer ' + verified.originKey } }),
    });
    if (reply.status === 401 || reply.status === 403) {
      await reply.body?.cancel();
      return empty(503, 'yc_iam');
    }
    if (reply.status !== 200 || !reply.body) {
      // Classify only; never reflect upstream status details, headers or body.
      await reply.body?.cancel().catch(() => {});
      return empty(503, reply.status === 200 ? 'yc_no_body'
        : reply.status >= 500 ? 'yc_http_5xx'
        : reply.status >= 400 ? 'yc_http_4xx'
        : reply.status >= 300 ? 'yc_http_3xx' : 'yc_http_other');
    }
    const types = ['application/json', 'text/plain'];
    if (!types.includes(reply.headers.get('content-type')?.split(';')[0].trim().toLowerCase())) {
      await reply.body.cancel().catch(() => {});
      return empty(503, 'yc_content_type');
    }
    stage = 'yc_envelope';
    const envelope = await parseBounded(reply, types);
    if (envelope?.statusCode !== 200)
      return empty(503, originStages.has(envelope?.stage) ? envelope.stage : 'yc_handler');
    stage = 'edge_snapshot_pin';
    const length = await assertPinnedSnapshot(envelope.body, expected);
    signal.throwIfAborted();
    return new Response(envelope.body, { headers: { ...base, 'content-type': 'application/json; charset=utf-8',
      'content-length': String(length), etag: '"' + expected + '"' } });
  } catch { return empty(503, stage); }
}
export default { fetch: (request, env) => fetchPublishedViewer(request, env) };
