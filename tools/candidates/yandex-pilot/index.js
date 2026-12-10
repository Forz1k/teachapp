'use strict';

const {createHash} = require('node:crypto');

const score = JSON.stringify({
  id: 'synthetic_match',
  home: 'Команда A',
  away: 'Команда B',
  sets: [[25, 18], [17, 25], [25, 20], [22, 25], [15, 13]],
  setScore: [3, 2],
  revision: 1
});
const etag = '"' + createHash('sha256').update(score).digest('hex') + '"';

function response(statusCode, body = '', tag) {
  return {
    statusCode,
    isBase64Encoded: false,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ...(tag && {'ETag': tag})
    },
    body
  };
}

// A private invocation probe, not the migration API. No network, tokens, user
// input in responses, environment secrets or persistent state.
exports.handler = async (event) => {
  const direct = event?.version === undefined && event?.rawPath === undefined &&
    event?.requestContext?.http === undefined && typeof event?.httpMethod === 'string' &&
    event.httpMethod === event.requestContext?.httpMethod;
  const request = event?.requestContext?.http;
  const path = event?.rawPath;
  if (!direct) {
    if (event?.version !== '2.0' || event.httpMethod !== undefined ||
        !request || typeof path !== 'string' || path !== request.path) return response(400);
    if (!['/health', '/v1/public/match/synthetic_match'].includes(path)) return response(404);
  }
  if ((direct ? event.httpMethod : request.method) !== 'GET') return response(405);
  if (event.rawQueryString || Object.keys(event.queryStringParameters ?? {}).length ||
      Object.keys(event.multiValueQueryStringParameters ?? {}).length ||
      (event.body !== undefined && event.body !== null && event.body !== '')) return response(400);
  if (!direct && path === '/health') return response(200, '{"status":"ok","mode":"synthetic-private"}');
  const validators = Object.entries(event.headers ?? {}).filter(([key]) => key.toLowerCase() === 'if-none-match');
  const multi = Object.entries(event.multiValueHeaders ?? {})
    .filter(([key]) => key.toLowerCase() === 'if-none-match');
  if (validators.length > 1 || multi.length > 1 ||
      (multi.length === 1 && (!Array.isArray(multi[0][1]) || multi[0][1].length !== 1 ||
        multi[0][1][0] !== validators[0]?.[1]))) return response(400);
  return validators[0]?.[1] === etag ? response(304, '', etag) : response(200, score, etag);
};
