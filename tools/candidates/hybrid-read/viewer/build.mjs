import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { makeViewerModel } from './model.mjs';
import { fixture } from './fixture.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
// CSP hashes are calculated from the exact bytes placed in the inline elements.
const hash = body => "'sha256-" + createHash('sha256').update(body).digest('base64') + "'";
const embedded = model => JSON.stringify(model).replace(/[<>&\u2028\u2029]/g, c =>
  '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

export function buildDemoHtml() {
  const style = read('./style.css');
  const script = "'use strict';\nconst MODEL = " + embedded(makeViewerModel(fixture)) + ';\n' + read('./render.js');
  const policy = "default-src 'none'; script-src " + hash(script) + '; style-src ' + hash(style) +
    "; connect-src 'none'; base-uri 'none'; form-action 'none'";
  const replacements = { STYLE: style, SCRIPT: script, POLICY: policy };
  return read('./template.html').replace(/__(STYLE|SCRIPT|POLICY)__/g, (_, token) => replacements[token]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [output, ...extra] = process.argv.slice(2);
  if (!output || extra.length) throw Error('Usage: node tools/candidates/hybrid-read/viewer/build.mjs NEW_HTML_FILE');
  writeFileSync(output, buildDemoHtml(), { flag: 'wx' });
}
