import {v7Online,v7Style} from './volley-v7-assets.mjs';
/* tools/validate.mjs — проверка целостности проекта перед публикацией:
   синтаксис модулей, наличие всех файлов из precache-списка, валидность манифеста. */

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import {resolve,dirname,relative} from 'node:path';
import { spawnSync } from 'node:child_process';
import {validateLabConfigs} from './lab-config-check.mjs';

let errors = 0;
const ok = (msg) => console.log('  ✓ ' + msg);
const bad = (msg) => { console.log('  ✗ ' + msg); errors += 1; };

/* 1. Манифест */
console.log('Манифест:');
try {
  const m = JSON.parse(readFileSync('manifest.webmanifest', 'utf8'));
  if (m.name && m.short_name && m.start_url && m.display === 'standalone') ok('обязательные поля на месте');
  else bad('не хватает обязательных полей');
  if (m.icons && m.icons.length >= 2) ok(`${m.icons.length} иконки`);
  else bad('мало иконок');
  for (const icon of m.icons) {
    if (existsSync(icon.src.replace('./', ''))) ok('файл ' + icon.src);
    else bad('нет файла ' + icon.src);
  }
} catch (e) {
  bad('manifest.webmanifest невалиден: ' + e.message);
}

/* 2. Precache-список service worker */
console.log('\nФайлы из precache (sw.js):');
const sw = readFileSync('sw.js', 'utf8');
const list = sw.match(/const PRECACHE = \[([\s\S]*?)\];/);
const listPaths=match=>new Set([...(match?.[1]??'').matchAll(/'\.\/([^']+)'/g)].map(entry=>entry[1]));
const precached=listPaths(list);
const onlineOnly=listPaths(sw.match(/const ONLINE_ONLY = \[([\s\S]*?)\];/));
// Deliberate fixed click-only release payload. Never accept arbitrary dynamic
// imports as exceptions to the normal offline dependency contract.
const arenaEntry='js/public-arena-replay.js';
const arenaLazy=['js/arena.js','js/arena-model.js','js/arena-render.js','css/public-arena-replay.css'];
if(precached.has(arenaEntry)){
  const fanList=readFileSync('fan-sw.js','utf8').match(/const shellFiles=\[([\s\S]*?)\];/);
  const fanPrecache=new Set([...(fanList?.[1]??'').matchAll(/'([^']+)'/g)].map(entry=>entry[1]));
  for (const asset of arenaLazy) {
    if (!existsSync(asset)) bad('Нет ленивого ресурса 3D-повтора: '+asset);
    if (precached.has(asset)||fanPrecache.has(asset)) bad('Ленивый ресурс 3D-повтора попал в precache: '+asset);
  }
  if (!fanPrecache.has(arenaEntry)) bad('Нет контроллера 3D-повтора в кеше зрителя: '+arenaEntry);
}

if(precached.has(v7Style)){
 const fanList=readFileSync('fan-sw.js','utf8').match(/const shellFiles=\[([\s\S]*?)\];/);
 const fanPrecache=new Set([...(fanList?.[1]??'').matchAll(/'([^']+)'/g)].map(entry=>entry[1]));
 for(const asset of v7Online){
  if(!existsSync(asset))bad('Нет ресурса V7: '+asset);
  if(precached.has(asset)||fanPrecache.has(asset))bad('Медиа или код V7 попали в precache: '+asset);
 }
 if(!fanPrecache.has(v7Style))bad('Нет листа стилей V7 у зрителя');
}

if (!list) {
  bad('не найден PRECACHE');
} else {
  const files = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  let missing = 0;
  for (const f of files) {
    const path = f === './' ? 'index.html' : f.replace('./', '');
    if (!existsSync(path)) { bad('нет файла ' + f); missing += 1; }
  }
  if (!missing) ok(`все ${files.length} файлов существуют`);
}

/* 3. Синтаксис JS */
console.log('\nСинтаксис модулей:');
const modules = [...['js','platform-dev','platform-candidate','delta-dev'].flatMap(dir=>readdirSync(dir,{recursive:true}).filter(p=>p.endsWith('.js')).map(p=>dir+'/'+p.replaceAll('\\','/'))),'sw.js','fan-sw.js','live/fan-sw.js'];
for (const m of modules) {
  const r = spawnSync(process.execPath, ['--check', m], { encoding: 'utf8' });
  if (r.status === 0) ok(m);
  else bad(m + ': ' + (r.stderr || '').split('\n')[0]);
}

/* 4. Импорты указывают на существующие файлы */
console.log('\nИмпорты:');
for (const m of modules) {
  const src = readFileSync(m, 'utf8');
  const imports = [...src.matchAll(/(from\s*|import\(\s*)['"](\.[^'"]+)['"]/g)];
  for (const [,syntax,imp] of imports) {
    const [pathname,query] = imp.split(/(?=[?#])/u,2);
    // Browser module URLs may use a fixed cache-busting query only from
    // explicitly online-only editor modules. A cached module must still
    // resolve every import by its exact query-free precache path.
    if(query&&(!onlineOnly.has(m)||precached.has(m)||!/^[?]editor=\d+\.\d+\.\d+-\d+$/u.test(imp.slice(pathname.length))))bad('Недопустимый параметр импорта '+imp+' для '+m);
    const target=relative(process.cwd(),resolve(dirname(m),pathname)).replaceAll('\\','/');
    if(!target||target.startsWith('../')||!existsSync(target))bad(`${m} → ${imp} не найден`);
    const deferredArenaEdge=m===arenaEntry&&syntax.startsWith('import(')&&!query&&target===arenaLazy[0];
    const deferredV7Edge=precached.has(v7Style)&&m==='js/public-view.js'&&syntax.startsWith('import(')&&!query&&target==='js/volley26-fx-v7/session.js';
    if(precached.has(m)&&!precached.has(target)&&!deferredArenaEdge&&!deferredV7Edge)bad('В кеше нет зависимости '+target+' для '+m);
    if(onlineOnly.has(m)&&!precached.has(target)&&!onlineOnly.has(target))bad('Нет зависимости редактора в пакете '+target+' для '+m);
  }
}
ok('проверка импортов завершена');

/* 5. Запрет внешних ресурсов в HTML/CSS */
console.log('\nВнешние ресурсы (должно быть 0):');
const html = readFileSync('index.html', 'utf8');
const css = ['css/app.css','css/design.css'].map(p=>readFileSync(p,'utf8')).join('\n');
const externals = [
  ...html.matchAll(/(?:src|href)="(https?:\/\/[^"]+)"/g),
  ...css.matchAll(/url\((https?:\/\/[^)]+)\)/g),
];
if (externals.length) {
  for (const e of externals) bad('внешний ресурс: ' + e[1]);
} else {
  ok('нет ссылок на CDN — офлайн не сломается');
}

/* 6. Ключевые размеры */
console.log('\nРазмер файлов:');
for (const f of ['vendor/xlsx.full.min.js', 'css/app.css', 'js/app.js', 'js/store.js', 'js/model.js']) {
  if (existsSync(f)) {
    const kb = Math.round(readFileSync(f).length / 1024);
    ok(`${f} — ${kb} КБ`);
  }
}

console.log('\nИзоляция тестовых конфигураций:');
try{for(const file of validateLabConfigs())ok(file);}catch(e){bad(e.message);}

console.log(`\n${errors ? '❌ Ошибок: ' + errors : '✅ Всё чисто'}`);
process.exitCode = errors ? 1 : 0;
