import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { assertPinnedSnapshot } from './published-boundary.mjs';
import { readPublishedViewer } from './published-model.mjs';
import { runPublishedRefresh } from './published-refresh-runner.mjs';
import { connectPublishedStore } from './ydb-published-store.mjs';

const REPO = 'Forz1k/teachapp';
const REPO_ID = '1456225721';
const REF = 'refs/heads/main';
const WORKFLOW = REPO + '/.github/workflows/yandex-cloud-refresh-pilot.yml@' + REF;
const OIDC = 'https://github.com/Forz1k';
const EXCHANGE = 'https://auth.yandex.cloud/oauth/token';
const RESOURCE = 'https://resource-manager.api.cloud.yandex.net/resource-manager/v1/folders/';
const YDB_API = 'https://ydb.api.cloud.yandex.net/ydb/v1/databases/';
const DB_HOST = 'ydb.serverless.yandexcloud.net';
const DB_NAME = 'teachapp-13-ydb-261213';
const WRITE_FOLDER = 'b1gdn80f643crgnvo9r4';
const WRITE_DB = 'etnav4m1mcis29su88kg';
const WRITE_PATH = '/ru-central1/b1gnjojn3k7n3h4kkq2m/' + WRITE_DB;
const id = value => typeof value === 'string' && /^[a-z0-9]{20}$/.test(value);

class PilotError extends Error {
  constructor(stage, http, reason) { super(stage); this.stage = stage; this.http = http; this.reason = reason; }
}
// Only fixed categories leave the process, never messages, details or stacks.
const ydbCodes = new Map([
  [400020, 'permission'], [400050, 'unavailable'], [400060, 'overloaded'],
  [400070, 'schema'], [400090, 'deadline'],
]);
const grpcCodes = new Map([[4, 'deadline'], [7, 'permission'], [8, 'overloaded'],
  [14, 'unavailable'], [16, 'authentication']]);
function ydbReason(error) {
  for (let depth = 0; depth < 3 && error && typeof error === 'object'; depth++, error = error.cause) {
    if (error.name === 'TimeoutError' || error.code === 'ETIMEDOUT') return 'deadline';
    const reason = ydbCodes.get(error.code) ??
      (error.name === 'ClientError' ? grpcCodes.get(error.code) : undefined);
    if (reason) return reason;
  }
  return 'unknown';
}
const atYdb = (stage, error) => new PilotError(stage, undefined, ydbReason(error));
const requireSafe = (condition, stage) => { if (!condition) throw new PilotError(stage); };
const bearer = key => ({ authorization: 'Bearer ' + key, accept: 'application/json' });
const safeToken = value => typeof value === 'string' && value.length >= 16 && value.length <= 16000 && !/\s/.test(value);

function configuration(env) {
  requireSafe(env.GITHUB_REPOSITORY === REPO && env.GITHUB_REPOSITORY_ID === REPO_ID &&
    env.GITHUB_REF === REF && env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_WORKFLOW_REF === WORKFLOW,
  'workflow_identity');
  const mode = env.TA_REFRESH_MODE;
  requireSafe(mode === 'verify' || mode === 'refresh-one', 'mode');
  const readAccount = env.YC_SERVICE_ACCOUNT_ID, writer = env.YC_REFRESH_WRITER_ID;
  if (mode === 'refresh-one')
    requireSafe(env.TA_REFRESH_ALLOW_WRITE === 'true' && id(readAccount) && id(writer) && writer !== readAccount, 'write_not_approved');
  const account = mode === 'verify' ? readAccount : writer;
  const folder = env.YC_FOLDER_ID, database = env.YC_REFRESH_TEST_DB_ID;
  requireSafe(id(account) && id(folder) && id(database) && safeToken(env.ACTIONS_ID_TOKEN_REQUEST_TOKEN), 'missing_config');
  if (mode === 'refresh-one') {
    requireSafe(env.GITHUB_RUN_ATTEMPT === '1', 'write_rerun_refused');
    requireSafe(folder === WRITE_FOLDER && database === WRITE_DB, 'write_destination_refused');
  }
  let url;
  try { url = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL); } catch { throw new PilotError('oidc_endpoint'); }
  requireSafe(url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    !url.hash && (url.hostname === 'actions.githubusercontent.com' ||
      url.hostname.endsWith('.actions.githubusercontent.com')), 'oidc_endpoint');
  url.searchParams.set('audience', OIDC);
  return { mode, account, folder, database, url: url.href };
}

async function object(stage, fetcher, target, info) {
  let res;
  try {
    res = await fetcher(target, { ...info, redirect: 'error', signal: AbortSignal.timeout(20000), cache: 'no-store' });
  } catch { throw new PilotError(stage); }
  if (res.status !== 200 || !res.body) {
    await res.body?.cancel().catch(() => {});
    throw new PilotError(stage, res.status);
  }
  let n = 0;
  const chunks = [];
  try {
    for await (const chunk of res.body) {
      n += chunk.byteLength;
      if (n > 96 * 1024) throw Error();
      chunks.push(chunk);
    }
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, n)));
    requireSafe(value && typeof value === 'object' && !Array.isArray(value), stage);
    return value;
  } catch { throw new PilotError(stage); }
}

