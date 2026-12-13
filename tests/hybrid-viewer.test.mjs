import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { staticReleaseFiles } from '../tools/build-static-release.mjs';
import { readFileSync } from 'node:fs';
import { fixture } from '../tools/candidates/hybrid-read/viewer/fixture.mjs';
import { makeViewerModel } from '../tools/candidates/hybrid-read/viewer/model.mjs';
import { buildDemoHtml } from '../tools/candidates/hybrid-read/viewer/build.mjs';

test('group B is first, tiebreak matches share points, and the archive shows individual sets', () => {
  const view = makeViewerModel(fixture);
  assert.deepEqual(view.standings.map(group => group.group), ['B', 'A']);
  assert.deepEqual(view.standings[0].rows.map(x => [x.name, x.points]), [['Рубин', 5], ['Север', 4], ['Волна', 3], ['Маяк', 0]]);
  assert.equal(view.standings.flatMap(group => group.rows).reduce((sum, team) => sum + team.points, 0), 3 * view.archive.length);
  assert.equal(view.archive[0].id, 'demo-4');
  assert.deepEqual(view.archive[0].sets.at(-1), [15, 11]);
  assert.equal(view.archive[0].homeName, 'Рубин');
});

test('same tie criteria share a place, no official tiebreak is implied', () => {
  const data = structuredClone(fixture);
  data.matches = [];
  const view = makeViewerModel(data);
  assert.ok(view.standings.every(g => g.rows.every(t => t.place === 1)));
  assert.deepEqual(view.archive, []);
});

for (const [label, change] of [
  ['foreign snapshot schema', s => { s.schema = 'firebase'; }],
  ['private fields', s => { s.teams[0].owner = 'not allowed'; }],
  ['markup in label', s => { s.teams[0].name = '<b>unsafe</b>'; }],
  ['duplicated stable team ID', s => { s.teams[1].id = s.teams[0].id; }],
  ['duplication of a match ID', s => { s.matches[1].id = s.matches[0].id; }],
  ['undecided party', s => { s.matches[0].sets[0] = [25, 24]; }],
  ['impossible fifth set', s => { s.matches[3].sets[4] = [25, 11]; }],
  ['extra set after match is over', s => { s.matches[0].sets.push([25, 13]); }],
  ['sparse set', s => { delete s.matches[0].sets[0][1]; }],
  ['nonexistent calendar day', s => { s.matches[0].date = '2026-02-30'; }],
  ['cross-group match', s => { s.matches[0].away = 'vektor'; }],
]) {
  test('viewer excludes ' + label, () => {
    const data = structuredClone(fixture);
    change(data);
    assert.throws(() => makeViewerModel(data), /Invalid synthetic viewer snapshot/);
  });
}

test('standalone demo is deterministic and has a content policy without network access', () => {
  const html = buildDemoHtml();
  assert.equal(html, buildDemoHtml());
  for (const [tag, directive] of [['script', 'script-src'], ['style', 'style-src']]) {
    const contents = html.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'))?.[1];
    assert.ok(contents);
    const digest = createHash('sha256').update(contents).digest('base64');
    assert.ok(html.includes(directive + " 'sha256-" + digest + "'"));
  }
  assert.ok(html.includes("connect-src 'none'"));
  assert.doesNotMatch(html, /\b(?:src|href)="/);
  assert.doesNotMatch(html, /__SCRIPT__|__STYLE__|__POLICY__/);
});

test('preview tools are excluded from both the app package and GitHub Pages', () => {
  const root = new URL('../', import.meta.url);
  const files = staticReleaseFiles(readFileSync(new URL('sw.js', root), 'utf8'));
  assert.ok(!files.some(path => path.startsWith('tools/') || path.includes('hybrid-read')));
  assert.match(readFileSync(new URL('_config.yml', root), 'utf8'), /^  - tools$/m);
});
