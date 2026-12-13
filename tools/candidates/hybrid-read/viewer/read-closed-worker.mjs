import { PATH, MAX_PAYLOAD, OPERATOR_FETCH_TIMEOUT_MS } from './published-boundary.mjs';
// For an explicitly authorized disposable endpoint only. Never read a client URL,
// never follow redirects, never place the operator key inside the browser response.
const stages = new Set(['yc_transport', 'yc_iam', 'yc_envelope', 'yc_handler', 'runtime_load', 'runtime_handler', 'runtime_identity',
  'ydb_read', 'snapshot_pin', 'expired', 'edge_snapshot_pin', 'yc_no_body', 'yc_http_5xx',
  'yc_http_4xx', 'yc_http_3xx', 'yc_http_other', 'yc_content_type']);
export function makeClosedWorkerRead({ address, key, fetcher = fetch, observe = () => {} }) {
  const url = new URL(address);
  if (!/^https:\/\/teachapp-[a-z0-9-]{1,48}\.[a-z0-9-]{1,63}\.workers\.dev\/$/.test(url.href) ||
      typeof key !== 'string' || !/^[a-zA-Z0-9_-]{43,128}$/.test(key))
    throw new Error('Expected the exact disposable TeachApp Worker and an operator key');
  const target = new URL(PATH, url);
  async function get(headers) {
    return fetcher(target.href, { method: 'GET', redirect: 'error', credentials: 'omit',
      cache: 'no-store', headers, signal: AbortSignal.timeout(OPERATOR_FETCH_TIMEOUT_MS) });
  }
  let attempted = false;
  return async () => {
    if (attempted) throw new Error('Closed cloud attempt already consumed');
    attempted = true;
    const request = async (kind, headers) => {
      let response;
      try { response = await get(headers); }
      catch (error) { observe({ kind, stage: 'worker_network' }); throw error; }
      const reported = response.headers.get('x-teachapp-preview-stage');
      observe({ kind, status: response.status, ...(stages.has(reported) ? { stage: reported } : {}) });
      return response;
    };
    const rejected = await request('anonymous', { accept: 'application/json' });
    await rejected.body?.cancel();
    if (rejected.status !== 403) throw new Error('Closed endpoint did not refuse unauthenticated access');
    const proved = await request('authenticated', { accept: 'application/json', authorization: 'Bearer ' + key });
    if (proved.status !== 200 || !proved.body ||
        !/^application\/json(?:;|$)/i.test(proved.headers.get('content-type') ?? '')) {
      await proved.body?.cancel(); throw new Error('Closed endpoint unavailable');
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of proved.body) {
      length += chunk.byteLength;
      if (length > MAX_PAYLOAD) throw new Error('Oversized closed Worker response');
      chunks.push(chunk);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, length));
  };
}
