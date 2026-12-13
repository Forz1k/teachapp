// Isolated smoke candidate only. No production hostname, Firebase fallback or write path.
const routes = Object.freeze({ '/v1/archive': 'archive', '/v1/standings': 'standings' });
const club = /^synthetic_[a-z0-9_]{1,24}$/;
const exact = (row, keys) => row !== null && typeof row === 'object' &&
  Object.getPrototypeOf(row) === Object.prototype && Object.keys(row).length === keys.length &&
  keys.every(key => Object.hasOwn(row, key));
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const named = value => typeof value === 'string' && club.test(value);
const MAX_BYTES = 65_536;

export function verifyEnvelope(value, section) {
  if (!exact(value, ['schema', 'section', 'revision', 'rows']) || value.schema !== 'synthetic-v1' ||
      value.section !== section || !integer(value.revision, 1, Number.MAX_SAFE_INTEGER) ||
      !Array.isArray(value.rows) || !value.rows.length || value.rows.length > 100) throw Error('Invalid projection');
  const unique = new Set();
  for (const row of value.rows) {
    if (section === 'archive') {
      if (!exact(row, ['id', 'home', 'away', 'homeSets', 'awaySets']) ||
          !named(row.id) || !named(row.home) || !named(row.away) || row.home === row.away ||
          !integer(row.homeSets, 0, 3) || !integer(row.awaySets, 0, 3) ||
          ((row.homeSets === 3) === (row.awaySets === 3)) || unique.has(row.id)) throw Error('Invalid archive row');
      unique.add(row.id);
    } else if (section === 'standings') {
      if (!exact(row, ['group', 'club', 'played', 'points']) || !['A', 'B'].includes(row.group) ||
          !named(row.club) || !integer(row.played, 0, 50) || !integer(row.points, 0, row.played * 3) ||
          unique.has(row.club)) throw Error('Invalid standings row');
      unique.add(row.club);
    } else throw Error('Invalid section');
  }
  return value;
}

export async function parseBounded(response, allowedTypes = ['application/json']) {
  if (!response.ok || response.status !== 200 || !response.body ||
      !allowedTypes.includes(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase())) throw Error('Invalid upstream');
  const stream = response.body.getReader();
  const bytes = new Uint8Array(MAX_BYTES);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await stream.read();
      if (done) break;
      if (length + value.byteLength > MAX_BYTES) throw Error('Oversize projection');
      bytes.set(value, length);
      length += value.byteLength;
    }
  } catch (error) {
    void stream.cancel().catch(() => {});
    throw error;
  } finally { stream.releaseLock(); }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
}

const baseHeaders = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const empty = (status, extra) => new Response(null, { status, headers: { ...baseHeaders, ...extra } });
const hash = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
  .map(byte => byte.toString(16).padStart(2, '0')).join('');

export function createShadowWorker({ readOrigin, upstreamTimeout = 3500 }) {
  if (!Number.isInteger(upstreamTimeout) || upstreamTimeout < 500 || upstreamTimeout > 9500) throw Error('Invalid timeout');
  return {
    async fetch(request) {
      const url = new URL(request.url);
      const section = Object.hasOwn(routes, url.pathname) ? routes[url.pathname] : null;
      if (!section || url.search || url.hash) return empty(404);
      if (!['GET', 'HEAD'].includes(request.method)) return empty(405, { allow: 'GET, HEAD' });
      const signal = AbortSignal.timeout(upstreamTimeout);
      try {
        signal.throwIfAborted();
        const upstream = await readOrigin(section, signal);
        const snapshot = verifyEnvelope(await parseBounded(upstream), section);
        signal.throwIfAborted();
        const body = JSON.stringify(snapshot);
        const etag = '"' + await hash(body) + '"';
        const headers = { ...baseHeaders, 'content-type': 'application/json; charset=utf-8', etag };
        const validators = request.headers.get('if-none-match')?.split(',').map(value => value.trim());
        if (validators?.some(value => value === '*' || value.replace(/^W\//, '') === etag)) return empty(304, { etag });
        return new Response(request.method === 'HEAD' ? null : body, { headers });
      } catch {
        return empty(502);
      }
    },
  };
}

const keyFormat = /^[a-zA-Z0-9_-]{43,128}$/;
const configuredKey = key => typeof key === 'string' && keyFormat.test(key);
async function sameToken(a, b) {
  const values = await Promise.all([hash(a), hash(b)]);
  let mismatch = 0;
  for (let i = 0; i < values[0].length; i++) mismatch |= values[0].charCodeAt(i) ^ values[1].charCodeAt(i);
  return mismatch === 0;
}

export async function authorizePreview(request, env) {
  const edgeKey = env?.PREVIEW_EDGE_KEY;
  const originKey = env?.PREVIEW_ORIGIN_KEY;
  if (!configuredKey(edgeKey) || !configuredKey(originKey) || await sameToken(edgeKey, originKey)) return empty(503);
  const authorization = request.headers.get('authorization') ?? '';
  if (!authorization.startsWith('Bearer ') || !keyFormat.test(authorization.slice(7)) ||
      !await sameToken(authorization.slice(7), edgeKey)) return empty(403);
  return { originKey };
}

export async function fetchPreview(request, env, cloudFetch = fetch) {
  const auth = await authorizePreview(request, env);
  if (auth instanceof Response) return auth;
  const { originKey } = auth;
  // Embedded paths at the configured gateway; never forward client URLs,
  // cookies, IP headers or credentials. Disable redirects across providers.
  function readOrigin(section, signal) {
    const origin = new URL(env.YC_PREVIEW_GATEWAY);
    if (origin.protocol !== 'https:' ||
        !/^[a-z0-9-]+\.apigw\.yandexcloud\.net$/.test(origin.hostname) ||
        origin.origin + '/' !== origin.href || origin.port || origin.username || origin.password)
      throw Error('Invalid test origin');
    return cloudFetch(new URL('/shadow/v1/' + section, origin), {
      headers: { accept: 'application/json', authorization: 'Bearer ' + originKey },
      signal, redirect: 'manual',
    });
  }
  return createShadowWorker({ readOrigin }).fetch(request);
}

export default { fetch: (request, env) => fetchPreview(request, env) };
