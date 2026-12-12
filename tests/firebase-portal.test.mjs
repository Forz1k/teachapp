import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {firebaseSignIn,firebasePublisher} from '../js/firebase-portal.js';
import * as P from '../js/public-publisher.js';
import {localDay} from '../js/public-portal.js';
const origin='https://demo-default-rtdb.europe-west1.firebasedatabase.app',apiKey='public_api_key_demo';
const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json'}});
const calls=[];let server=null,revision=0;
const etag=()=>server===null?'null_etag':'rev-'+revision;
const fake=async (url,options={})=>{
 calls.push({url,method:options.method||'GET',body:options.body,headers:options.headers});
 if(url.includes('identitytoolkit.googleapis.com'))return json({localId:'owner1',idToken:'PRIVATE_TOKEN',refreshToken:'PRIVATE_REFRESH',expiresIn:'3600'});
 if(url.includes('securetoken.googleapis.com'))return json({user_id:'owner1',id_token:'NEW_PRIVATE',refresh_token:'NEW_REFRESH',expires_in:'3600'});
 if(['PUT','DELETE'].includes(options.method)){
  assert.ok(options.headers['If-Match'],'No unconditional write');
  if(options.headers['If-Match']!==etag())return json(server,412);
  server=options.method==='DELETE'?null:JSON.parse(options.body);
  if(server)server.updatedAt=Date.now();revision++;
  return json(server);
 }
 if(options.method==='PATCH')throw Error('PATCH is not conditional');
 if(options.headers?.['X-Firebase-ETag'])return new Response(JSON.stringify(server),{status:200,headers:{ETag:etag(),'Content-Type':'application/json'}});
 return json(server);
};
const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}throw Error('Не дождались синхронизации');};
test('REST: auth защищает запись, зрительское чтение не содержит токен, 204 допустим',async()=>{
 const s=await firebaseSignIn(apiKey,'trainer@example.org','privatePassword',fake),pub=firebasePublisher(origin,'demo',s,fake);
 const initial=await pub.readVersion(),written=await pub.write({schema:1,team:'Команда',updatedAt:1},initial.etag);assert.equal(typeof server.updatedAt,'number');const write=calls.findLast(x=>x.method==='PUT');assert.match(write.url,/auth=PRIVATE_TOKEN/);assert.equal(write.body.includes('PRIVATE_TOKEN'),false);assert.deepEqual(JSON.parse(write.body).updatedAt,{'.sv':'timestamp'});
 await pub.read();assert.equal(calls.at(-1).url.includes('auth='),false);const removed=await pub.remove(written.etag);assert.equal(server,null);s.close();await assert.rejects(()=>pub.write({},removed.etag),/Войдите/);
});
test('Публикация выключена до явного согласия; расписание, live, отмена, завершение и отзыв',async()=>{
 const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const id='team_portal_test',start=new Date('2026-11-24T12:00:00Z').getTime(),day=localDay(start);
 P.saveFixture(id,{id:'fixture1',opponent:'Гости',startAt:start});
 const before=calls.length;await P.connectPortal(id,{origin,apiKey,email:'trainer@example.org',password:'privatePassword',slug:'public_team',team:'Команда'},fake);
 assert.equal(calls.slice(before).some(x=>x.method==='PUT'),false);
 assert.equal(P.portalInfo(id).data.enabled,false);P.setPortalEnabled(id,true,'Команда');await wait(()=>server?.team==='Команда');
 const players=Array.from({length:6},(_,i)=>({id:'a'+i,number:i+1,name:'PRIVATE '+i}));
 let d={id:'match1',teamId:id,date:day,mode:'dual',teamName:'Команда',opponent:'Гости',competition:'',venue:'',startedAt:new Date(start).toISOString(),ourPlayers:players,awayPlayers:[],roster:players.map(p=>p.id),lineup:players.map(p=>p.id),awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',events:[]};
 assert.equal(P.syncPortalMatch(d),true);await wait(()=>server?.match?.id==='match_'+start);
 const {detailEvent}=await import('../js/match-protocol.js');d=detailEvent(d,{type:'rally',side:'ours',kind:'kill',player:'a2'});P.syncPortalMatch(d);await wait(()=>server?.match?.score?.ours===1);
 assert.equal(server.match.events[0].number,undefined);assert.equal(JSON.stringify(server).includes('PRIVATE'),false);
 P.setPortalSettings(id,{numbers:true});P.syncPortalMatch(d);await wait(()=>server?.match?.events?.[0]?.number===3);
 d=detailEvent(d,null);P.syncPortalMatch(d);await wait(()=>server?.match?.score?.ours===0);
 // The same page must never serialize credentials to storage.
 assert.equal([...map.values()].join('').includes('privatePassword'),false);assert.equal([...map.values()].join('').includes('PRIVATE_TOKEN'),false);assert.equal([...map.values()].join('').includes('PRIVATE_REFRESH'),false);
 assert.ok(P.portalLink(id,'https://example.com/teachapp/').includes('/teachapp/live/'));
 P.syncPortalMatch(d,{discard:true});await wait(()=>!server?.match);P.setPortalEnabled(id,false,'Команда');await wait(()=>server===null);P.disconnectPortal(id);
});
test('Правила закрывают корень и требуют разрешённого владельца',()=>{
 const {rules}=JSON.parse(readFileSync(new URL('../firebase-portal.rules.json',import.meta.url),'utf8'));
 const r=rules.publicTeams.$uid.$slug;assert.equal(rules['.read'],false);assert.equal(rules['.write'],false);assert.equal(r['.read'],true);assert.match(r['.write'],/auth.uid === \$uid/);assert.match(r['.write'],/publishers/);assert.equal(r.$other['.validate'],false);assert.equal(r.match.$other['.validate'],false);assert.equal(r.match.events.$i.$other['.validate'],false);
});

test('Ручная публикация результата: только счёт, обновление без дубля, расписание, отзыв',async()=>{
 const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const id='manual_team',m={id:'private-local-match',teamId:id,date:localDay(Date.now()),opponent:'Гости',sets:[{ours:25,theirs:17},{ours:25,theirs:19}],roster:['PRIVATE'],stats:{PRIVATE:{points:8}}};
 server=null;await assert.rejects(P.publishSavedResult(id,m),/опубликуйте/);
 await P.connectPortal(id,{origin,apiKey,email:'trainer@example.org',password:'privatePassword',slug:'manual',team:'Команда'},fake);
 P.setPortalEnabled(id,true,'Команда');await wait(()=>server?.team==='Команда');
 P.saveFixture(id,{id:'fixture2',opponent:m.opponent,startAt:Date.now()});await wait(()=>server?.schedule?.length===1);
 const result=await P.publishSavedResult(id,m,{fixtureId:'fixture2'});await wait(()=>server?.archive?.length===1&&!server?.schedule?.length);
 assert.deepEqual(result.setsWon,{ours:2,theirs:0});assert.equal(JSON.stringify(server).includes('private-local-match'),false);assert.equal(JSON.stringify(server).includes('PRIVATE'),false);
 await assert.rejects(P.publishSavedResult(id,{...m,teamId:'another'}),/другой команде/);
 P.disconnectPortal(id);const corrected=await P.publishSavedResult(id,{...m,sets:[{ours:25,theirs:18}]});assert.equal(P.portalInfo(id).dirty,true);assert.equal(server.archive[0].sets.length,2);await P.connectPortal(id,{origin,apiKey,email:'trainer@example.org',password:'privatePassword',slug:'manual',team:'Команда'},fake);assert.equal(corrected.id,result.id);await wait(()=>server?.archive?.[0]?.sets?.length===1);assert.equal(server.archive.length,1);
 P.unpublishResult(id,result.id);await wait(()=>!server?.archive?.length);assert.equal(m.sets.length,2);
 P.setPortalEnabled(id,false,'Команда');await wait(()=>server===null);P.disconnectPortal(id);
});

test('two publishers cannot overwrite newer score; resolution never writes automatically',async()=>{
 server=null;
 const a=await firebaseSignIn(apiKey,'trainer@example.org','password',fake);
 const b=await firebaseSignIn(apiKey,'trainer@example.org','password',fake);
 const p=firebasePublisher(origin,'same',a,fake),q=firebasePublisher(origin,'same',b,fake);
 const old=await p.readVersion();
 const first=await p.write({schema:1,team:'Первый',updatedAt:1},old.etag);
 await assert.rejects(q.write({schema:1,team:'Устаревший',updatedAt:1},old.etag),e=>e.status===412);
 assert.equal(server.team,'Первый');
 await assert.rejects(q.remove(old.etag),e=>e.status===412);
 const confirmed=await q.write({schema:1,team:'Первый',updatedAt:1},old.etag);
 assert.equal(confirmed.etag,first.etag);
 const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const id='cas-team';
 await P.connectPortal(id,{origin,apiKey,email:'trainer@example.org',password:'password',slug:'same',team:'Первый'},fake);
 P.setPortalEnabled(id,true,'Первый');await wait(()=>!P.portalInfo(id).dirty&&server?.team==='Первый');
 const current=await q.readVersion();await q.write({schema:1,team:'Второе устройство',updatedAt:1},current.etag);
 P.setPublicTeamName(id,'Старое устройство');await wait(()=>P.portalInfo(id).conflict);
 assert.equal(server.team,'Второе устройство');
 await P.acceptRemotePortal(id);assert.equal(P.portalInfo(id).data.team,'Второе устройство');assert.equal(P.portalInfo(id).conflict,false);assert.equal(P.portalInfo(id).data.settings.auto,false);
 P.disconnectPortal(id);a.close();b.close();
});

test('cooperative LIVE handoff pauses the first device, validates the published score and refuses stale preview',async()=>{
 server=null;const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const a='handoff-a',b='handoff-b',start=Date.parse('2026-11-25T12:00:00Z'),players=Array.from({length:6},(_,i)=>({id:'a'+i,number:i+1,name:'Synthetic '+i}));
 const base={id:'local-match',teamId:a,date:localDay(start),mode:'dual',teamName:'Команда',opponent:'Гости',competition:'',venue:'',startedAt:new Date(start).toISOString(),ourPlayers:players,awayPlayers:[],roster:players.map(x=>x.id),lineup:players.map(x=>x.id),awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',events:[]};
 const credentials={origin,apiKey,email:'trainer@example.org',password:'password',slug:'handoff',team:'Команда'};
 const {detailEvent}=await import('../js/match-protocol.js');const d=detailEvent(base,{type:'rally',side:'ours',kind:'point'});
 await P.connectPortal(a,credentials,fake);P.setPortalEnabled(a,true,'Команда');P.syncPortalMatch(d,{start:true});await wait(()=>server?.match?.score.ours===1&&!P.portalInfo(a).dirty);await new Promise(r=>setTimeout(r,20));
 P.pausePortalPublisher(a);assert.equal(P.portalInfo(a).data.publisherPaused,true);
 const count=calls.filter(x=>x.method==='PUT').length;P.heartbeatPortal(a,d.id);assert.equal(P.syncPortalMatch(detailEvent(d,{type:'rally',side:'ours',kind:'point'})),false);assert.throws(()=>P.setPublicTeamName(a,'Blocked'),/приостановлена/);
 await P.connectPortal(b,credentials,fake);assert.equal(P.portalInfo(b).data.publisherPaused,true);assert.equal(calls.filter(x=>x.method==='PUT').length,count);
 const db={...d,teamId:b};await assert.rejects(P.previewPortalHandoff(b,{...base,teamId:b}),/различаются/);
 let preview=await P.previewPortalHandoff(b,db);assert.equal(preview.score.ours,1);await assert.rejects(P.continuePortalHandoff(b,db,preview.etag),/Подтвердите/);
 const session=await firebaseSignIn(apiKey,'trainer@example.org','password',fake),external=firebasePublisher(origin,'handoff',session,fake);
 const v=await external.readVersion();await external.write({...v.data,team:'Новое название'},v.etag);
 await assert.rejects(P.continuePortalHandoff(b,db,preview.etag,{confirmed:true}),/изменилась/);
 preview=await P.previewPortalHandoff(b,db);const before=calls.filter(x=>x.method==='PUT').length;await P.continuePortalHandoff(b,db,preview.etag,{confirmed:true});assert.equal(calls.filter(x=>x.method==='PUT').length,before);
 assert.equal(P.portalInfo(b).data.publisherPaused,false);assert.equal(P.portalInfo(b).data.activeId,db.id);
 P.syncPortalMatch(detailEvent(db,{type:'rally',side:'ours',kind:'point'}));await wait(()=>server?.match?.score.ours===2&&!P.portalInfo(b).dirty);
 P.disconnectPortal(a);await P.connectPortal(a,credentials,fake);assert.equal(P.portalInfo(a).data.publisherPaused,true);P.heartbeatPortal(a,d.id);assert.equal(server.match.score.ours,2);P.disconnectPortal(a);P.disconnectPortal(b);session.close();
});

test('persistent pause marker prevents stale local publisher from sending after a pause in another tab',async()=>{server=null;const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};const id='cross-tab-pause';await P.connectPortal(id,{origin,apiKey,email:'trainer@example.org',password:'password',slug:'pause',team:'Команда'},fake);P.setPortalEnabled(id,true,'Команда');await wait(()=>server?.team==='Команда'&&!P.portalInfo(id).dirty);map.set('teachapp:portal-paused:'+id,'1');assert.equal(P.portalInfo(id).data.publisherPaused,true);assert.throws(()=>P.setPublicTeamName(id,'Blocked'),/приостановлена/);assert.equal(server.team,'Команда');P.disconnectPortal(id);});

test('Opt-in archive queue survives disconnection, never overwrites conflicts, and retries idempotently',async()=>{
 server=null;const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const id='archive-queue-test',credentials={origin,apiKey,email:'trainer@example.org',password:'password',slug:'queue',team:'Команда'},records=new Map();let archiveWrites=0;
 const fetcher=async(url,opt={})=>{
  if(url.includes('/archiveMigration/'))return json(null,401);
  if(!url.includes('/publicMatchArchive/'))return fake(url,opt);
  const u=new URL(url),k=u.pathname.split('/').at(-1).replace(/\.json$/,'');
  if(u.searchParams.has('equalTo'))return json(Object.fromEntries([...records].filter(([,r])=>r.id===JSON.parse(u.searchParams.get('equalTo')))));
  if(opt.method==='PUT'){if(opt.headers['If-Match']!==(records.has(k)?'present':'empty'))return json(null,412);archiveWrites++;records.set(k,JSON.parse(opt.body));return json(records.get(k));}
  return new Response(JSON.stringify(records.get(k)||null),{headers:{ETag:records.has(k)?'present':'empty'}});
 };
 await P.connectPortal(id,credentials,fetcher);P.setPortalEnabled(id,true,'Команда');await wait(()=>!P.portalInfo(id).dirty&&P.portalInfo(id).status.startsWith('Опубликовано'));
 const match={id:'private_id',teamId:id,date:'2025-11-01',opponent:'Гости',sets:[{ours:25,theirs:20}],privateNote:'secret'};
 await P.publishSavedResult(id,match);await wait(()=>!P.portalInfo(id).dirty&&P.portalInfo(id).status.startsWith('Опубликовано'));assert.equal(P.portalInfo(id).data.archivePending.length,0);
 P.setPortalSettings(id,{permanent:true});await wait(()=>!P.portalInfo(id).dirty&&P.portalInfo(id).status.startsWith('Опубликовано'));
 P.disconnectPortal(id);const result=await P.publishSavedResult(id,match);assert.equal(P.portalInfo(id).data.archivePending.length,1);assert.equal([...map.values()].join('').includes('privateNote'),false);
 await P.connectPortal(id,credentials,fetcher);await wait(()=>!P.portalInfo(id).dirty&&P.portalInfo(id).status.startsWith('Опубликовано'));
 const cancelled=await P.sendPendingArchive(id,{confirm:()=>false,fetcher});assert.equal(cancelled.cancelled,true);assert.equal(archiveWrites,0);
 const key=String(result.startedAt).padStart(16,'0')+'_'+result.id;records.set(key,{...result,opponent:'Other'});
 const conflict=await P.sendPendingArchive(id,{confirm:()=>true,fetcher});assert.equal(conflict.conflicts,1);assert.equal(archiveWrites,0);assert.equal(P.portalInfo(id).data.archivePending.length,1);
 records.delete(key);const sent=await P.sendPendingArchive(id,{confirm:()=>true,fetcher});assert.equal(sent.copied,1);assert.equal(archiveWrites,1);assert.equal(P.portalInfo(id).data.archivePending.length,0);
 await P.publishSavedResult(id,match);await wait(()=>!P.portalInfo(id).dirty&&P.portalInfo(id).status.startsWith('Опубликовано'));const retry=await P.sendPendingArchive(id,{confirm:()=>true,fetcher});assert.equal(retry.existing,1);assert.equal(archiveWrites,1);
 P.disconnectPortal(id);
});

test('all archive mutations share one in-tab lock, cancellation and failure release it',async()=>{
 const P=await import('../js/public-publisher.js'),previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),data=new Map();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),key:i=>[...data.keys()][i],get length(){return data.size;}}});
 const id='archive-mutex-58',row={id:'result_mutex',opponent:'Synthetic',startedAt:1700000000000,setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:21}]};
 const origin='https://demo.firebaseio.com',parent={schema:1,team:'Synthetic',updatedAt:1,schedule:[],archive:[]};
 let publicData=parent,etag='"parent"',ready;
 const fetcher=async(url,opt={})=>{
  if(url.includes('identitytoolkit'))return new Response(JSON.stringify({localId:'owner',idToken:'token',refreshToken:'refresh',expiresIn:3600}));
  if(url.includes('/publicTeams/')){
   if(opt.method==='PUT'){publicData={...JSON.parse(opt.body),updatedAt:1};}
   return new Response(JSON.stringify(publicData),{headers:{ETag:etag}});
  }
  if(url.includes('orderBy='))return new Response('null');
  return new Response('null',{headers:{ETag:'"empty"'}});
 };
 data.set('teachapp:public-portal:'+id,JSON.stringify({origin,owner:'owner',slug:'slug',team:'Synthetic',enabled:true,confirmedEtag:etag}));
 try{
  await P.connectPortal(id,{origin,apiKey:'synthetic-key',email:'synthetic@example.test',password:'x',team:'Synthetic'},fetcher);
  for(let i=0;i<20&&P.portalInfo(id).dirty;i++)await new Promise(r=>setTimeout(r,5));
  // Allow the parent CAS loop to finish before starting archive operations.
  await new Promise(r=>setTimeout(r,20));
  const started=new Promise(r=>ready=r);let cancel;
  const pending=P.publishExtendedResult(id,row,{fetcher,confirm:()=>{ready();return new Promise(r=>cancel=r);}});
  await started;assert.equal(P.portalInfo(id).archiveSending,true);
  await assert.rejects(P.removeExtendedResult(id,row,{fetcher}),/операцию архива/);
  await assert.rejects(P.migrateExtendedArchive(id,{fetcher}),/операцию архива/);
  await assert.rejects(P.sendPendingArchive(id,{fetcher}),/операцию архива/);
  cancel(false);assert.equal(await pending,false);assert.equal(P.portalInfo(id).archiveSending,false);
  await assert.rejects(P.publishExtendedResult(id,row,{fetcher,confirm:()=>{throw Error('cancelled-error');}}),/cancelled-error/);
  assert.equal(P.portalInfo(id).archiveSending,false);
  assert.equal(await P.publishExtendedResult(id,row,{fetcher,confirm:()=>false}),false);
 }finally{P.disconnectPortal(id);if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;}
});

