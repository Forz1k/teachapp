import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {coachingStaffTarget,fetchPublicCoachingStaff,planCoach,planMediaNews,readCoachingStaff,readCoachingStaffVersion,readMediaWire,writeCoachingStaff} from '../js/public-media.js';
import {publicRosterRows,publicRosterMetricLeaders} from '../js/player-publication-client.js';

const context={period:'2026/27',competition:'synthetic-league',snapshot:'qa-1'};
const contestants=[
 {number:1,name:'A',stats:{points:8,aces:0,assists:1,blocks:-1},statsSnapshot:'qa-1'},
 {number:2,name:'B',stats:{points:8,aces:0,assists:2,blocks:10000},statsSnapshot:'qa-1'},
 {number:3,stats:{points:99},statsSnapshot:'qa-1'},{number:4,name:'D',stats:{blocks:'9',points:1.2}}
];
const parse=(players,scope=context,authoritative=true)=>publicRosterRows({authoritative,statsContext:scope,players});
const summary=rows=>({...publicRosterMetricLeaders(rows)});
test('Scoped metric leaders compare positive published values per metric and keep ties',()=>{
 const rows=parse(contestants);
 const leaders=summary(rows);
 assert.deepEqual(leaders,{points:8,assists:2});
 assert.equal(rows.filter(row=>row.stats?.points===leaders.points).length,2);
 assert.deepEqual(summary(rows.slice(0,1)),{points:8,assists:1});
 assert.deepEqual(summary(rows.slice(2)),{});
 assert.deepEqual(rows[2],{number:3});
});
test('Unscoped, untrusted or heterogeneous statistics stay visible but never receive leader marks',()=>{
 const legacy=publicRosterRows({authoritative:true,players:contestants});
 assert.equal(legacy[0].stats.points,8);
 assert.deepEqual(summary(legacy),{});
 for(const rows of [
  parse(contestants,context,false),
  parse(contestants,{...context,period:''}),
  parse([{...contestants[0],statsScope:'crafted',statsSnapshot:'different'},contestants[1]]),
  [...parse([contestants[0]]),...parse([contestants[1]],{...context,competition:'different'})],
 ])assert.deepEqual(summary(rows),{});
 assert.deepEqual(summary(parse([{...contestants[0],name:undefined},contestants[1]])),{points:8,assists:2});
 assert.deepEqual(summary(parse([{...contestants[0],stats:{aces:0,points:0}}])),{});
});

