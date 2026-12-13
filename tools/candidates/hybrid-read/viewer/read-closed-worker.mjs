import { PATH, MAX_PAYLOAD } from './published-boundary.mjs';
// For an explicitly authorized disposable endpoint only. Never read a client URL,
// never follow redirects, never place the operator key inside the browser response.
export function makeClosedWorkerRead({ address, key, fetcher = fetch }) {
  const url = new URL(address);
  if (!/^https:\/\/teachapp-[a-z0-9-]{1,48}\.[a-z0-9-]{1,63}\.workers\.dev\/$/.test(url.href) ||
      typeof key !== 'string' || !/^[a-zA-Z0-9_-]{43,128}$/.test(key))
    throw new Error('Expected the exact disposable TeachApp Worker and an operator key');
  const target = new URL(PATH, url);
  async function get(headers) {
    return fetcher(target.href, { method: 'GET', redirect: 'error', credentials: 'omit',
      cache: 'no-store', headers, signal: AbortSignal.timeout(10000) });
  }
  let attempted = false;
  return async () => {
    if (attempted) throw new Error('Closed cloud attempt already consumed');
    attempted = true;
    const rejected = await get({ accept: 'application/json' });
    await rejected.body?.cancel();
    if (rejected.status !== 403) throw new Error('Closed endpoint did not refuse unauthenticated access');
    const proved = await get({ accept: 'application/json', authorization: 'Bearer ' + key });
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
