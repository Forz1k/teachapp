import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archiveKey} from '../js/public-archive.js';
import {buildPortal,MATCHDAY_CANDIDATE} from '../js/public-portal.js';
import {COURT_CANDIDATE} from '../js/public-court-data.js';
import {compareSyntheticPublicMigration} from '../tools/candidates/yandex-public-parity.mjs';

const record=(suffix,t)=>({id:'synthetic_'+suffix,opponent:'Synthetic rival',startedAt:t,
 setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:17}]});
const now=1700000015000;
const scope={owner:'synthetic_owner',slug:'synthetic_team'},route={phase:'v3',generation:3};
const result=record('result',now-2000),hidden=record('withdrawn',now-4000);
const logo='data:image/png;base64,iVBORw0KGgo';
function capture(){
 const live={...record('live',now-1000),status:'live',set:2,score:{ours:3,theirs:2},serve:'ours',
  colors:{ours:'blue',theirs:'red'},logos:{ours:logo,theirs:null},scheduledId:'synthetic_fixture',events:[],stats:[],
  court:{version:1,left:'ours',ours:[-1,2,-1,-1,5,6]},timeout:{side:'ours',startedAt:now,deadline:now+30000,remaining:1,ownStreak:2}};
 const fixture={id:'synthetic_fixture',opponent:'Synthetic rival',startAt:now+300000,competition:'Synthetic cup',logos:{ours:null,theirs:logo}};
 const portal=buildPortal('Synthetic team',[fixture],live,[result],now,{courtCapability:COURT_CANDIDATE,matchdayCapability:MATCHDAY_CANDIDATE});
 return structuredClone({scope,before:route,after:route,complete:true,portal,
  archive:[{key:archiveKey(result),value:structuredClone(result)}],withdrawals:[{key:archiveKey(hidden),id:hidden.id}],
  media:{schema:1,news:[{publicId:'synthetic_news',title:'Synthetic news',body:'Body fixture',type:'result',date:'2023-11-14'}],
   tournament:{name:'Synthetic tournament',system:'groups',format:'volleyball',manual:true,
    rows:[{name:'Home',place:1,group:1,played:1,won:1,draw:0,lost:0,points:3}],games:[]}}});
}
const compare=(source=capture(),destination=capture(),extra={})=>compareSyntheticPublicMigration({scope,route,source,destination,...extra});
const matches={ok:true,code:'matches',different:[]};
test('accepts equivalent Firebase contiguous arrays, omitted empties and logo nulls without input mutation',()=>{
 const source=capture();
 source.portal.schedule={0:source.portal.schedule[0]};
 delete source.portal.schedule[0].logos.ours;
 source.portal.archive=Object.assign({},source.portal.archive);
 source.portal.archive[0].sets=Object.assign({},source.portal.archive[0].sets);
 source.portal.match.court.ours=Object.assign({},source.portal.match.court.ours);
 delete source.portal.logos.theirs;
 delete source.portal.match.stats;
 delete source.portal.match.events;
 source.media.news=Object.assign({},source.media.news);
 delete source.media.tournament.games;
 const before=structuredClone(source);
 assert.deepEqual(compare(source),matches);
 assert.deepEqual(source,before);
});
test('reports only component names, catches score, timeout, link, archive, withdrawal and media drift',()=>{
 const a=capture(),b=capture();
 b.portal.team='Different';
 b.portal.match.score.theirs=4;
 b.portal.match.timeout.remaining=0;
 b.portal.match.scheduledId='synthetic_different_link';
 b.portal.schedule[0].competition='Different cup';
 b.portal.archive=[];
 b.archive=[];
 b.withdrawals=[];
 b.media.news[0].body='Different body';
 b.media.tournament.rows[0].points=2;
 assert.deepEqual(compare(a,b),{ok:false,code:'public-content-differs',different:
  ['team','live','schedule','shortArchive','extendedArchive','withdrawals','news','tournament']});
});
test('preparation and freshness timestamp are viewer behavior, not ignorable metadata',()=>{
 const a=capture(),b=capture();
 delete a.portal.match; delete a.portal.logos;
 delete b.portal.match; delete b.portal.logos;
 a.portal.preMatch={opponent:'Synthetic rival',state:'ready',expiresAt:now+60000,scheduledId:'synthetic_fixture'};
 assert.deepEqual(compare(a,b).different,['live']);
 b.portal.preMatch=structuredClone(a.portal.preMatch);
 assert.deepEqual(compare(a,b),matches);
 b.portal.updatedAt++;
 assert.deepEqual(compare(a,b).different,['live']);
});
test('rejects unconfirmed observation: route drift, incomplete archive, and denied or unread media',()=>{
 for(const bad of [
  a=>{a.before.phase='legacy';},a=>{a.after.generation++;},a=>{a.complete=false;},
  a=>{delete a.media;},a=>{a.scope.slug='synthetic_other';},
 ]){const a=capture();bad(a);assert.deepEqual(compare(a),{ok:false,code:'invalid-source',different:[]});}
 assert.equal(compare(capture(),capture(),{route:{phase:'frozen',generation:3}}).code,'unconfirmed-scope-or-route');
 const a=capture(),b=capture();
 a.media=null;b.media={schema:1};
 assert.deepEqual(compare(a,b),matches);
});
test('rejects fields silently dropped by display readers and reports no values',()=>{
 for(const bad of [
  a=>{a.portal.match.privateNote='sensitive fixture';},
  a=>{a.portal.match.events={1:{score:'3:2'}};},a=>{a.portal.match.court.ours[2]='student';},
  a=>{a.portal.schedule[0].opponent='';},a=>{a.portal.preMatch={state:'unknown'};},
  a=>{a.archive[0].value.sets[0].student='sensitive fixture';},
  a=>{a.media.news[0].privateNote='sensitive fixture';},
 ]){const a=capture();bad(a);assert.deepEqual(compare(capture(),a),{ok:false,code:'invalid-destination',different:[]});}
});
test('rejects duplicate IDs, wrong result keys, contradictory copies, resurfaced withdrawals',()=>{
 for(const bad of [
  a=>{a.archive.push(structuredClone(a.archive[0]));},a=>{a.archive[0].key='0000000000000000_synthetic_result';},
  a=>{a.archive[0].value.sets[0].theirs=19;},
  a=>{a.portal.archive.push(hidden);},
  a=>{Object.assign(a.portal.match,hidden,{status:'finished'});delete a.portal.match.court;delete a.portal.match.timeout;},
  a=>{a.portal.schedule.push(structuredClone(a.portal.schedule[0]));},
 ]){const a=capture();bad(a);assert.equal(compare(a,a).code,'invalid-source');}
});
