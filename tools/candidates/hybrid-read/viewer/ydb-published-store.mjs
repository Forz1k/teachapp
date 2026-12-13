import { VALID_DIGEST, assertPinnedSnapshot } from './published-boundary.mjs';

export const SCAN_CURRENT = "SELECT digest, checked_at FROM teachapp_public_current_v1 WHERE slot = 'archive-standings' LIMIT 2;";
export const SCAN_REVISION = 'DECLARE $digest AS Utf8; SELECT payload FROM teachapp_public_revisions_v1 WHERE digest = $digest LIMIT 2;';
export const ADD_REVISION = 'DECLARE $digest AS Utf8; DECLARE $payload AS Utf8; INSERT INTO teachapp_public_revisions_v1(digest, payload) VALUES ($digest, $payload);';
export const SET_CURRENT = "DECLARE $digest AS Utf8; DECLARE $checked AS Utf8; UPSERT INTO teachapp_public_current_v1(slot, digest, checked_at) VALUES ('archive-standings', $digest, $checked);";
const RW = { isolation: 'serializableReadWrite', idempotent: false, timeout: 6000 };
const RO = { isolation: 'snapshotReadOnly', idempotent: true, timeout: 6000 };
const HOST = 'grpcs://ydb.serverless.yandexcloud.net:2135';
const PATH = /^\/ru-central1\/[a-z0-9]{20}\/[a-z0-9]{20}$/;
const TIMEOUT = 2500;
const valid = x => typeof x === 'string' && VALID_DIGEST.test(x);
export const isPublishedTimestamp = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x;

async function execute(sql, text, params, statement) {
  let q = sql(statement);
  for (const [key, value] of Object.entries(params)) q = q.parameter(key, text(value));
  return q.timeout(TIMEOUT);
}
async function onlyRow(execution) {
  const [rows] = await execution;
  if (!Array.isArray(rows) || rows.length > 1) throw Error('Invalid YDB result');
  return rows[0] ?? null;
}

export function createPublishedStore(sql, text) {
  if (typeof sql !== 'function' || typeof sql.begin !== 'function' || typeof text !== 'function')
    throw Error('Missing YDB query driver');
  const current = async session => {
    const row = await onlyRow(execute(session, text, {}, SCAN_CURRENT));
    if (row && (!valid(row.digest) || !isPublishedTimestamp(row.checked_at))) throw Error('Invalid published pointer');
    return row && { digest: row.digest, checkedAt: row.checked_at };
  };
  const revision = async (session, digest) => {
    if (!valid(digest)) throw Error('Invalid YDB revision');
    const row = await onlyRow(execute(session, text, { digest }, SCAN_REVISION));
    if (row && typeof row.payload !== 'string') throw Error('Invalid snapshot in YDB');
    return row?.payload ?? null;
  };
  return {
    async readActiveRevision() { return (await current(sql))?.digest ?? null; },
    readImmutable: digest => revision(sql, digest),
    async writeImmutable({ digest, body }) {
      await assertPinnedSnapshot(body, digest);
      return sql.begin(RW, async tx => {
        const previous = await revision(tx, digest);
        if (previous !== null) {
          if (previous !== body) throw Error('Immutable YDB revision is different');
          return 'exists';
        }
        await execute(tx, text, { digest, payload: body }, ADD_REVISION);
        return 'staged';
      });
    },
    async compareAndPromote({ expectedActive, next, checkedAt }) {
      if (!(expectedActive === null || valid(expectedActive)) || !valid(next) || !isPublishedTimestamp(checkedAt))
        throw Error('Invalid promotion arguments');
      return sql.begin(RW, async tx => {
        const previous = await current(tx);
        if ((previous?.digest ?? null) !== expectedActive ||
            (previous && previous.checkedAt >= checkedAt)) return 'conflict';
        const payload = await revision(tx, next);
        if (payload === null) throw Error('Missing revision before promotion');
        await assertPinnedSnapshot(payload, next);
        await execute(tx, text, { digest: next, checked: checkedAt }, SET_CURRENT);
        return previous?.digest === next ? 'unchanged' : 'promoted';
      });
    },
    async readCurrentSnapshot() {
      return sql.begin(RO, async tx => {
        const active = await current(tx);
        if (!active) return null;
        return { ...active, body: await revision(tx, active.digest) };
      });
    },
  };
}

export async function connectPublishedStore({ databasePath, databaseId, iamToken }) {
  if (typeof databasePath !== 'string' || !PATH.test(databasePath) ||
      databasePath.split('/').at(-1) !== databaseId || typeof iamToken !== 'string' ||
      !iamToken || /\s/.test(iamToken)) throw Error('Invalid dedicated YDB configuration');
  const [{ Driver }, { AccessTokenCredentialsProvider }, { query }, { Text }] = await Promise.all([
    import('@ydbjs/core'), import('@ydbjs/auth/access-token'), import('@ydbjs/query'), import('@ydbjs/value/primitive'),
  ]);
  const driver = new Driver(HOST + databasePath, { credentialsProvider: new AccessTokenCredentialsProvider({ token: iamToken }) });
  try {
    const sql = query(driver);
    const store = createPublishedStore(sql, value => new Text(value));
    return {
      ...store,
      async checkReadOnly() {
        const [rows] = await sql('SELECT 1 AS health;').timeout(TIMEOUT);
        if (!Array.isArray(rows) || rows.length !== 1 || Number(rows[0]?.health) !== 1)
          throw Error('Unexpected YDB connection proof');
      },
      close: () => driver.close(),
    };
  }
  catch (e) { driver.close(); throw e; }
}
