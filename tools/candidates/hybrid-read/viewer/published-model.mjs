import { archiveProjection } from '../../../../js/public-archive.js';
import { readMediaWire } from '../../../../js/public-media.js';
import { reconcilePublicResults, readStablePublishedPair } from '../reconcile-public.mjs';

const groups = [['B', 2], ['A', 1]];
const shortLabel = name => {
  // Plain text only; do not allow invisible control or bidi marks.
  if (typeof name !== 'string' || name.length > 200 || /[\p{Cc}\p{Cf}]/u.test(name))
    throw new Error('Public label is not safe for display');
  return name;
};
const gameDay = date => {
  // The competition takes place in Chelyabinsk. Do not copy the timestamp itself.
  const day = new Date(date + 5 * 3600000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Invalid public match day');
  return day;
};

export function projectPublishedViewer(archiveWire, tournamentWire) {
  const audit = reconcilePublicResults(archiveWire, tournamentWire);
  if (audit.standingsDiscrepancies) throw new Error('Published standings do not reconcile');
  const { tournament } = readMediaWire({ schema: 1, tournament: tournamentWire });
  const own = tournament.rows.find(row => row.own === true);

  const tally = new Map(tournament.rows.map(row => [row.name, [0, 0]]));
  for (const game of tournament.games) {
    const [a, b] = game.score.split(':').map(Number);
    const home = tally.get(game.a), away = tally.get(game.b);
    home[0] += a; home[1] += b; away[0] += b; away[1] += a;
  }

  return {
    schema: 'teachapp-published-viewer-v1',
    archiveGrouped: false,
    standings: groups.map(([group, number]) => ({
      group,
      rows: tournament.rows.filter(row => row.group === number)
        .sort((a, b) => a.place - b.place)
        .map(row => ({ name: shortLabel(row.name), place: row.place, played: row.played,
          wins: row.won, losses: row.lost, points: row.points, wonSets: tally.get(row.name)[0],
          lostSets: tally.get(row.name)[1], own: row.own === true })),
    })).filter(group => group.rows.length),
    archive: Object.values(archiveWire).map(archiveProjection)
      .sort((a, b) => b.startedAt - a.startedAt)
      .map(row => ({ date: gameDay(row.startedAt), homeName: shortLabel(own.name),
        awayName: shortLabel(row.opponent), homeSets: row.setsWon.ours, awaySets: row.setsWon.theirs,
        sets: row.sets.map(set => [set.ours, set.theirs]) })),
  };
}

export async function readPublishedViewer(fetcher = fetch) {
  const { archive, tournament } = await readStablePublishedPair(fetcher);
  return projectPublishedViewer(archive, tournament);
}