test('LIVE retries a lost acknowledged PUT without conflict or extra point, then respects pause',async()=>{
 server=null;const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const id='lost-live-ack',start=new Date('2026-11-27T12:00:00Z').getTime(),players=Array.from({length:6},(_,i)=>({id:'a'+i,number:i+1,name:'Player '+i}));
 let lose=false;const flaky=async(url,opts={})=>{const response=await fake(url,opts);if(lose&&opts.method==='PUT'){lose=false;throw Error('connection dropped after commit');}return response;};
 try{
  await P.connectPortal(id,{origin,apiKey,email:'trainer@example.org',password:'password',slug:'lost',team:'Команда'},flaky);P.setPortalEnabled(id,true,'Команда');await wait(()=>server?.team==='Команда'&&!P.portalInfo(id).dirty&&!P.portalInfo(id).data.pendingWrite);
  let d={id:'live-loss',teamId:id,date:localDay(start),mode:'dual',teamName:'Команда',opponent:'Гости',competition:'',venue:'',startedAt:new Date(start).toISOString(),ourPlayers:players,awayPlayers:[],roster:players.map(p=>p.id),lineup:players.map(p=>p.id),awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',events:[]};
  P.syncPortalMatch(d,{start:true});await wait(()=>server?.match?.score.ours===0&&!P.portalInfo(id).data.pendingWrite);
  const {detailEvent}=await import('../js/match-protocol.js');d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});lose=true;P.syncPortalMatch(d);
  await wait(()=>server?.match?.score.ours===1&&P.portalInfo(id).dirty&&P.portalInfo(id).data.pendingWrite);
  assert.equal(P.heartbeatPortal(id,d.id),true);
  await wait(()=>!P.portalInfo(id).dirty&&!P.portalInfo(id).data.pendingWrite);
  assert.equal(server.match.score.ours,1);assert.equal(server.match.events.length,1);assert.equal(P.portalInfo(id).conflict,false);
  P.pausePortalPublisher(id);const n=calls.length;assert.equal(P.heartbeatPortal(id,d.id),false);assert.equal(calls.length,n);
 }finally{P.disconnectPortal(id);}
});

