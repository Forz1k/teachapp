import assert from 'node:assert/strict';

export async function checkMobileJournal(context,origin,{swipe:trustedSwipe}={}){
 const nav=page=>page.locator('.workspace-nav'),heading=page=>page.locator('.journal-topbar .chip.class-name-pill');
 const page=await context.newPage();
 await page.goto(origin+'/index.html');await nav(page).waitFor();
 const ids=await page.evaluate(async()=>{
  const S=await import('/js/store.js'),a=await S.addClass('6-2'),b=await S.addClass('7-5');
  for(let i=1;i<=27;i++)await S.addStudent(b.id,`Тестовый Ученик ${i}`,i);
  const date=S.currentTrimester().from;
  for(let slot=1;slot<=12;slot++)await S.addLesson(b.id,date,null,'',{slot,time:'09:00'});
  return {a:a.id,b:b.id};
 });
 await nav(page).getByRole('button',{name:'Классы',exact:true}).tap();
 await page.locator('.class-card').filter({hasText:'7-5'}).tap();
 await page.waitForFunction(()=>document.querySelector('.journal-topbar .chip.class-name-pill')?.textContent.includes('7-5'));
 const grid=page.locator('.journal-grid');
 await grid.waitFor();
 assert.ok(await grid.evaluate(w=>w.scrollWidth>w.clientWidth));
 assert.equal(await grid.evaluate(w=>w.scrollHeight-w.clientHeight),0,'All pupil rows must be on the page, not in an inner vertical scroll');
 assert.match(await grid.evaluate(w=>getComputedStyle(w).touchAction),/pan-y/);
 const sheet=page.locator('.sheet.show');
 const shellFits=async()=>{
  await sheet.waitFor();
  const actual=await sheet.evaluate(node=>({
   overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
   sheetOverflow:node.scrollWidth-node.clientWidth,
   x:node.scrollLeft,vertical:getComputedStyle(node).overflowY,
  }));
  assert.ok(actual.overflow<=1&&actual.sheetOverflow<=1&&actual.x===0&&actual.vertical==='auto',JSON.stringify(actual));
  await page.locator('.sheet-backdrop').tap({position:{x:12,y:12}});
  await sheet.waitFor({state:'hidden'});
 };
 await grid.locator('tbody .name-cell').first().tap();await shellFits();
 await grid.locator('tbody td.cell').first().tap();await shellFits();
 await grid.locator('.journal-lesson-head').first().tap();await shellFits();
 const touch=async (offsets)=>{
  if(trustedSwipe)return trustedSwipe(page,offsets);
  return grid.evaluate((w,moves)=>{
   const target=w.querySelector('tbody td.cell');
   // Some WebKit ports don't expose the Touch constructor. The synthetic events
   // verify the app's handler; the optional Chromium driver uses trusted browser input.
   const fire=(type,points)=>{
    const event=new Event(type,{bubbles:true,cancelable:true});
    Object.defineProperty(event,'touches',{value:points.map(([clientX,clientY],identifier)=>({clientX,clientY,identifier}))});
    return !target.dispatchEvent(event);
   };
   fire('touchstart',[[250,170]]);
   const cancelled=moves.map(([x,y])=>fire('touchmove',[[250+x,170+y]]));
   fire('touchend',[]);
   return cancelled;
  },offsets);
 };
 await grid.evaluate(w=>{w.scrollLeft=0;window.scrollBy(0,w.getBoundingClientRect().top-105);});
 const y0=await grid.evaluate(w=>document.scrollingElement.scrollTop);
 const down=await touch([[-5,-6],[-12,-17],[-28,-55],[-55,-130]]);
 if(!trustedSwipe)assert.deepEqual(down,[false,false,false,false]);
 else await page.waitForFunction(before=>document.scrollingElement.scrollTop>before+25,y0);
 assert.equal(await grid.evaluate(w=>w.scrollLeft),0,'Vertical/diagonal swipe must not move date columns');
 if(!trustedSwipe){
  // Once a diagonal picks the vertical axis, a later horizontal tail cannot change it.
  assert.deepEqual(await touch([[-12,-13],[-90,-14]]),[false,false]);
  assert.equal(await grid.evaluate(w=>w.scrollLeft),0);
 }
 const across=await touch([[-6,0],[-20,-1],[-60,-3],[-105,-3]]);
 if(!trustedSwipe)assert.deepEqual(across,[false,true,true,true]);
 assert.ok(await grid.evaluate(w=>w.scrollLeft>=80),'Deliberate sideways swipe should move the dates');
 assert.equal(await sheet.count(),0,'Swiping must not open a cell');
 const last=grid.locator('tbody .name-cell').last();
 await last.scrollIntoViewIfNeeded();
 assert.match(await last.getAttribute('title'),/Ученик 27/);
 assert.equal(await grid.evaluate(w=>w.scrollTop),0,'Reaching the last pupil must use page scroll only');
 await last.tap();await shellFits();
 await page.getByRole('button',{name:'Следующие даты',exact:true}).tap();
 assert.ok(await grid.evaluate(w=>w.scrollLeft>130),'Date arrow should still work');
 await page.close();
 const reopened=await context.newPage();
 await reopened.goto(origin+'/index.html');await nav(reopened).waitFor();
 assert.match(await heading(reopened).textContent(),/7-5/);
 await heading(reopened).tap();
 await reopened.locator('.sheet.show .class-picker-row').filter({hasText:'6-2'}).tap();
 await reopened.waitForFunction(()=>document.querySelector('.journal-topbar .chip.class-name-pill')?.textContent.includes('6-2'));
 await reopened.close();
 const again=await context.newPage();
 await again.goto(origin+'/index.html');await nav(again).waitFor();
 assert.match(await heading(again).textContent(),/6-2/);
 // If backup or sync removed the class, do not use a stale pointer.
 await again.evaluate(async id=>{await (await import('/js/store.js')).deleteClass(id);},ids.a);
 await again.reload();await nav(again).waitFor();
 assert.match(await heading(again).textContent(),/7-5/);
 await again.close();
 console.log('MOBILE JOURNAL PASS: page-only vertical journal scroll, bounded student/grade/lesson sheets, axis lock, date controls, cold class restore and deleted-class fallback.');
}
