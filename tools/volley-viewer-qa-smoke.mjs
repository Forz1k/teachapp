/* Browser checks against the isolated static release. No external API or real portraits. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium,webkit} from 'playwright';
const web=process.env.VOLLEY_LAB_BROWSER==='webkit';
const port=spawn(process.execPath,['tools/volley-lab/serve.mjs',process.argv[2]||'', '0'],{stdio:['ignore','pipe','inherit']});
let browser;
try{
 const [ready]=await once(port.stdout,'data');
 const origin=String(ready).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
 assert.ok(origin,String(ready));
 browser=web?await webkit.launch():await chromium.launch(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN,args:['--no-sandbox','--disable-dev-shm-usage']}:undefined);
 for(const width of [320,390,1440]){
  const context=await browser.newContext({viewport:{width,height:900},locale:'ru-RU',timezoneId:'America/New_York',serviceWorkers:'block'});
  const remote=[],errors=[];
  context.on('request',req=>{if(!req.url().startsWith(origin+'/')&&/^https?:/.test(req.url()))remote.push(req.url());});
  const page=await context.newPage();page.on('pageerror',err=>{errors.push(err.message);console.error(err.message);});
  page.setDefaultTimeout(7500);
  await page.goto(origin+'/live/?lab-view=upcoming');
  const nav=page.locator('#portal-nav');
  await nav.locator('button:visible').first().waitFor();
  assert.equal(await nav.locator('button:visible').count(),4);
  assert.equal(await page.getByText('Карточка встречи',{exact:true}).count(),0);
  const calendar=page.getByRole('button',{name:'В календарь',exact:true});
  await calendar.waitFor();
  await page.getByText(/· Челябинск$/).first().waitFor();
  if(width===1440){
   const download=page.waitForEvent('download');await calendar.click();
   assert.equal((await download).suggestedFilename(),'teachapp-match.ics');
  }
  assert.equal(await page.getByRole('heading',{name:'Форма команды',exact:true}).count(),0);
  for(const name of ['Главная','Матчи','Турниры','Команда']){
   const item=nav.getByRole('button',{name,exact:true});
   await item.hover();
   assert.equal(await item.evaluate(n=>n.matches(':hover')),true);
   await item.focus();await item.press('Enter');
   assert.equal(await item.getAttribute('aria-current'),'page');
   await page.waitForFunction(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
   if(name==='Матчи'){
    const sub=page.getByRole('navigation',{name:'Разделы матчей'});
    assert.equal(await sub.getByRole('button',{name:'Сейчас',exact:true}).count(),0);
    for(const label of ['Завершённые','Предстоящие']){
     await sub.getByRole('button',{name:label}).hover();
     await sub.getByRole('button',{name:label}).click();
     assert.equal(await sub.getByRole('button',{name:label}).getAttribute('aria-current'),'page');
    }
   }
  }
  await page.getByRole('heading',{name:'Гимназия №26',exact:true}).waitFor();
  const prof=page.getByRole('button',{name:/Профиль.*Спортсменка стенда/});
  await prof.hover();await prof.click();
  await page.getByRole('heading',{name:'Спортсменка стенда',exact:true}).waitFor();
  await page.getByRole('button',{name:'← К составу'}).press('Enter');
  assert.equal(await prof.evaluate(n=>n===document.activeElement),true);
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  console.log(`${web?'WebKit':'Chromium'} ${width}px: 4 navigation actions via keyboard + hover, schedule/results states, roster/profile navigation & focus, no horizontal overflow/JS errors/external requests`);
  if(width===320){
   await page.evaluate(()=>document.documentElement.style.fontSize='200%');
   const layout=await page.evaluate(()=>{
    const nav=document.querySelector('[data-club-compact]');
    const labels=[...nav.querySelectorAll('button:not([hidden])')];
    const inside=labels.every(button=>{const r=document.createRange();r.selectNodeContents(button);
     const outer=button.getBoundingClientRect();
     return [...r.getClientRects()].every(text=>text.left>=outer.left-1&&text.right<=outer.right+1);
    });
    return {inside,overflow:document.documentElement.scrollWidth>innerWidth+1};
   });
   assert.deepEqual(layout,{inside:true,overflow:false});
   await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
  }
  if(width===1440)await portraits(page,origin);
  await context.close();
 }
}finally{
 await browser?.close();
 if(port.exitCode===null){port.kill();await once(port,'exit');}
}
async function portraits(page,origin){
 const id='qa_profile_of_sports',portrait= '/api/player-publication/qa_team_synthetic/'+id+'/portrait/1/qa_photo_synthetic';
 const row={number:2,name:'Игрок проверки',profile:id,photo:portrait,stats:{points:7}};
 const first={number:1,name:'Другой игрок',profile:'qa_other_profile_key'};
 let consent=true,denyProfile=false,stall=null,rosterCalls=0;
 const endpoint=(url,path)=>url.pathname===path||url.searchParams.get('path')===path;
 const rosterPath='/api/player-publication/roster', profilePath='/api/player-publication/profile/'+id;
 const docState=(hidden)=>page.evaluate(value=>{window.qaHidden=value;document.dispatchEvent(new Event('visibilitychange'));},hidden);
 await page.addInitScript(()=>{window.qaHidden=false;Object.defineProperty(document,'hidden',{get:()=>window.qaHidden});});
 await page.route(url=>endpoint(url,rosterPath),async route=>{
  rosterCalls++;
  if(stall)await stall;
  await route.fulfill({json:{players:consent?[first,row]:[{number:1},{number:2}],authoritative:true}});
 });
 await page.route(url=>endpoint(url,profilePath),route=>consent&&!denyProfile?route.fulfill({json:{...row,history:[]}}):route.fulfill({status:404}));
 await page.route('**'+portrait,route=>route.fulfill({
  contentType:'image/png',path:'icons/fan-pwa-192.png'
 }));
 await page.goto(origin+'/live/?lab-view=upcoming');
 await page.locator('#portal-nav [data-tab=players]').click();
 const thumbnail=page.locator('.squad-art img');
 await thumbnail.waitFor();
 await page.waitForFunction(()=>document.querySelector('.squad-art img')?.naturalWidth>0);
 const oldThumbnail=await thumbnail.elementHandle();
 await docState(true);assert.equal(await thumbnail.count(),1);
 let unstall;stall=new Promise(resolve=>{unstall=resolve;});
 const before=rosterCalls;
 const renewed=page.waitForResponse(r=>endpoint(new URL(r.url()),rosterPath)&&r.ok());
 await docState(false);
 await page.waitForFunction(()=>document.querySelector('.squad-art img')?.naturalWidth>0);
 assert.equal(await thumbnail.evaluate((n,prior)=>n===prior,oldThumbnail),true);
 unstall();stall=null;
 await renewed;assert.ok(rosterCalls>before);
 const button=page.getByRole('button',{name:/Профиль.*Игрок проверки/});
 await button.click();
 const profile=page.getByRole('heading',{name:'Игрок проверки',exact:true});
 await profile.waitFor();
 const oldProfile=await profile.elementHandle();
 await docState(true);assert.equal(await profile.count(),1);
 const profileRead=page.waitForResponse(r=>endpoint(new URL(r.url()),profilePath)&&r.ok());
 await docState(false);
 await profileRead;
 assert.equal(await profile.evaluate((n,prior)=>n===prior,oldProfile),true);
 assert.equal(await page.getByRole('tablist',{name:'Разделы профиля'}).count(),0);
 await page.getByRole('button',{name:'← К составу'}).press('Enter');
 assert.equal(await button.evaluate(n=>n===document.activeElement),true);
 await button.press('Enter');await profile.waitFor();
 // Simulate a throttled browser clock: the old image must be gone even
 // when the timeout itself has not yet fired, and before the next response.
 let release;stall=new Promise(resolve=>{release=resolve;});
 const afterExpiry=page.waitForResponse(r=>endpoint(new URL(r.url()),profilePath)&&r.ok());
 await docState(true);
 await page.evaluate(()=>{const realNow=Date.now.bind(Date);Date.now=()=>realNow()+16000;});
 await docState(false);
 assert.equal(await page.locator('img[src*="/portrait/"]').count(),0);
 release();stall=null;
 await afterExpiry;await profile.waitFor();
 // Revoke between the successful roster request and the scoped profile
 // request, while focus is still inside the profile.
 denyProfile=true;
 await page.getByRole('button',{name:'← К составу'}).focus();
 await docState(true);await docState(false);
 await profile.waitFor({state:'detached'});
 assert.equal(await page.locator('img[src*="/portrait/"]').count(),0);
 assert.equal(await button.count(),0);
 assert.equal(await page.getByRole('button',{name:/Профиль.*Другой игрок/}).count(),1);
 assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Игроки');
 denyProfile=false;
 await docState(true);await docState(false);
 await button.press('Enter');await profile.waitFor();
 await page.getByRole('button',{name:'← К составу'}).focus();
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await profile.waitFor({state:'detached'});
 assert.equal(await page.evaluate(()=>document.activeElement?.matches('.viewer-offline-summary')),true);
 assert.equal(await page.locator('img[src*="/portrait/"]').count(),0);
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await button.press('Enter');await profile.waitFor();
 consent=false;
 await docState(true);await docState(false);
 await profile.waitFor({state:'detached'});
 assert.equal(await page.locator('img[src*="/portrait/"]').count(),0);
 assert.equal(await page.locator('[data-public-fields=number]').count(),2);
 console.log('Portrait: stable brief return, original focus for the second player, hidden beyond lease, restored after fresh approval, removed with identity after revocation');
}
