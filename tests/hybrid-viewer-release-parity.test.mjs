import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectViewerRelease } from '../tools/candidates/hybrid-read/viewer/prepare-viewer-release.mjs';
import { readMediaWire } from '../js/public-media.js';
import { clubTournamentGroups, tournamentCrossTable, tournamentScenarioSource, tournamentView } from '../js/public-fan.js';

const rows = [
  { name: 'Fictional 26', own: true, place: 2, group: 2, played: 1, won: 0, draw: 0, lost: 1, points: 1 },
  { name: 'Fictional 25', place: 1, group: 2, played: 1, won: 1, draw: 0, lost: 0, points: 2 },
];
const archive = [
  { id: 'hidden-record-id', opponent: 'Fictional 25', startedAt: Date.parse('2026-12-12T19:00:00Z'),
    setsWon: { ours: 0, theirs: 3 }, sets: [{ ours: 12, theirs: 25 }, { ours: 17, theirs: 25 }, { ours: 18, theirs: 25 }] },
];
const source = { name: 'Fictional tournament', system: 'groups', format: 'volleyball', manual: true, rows,
  games: [{ round: 0, group: 2, a: rows[0].name, b: rows[1].name,
    date: '', time: '', venue: '', status: 'finished', score: '2:3' }] };

test('release candidate keeps exact public matrix, tournament views and simulator inputs', () => {
  const expected = readMediaWire({ schema: 1, tournament: source }).tournament;
  const got = projectViewerRelease(archive, source);
  const group = t => clubTournamentGroups(t, rows[0].name).find(g => g.group === 2);
  assert.deepEqual(tournamentCrossTable(got.tournament, group(got.tournament)),
    tournamentCrossTable(expected, group(expected)));
  assert.deepEqual(tournamentScenarioSource(got.tournament, 2), tournamentScenarioSource(expected, 2));
  assert.deepEqual(tournamentView(got.tournament), tournamentView(expected));
  assert.equal(got.tournament.games[0].score, '2:3');
  assert.equal(got.archive[0].homeSets, 0);
  assert.doesNotMatch(JSON.stringify(got), /hidden-record-id|startedAt|ownGames|"live"|"news"/);
});

test('release candidate rejects hostile display controls and does not copy unknown private fields', () => {
  const formatControl = { ...source, name: 'private\u202econtrol' };
  assert.throws(() => projectViewerRelease(archive, formatControl), /not safe/);
  const raw = { ...source, players: ['never included'] };
  assert.throws(() => projectViewerRelease(archive, raw));
});
