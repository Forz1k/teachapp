import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {publicMatchAnalytics,publicMatchAnalyticsPanel,publicVictoryEstimate} from '../js/public-match-analytics.js';

const s=(ours,theirs)=>({ours,theirs});
const rally=(set,score,side='ours',kind='point',actor=side)=>({set,score,side,kind,actor});
const a=[rally(1,'1:0','ours','ace'),rally(1,'1:1','theirs','attackError','ours'),rally(1,'2:1','ours','kill')];
const b=[rally(2,'1:0','ours','block'),rally(2,'1:1','theirs','tip'),rally(2,'1:2','theirs','ace')];
const c=[rally(3,'1:0'),rally(3,'1:1','theirs'),rally(3,'2:1')];
const match={id:'match-test',opponent:'Красные',status:'live',set:3,score:s(2,1),sets:[s(2,1),s(1,2)],setsWon:s(1,1),events:[...a,...b,...c]};

test('Public analytics separates final set and running scores, attributes mistakes to the published actor and does not invent detail',()=>{
 const analytics=publicMatchAnalytics(match);
 assert.deepEqual(analytics.pointTotal,s(5,4));
 assert.equal(analytics.rallies,9);
 assert.deepEqual(analytics.sets.map(r=>[r.number,r.complete,r.finished]),[[1,true,true],[2,true,true],[3,true,false]]);
 assert.equal(analytics.sets[0].bySide.ours.errors,1);
 assert.equal(analytics.sets[0].bySide.theirs.errors,0);
 assert.equal(analytics.sets[0].bySide.ours.attack,1);
 assert.equal(analytics.sets[1].bySide.theirs.tip,1);
 assert.equal(analytics.sets[2].bySide.ours.unclassified,2);
 assert.equal(analytics.bySide.ours.block,1);
 assert.equal(analytics.bySide.theirs.ace,1);
});

test('Published suffix and gaps do not imply a continuous sequence or counts for hidden and impossible events',()=>{
 const first=rally(2,'10:9','theirs','ace'), afterGap=rally(2,'13:10','ours','block'), after=rally(2,'13:11','theirs','tip');
 const live={...match,set:2,sets:[s(25,13)],score:s(15,13),events:[first,first,rally(2,'11:7'),afterGap,after,rally(2,'16:11'),rally(3,'0:1','theirs')]};
 const analytics=publicMatchAnalytics(live);
 assert.equal(analytics.sets[0].rows.length,0);
 assert.deepEqual(analytics.sets[1].rows.map(r=>[r.index,r.connected]),[[19,false],[23,false],[24,true]]);
 assert.equal(analytics.sets[1].complete,false);
 assert.equal(analytics.sets[1].bySide.ours.block,1);
 assert.equal(analytics.sets[1].bySide.theirs.ace,1);
 assert.equal(analytics.rallies,3);
 assert.deepEqual(analytics.pointTotal,s(40,26));
});

test('Archived scores without a rally log expose set and point totals, not a fictional replay',()=>{
 const result={id:'old',opponent:'Красные',setsWon:s(1,2),sets:[s(25,27),s(25,12),s(17,19)]};
 const out=publicMatchAnalytics(result);
 assert.equal(out.rallies,0);
 assert.deepEqual(out.pointTotal,s(67,58));
 assert.ok(out.sets.every(x=>x.finished&&!x.complete&&!x.rows.length));
});

test('Viewer comparison shows observed counts and the sample, not zero for unknown actions',()=>{
 const dom=new JSDOM('<body></body>');
 const original=globalThis.document;globalThis.document=dom.window.document;
 try{
  const mount=(id,score,events)=>publicMatchAnalyticsPanel({id,opponent:'Красные',status:'live',set:1,score,sets:[],events},'Синие',{fresh:true});
  const counts=view=>[...view.querySelectorAll('.match-flow-comparison tbody tr')].map(row=>[...row.cells].map(cell=>cell.textContent));
  const unknown=mount('undetailed',s(1,0),[rally(1,'1:0')]);
  assert.deepEqual(counts(unknown),[]);assert.match(unknown.textContent,/известна для 0 из 1/);
  const partial=mount('partial',s(2,1),[rally(1,'1:0','ours','ace'),rally(1,'2:1')]);
  assert.deepEqual(counts(partial),[['Эйсы','1','—']]);assert.match(partial.textContent,/известна для 1 из 3/);
  const whole=mount('whole',s(2,1),a);
  assert.deepEqual(counts(whole).find(row=>row[0]==='Эйсы'),['Эйсы','1','0']);
  assert.match(whole.textContent,/известна для 3 из 3/);
 }finally{globalThis.document=original;dom.window.close();}
});

