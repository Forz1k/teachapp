// Fictional clubs and results. Not a real tournament snapshot.
export const fixture = {
  schema: 'teachapp-synthetic-viewer-v1',
  teams: [
    { id: 'rubin', name: 'Рубин', group: 'B' },
    { id: 'sever', name: 'Север', group: 'B' },
    { id: 'volna', name: 'Волна', group: 'B' },
    { id: 'mayak', name: 'Маяк', group: 'B' },
    { id: 'vektor', name: 'Вектор', group: 'A' },
    { id: 'iskra', name: 'Искра', group: 'A' },
    { id: 'sokol', name: 'Сокол', group: 'A' },
  ],
  matches: [
    { id: 'demo-1', home: 'sever', away: 'volna', date: '2026-12-05', sets: [[25,20],[25,22],[25,21]] },
    { id: 'demo-2', home: 'rubin', away: 'mayak', date: '2026-12-05', sets: [[25,18],[24,26],[25,20],[25,22]] },
    { id: 'demo-3', home: 'vektor', away: 'iskra', date: '2026-12-06', sets: [[23,25],[25,21],[25,23],[25,22]] },
    { id: 'demo-4', home: 'rubin', away: 'sever', date: '2026-12-12', sets: [[25,19],[22,25],[27,25],[23,25],[15,11]] },
    { id: 'demo-5', home: 'volna', away: 'mayak', date: '2026-12-12', sets: [[25,23],[25,18],[26,24]] },
    { id: 'demo-6', home: 'sokol', away: 'iskra', date: '2026-12-12', sets: [[23,25],[20,25],[25,22],[21,25]] },
  ],
};