test('read-only inspection, pending retry and generation fence do not let an old tab resume',async()=>{
 server=null;const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const id='broadcast-fence',start=Date.parse('2026-11-27T12:00:00Z'),players=Array.from({length:6},(_,i)=>({id:'p'+i,number:i+1,name:'Synthetic '+i}));
 const d={id:'match-fence',teamId:id,date:localDay(start),mode:'dual',teamName:'Команда',opponent:'Гости',competition:'',venue:'',startedAt:new Date(start).toISOString(),ourPlayers:players,awayPlayers:[],roster:players.map(x=>x.id),lineup:players.map(x=>x.id),awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',events:[]};
 const credentials={origin,apiKey,email:'trainer@example.org',password:'password',slug:'fence',team:'Команда'};
 try{
  await P.connectPortal(id,credentials,fake);P.setPortalEnabled(id,true,'Команда');P.syncPortalMatch(d,{start:true});await wait(()=>server?.match?.id==='match_'+start&&!P.portalInfo(id).running&&!P.portalInfo(id).dirty);
  const n=calls.filter(c=>c.method==='PUT').length,checked=await P.inspectPortal(id,d);assert.equal(checked.matches,true);assert.equal(checked.contentEqual,true);assert.equal(typeof checked.updatedAt,'number');assert.equal(P.retryPortal(id),false);assert.equal(calls.filter(c=>c.method==='PUT').length,n);
  assert.equal(P.syncPortalMatch({...d,teamId:'test-rehearsal'},{start:true}),false);
  // A newer tab completed pause/resume; old tab never observed the transient pause.
  map.set('teachapp:portal-fence:'+id,'new-generation');map.set('teachapp:portal-paused:'+id,'0');
  assert.equal(P.portalInfo(id).data.publisherPaused,true);assert.equal(P.heartbeatPortal(id,d.id),false);assert.throws(()=>P.retryPortal(id),/приостановлена/);assert.equal(calls.filter(c=>c.method==='PUT').length,n);
  const preview=await P.previewPortalHandoff(id,d);await P.continuePortalHandoff(id,d,preview.etag,{confirmed:true});assert.equal(P.portalInfo(id).data.publisherPaused,false);assert.notEqual(map.get('teachapp:portal-fence:'+id),'new-generation');
 }finally{P.disconnectPortal(id);}
});

test('LIVE 8.3 refreshes an expired token once with identical CAS and never retries a forbidden write',async()=>{
 const attempts=[],doc={schema:1,team:'Команда',updatedAt:1};let current=null,forbidden=false;
 const session={uid:'owner1',async getToken(force=false){return force?'fresh-token':'old-token';}};
 const fetcher=async(url,opts={})=>{
  if(opts.method==='PUT'){
   attempts.push({url,headers:opts.headers,body:opts.body});
   if(forbidden)return json(null,403);
   if(url.includes('old-token'))return json(null,401);
   current={...JSON.parse(opts.body),updatedAt:1};return json(current);
  }
  return new Response(JSON.stringify(current),{headers:{ETag:'revision1'}});
 };
 const pub=firebasePublisher(origin,'demo',session,fetcher);
 await pub.write(doc,'old-revision');assert.equal(attempts.length,2);
 assert.match(attempts[0].url,/old-token/);assert.match(attempts[1].url,/fresh-token/);
 assert.deepEqual(attempts[0].headers,attempts[1].headers);assert.equal(attempts[0].body,attempts[1].body);
 forbidden=true;await assert.rejects(pub.write(doc,'revision1'),e=>e.status===403);assert.equal(attempts.length,3);
});

test('LIVE 8.3 final result queued offline survives editor closure and foreground recovery without duplicate archive rows',async t=>{
 server=null;const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const old=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 const net={onLine:true};Object.defineProperty(globalThis,'navigator',{configurable:true,value:net});
 t.after(()=>{if(old)Object.defineProperty(globalThis,'navigator',old);else delete globalThis.navigator;});
 const id='live83-final-queue',start=Date.now(),players=Array.from({length:6},(_,i)=>({id:'a'+i,number:i+1,name:'Synthetic '+i}));
 let d={id:'final-queue-match',teamId:id,date:localDay(start),mode:'dual',teamName:'Команда',opponent:'Гости',competition:'',venue:'',startedAt:new Date(start).toISOString(),ourPlayers:players,awayPlayers:[],roster:players.map(p=>p.id),lineup:players.map(p=>p.id),awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',events:[],revision:0};
 await P.connectPortal(id,{origin,apiKey,email:'trainer@example.org',password:'password',slug:'finalqueue',team:'Команда'},fake);
 P.setPortalEnabled(id,true,'Команда');await wait(()=>server?.team==='Команда'&&!P.portalInfo(id).running);
 P.saveFixture(id,{id:'final-fixture',opponent:d.opponent,startAt:start});await wait(()=>server?.schedule?.length===1&&!P.portalInfo(id).running);
 assert.equal(P.syncPortalMatch(d,{start:true}),true);await wait(()=>server?.match?.status==='live'&&!P.portalInfo(id).running);
 const before=calls.filter(x=>x.method==='PUT').length;
 net.onLine=false;
 const {detailEvent,replayDetailed}=await import('../js/match-protocol.js');
 for(let i=0;i<15;i++)d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});
 d=detailEvent(d,{type:'next',lineup:d.lineup,awayLineup:[],serve:'ours'});
 for(let i=0;i<15;i++)d=detailEvent(d,{type:'rally',side:'ours',kind:'point'});
 assert.equal(replayDetailed(d).finished,true);
 P.syncPortalMatch(d,{finish:true});assert.equal(P.portalInfo(id).data.activeId,null);
 assert.equal(P.portalInfo(id).data.queued,true);assert.equal(JSON.parse(map.get('teachapp:public-portal:'+id)).queued,true);
 assert.equal(calls.filter(x=>x.method==='PUT').length,before);assert.equal(server.match.status,'live');
 assert.deepEqual(await P.recoverQueuedPortals([id]),[]);
 net.onLine=true;
 assert.deepEqual(await P.recoverQueuedPortals([id,id]),[id]);
 await wait(()=>server?.match?.status==='finished'&&!P.portalInfo(id).running);
 assert.equal(server.archive.length,1);assert.equal(server.schedule.length,0);assert.equal(P.portalInfo(id).data.queued,false);
 assert.equal(JSON.parse(map.get('teachapp:public-portal:'+id)).queued,false);
 assert.deepEqual(await P.recoverQueuedPortals([id]),[]);assert.equal(calls.filter(x=>x.method==='PUT').length,before+1);
 await P.disconnectPortal(id);
});

