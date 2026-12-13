import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditPublishedResults, reconcilePublicResults } from '../tools/candidates/hybrid-read/reconcile-public.mjs';

const team = (name, vs, own = false) => ({ name, group: 2, place: own ? 1 : 2,
  played: vs ? 1 : 0, won: vs === 'win' ? 1 : 0, lost: vs === 'loss' ? 1 : 0, draw: 0,
  points: vs === 'win' ? 3 : 0, ...(own ? { own: true } : {}) });
const tournament = () => ({
  name: 'Fictional tournament', system: 'groups', format: 'volleyball', manual: true,
  rows: [team('Клуб Один', 'win', true), team('Клуб Два', 'loss'), team('Клуб Три')],
  games: [{ a: 'Клуб Два', b: 'Клуб Один', date: '', time: '', venue: '', group: 2, round: 0, status: 'finished', score: '0:3' }],
});
const archived = (opponent, id = 'private_value_not_for_output', win = true) => ({
  id, opponent, startedAt: 1765000000000, setsWon: { ours: win ? 3 : 0, theirs: win ? 0 : 3 },
  sets: Array.from({ length: 3 }, () => ({ ours: win ? 25 : 18, theirs: win ? 18 : 25 })),
});

test('same opponent and mirrored score corroborate only, never confirm match identity', () => {
  const clean = reconcilePublicResults([archived(' клуб   ДВА ')], tournament());
  assert.equal(clean.archiveVsTournament.scoreAgrees, 1);
  assert.equal(clean.confirmedCrossSourceMatchIds, 0);
  assert.equal(clean.standingsDiscrepancies, 0);
  assert.deepEqual(clean.groups, { B: { teams: 3, results: 1 }, A: { teams: 0, results: 0 } });
  assert.doesNotMatch(JSON.stringify(clean), /Клуб|private_value/);
});

test('score disagreement, absent tournament result and unrecognized club remain separate', () => {
  const clean = reconcilePublicResults([
    archived('Клуб Два', 'a', false), archived('Клуб Три', 'b'),
    archived('Клуб-Два', 'c'),
  ], tournament());
  assert.deepEqual(clean.archiveVsTournament, {
    scoreAgrees: 0, scoreDisagrees: 1, unmappedOpponent: 1, ambiguousTeam: 0,
    noTournamentResult: 1, ambiguousArchive: 0,
  });
});

test('multiple archive entries per opponent cannot silently pair with one result', () => {
  const clean = reconcilePublicResults([archived('Клуб Два','a'), archived('Клуб Два','b')], tournament());
  assert.equal(clean.archiveVsTournament.ambiguousArchive, 2);
  assert.equal(clean.archiveVsTournament.scoreAgrees, 0);
});

test('normalized name collision blocks cross-reference without renaming either team', () => {
  const t = tournament();
  t.rows.push(team('КЛУБ ДВА'));
  const r = reconcilePublicResults([archived('Клуб Два')], t);
  assert.equal(r.archiveVsTournament.ambiguousTeam, 1);
});

test('points discrepancy is surfaced and not silently overwritten', () => {
  const value = tournament();
  value.rows[0].points = 1;
  assert.equal(reconcilePublicResults([archived('Клуб Два')], value).standingsDiscrepancies, 1);
  delete value.rows[0].own;
  assert.throws(() => reconcilePublicResults([archived('Клуб Два')], value), /no marked team/);
});

function mockFetch({ changed = '', deny = false, large = false } = {}) {
  const calls = [];
  return { calls, fetcher: async (target, options) => {
    const url = new URL(target);
    const archive = url.pathname.endsWith('/archive.json');
    const kind = archive ? 'archive' : 'tournament';
    const count = calls.filter(value => value === kind).length;
    calls.push(kind);
    assert.equal(url.protocol, 'https:');
    assert.equal(url.search, '');
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers['X-Firebase-ETag'], 'true');
    assert.ok(url.pathname.startsWith(archive ? '/publicTeams/' : '/publicMedia/'));
    if (deny) return Response.json(null, { status: 401 });
    const data = archive ? [archived('Клуб Два', count && changed === 'body' ? 'different' : 'one')] : tournament();
    return new Response(large ? new Uint8Array(256 * 1024 + 1) : JSON.stringify(data), {
      headers: { 'content-type': 'application/json', etag: '"' + kind + (count && changed === 'etag' ? '2' : '1') + '"' },
    });
  } };
}

test('audit only requests the two approved public leaves twice', async () => {
  const { calls, fetcher } = mockFetch();
  assert.equal((await auditPublishedResults(fetcher)).archiveMatches, 1);
  assert.deepEqual(calls, ['archive', 'tournament', 'archive', 'tournament']);
});

for (const changed of ['etag', 'body'])
  test('audit rejects changed ' + changed + ' between reads', async () => {
    await assert.rejects(auditPublishedResults(mockFetch({ changed }).fetcher), /changed during verification/);
  });

test('audit denies inaccessible and oversized data instead of reporting an empty archive', async () => {
  await assert.rejects(auditPublishedResults(mockFetch({ deny: true }).fetcher), /HTTP 401/);
  await assert.rejects(auditPublishedResults(mockFetch({ large: true }).fetcher), /exceeded the read limit/);
});

test('numbered school labels can correspond to bare numbers but never to a branch suffix', () => {
  const t = tournament();
  t.rows[1].name = '94';
  t.games[0].a = '94';
  t.rows[2].name = '35ф';
  const clean = reconcilePublicResults([archived('СОШ №94','a'), archived('СОШ №35','b')], t);
  assert.equal(clean.archiveVsTournament.scoreAgrees, 1);
  assert.equal(clean.archiveVsTournament.unmappedOpponent, 1);
  t.rows.push(team('Лицей 94'));
  assert.equal(reconcilePublicResults([archived('СОШ №94')], t).archiveVsTournament.ambiguousTeam, 1);
});

test('accepts a bare provider tag, but refuses a weak validator', async () => {
  const reheader = etag => async (target, options) => {
    const reply = await mockFetch().fetcher(target, options);
    reply.headers.set('etag', etag);
    return reply;
  };
  assert.equal((await auditPublishedResults(reheader('U29tZUZha2VGaW5nZXJwcmludA=='))).archiveMatches, 1);
  await assert.rejects(auditPublishedResults(reheader('W/"fake"')), /missing a strong ETag/);
});
