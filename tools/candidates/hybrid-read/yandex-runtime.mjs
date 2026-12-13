import { createYandexPreviewHandler } from './yandex-handler.mjs';

const DATABASE_HOST = 'grpcs://ydb.serverless.yandexcloud.net:2135';
const PATH = /^\/ru-central1\/[a-z0-9]{20}\/[a-z0-9]{20}$/;
const SELECT = 'DECLARE $section AS Utf8; SELECT payload FROM hybrid_shadow_v1 WHERE section = $section LIMIT 2;';

export async function connectReadOnly({ endpoint, iamToken, timeoutMs }) {
  const [{ Driver }, { AccessTokenCredentialsProvider }, { query }, { Text }] = await Promise.all([
    import('@ydbjs/core'), import('@ydbjs/auth/access-token'), import('@ydbjs/query'), import('@ydbjs/value/primitive'),
  ]);
  const driver = new Driver(endpoint, { credentialsProvider: new AccessTokenCredentialsProvider({ token: iamToken }) });
  try {
    const sql = query(driver);
    return {
      async select(section) {
        const [rows] = await sql(SELECT).parameter('section', new Text(section)).timeout(timeoutMs);
        return rows;
      },
      close: () => driver.close(),
    };
  } catch (error) {
    driver.close();
    throw error;
  }
}

export function createRuntime({ databasePath, databaseId, originKey, connect = connectReadOnly }) {
  if (typeof databasePath !== 'string' || typeof databaseId !== 'string' || !PATH.test(databasePath) ||
      databasePath.split('/').at(-1) !== databaseId || typeof connect !== 'function') throw Error('Invalid read-only YDB configuration');
  return async (event, context) => {
    const handler = createYandexPreviewHandler({
      originKey,
      async readSnapshot(section) {
        const iamToken = context?.token?.access_token;
        const remaining = context?.getRemainingTimeInMillis?.();
        if (typeof iamToken !== 'string' || !iamToken || !Number.isFinite(remaining) || remaining < 700)
          throw Error('No scoped runtime authentication or deadline');
        const connection = await connect({ endpoint: DATABASE_HOST + databasePath, iamToken,
          timeoutMs: Math.min(2500, Math.floor(remaining - 500)) });
        try {
          const rows = await connection.select(section);
          if (!Array.isArray(rows) || rows.length !== 1 || typeof rows[0]?.payload !== 'string') throw Error('Invalid snapshot read');
          return rows[0].payload;
        } finally { connection.close(); }
      },
    });
    return handler(event);
  };
}

export async function handler(event, context) {
  try {
    return await createRuntime({
      databasePath: process.env.PREVIEW_YDB_PATH, databaseId: process.env.PREVIEW_YDB_ID,
      originKey: process.env.PREVIEW_ORIGIN_KEY,
    })(event, context);
  } catch { return { statusCode: 503, headers: { 'cache-control': 'no-store' }, body: '' }; }
}
