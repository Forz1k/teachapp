import { createHash, timingSafeEqual } from 'node:crypto';
import { ORIGIN_PATH, VALID_DIGEST, assertPinnedSnapshot, insideWindow } from './published-boundary.mjs';

const DB_HOST = 'grpcs://ydb.serverless.yandexcloud.net:2135';
const DB_PATH = /^\/ru-central1\/[a-z0-9]{20}\/[a-z0-9]{20}$/;
const SELECT = 'DECLARE $id AS Utf8; SELECT payload FROM hybrid_viewer_preview_v1 WHERE snapshot_id = $id LIMIT 2;';
const response = (statusCode, body = '') => ({ statusCode, body, headers: { 'cache-control': 'no-store' } });
const sha = value => createHash('sha256').update(value, 'utf8').digest();

export async function readPinnedRow({ endpoint, iamToken, id, timeoutMs }) {
  const [{ Driver }, { AccessTokenCredentialsProvider }, { query }, { Text }] = await Promise.all([
    import('@ydbjs/core'), import('@ydbjs/auth/access-token'), import('@ydbjs/query'), import('@ydbjs/value/primitive'),
  ]);
  const driver = new Driver(endpoint, { credentialsProvider: new AccessTokenCredentialsProvider({ token: iamToken }) });
  try {
    const [rows] = await query(driver)(SELECT).parameter('id', new Text(id)).timeout(timeoutMs);
    if (!Array.isArray(rows) || rows.length !== 1) throw Error('Missing unique pinned row');
    return rows[0].payload;
  } finally { driver.close(); }
}

export function createPublishedOrigin(config, readRow = readPinnedRow, clock = Date.now) {
  return async (event, context) => {
    const { databasePath, databaseId, expected, originKey, expiresAt } = config ?? {};
    if (!insideWindow(expiresAt, clock()) || typeof databasePath !== 'string' || !DB_PATH.test(databasePath) ||
        databasePath.split('/').at(-1) !== databaseId || typeof expected !== 'string' ||
        !VALID_DIGEST.test(expected) || typeof originKey !== 'string' || !/^[a-zA-Z0-9_-]{43,128}$/.test(originKey))
      return response(503);
    if (event?.version !== '2.0' || event.rawPath !== ORIGIN_PATH || event.rawQueryString !== '' ||
        event.requestContext?.http?.method !== 'GET' || event.body) return response(404);
    const candidates = Object.entries(event.headers ?? {}).filter(([k]) => k.toLowerCase() === 'authorization');
    const auth = candidates.length === 1 ? candidates[0][1] : null;
    if (typeof auth !== 'string' || !/^Bearer [a-zA-Z0-9_-]{43,128}$/.test(auth) ||
        !timingSafeEqual(sha(auth), sha('Bearer ' + originKey))) return response(403);
    const failure = stage => ({ ...response(503), stage });
    const remaining = context?.getRemainingTimeInMillis?.(), iamToken = context?.token?.access_token;
    if (typeof iamToken !== 'string' || !iamToken || !Number.isFinite(remaining) || remaining < 700)
      return failure('runtime_identity');
    let body;
    try {
      body = await readRow({ endpoint: DB_HOST + databasePath, iamToken,
        id: 'preview-' + expected, timeoutMs: Math.min(2500, Math.floor(remaining - 500)) });
    } catch { return failure('ydb_read'); }
    try { await assertPinnedSnapshot(body, expected); }
    catch { return failure('snapshot_pin'); }
    return insideWindow(expiresAt, clock()) ? response(200, body) : failure('expired');
  };
}

export async function handler(event, context) {
  return createPublishedOrigin({ databasePath: process.env.PREVIEW_YDB_PATH, databaseId: process.env.PREVIEW_YDB_ID,
    expected: process.env.PREVIEW_EXPECTED_DIGEST, originKey: process.env.PREVIEW_ORIGIN_KEY,
    expiresAt: process.env.PREVIEW_EXPIRES_AT })(event, context);
}
