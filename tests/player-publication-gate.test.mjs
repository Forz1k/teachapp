import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createPlayerPublicationGate} from '../server/player-publication-gate.mjs';
import {playerPublicationPermissionDrafts} from '../js/public-player-preview.js';
import {coachPublicationPermissionCard} from '../js/screens/coach.js';

const origin='https://viewer.example';
const teamKey='public-team-test01',slotKey='public-slot-test01',version='asset-version-test1',assetKey='private-asset-test1';
const when=1700000000000;
const athlete={id:'private-synthetic-p1',teamId:'private-synthetic-team',name:'Синтетическая спортсменка',number:7,position:'libero',archived:false,restrictions:['private'],birthDate:'private'};
const raster=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64');
const consent={teamId:athlete.teamId,playerId:athlete.id,allowed:true,revision:1,grantedAt:when-1,expiresAt:when+1000,document:'private-consent'};
const makeSlot=()=>({publicTeam:teamKey,publicSlot:slotKey,teamId:athlete.teamId,number:7,active:true,athlete:{...athlete},
 stats:{points:8,aces:2,age:99,phone:'private'},portrait:{teamId:athlete.teamId,playerId:athlete.id,version,assetKey}});
const path='/api/player-publication/'+teamKey+'/'+slotKey;
const get=p=>new Request(origin+p);

test('no, expired, wrong athlete or wrong scope: anonymous response contains literally only the jersey number',async()=>{
 const slot=makeSlot();let privateReads=0;
 const serve=createPlayerPublicationGate({origin,clock:()=>when,readSlot:async()=>slot,readPortrait:async()=>{privateReads++;return raster;}});
 for(const c of [undefined,{...consent,allowed:false},{...consent,expiresAt:when},{...consent,playerId:'another'},{...consent,teamId:'another'}]){
  slot.consent=c;
  const response=await serve(get(path));
  assert.deepEqual(await response.json(),{number:7});
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.equal((await serve(get(path+'/portrait/1/'+version))).status,404);
 }
 assert.equal(privateReads,0);
 assert.equal((await serve(get(path.replace(teamKey,'different-team-01')))).status,404);
 assert.equal((await serve(new Request(origin+path,{method:'POST'}))).status,404);
});

test('server-approved scope can show explicitly allowed fields and a managed photo; revocation blocks the old direct URL',async()=>{
 const slot=makeSlot();slot.consent=consent;
 const serve=createPlayerPublicationGate({origin,clock:()=>when,readSlot:async()=>slot,readPortrait:async k=>{assert.equal(k,assetKey);return raster;}});
 const result=await (await serve(get(path))).json();
 assert.deepEqual(result,{number:7,name:athlete.name,position:'libero',stats:{points:8,aces:2},photo:path+'/portrait/1/'+version});
 assert.doesNotMatch(JSON.stringify(result),/private-/);
 const image=await serve(get(result.photo));
 assert.equal(image.headers.get('content-type'),'image/webp');assert.match(image.headers.get('cache-control'),/no-store/);
 assert.equal(image.headers.get('cross-origin-resource-policy'),'same-origin');
 assert.deepEqual(Buffer.from(await image.arrayBuffer()),raster);
 slot.consent={...consent,allowed:false,revision:2};
 assert.deepEqual(await (await serve(get(path))).json(),{number:7});
 assert.equal((await serve(get(result.photo))).status,404);
 slot.consent={...consent,revision:3};
 assert.equal((await serve(get(result.photo))).status,404);
 assert.match((await (await serve(get(path))).json()).photo,/\/portrait\/3\//);
});

test('withdrawal while private bytes are loading does not send the image',async()=>{
 const slot=makeSlot();slot.consent=consent;
 const serve=createPlayerPublicationGate({origin,clock:()=>when,readSlot:async()=>slot,readPortrait:async()=>{
  slot.consent={...consent,allowed:false,revision:2};
  return raster;
 }});
 assert.equal((await serve(get(path+'/portrait/1/'+version))).status,404);
});

test('private trainer permission is off by default, requires confirmation, and is stored separately from previews',async()=>{
 const records=new Map(), team={id:athlete.teamId,archived:false}, player={...athlete};
 const db={transaction:async(names,_mode,fn)=>{
  assert.deepEqual(names,['meta','coachTeams','coachPlayers']);
  return fn({meta:{get:async k=>records.get(k),put:async v=>records.set(v.id,v),delete:async k=>records.delete(k)},
   coachTeams:{get:async k=>k===team.id?team:undefined},coachPlayers:{get:async k=>k===player.id?player:undefined}});
 }};
 const drafts=playerPublicationPermissionDrafts(db);
 const {window}=new JSDOM();
 const prev=[globalThis.document,globalThis.Node];
 Object.assign(globalThis,{document:window.document,Node:window.Node});
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 let confirmed=false,questions=0;
 try{
  const card=coachPublicationPermissionCard(team,player,{drafts,encrypted:false,confirm:async()=>{questions++;return confirmed;}});
  window.document.body.append(card);const button=card.querySelector('button');
  await tick();assert.equal(button.textContent,'Разрешение: нет');
  button.click();await tick();assert.equal(records.size,0);
  confirmed=true;button.click();await tick();
  assert.equal(button.textContent,'Разрешение: есть');assert.equal(await drafts.read(team.id,player.id),true);
  assert.equal([...records.keys()][0].startsWith('player-publication-draft:'),true);
  assert.equal(await drafts.read('another',player.id),false);
  player.number=8;assert.equal(await drafts.read(team.id,player.id),false);
  button.click();await tick();assert.equal(button.textContent,'Разрешение: нет');assert.equal(records.size,0);
  assert.equal(questions,2);
 }finally{[globalThis.document,globalThis.Node]=prev;window.close();}
});
