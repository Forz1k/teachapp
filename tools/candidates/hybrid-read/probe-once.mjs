import { authorizePreview, parseBounded } from './worker.mjs';
import { fetchPrivatePreview } from './private-edge.mjs';

// Disposable operator-only entry point; no data or credentials are persisted.
const empty = status => new Response(null, { status, headers: { 'cache-control': 'no-store' } });
export async function fetchOperatorProbe(request, env, cloudFetch = fetch, now = Date.now()) {
  const cutoff = Date.parse(env?.PROBE_DEADLINE ?? '');
  if (!Number.isFinite(cutoff) || cutoff <= now || cutoff - now > 900_000) return empty(503);
  const u = new URL(request.url);
  if (u.pathname !== '/probe' || u.search || request.method !== 'POST') return empty(404);
  const verified = await authorizePreview(request, {
    PREVIEW_EDGE_KEY: env.EDGE_KEY, PREVIEW_ORIGIN_KEY: env.BOUNDARY_KEY,
  });
  if (verified instanceof Response) return verified;
  try {
    const length = request.headers.get('content-length');
    if (!length || !/^\d{1,4}$/.test(length) || Number(length) > 1024) return empty(400);
    const input = await parseBounded(new Response(request.body, { headers: request.headers }));
    if (!input || Object.keys(input).length !== 3 ||
        !['archive','standings'].includes(input.section) ||
        typeof input.functionId !== 'string' || typeof input.key !== 'string') return empty(400);
    const probe = new Request(new URL('/v1/' + input.section, u), {
      headers: { authorization: 'Bearer ' + env.EDGE_KEY },
    });
    return fetchPrivatePreview(probe, { PREVIEW_EDGE_KEY: env.EDGE_KEY,
      PREVIEW_ORIGIN_KEY: env.BOUNDARY_KEY, PREVIEW_FUNCTION_ID: input.functionId,
      PREVIEW_EXPIRES_AT: env.PROBE_DEADLINE,
      PREVIEW_INVOKER_API_KEY: input.key,
    }, cloudFetch, now);
  } catch { return empty(502); }
}
export default { fetch: (request, env) => fetchOperatorProbe(request, env) };
