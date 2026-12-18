import assert from 'node:assert/strict';
import {rehearsalLink} from '../js/public-portal.js';

export async function checkMatchCentre102(context,origin){
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 await context.addInitScript(()=>{
  // Explicit iPhone-style fallback even in WebKit builds supporting the API.
  Object.defineProperty(Document.prototype,'fullscreenEnabled',{configurable:true,value:false});
  window.EventSource=class{
   constructor(url){
    window.__matchStream=this;this.url=url;this.events=new Map();this.opened=false;
    // Native EventSource always dispatches open before its first message.
    setTimeout(()=>{this.onopen?.();this.opened=true;},0);
   }
   addEventListener(name,fn){this.events.set(name,fn);}
   close(){}
   feed(data){this.events.get('put')?.({type:'put',data:JSON.stringify({path:'/',data})});}
  };
 });
 const page=await context.newPage(),error=[];
 page.on('pageerror',err=>error.push(err.message));
 await page.goto(origin+'/live/index.html');
 await page.waitForFunction(()=>window.__matchStream?.opened===true);
 const now=Date.now(),point=(set,score,side,kind='point',actor=side)=>({set,score,side,actor,kind});
 const rows=[point(1,'1:0','ours','ace'),point(1,'1:1','theirs','block'),point(1,'2:1','ours','serveError','theirs'),point(2,'5:5','theirs'),point(2,'6:5','ours','kill')];
 const live={id:'match_test_102',opponent:'Гости',startedAt:now-60000,status:'live',set:2,sets:[{ours:2,theirs:1}],setsWon:{ours:1,theirs:0},score:{ours:6,theirs:5},serve:'ours',colors:{ours:'blue',theirs:'red'},events:rows,court:{version:1,left:'ours',ours:[1,2,3,4,5,6],theirs:[7,8,9,10,11,12]}};
 const snapshot=(match,updatedAt=Date.now())=>({schema:1,team:'Синтетическая волейбольная команда нашей школы',updatedAt,match,schedule:[],archive:[]});
 const feed=x=>page.evaluate(value=>window.__matchStream.feed(value),x);
 await feed(snapshot(live));
 const detail=name=>page.getByRole('tab',{name,exact:true});
 const timeline=()=>page.getByRole('tab',{name:/^(Ход матча|Аналитика)$/u});
 const overview=page.getByRole('tab',{name:/^(Обзор|Матч)$/u});
 await page.locator('.live-court[data-view=live]').waitFor();
 await overview.waitFor();
 assert.equal(await overview.getAttribute('aria-selected'),'true');
 assert.equal(await page.locator('.match-flow-chart').count(),0);
 const revealReactions=async client=>{
  const summary=client.locator('.v26-live-tool:not([open]) > summary[data-fan-tool="fan-reaction-panel"]');
  if(await summary.isVisible())await summary.click();
 };
 await revealReactions(page);
 const reaction=page.locator('.fan-reaction-panel'),cheer=reaction.getByRole('button',{name:'👏 Вперёд!',exact:true}),
       heart=reaction.getByRole('button',{name:'❤️ Верю в команду',exact:true});
 await cheer.click();assert.equal(await cheer.getAttribute('aria-pressed'),'true');
 await heart.click();assert.equal(await cheer.getAttribute('aria-pressed'),'false');assert.equal(await heart.getAttribute('aria-pressed'),'true');
 assert.match(await reaction.innerText(),/только в этом браузере/);

 await detail('Составы').click();
 await page.locator('.fan-court-zone').first().waitFor({state:'attached'});
 assert.equal(await page.locator('.fan-court-zone').count(),12);
 await page.locator('.fan-court-half[data-side=ours] .fan-court-zone[data-zone="1"]').click();
 assert.match(await page.locator('.fan-court-detail').textContent(),/P1.+№1.+подача/);
 await timeline().click();
 await page.locator('[aria-label="Выберите партию для графика"]').selectOption('1');
 assert.equal(await page.locator('.rally-score').textContent(),'2:1');
 await page.getByRole('button',{name:'Преимущество',exact:true}).click();
 assert.match(await page.locator('.match-flow-chart').getAttribute('aria-label'),/Преимущество/);
 await page.locator('.rally-slider').press('ArrowLeft');
 assert.equal(await page.locator('.rally-score').textContent(),'1:1');
 const rotated={...live,court:{...live.court,left:'theirs',ours:[2,3,4,5,6,1]},serve:'theirs',score:{ours:6,theirs:6},events:[...rows,point(2,'6:6','theirs','ace')]};
 await heart.focus();
 await feed(snapshot(rotated));
 assert.equal(await heart.getAttribute('aria-pressed'),'true');
 assert.equal(await heart.evaluate(n=>document.activeElement===n),true);
 assert.equal(await page.locator('.rally-score').textContent(),'1:1','new LIVE score must not move replay selection');
 // A cache-busting, same-tab navigation exercises a fresh viewer document
 // while preserving sessionStorage. The public route canonicalizer drops it.
 const restored=await page.goto(origin+'/live/index.html?check=restore-match-tab');
 assert.ok(restored?.ok(),'reload receives the viewer document');
 await page.waitForFunction(()=>window.__matchStream?.opened===true);
 await feed(snapshot(rotated));
 assert.equal(await timeline().getAttribute('aria-selected'),'true');
 const reopened=await context.newPage();
 try{
  await reopened.goto(origin+'/live/index.html');await reopened.waitForFunction(()=>window.__matchStream?.opened===true);
  await reopened.evaluate(value=>window.__matchStream.feed(value),snapshot(rotated));
  await reopened.locator('.live-court[data-view=live]').waitFor();
  await reopened.locator('.fan-reaction-panel').waitFor({state:'attached'});
  await revealReactions(reopened);
  assert.equal(await reopened.locator('.fan-reaction-panel').getByRole('button',{name:'❤️ Верю в команду',exact:true}).getAttribute('aria-pressed'),'true');
 }finally{await reopened.close();}
 await detail('Составы').click();
 assert.equal(await page.locator('.fan-court-half').first().getAttribute('data-side'),'theirs');
 await page.locator('.fan-court-half[data-side=ours] .fan-court-zone[data-zone="1"]').click();
 assert.match(await page.locator('.fan-court-detail').textContent(),/№2/);
 for(const width of [320,390,768,1280]){
  await page.setViewportSize({width,height:820});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'viewer exceeds '+width+'px');
  const shown=page.locator('.fan-court-half:visible');
  if(width<=700){
   assert.equal(await shown.count(),1,'one selected team at '+width+'px');
   assert.equal(await shown.getAttribute('data-side'),'ours');
   await detail('Матч').waitFor();
  }else{
   assert.equal(await shown.count(),2,'both teams at '+width+'px');
   const y=await shown.locator('.fan-court-grid').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));
   assert.ok(Math.abs(y[0]-y[1])<=1,'court halves misaligned at '+width+'px');
  }
 }
 await page.setViewportSize({width:390,height:820});
 await page.getByLabel('Дополнительные действия',{exact:true}).click();
 await page.getByRole('button',{name:'Табло на весь экран',exact:true}).click();
 const board=page.locator('#match-scoreboard');
 await board.waitFor();assert.equal(await board.getAttribute('aria-modal'),'true');
 assert.equal(await page.locator('#portal').getAttribute('inert'),'');
 const timeout={...rotated,timeout:{side:'theirs',startedAt:Date.now(),deadline:Date.now()+29000,remaining:1,ownStreak:0}};
 // Timeout reader insists duration (not client wall time) matches the canonical 30 seconds.
 timeout.timeout.deadline=timeout.timeout.startedAt+30000;
 await feed(snapshot(timeout));
 assert.equal(await board.getAttribute('data-state'),'live');
 await board.locator('.match-scoreboard-timeout:visible').waitFor();
 await page.evaluate(()=>window.__matchStream.onerror());
 assert.equal(await board.getAttribute('data-state'),'stale');
 assert.equal(await reaction.count(),0);
 assert.equal(await board.locator('.match-scoreboard-timeout:visible').count(),0);
 assert.equal(await board.locator('.match-scoreboard-serve:visible').count(),0);
 await page.keyboard.press('Escape');
 assert.equal(await board.count(),0);assert.equal(await page.locator('#portal').getAttribute('inert'),null);
 const final={...rotated,status:'finished',sets:[{ours:2,theirs:1},{ours:6,theirs:5}],setsWon:{ours:2,theirs:0},score:{ours:6,theirs:5},events:rows};
 await feed(snapshot(final));
 assert.equal(await page.locator('.fan-final').count(),0,'reconnecting to final is not a new victory');
 await page.getByRole('button',{name:'Начать повтор',exact:true}).waitFor();
 const replay=page.getByRole('button',{name:'Начать повтор',exact:true});
 await replay.click();
 await page.waitForFunction(()=>document.querySelector('.rally-score')?.textContent==='6:5');
 const trialUrl=new URL(rehearsalLink(origin+'/','test-centre102'));
 trialUrl.pathname+='index.html'; // The built-in smoke server serves explicit index files.
 await page.goto(trialUrl.href);
 await page.waitForFunction(()=>window.__matchStream?.opened===true);
 const trial={...live,id:'test-centre102',opponent:'ТЕСТ · Красные'};
 await feed({schema:1,team:'ТЕСТ · Синие',updatedAt:Date.now(),match:trial,schedule:[],archive:[]});
 await page.locator('.rehearsal-notice').waitFor();
 assert.equal(await page.locator('#portal-nav').isVisible(),true,'test uses the shared viewer navigation');
 assert.equal(await page.locator('.result-card').count(),0,'LIVE does not show archived examples on the first screen');
 assert.equal(await reaction.count(),1);
 assert.equal(await reaction.getByRole('button',{name:'❤️ Верю в команду',exact:true}).getAttribute('aria-pressed'),'false','test never reuses a real choice');
 await detail('Составы').click();
 await page.locator('.fan-court-zone').first().waitFor({state:'attached'});
 assert.equal(await page.locator('.fan-court-zone').count(),12);
 await feed({schema:1,team:'ТЕСТ · Синие',updatedAt:Date.now()+1,match:{...final,id:trial.id,opponent:trial.opponent},schedule:[],archive:[]});
 await page.locator('.fan-final').waitFor();
 assert.equal(await page.locator('.fan-final .fan-sparks').count(),0,'reduced motion suppresses decorative particles');
 assert.deepEqual(error,[]);
 await page.close();
 console.log('WEBKIT MATCH CENTRE 10.2 PASS: public timeline/sets/replay, live court, TV overlay/stale/timeout, reduced-motion and isolated test route.');
}
