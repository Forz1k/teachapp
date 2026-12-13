import { createHash, timingSafeEqual } from 'node:crypto';
import { VALID_DIGEST, assertPinnedSnapshot, insideWindow } from './published-boundary.mjs';
import { connectPublishedStore } from './ydb-published-store.mjs';
import { readPublishedViewer } from './published-model.mjs';

const KEY = /^[A-Za-z0-9_-]{43,128}$/;
const sha = value => createHash('sha256').update(value, 'utf8');
const pin = value => sha(value).digest('hex');

/**
 * Operator-only, read-only gate. The enclosing Function must also be IAM-private.
 * Neither timer identity nor read-verification failures run the writer.
 */
export async function refreshPreflight(event, context, env = process.env,
  connect = connectPublishedStore, readView = readPublishedViewer, clock = Date.now) {
  if (env.TEACHAPP_REFRESH_PREFLIGHT !== 'true') return { state: 'disabled' };
  const expected = env.TEACHAPP_REFRESH_PREFLIGHT_KEY;
  if (!insideWindow(env.TEACHAPP_REFRESH_PREFLIGHT_EXPIRES_AT, clock()) ||
      typeof expected !== 'string' || !KEY.test(expected) ||
      !event || typeof event !== 'object' || Object.keys(event).length !== 2 ||
      event.mode !== 'read-only-preflight' || typeof event.key !== 'string' || !KEY.test(event.key) ||
      !timingSafeEqual(sha(expected).digest(), sha(event.key).digest()))
    return { state: 'refused' };

  let source;
  try {
    const body = JSON.stringify(await readView());
    const digest = pin(body);
    source = { digest, bytes: await assertPinnedSnapshot(body, digest) };
  } catch { source = null; }
  let ydb, store;
  try {
    const iamToken = context?.token?.access_token;
    if (typeof iamToken !== 'string' || !iamToken || /\s/.test(iamToken)) throw Error('Missing identity');
    store = await connect({ databasePath: env.TEACHAPP_REFRESH_YDB_PATH,
      databaseId: env.TEACHAPP_REFRESH_YDB_ID, iamToken });
    const current = await store.readActiveRevision();
    if (current !== null && (typeof current !== 'string' || !VALID_DIGEST.test(current)))
      throw Error('Unexpected published pointer');
    ydb = current === null ? 'empty' : 'present';
  } catch { ydb = 'unavailable'; }
  finally { store?.close(); }
  return { state: source && ydb !== 'unavailable' ? 'ready' : 'failed', source, ydb };
}
