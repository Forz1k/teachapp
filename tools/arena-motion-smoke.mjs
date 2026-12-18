import assert from 'node:assert/strict';

export async function checkArenaMotion(context,origin,{
 capture=async()=>{},width=2560,height=1440,
}={}){
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 await context.addInitScript(()=>{
  window.EventSource=class{
   constructor(){window.__arenaSource=this;this.events=new Map();setTimeout(()=>this.onopen?.(),0);}
   addEventListener(name,fn){this.events.set(name,fn);}
   close(){}
   feed(data){this.events.get('put')?.({type:'put',data:JSON.stringify({path:'/',data})});}
  };
 });
 const page=await context.newPage(),errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 // The home hero only keeps the final scoreboard on the local match day.
 // Keep this same-day fixture independent of CI running around midnight.
 const now=await page.evaluate(()=>new Date(2026,11,5,12).getTime());
 await page.clock.setFixedTime(new Date(now));
 const next={id:'fixture',opponent:'Длинное название команды соперника',startAt:now+121020000};
 const rows=[
  {id:'result_sweep',opponent:'Лицей 102',startedAt:now-86400000,setsWon:{ours:3,theirs:0},sets:[{ours:25,theirs:8},{ours:25,theirs:11},{ours:25,theirs:14}]},
  {id:'result_win',opponent:'Школа 94',startedAt:now-172800000,setsWon:{ours:3,theirs:1},sets:[{ours:25,theirs:16},{ours:19,theirs:25},{ours:25,theirs:15},{ours:25,theirs:21}]},
  {id:'result_loss',opponent:'Школа 73',startedAt:now-259200000,setsWon:{ours:0,theirs:3},sets:[{ours:10,theirs:25},{ours:17,theirs:25},{ours:16,theirs:25}]},
  {id:'result_two',opponent:'Спортивная школа',startedAt:now-345600000,setsWon:{ours:2,theirs:0},sets:[{ours:25,theirs:9},{ours:25,theirs:18}]}
 ];
 const snap=(over={})=>({schema:1,team:'Гимназия №26',updatedAt:now,schedule:[next],archive:rows,...over});
 const feed=v=>page.evaluate(value=>window.__arenaSource.feed(value),v);
 try{
  await page.setViewportSize({width,height});
  await page.goto(origin+'/live/index.html');await page.waitForFunction(()=>window.__arenaSource);
  await feed(snap());
  const club=page.locator('.v26-design-banner[data-art=home]');
  await club.getByRole('heading',{name:'Болей за своих',exact:true}).waitFor();
  const nextCard=club.locator('.v26-design-next');
  await nextCard.getByRole('heading',{name:'Следующий матч',exact:true}).waitFor();
  assert.equal(await nextCard.locator('.v26-design-rivals strong').last().textContent(),next.opponent);
  assert.equal(await nextCard.locator('.v26-design-rivals strong').first().textContent(),'Гимназия №26');
  const card=nextCard.getByRole('link',{name:/^Матч-центр(?:\s*→)?$/u});
  assert.equal(new URL(await card.getAttribute('href'),origin).searchParams.get('fixture'),next.id);
  assert.match(await page.locator('#fan-brand-mark').getAttribute('src'),/fan-crest\.svg$/);
  await page.locator('#fan-brand-mark').evaluate(img=>img.decode());
  assert.match(await nextCard.locator('.team-icon img').first().getAttribute('src'),/fan-crest\.svg$/);
  const timers=nextCard.locator('.clock strong');
  await timers.first().waitFor();
  const clock=await timers.evaluateAll(nodes=>nodes.map(n=>{
   const style=getComputedStyle(n),box=n.getBoundingClientRect(),card=n.closest('.v26-design-next').getBoundingClientRect();
   return {size:parseFloat(style.fontSize),numerals:style.fontVariantNumeric,
    fits:box.width>0&&box.left>=card.left&&box.right<=card.right&&box.top>=card.top&&box.bottom<=card.bottom};
  }));
  assert.ok(clock.length>=3&&clock.every(n=>n.size>=15&&n.numerals.includes('tabular-nums')&&n.fits),'compact 2K countdown is visible, readable, tabular and contained in its only fixture card');
  assert.ok(await page.locator('#portal').evaluate(n=>n.getBoundingClientRect().width>=1650),'2K canvas uses the desktop width');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body,'::before').animationName),'arena-lights');
  await capture(page,'prematch-2k');
  assert.equal(await page.locator('.result-card.arena-sweep').count(),1);
  const sweep=page.locator('.result-card.arena-sweep');
  assert.equal(await sweep.locator('.result-total strong').textContent(),'3:0');
  await sweep.scrollIntoViewIfNeeded();
  await sweep.locator('.arena-flames[data-on-stage]').waitFor();
  assert.equal(await sweep.locator('.arena-flames svg').first().evaluate(n=>getComputedStyle(n).animationName),'arena-flame');
  await capture(page,'results-2k');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body,'::before').animationName),'none');
  assert.equal(await sweep.locator('.arena-flames svg').first().evaluate(n=>getComputedStyle(n).animationName),'none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:320,height:820});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'no mobile horizontal overflow');
  const match={id:'arena_match',opponent:'Гости',startedAt:now-60000,status:'live',set:2,sets:[{ours:25,theirs:19}],setsWon:{ours:1,theirs:0},score:{ours:10,theirs:7},serve:'ours'};
  await feed(snap({match,schedule:[]}));
  const heart=page.getByRole('button',{name:'❤️ Верю в команду',exact:true});
  await heart.click();
  assert.equal(await heart.getAttribute('aria-pressed'),'true');
  await heart.locator('.arena-reaction-burst').waitFor({state:'attached'});
  assert.equal(await heart.locator('.arena-reaction-burst i').count(),7);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'reaction motion cannot overflow mobile');
  await capture(page,'reactions-phone');
  await page.emulateMedia({reducedMotion:'reduce'});
  const cheer=page.getByRole('button',{name:'👏 Вперёд!',exact:true});
  await cheer.click();assert.equal(await cheer.getAttribute('aria-pressed'),'true');
  assert.equal(await cheer.locator('.arena-reaction-burst').count(),0);
  await feed(snap({schedule:[],match:{...match,status:'finished',sets:rows[0].sets,setsWon:{ours:3,theirs:0}}}));
  await page.locator('.arena-sweep-hero .arena-flames').waitFor();
  assert.equal(await page.locator('.arena-reaction').count(),0);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
 console.log('WEBKIT ARENA PASS: 2K scale and crest, true 3:0 only, LIVE reactions, 320px and reduced motion');
}
