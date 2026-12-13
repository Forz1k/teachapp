'use strict';

const log = (signal) => { console.log('TEACHAPP_REFRESH_STAGE', JSON.stringify(signal)); };

exports.handler = async (received, context) => {
  let event = received;
  if (typeof event === 'string') {
    if (Buffer.byteLength(event, 'utf8') > 32768) return { state: 'refused' };
    try { event = JSON.parse(event); } catch { return { state: 'refused' }; }
  }
  if (event?.mode === 'read-only-preflight') {
    try {
      const { refreshPreflight } = await import('./tools/candidates/hybrid-read/viewer/refresh-preflight.mjs');
      return await refreshPreflight(event, context);
    } catch { return { state: 'failed', stage: 'preflight_load' }; }
  }
  log({ mode: 'timer', stage: 'bootstrap', outcome: 'start' });
  let runner;
  try { ({ makePrivateRefreshResult: runner } = await import('./tools/candidates/hybrid-read/viewer/published-refresh-runner.mjs')); }
  catch {
    log({ mode: 'timer', stage: 'bootstrap', outcome: 'failed' });
    throw Error('TeachApp public snapshot refresh did not load');
  }
  const result = await runner(event, context, process.env, undefined, undefined, log);
  if (result.state === 'failed') throw Error('TeachApp public snapshot refresh failed');
  return result;
};
