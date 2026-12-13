import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { buildRehearsalHtml } from './build.mjs';
import { readPublishedViewer } from './published-model.mjs';
import { makeClosedWorkerRead } from './read-closed-worker.mjs';

export async function makeRehearsal({ readBaseline = readPublishedViewer, fault = 'none', readCandidate } = {}) {
  if (!['none', 'outage', 'mismatch', 'both'].includes(fault)) throw Error('Invalid rehearsal mode');
  const model = await readBaseline();
  const expected = Buffer.from(JSON.stringify(model));
  const digest = createHash('sha256').update(expected).digest('hex');
  const html = buildRehearsalHtml(model, digest);

  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const send = (status, type, body) => {
      res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) });
      res.end(body);
    };
    if (req.headers.host !== '127.0.0.1:' + req.socket.localPort) return send(400, 'text/plain', '');
    if (req.method !== 'GET') return send(405, 'text/plain', '');
    if (readCandidate && req.url !== '/' &&
        (req.headers['sec-fetch-site'] !== 'same-origin' || req.headers['sec-fetch-mode'] !== 'cors'))
      return send(403, 'text/plain', '');
    try {
      if (req.url === '/') return send(200, 'text/html; charset=utf-8', html);
      if (req.url === '/candidate') {
        if (fault === 'outage' || fault === 'both') return send(503, 'text/plain', '');
        if (fault === 'mismatch') return send(200, 'application/json', '{}');
        return send(200, 'application/json', readCandidate ? await readCandidate() : expected);
      }
      if (req.url === '/baseline') {
        if (fault === 'both') return send(503, 'text/plain', '');
        // Fresh, independent Firebase read. Do not serve the in-memory candidate.
        const fresh = await readBaseline();
        return send(200, 'application/json', JSON.stringify(fresh));
      }
      return send(404, 'text/plain', '');
    } catch { return send(503, 'text/plain', ''); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [fault = 'outage', ...extra] = process.argv.slice(2);
  if (extra.length) throw Error('Usage: node serve-rehearsal.mjs [none|outage|mismatch|both|closed]');
  try {
    const cloud = fault === 'closed';
    const readCandidate = cloud ? makeClosedWorkerRead({ address: process.env.CLOSED_WORKER_ORIGIN,
      key: process.env.CLOSED_WORKER_OPERATOR_KEY,
      observe: result => console.error('CLOSED_PREVIEW', JSON.stringify(result)) }) : undefined;
    const server = await makeRehearsal({ fault: cloud ? 'none' : fault, readCandidate });
    server.listen(0, '127.0.0.1', () => console.log('Rehearsal ready: http://127.0.0.1:' + server.address().port));
  } catch {
    console.error('Rehearsal refused: verified initial public snapshot unavailable');
    process.exitCode = 1;
  }
}
