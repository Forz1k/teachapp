import { authorizePreview, createShadowWorker, parseBounded } from './worker.mjs';

// This entrypoint is for a disposable inter-cloud proof, never the main Worker.
const FID = /^d4e[a-z0-9]{17}$/;
const MAX_WINDOW_MS = 15 * 60 * 1000;
const unavailable = () => new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } });
const API_KEY = /^[a-zA-Z0-9._-]{32,128}$/;
const IAM_TOKEN = /^[a-zA-Z0-9._-]{64,4096}$/;

export async function fetchPrivatePreview(request, env, cloudFetch = fetch, now = Date.now()) {
  const cutoff = Date.parse(env?.PREVIEW_EXPIRES_AT ?? '');
  const functionId = env?.PREVIEW_FUNCTION_ID;
  const token = env?.PREVIEW_INVOKER_TOKEN, apiKey = env?.PREVIEW_INVOKER_API_KEY;
  const bearer = typeof token === 'string' && IAM_TOKEN.test(token) && apiKey === undefined;
  const scopedKey = typeof apiKey === 'string' && API_KEY.test(apiKey) && token === undefined;
  if (!Number.isFinite(cutoff) || cutoff <= now || cutoff - now > MAX_WINDOW_MS ||
      typeof functionId !== 'string' || !FID.test(functionId) ||
      (!bearer && !scopedKey)) return unavailable();

  const auth = await authorizePreview(request, env);
  if (auth instanceof Response) return auth;

  const readOrigin = async (section, signal) => {
    const reply = await cloudFetch('https://functions.yandexcloud.net/' + functionId + '?integration=raw', {
      method: 'POST',
      headers: { authorization: bearer ? 'Bearer ' + token : 'Api-Key ' + apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ version: '2.0', rawPath: '/shadow/v1/' + section, rawQueryString: '',
        requestContext: { http: { method: 'GET' } }, headers: { authorization: 'Bearer ' + auth.originKey } }),
      signal, redirect: 'manual',
    });
    const envelope = await parseBounded(reply, ['application/json', 'text/plain']);
    if (!envelope || envelope.statusCode !== 200 || typeof envelope.body !== 'string')
      throw Error('Private upstream refused or returned an invalid envelope');
    return new Response(envelope.body, { headers: { 'content-type': 'application/json' } });
  };
  return createShadowWorker({ readOrigin, upstreamTimeout: 9000 }).fetch(request);
}

export default { fetch: (request, env) => fetchPrivatePreview(request, env) };
