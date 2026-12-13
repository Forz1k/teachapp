import { readMediaWire } from '../../../../js/public-media.js';
import { readStablePublishedPair } from '../reconcile-public.mjs';
import { projectPublishedViewer } from './published-model.mjs';

const plain = value => {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cf}]/u.test(value))
    throw new Error('Public tournament label is not safe for display');
  return value;
};

/**
 * Offline release candidate only. V1 contains standings and set totals but
 * cannot power the viewer's head-to-head matrix, dossier, or simulator.
 * Build those inputs from the published score rows; do not graft Firebase
 * app identities, admin data, news, or live state onto this payload.
 */
export function projectViewerRelease(archiveWire, tournamentWire) {
  const overview = projectPublishedViewer(archiveWire, tournamentWire);
  const { tournament } = readMediaWire({ schema: 1, tournament: tournamentWire });
  const matrix = {
    name: plain(tournament.name), system: 'groups', format: 'volleyball', manual: true,
    rows: tournament.rows.map(row => ({ ...row, name: plain(row.name) })),
    games: tournament.games.map(game => ({
      round: 0, group: game.group, a: plain(game.a), b: plain(game.b),
      date: '', time: '', venue: '', status: 'finished', score: game.score,
    })),
  };
  return { schema: 'teachapp-viewer-release-candidate-v2', archiveGrouped: false,
    archive: overview.archive, standings: overview.standings, tournament: matrix };
}

export async function readViewerReleaseCandidate(fetcher = fetch) {
  const { archive, tournament } = await readStablePublishedPair(fetcher);
  return projectViewerRelease(archive, tournament);
}
