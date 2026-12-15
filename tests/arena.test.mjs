import test from 'node:test';
import assert from 'node:assert/strict';
import {volleyLeg,replayCamera,motionPose,release,arrival,camera,positions,flight,zonePoint,qualityAfter} from '../js/arena-model.js';
import {liveCourtAdvance,liveCourtPoint} from '../js/public-match-court.js';
import {readPublicCourtMotion,restrictPublicCourt} from '../js/public-court-data.js';

const history={version:1,left:'ours',ours:[1,2,3,4,5,6],theirs:[7,8,9,10,11,12]};
const m={seq:1,set:1,kind:'kill',actor:'ours',winner:'ours',serve:'ours',author:{side:'ours',zone:4},number:4,
 from:{side:'ours',zone:4},to:{side:'theirs',zone:5},history,before:{ours:0,theirs:0},after:{ours:1,theirs:0},clean:true};
test('rotation follows the original court on both ends',()=>{
 for(const left of ['ours','theirs'])for(const side of ['ours','theirs'])for(let z=1;z<=6;z++){
  const [x,,d]=zonePoint(left,side,z),old=liveCourtPoint({left},side,z);
  assert.equal(Math.sign(x),Math.sign(old.x-100));
  assert.equal(Math.sign(d),Math.sign(old.y-56));
 }
 assert.equal(zonePoint('unknown','ours',2),null);
 assert.equal(positions({...history,theirs:null}).length,6);
});
test('rotation, substitution and ambiguous numbers',()=>{
 const next={...history,ours:[2,3,4,5,6,15]};
 assert.deepEqual(positions(next,history,0)[0].p,zonePoint('ours','ours',2));
 assert.deepEqual(positions(next,history,1)[0].p,zonePoint('ours','ours',1));
 assert.deepEqual(positions(next,history,0)[5].p,zonePoint('ours','ours',6));
 assert.equal(positions({...history,ours:[-1,2,2,4,5,6]})[1].unique,false);
});
test('clearance, deterministic seek, no invented contacts',()=>{
 for(const kind of ['ace','kill','tip','block','receiveError'])for(const net of [2.1,2.2,2.24,2.43])
 for(let i=1;i<=6;i++)for(let j=1;j<=6;j++){
  const route=flight({...m,kind,from:{...m.from,zone:i},to:{...m.to,zone:j}},net);
  const a=route.at(.76);route.at(.2);
  assert.deepEqual(a,route.at(.76));
  assert.ok(route.at(route.cross)[1]>=net+.15);
  assert.ok(Math.abs(route.at(route.cross)[0])<1e-8);
 }
 for(const kind of ['point','attackError','serveError','defenseError'])assert.equal(flight({...m,kind}),null);
 assert.equal(flight({...m,to:null}),null);
 assert.equal(flight({...m,history:{...history,left:'unknown'}}),null);
});
test('public feed respects privacy and score corrections',()=>{
 const match={score:m.after,set:1,court:history,courtMotion:{version:1,revision:1,moments:[m]}};
 const redacted=restrictPublicCourt(match);
 assert.equal(redacted.courtMotion.moments[0].number,null);
 assert.ok(positions(redacted.courtMotion.moments[0].history).every(p=>p.number===-1));
 assert.equal(readPublicCourtMotion(match.courtMotion,{...match,score:m.before}),null);
 assert.equal(restrictPublicCourt(match,{events:false}).courtMotion,undefined);
 const next={revision:2,transition:'rally',moments:[m,{...m,seq:2}]};
 assert.ok(liveCourtAdvance(match.courtMotion,next));
 assert.ok(!liveCourtAdvance(next,next));
 assert.ok(!liveCourtAdvance(match.courtMotion,{...next,revision:3}));
});
test('all court corners fit presets and quality degrades gradually',()=>{
 for(const aspect of [.8,1,1.8,3])for(const [yaw,pitch] of [[.32,.62],[0,Math.PI/2],[0,.16],[Math.PI/2,.45]]){
  const project=camera(yaw,pitch,1,aspect);
  for(const x of [-9,9])for(const z of [-4.5,4.5])assert.ok(project([x,0,z]).every(n=>Math.abs(n)<1));
 }
 assert.equal(qualityAfter(2,15),2);assert.equal(qualityAfter(2,48),1);assert.equal(qualityAfter(0,60),0);
});

test('attack has a plant, airborne contact and grounded recovery at any seek order',()=>{
 const player=positions(history)[3];
 const pose=t=>motionPose(player,m,t,flight(m));
 const contact=pose(release);
 assert.ok(pose(release-.145).bend>.15);
 assert.ok(contact.jump>.6&&contact.reach===1);
 assert.ok(pose(release+.145).bend>.15);
 assert.equal(pose(1).jump,0);
 assert.deepEqual(pose(release),contact);
 assert.equal(motionPose(positions(history)[1],m,release,flight(m)).jump,0);
});
test('block and receive coincide with arrival; anonymous point is neutral',()=>{
 const player=positions(history)[3];
 for(const kind of ['block','receiveError']){
  const event={...m,kind,from:m.to,to:m.from};
  const at=t=>motionPose(player,event,t,flight(event));
  assert.equal(at(release).reach,0);
  assert.equal(at(arrival).reach,1);
  assert.equal(at(arrival).jump>0,kind==='block');
  for(let i=0;i<=100;i++)assert.ok(at(i/100).x<0);
 }
 const pose=motionPose(player,{kind:'point'},release,null);
 assert.equal(pose.jump+pose.reach+pose.wind,0);
});

test('broadcast replay uses distinct camera paths and returns to a neutral shot',()=>{
 const base=[.25,.58,1.045],view={left:'ours',ours:[7,8,2,3,4,5],theirs:[1,6,9,10,11,12]};
 const make=kind=>({kind,history:view,author:{side:'ours',zone:1},from:{side:'ours',zone:1},to:{side:'theirs',zone:5}});
 const kinds=['ace','kill','tip','block'];
 const shots=kinds.map(k=>replayCamera(view,base,make(k),.7));
 assert.equal(new Set(shots.map(s=>s.label)).size,4);
 assert.ok(shots.every(s=>s.angles[2]>base[2]&&s.focus?.weight>0));
 assert.ok(shots[2].angles[1]>base[1]&&shots[1].angles[1]<base[1]);
 assert.ok(shots[0].angles[0]<base[0]&&shots[1].angles[0]>base[0]);
 assert.notDeepEqual(replayCamera(view,base,make('ace'),release).focus.point,shots[0].focus.point);
 for(const k of kinds){
  const final=replayCamera(view,base,make(k),1);
  assert.deepEqual(final.angles,base);assert.equal(final.focus,null);
 }
 assert.equal(replayCamera(view,base,make('serveError'),.7).label,null);
});

test('volley leg rig has fixed limb lengths and bends toward the net',()=>{
 const hip=[1,.94,.18],ankle=[1,.11,.21],near=volleyLeg(hip,ankle,-1);
 const length=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 assert.ok(Math.abs(length(hip,near.knee)-.435)<1e-8);
 assert.ok(Math.abs(length(near.knee,near.ankle)-.445)<1e-8);
 assert.ok(near.knee[0]<hip[0]);
 assert.deepEqual(near.ankle,ankle);
 const stretch=volleyLeg(hip,[2,-1,.21],1);
 assert.ok(length(hip,stretch.ankle)<.88);
});
