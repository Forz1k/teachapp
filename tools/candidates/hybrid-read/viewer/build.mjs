import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { makeViewerModel } from './model.mjs';
import { fixture } from './fixture.mjs';
import { chooseVerifiedViewer } from './failover.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
const hash = body => "'sha256-" + createHash('sha256').update(body).digest('base64') + "'";
const embedded = model => JSON.stringify(model).replace(/[<>&\u2028\u2029]/g, c =>
  '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

function build(model, mode, digest) {
  const isLive = mode !== 'demo', drill = mode === 'rehearsal';
  const style = read('./style.css');
  const ending = drill ? 'const EXPECTED = ' + embedded(digest) + ';\n' +
    chooseVerifiedViewer.toString() + '\n' + read('./rehearsal.js') : 'mountViewer(MODEL);';
  const script = "'use strict';\nconst MODEL = " + embedded(model) + ';\n' + read('./render.js') + '\n' + ending;
  const policy = "default-src 'none'; script-src " + hash(script) + '; style-src ' + hash(style) +
    '; connect-src ' + (drill ? "'self'" : "'none'") + "; base-uri 'none'; form-action 'none'";
  const replacements = {
    STYLE: style, SCRIPT: script, POLICY: policy,
    BADGE: drill ? 'ТЕСТ ОТКАТА · ЛОКАЛЬНО' : isLive ? 'ПРЕВЬЮ · СНИМОК САЙТА' : 'ДЕМО · ВЫМЫШЛЕННЫЕ ДАННЫЕ',
    INTRO: isLive ? 'Опубликованные результаты TeachApp. Турнирная таблица и архив загружены отдельно.'
      : 'Тестовая версия: таблица команд, итоговый счёт и каждая партия. Не подключена к рабочему сайту.',
    FILTER_LABEL: isLive ? 'Показать группу в таблице' : 'Показать группу',
    STANDINGS_NOTE: isLive ? 'Места и очки сохранены как на сайте. Матчи из архива очки не меняют.'
      : 'Места в демо: по очкам, победам и разнице партий.',
    REHEARSAL: drill ? '<div class="rehearsal"><button id="retry-source">Проверить источник</button><span id="source-state" role="status">Исходный снимок Firebase.</span></div>' : '',
  };
  return read('./template.html').replace(/__([A-Z_]+)__/g, (_, token) => replacements[token] ?? '');
}

export const buildDemoHtml = () => build(makeViewerModel(fixture), 'demo');
export function buildPublishedHtml(model) {
  if (model?.schema !== 'teachapp-published-viewer-v1') throw Error('Expected the projected public model');
  return build(model, 'published');
}
export function buildRehearsalHtml(model, digest) {
  if (model?.schema !== 'teachapp-published-viewer-v1' || !/^[a-f0-9]{64}$/.test(digest))
    throw Error('Expected a pinned public snapshot');
  return build(model, 'rehearsal', digest);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [output, option, ...extra] = process.argv.slice(2);
  if (!output || (option && option !== '--published') || extra.length)
    throw Error('Usage: node tools/candidates/hybrid-read/viewer/build.mjs NEW_HTML_FILE [--published]');
  try {
    const html = option ? buildPublishedHtml(await (await import('./published-model.mjs')).readPublishedViewer()) : buildDemoHtml();
    writeFileSync(output, html, { flag: 'wx' });
  } catch {
    console.error('Preview build refused: output already exists or verified data unavailable');
    process.exitCode = 1;
  }
}
