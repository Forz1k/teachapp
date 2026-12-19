/* Build the reviewable production static package, never publish it.
 * Positive allowlist from precache + sw.js. No server/tools/LAB/source repo. */
import {readFileSync,writeFileSync,mkdirSync,lstatSync,realpathSync,copyFileSync,existsSync,rmSync} from 'node:fs';
import {resolve,relative,dirname,sep,posix} from 'node:path';
import {pathToFileURL} from 'node:url';
import {v7Online,v7Style} from './volley-v7-assets.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
// Reviewed viewer resources: the shell works offline, while Arena WebGL is opt-in.
const spectatorShell=['css/public-spectator.css','js/public-spectator.js','icons/spectator-court.webp','icons/match-huddle.webp','icons/match-huddle-mobile.webp'];
export const broadcastMedia=Object.freeze(['icons/volley26-v5-arena.webp','icons/volley26-v5-arena-small.webp','icons/volley26-v5-ball.webp','icons/volley26-v5-kit.webp']);
const redrawPhotos=['home','matches'].map(section=>'icons/volley26-redesign-'+section+'.webp');
const retiredRedraw=['team','tournament','media','about'].map(section=>'icons/volley26-redesign-'+section+'.webp');
const redrawShared=['fonts/volley26-condensed-regular.woff2','fonts/volley26-condensed-italic.woff2','fonts/volley26-condensed-ofl.txt','icons/volley26-shortcut-calendar.svg','icons/volley26-shortcut-chart.svg','icons/volley26-shortcut-lens.svg'];
export const redesignMedia=Object.freeze([...redrawPhotos,...redrawShared,'icons/volley26-v4-trophy.svg','icons/volley26-v4-flag.svg']);
export const gatewayRedesignMedia=redesignMedia.map(p=>/^fonts\/volley26-condensed-.*\.woff2$/.test(p)?p.replace('fonts/','icons/'):p);
const arenaAdapter='js/public-arena-replay.js';
const arenaLazy=['css/public-arena-replay.css','js/arena.js','js/arena-model.js','js/arena-render.js'];
const allowed=p=>v7Online.includes(p)||broadcastMedia.includes(p)||gatewayRedesignMedia.includes(p)||redesignMedia.includes(p)||retiredRedraw.includes(p)||['fan-sw.js','live/fan-sw.js','fan-viewer.webmanifest','live/fan-viewer.webmanifest','index.html','live/index.html','live/obs.html','live/admin/index.html','manifest.webmanifest','sw.js','vendor/xlsx.full.min.js','icons/spectator-court.webp','icons/match-huddle.webp','icons/match-huddle-mobile.webp'].includes(p)||/^(?:js\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.js|css\/[a-z0-9_-]+\.css|icons\/[a-z0-9_-]+\.(?:png|svg))$/.test(p);
const required=['index.html','live/index.html','manifest.webmanifest','sw.js','js/app.js','js/public-view.js','vendor/xlsx.full.min.js'];
export function staticReleaseFiles(worker){
 const m=typeof worker==='string'&&worker.match(/const PRECACHE = \[([\s\S]*?)\];/);
 check(m,'Missing static precache');
 // Accept only the literal comma-separated single-quoted path grammar.
 const list=m[1].trim();
 check(/^'\.\/[^'\r\n]*'(?:\s*,\s*'\.\/[^'\r\n]*')*\s*,?$/.test(list),'Nonliteral or malformed precache');
 const paths=[...list.matchAll(/'([^']+)'/g)].map(x=>x[1].slice(2));
 check(new Set(paths).size===paths.length,'Duplicate precache entry');
 check(paths.includes('')&&paths.includes('index.html'),'Missing precache root');
 const online=worker.match(/const ONLINE_ONLY = \[([\s\S]*?)\];/);
 const extras=online?[...online[1].matchAll(/'\.\/([^'\r\n]+)'/g)].map(x=>x[1]):[];
 if(online){
  check(/^'\.\/[^'\r\n]*'(?:\s*,\s*'\.\/[^'\r\n]*')*\s*,?$/.test(online[1].trim()),'Nonliteral or malformed online-only list');
  const reviewed=['live/admin/index.html','css/public-admin.css','css/public-admin-tournaments.css','js/public-admin.js','js/public-admin-service.js','js/public-admin-tournaments.js','js/public-tournament-edit.js'];
  check(extras.length===reviewed.length&&reviewed.every(p=>extras.includes(p)),'Unexpected online-only release assets');
 }
 const spectator=spectatorShell.some(p=>paths.includes(p));
 check(!spectator||spectatorShell.every(p=>paths.includes(p)),'Incomplete spectator shell');
 check(arenaLazy.every(p=>!paths.includes(p)),'Arena payload must be lazy, not precached');
 const lazy=paths.includes(arenaAdapter)?arenaLazy:[];
 check(!lazy.length||spectator,'Missing spectator shell for Arena');
 const broadcast=paths.includes('css/public-volley26-broadcast-v5.css')?broadcastMedia:[];
 check(broadcastMedia.every(p=>!paths.includes(p)),'Broadcast art must not preload in the PWA shell');
 const v4=worker.includes('// Viewer art: volley26-v4-official');
 const gatewayFonts=worker.includes('// Viewer font delivery: gateway-icon-path');
 const redesign=paths.includes('css/public-volley26-redesign.css')?(v4?(gatewayFonts?gatewayRedesignMedia:redesignMedia):[...redrawPhotos,...retiredRedraw,...redrawShared]):[];
 check([...redesignMedia,...gatewayRedesignMedia,...retiredRedraw].every(p=>!paths.includes(p)),'Redesign art must not preload in the PWA shell');
 check(v7Online.every(p=>!paths.includes(p)),'V7 assets must stay lazy');
 const effects=paths.includes(v7Style)?v7Online:[];
 const result=['sw.js',...effects,...paths.filter(Boolean),...extras,...lazy,...broadcast,...redesign].sort();
 check(new Set(result).size===result.length&&result.every(allowed),'Forbidden static release path');
 check(required.every(p=>result.includes(p)),'Incomplete static release');
 return result;
}
function safeFile(root,p){
 let cursor=root;
 for(const part of p.split('/')){cursor=resolve(cursor,part);const st=lstatSync(cursor);check(!st.isSymbolicLink(),'Symlink in release path: '+p);}
 check(lstatSync(cursor).isFile()&&realpathSync(cursor)===cursor,'Nonregular static file: '+p);return cursor;
}
export function buildStaticRelease(root,output){
 root=realpathSync(root);output=resolve(output);
 check(output!==root&&!existsSync(output),'Release output must be a new directory');
 const worker=readFileSync(safeFile(root,'sw.js'),'utf8'),files=staticReleaseFiles(worker),set=new Set(files),sources=new Map(files.map(p=>[p,safeFile(root,p)]));
 // Static relative dependencies from production module graph must be present.
 const dependency=(file,value)=>{
  if(value.startsWith('#'))return;
  check(value.startsWith('./')||value.startsWith('../'),'Unsupported local reference in '+file);
  const clean=value.split(/[?#]/)[0],target=posix.normalize(posix.join(posix.dirname(file),clean));
  check(set.has(target),'Missing packaged dependency: '+file+' -> '+target);
 };
 for(const p of files){
  if(p.startsWith('js/')){
   const src=readFileSync(sources.get(p),'utf8');
   for(const match of src.matchAll(/(?:from\s*|import\s*\(\s*|import\s*)['"](\.[^'"]+)['"]/g))dependency(p,match[1]);
  }
  if(['index.html','live/index.html','live/obs.html','live/admin/index.html'].includes(p)){
   const src=readFileSync(sources.get(p),'utf8');
   for(const match of src.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/gi))dependency(p,match[1]);
  }
 }
 for(const file of ['manifest.webmanifest','fan-viewer.webmanifest','live/fan-viewer.webmanifest']){
  // Older rollback baselines do not have a dedicated viewer manifest.
  if(!sources.has(file))continue;
  const manifest=JSON.parse(readFileSync(sources.get(file),'utf8'));
  if(file==='manifest.webmanifest')dependency(file,manifest.start_url);
  else check(manifest.start_url==='./'&&manifest.scope==='./'&&manifest.id==='./','Viewer scope must be relative');
  for(const value of [...manifest.icons.map(i=>i.src),...(manifest.shortcuts??[]).map(s=>s.url)])dependency(file,value);
 }
 mkdirSync(output,{recursive:false});
 try{
  for(const p of files){const dest=resolve(output,p);mkdirSync(dirname(dest),{recursive:true});copyFileSync(sources.get(p),dest);}
  writeFileSync(resolve(output,'.nojekyll'),'',{flag:'wx'});
 }catch(e){rmSync(output,{recursive:true,force:true});throw e;}
 return {files:files.length+1,output};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const [output,...extra]=process.argv.slice(2);check(output&&!extra.length,'Usage: node tools/build-static-release.mjs NEW_OUTPUT_DIRECTORY');const result=buildStaticRelease(process.cwd(),output);console.log('STATIC RELEASE ARTIFACT PASS: '+result.files+' files, no LAB or server. Not deployed.');}
 catch(e){console.error('Static release refused: '+e.message);process.exitCode=1;}
}
