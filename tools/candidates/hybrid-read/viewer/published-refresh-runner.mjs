import { assertPinnedSnapshot } from './published-boundary.mjs';
import { readPublishedViewer } from './published-model.mjs';
import { preparePublishedRefresh, verifyAndPromotePublishedRefresh } from './prepare-refresh.mjs';
import { connectPublishedStore, isPublishedTimestamp } from './ydb-published-store.mjs';

export const DEFAULT_MAX_AGE_MS = 10 * 60 * 1000;

const silent = () => {};

export async function runPublishedRefresh({ store, readView = readPublishedViewer, now = Date.now, step = async (_, work) => work() }) {
  // Date marks the start of source verification, not when a slow job finally committed.
  const checkedAt = new Date(now()).toISOString();
  const plan = await preparePublishedRefresh({
    readView: () => step('firebase_read', readView),
    readActiveRevision: () => step('ydb_pointer', () => store.readActiveRevision()),
  });
  await step('ydb_stage', () => store.writeImmutable(plan));
  const state = await verifyAndPromotePublishedRefresh(plan, {
    readImmutable: digest => step('ydb_readback', () => store.readImmutable(digest)),
    compareAndPromote: args => step('ydb_promote', () => store.compareAndPromote({ ...args, checkedAt })),
  });
  return { state, digest: plan.digest, bytes: plan.bytes, checkedAt };
}

export async function chooseCurrentPublishedViewer({ readYdb, enabled = false,
  readFirebase = readPublishedViewer, now = Date.now, maxAgeMs = DEFAULT_MAX_AGE_MS }) {
  if (!Number.isSafeInteger(maxAgeMs) || maxAgeMs < 1 || maxAgeMs > 30 * 60 * 1000)
    throw Error('Invalid snapshot freshness policy');
  let reason = 'disabled';
  if (enabled === true) {
    try {
      const row = await readYdb();
      const when = isPublishedTimestamp(row?.checkedAt) ? Date.parse(row.checkedAt) : NaN;
      const age = now() - when;
      if (!Number.isFinite(age) || age < 0 || age > maxAgeMs) reason = 'stale';
      else {
        await assertPinnedSnapshot(row.body, row.digest);
        return { source: 'ydb', model: JSON.parse(row.body) };
      }
    } catch { reason = 'unverified'; }
  }
  try {
    // Firebase can be newer than the rejected YDB revision. Its independent
    // stable-pair read and projection verify it without reusing the YDB pin.
    return { source: 'firebase', reason, model: await readFirebase() };
  } catch { return { source: 'unavailable', reason, model: null }; }
}

// Not registered with a timer or included in a live route. Any future timer
// uses a private function, a distinct write account, and an explicitly enabled flag.
export async function makePrivateRefreshResult(event, context, env = process.env,
  connect = connectPublishedStore, readView = readPublishedViewer, observe = silent) {
  const report = (stage, outcome) => {
    // Diagnostic output is never allowed to affect the publishing decision.
    try { observe({ mode: 'timer', stage, outcome }); } catch { }
  };
  report('entry', 'start');
  if (env.TEACHAPP_REFRESH_ENABLED !== 'true') {
    report('timer_gate', 'disabled');
    return { state: 'disabled' };
  }
  const messages = event?.messages;
  const timer = typeof env.TEACHAPP_REFRESH_TIMER_ID === 'string' &&
    /^[a-z0-9]{20}$/.test(env.TEACHAPP_REFRESH_TIMER_ID) ? env.TEACHAPP_REFRESH_TIMER_ID : null;
  if (!timer || !Array.isArray(messages) || messages.length !== 1 ||
      messages[0]?.event_metadata?.event_type !== 'yandex.cloud.events.serverless.triggers.TimerMessage' ||
      messages[0]?.details?.trigger_id !== timer) {
    report('timer_gate', 'refused');
    return { state: 'refused' };
  }
  report('timer_gate', 'ok');
  let store, currentStage = 'runtime_identity';
  const step = async (stage, work) => {
    currentStage = stage;
    report(stage, 'start');
    const result = await work();
    report(stage, 'ok');
    currentStage = 'verify_snapshot';
    return result;
  };
  try {
    const iamToken = await step('runtime_identity', async () => {
      const token = context?.token?.access_token;
      if (typeof token !== 'string' || !token || /\s/.test(token)) throw Error('Missing service account identity');
      return token;
    });
    store = await step('ydb_connect', () => connect({
      databasePath: env.TEACHAPP_REFRESH_YDB_PATH, databaseId: env.TEACHAPP_REFRESH_YDB_ID, iamToken,
    }));
    const result = await runPublishedRefresh({ store, readView, step });
    report('complete', result.state);
    return result;
  } catch {
    report(currentStage, 'failed');
    return { state: 'failed' };
  } finally { store?.close(); }
}
