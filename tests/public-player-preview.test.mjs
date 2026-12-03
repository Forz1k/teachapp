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
