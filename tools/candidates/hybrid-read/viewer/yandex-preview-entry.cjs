'use strict';

const empty = (statusCode, stage) => ({
  statusCode,
  body: '',
  ...(stage ? { stage } : {}),
  headers: { 'cache-control': 'no-store' },
});

// The boot file is installed as root index.js / index.handler (CommonJS).
// YC raw invocations may give the handler the parsed object or its JSON text.
exports.handler = async (input, context) => {
  let event = input;
  if (typeof event === 'string') {
    if (Buffer.byteLength(event, 'utf8') > 2048) return empty(404);
    try { event = JSON.parse(event); } catch { return empty(404); }
  }
  if (!event || typeof event !== 'object' || Array.isArray(event)) return empty(404);

  let handler;
  try { ({ handler } = await import('./viewer/published-origin.mjs')); }
  catch { return empty(503, 'runtime_load'); }
  try { return await handler(event, context); }
  catch { return empty(503, 'runtime_handler'); }
};
