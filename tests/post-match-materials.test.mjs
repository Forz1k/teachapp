import test from 'node:test';
import assert from 'node:assert/strict';
import {postMatchMaterials} from '../js/public-media-drafts.js';
const match={teamId:'home',date:'2026-12-01',opponent:'Гости',sets:[{ours:25,theirs:22},{ours:25,theirs:19}],notes:'private'};
test('post-match copy uses only recorded sets and chooses the nearest future fixture',()=>{
 const cards=postMatchMaterials(match,'Хозяева',[{opponent:'Позже',startAt:9},{opponent:'Раньше',startAt:1},{opponent:'Далее',startAt:5}],3);
 assert.equal(cards.length,5);assert.equal(cards[0].score,'2:0');assert.match(cards[2].details,/50:41/);assert.equal(cards.at(-1).opponent,'Далее');assert.equal(cards.at(-1).score,'');assert.ok(!JSON.stringify(cards).includes('private'));
});
test('rehearsals and incomplete or tied results cannot produce publications',()=>{
 for(const bad of [{teamId:'test-rehearsal'},{sets:[]},{sets:[{ours:1,theirs:1}]},{sets:[{ours:1,theirs:null}]}])assert.deepEqual(postMatchMaterials({...match,...bad},'Хозяева'),[]);
});
test('MVP by recorded points requires permission and a unique leader',()=>{
 const game={...match,detail:{mode:'dual',ourPlayers:[{id:'a',number:5},{id:'b',number:9}]},stats:{a:{points:8},b:{points:7}}};
 const pick=allowed=>postMatchMaterials(game,'Дом',[],10,{publishNumbers:allowed}).find(c=>c.template==='mvp');
 assert.equal(pick(false),undefined);assert.match(pick(true).details,/№ 5 · 8/);
 game.stats.b.points=8;assert.equal(pick(true),undefined);
});
