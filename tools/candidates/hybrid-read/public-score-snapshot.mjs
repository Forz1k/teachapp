import { archiveProjection } from '../../../js/public-archive.js';
import { readMediaWire } from '../../../js/public-media.js';

const sequence = (value, limit) => {
  if (!value || typeof value !== 'object') throw Error('Missing public collection');
  const keys = Object.keys(value);
  if (keys.length > limit || keys.some((key, index) => key !== String(index))) throw Error('Invalid public collection');
  return keys.map(key => value[key]);
};

/** Export only numbers and generated team/match aliases. The source wire and strings are never written. */
export function projectPublicScores(archiveWire, tournamentWire) {
  const { tournament } = readMediaWire({ schema: 1, tournament: tournamentWire });
  if (!tournament || tournament.system !== 'groups' || tournament.format !== 'volleyball' || !tournament.manual)
    throw Error('Expected the manual public volleyball groups');
  const archive = sequence(archiveWire, 20).map(archiveProjection);
  if (new Set(archive.map(x => x.id)).size !== archive.length) throw Error('Duplicate public archive record');
  const aliases = new Map();
  const totals = new Map();
  const scores = archive.map((match, index) => ({
    match: index + 1, won: match.setsWon.ours, lost: match.setsWon.theirs,
    sets: match.sets.map(set => [set.ours, set.theirs]),
  }));
  const rows = tournament.rows.map(({ name, group, own, place, played, won, draw, lost, points }, index) => {
    if (aliases.has(name) || ![1, 2].includes(group)) throw Error('Duplicate or invalid tournament team');
    const alias = index + 1;
    aliases.set(name, alias);
    totals.set(alias, { played: 0, won: 0, lost: 0, points: 0 });
    return { club: alias, group, own: own === true, place, played, won, draw, lost, points };
  });
  const results = tournament.games.map(game => {
    const home = aliases.get(game.a), away = aliases.get(game.b);
    if (!home || !away || game.status !== 'finished') throw Error('Unexpected public game');
    const [a, b] = game.score.split(':').map(Number);
    const points = a === 3 ? (b === 2 ? [2, 1] : [3, 0]) : (a === 2 ? [1, 2] : [0, 3]);
    for (const [i, club] of [home, away].entries()) {
      const row = totals.get(club);
      row.played++;
      if ((i === 0 ? a : b) === 3) row.won++; else row.lost++;
      row.points += points[i];
    }
    return { group: game.group, home, away, a, b };
  });
  const differences = rows.filter(row => {
    const total = totals.get(row.club);
    return row.draw !== 0 || ['played', 'won', 'lost', 'points'].some(key => row[key] !== total[key]);
  }).map(({ club, group }) => ({ club, group }));
  return { schema: 'public-team-scores-v1', archive: scores, standings: { rows, results }, differences };
}
