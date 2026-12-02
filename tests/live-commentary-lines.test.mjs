import test from 'node:test';
import assert from 'node:assert/strict';
import {rallyCommentaryVariant,timeoutCommentary,timeoutCountLabel} from '../js/live-commentary-lines.js';

const base={matchId:'match_2026',set:2,startedAt:1796253690000,team:'Гимназия №26',opponent:'Гости',remaining:1};

test('timeout identifies team and uses precise per-set grammatical remainder',()=>{
 assert.equal(timeoutCommentary({...base,side:'ours'}).headline,'Тайм-аут: Гимназия №26');
 const opponent=timeoutCommentary({...base,side:'theirs'});
 assert.equal(opponent.headline,'Тайм-аут: Гости');
 assert.match(opponent.detail,/В этой партии остался 1 тайм-аут\./);
 assert.equal(timeoutCountLabel(0),'В этой партии тайм-аутов больше нет.');
 assert.equal(timeoutCountLabel(2),'В этой партии осталось 2 тайм-аута.');
 assert.equal(timeoutCountLabel(4),'В этой партии осталось 4 тайм-аута.');
 assert.equal(timeoutCountLabel(5),'В этой партии осталось 5 тайм-аутов.');
 for(const v of [undefined,6,-1,'2',2.2])assert.equal(timeoutCountLabel(v),'');
 assert.equal(timeoutCommentary({...base,side:'bad'}),null);
});

test('pressure details surface only for opponent timeouts after five or more of ours',()=>{
 for(const ourStreak of [0,4])assert.doesNotMatch(timeoutCommentary({...base,side:'theirs',ourStreak}).detail,/очков подряд|очков кряду|серии из/);
 assert.doesNotMatch(timeoutCommentary({...base,side:'ours',ourStreak:6}).detail,/6 очков/);
 for(const ourStreak of [5,6,12]){
  const lines=Array.from({length:24},(_,i)=>timeoutCommentary({...base,side:'theirs',startedAt:base.startedAt+i*1000,ourStreak}).detail);
  for(const detail of lines)assert.match(detail,new RegExp(ourStreak+' очков'));
  assert.ok(new Set(lines).size>=4);
 }
 const event={...base,side:'theirs',ourStreak:5};
 assert.deepEqual(timeoutCommentary(event),timeoutCommentary({...event,remaining:1}));
});

test('same rally has same line; scores and kinds provide variety without changing event facts',()=>{
 const rally={...base,score:'14:12',side:'ours',kind:'kill',cleanAttack:true};
 assert.equal(rallyCommentaryVariant(rally),rallyCommentaryVariant({...rally}));
 assert.notEqual(rallyCommentaryVariant(rally),rallyCommentaryVariant({...rally,cleanAttack:false}));
 for(const kind of ['ace','block','kill','tip','point','set','match','tie','lead','streak','serveError']){
  const lines=Array.from({length:20},(_,i)=>rallyCommentaryVariant({...rally,kind,score:i+':1'}));
  assert.ok(new Set(lines).size>=2,kind);
 }
 const theirs=rallyCommentaryVariant({...rally,kind:'match',side:'theirs'});
 assert.match(theirs,/соперник/i);assert.doesNotMatch(theirs,/победа за нами/i);
 assert.equal(rallyCommentaryVariant({...rally,side:'bad'}),null);
});
