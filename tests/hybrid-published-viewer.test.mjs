import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { projectPublishedViewer } from '../tools/candidates/hybrid-read/viewer/published-model.mjs';
import { buildPublishedHtml, buildRehearsalHtml } from '../tools/candidates/hybrid-read/viewer/build.mjs';
import { chooseVerifiedViewer } from '../tools/candidates/hybrid-read/viewer/failover.mjs';
import { makeRehearsal } from '../tools/candidates/hybrid-read/viewer/serve-rehearsal.mjs';

const rows = [
  { name: 'Fictional 26', own: true, place: 5, group: 2, played: 1, won: 1, draw: 0, lost: 0, points: 2 },
  { name: 'Fictional 25', place: 2, group: 2, played: 1, won: 0, draw: 0, lost: 1, points: 1 },
];
const archive = [
  { id: 'hidden-record-id', opponent: 'Fictional 25', startedAt: Date.parse('2026-12-12T19:00:00Z'),
    setsWon: { ours: 0, theirs: 3 }, sets: [{ ours: 12, theirs: 25 }, { ours: 17, theirs: 25 }, { ours: 18, theirs: 25 }] },
];
const publicData = { name: 'Fictional league', manual: true, system: 'groups', format: 'volleyball', rows,
  games: [{ a: rows[0].name, b: rows[1].name, group: 2, round: 0, date: '', time: '', venue: '', status: 'finished', score: '3:2' }] };
const projected = projectPublishedViewer(archive, publicData);
const bytes = Buffer.from(JSON.stringify(projected));
const sha = data => createHash('sha256').update(data).digest('hex');

test('published viewer preserves rank and points, and keeps contradictory archives independent', () => {
  const view = projected;
  assert.equal(view.archiveGrouped, false);
  assert.deepEqual(view.archive.map(x => [x.homeSets, x.awaySets, x.date]), [[0, 3, '2026-12-13']]);
  assert.deepEqual(view.standings[0].rows.map(x => [x.place, x.points]), [[2, 1], [5, 2]]);
  assert.doesNotMatch(JSON.stringify(view), /hidden-record-id|startedAt|ownGames/);
});

test('labels with markup render as text, while invisible controls fail closed', () => {
  const src = structuredClone(archive);
  src[0].opponent = '</script><img src=x>';
  const html = buildPublishedHtml(projectPublishedViewer(src, publicData));
  assert.doesNotMatch(html, /<img src=x>/);
  assert.match(html, /\\u003cimg src=x\\u003e/);
  src[0].opponent = 'hidden\u202econtrol';
  assert.throws(() => projectPublishedViewer(src, publicData), /not safe/);
});

test('delivered public HTML is offline, has no source switch and cannot start a rehearsal', () => {
  const file = buildPublishedHtml(projected);
  assert.match(file, /connect-src 'none'/);
  assert.doesNotMatch(file, /\/candidate|\/baseline|retry-source|неофициальные/);
  const local = buildRehearsalHtml(projected, sha(bytes));
  assert.match(local, /connect-src 'self'/);
  assert.match(local, /retry-source/);
});

for (const [label, candidate, fb, source, expectedCalls] of [
  ['verified candidate', bytes, null, 'candidate', ['candidate']],
  ['candidate fault', new Error(), bytes, 'baseline', ['candidate', 'baseline']],
  ['candidate mismatch', Buffer.from('{}'), bytes, 'baseline', ['candidate', 'baseline']],
  ['changed Firebase', null, Buffer.from('{}'), 'unavailable', ['candidate', 'baseline']],
  ['both unavailable', null, null, 'unavailable', ['candidate', 'baseline']],
]) {
  test('fails over as a single snapshot after ' + label, async () => {
    const calls = [];
    const got = await chooseVerifiedViewer(sha(bytes), from => {
      calls.push(from);
      const value = from === 'candidate' ? candidate : fb;
      if (value instanceof Error) throw value;
      return value;
    }, sha);
    assert.deepEqual(calls, expectedCalls);
    assert.equal(got.source, source);
    assert.deepEqual(got.model, source === 'unavailable' ? null : projected);
  });
}

test('loopback handler makes a fresh source read on fallback and refuses writes or extra paths', async t => {
  let reads = 0;
  const server = await makeRehearsal({ fault: 'outage', readBaseline: async () => { reads++; return projected; } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(base + '/candidate')).status, 503);
  assert.equal((await fetch(base + '/baseline', { method: 'POST' })).status, 405);
  assert.equal((await fetch(base + '/baseline?source=other')).status, 404);
  assert.equal(reads, 1);
  const reply = await fetch(base + '/baseline');
  assert.equal(reply.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await reply.json(), projected);
  assert.equal(reads, 2);
});

test('loopback closed bridge denies foreign or non-browser source requests without consuming the cloud read', async t => {
  let calls = 0;
  const server = await makeRehearsal({ readBaseline: async () => projected,
    readCandidate: async () => { calls++; return bytes; } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(base + '/candidate')).status, 403);
  assert.equal(calls, 0);
});
