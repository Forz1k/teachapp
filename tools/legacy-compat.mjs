/* Experimental isolated Chrome 81 build. Never deploy this directory.
 * The reviewed production packager remains the source of the asset allowlist. */
import {readFileSync,writeFileSync,mkdirSync,existsSync,realpathSync,statSync,rmSync} from 'node:fs';
import {resolve,dirname,relative,isAbsolute,sep,extname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {buildStaticRelease,staticReleaseFiles} from './build-static-release.mjs';
const root=realpathSync(resolve(dirname(fileURLToPath(import.meta.url)),'..'));
const marker='legacy-build.json';
const prelude='legacy-prelude.js';
const css='legacy-lite.css';
const check=(condition,message)=>{if(!condition)throw Error(message);};
const read=(dir,p)=>readFileSync(resolve(dir,p),'utf8');
const put=(dir,p,s)=>writeFileSync(resolve(dir,p),s);
const outside=(a,b)=>{const r=relative(a,b);return r==='..'||r.startsWith('..'+sep)||isAbsolute(r);};
const inventory={
 'logical assignment':/\?\?=|&&=|\|\|=/g,
 'at()':/\.at\s*\(/g,
 'Object.hasOwn':/\bObject\.hasOwn\s*\(/g,
 'structuredClone':/\bstructuredClone\s*\(/g,
 'randomUUID':/\.randomUUID\s*\(/g,
 'replaceChildren':/\.replaceChildren\s*\(/g,
 'replaceAll':/\.replaceAll\s*\(/g,
 'new array APIs':/\.(?:findLast|findLastIndex|toSorted|toReversed|toSpliced|with)\s*\(/g,
 'Promise.any / withResolvers':/\bPromise\.(?:any|withResolvers)\s*\(/g,
 'other JS API candidates':/\.(?:groupBy|isWellFormed|toWellFormed|fromAsync|matchAll)\s*\(/g,
 'Web Locks':/\b(?:navigator|nav)\??\.locks\b/g,
 'Web Crypto':/\b(?:crypto|subtle)\b/g,
 'Storage / IndexedDB':/\b(?:indexedDB|localStorage|sessionStorage|IDBTransaction)\b/g,
 'Worker / SW':/\b(?:Worker|SharedWorker|serviceWorker|importScripts)\b/g,
 'Network':/\b(?:fetch|WebSocket|EventSource|sendBeacon)\b/g,
 'Remote URLs / imports':/https?:\/\/|import\s*\(\s*[^'"\s]/g,
 'Performance / analytics':/\b(?:PerformanceObserver|visibility-state|web-vitals)\b/g,
 'Other browser APIs':/\b(?:ResizeObserver|IntersectionObserver|BroadcastChannel|AbortSignal|CompressionStream|DecompressionStream|OffscreenCanvas|createImageBitmap|showOpenFilePicker|showSaveFilePicker|FileSystemHandle|requestIdleCallback|scheduler|trustedTypes)\b/g,
 'Modern CSS candidates':/@(?:container|layer|scope)\b|:has\(|:is\(|:where\(|(?:color-mix|oklch|oklab|light-dark)\(|\b(?:dvh|svh|lvh|subgrid|backdrop-filter|aspect-ratio|inset-inline|gap)\b/g
};
export function inventoryFile(path,source){
 const result={};
 for(const [name,re] of Object.entries(inventory)){
  if((name==='Modern CSS candidates')!==path.endsWith('.css'))continue;
  const lines=source.split('\n'),hits=[];
  let count=0;
  for(let i=0;i<lines.length;i++){
   const n=[...lines[i].matchAll(re)].length;
   if(n){count+=n;if(hits.length<12)hits.push(i+1);}
  }
  if(count)result[name]={count,lines:hits};
 }
 return result;
}
export function patchHTML(path,s){
 const prefix=path.includes('/')?'../'.repeat(path.split('/').length-1):'./';
 check(/<\/head>/i.test(s),'Missing HTML head: '+path);
 // Synchronous script before any deferred module graph can execute.
 return s.replace(/<\/head>/i,'<link rel="stylesheet" href="'+prefix+css+'">\n<script src="'+prefix+prelude+'"></script>\n</head>');
}
export function patchWorker(path,s){
 if(path==='sw.js'){
  check(s.includes('const PRECACHE = ['),'Missing root precache contract');
  return "importScripts('./"+prelude+"');\n"+s.replace('const PRECACHE = [',"const PRECACHE = [\n  './"+prelude+"','./"+css+"',");
 }
 if(path==='fan-sw.js'){
  check(s.includes('const shellFiles=['),'Missing viewer precache contract');
  // importScripts is relative to the registered worker, not to this imported file.
  return "importScripts(self.location.pathname.endsWith('/live/fan-sw.js')?'../"+prelude+"':'./"+prelude+"');\n"+s.replace('const shellFiles=[',"const shellFiles=[\n '"+prelude+"','"+css+"',");
 }
 return s;
}
export const CSP="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob: data:; worker-src 'self'; child-src 'self'; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'none'";
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.ico':'image/x-icon'};
export function stageHandler(dir,port){
 const base=realpathSync(dir);
 check(JSON.parse(read(base,marker)).mode==='isolated-local-only','Not a Legacy candidate');
 return (req,res)=>{
  const headers={'Content-Security-Policy':CSP,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cache-Control':'no-cache','Cross-Origin-Resource-Policy':'same-origin'};
  const reply=(status,body,type='text/plain; charset=utf-8')=>{res.writeHead(status,{...headers,'Content-Type':type});res.end(req.method==='HEAD'?undefined:body);};
  if(!['GET','HEAD'].includes(req.method))return reply(405,'Read-only test stand');
  if(!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host))return reply(403,'Loopback only');
  try{
   const url=new URL(req.url,'http://localhost:'+port);
   const p=decodeURIComponent(url.pathname);
   if(p.includes('\\')||p.includes('\0')||p.split('/').some(x=>x.startsWith('.')))return reply(404,'Not found');
   const path=p.endsWith('/')?p+'index.html':p;
   if(path==='/'+marker||path==='/legacy-audit.json')return reply(404,'Not found');
   const target=realpathSync(resolve(base,'.'+path));
   if(!outside(root,target)&&outside(root,base))return reply(404,'Not found');
   if(outside(base,target)||!statSync(target).isFile()||!mime[extname(target)])return reply(404,'Not found');
   reply(200,readFileSync(target),mime[extname(target)]);
  }catch{return reply(404,'Not found');}
 };
}
async function build(output,prefix){
 check(output&&prefix,'Usage: build NEW_DIRECTORY_OUTSIDE_REPO TOOLCHAIN_DIRECTORY');
 const dest=resolve(output),parent=realpathSync(dirname(dest));
 check(outside(root,resolve(parent,dest.split(sep).pop()))&&!existsSync(dest),'Output must be a new directory outside the repository');
 const toolchain=realpathSync(resolve(prefix));
 const require=createRequire(resolve(toolchain,'package.json'));
 const esbuild=require('esbuild');
 check(esbuild.version==='0.25.12','Unexpected esbuild version');
 check(require('core-js/package.json').version==='3.45.1','Unexpected core-js version');
 const files=staticReleaseFiles(read(root,'sw.js'));
 const report={target:'chrome81',base:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),files:{},transpiled:0,limitations:['Heuristic API inventory, not a compatibility proof','No live cloud connections in this stand','No physical-device result']};
 buildStaticRelease(root,dest);
 try{
  for(const p of files){
   if(!/\.(?:js|css|html)$/.test(p))continue;
   const source=read(dest,p),hits=inventoryFile(p,source);
   if(Object.keys(hits).length)report.files[p]=hits;
   if(p.endsWith('.js')){
    const transformed=await esbuild.transform(patchWorker(p,source),{loader:'js',target:'chrome81',sourcefile:p,legalComments:'inline'});
    put(dest,p,transformed.code);report.transpiled++;
   }else if(p.endsWith('.html'))put(dest,p,patchHTML(p,source));
  }
  const poly=await esbuild.build({entryPoints:[resolve(root,'tools/legacy-prelude.js')],nodePaths:[resolve(toolchain,'node_modules')],bundle:true,format:'iife',platform:'browser',target:'chrome81',minify:true,write:false,legalComments:'inline'});
  check(poly.outputFiles.length===1,'Unexpected polyfill output');
  put(dest,prelude,poly.outputFiles[0].text);
  put(dest,css,read(root,'tools/legacy-lite.css'));
  put(dest,'legacy-audit.json',JSON.stringify(report,null,2));
  put(dest,marker,JSON.stringify({mode:'isolated-local-only',target:'chrome81',base:report.base}));
  console.log('Legacy candidate: '+report.transpiled+' scripts transpiled; '+Object.keys(report.files).length+' files with review candidates. Not deployed.');
 }catch(e){rmSync(dest,{recursive:true,force:true});throw e;}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const [cmd,dir,arg,...extra]=process.argv.slice(2);
  check(!extra.length,'Unexpected arguments');
  if(cmd==='build')await build(dir,arg);
  else if(cmd==='serve'){
   check(dir,'Usage: serve CANDIDATE_DIRECTORY [PORT]');
   const port=Number(arg||8181);
   check(Number.isInteger(port)&&port>=1024&&port<=65535,'Invalid port');
   const handler=stageHandler(dir,port);
   createServer(handler).listen(port,'127.0.0.1',()=>console.log('Closed Legacy stand: http://localhost:'+port+'/ (coach) and /live/ (viewer). Synthetic/local data only.'));
  }else throw Error('Usage: build DIRECTORY TOOLCHAIN | serve DIRECTORY [PORT]');
 }catch(e){console.error('Legacy candidate refused: '+e.message);process.exitCode=1;}
}
