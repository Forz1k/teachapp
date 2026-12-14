import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readViewerSummary,writeViewerSummary,summaryLifetime,readViewerNotices,writeViewerNotices,noticeKind} from '../js/public-viewer-pwa.js';
import {fanNoticeEvents} from '../js/public-fan.js';
import {readPortal,primaryPortal} from '../js/public-portal.js';
import {teamCalendar} from '../js/public-archive.js';
import {candidateCalendar} from '../server/fan-calendar.mjs';

const now=Date.UTC(2026,11,3,14), source='https://synthetic-fan.firebaseio.com/publicTeams/synthetic/club.json';
const score=(ours,theirs)=>({ours,theirs});
const next={id:'fixture',opponent:'Команда; Поле, 3\r\nBEGIN:VEVENT',startAt:now+60*60000};
const raw={schema:1,team:'Гимназия №26',updatedAt:now,schedule:[next],match:{id:'m1',status:'live',startedAt:now-6000,opponent:'Тестовый соперник',set:1,score:score(20,19),setsWon:score(0,0),serve:'ours',notes:'secret',court:{},events:[{number:8,side:'ours',actor:'ours',kind:'kill',set:1,score:'20:19'}]}};
const storage=()=>{const map=new Map();return {setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k)??null,removeItem:k=>map.delete(k),map};};
test('offline projection keeps only team names, fixtures and summary scores; revoke or expire clears storage',()=>{
 const s=storage();writeViewerSummary(s,readPortal(raw),now);
 const summary=readViewerSummary(s,now);
 assert.equal(summary.data.match.score.ours,20);assert.equal(summary.data.schedule.length,1);
 assert.ok(!JSON.stringify(summary).match(/secret|notes|events|stats|logos|timeout|court/));
 assert.equal(readViewerSummary(s,now+summaryLifetime),null);
 assert.equal(s.map.size,0);
 writeViewerSummary(s,readPortal(raw),now);writeViewerSummary(s,null,now+1);
 assert.equal(readViewerSummary(s,now+1),null);
 assert.doesNotThrow(()=>writeViewerSummary(null,readPortal(raw)));
});
test('a replayed or older stream snapshot does not extend or roll back the cache',()=>{
 const s=storage(),original=readPortal(raw);
 writeViewerSummary(s,original,now);
 writeViewerSummary(s,original,now+1000);
 assert.equal(readViewerSummary(s,now+1000).savedAt,now);
 writeViewerSummary(s,readPortal({...raw,updatedAt:now-1,match:{...raw.match,score:score(1,0)}}),now+1000);
 assert.equal(readViewerSummary(s,now+1000).data.match.score.ours,20);
 writeViewerSummary(s,readPortal({...raw,updatedAt:now+1000,match:{...raw.match,score:score(21,19)}}),now+1000);
 assert.equal(readViewerSummary(s,now+1000).data.match.score.ours,21);
});
test('a set signal requires exactly one settled set and no reversal, and is separate from the final',()=>{
 const before=readPortal(raw),changed=(ours,theirs,status='break',updatedAt=now+1000)=>readPortal({...raw,updatedAt,match:{...raw.match,status,setsWon:score(ours,theirs)}});
 assert.deepEqual(fanNoticeEvents(before,changed(1,0),now+1000).map(x=>x.key),['set:m1:1']);
 assert.deepEqual(fanNoticeEvents(before,changed(1,0,'finished'),now+1000).map(x=>x.key),['result:m1','set:m1:1']);
 assert.deepEqual(fanNoticeEvents(before,changed(2,0),now+1000),[]);
 assert.deepEqual(fanNoticeEvents(changed(1,0),changed(0,2,'live',now+2000),now+2000),[]);
});
test('per-kind preferences are opt-in, migrate legacy selection, ignore unknown settings',()=>{
 const s=storage();assert.deepEqual(readViewerNotices(s),[]);
 s.setItem('teachapp:viewer-notices','on');assert.equal(readViewerNotices(s).length,5);
 writeViewerNotices(s,['result','weird','set','set']);assert.deepEqual(readViewerNotices(s),['set','result']);
 assert.equal(noticeKind({key:'removed:1:2'}),'schedule');assert.equal(noticeKind(null),undefined);
 assert.equal(noticeKind({key:'scheduled:1:2'}),'schedule');
 assert.equal(noticeKind({key:'news:public-id'}),'news');
 writeViewerNotices(s,['news','bogus']);assert.deepEqual(readViewerNotices(s),['news']);
 writeViewerNotices(s,[]);assert.deepEqual(readViewerNotices(s),[]);
});
test('calendar subscription uses stable scoped event identities, escaping, and no expired matches',()=>{
 const exportIcs=(items)=>teamCalendar('Гимназия №26',items,{source,now,reminderMinutes:30});
 const first=exportIcs([next,{...next,id:'old',startAt:now-1}]),later=exportIcs([{...next,startAt:next.startAt+60*60000}]);
 assert.equal(first.match(/^UID:.*$/m)[0],later.match(/^UID:.*$/m)[0]);
 assert.notEqual(first.match(/^DTSTART:.*$/m)[0],later.match(/^DTSTART:.*$/m)[0]);
 assert.equal(first.match(/^BEGIN:VEVENT$/gm).length,1);assert.match(first,/TRIGGER:-PT30M/);assert.match(first.replace(/\r\n /g,''),/\\;.*\\,.*\\nBEGIN:VEVENT/);
 assert.ok(first.split('\r\n').every(v=>Buffer.byteLength(v)<=75));
});
test('calendar route defaults to off, rejects primary Firebase, and reads only the configured candidate source',async()=>{
 const request=new Request('https://candidate.example/v1/calendar.ics');
 const env={FAN_NOTIFY_MODE:'candidate',FAN_CALENDAR_MODE:'candidate',FAN_NOTIFY_AUTOMATION:'candidate',FAN_NOTIFY_SOURCE_URL:source,EDGE_LIMIT:{limit:async()=>({success:true})}};
 const fetcher=async url=>{assert.equal(url,source);return Response.json(raw);};
 assert.equal((await candidateCalendar(request,{...env,FAN_CALENDAR_MODE:'off'},{fetcher,now})).status,404);
 assert.equal((await candidateCalendar(request,{...env,FAN_NOTIFY_SOURCE_URL:primaryPortal.origin+'/publicTeams/u/s.json'},{fetcher,now})).status,404);
 const response=await candidateCalendar(request,env,{fetcher,now});
 assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.match(await response.text(),/BEGIN:VEVENT/);
 assert.equal((await candidateCalendar(request,env,{fetcher:async()=>Response.json(null),now})).status,410);
});
test('both viewer manifests resolve to the separate shell and ship a team icon',()=>{
 for(const path of ['fan-viewer.webmanifest','live/fan-viewer.webmanifest']){
  const u=new URL(path,'https://example.test/teachapp/'),m=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(new URL(m.start_url,u).href,new URL(m.scope,u).href);assert.equal(m.display,'standalone');assert.ok(m.name.includes('26'));
  for(const icon of m.icons)assert.ok(readFileSync(new URL(icon.src,new URL(path,'file://'+process.cwd()+'/'))).length>1000);
 }
});
test('the custom host offers the Pages installation if its worker route is unavailable',async()=>{
 const {mountViewerInstall}=await import('../js/public-viewer-pwa.js');
 const status={textContent:'',append(node){this.child=node;}},button={};
 const elem={querySelector:s=>s==='button'?button:status};
 const win={location:new URL('https://live.myteachapp.ru/'),navigator:{serviceWorker:{register:async()=>{throw Error('missing route');}}},addEventListener(){}};
 mountViewerInstall(win,{querySelector:()=>elem,createElement:()=>({})});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(button.hidden,true);
 assert.equal(status.child.href,'https://forz1k.github.io/teachapp/live/');
});
test('nested viewer waits for install click under the teacher worker',async()=>{
 const {mountViewerInstall}=await import('../js/public-viewer-pwa.js');
 const status={textContent:'',append(){}},button={};
 const elem={querySelector:s=>s==='button'?button:status};
 const location=new URL('https://host.test/teachapp/live/'),parent=new URL('../',location);
 let registered=0;
 const serviceWorker={
  controller:{scriptURL:new URL('sw.js',parent).href},
  getRegistration:async()=>({scope:parent.href}),
  register:async(script,opts)=>{assert.equal(script,new URL('fan-sw.js',location).href);assert.equal(opts.scope,location.pathname);registered++;return {active:{}};},
 };
 const win={location,navigator:{serviceWorker,onLine:true,userAgent:'iPhone'},addEventListener(){}};
 mountViewerInstall(win,{querySelector:()=>elem,createElement:()=>({})});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(registered,0);
 win.navigator.onLine=false;await button.onclick();assert.equal(registered,0);assert.match(status.textContent,/Подключитесь/);
 win.navigator.onLine=true;await button.onclick();assert.equal(registered,1);assert.match(status.textContent,/На экран Домой/);
});