const id='coach_12345678-1234-1234-1234-123456789abc';
const publishedOn='2026-01-01',card={name:'Тестовый тренер',role:'Ведущий тренер',publishedOn};
const entry={publicId:id,...card,consentConfirmed:true};
const empty={schema:1,coaches:[]};
const base='https://demo-teachapp.firebaseio.com';
const target=coachingStaffTarget(base+'/publicTeams/u/s.json');
test('Coaches have a dedicated consent-gated node and never enter news or accept private fields',()=>{
 assert.equal(target,base+'/publicCoachingStaff/u/s.json');
 assert.throws(()=>planCoach(empty,id,card),/согласие/);
 assert.throws(()=>planCoach(empty,'invalid',null),/код/);
 assert.throws(()=>planCoach(empty,id,{...card,consentConfirmed:true,name:'Тест\nИмя'}),/однострочными/);
 assert.throws(()=>readCoachingStaff({schema:1,coaches:[{...entry,contact:'private'}]}),/структура/);
 assert.throws(()=>readCoachingStaff({schema:1,coaches:[entry,entry]}),/Повтор/);
 assert.deepEqual(readCoachingStaff({schema:1,coaches:{0:entry}}),{schema:1,coaches:[entry]});
 assert.throws(()=>readCoachingStaff({schema:1,coaches:{1:entry}}),/коллекция/);
 const initial={schema:1,news:[{type:'news',publicId:'n',title:'a',body:'b',date:publishedOn}]};
 const saved=planCoach(empty,id,{...card,consentConfirmed:true,contact:'not exportable'});
 assert.deepEqual(saved,{schema:1,coaches:[entry]});
 assert.deepEqual(planCoach(saved,id,null),empty);
 assert.deepEqual(readMediaWire(initial),initial);
 assert.deepEqual(planMediaNews(initial,initial.news[0]).next,initial);
 assert.throws(()=>readMediaWire(saved),/структура/);
});
test('Owner write requires CAS and a confirmed independent read; public output strips IDs and consent metadata',async()=>{
 let value=null,etag='"1"',forceDifferent=false,denied=false;
 const fetcher=async(url,opt)=>{
  const u=new URL(url);assert.equal(u.origin,base);assert.equal(u.pathname,'/publicCoachingStaff/u/s.json');
  assert.equal(opt.cache,'no-store');
  if(denied)return Response.json(null,{status:403});
  if(opt.method==='PUT'){
   assert.equal(u.searchParams.get('auth'),'synthetic-token');
   if(opt.headers['If-Match']!==etag)return Response.json(null,{status:412});
   value=forceDifferent?{schema:1}:JSON.parse(opt.body);etag='"2"';
   return Response.json(value);
  }
  if(opt.headers?.['X-Firebase-ETag']){
   assert.equal(u.searchParams.get('auth'),'synthetic-token');
   return Response.json(value,{headers:{ETag:etag}});
  }
  assert.equal(u.search,'');return Response.json(value);
 };
 assert.deepEqual(await fetchPublicCoachingStaff(target,fetcher),[]);
 const {etag:stamp}=await readCoachingStaffVersion(target,'synthetic-token',fetcher);
 const next=planCoach(empty,id,entry);
 await writeCoachingStaff(target,next,'synthetic-token',stamp,fetcher);
 assert.deepEqual(await fetchPublicCoachingStaff(target,fetcher),[{name:card.name,role:card.role}]);
 await assert.rejects(writeCoachingStaff(target,next,'synthetic-token',stamp,fetcher),e=>e.status===412);
 await writeCoachingStaff(target,empty,'synthetic-token',etag,fetcher);
 assert.deepEqual(await fetchPublicCoachingStaff(target,fetcher),[]);
 forceDifferent=true;
 await assert.rejects(writeCoachingStaff(target,next,'synthetic-token',etag,fetcher),e=>e.status===412);
 denied=true;
 await assert.rejects(fetchPublicCoachingStaff(target,fetcher),e=>e.status===403);
 await assert.rejects(fetchPublicCoachingStaff('https://elsewhere.test/publicCoachingStaff/u/s.json',fetcher),/Некорректный адрес/);
});
test('Firebase rule templates scope coaching writes identically to existing owner/freeze policy',()=>{
 for(const path of ['firebase-portal.rules.json','firebase-portal-v2.rules.json']){
  const {rules}=JSON.parse(readFileSync(new URL('../'+path,import.meta.url)));
  const staff=rules.publicCoachingStaff.$uid.$slug,media=rules.publicMedia.$uid.$slug;
  assert.equal(staff['.read'],media['.read']);assert.equal(staff['.write'],media['.write']);
  assert.equal(staff.$other['.validate'],'false');
  assert.equal(staff.coaches.$i.$other['.validate'],'false');
  assert.match(staff.coaches.$i['.validate'],/0-7/);
  assert.equal(staff.coaches.$i.consentConfirmed['.validate'],'newData.val() === true');
  assert.ok(!media.coaches);
 }
});