test('Forecast requires explicit fixture-bound verified data and valid scoring rules',()=>{
 const base={...match,status:'live',set:3,score:s(17,17),sets:[s(25,21),s(23,25)],setsWon:s(1,1)};
 const forecast={verified:true,matchId:match.id,format:{bestOf:3,target:25,decider:25,winBy:2,pointCap:null},won:2000,sample:4000,matches:25};
 assert.equal(publicVictoryEstimate(base,{fresh:true}),null);
 assert.equal(publicVictoryEstimate(base,{fresh:true,forecast:{...forecast,matchId:'other'}}),null);
 assert.equal(publicVictoryEstimate(base,{fresh:true,forecast:{...forecast,matches:7}}),null);
 assert.equal(publicVictoryEstimate(base,{fresh:true,forecast:{...forecast,verified:false}}),null);
 assert.equal(publicVictoryEstimate(base,{fresh:true,forecast:{...forecast,format:{...forecast.format,bestOf:2}}}),null);
 assert.equal(publicVictoryEstimate(base,{fresh:true,forecast:{...forecast,format:{...forecast.format,winBy:3}}}),null,'23:25 is impossible with win-by-3 and no cap');
 assert.equal(publicVictoryEstimate(base,{fresh:true,rehearsal:true,forecast}),null);
 assert.equal(publicVictoryEstimate(base,{fresh:false,forecast}),null);
 assert.equal(publicVictoryEstimate({...base,score:s(25,21)},{fresh:true,forecast}),null,'a finished score cannot be described as active');
 const even=publicVictoryEstimate(base,{fresh:true,forecast});
 assert.equal(even.percent,50);assert.ok(even.low<50&&even.high>50);
 const lead=publicVictoryEstimate({...base,score:s(23,17)},{fresh:true,forecast});
 assert.ok(lead.percent>even.percent);
 const capped={...forecast,format:{...forecast.format,pointCap:25}};
 assert.ok(publicVictoryEstimate({...base,score:s(24,24)},{fresh:true,forecast:capped}));
 assert.ok(publicVictoryEstimate({...base,score:s(9998,9998)},{fresh:true,forecast}));
});

test('Real panel renders both charts, keeps selection, steps across parties and only offers autoplay for finished matches',async()=>{
 const dom=new JSDOM('<body></body>',{pretendToBeVisual:true});
 const original=globalThis.document;globalThis.document=dom.window.document;
 try{
  const mount=(m,options)=>{const node=publicMatchAnalyticsPanel(m,'Синие',{fresh:true,...options});dom.window.document.body.replaceChildren(node);return node;};
  let view=mount(match);
  view.querySelector('[data-match-control=flow-set-1]').click();
  assert.equal(view.querySelector('[data-match-control=flow-set]').value,'1');
  assert.match(view.querySelector('.match-flow-stats h3').textContent,/партия 1/);
  assert.equal(view.querySelector('[data-match-control=flow-set-1]').getAttribute('aria-pressed'),'true');
  view.querySelector('[data-match-control=flow-set-3]').click();
  const score=()=>view.querySelector('.rally-score')?.textContent;
  assert.equal(score(),'2:1');
  assert.match(view.querySelector('.match-flow-forecast').textContent,/недостаточно/);
  assert.equal(view.querySelectorAll('svg .flow-line').length,2);
  assert.equal(view.querySelector('[data-match-control=flow-play]'),null);
  const slider=view.querySelector('.rally-slider');slider.value='0';slider.dispatchEvent(new dom.window.Event('input'));
  view.querySelector('[data-match-control=flow-lead]').click();
  view=mount({...match,score:s(3,1),events:[...match.events,rally(3,'3:1')]});
  assert.equal(score(),'1:0');
  assert.ok(view.querySelector('svg .flow-lead'));
  view.querySelector('[data-match-control=flow-previous]').click();
  assert.equal(score(),'1:2');
  assert.match(view.querySelector('.match-flow-coverage').textContent,/с первого/);
  assert.equal(view.querySelector('[data-match-control=flow-set]').value,'2');
  view.querySelector('.rally-latest').click();
  assert.equal(score(),'3:1');
  view=mount({...match,status:'finished',sets:[...match.sets,match.score],setsWon:s(2,1)});
  const play=view.querySelector('[data-match-control=flow-play]');play.click();
  assert.equal(score(),'1:0','starting replay at the end returns to the first published point');
  assert.equal(view.querySelector('[data-match-control=flow-set]').value,'1');
  play.click();
  const archive={id:'no-points',opponent:'Красные',sets:[s(25,20)],setsWon:s(1,0)};
  assert.match(mount(archive).textContent,/График, повтор и детализация недоступны/);
 }finally{globalThis.document=original;dom.window.close();}
});

test('Score areas stop at gaps and only confirmed target zones count once',()=>{
 const original=globalThis.document,dom=new JSDOM('<body></body>');
 globalThis.document=dom.window.document;
 try{
  const history={version:1,left:'ours',ours:[7,8,2,6,9,10],theirs:[1,3,4,5,11,12]};
  const moment={seq:9,set:1,kind:'kill',actor:'ours',winner:'ours',history,serve:'ours',before:s(2,0),after:s(3,0),clean:false,number:7,from:{side:'ours',zone:1},to:{side:'theirs',zone:5},author:{side:'ours',zone:1}};
  const render=(moments,kind='kill')=>publicMatchAnalyticsPanel({
   id:'missing-point',opponent:'Красные',status:'live',set:1,score:s(3,0),sets:[],setsWon:s(0,0),court:history,
   events:[rally(1,'1:0','ours','ace'),rally(1,'3:0','ours',kind)],
   courtMotion:{version:1,revision:10,transition:'rally',moments}
  },'Синие',{compact:true});
  const panel=render([moment]);
  const areas=panel.querySelectorAll('.flow-area');
  assert.equal(areas.length,2);
  for(const area of areas)assert.doesNotMatch(area.getAttribute('d'),/L388/);
  const cells=panel.querySelectorAll('.flow-map-cell strong');
  assert.equal(cells.length,12);
  assert.deepEqual([...cells].map(cell=>cell.textContent).filter(v=>v!=='·'),['1']);
  assert.equal(render([moment],'ace').querySelector('.flow-map'),null);
  assert.equal(render([{...moment,to:{side:'theirs',zone:7}}]).querySelector('.flow-map'),null);
  assert.equal(render([{...moment,seq:8},moment]).textContent.includes('указанной зоной · 2'),false);
 }finally{globalThis.document=original;dom.window.close();}
});
