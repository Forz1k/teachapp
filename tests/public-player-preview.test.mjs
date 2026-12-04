import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {playerProfilePreview,playerPreviewSeasons} from '../js/public-player-preview.js';
import {playerPreviewForm} from '../js/screens/public-player-preview.js';
const team={id:'private-team-key',name:'Private name',archived:false};
const a={id:'private-player-key',teamId:team.id,name:'Private Alice',number:0,archived:false,restrictions:['Private restriction'],photo:'Private photo'};
const b={...a,id:'another-private-key',name:'Private Bea',number:7};
const match=(id,date,stats)=>({id,teamId:team.id,date,opponent:'Private opponent',roster:[a.id,b.id],stats:{[a.id]:stats,[b.id]:{points:17}},detail:{mode:'dual',teamId:team.id}});
const m=match('private-match-a','2026-09-10',{points:12,attackKills:7,aces:2,blocks:0,errors:3,assists:2});
const n=match('private-match-b','2026-12-01',{points:5,aces:1,blocks:null});
const old=match('private-match-old','2026-08-31',{points:25,aces:6});
const args={team,player:a,roster:[a,b],matches:[m,n,old],visibility:'stats',confirmed:true};
test('profiles fail closed by default, after withdrawal, and for ambiguous or inactive roster entries',()=>{
 for(const patch of [{confirmed:false},{confirmed:'true'},{visibility:'hidden'},{visibility:'other'},{team:{...team,archived:true}},
  {team:{...team,id:'test-rehearsal'}},{player:{...a,teamId:'different'}},{player:{...a,archived:true}},
  {player:{...a,number:null}},{roster:[a,{...b,number:0}]},{roster:[{...b,number:0}]}]){
  assert.equal(playerProfilePreview({...args,...patch}),null);
 }
 const {confirmed,...unconfirmed}=args;
 assert.equal(playerProfilePreview(unconfirmed),null);
 assert.deepEqual(playerProfilePreview({...args,visibility:'number'}),{number:0});
});
test('season aggregates are allowlisted and preserve missing metrics and sample size',()=>{
 const badMatches=[{...m,imported:{}},{...m,test:true},{...m,roster:null},{...m,detail:{...m.detail,rehearsal:true}},{...m,teamId:'foreign'},
  {...m,id:'bad-date',date:'2026-09-31'},{...m,id:'manual',detail:null},{...m,id:'no-player',roster:[b.id]}];
 assert.deepEqual(playerPreviewSeasons(team,a,[old,n,...badMatches,m]),[2026,2025]);
 const x=playerProfilePreview({...args,matches:[...badMatches,...args.matches,m]});
 assert.deepEqual(x,{number:0,season:2026,matches:2,metrics:{
  points:{total:17,matches:2},attackKills:{total:7,matches:1},aces:{total:3,matches:2},blocks:{total:0,matches:1}
 },bestMatchPoints:12});
 assert.equal(playerProfilePreview({...args,season:2025}).metrics.points.total,25);
 assert.deepEqual(playerProfilePreview({...args,season:2020}),{number:0});
 assert.doesNotMatch(JSON.stringify(x),/private|errors|assists|restrictions|photo|teamId/i);
});
test('coach preview shows only chosen fields and resets confirmation on player and visibility changes',()=>{
 const dom=new JSDOM('',{url:'https://synthetic.invalid'});
 const previous=[globalThis.document,globalThis.Node];
 [globalThis.document,globalThis.Node]=[dom.window.document,dom.window.Node];
 try{
  let backed=false;const root=playerPreviewForm(team,[a,b],args.matches,()=>{backed=true;});
  const [player,visibility,season]=root.querySelectorAll('select');
  const confirm=root.querySelector('input[type=checkbox]'),preview=root.querySelector('section');
  const change=(e,v)=>{e.value=v;e.dispatchEvent(new dom.window.Event('change'));};
  const consent=()=>{confirm.checked=true;confirm.dispatchEvent(new dom.window.Event('change'));};
  assert.match(preview.textContent,/скрыта/);
  change(player,'0');change(visibility,'stats');consent();
  assert.match(preview.textContent,/Игр(ок|ока) № 0.*2026\/2027.*Лучший матч по очкам: 12/);
  assert.doesNotMatch(preview.textContent,/Private/);
  change(season,'2025');assert.match(preview.textContent,/Лучший матч по очкам: 25/);
  change(player,'1');assert.match(preview.textContent,/скрыта/);
  change(player,'0');assert.equal(visibility.value,'stats');assert.equal(confirm.checked,false);
  change(visibility,'number');consent();
  assert.equal(preview.textContent,'Игрок № 0');
  change(visibility,'stats');assert.match(preview.textContent,/скрыта/);
  root.querySelector('button').click();assert.equal(backed,true);
 }finally{[globalThis.document,globalThis.Node]=previous;dom.window.close();}
});

