/* Browser proof against the production entry, with isolated synthetic fixtures. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {extname,join,resolve,sep} from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';

const root=resolve(process.argv[2]||process.cwd());
const output=resolve(process.env.TA_VOLLEY26_SHOTS||'artifacts/volley26-redesign');
const pw=await import(process.env.SPECTATOR_PLAYWRIGHT_PATH||'playwright');
const kind=process.env.SPECTATOR_BROWSER||'chromium';
const v2Baseline=process.env.TA_VOLLEY26_V2_BASELINE==='1';
const strengths=[1672,390];
const extended=process.env.TA_VOLLEY26_V3_EXTENDED!=='0';
const sizes=[[2560,1440],[1920,1080],[1672,941],[1440,900],[1280,800],[1024,768],[701,800],[700,800],[390,844],[360,800],[320,568]];
const selected=process.env.TA_VOLLEY26_SIZE?.split(',');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
 '.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.webmanifest':'application/manifest+json','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const file=resolve(root,'.'+decodeURIComponent(path.endsWith('/')?path+'index.html':path));
  if(!file.startsWith(root+sep))throw Error('Path');
  res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
  res.end(await readFile(file));
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
const browser=await pw[kind].launch(kind==='chromium'?{executablePath:process.env.CHROME_BIN,args:['--no-sandbox','--disable-dev-shm-usage']}:undefined);
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
const club='https://live.myteachapp.ru';
const profile='qaPublicProfile26',longProfile='qaPortraitLongProfile26';
const portraitPath=(key,asset)=>'/api/player-publication/qaSyntheticClub26/'+key+'/portrait/1/'+asset;
const photo=portraitPath(profile,'qaSyntheticAsset26'),photoHQ=portraitPath(profile,'qaSyntheticAssetHQ26');
const photoHQFail=portraitPath(profile,'qaFailedHQAsset26');
const corrupt=portraitPath('qaCorruptProfile26','qaCorruptAsset26');
const missing=portraitPath('qaMissingProfile26','qaMissingAsset26');
const forbidden=portraitPath('qaForbiddenProfile26','qaForbiddenAsset26');
// Anonymous, explicitly synthetic drawing. No real portrait, team logo, or photo data.
const svg=(w,h)=>'<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 256 320"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#1b2025"/><stop offset="1" stop-color="#535a62"/></linearGradient><linearGradient id="b" x2="1" y2="1"><stop stop-color="#63192e"/><stop offset="1" stop-color="#a63552"/></linearGradient></defs><rect width="256" height="320" fill="url(#a)"/><circle cx="128" cy="115" r="83" fill="#6c757a" opacity=".34"/><path d="M43 320v-43q0-59 61-74l24 17 24-17q61 15 61 74v43" fill="url(#b)"/><path d="M104 165h48v49l-24 18-24-18z" fill="#b8aa9d"/><ellipse cx="128" cy="126" rx="43" ry="55" fill="#c4b4a6"/><path d="M87 129q-13-67 41-67t41 67q-5-26-18-36-15 17-64 22z" fill="#282d33"/><path d="M145 255l-21 20-13-12" fill="none" stroke="#d3c2a8" stroke-width="4"/><text x="128" y="306" text-anchor="middle" fill="#fff" opacity=".68" font-size="12" font-family="sans-serif">СИНТЕТИЧЕСКИЙ ПОРТРЕТ</text></svg>';
await mkdir(output,{recursive:true});
const now=Date.now(),iso=new Date(now).toISOString().slice(0,10);
const teamNames=['Команда «Вектор»','Волейбольный клуб «Северное созвездие»','Спортивная школа «Новая Высота»','Команда «Орион»','Команда «Маяк»','Команда «Север»'];
const schedule=teamNames.slice(0,4).map((opponent,i)=>({
 id:'qa-fixture-v26-'+i,opponent,startAt:now+(8+168*i)*3600000,competition:'Проверочный турнир · Группа Б'
}));
const archive=[0,1,2,3,4,5].map(i=>({id:'qa-archive-v26-'+i,opponent:teamNames[(i+1)%teamNames.length],
 startedAt:now-(i+1)*86400000,setsWon:{ours:i%2?1:3,theirs:i%2?3:0},sets:i%2?
  [{ours:25,theirs:16},{ours:18,theirs:25},{ours:19,theirs:25},{ours:23,theirs:25}]:
  [{ours:25,theirs:16},{ours:25,theirs:18},{ours:25,theirs:17}]}));
const data={schema:1,team:'Гимназия №26',updatedAt:now,schedule,archive};
const groups=[[...teamNames.slice(3),'Команда «Линия»'],[data.team,...teamNames.slice(0,3)]];
const media={schema:1,news:[
 ['announcement','Неделя волейбола: расписание игр','Закрытая синтетическая проверка главной публикации.'],
 ['news','Тренировочная неделя','Материал только для визуального контроля карточек.'],
 ['result','Результаты тура','Синтетическая запись для проверки типа публикации.'],
 ['achievement','Итоги командной работы и межрегионального первенства','Синтетическая запись, не относящаяся к реальной команде.']
].map(([type,title,body],i)=>({publicId:'qa-post-'+i,type,title,body,date:iso})),
 tournament:{name:'Проверочный турнир',system:'groups',format:'volleyball',
 rows:groups.flatMap((group,g)=>group.map((name,i)=>({name,...(name===data.team?{own:true}:{}),
  place:i+1,group:g+1,played:3,won:3-i,draw:0,lost:i,points:(3-i)*3}))),
 games:groups.flatMap((group,g)=>group.slice(1).map((b,i)=>({round:i+1,group:g+1,a:group[0],b,date:iso,
  time:'13:00',venue:'Тестовая площадка',status:i<2?'finished':'scheduled',...(i<2?{score:'3:'+i}:{})})))
 }};
const court={version:1,left:'ours',ours:[7,11,1,13,9,4],theirs:[6,5,2,8,3,12]};
const moments=[];
let score={ours:13,theirs:11};
for(const [i,[side,kind,zone]] of [['theirs','kill',4],['ours','kill',4],['theirs','block',3],['ours','ace',1],['theirs','block',3],['ours','kill',4],
 ['ours','tip',2],['theirs','kill',4],['ours','ace',1]].entries()){
 const number=court[side][zone-1],before=score,after={...score,[side]:score[side]+1};score=after;
 moments.push({seq:i+26,set:1,kind,actor:side,winner:side,history:court,serve:side,before,after,clean:false,number,
  from:kind==='ace'?{side,zone}:null,to:kind==='ace'?{side:'theirs',zone:6}:null,author:{side,zone}});
}
const events=moments.map(m=>({set:m.set,score:m.after.ours+':'+m.after.theirs,side:m.winner,actor:m.actor,kind:m.kind,number:m.number}));
const stats=[...court.ours,2,6,8,10].map((number,i)=>({side:'ours',number,points:i===0?5:1,attack:i===0?3:1,tip:0,ace:i===0?2:0,block:0}))
 .concat([...court.theirs,1,4,7,9].map(number=>({side:'theirs',number,points:1,attack:1,tip:0,ace:0,block:0})));
const match={id:'qa-live-v26',opponent:schedule[0].opponent,competition:schedule[0].competition,startedAt:now,
 status:'live',set:1,score,setsWon:{ours:0,theirs:0},sets:[],serve:'ours',court,stats,events,
 courtMotion:{version:1,revision:35,transition:'rally',moments:moments.slice(-8)}};
const squadPlayers=[...court.ours,2,6,8,10].map(number=>({number}));
const approvedName='Тестовая спортсменка',namedOnly='Синтетическая Связующая',longName='Александра Северная-Волейбольская Константиновна',brokenName='Синтетическая Ошибка',missingName='Синтетическая Резервная';
squadPlayers[0]={number:7,name:approvedName,position:'setter',profile,photo,stats:{points:5,aces:2}};
squadPlayers[1]={number:11,name:namedOnly,position:'middle',stats:{blocks:3}};
squadPlayers[2]={number:1,profile:'qaForbiddenProfile26',photo:forbidden,stats:{points:1234}};
squadPlayers[3]={number:13,name:longName,position:'outside',stats:{points:14,attackKills:7}};
squadPlayers[4]={number:9,name:brokenName,photo:corrupt,position:'libero'};
squadPlayers[5]={number:4,name:missingName,photo:missing};
const fixtureNameCheck='.v26-side-fixture strong,.v26-side-fixture b,.v26-rail-match strong,.v26-season-rival b,.v26-design-rivals strong,.v26-standings td:nth-child(2),.v26-team-achievements :is(strong,b,h3),.volley-club-honors :is(strong,b,h3),.v26-achievements :is(strong,b,h3),.squad-caption h3,.tournament-team-cell strong,.v26-live-rail-row strong,.v26-feature-team strong,.v26-live-rail-match strong,.media-news h3,.media-news h4,.v5-fixture-name';
const checks=[];
try{
 for(const [width,height] of sizes.filter(([w,h])=>!selected||selected.includes(w+'x'+h))){
  const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block',isMobile:width<500,hasTouch:width<500,locale:'ru-RU',reducedMotion:'reduce'});
  page.setDefaultTimeout(7500);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  let revoked=false,slow=false,denyHQ=false;
  const portraitReads=[];
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin===club){
    if(url.pathname==='/api/player-publication/roster'){if(slow)await new Promise(r=>setTimeout(r,1050));return route.fulfill({status:200,json:{authoritative:true,players:revoked?[{number:7},...squadPlayers.slice(1)]:squadPlayers}});}
    if(url.pathname==='/api/player-publication/profile/'+profile){
     return revoked?route.fulfill({status:404}):route.fulfill({status:200,json:{profile,number:7,name:approvedName,position:'setter',photo,profilePhoto:denyHQ?photoHQFail:photoHQ,stats:{points:5,aces:2},history:[
      {date:iso,opponent:teamNames[1],score:'3:1',stats:{points:5,aces:2}}
     ]}});
    }
    if([photo,photoHQ,photoHQFail,corrupt,missing,forbidden].includes(url.pathname)){
     portraitReads.push(url.pathname);
     if(slow)await new Promise(r=>setTimeout(r,550));
     if(url.pathname===missing||url.pathname===forbidden||url.pathname===photoHQFail||revoked&&[photo,photoHQ].includes(url.pathname))return route.fulfill({status:404});
     if(url.pathname===corrupt)return route.fulfill({status:200,contentType:'image/svg+xml',body:'invalid QA payload'});
     return route.fulfill({status:200,contentType:'image/svg+xml',body:url.pathname===photoHQ?svg(512,640):svg(256,320)});
    }
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:404});
    const asset=await fetch(origin+url.pathname);
    return route.fulfill({status:asset.status,body:Buffer.from(await asset.arrayBuffer()),contentType:asset.headers.get('content-type')||'application/octet-stream'});
   }
   if(/^\/publicMedia\//.test(url.pathname))return route.fulfill({status:200,json:media,headers:{'Access-Control-Allow-Origin':club}});
   return route.abort();
  });
  await page.addInitScript(()=>{
   window.EventSource=class {
    listeners={};
    constructor(){window.pushVolley26=payload=>this.listeners.put?.({type:'put',data:JSON.stringify({path:'/',data:payload})});setTimeout(()=>{this.onopen?.();window.volleyStreamReady=true;},0);}
    addEventListener(name,fn){this.listeners[name]=fn;}
    close(){}
   };
  });
  const push=payload=>page.evaluate(value=>window.pushVolley26(value),{...payload,updatedAt:Date.now()});
  async function shot(key,{full=false,allowOverflow=false}={}){
   await page.evaluate(()=>document.fonts.ready);
   const state=await page.evaluate(()=>({width:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,wrong:/ESPORTS/i.test(document.body.innerText)}));
   if(state.width>state.client+1){
    const offenders=await page.evaluate(()=>[...document.querySelectorAll('body *')].map(n=>({tag:n.tagName,class:n.getAttribute('class'),right:Math.round(n.getBoundingClientRect().right)})).filter(n=>n.right>innerWidth+1).slice(0,12));
    checks.push({width,height,screen:'overflow-'+key,state,offenders});
   }
   if(!v2Baseline&&!allowOverflow)assert.ok(state.width<=state.client+1,`${key} ${width}: ${JSON.stringify(state)}`);
   assert.equal(state.wrong,false);
   await page.locator('img[loading=lazy]').evaluateAll(nodes=>nodes.forEach(n=>n.loading='eager'));
   await page.evaluate(async()=>{await Promise.all([...document.images].filter(n=>n.getBoundingClientRect().top<innerHeight*2).map(n=>n.decode().catch(()=>{})));});
   await page.screenshot({path:join(output,`${key}-${width}x${height}.png`),animations:'disabled',fullPage:full});
   checks.push({width,height,screen:key,overflow:state.width>state.client+1});
  }
  // Browser Range per Unicode rune measures glyph rows rather than scrollWidth only.
  // Single long words can break to preserve reflow. 1–2 letter fragments in a
  // row of a word with multiple fragments signal the reported severe defect.
  async function checkWords(key,selector=fixtureNameCheck){
   await page.evaluate(()=>document.fonts.ready);
   const report=await page.locator(selector).evaluateAll(nodes=>nodes.flatMap(node=>{
    if(!node.getClientRects().length||!node.textContent.trim())return [];
    const metrics=[],walk=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
    let text;
    while((text=walk.nextNode())){
     for(const token of text.textContent.matchAll(/\p{Script=Cyrillic}{4,}/gu)){
      const range=document.createRange(),rows=[];
      for(let i=0;i<token[0].length;i++){
       range.setStart(text,token.index+i);range.setEnd(text,token.index+i+1);
       const rect=range.getBoundingClientRect();
       if(rect.width<=0)continue;
       const row=rows.find(x=>Math.abs(x.y-rect.top)<2);
       if(row)row.count++;else rows.push({y:rect.top,count:1});
      }
      if(rows.length>1&&(rows.some(r=>r.count<3)||rows.length>=3&&rows.every(r=>r.count<=4)))metrics.push({word:token[0],parts:rows.map(r=>r.count)});
     }
    }
    return [{text:node.textContent.trim(),box:Math.round(node.getBoundingClientRect().width),source:[node,node.parentElement,node.parentElement.parentElement].map(n=>n.className||n.tagName).join(' < '),metrics}];
   }));
   const violations=report.filter(r=>r.metrics.length);
   checks.push({width,height,screen:'semantic-'+key,examined:report.length,violations});
   if(!v2Baseline)assert.deepEqual(violations,[],key+' '+width+'px has split Russian words: '+JSON.stringify(violations));
  }
  async function tabTo(locator,limit=25,key='Tab'){
   for(let i=0;i<=limit;i++){
    if(await locator.evaluate(n=>n===document.activeElement))return i;
    await page.keyboard.press(key);
   }
   throw Error('Keyboard could not reach '+locator);
  }
  async function crop(locator,key){
   await locator.scrollIntoViewIfNeeded();
   for(let tries=0;;tries++){
    try{
     await locator.screenshot({path:join(output,key+'-'+width+'x'+height+'.png'),animations:'disabled'});
     break;
    }catch(error){
     if(tries>=2||!/not attached|detached/i.test(error.message))throw error;
    }
   }
   checks.push({width,height,screen:key,detail:true});
  }
  await page.goto(club+'/live/');await page.waitForFunction(()=>window.volleyStreamReady===true);
  await push(data);await page.locator('.v26-design-next,.day-stage').first().waitFor();
  await shot('home-upcoming');
  await checkWords('home-upcoming');
  if(extended&&strengths.includes(width))await shot('home-upcoming-full',{full:true});
  const menu=page.locator('#volley26-menu'),nav=page.locator('#portal-nav');
  const mobileMenu=await menu.isVisible();
  const openMenu=async()=>{
   if(!mobileMenu)return;
   assert.equal(await menu.getAttribute('aria-expanded'),'false');
   if(extended&&strengths.includes(width)){await menu.focus();await page.keyboard.press('Enter');}else await menu.click();
   assert.equal(await menu.getAttribute('aria-expanded'),'true');
   await nav.waitFor();
  };
  if(mobileMenu){
   assert.ok(width<=700);
   assert.equal(await nav.isVisible(),false);
   await openMenu();
   if(extended&&strengths.includes(width))await tabTo(nav.getByRole('button',{name:'Главная',exact:true}),8,'Shift+Tab');
   else await nav.getByRole('button',{name:'Главная',exact:true}).focus();
   await page.keyboard.press('Escape');
   assert.equal(await nav.isVisible(),false);
   assert.equal(await menu.getAttribute('aria-expanded'),'false');
   assert.equal(await menu.evaluate(n=>n===document.activeElement),true);
  }
  async function headerGeometry(phase){
   const overlap=await page.evaluate(()=>{
    const elements=['.top .brand','#connection','#volley26-menu','#volley26-support','#share'].flatMap(selector=>{
     const node=document.querySelector(selector);
     if(!node||node.hidden||getComputedStyle(node).visibility==='hidden'||!node.getClientRects().length)return [];
     const r=node.getBoundingClientRect();
     return [{selector,left:r.left,right:r.right,top:r.top,bottom:r.bottom}];
    });
    return elements.flatMap((a,i)=>elements.slice(i+1).flatMap(b=>{
     const w=Math.min(a.right,b.right)-Math.max(a.left,b.left),h=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
     return w>1&&h>1?[{a:a.selector,b:b.selector,w:Math.round(w),h:Math.round(h)}]:[];
    }));
   });
   checks.push({width,height,screen:'header-'+phase,overlap});
   if(process.env.TA_VOLLEY26_REQUIRE_FOLD==='1')assert.deepEqual(overlap,[],width+'px '+phase+' header controls overlap');
  }
  await headerGeometry('upcoming');
  {
   assert.equal(await page.locator('#brand-team').textContent(),'VOLLEY26');
   assert.match(await page.locator('#brand-context').textContent(),/Челябинск/);
   assert.match(await page.locator('#fan-brand-mark').getAttribute('src'),/fan-crest\.svg$/);
   const screens=[
    ['matches','Матчи','.v26-page-columns'],
    ['team','Команда','.v26-design-banner[data-art=teams]'],
    ['tournament','Турнир','.tournament-public-table'],
    ['media','Медиа','.media-news'],
    ['about','О команде','.v26-about-identity']
   ];
   for(const [key,label,selector] of screens){
    const button=page.locator('#portal-nav').getByRole('button',{name:label,exact:true,includeHidden:true});
    if(width===1672&&key==='matches'){
     await button.hover();await shot('nav-hover');
    }
    await openMenu();
    await button.click();await page.locator(selector).first().waitFor();
    await page.evaluate(()=>window.scrollTo(0,0));
    assert.equal(await button.getAttribute('aria-current'),'page');
    if(key==='team'){
     const squad=page.locator('#volley-published-roster');
     const named=n=>squad.locator('.squad-card').filter({has:page.locator('h3').filter({hasText:n})});
     await named(approvedName).waitFor();
     assert.equal(await squad.locator('.squad-card').count(),squadPlayers.length);
     const cards={approved:named(approvedName),nameOnly:named(namedOnly),private:squad.locator('.squad-card[data-public-fields=number]').filter({hasText:/№ 1$/u}).first(),long:named(longName),broken:named(brokenName),missing:named(missingName)};
     await cards.approved.scrollIntoViewIfNeeded();
     await squad.locator('img[loading=lazy]').evaluateAll(nodes=>nodes.forEach(n=>n.loading='eager'));
     await cards.approved.locator('.squad-art.has-photo').waitFor();
     await page.evaluate(()=>window.scrollTo(0,0));
     await cards.broken.locator('img').waitFor({state:'detached'});
     await cards.missing.locator('img').waitFor({state:'detached'});
     const privateText=(await cards.private.textContent()).trim();
     assert.equal(privateText,'№ 1');assert.equal(await cards.private.locator('img,button,.squad-caption,.squad-stats').count(),0);
     assert.equal(await cards.nameOnly.locator('img').count(),0);
     assert.equal(await cards.long.locator('h3').getAttribute('title'),longName);
     assert.ok(!portraitReads.includes(forbidden),'number-only row must never attempt portrait request');
     if(extended&&strengths.includes(width)){
      await cards.approved.evaluate(node=>{window.qaRosterStableCard=node;});
      const repeat=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/player-publication/roster'&&r.status()===200);
      await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
      const response=await repeat;await response.finished();
      // Let the already-fulfilled response's async JSON parse/render settle.
      await page.waitForTimeout(100);
      const stable=await cards.approved.evaluate(node=>node===window.qaRosterStableCard);
      checks.push({width,height,screen:'portrait-same-authority-refresh',stable});
      if(!v2Baseline&&process.env.TA_VOLLEY26_V3_REQUIRE_ROSTER_STABILITY==='1')assert.equal(stable,true,'failed images must not refresh the whole consented roster');
     }
     const natural=await cards.approved.locator('img').evaluate(n=>({width:n.naturalWidth,height:n.naturalHeight,shape:getComputedStyle(n).objectFit}));
     assert.equal(natural.width,256);assert.equal(natural.height,320);assert.match(natural.shape,/^(cover|contain)$/u);
     await shot(key);
     await squad.getByText('Игроки',{exact:true}).waitFor();
     const honors=page.locator('.volley-club-honors').first();
     if(extended&&strengths.includes(width))await honors.waitFor();
     await checkWords(key);
     if(extended&&strengths.includes(width)){
      await shot(key+'-full',{full:true});
      await crop(honors,'long-name-achievement');
      for(const [state,card] of Object.entries(cards))await crop(card,'portrait-'+state);
      const button=cards.approved.getByRole('button',{name:/Профиль/});
      await button.focus();await page.keyboard.press('Enter');
      await squad.getByRole('heading',{name:approvedName,exact:true}).waitFor();
      const high=squad.locator('.volley-profile-picture img');
      await squad.locator('.volley-profile-picture.v3-has-photo').waitFor();
      assert.equal(await high.evaluate(n=>n.naturalWidth),512);
      const tab=squad.getByRole('tab',{name:'Обзор',exact:true});
      await tab.focus();await page.keyboard.press('ArrowRight');
      assert.equal(await squad.getByRole('tab',{name:'Статистика',exact:true}).getAttribute('aria-selected'),'true');
      await shot('portrait-profile-hq',{full:true});
      await squad.getByRole('button',{name:/К составу/}).click();
      await cards.approved.waitFor();
      denyHQ=true;
      await cards.approved.getByRole('button',{name:/Профиль/}).click();
      await squad.locator('.volley-profile-picture.v3-has-photo').waitFor();
      await page.waitForFunction(()=>document.querySelector('#volley-published-roster .volley-profile-picture img')?.naturalWidth===256);
      assert.ok(portraitReads.includes(photoHQFail),'fallback must follow a failed distinct authorized HQ derivative');
      await shot('portrait-profile-hq-fallback');
      await squad.getByRole('button',{name:/К составу/}).click();
      assert.ok(portraitReads.includes(corrupt)&&portraitReads.includes(missing),'both broken and missing fixtures must attempt decoding');
     }
     revoked=true;
     await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
     await named(approvedName).waitFor({state:'detached'});
     const revokedCard=squad.locator('.squad-card[data-public-fields=number]').filter({hasText:/№ 7$/u}).first();
     assert.equal((await revokedCard.textContent()).trim(),'№ 7');
     assert.equal(await revokedCard.locator('img,button,.squad-caption,.squad-stats').count(),0);
     if(extended&&strengths.includes(width))await crop(revokedCard,'portrait-revoked');
    }else{
     await shot(key);
     await checkWords(key);
     if(extended&&strengths.includes(width))await shot(key+'-full',{full:true});
     if(extended&&strengths.includes(width)&&key==='matches'){
      await crop(page.locator('.v26-side-fixture,.v26-rail-match').filter({hasText:teamNames[0]}).first(),'long-name-calendar');
     }
     if(key==='tournament'){
      assert.ok(await page.locator('.tournament-jumps button').count()>=2);
      assert.ok(await page.locator('.tournament-public-table').count()>=2);
      assert.equal(await page.locator('.tournament-group[data-club] .tournament-standings-wrap .tournament-public-table .own-team').count(),1);
      if(width===1672||width===390){
       const link=page.locator('.tournament-jumps button').first();
       await link.click();
       assert.equal(await page.locator('.tournament-group-heading h3').first().evaluate(n=>n===document.activeElement),true);
       await shot('tournament-group-switch');
      }
     }
     if(key==='media'){
      const search=page.getByRole('searchbox',{name:'Поиск новостей',exact:true});
      await search.fill('Тренировочная неделя');
      await page.getByText('Найдено: 1',{exact:true}).waitFor();
      assert.equal(await page.getByText('Тренировочная неделя',{exact:true}).isVisible(),true);
     }
    }
   }
   await openMenu();
   await page.locator('#portal-nav').getByRole('button',{name:'Главная',exact:true}).click();
   await page.getByRole('button',{name:'Матч-центр',exact:false}).first().click();
   assert.equal(await page.locator('#volley26-home-match').evaluate(node=>node===document.activeElement),true);
   await page.evaluate(()=>window.scrollTo(0,0));
  }
  if(width===1672||width===390){
   await push({...data,match:{...match,events:[],courtMotion:undefined}});
   await page.locator('.live-court[data-view=live]').waitFor();
   assert.equal(await page.locator('.live-studio-feed .live-feed-action').count(),0);
   if(await page.locator('.live-v26-history-empty').count()){
    await page.getByText('Розыгрыши ещё не опубликованы.',{exact:true}).waitFor();
   }
   await shot('home-live-no-events');
  }
  await push({...data,match});await page.locator('.live-court[data-view=live]').waitFor();
  await page.locator('.live-studio-feed .live-feed-action').first().waitFor();
  const hasFullHistory=await page.locator('.live-v26-history-all').count()>0;
  assert.equal(await page.locator('.live-studio-feed .live-feed-action').count(),hasFullHistory?events.length:8);
  await shot('home-live');
  await checkWords('live',fixtureNameCheck+',.live-court-side-name,.live-lineup-name,.live-lineup-jersey');
  await headerGeometry('live');
  if(width===1672||width===390)await shot('home-live-full',{full:true});
  {
   const host=page.locator('.live-court[data-view=live]');
   const center=host.locator('.live-studio-center');
   if(width>=1280){
    const [left,court,right,feed]=await Promise.all([host.locator('.live-lineup').first(),center,host.locator('.live-lineup').last(),host.locator('.live-studio-feed')].map(n=>n.boundingBox()));
    assert.ok(left&&right&&left.x<court.x&&right.x>court.x);
    const courtGeometry=await host.locator('.live-court-ground').boundingBox();
    if(courtGeometry){
     const bottom=Math.round(courtGeometry.y+courtGeometry.height);
     checks.push({width,height,screen:'live-court-fold',bottom,fullyVisible:bottom<=height});
     if(process.env.TA_VOLLEY26_REQUIRE_FOLD==='1'&&width===1672)assert.ok(bottom<=height,'площадка не помещается на 1672×941: '+bottom);
    }
    assert.ok(feed.width>=court.width);
   }
   assert.equal(await center.count(),1);
   if(extended&&width===1672){
    await push({...data,match:{...match,stats:stats.filter(row=>court[row.side].includes(row.number))}});
    await page.evaluate(()=>window.scrollTo(0,0));
    const geometry=await host.evaluate(node=>Object.fromEntries([
     ['board','.live-court-board'],['court','.live-court-ground'],['composer','.live-studio'],
     ['timeline','.live-court-history'],['activeLeft','.live-lineup:first-of-type'],
    ].map(([label,selector])=>[label,Math.round(node.querySelector(selector)?.getBoundingClientRect().bottom??0)])));
    checks.push({width,height,screen:'live-composition-six-player-fold',...geometry,timelineFits:geometry.timeline>0&&geometry.timeline<=height});
    if(!v2Baseline&&process.env.TA_VOLLEY26_REQUIRE_FOLD==='1')assert.ok(geometry.timeline>0&&geometry.timeline<=height,'компактная лента не помещается на 1672×941: '+geometry.timeline);
    await shot('home-live-six-players');
    await push({...data,match});
   }
   if(width===1672||width===390){
    const history=host.getByRole('button',{name:'Вся история',exact:true});
    if(await history.isVisible()){
     assert.equal(await history.getAttribute('aria-expanded'),'false');
     await history.click();
     const collapse=host.getByRole('button',{name:'Свернуть историю',exact:true});
     assert.equal(await collapse.getAttribute('aria-expanded'),'true');
     await shot('home-live-history');
     await collapse.click();
     assert.equal(await history.getAttribute('aria-expanded'),'false');
    }
    await host.locator('.live-studio-feed .live-court-history button').nth(1).click();
    const back=page.locator('.live-court[data-view=replay]').getByRole('button',{name:'Вернуться к LIVE',exact:true});
    await back.waitFor();
    await shot('home-live-replay');
    await back.click();
    const timeoutAt=Date.now();
    await push({...data,match:{...match,timeout:{side:'theirs',startedAt:timeoutAt,deadline:timeoutAt+30000,remaining:1,ownStreak:0}}});
    await page.locator('.fan-timeout').getByRole('timer').first().waitFor();
    await page.evaluate(()=>window.scrollTo(0,0));await shot('home-live-timeout');
    await push({...data,match});
    await page.locator('.fan-timeout').getByRole('timer').first().waitFor({state:'detached'});
   }
   await host.evaluate(el=>window.watchedVolleyCourt=el);
   await push({...data,match:{...match,score:{ours:19,theirs:15}}});
   await page.waitForFunction(()=>document.querySelector('.live-court')?.textContent?.includes('19'));
   assert.equal(await host.evaluate(el=>window.watchedVolleyCourt===el),true);
   const finish={...match,courtMotion:undefined,events:[],status:'finished',score:{ours:25,theirs:17},set:3,setsWon:{ours:3,theirs:0},
    sets:[{ours:25,theirs:16},{ours:25,theirs:18},{ours:25,theirs:17}]};
   await push({...data,match:finish,schedule:[]});
   await page.getByText('Матч завершён',{exact:true}).first().waitFor();
   await page.evaluate(()=>window.scrollTo(0,0));await shot('home-final');
   if(extended&&strengths.includes(width))await shot('home-final-full',{full:true});
   await push({...data,match:null,schedule:[],archive:[]});
   await page.getByText('Предстоящих матчей пока нет.',{exact:true}).first().waitFor();
   await shot('home-empty');
   if(extended&&strengths.includes(width))await shot('home-empty-full',{full:true});
  }
  if(extended&&width===390){
   // Deterministic separate reflow stress: scale the root font to 200% without
   // pretending CSS injection is a real platform zoom gesture.
   const zoomStyle=await page.addStyleTag({content:'html{font-size:200% !important}'});
   const reflow=await page.evaluate(()=>({viewport:innerWidth,scroll:document.documentElement.scrollWidth}));
   checks.push({width,height,screen:'reflow-200-root-font-proxy',...reflow});
   if(!v2Baseline)assert.ok(reflow.scroll<=reflow.viewport+1,'200% text zoom proxy overflow: '+JSON.stringify(reflow));
   await shot('reflow-200-root-font-proxy',{full:true,allowOverflow:v2Baseline});
   await push(data);revoked=false;
   for(const [key,label,selector] of [['matches','Матчи','.v26-page-columns'],['team','Команда','#volley-published-roster .squad-card']]){
    await openMenu();await nav.getByRole('button',{name:label,exact:true}).click();
    await page.locator(selector).first().waitFor();
    await page.evaluate(()=>window.scrollTo(0,0));
    await checkWords('reflow-200-'+key);
    await shot('reflow-200-'+key,{full:true});
   }
   await openMenu();await nav.getByRole('button',{name:'Главная',exact:true}).click();
   await zoomStyle.evaluate(n=>n.remove());
   if(kind==='chromium'){
    const cdp=await page.context().newCDPSession(page);
    try{
     await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:1.5});
     const scale=await page.evaluate(()=>visualViewport.scale);
     assert.ok(scale>=1.49);
     checks.push({width,height,screen:'chromium-pinch-1.5',scale});
     await page.screenshot({path:join(output,'chromium-pinch-1.5-'+width+'x'+height+'.png'),animations:'disabled'});
    }finally{await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});await cdp.detach();}
   }
   const delayStart=Date.now();slow=true;revoked=false;
   await openMenu();await nav.getByRole('button',{name:'Команда',exact:true}).click();
   const slowRoster=page.locator('#volley-published-roster');await slowRoster.waitFor();
   assert.equal(await slowRoster.getByText(approvedName,{exact:false}).count(),0,'do not render a stale name while authority is pending');
   await page.screenshot({path:join(output,'slow-roster-before-load-'+width+'x'+height+'.png'),animations:'disabled'});
   checks.push({width,height,screen:'slow-roster-before-load',detail:true});
   await page.locator('#volley-published-roster .squad-art.has-photo').first().waitFor();
   assert.ok(Date.now()-delayStart>=1000);
   await page.locator('#volley-published-roster .squad-art.has-photo img').first().evaluate(async n=>{await n.decode();});
   checks.push({width,height,screen:'slow-roster',delayRosterMs:1050,delayPortraitMs:550,wallMs:Date.now()-delayStart});
   await shot('slow-roster-after-load',{full:true});
  }
  assert.deepEqual(errors,[]);
  await page.close();
 }
 await writeFile(join(output,'checks.json'),JSON.stringify(checks,null,2));
 console.log(`VOLLEY26 REDESIGN ${kind}: ${checks.filter(row=>Object.hasOwn(row,'overflow')||row.detail||row.screen==='chromium-pinch-1.5').length} screenshots`);
}finally{
 await writeFile(join(output,'checks-partial.json'),JSON.stringify(checks,null,2));
 await browser.close();await new Promise(ok=>server.close(ok));
}