test('Actual primary viewer places staff above roster, then removes withdrawn cards without touching news',async()=>{
 const {JSDOM}=await import('jsdom');
 const html=readFileSync(new URL('../live/index.html',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://live.myteachapp.ru/',pretendToBeVisual:true});
 const w=dom.window,d=w.document,oldFetch=globalThis.fetch,oldNow=Date.now;
 const oldGlobals=Object.fromEntries(['document','window','location','EventSource'].map(k=>[k,globalThis[k]]));
 let stream,staffReads=0,withdrawn=false;
 Object.assign(globalThis,{document:d,window:w,location:w.location,EventSource:class {
  constructor(){this.listeners={};stream=this;}
  addEventListener(type,fn){this.listeners[type]=fn;}
  close(){}
 }});
 globalThis.fetch=async (url,options)=>{
  const u=new URL(url);
  assert.equal(options?.method??'GET','GET');
  if(u.pathname.startsWith('/publicCoachingStaff/')){
   assert.equal(u.search,'');staffReads++;
   return Response.json(withdrawn?{schema:1}:{schema:1,coaches:[entry]});
  }
  if(u.pathname.startsWith('/publicMedia/'))return Response.json({schema:1,news:[{type:'news',publicId:'example',title:'Тестовая новость',body:'Тест',date:publishedOn}]});
  if(u.pathname==='/api/player-publication/roster')return Response.json({authoritative:true,players:[{number:8}]});
  return Response.json(null,{status:404});
 };
 const until=async fn=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('staff render timeout');};
 try{
  await import('../js/public-view.js?staff-lifecycle-qa');
  stream.onopen();
  stream.listeners.put({type:'put',data:JSON.stringify({path:'/',data:{schema:1,team:'Гимназия №26',updatedAt:Date.now(),schedule:[],archive:[]}})});
  assert.equal(staffReads,0);
  d.querySelector('#portal-nav [data-tab=teams]').click();
  await until(()=>d.querySelector('.v26-coach-card'));
  const staff=d.querySelector('#volley-team-coaches'),roster=d.querySelector('#volley-published-roster');
  assert.match(staff.textContent,/Тестовый тренер/);
  assert.ok(staff.compareDocumentPosition(roster)&w.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.doesNotMatch(staff.outerHTML, new RegExp(id));
  withdrawn=true;Date.now=()=>oldNow()+11000;
  await until(()=>!d.querySelector('.v26-coach-card'));
  assert.ok(staffReads>=2);
  assert.match(d.querySelector('#volley-team-coaches').textContent,/ещё не опубликована|пока не опубликована/);
  d.querySelector('#portal-nav [data-tab=news]').click();
  await until(()=>d.querySelector('.media-news'));
  assert.match(d.querySelector('#portal').textContent,/Тестовая новость/);
  assert.doesNotMatch(d.querySelector('#portal').textContent,/Тестовый тренер/);
 }finally{
  w.dispatchEvent(new w.Event('pagehide'));w.close();
  Date.now=oldNow;globalThis.fetch=oldFetch;
  for(const [k,v] of Object.entries(oldGlobals))if(v===undefined)delete globalThis[k];else globalThis[k]=v;
 }
});

test('coach photo public projection validates webp envelope and drops broken or revoked portraits only',async()=>{
 const {sampleCoachPhoto}=await import('./coach-photo-fixture.mjs');
 const photo={consentConfirmed:true,webp:sampleCoachPhoto};
 const coach={publicId:id,name:'Test Coach',role:'Head Coach',publishedOn:'2026-12-01',consentConfirmed:true};
 const allow=planCoach(null,id,{...coach,photo});
 assert.equal(allow.coaches[0].photo.webp,sampleCoachPhoto);
 const get=payload=>fetchPublicCoachingStaff(target,async()=>Response.json(payload));
 assert.deepEqual(await get(allow),[{name:coach.name,role:coach.role,photoUrl:'data:image/webp;base64,'+sampleCoachPhoto}]);
 for(const bad of [{...photo,consentConfirmed:false},{...photo,webp:'https://example.invalid/'},{...photo,extra:true},{...photo,webp:sampleCoachPhoto.slice(0,-4)+'AAAA'}]){
  assert.throws(()=>planCoach(null,id,{...coach,photo:bad}));
  assert.deepEqual(await get({schema:1,coaches:[{...coach,photo:bad}]}),[{name:coach.name,role:coach.role}]);
 }
});