test('private permission records are per player, temporary, and revocable without touching other records',async()=>{
 const {playerPreviewPreferences}=await import('../js/public-player-preview.js');
 const rows=new Map(),api=playerPreviewPreferences({
  get:async(table,id)=>{assert.equal(table,'meta');return rows.get(id);},
  put:async(table,entry)=>{assert.equal(table,'meta');rows.set(entry.id,entry);},
  del:async(table,id)=>{assert.equal(table,'meta');rows.delete(id);}
 });
 const now=Date.UTC(2026,11,4);
 assert.equal(await api.read(team,a,now),null);
 await assert.rejects(api.save(team,a,'profile',false,now),/Подтвердите/);
 await assert.rejects(api.save(team,a,'hidden',true,now),/Подтвердите/);
 const saved=await api.save(team,a,'profile',true,now);
 assert.deepEqual(await api.read(team,a,now),saved);
 assert.equal(saved.expiresAt,now+180*86400000);
 assert.equal(await api.read(team,b,now),null);
 assert.equal(await api.read(team,{...a,number:8},now),null);
 assert.equal(await api.read(team,{...a,archived:true},now),null);
 assert.equal(await api.read(team,a,saved.expiresAt),null);
 assert.equal(await api.read(team,a,now-1),null);
 assert.doesNotMatch(JSON.stringify([...rows.values()]),/Private Alice|Private restriction|Private photo/);
 await api.save(team,b,'number',true,now);
 await api.revoke(team,a);
 assert.equal(await api.read(team,a,now),null);
 assert.equal((await api.read(team,b,now)).visibility,'number');
});

test('amplified preview includes only a recognized volleyball position with explicit scope',()=>{
 const player={...a,position:'setter'},roster=[player,b];
 assert.equal(playerProfilePreview({...args,player,roster}).position,undefined);
 assert.equal(playerProfilePreview({...args,player,roster,visibility:'profile'}).position,'setter');
 assert.equal(playerProfilePreview({...args,player:{...player,position:'Private name'},roster,visibility:'profile'}).position,undefined);
});

test('saved coach marks never activate the card; coach can save new fields and revoke locally',async()=>{
 const dom=new JSDOM('',{url:'https://synthetic.invalid'}),w=dom.window;
 const previous=[globalThis.document,globalThis.Node];
 [globalThis.document,globalThis.Node]=[w.document,w.Node];
 const wait=()=>new Promise(resolve=>setTimeout(resolve,0));
 try{
  let saved={visibility:'stats',expiresAt:Date.UTC(2027,0,1)},revoked=false;
  const root=playerPreviewForm(team,[a,b],args.matches,()=>{},{
   read:async()=>saved,
   save:async(t,player,visibility,confirmed)=>{assert.equal(t,team);assert.equal(player,a);assert.equal(confirmed,true);return saved={...saved,visibility};},
   revoke:async()=>{revoked=true;saved=null;}
  });
  const [player,visibility]=root.querySelectorAll('select');
  const change=(e,v)=>{e.value=v;e.dispatchEvent(new w.Event('change'));};
  const consent=root.querySelector('input[type=checkbox]'),preview=root.querySelector('section');
  const byButton=label=>[...root.querySelectorAll('button')].find(x=>x.textContent===label);
  change(player,'0');await wait();
  assert.match(root.textContent,/Номер и спортивная статистика · отметка/);
  assert.match(preview.textContent,/скрыта/);
  change(visibility,'number');consent.checked=true;consent.dispatchEvent(new w.Event('change'));
  byButton('Сохранить отметку').click();await wait();
  assert.equal(saved.visibility,'number');
  assert.match(preview.textContent,/Игрок № 0/);
  byButton('Отозвать отметку').click();await wait();
  assert.equal(revoked,true);
  assert.match(preview.textContent,/скрыта/);
  assert.doesNotMatch(preview.textContent,/Private/);
 }finally{[globalThis.document,globalThis.Node]=previous;w.close();}
});

test('the real local data adapter persists the decision but account projection excludes it',async()=>{
 await import('fake-indexeddb/auto');
 const db=await import('../js/db.js'),{projectScope}=await import('../js/sync.js');
 const {playerPreviewPreferences}=await import('../js/public-player-preview.js');
 const api=playerPreviewPreferences(db);
 const saved=await api.save(team,a,'number',true);
 assert.deepEqual(await playerPreviewPreferences(db).read(team,a),saved);
 const snapshot=await db.dumpAll();
 assert.ok(snapshot.meta.some(row=>row.id.startsWith('player-preview-consent:')));
 for(const scope of ['school','coach'])assert.doesNotMatch(JSON.stringify(projectScope(snapshot,scope)),/player-preview-consent/);
 await api.revoke(team,a);
 assert.equal(await api.read(team,a),null);
});
