import {webkit,chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
const root=resolve(process.argv[2]||process.cwd());
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname.replace(/\/$/,'/index.html'));
  if(!path.startsWith(root+sep))throw Error('wrong path');
  const bytes=await readFile(path);res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const desktop=Boolean(process.env.CHROME_BIN);
const browser=desktop?await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--no-sandbox']}):await webkit.launch();
try{
 const ctx=await browser.newContext(desktop?{viewport:{width:1440,height:940},reducedMotion:'reduce'}:{...devices['iPhone 13'],reducedMotion:'reduce'});
 const page=await ctx.newPage(), requests=[],errors=[];
 await page.addInitScript(()=>{
  const request=window.fetch.bind(window);
  window.__photoProbes=[];
  window.fetch=(input,init)=>{
   const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.href);
   if(url.origin==='https://live.myteachapp.ru'&&url.pathname==='/api/player-publication/capability'){
    window.__photoProbes.push(init?.method??'GET');
    return Promise.reject(new TypeError('Simulated cross-origin capability failure'));
   }
   return request(input,init);
  };
 });
 page.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',r=>{
  const q=r.request(),url=new URL(q.url());
  if(url.origin===origin||url.protocol==='blob:'||url.protocol==='data:')return r.continue();
  requests.push([q.method(),url.pathname]);
  // Mirrors the user-facing symptom: capability is not readable cross-origin.
  return r.abort('failed');
 });
 await page.goto(origin+'/index.html');await page.locator('.workspace-nav').waitFor();
 const ids=await page.evaluate(async()=>{
  const C=await import('./js/coach.js'),{primaryPortal}=await import('./js/public-portal.js');
  const team=await C.saveTeam({name:'Демо команда'}),player=await C.savePlayer({teamId:team.id,name:'Демо взрослая спортсменка',number:8,position:'outside'});
  await C.savePlayer({teamId:team.id,name:'Демо запасная',number:15,position:'universal'});
  localStorage.setItem('teachapp:public-portal:'+team.id,JSON.stringify({...primaryPortal,enabled:false,team:team.name}));
  return {team:team.id,person:player.id};
 });
 await page.getByRole('button',{name:'Тренер',exact:true}).click();
 await page.locator('.workspace-nav .cs-nav-roster').click();
 await page.locator('.cs-player').filter({hasText:'Демо взрослая спортсменка'}).click();
 const profile=page.locator('.cs-workspace-page[data-page=profile]');await profile.waitFor();
 await profile.getByText('Публикация и разрешения',{exact:true}).click();
 const local=profile.getByRole('button',{name:'Согласие (локально): нет',exact:true});
 await local.waitFor();assert.equal(await local.isEnabled(),true);
 await profile.getByText('Публичный статус не удалось проверить. Изменения на сайт не передаются.',{exact:true}).waitFor();
 await local.click();await page.getByRole('button',{name:'Да, разрешение есть',exact:true}).click();
 await profile.getByRole('button',{name:'Согласие (локально): есть',exact:true}).waitFor();
 const read=()=>page.evaluate(async({team,person})=>{const db=await import('./js/db.js'),D=await import('./js/public-player-preview.js');return D.playerPublicationPermissionDrafts(db).read(team,person);},ids);
 assert.equal(await read(),true);
 assert.equal(requests.some(([method,path])=>method==='POST'||path.endsWith('/coach')),false);
 // A separate photo entry point chooses the opened player, not the next roster row.
 await profile.getByRole('button',{name:'Фото игрока',exact:true}).click();
 const panel=page.locator('.sheet.show .th-portraits');await panel.waitFor();
 await panel.getByText('Нет локальной фотографии.',{exact:true}).waitFor();
 assert.match(await panel.getByLabel('Игрок',{exact:true}).locator('option:checked').innerText(),/№8 · Демо взрослая/);
 const png=await page.evaluate(()=>{const n=document.createElement('canvas');n.width=640;n.height=640;const c=n.getContext('2d');
  c.fillStyle='#A23366';c.fillRect(0,0,640,640);c.fillStyle='#fefefe';c.beginPath();c.arc(320,180,95,0,Math.PI*2);c.fill();return n.toDataURL('image/png').split(',')[1];});
 await panel.locator('input[type=file]').setInputFiles({name:'synthetic-local.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await panel.getByText('Предпросмотр готов. Исходник не будет сохранён.',{exact:true}).waitFor();
 const frame=k=>panel.locator('[data-crop-slot="'+k+'"]');
 const y=k=>frame(k).getAttribute('data-crop-y');
 const yStart=await y('chip'),profileY=await y('profile'),awardY=await y('award');
 const chip=frame('chip');await chip.scrollIntoViewIfNeeded();
 const box=await chip.boundingBox();assert.ok(box.height>32);
 if(desktop){
  const x=box.x+box.width/2,start=box.y+box.height/2;
  await page.mouse.move(x,start);await page.mouse.down();await page.mouse.move(x,start-16,{steps:5});await page.mouse.up();
 }else await chip.press('ArrowUp');
 assert.ok(Number(await y('chip'))>Number(yStart));
 assert.equal(await y('profile'),profileY);assert.equal(await y('award'),awardY);
 await panel.getByRole('button',{name:'Увеличить · MVP',exact:true}).click();
 assert.equal(await frame('award').getAttribute('data-crop-zoom'),'110');
 assert.equal(await frame('profile').getAttribute('data-crop-zoom'),'100');
 const action=frame('action');
 if(desktop){
  const cdp=await ctx.newCDPSession(page);await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await action.scrollIntoViewIfNeeded();
  const box=await action.boundingBox(),x=Math.round(box.x+box.width/2),pivot=Math.round(box.y+box.height/2);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:pivot}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:pivot+16}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
 }else await action.press('ArrowDown');
 assert.ok(Number(await y('action'))<20);
 if(process.env.PHOTO_TEST_SCREENSHOT)await panel.screenshot({path:process.env.PHOTO_TEST_SCREENSHOT});
 const positionBeforeSave=await y('chip');
 const save=panel.getByRole('button',{name:'Сохранить локально',exact:true});assert.equal(await save.isEnabled(),false);
 await panel.getByLabel('Есть основание хранить этот портрет локально. Эта отметка не разрешает публикацию.',{exact:true}).check();
 await save.click();try{await panel.getByText('Сохранено только в этом браузере. На сайт ничего не отправлено.',{exact:true}).waitFor({timeout:16000});}catch(e){console.error('SAVE STATUS:',await panel.getByRole('status').allTextContents());throw e;}
 await panel.getByRole('button',{name:'Назад',exact:true}).click();await panel.waitFor({state:'hidden'});
 await page.waitForFunction(()=>{const n=document.querySelector('.cs-profile-portrait img');return n?.complete&&n.naturalWidth===512;});
 assert.equal(await read(),true);
 await profile.getByRole('button',{name:'Фото игрока',exact:true}).click();
 await panel.getByText('Локальный портрет сохранён.',{exact:true}).waitFor();
 const saved=await page.evaluate(async({team,person})=>{
  const C=await import('./js/coach.js'),P=await import('./js/coach-portraits.js');
  const {data}=await C.loadCoachTeamScope(team,'portraits'),t=data.coachTeams[0],x=data.coachPlayers.find(p=>p.id===person);
  const item=await P.coachPortraitRepository({permitted:()=>true}).read(t,x);
  return {crops:item.frameCrops,frames:Object.keys(item.frames)};
 },ids);
 assert.deepEqual(saved.frames,['chip','action','award']);assert.equal(saved.crops.chip.y,Number(positionBeforeSave));
 assert.equal(saved.crops.award.zoom,110);assert.equal(saved.crops.profile.y,Number(profileY));
 await panel.getByRole('button',{name:'Удалить локальную копию',exact:true}).click();
 await page.getByRole('button',{name:'Удалить',exact:true}).click();
 await panel.getByText('Локальный портрет удалён.',{exact:true}).waitFor();
 await panel.getByRole('button',{name:'Назад',exact:true}).click();await panel.waitFor({state:'hidden'});
 assert.equal(await profile.locator('.cs-profile-portrait img').count(),0);
 assert.equal(requests.some(([method,path])=>method==='POST'||path.endsWith('/coach')),false);
 assert.ok((await page.evaluate(()=>window.__photoProbes)).includes('GET'));
 assert.deepEqual(errors,[]);
 console.log('PHOTO PROFILE '+(desktop?'CHROMIUM':'WEBKIT')+' PASS: capability failure, local-only consent, exact athlete, individual framing, separate confirmation, save and delete; zero outside connections or publication commands.');
 await ctx.close();
}finally{await browser.close();server.close();server.closeAllConnections();}
