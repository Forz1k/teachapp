import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createMatchScoreboard,scoreboardSnapshot} from '../js/public-match-scoreboard.js';

const input={team:'Гимназия №26',fresh:true,match:{id:'match',opponent:'Команда B',status:'live',set:2,setsWon:{ours:1,theirs:0},score:{ours:12,theirs:7},serve:'ours'}};
test('scoreboard uses the published picture, hides stale serve and timeout, exposes only finished set totals',()=>{
 const now=1000,model={...input,match:{...input.match,timeout:{side:'theirs',deadline:31500}}};
 const current=scoreboardSnapshot(model,now);
 assert.deepEqual(current.scores,[12,7]);assert.equal(current.serve,null);assert.deepEqual(current.timeout,{team:'Команда B',seconds:30});assert.equal(current.status,'LIVE');
 const held=scoreboardSnapshot({...model,fresh:false},now);
 assert.deepEqual(held.scores,[12,7]);assert.equal(held.serve,null);assert.equal(held.timeout,null);assert.equal(held.state,'stale');assert.doesNotMatch(held.status,/LIVE/);
 assert.equal(scoreboardSnapshot(input).serve,'ours');
 assert.equal(scoreboardSnapshot({...input,match:{...input.match,status:'break'}}).serve,null);
 const final=scoreboardSnapshot({...model,fresh:false,match:{...model.match,status:'finished'}},now);
 assert.deepEqual(final.scores,[1,0]);assert.equal(final.stage,'Итог по партиям');assert.equal(final.serve,null);assert.equal(final.timeout,null);
});
test('scheduled and waiting scoreboard are presentation-only: no scores, serve or LIVE badge',()=>{
 for(const status of ['upcoming','waiting']){
  const model=scoreboardSnapshot({team:'Team',fresh:true,match:{id:'fixture',status,opponent:'Opponent',startedAt:Date.UTC(2026,11,7,10)}});
  assert.equal(model.state,status);assert.deepEqual(model.scores,['—','—']);assert.equal(model.serve,null);assert.equal(model.timeout,null);
  assert.match(model.stage,/2026/);assert.doesNotMatch(model.status,/LIVE/);
 }
});
function setup(t){
 const {window}=new JSDOM('<body><header inert></header><main id="portal" tabindex="-1"></main><footer></footer></body>');
 t.after(()=>window.close());
 const {document}=window,root=document.getElementById('portal'),board=createMatchScoreboard({document,window});
 const mount=(model)=>{const b=board.button(model);root.replaceChildren(...b?[b]:[]);board.sync(root);return b;};
 return {window,document,root,board,mount};
}
test('in-page fallback remains mounted across updates, traps focus and exits to the newly rendered control',t=>{
 const {window,document,root,mount}=setup(t);
 let b=mount(input);b.focus();b.click();
 const overlay=document.querySelector('[role=dialog]'),exit=overlay.querySelector('.match-scoreboard-exit');
 assert.equal(document.activeElement,exit);assert.ok(root.hasAttribute('inert'));assert.ok(document.querySelector('footer').hasAttribute('inert'));
 assert.equal(overlay.querySelector('.match-scoreboard-status').textContent,'LIVE');
 b=mount({...input,fresh:false,match:{...input.match,score:{ours:13,theirs:7}}});
 assert.equal(document.querySelector('[role=dialog]'),overlay);assert.equal(document.activeElement,exit);
 assert.equal(overlay.querySelector('.match-scoreboard-points').textContent,'13');assert.equal(overlay.dataset.state,'stale');
 assert.equal(b.getAttribute('aria-pressed'),'true');
 const tab=new window.KeyboardEvent('keydown',{key:'Tab',cancelable:true,bubbles:true});exit.dispatchEvent(tab);assert.ok(tab.defaultPrevented);
 exit.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',cancelable:true,bubbles:true}));
 assert.equal(document.querySelector('[role=dialog]'),null);assert.equal(document.activeElement,b);assert.equal(b.getAttribute('aria-pressed'),'false');
 assert.ok(document.querySelector('header').hasAttribute('inert'));assert.ok(!root.hasAttribute('inert'));assert.ok(!document.querySelector('footer').hasAttribute('inert'));
});
test('fullscreen API entered on the stable scoreboard, browser exit closes and restores focus',t=>{
 const {window,document,mount}=setup(t);
 let fullscreen;
 Object.defineProperty(document,'fullscreenElement',{get:()=>fullscreen});
 window.HTMLElement.prototype.requestFullscreen=function(){
  fullscreen=this;document.dispatchEvent(new window.Event('fullscreenchange'));return Promise.resolve();
 };
 const b=mount(input);b.click();
 assert.equal(fullscreen.id,'match-scoreboard');assert.equal(document.querySelector('#match-scoreboard'),fullscreen);
 fullscreen=null;document.dispatchEvent(new window.Event('fullscreenchange'));
 assert.equal(document.querySelector('#match-scoreboard'),null);assert.equal(document.activeElement,b);
});
test('fullscreen request rejection leaves a usable view; unrelated match closes it safely',async t=>{
 const {window,document,mount}=setup(t);
 window.HTMLElement.prototype.requestFullscreen=()=>Promise.reject(Error('not permitted'));
 mount({...input,rehearsal:true}).click();
 await Promise.resolve();
 assert.equal(document.querySelector('.match-scoreboard-rehearsal').hidden,false);
 const replacement=mount({...input,match:{...input.match,id:'other'}});
 assert.equal(document.querySelector('#match-scoreboard'),null);assert.equal(document.activeElement,replacement);
});
test('a pinned pre-match board follows its published fixture into the LIVE match without losing focus',t=>{
 const {document,mount}=setup(t);
 const upcoming={team:input.team,match:{id:'fixture',opponent:input.match.opponent,status:'upcoming',startedAt:Date.UTC(2026,11,7,10)}};
 mount(upcoming).click();
 const overlay=document.getElementById('match-scoreboard'),exit=overlay.querySelector('.match-scoreboard-exit');
 mount({...input,match:{...input.match,scheduledId:'fixture'}});
 assert.equal(document.getElementById('match-scoreboard'),overlay);assert.equal(document.activeElement,exit);
 assert.equal(overlay.dataset.state,'live');assert.equal(overlay.querySelector('.match-scoreboard-points').textContent,'12');
});
