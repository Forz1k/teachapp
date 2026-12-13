import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { primaryPortal } from '../../../js/public-portal.js';
import { archiveProjection } from '../../../js/public-archive.js';
import { readMediaWire } from '../../../js/public-media.js';
import { projectPublicScores } from './public-score-snapshot.mjs';

const categories = ['scoreAgrees', 'scoreDisagrees', 'unmappedOpponent',
  'ambiguousTeam', 'noTournamentResult', 'ambiguousArchive'];
// Typographic normalization only: no fuzzy claims based on school numbers or similar names.
const label = value => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('ru');
// The manual table can use the bare school number, while archive labels
// can use a full school prefix. Never extract digits from other labels
// (notably branches such as 35ф or unrelated teams such as DT-2).
const school = value => /^(?:(?:сош|школа|лицей|гимназия) (?:№ ?)?)?([1-9]\d{0,2})$/u.exec(value)?.[1];
const teamKey = value => {
  const clean = label(value);
  const number = school(clean);
  return number ? 'school:' + number : 'label:' + clean;
};

export function reconcilePublicResults(archiveWire, tournamentWire) {
  const numeric = projectPublicScores(archiveWire, tournamentWire);
  const { tournament } = readMediaWire({ schema: 1, tournament: tournamentWire });
  const archive = Object.values(archiveWire).map(archiveProjection);
  const own = tournament.rows.find(row => row.own === true);
  if (!own) throw new Error('Public tournament has no marked team');

  const teamIndex = new Map(), archiveCounts = new Map(), ownGames = new Map();
  for (const team of tournament.rows) {
    const k = teamKey(team.name);
    teamIndex.set(k, [...(teamIndex.get(k) ?? []), team]);
  }
  for (const entry of archive)
    archiveCounts.set(teamKey(entry.opponent), (archiveCounts.get(teamKey(entry.opponent)) ?? 0) + 1);
  for (const game of tournament.games) {
    const [a, b] = game.score.split(':').map(Number);
    if (game.a === own.name) ownGames.set(game.b, [a, b]);
    if (game.b === own.name) ownGames.set(game.a, [b, a]);
  }
  const findings = Object.fromEntries(categories.map(key => [key, 0]));
  for (const entry of archive) {
    const key = teamKey(entry.opponent);
    const candidates = teamIndex.get(key) ?? [];
    const result = ownGames.get(candidates[0]?.name);
    if (!candidates.length) findings.unmappedOpponent++;
    else if (candidates.length !== 1) findings.ambiguousTeam++;
    else if (!result) findings.noTournamentResult++;
    else if (archiveCounts.get(key) !== 1) findings.ambiguousArchive++;
    else if (entry.setsWon.ours === result[0] && entry.setsWon.theirs === result[1]) findings.scoreAgrees++;
    else findings.scoreDisagrees++;
  }

  return {
    archiveMatches: archive.length,
    tournamentTeams: tournament.rows.length,
    tournamentResults: tournament.games.length,
    groups: Object.fromEntries([['B', 2], ['A', 1]].map(([key, group]) => [key, {
      teams: tournament.rows.filter(row => row.group === group).length,
      results: tournament.games.filter(game => game.group === group).length,
    }])),
    standingsDiscrepancies: numeric.differences.length,
    // Association by opponent and score isn't proof of identity.
    // The manual tournament games don't carry date, set detail or archive identifier.
    confirmedCrossSourceMatchIds: 0,
    archiveVsTournament: findings,
  };
}

const key = primaryPortal.owner + '/' + primaryPortal.slug;
const targets = ['/publicTeams/' + key + '/archive.json', '/publicMedia/' + key + '/tournament.json']
  .map(path => new URL(path, primaryPortal.origin).href);
const max = 256 * 1024;
// Some Firebase responses on the public read path carry the same opaque
// validator without quotes. Only accept bare, bounded base64-like values.
const strongTag = value => Boolean(value && (/^"[^"\s]{1,256}"$/.test(value) ||
  /^[A-Za-z0-9+/_-]{16,128}={0,2}$/.test(value) && !value.startsWith('W/')));

async function readPublishedLeaf(url, fetcher) {
  const reply = await fetcher(url, { method: 'GET', redirect: 'error', cache: 'no-store',
    credentials: 'omit', headers: { 'X-Firebase-ETag': 'true', 'Cache-Control': 'no-cache', Accept: 'application/json' },
    signal: AbortSignal.timeout(12000) });
  const etag = reply.headers.get('etag');
  if (reply.status !== 200 || !strongTag(etag) ||
      !/^application\/json(?:;|$)/i.test(reply.headers.get('content-type') ?? '') ||
      !reply.body) {
    await reply.body?.cancel();
    throw new Error('Published leaf refused or missing a strong ETag: HTTP ' + reply.status);
  }
  let bytes = 0;
  const chunks = [];
  for await (const chunk of reply.body) {
    bytes += chunk.byteLength;
    if (bytes > max) throw new Error('Published leaf exceeded the read limit');
    chunks.push(chunk);
  }
  const payload = Buffer.concat(chunks, bytes);
  return { etag, digest: createHash('sha256').update(payload).digest('hex'),
    json: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)) };
}

export async function readStablePublishedPair(fetcher = fetch) {
  const read = () => Promise.all(targets.map(url => readPublishedLeaf(url, fetcher)));
  const before = await read();
  const after = await read();
  if (before.some(({ etag, digest }, i) => etag !== after[i].etag || digest !== after[i].digest))
    throw new Error('Public snapshot changed during verification');
  return { archive: after[0].json, tournament: after[1].json };
}

export async function auditPublishedResults(fetcher = fetch) {
  const { archive, tournament } = await readStablePublishedPair(fetcher);
  return reconcilePublicResults(archive, tournament);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 2) throw new Error('Run without arguments: this audit only reads two fixed public leaves');
  try { console.log(JSON.stringify(await auditPublishedResults(), null, 2)); }
  catch {
    // Don't print raw payload, publisher identifiers, URL or untrusted parser errors.
    console.error('Public audit refused: unavailable, invalid or changed source snapshot.');
    process.exitCode = 1;
  }
}