async function verifiedConnection(env, config, fetcher, connect) {
  const oidc = await object('github_oidc', fetcher, config.url, { headers: bearer(env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) });
  requireSafe(safeToken(oidc.value), 'github_oidc');
  const exchange = await object('yc_oidc_exchange', fetcher, EXCHANGE, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      audience: config.account,
      subject_token: oidc.value,
      subject_token_type: 'urn:ietf:params:oauth:token-type:id_token',
    }),
  });
  const iamToken = exchange.access_token;
  requireSafe(safeToken(iamToken), 'yc_oidc_exchange');
  // The writer is pinned to literal IDs and checks the database's owner folder below.
  // It does not need a folder-wide grant merely to read the folder name.
  if (config.mode === 'verify') {
    const folder = await object('read_folder', fetcher, RESOURCE + config.folder, { headers: bearer(iamToken) });
    requireSafe(folder.id === config.folder && folder.name === 'teachapp' && folder.status === 'ACTIVE', 'wrong_folder');
  }
  const db = await object('read_test_database', fetcher, YDB_API + config.database, { headers: bearer(iamToken) });
  requireSafe(db.id === config.database && db.folderId === config.folder && db.name === DB_NAME &&
    db.status === 'RUNNING' && db.serverlessDatabase && !db.dedicatedDatabase, 'wrong_database');
  let endpoint;
  try { endpoint = new URL(db.endpoint); } catch { throw new PilotError('wrong_database_endpoint'); }
  const databasePath = endpoint.searchParams.get('database');
  requireSafe(endpoint.protocol === 'grpcs:' && endpoint.hostname === DB_HOST && endpoint.port === '2135' &&
    !endpoint.username && !endpoint.password && !endpoint.hash && ['', '/'].includes(endpoint.pathname) &&
    endpoint.searchParams.size === 1 && typeof databasePath === 'string' &&
    /^\/ru-central1\/[a-z0-9]{20}\/[a-z0-9]{20}$/.test(databasePath) && databasePath.split('/').at(-1) === db.id,
  'wrong_database_endpoint');
  if (config.mode === 'refresh-one') requireSafe(databasePath === WRITE_PATH, 'write_destination_refused');
  try { return await connect({ databasePath, databaseId: db.id, iamToken }); }
  catch (error) { throw atYdb('connect_ydb', error); }
}

export async function executeOidcRefresh(env, {
  fetcher = fetch, connect = connectPublishedStore, readView = readPublishedViewer, now = Date.now,
} = {}) {
  const config = configuration(env);
  const store = await verifiedConnection(env, config, fetcher, connect);
  try {
    if (config.mode === 'verify') {
      try { await store.checkReadOnly(); } catch (error) { throw atYdb('read_test_ydb', error); }
      try {
        const body = JSON.stringify(await readView());
        const digest = createHash('sha256').update(body).digest('hex');
        return { mode: config.mode, state: 'verified', bytes: await assertPinnedSnapshot(body, digest), digest };
      } catch { throw new PilotError('read_public_firebase'); }
    }

    try { await store.checkReadOnly(); } catch (error) { throw atYdb('write_session_health', error); }
    let stage = 'prepare';
    let result;
    try {
      result = await runPublishedRefresh({ store, readView, now, step: async (name, handler) => {
        stage = name;
        const value = await handler();
        stage = 'validate_snapshot';
        return value;
      } });
    } catch (error) { throw stage.startsWith('ydb_') ? atYdb(stage, error) : new PilotError(stage); }
    requireSafe(result.state === 'promoted' || result.state === 'unchanged', 'revision_conflict');
    let after;
    try { after = await store.readCurrentSnapshot(); } catch (error) { throw atYdb('readback_current', error); }
    requireSafe(after?.digest === result.digest && after.checkedAt === result.checkedAt, 'readback_current');
    try { requireSafe(await assertPinnedSnapshot(after.body, after.digest) === result.bytes, 'readback_current'); }
    catch { throw new PilotError('readback_current'); }
    return { mode: config.mode, ...result };
  } finally { store.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log('TEACHAPP_OIDC_RESULT', JSON.stringify(await executeOidcRefresh(process.env))); }
  catch (error) {
    console.error('TEACHAPP_OIDC_FAILED', JSON.stringify(error instanceof PilotError ?
      { stage: error.stage, ...(Number.isInteger(error.http) ? { http: error.http } : {}),
        ...(error.reason ? { reason: error.reason } : {}) } : { stage: 'unexpected' }));
    process.exitCode = 1;
  }
}
