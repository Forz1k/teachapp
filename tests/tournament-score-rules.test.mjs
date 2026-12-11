import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepareTournamentScoreRules,tournamentScoreRulesPreview} from '../tools/prepare-tournament-score-rules.mjs';
const at=rules=>rules.rules.publicMedia.$uid.$slug.tournament;
for(const file of ['firebase-portal.rules.json','firebase-portal-v2.rules.json'])test(file+' exact owner grant and tournament diff',()=>{
 const after=JSON.parse(readFileSync(new URL('../'+file,import.meta.url)));
 const before=structuredClone(after),target=at(before);delete before.rules.publishers.$uid;
 target['.validate']=target['.validate'].replace("(!newData.hasChild('games') || newData.child('format').val() === 'volleyball')","!newData.hasChild('games')");
 target.games.$i['.validate']=target.games.$i['.validate'].split(" && (!newData.parent().parent().child('manual')")[0];
 assert.deepEqual(tournamentScoreRulesPreview(),{'publishers/$uid':after.rules.publishers.$uid,tournament:at(after)['.validate'],'tournament/games/$i':at(after).games.$i['.validate']});
 assert.deepEqual(prepareTournamentScoreRules(before),{changed:true,document:after});
 const preExisting=structuredClone(before);preExisting.rules.publishers.$uid=after.rules.publishers.$uid;
 assert.deepEqual(prepareTournamentScoreRules(preExisting),{changed:true,document:after});
 assert.deepEqual(prepareTournamentScoreRules(after),{changed:false,document:after});
 target.games.$i['.validate']='true';
 assert.throws(()=>prepareTournamentScoreRules(before),/differ/);
});
