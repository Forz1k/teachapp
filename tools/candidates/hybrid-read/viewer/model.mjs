const groups = ['B', 'A'];
const key = /^[a-z][a-z0-9-]{0,39}$/;
const words = /^[\p{L}\p{M}\p{N} .«»()№-]{1,48}$/u;
const iso = /^\d{4}-\d{2}-\d{2}$/;
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const reject = () => { throw new Error('Invalid synthetic viewer snapshot'); };
const exact = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
const validDay = day => typeof day === 'string' && iso.test(day) &&
  Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;

function readMatch(match, teams) {
  if (!exact(match, ['id', 'home', 'away', 'date', 'sets']) ||
      typeof match.id !== 'string' || !key.test(match.id) || !validDay(match.date) ||
      !teams.has(match.home) || !teams.has(match.away) || match.home === match.away ||
      teams.get(match.home).group !== teams.get(match.away).group ||
      !Array.isArray(match.sets) || match.sets.length < 3 || match.sets.length > 5) reject();
  let homeSets = 0, awaySets = 0;
  const sets = Array.from(match.sets, (set, index) => {
    const target = index === 4 ? 15 : 25;
    if (homeSets === 3 || awaySets === 3 || !Array.isArray(set) || set.length !== 2 ||
        !Array.from(set).every(x => Number.isSafeInteger(x) && x >= 0 && x <= 999) ||
        Math.max(...set) !== Math.max(target, Math.min(...set) + 2)) reject();
    if (set[0] > set[1]) homeSets++; else awaySets++;
    return [set[0], set[1]];
  });
  if (Math.max(homeSets, awaySets) !== 3) reject();
  return { id: match.id, home: match.home, away: match.away, date: match.date, sets,
    homeSets, awaySets, group: teams.get(match.home).group };
}

// Deliberately isolated: only allow the synthetic preview format, never Firebase/RTDB dumps.
export function makeViewerModel(snapshot) {
  if (!exact(snapshot, ['schema', 'teams', 'matches']) ||
      snapshot.schema !== 'teachapp-synthetic-viewer-v1' ||
      !Array.isArray(snapshot.teams) || snapshot.teams.length < 2 || snapshot.teams.length > 32 ||
      !Array.isArray(snapshot.matches) || snapshot.matches.length > 240) reject();
  const teams = new Map(), names = new Set(), matches = new Set();
  for (const team of snapshot.teams) {
    if (!exact(team, ['id', 'name', 'group']) || typeof team.id !== 'string' || !key.test(team.id) ||
        typeof team.name !== 'string' || team.name.trim() !== team.name || !words.test(team.name) ||
        !groups.includes(team.group) || teams.has(team.id) || names.has(team.name.toLocaleLowerCase('ru'))) reject();
    const row = { ...team, played: 0, wins: 0, losses: 0, points: 0, wonSets: 0, lostSets: 0 };
    teams.set(team.id, row);
    names.add(team.name.toLocaleLowerCase('ru'));
  }
  const archive = Array.from(snapshot.matches, input => {
    const match = readMatch(input, teams);
    if (matches.has(match.id)) reject();
    matches.add(match.id);
    for (const [id, won, lost] of [[match.home, match.homeSets, match.awaySets], [match.away, match.awaySets, match.homeSets]]) {
      const row = teams.get(id);
      row.played++;
      row.wonSets += won;
      row.lostSets += lost;
      if (won === 3) row.wins++; else row.losses++;
      row.points += won === 3 ? (lost === 2 ? 2 : 3) : (won === 2 ? 1 : 0);
    }
    return { ...match, homeName: teams.get(match.home).name, awayName: teams.get(match.away).name };
  });
  archive.sort((a, b) => compare(b.date, a.date) || compare(a.id, b.id));
  const order = (a, b) => b.points - a.points || b.wins - a.wins ||
    (b.wonSets - b.lostSets) - (a.wonSets - a.lostSets);
  const standings = groups.filter(group => [...teams.values()].some(t => t.group === group)).map(group => {
    const rows = [...teams.values()].filter(t => t.group === group).sort((a, b) => order(a, b) || compare(a.id, b.id));
    return { group, rows: rows.map((row, i) => ({ ...row,
      place: i === 0 || order(rows[i - 1], row) !== 0 ? i + 1 : null })) };
  });
  for (const { rows } of standings) {
    for (let i = 1; i < rows.length; i++) rows[i].place ??= rows[i - 1].place;
  }
  return { standings, archive };
}