test('preparation gates initial score and becomes LIVE in a single verified owner write',async()=>{
 const {PREMATCH_CANDIDATE,readPortal,portalState}=await import('../js/public-portal.js');
 const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const id='prematch-cas',opponent='Соперник',start=Date.now(),day=localDay(start);
 const fixtures=[{id:'precise',opponent,startAt:start},{id:'duplicate',opponent,startAt:start+10000}];
 const phase={state:'toss',opponent,scheduledId:'precise',expiresAt:start+120000},cap={capability:PREMATCH_CANDIDATE};
 const identity={opponent,scheduledId:'precise'};
 server=null;
 try{
  for(const f of fixtures)P.saveFixture(id,f);
  await P.connectPortal(id,{origin,apiKey,email:'demo@example.org',password:'synthetic',slug:'prematch',team:'Наши'},fake);
  P.setPortalEnabled(id,true,'Наши');await wait(()=>!P.portalInfo(id).running&&server?.team==='Наши');
  assert.equal(P.setPortalPreMatch(id,phase),false,'legacy mode does not write');
  assert.equal(P.setPortalPreMatch(id,phase,cap),true);
  await wait(()=>!P.portalInfo(id).running&&server?.preMatch?.state==='toss');
  assert.equal(portalState(readPortal(server)).mode,'toss');assert.equal(server.match,undefined);
  assert.throws(()=>P.setPortalPreMatch(id,{...phase,lineup:['private']},cap),/этап/);
  assert.equal(P.clearPortalPreMatch(id,{...identity,scheduledId:'duplicate'},cap),false);
  assert.equal(P.setPortalPreMatch(id,{...phase,state:'ready'},cap),true);
  await wait(()=>!P.portalInfo(id).running&&server?.preMatch?.state==='ready');
  assert.equal(P.setPortalPreMatch(id,phase,cap),false,'no rollback to toss through reopening');
  const players=Array.from({length:6},(_,i)=>({id:'p'+i,number:i,name:'PRIVATE '+i}));
  const d={id:'match-test',teamId:id,date:day,mode:'dual',teamName:'Наши',opponent,competition:'',venue:'',startedAt:new Date(start).toISOString(),ourPlayers:players,awayPlayers:[],roster:players.map(p=>p.id),lineup:players.map(p=>p.id),awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',events:[]};
  const puts=()=>calls.filter(x=>x.method==='PUT').length;
  const before=puts();assert.equal(P.syncPortalMatch(d,{preMatch:identity}),false);
  assert.throws(()=>P.syncPortalMatch(d,{start:true,preMatch:{...identity,scheduledId:'duplicate'}}),/другой матч/);
  assert.equal(puts(),before);
  assert.equal(P.syncPortalMatch(d,{start:true,preMatch:identity}),true);
  await wait(()=>!P.portalInfo(id).running&&server?.match?.status==='live');
  assert.equal(puts(),before+1);
  assert.equal(server.preMatch,undefined);assert.equal(server.match.scheduledId,'precise');
  assert.equal(P.setPortalPreMatch(id,phase,cap),false,'running match is not replaced');
 }finally{P.disconnectPortal(id);}
});

test('older rules decline the gated optional stage without breaking live publication',async()=>{
 const {PREMATCH_CANDIDATE}=await import('../js/public-portal.js');
 const id='prematch-legacy',start=Date.now(),opponent='Гости',map=new Map(),reject=[];
 globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const legacy=(url,options={})=>{
  if(options.method==='PUT'&&JSON.parse(options.body)?.preMatch){
   reject.push(options.headers['If-Match']);return json({error:'Permission denied'},401);
  }
  return fake(url,options);
 };
 server=null;
 try{
  await P.connectPortal(id,{origin,apiKey,email:'demo@example.org',password:'synthetic',slug:'legacy',team:'Наши'},legacy);
  P.setPortalEnabled(id,true,'Наши');await wait(()=>!P.portalInfo(id).running&&server?.team==='Наши');
  const before=etag();
  assert.equal(P.setPortalPreMatch(id,{state:'toss',opponent,expiresAt:start+120000},{capability:PREMATCH_CANDIDATE}),true);
  await wait(()=>!P.portalInfo(id).running);
  assert.ok(reject.length>0&&reject.every(x=>x===before));
  assert.equal(P.portalInfo(id).accessDenied,false);
  assert.equal(P.portalInfo(id).data.preMatch,null);
  assert.equal(server.preMatch,undefined);
  assert.match(P.portalInfo(id).status,/не опубликован/);
  const players=Array.from({length:6},(_,i)=>({id:'s'+i,number:i,name:'Test '+i}));
  const d={id:'legacy-start',teamId:id,date:localDay(start),mode:'dual',teamName:'Наши',opponent,competition:'',venue:'',startedAt:new Date(start).toISOString(),ourPlayers:players,awayPlayers:[],roster:players.map(p=>p.id),lineup:players.map(p=>p.id),awayLineup:[],libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',events:[]};
  assert.equal(P.syncPortalMatch(d,{start:true,preMatch:{opponent}}),true);
  await wait(()=>!P.portalInfo(id).running&&server?.match?.status==='live');
  assert.equal(server.preMatch,undefined);
 }finally{P.disconnectPortal(id);}
});

test('draft announcement requires explicit consent, persists offline, and replays one public fixture',async()=>{
 const id='setup_announcement_team',fixture={id:'setup_'+'1'.repeat(32),opponent:'  Синтетическая команда  ',startAt:Date.now()+3600000,privateNotes:'NEVER_SENT',roster:['PRIVATE_PLAYER']};
 const map=new Map();globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');let online=true;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{get onLine(){return online;}}});
 server=null;
 try{
  await P.connectPortal(id,{origin,apiKey,email:'trainer@example.org',password:'privatePassword',slug:'announcement-fixture',team:'Команда'},fake);
  assert.equal(P.queueSetupAnnouncement(id,fixture,{consent:true}).state,'blocked');
  P.setPortalEnabled(id,true,'Команда');await wait(()=>server?.team==='Команда'&&!P.portalInfo(id).running);
  assert.equal(P.queueSetupAnnouncement(id,fixture).state,'disabled');
  assert.equal(P.queueSetupAnnouncement(id,{...fixture,opponent:''},{consent:true}).state,'invalid');
  assert.equal(P.queueSetupAnnouncement(id,{...fixture,startAt:Date.now()-1},{consent:true}).state,'invalid');
  const writes=()=>calls.filter(x=>x.method==='PUT').length;const before=writes();
  online=false;
  assert.equal(P.queueSetupAnnouncement(id,fixture,{consent:true}).state,'queued');
  assert.equal(P.queueSetupAnnouncement(id,fixture,{consent:true}).state,'existing');
  assert.equal(P.queueSetupAnnouncement(id,{...fixture,id:'setup_'+'2'.repeat(32),opponent:'синтетическая команда'},{consent:true}).state,'duplicate');
  assert.equal(P.queueSetupAnnouncement(id,{...fixture,startAt:fixture.startAt+60_000},{consent:true}).state,'changed');
  assert.equal(writes(),before);
  const local=JSON.parse(map.get('teachapp:public-portal:'+id));
  assert.equal(local.queued,true);assert.equal(local.schedule.length,1);
  online=true;assert.deepEqual(await P.recoverQueuedPortals([id],{fetcher:fake}),[id]);
  await wait(()=>server?.schedule?.length===1&&!P.portalInfo(id).running);
  assert.deepEqual(server.schedule,[{id:fixture.id,opponent:'Синтетическая команда',startAt:fixture.startAt}]);
  assert.equal(server.match,undefined);
  assert.equal(writes(),before+1);
  assert.deepEqual(await P.recoverQueuedPortals([id],{fetcher:fake}),[]);
  assert.equal(P.queueSetupAnnouncement(id,fixture,{consent:true}).state,'existing');
  assert.equal(writes(),before+1);
  P.setPortalEnabled(id,false,'Команда');await wait(()=>server===null);
 }finally{
  await P.disconnectPortal(id);
  if(oldNavigator)Object.defineProperty(globalThis,'navigator',oldNavigator);else delete globalThis.navigator;
 }
});

test('Основной сайт: редактор появляется после проверки своего гранта, расписание импортируется без записи',async()=>{
 const {primaryPortal,siteEditorLink,buildPortal}=await import('../js/public-portal.js');
 assert.equal(siteEditorLink(primaryPortal),'https://live.myteachapp.ru/admin/');
 for(const patch of [{slug:'other'},{owner:'other'},{origin:'https://demo.firebaseio.com'},{origin:'not-url'}])
  assert.equal(siteEditorLink({...primaryPortal,...patch}),null);
 const id='site-editor-publisher',map=new Map(),sd=Date.now()+86400000;
 const row={id:'fixture',opponent:'Команда',startAt:sd};
 const base=buildPortal('Наши',[row],null,[],Date.now());
 globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 map.set('teachapp:public-portal:'+id,JSON.stringify({...primaryPortal,team:'Наши',schedule:[row],enabled:true,confirmedEtag:'start'}));
 let current=base,tag='start',grant=false,grantRead=null;const methods=[];
 const adapter=async(url,options={})=>{
  const u=new URL(url);methods.push([u.hostname,u.pathname,options.method||'GET']);
  if(u.hostname==='identitytoolkit.googleapis.com')return json({localId:primaryPortal.owner,idToken:'SYNTHETIC',refreshToken:'SYNTHETIC_REFRESH',expiresIn:'3600'});
  if(u.pathname==='/publishers/'+primaryPortal.owner+'.json'){
   assert.equal(u.searchParams.get('auth'),'SYNTHETIC');
   return grantRead?grantRead:grant?json(true):json(null,403);
  }
  assert.equal(u.pathname,'/publicTeams/'+primaryPortal.owner+'/'+primaryPortal.slug+'.json');
  if(options.method==='PUT'&&tag==='start'){assert.equal(options.headers['If-Match'],'start');return json(current);}
  assert.equal(options.method||'GET','GET');
  return new Response(JSON.stringify(current),{headers:{ETag:tag}});
 };
 try{
  assert.equal(await P.confirmedSiteEditor(id),null);
  await P.connectPortal(id,{...primaryPortal,email:'owner@example.test',password:'synthetic',team:'Наши'},adapter);
  assert.equal(await P.confirmedSiteEditor(id),null);
  await wait(()=>!P.portalInfo(id).running&&!P.portalInfo(id).dirty);
  methods.length=0;
  await assert.rejects(P.refreshSiteSchedule(id),/издатель/);
  grant=true;
  assert.equal(await P.confirmedSiteEditor(id),siteEditorLink(primaryPortal));
  tag='site-edit';current={...base,schedule:[{...row,startAt:sd+3600000,competition:'ШВЛ'}]};
  assert.equal(await P.refreshSiteSchedule(id),true);
  assert.equal(P.portalInfo(id).data.schedule[0].startAt,sd+3600000);
  assert.equal(P.portalInfo(id).data.schedule[0].competition,'ШВЛ');
  assert.equal(P.portalInfo(id).data.confirmedEtag,tag);
  assert.equal(P.portalInfo(id).data.settings.auto,true);
  assert.equal(await P.refreshSiteSchedule(id),false);
  for(const other of [{team:'Другие'},{match:{status:'live'}},{schedule:[row,{...row,opponent:'Дубликат'}]}]){
   current={...base,...other};tag='refused';
   await assert.rejects(P.refreshSiteSchedule(id),/не только расписание/);
   assert.equal(P.portalInfo(id).data.confirmedEtag,'site-edit');
  }
  const priorReads=methods.length;let finishGrant;
  grantRead=new Promise(r=>finishGrant=r);
  const check=P.confirmedSiteEditor(id);
  await wait(()=>methods.length>priorReads&&methods.at(-1)?.[1]==='/publishers/'+primaryPortal.owner+'.json');
  await P.disconnectPortal(id);finishGrant(json(true));
  assert.equal(await check,null);
  assert.ok(methods.every(([host,,method])=>method==='GET'||host==='identitytoolkit.googleapis.com'));
 }finally{await P.disconnectPortal(id);}
});
