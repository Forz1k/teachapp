'use strict';

exports.handler = async (event, context) => {
  const { makePrivateRefreshResult } = await import('./tools/candidates/hybrid-read/viewer/published-refresh-runner.mjs');
  const result = await makePrivateRefreshResult(event, context);
  if (result.state === 'failed') throw Error('TeachApp public snapshot refresh failed');
  return result;
};
