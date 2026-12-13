import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectPublicScores } from '../tools/candidates/hybrid-read/public-score-snapshot.mjs';

const rows=[
  {name:'School Fictional Alpha',group:2,own:true,place:1,played:1,won:1,draw:0,lost:0,points:2},
  {name:'School Fictional Beta',group:2,place:2,played:1,won:0,draw:0,lost:1,points:1},
];
const games=[{a:rows[0].name,b:rows[1].name,group:2,round:0,date:'',time:'',venue:'',status:'finished',score:'3:2'}];
const tournament={name:'Fictional tournament',system:'groups',format:'volleyball',manual:true,rows,games};
const archive=[{id:'original_test_id',opponent:'Fictional opponent',startedAt:1700000000000,
  setsWon:{ours:3,theirs:0},sets:[{ours:25,theirs:10},{ours:25,theirs:12},{ours:25,theirs:16}]}];

test('preserves scores, standings and tiebreak points without original identifiers or free text',()=>{
 const snapshot=projectPublicScores(archive,tournament);
 assert.deepEqual(snapshot.archive,[{match:1,won:3,lost:0,sets:[[25,10],[25,12],[25,16]]}]);
 assert.deepEqual(snapshot.standings.results,[{group:2,home:1,away:2,a:3,b:2}]);
 assert.deepEqual(snapshot.differences,[]);
 assert.doesNotMatch(JSON.stringify(snapshot),/Fictional|original_test_id|1700000000000/i);
});
test('reports mismatched published points without overwriting or inventing a result',()=>{
 const source={...tournament,rows:[{...rows[0],points:3},rows[1]]};
 const snapshot=projectPublicScores(archive,source);
 assert.deepEqual(snapshot.differences,[{club:1,group:2}]);
 assert.equal(snapshot.standings.rows[0].points,3);
});
test('rejects duplicate games, sparse archives and extra fields in the tournament wire',()=>{
 assert.throws(()=>projectPublicScores(archive,{...tournament,games:[games[0],games[0]]}));
 assert.throws(()=>projectPublicScores({'9':archive[0]},tournament));
 assert.throws(()=>projectPublicScores(archive,{...tournament,unexpected:'private'}));
});
