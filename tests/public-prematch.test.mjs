import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PREMATCH_CANDIDATE,preMatchTtl,buildPortal,fixtureState,portalState,readPortal,readPreMatch,preparationTiming} from '../js/public-portal.js';
import {projectViewerSummary} from '../js/public-viewer-pwa.js';
import {preparePreMatchRules} from '../tools/prepare-prematch-candidate.mjs';

const now=Date.now(),opponent='Гости',stage={state:'toss',opponent,expiresAt:now+60000,scheduledId:'a'};
const schedule=[{id:'a',opponent,startAt:now+1000},{id:'b',opponent:'Другие',startAt:now+180000}];
const build=(preMatch,preMatchCapability=PREMATCH_CANDIDATE,match=null)=>buildPortal('Наши',schedule,match,[],now,{preMatchCapability,preMatch});

test('public projection keeps only scoped opt-in preparation and never puts it in an offline snapshot',()=>{
 assert.equal(build(stage,{}).preMatch,undefined);
 const data=readPortal(build(stage));assert.deepEqual(data.preMatch,stage);
 assert.equal(portalState(data,now).mode,'toss');
 assert.equal(portalState(data,now,{allowPreMatch:false}).mode,'upcoming');
 assert.equal(fixtureState(data,'a',now).mode,'toss');
 assert.equal(fixtureState(data,'b',now).mode,'upcoming');
 assert.equal(fixtureState(data,'a',stage.expiresAt).mode,'waiting');
 assert.equal(projectViewerSummary(data,now).data.preMatch,undefined);
 assert.equal(build({...stage,expiresAt:now+preMatchTtl+1}).preMatch,undefined);
 assert.equal(build({...stage,scheduledId:'b'}).preMatch,undefined);
 assert.equal(readPortal({...build(stage),preMatch:{...stage,roster:[1,2,3]}}).preMatch,undefined);
 for(const malformed of [[],{...stage,state:'live'},{...stage,expiresAt:12.3},{...stage,scheduledId:null},{...stage,winner:'ours'},{...stage,opponent:' '}])assert.equal(readPreMatch(malformed),null);
 assert.equal(portalState({...data,match:{id:'other',status:'live'}},now).mode,'live');
 assert.equal(fixtureState({...data,match:{id:'other',status:'break'}},'a',now).mode,'upcoming');
 assert.equal(build(stage,PREMATCH_CANDIDATE,{id:'other',status:'break'}).preMatch,undefined);
});

test('a preparation shows only the schedule of its exact published fixture',()=>{
 const data=readPortal(build(stage));
 assert.equal(preparationTiming(data,stage,now).remaining,1000);
 assert.equal(preparationTiming(data,stage,now+1000).remaining,0);
 assert.equal(preparationTiming(data,stage,stage.expiresAt),null);
 assert.equal(preparationTiming(data,{...stage,scheduledId:'b'},now),null);
 assert.equal(preparationTiming(data,{state:'ready',opponent,expiresAt:now+60000},now),null);
 assert.equal(preparationTiming({...data,schedule:[]},stage,now),null);
});

test('optional prematch rule merge changes only the reviewed gate/subtree and rejects disagreement',()=>{
 const base=JSON.parse(readFileSync(new URL('../firebase-portal.rules.json',import.meta.url)));
 const untouched=structuredClone(base);
 const {changed,document}=preparePreMatchRules(base);assert.equal(changed,true);assert.deepEqual(base,untouched);
 const target=document.rules.publicTeams.$uid.$slug,strictBase=base.rules.publicTeams.$uid.$slug;
 assert.equal(target.preMatch.$other['.validate'],false);
 assert.match(target['.validate'],/!newData.child\('preMatch'\).exists\(\)/);
 assert.match(target['.validate'],/\.val\(\) !== 'live'/);
 const {preMatch,'.validate':validation,...rest}=target;const {'.validate':original,...others}=strictBase;
 assert.deepEqual(rest,others);assert.ok(validation.startsWith('('+original+')'));
 const returned=preparePreMatchRules(document);assert.equal(returned.changed,false);assert.deepEqual(returned.document,document);
 const mismatch=structuredClone(document);mismatch.rules.publicTeams.$uid.$slug.preMatch.state['.validate']='true';
 assert.throws(()=>preparePreMatchRules(mismatch),/Conflicting/);
 const missing=structuredClone(document);delete missing.rules.publicTeams.$uid.$slug.preMatch;
 assert.throws(()=>preparePreMatchRules(missing),/Conflicting/);
});