test('every static viewer module dependency is included in the offline shell',()=>{
 const root=new URL('../',import.meta.url),worker=readFileSync(new URL('fan-sw.js',root),'utf8');
 const shell=/const shellFiles=\[([\s\S]*?)\];/.exec(worker)?.[1];
 assert.ok(shell);
 const cached=new Set([...shell.matchAll(/['"]([^'"]+)['"]/g)].map(m=>new URL(m[1],root).href));
 const visited=new Set(),pending=[new URL('js/public-view.js',root)];
 while(pending.length){
  const module=pending.pop();
  if(visited.has(module.href))continue;
  visited.add(module.href);
  assert.ok(cached.has(module.href),'Offline shell is missing '+module.pathname);
  const source=readFileSync(module,'utf8');
  for(const [,dependency] of source.matchAll(/(?:\bfrom\s*|^\s*import\s*)['"](\.[^'"]+)['"]/gm))pending.push(new URL(dependency,module));
 }
 for(const teacherModule of ['js/db.js','js/model.js']){
  const href=new URL(teacherModule,root).href;
  assert.ok(!visited.has(href),'Teacher storage entered the public startup graph: '+teacherModule);
  assert.ok(!cached.has(href),'Teacher storage entered the viewer precache: '+teacherModule);
 }
});
