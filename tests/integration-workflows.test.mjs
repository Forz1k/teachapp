import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('Exact-SHA evidence workflows run on integration pushes without production deployment',()=>{
 const names=['webkit','cloudflare','delta','firebase-archive','platform'];
 for(const name of names){const yaml=read('.github/workflows/'+name+'.yml');assert.match(yaml,/^on:\n  push:\n    branches:\n      - 'roadmap\/8\.0-integration'\n/m,name);assert.match(yaml,/^      - 'roadmap\/8\.0-final'$/m,name);assert.match(yaml,/^      - main$/m,name);assert.match(yaml,/^  pull_request:/m,name);}
 assert.match(read('.github/workflows/check.yml'),/^on: \[push, pull_request\]/m);
 const cloud=read('.github/workflows/cloudflare.yml');assert.match(cloud,/if: github\.ref == 'refs\/heads\/main' && github\.event_name == 'workflow_dispatch' && vars\.TEACHAPP_CLOUDFLARE_DEPLOY == 'true'/);
});
test('Published 6.0.2 is pinned for a real PWA upgrade check',()=>{
 const yaml=read('.github/workflows/webkit.yml'),sha='d4cb5bb3c4cae0658e7b2d4816679f367f8d4a19';
 assert.ok(yaml.includes('git fetch --no-tags --depth=1 origin '+sha));assert.ok(yaml.includes('git archive '+sha));assert.ok(yaml.includes('node tools/upgrade-smoke.mjs "$RUNNER_TEMP/teachapp-6.0.2"'));
 const script=read('tools/upgrade-smoke.mjs');
 for(const version of ['5.1.0','5.1.1','6.0.0','6.0.2','6.0.6','6.0.7','8.0.0-rc.9','8.0.0','8.1.0','9.0.1']){
  assert.ok(script.includes("'"+version+"'"),'Missing published baseline '+version);
 }
});

test('Stable 6.0.6 upgrade is pinned and includes live assist and rehearsal',()=>{const yaml=read('.github/workflows/webkit.yml'),sha='4d04398ee48d5f9ea359e50d5f43cd5dfb9b2d0c';assert.ok(yaml.includes('git fetch --no-tags --depth=1 origin '+sha));assert.ok(yaml.includes('node tools/upgrade-smoke.mjs "$RUNNER_TEMP/teachapp-6.0.6"'));assert.match(read('tools/upgrade-smoke.mjs'),/LIVE UPGRADE PASS/);});

test('Actual candidate upgrades run against the allowlisted static package and exercise rollback',()=>{const yaml=read('.github/workflows/webkit.yml');assert.ok(yaml.includes('node tools/release-package-integrity.mjs --verify'));assert.ok(yaml.includes('node tools/upgrade-smoke.mjs "$RUNNER_TEMP/teachapp-6.0.6" "$RUNNER_TEMP/teachapp-candidate"'));assert.match(read('tools/upgrade-smoke.mjs'),/PWA ROLLBACK PASS/);assert.match(read('.github/workflows/check.yml'),/name: teachapp-static-manifest/);});

test('Stable 6.0.7 is pinned for exact candidate upgrade and rollback',()=>{const yaml=read('.github/workflows/webkit.yml'),sha='1017f187a3cc8c26b46e4936f9c60773b4512783';assert.ok(yaml.includes('git fetch --no-tags --depth=1 origin '+sha));assert.ok(yaml.includes('git archive '+sha));assert.ok(yaml.includes('node tools/upgrade-smoke.mjs "$RUNNER_TEMP/teachapp-6.0.7" "$RUNNER_TEMP/teachapp-candidate"'));const script=read('tools/upgrade-smoke.mjs');assert.match(script,/6\.0\.7/);assert.match(script,/PWA ROLLBACK PASS/);});

test('Public RC9 upgrade and native rollback pinned to actual published main',()=>{const yaml=read('.github/workflows/webkit.yml'),sha='0df7c36e2593014fb0d28a9228999db11fbccb06';assert.ok(yaml.includes('git fetch --no-tags --depth=1 origin '+sha));assert.ok(yaml.includes('node tools/upgrade-smoke.mjs "$RUNNER_TEMP/teachapp-rc9"'));assert.match(read('tools/upgrade-smoke.mjs'),/8\.0\.0-rc\.9/);});

test('Published 8.0.0 is pinned for direct upgrade and rollback to 8.0.1',()=>{
 const yaml=read('.github/workflows/webkit.yml'),sha='143ea39ed8e590ea690bf3e24488a3b01cebf535';
 assert.ok(yaml.includes('git fetch --no-tags --depth=1 origin '+sha));assert.ok(yaml.includes('git archive '+sha));
 assert.ok(yaml.includes('node tools/upgrade-smoke.mjs "$RUNNER_TEMP/teachapp-8.0.0" "$RUNNER_TEMP/teachapp-candidate"'));
 assert.match(read('tools/upgrade-smoke.mjs'),/PWA ROLLBACK PASS/);
});

for(const [version,sha] of [
 ['8.1.0','d0dbb5ac5c029594a3461ede49c62c58e838eac8'],
 ['9.0.1','f1c01c7358eecab0a69e3b0c7befb0cff71f5f91']
]){
 test('Published '+version+' is pinned for direct update and native rollback',()=>{
  const yaml=read('.github/workflows/webkit.yml');
  assert.ok(yaml.includes('git fetch --no-tags --depth=1 origin '+sha));
  assert.ok(yaml.includes('git archive '+sha));
  assert.ok(yaml.includes('node tools/upgrade-smoke.mjs "$RUNNER_TEMP/teachapp-'+version+'" "$RUNNER_TEMP/teachapp-candidate"'));
  assert.match(read('tools/upgrade-smoke.mjs'),/PWA ROLLBACK PASS/);
 });
}
