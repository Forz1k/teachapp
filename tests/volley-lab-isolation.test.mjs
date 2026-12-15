import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {buildStaticRelease,staticReleaseFiles} from '../tools/build-static-release.mjs';
import {bootstrap} from '../tools/volley-lab/fixtures.mjs';

test('release shelf and both PWA lists contain no Volley26 lab fixture payloads',()=>{
 assert.match(bootstrap,/ТЕСТ · Зелёные/);
 assert.match(bootstrap,/Игрок А/);
 const work=mkdtempSync(join(tmpdir(),'volley-isolation-'));
 try{
  const staticRoot=join(work,'public');
  buildStaticRelease(process.cwd(),staticRoot);
  const manifest=staticReleaseFiles(readFileSync(join(staticRoot,'sw.js'),'utf8'));
  const published=manifest.filter(path=>/\.(?:js|html|json)$/.test(path));
  assert.ok(published.length>100);
  for(const path of published){
   assert.doesNotMatch(path,/volley-lab|(?:^|\/)(?:tools|tests|shots|artifacts)\//);
   const contents=readFileSync(join(staticRoot,path),'utf8');
   assert.doesNotMatch(contents,/ТЕСТ · Зелёные|Вымышленная публикация для проверки медиацентра|Игрок А['"]|Игрок Б['"]|__volley_lab\/mock|installRehearsal\(/,path);
  }
  for(const path of ['sw.js','fan-sw.js','live/fan-sw.js']){
   assert.doesNotMatch(readFileSync(join(staticRoot,path),'utf8'),/volley-lab|fixtures\.mjs|bootstrap\.mjs/);
  }
  assert.match(readFileSync('_config.yml','utf8'),/^  - tools$/m);
 }finally{rmSync(work,{force:true,recursive:true});}
});
