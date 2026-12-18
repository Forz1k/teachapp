/* Browser proof against the production entry, with isolated synthetic fixtures. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {extname,join,resolve,sep} from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {publicIdentityFrameKey} from '../js/public-match-identity.js';

const root=resolve(process.argv[2]||process.cwd());
const output=resolve(process.env.TA_VOLLEY26_SHOTS||'artifacts/volley26-redesign');
const pw=await import(process.env.SPECTATOR_PLAYWRIGHT_PATH||'playwright');
const kind=process.env.SPECTATOR_BROWSER||'chromium';
const v2Baseline=process.env.TA_VOLLEY26_V2_BASELINE==='1';
const v4=process.env.TA_VOLLEY26_V4_BASELINE!=='1';
const exactCrestHash='e099c5324d48df5d9ffe0a86323d1240c85f553f7ebf7ae3080070b697ac615b';
const crestHash=createHash('sha256').update(await readFile(join(root,'icons','fan-crest.svg'))).digest('hex');
assert.equal(crestHash,exactCrestHash,'official source SVG geometry and bytes cannot be silently replaced');
const strengths=[1672,390];
const canonical='/icons/fan-crest.svg';
const extended=process.env.TA_VOLLEY26_V3_EXTENDED!=='0';
const ownerProof=process.env.TA_VOLLEY26_OWNER_PROOF==='1';
const pixelRatio=Number(process.env.TA_VOLLEY26_DPR||1);
const sizes=[[2560,1440],[1920,1080],[1672,941],[1440,900],[1280,800],[1024,768],[768,1024],[701,800],[700,800],[430,932],[414,896],[390,844],[375,812],[360,800],[320,568]];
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
 ['achievement','Итоги командной работы и межрегионального первенства','Синтетическая запись, не относящаяся к реальной команде.'],
 ...(v4||process.env.TA_VOLLEY26_V4_COMPARE_MEDIA==='1'?[
  ['news','Новости состава','Редакционный шаблон для текстовой новости.'],
  ['news','Видео: обзор технической проверки','Проверка оформления темы, без фиктивной ссылки или видеозаписи.'],
  ['announcement','Турнир: формат соревнования','Проверка обложки по тематике подлинной категории анонса.']
 ]:[])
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
const match={id:ownerProof?'match_'+now:'qa-live-v26',opponent:schedule[0].opponent,competition:schedule[0].competition,startedAt:now,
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
  const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block',deviceScaleFactor:pixelRatio,isMobile:width<500,hasTouch:width<500,locale:'ru-RU',reducedMotion:'reduce'});
  page.setDefaultTimeout(7500);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  let revoked=false,slow=false,denyHQ=false,identityPermission='allowed',latestPublicMatch=null;
  const portraitReads=[];
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin===club){
    if(url.pathname==='/api/player-publication/roster'){
     if(slow)await new Promise(r=>setTimeout(r,1050));
     const snapshot='synthetic-run-01',rows=revoked?[{number:7},...squadPlayers.slice(1)]:squadPlayers;
     return route.fulfill({status:200,json:{authoritative:true,
      ...(ownerProof?{statsContext:{period:'2026/27',competition:'synthetic-league',snapshot}}:{}),
      players:ownerProof?rows.map(r=>r.stats?{...r,statsSnapshot:snapshot}:r):rows}});
    }
    if(ownerProof&&url.pathname==='/api/player-publication/capability')return route.fulfill({status:200,json:{schema:1,matchIdentity:1}});
    if(ownerProof&&url.pathname===('/api/player-publication/match/'+latestPublicMatch?.id)){
     const m=latestPublicMatch,key=publicIdentityFrameKey(m),cards=m.court.ours.map((number,i)=>({number,name:['Проверочная Ольга','Вымышленная Елена','Длиннофамильная Александра','Тестовая Мария','Макетова Нина','Синтетическая Ирина'][i],profile:'qaSyntheticCase'+i}));
     const onCourt=identityPermission==='denied'?Array(6).fill(null):cards.map((v,i)=>i===1||identityPermission==='revoked'&&i===0?null:v);
     return route.fulfill({status:200,json:{schema:1,match:m.id,key,roster:onCourt.filter(Boolean),starting:onCourt,onCourt:m.status==='live'?onCourt:[],actor:null}});
    }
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
   if(ownerProof&&/^\/publicCoachingStaff\//.test(url.pathname))return route.fulfill({status:200,json:{schema:1,coaches:[
    {publicId:'coach_12345678-1234-1234-1234-123456789abc',name:'Тестовый тренер',role:'Главный тренер',publishedOn:'2026-12-01',consentConfirmed:true}
   ]},headers:{'Access-Control-Allow-Origin':club}});
   if(/^\/publicMedia\//.test(url.pathname))return route.fulfill({status:200,json:media,headers:{'Access-Control-Allow-Origin':club}});
   return route.abort();
  });
  await page.addInitScript(()=>{
   window.EventSource=class {
    listeners={};
    constructor(){window.pushVolley26=payload=>this.listeners.put?.({type:'put',data:JSON.stringify({path:'/',data:payload})});window.pauseVolley26=()=>{window.volleyTransportHeld=true;this.onerror?.();};window.resumeVolley26=()=>{window.volleyTransportHeld=false;this.onopen?.();};setTimeout(()=>{if(!window.volleyTransportHeld)this.onopen?.();window.volleyStreamReady=true;},0);}
    addEventListener(name,fn){this.listeners[name]=fn;}
    close(){}
   };
  });
  const push=payload=>{latestPublicMatch=payload.match??null;return page.evaluate(value=>window.pushVolley26(value),{...payload,updatedAt:Date.now()});};
  async function shot(key,{full=false,allowOverflow=false}={}){
   await page.evaluate(()=>document.fonts.ready);
   if(v4&&width<=768&&['home-upcoming','home-live','matches','team','tournament','media','about'].includes(key)){
    await page.locator('#portal .v26-v4-banner-crest').evaluateAll(nodes=>Promise.all(nodes.map(n=>n.decode().catch(()=>{}))));
    const geometry=await page.evaluate(()=>{
     const hero=document.querySelector('#portal :is(.v26-design-banner,.v26-tournament-banner)');
     const copy=hero?.querySelector(':is(.v26-design-copy,.tournament-hero-copy)');
     const art=hero?.querySelector('.v26-v4-banner-art');
     const h=hero.getBoundingClientRect(),cs=getComputedStyle(hero);
     const pseudo=getComputedStyle(hero,'::after');
     const [textWidth,railWidth]=cs.gridTemplateColumns.split(/ +/u).map(parseFloat);
     const railStart=h.left+parseFloat(cs.borderLeftWidth)+parseFloat(cs.paddingLeft)+textWidth+parseFloat(cs.columnGap);
     const railRight=railStart+railWidth;
     const stripe=getComputedStyle(copy,'::before');
     const accentClear=stripe.content==='none'||(stripe.transform==='none'&&parseFloat(stripe.left)+parseFloat(stripe.width)<parseFloat(getComputedStyle(copy).paddingLeft));
     const artwork=art?[art,...art.children].map(node=>{
      const r=node.getBoundingClientRect();
      return {element:node.className,left:r.left,right:r.right,width:r.width,top:r.top,bottom:r.bottom,
       actual:node.tagName!=='IMG'||node.complete&&node.naturalWidth>0};
     }):[{element:'::after',left:railStart,right:railRight,width:railWidth,top:h.top,bottom:h.bottom,
      actual:pseudo.content!=='none'&&pseudo.gridColumnStart==='2'&&pseudo.gridRowStart==='1'&&pseudo.position==='relative'&&pseudo.backgroundImage.includes('url(')}];
     const lines=[];
     for(const node of copy.querySelectorAll('h1,p')){
      if(!node.getClientRects().length)continue;
      const range=document.createRange();range.selectNodeContents(node);
      for(const r of range.getClientRects())if(r.width&&r.height)lines.push({left:r.left,right:r.right,top:r.top,bottom:r.bottom});
     }
     const masthead=document.querySelector('.top').getBoundingClientRect();
     const actions=['#share','#volley26-support','#volley26-menu','#connection'].flatMap(sel=>{
      const node=document.querySelector(sel);
      if(!node.getClientRects().length)return [];
      const r=node.getBoundingClientRect();
      return [{sel,left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,fontSize:parseFloat(getComputedStyle(node).fontSize)}];
     });
     return {artwork,lines:lines.length,railWidth,railStart,railRight,accentClear,artNotUnderText:!cs.backgroundImage.includes('url('),actions,
      contained:actions.every(x=>x.left>=masthead.left&&x.right<=masthead.right&&x.top>=masthead.top&&x.bottom<=masthead.bottom),
      sameRow:actions.filter(x=>x.sel!=='#connection').every(x=>Math.abs(x.top-actions[0].top)<1&&x.width>=44&&x.height>=44),
      clearance:Math.min(...labels(lines,artwork))};
     function labels(text,decorations){
      return text.flatMap(t=>decorations.map(d=>t.bottom>d.top&&t.top<d.bottom?d.left-t.right:Infinity));
     }
    });
    checks.push({width,height,screen:'rc-mobile-'+key,...geometry});
    assert.ok(geometry.railWidth>0&&geometry.artwork.every(a=>a.actual&&a.width>0&&a.left>=geometry.railStart-1&&a.right<=geometry.railRight+1),key+' '+width+' art outside its lane: '+JSON.stringify(geometry));
    assert.ok(geometry.lines>0&&geometry.accentClear&&geometry.artNotUnderText&&(geometry.clearance===null||geometry.clearance>=2),key+' '+width+' text overlaps artwork: '+JSON.stringify(geometry));
    assert.ok(geometry.contained&&geometry.sameRow&&geometry.actions.some(a=>a.sel==='#share')&&geometry.actions.some(a=>a.sel==='#connection'&&a.fontSize>=14),key+' '+width+' masthead loss: '+JSON.stringify(geometry));
   }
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
   if(v4&&[320,360,375,390,414,430,700,768].includes(width)&&['home-upcoming','matches','team','tournament','media','about'].includes(key)){
    const scroll=await page.evaluate(()=>window.scrollY);
    const hero=page.locator('#portal :is(.v26-design-banner,.v26-tournament-banner)').first();
    await hero.screenshot({path:join(output,`rc-banner-${key}-${width}x${height}.png`),animations:'disabled'});
    await page.evaluate(y=>window.scrollTo(0,y),scroll);
   }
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
   const lastScroll=await page.evaluate(()=>[window.scrollX,window.scrollY]);
   await locator.scrollIntoViewIfNeeded();
   for(let tries=0;;tries++){
    try{
     await locator.screenshot({path:join(output,key+'-'+width+'x'+height+'.png'),animations:'disabled'});
     break;
    }catch(error){
     if(tries>=2||!/not attached|detached/i.test(error.message))throw error;
    }
   }
   await page.evaluate(([x,y])=>window.scrollTo(x,y),lastScroll);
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
  const support=page.locator('#volley26-support'),note=page.locator('#volley26-support-note');
  const reaction=page.locator('#volley26-fan-reaction');
  async function checkHeader(key){
   const image=page.locator('#fan-brand-mark');
   await image.waitFor();
   const logo=await image.evaluate(async n=>{
    await n.decode();
    return {path:new URL(n.currentSrc||n.src).pathname,fit:getComputedStyle(n).objectFit,
     natural:[n.naturalWidth,n.naturalHeight]};
   });
   assert.equal(logo.path,canonical);assert.ok(logo.natural.every(n=>n>0));
   if(v4){
    await support.waitFor();
    assert.equal(await support.getAttribute('data-reaction-state'),'info');
    assert.equal(await support.getAttribute('aria-expanded'),'false');
    assert.equal(await reaction.count(),0);
   }
   checks.push({width,height,screen:'v4-shared-header-'+key,logo,supportState:await support.getAttribute('data-reaction-state')});
  }
  async function takeCrest(selector,key){
   const icon=page.locator(selector).first();
   await icon.waitFor();
   const src=await icon.evaluate(async n=>{await n.decode();return new URL(n.currentSrc||n.src).pathname;});
   assert.equal(src,canonical,key+' must use the official SVG, not an embedded approximation');
   if(extended&&strengths.includes(width))await crop(icon,key);
  }
  async function jerseyCheck(card){
   const art=await card.evaluate(n=>{
    const a=n.querySelector('.squad-art'),j=a.querySelector('.v6-squad-jersey');
    const card=n.getBoundingClientRect(),ar=a.getBoundingClientRect(),jr=j.getBoundingClientRect();
    const layers=[a,j].flatMap(e=>[null,'::before','::after'].map(p=>getComputedStyle(e,p).backgroundImage));
    return {fill:ar.height/card.height,jerseyHeight:jr.height,jerseyWidth:jr.width,artHeight:ar.height,artWidth:ar.width,
     official:layers.some(l=>l.includes('/fan-crest.svg')),layers};
   });
   checks.push({width,height,screen:'v4-private-jersey-art',...art});
   if(v4){
    assert.ok(art.fill>=.9, 'anonymous kit must fill the card: '+JSON.stringify(art));
    assert.ok(art.jerseyHeight>=art.artHeight*.55&&art.jerseyWidth>=art.artWidth*.5,'uniform must be a substantial part of its composition');
    assert.equal(art.official,true,'anonymous uniform should display only the canonical decorative crest');
   }
  }
  async function covers(){
   const report=await page.locator('.v26-media-list .media-news').evaluateAll(nodes=>nodes.map(n=>{
    const a=n.querySelector('.v26-media-thumb,.v26-media-feature-art')||n;
    const rect=a.getBoundingClientRect();
    return {key:a.dataset.cover??n.dataset.mediaKind??null,box:[Math.round(rect.width),Math.round(rect.height)],
     silhouette:[...a.querySelectorAll('svg path')].map(p=>p.getAttribute('d')).join('|'),
     raster:[getComputedStyle(a).backgroundImage,getComputedStyle(a,'::before').backgroundImage].flatMap(s=>s.match(/url\([^)]*\)/g)||[])};
   }));
   checks.push({width,height,screen:'v4-media-covers',covers:report});
   if(v4){
    const wanted=['achievement','announcement','news','result','tournament','training','video'];
    assert.deepEqual([...report.map(r=>r.key)].sort(),wanted);
    assert.equal(new Set(report.map(r=>r.silhouette)).size,wanted.length,'every topic must have a distinctive rendered SVG');
    assert.ok(report.every(r=>r.silhouette&&r.box[0]>25&&r.box[1]>20),'decorative graphics are actually visible');
    assert.ok(report.every(r=>!r.raster.some(s=>/volley26-redesign-(media|matches|tournament)\.webp/.test(s))),'no repeating legacy ball banner in editorial cards');
    assert.equal(await page.locator('.v26-media-list video,.v26-media-list iframe,.v26-media-list [aria-label*="Воспроизвести"]').count(),0);
   }
  }
  async function ownerGeometry(key){
   if(!ownerProof)return;
   await page.evaluate(()=>document.fonts.ready);
   const report=await page.evaluate(()=>{
    const rect=node=>node.getBoundingClientRect();
    const lines=element=>[...element.querySelectorAll('p,h1')].flatMap(n=>{
     if(!n.getClientRects().length)return [];
     const range=document.createRange();range.selectNodeContents(n);
     return [...range.getClientRects()].filter(r=>r.width>0&&r.height>0).map(r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom}));
    });
    const overlap=(a,b)=>a.left<b.right-1&&a.right>b.left+1&&a.top<b.bottom-1&&a.bottom>b.top+1;
    const hero=document.querySelector('#portal :is(.v26-design-banner,.v26-tournament-banner)');
    const copy=hero?.querySelector(':is(.v26-design-copy,.tournament-hero-copy)');
    const stripe=copy&&getComputedStyle(copy,'::before');
    const copyRect=copy&&rect(copy);
    const crest=hero?.querySelector('.v26-v4-banner-crest');
    const object=crest?.closest('.v26-v4-banner-object');
    const crestRect=crest&&rect(crest),obj=object&&rect(object);
    const copyLines=copy?lines(copy):[];
    const radius=parseFloat(getComputedStyle(document.querySelector('.top')).borderTopLeftRadius);
    const artGap=crestRect?Math.min(...copyLines.filter(r=>r.top<crestRect.bottom&&r.bottom>crestRect.top).map(r=>crestRect.left-r.right)):null;
    const labels=[...document.querySelectorAll('.v26-shortcut-label')].map(n=>({bg:getComputedStyle(n).backgroundImage,fill:getComputedStyle(n).backgroundColor,shadow:getComputedStyle(n).textShadow}));
    const fixtureGaps=[...document.querySelectorAll('.v26-season-feature .v26-feature-team')].flatMap(n=>{
     const mark=n.querySelector('.team-icon'),label=n.querySelector('.v26-match-rival-name');
     return mark&&label?[rect(label).top-rect(mark).bottom]:[];
    });
    return {radius,fixtureGaps,labels,copyLines:copyLines.length,artGap:Number.isFinite(artGap)?artGap:null,
     crestIntersection:Boolean(crestRect&&copyLines.some(r=>overlap(r,crestRect))),
     stripe:stripe&&stripe.content!=='none'?{transform:stripe.transform,
      gap:Math.min(...copyLines.map(r=>r.left))-(copyRect.left+parseFloat(stripe.left)+parseFloat(stripe.width))}:null,
     lens:obj?{dx:(crestRect.left+crestRect.width/2)-(obj.left+obj.width*93/170),dy:(crestRect.top+crestRect.height/2)-(obj.top+obj.height/2)}:null};
   });
   checks.push({width,height,screen:'owner-'+key,...report});
   assert.ok(report.radius>=14,'masthead outer radius missing on '+key);
   assert.ok(report.copyLines>0,'missing banner copy: '+key);
   assert.ok(!report.crestIntersection,'crest intersects painted copy: '+key+' '+JSON.stringify(report));
   if(report.stripe)assert.ok(report.stripe.transform==='none'&&report.stripe.gap>=2,'diagonal extends into title: '+key+' '+JSON.stringify(report.stripe));
   if(key==='home')assert.ok(report.labels.length===5&&report.labels.every(a=>a.bg==='none'&&a.fill==='rgba(0, 0, 0, 0)'&&a.shadow!=='none'),'quick links should use a shadow without rectangular text fills');
   if(key==='matches')assert.ok(report.fixtureGaps.length===2&&report.fixtureGaps.every(g=>g>=7.5),'badge and team caption need an 8px separate row gap: '+JSON.stringify(report.fixtureGaps));
   if(key==='media')assert.ok(report.lens&&Math.abs(report.lens.dx)<=2&&Math.abs(report.lens.dy)<=2,'crest is off the aperture centre: '+JSON.stringify(report.lens));
   if([1672,390,320].includes(width)){
    const map={home:'.v26-design-shortcuts',matches:'.v26-season-feature',team:'.v26-design-banner[data-art=teams]',media:'.v26-design-banner[data-art=news]',tournament:'.v26-tournament-banner',about:'.v26-design-banner[data-art=about]'};
    await crop(page.locator(map[key]).first(),'owner-'+key);
    if(key==='home')await crop(page.locator('.top'),'owner-masthead');
   }
  }
  await headerGeometry('upcoming');
  await checkHeader('home');
  await ownerGeometry('home');
  const heroBounds=await page.locator('.v26-design-banner[data-art=home]').boundingBox();
  checks.push({width,height,screen:'v4-hero-height',heroHeight:Math.round(heroBounds.height)});
  if(v4){
   await takeCrest('.v26-design-rivals .team-icon.club-crest img','v4-home-club-crest');
   if(extended&&strengths.includes(width)){
    await support.focus();await page.keyboard.press('Enter');await note.waitFor();
    assert.equal(await support.getAttribute('aria-expanded'),'true');
    assert.equal(await note.getAttribute('role'),'status');
    assert.match(await note.innerText(),/матч|эфир|поддерж/i);
    assert.equal(await note.locator('button,input,[data-reaction]').count(),0,'no fake submit is offered while support is unavailable');
    await shot('v4-support-info');
    await page.keyboard.press('Escape');await note.waitFor({state:'hidden'});
    assert.equal(await support.getAttribute('aria-expanded'),'false');
   }
  }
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
    await checkHeader(key);
    await ownerGeometry(key);
    if(v4&&['team','media','tournament','about'].includes(key)){
     await takeCrest('#portal .v26-v4-banner-crest','v4-'+key+'-banner-crest');
    }
    if(v4&&key==='matches'){
     await takeCrest('.v26-feature-team .club-crest img,.v26-feature-team .team-icon.club-crest img','v4-matches-club-crest');
     assert.ok((await page.locator('.v26-season-metrics .v26-season-metric svg').count())>=3);
    }
    if(v4&&key==='about'){
     const icons=await page.locator('.v26-values-grid .v26-club-icon path').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('d')));
     assert.equal(icons.length,4);assert.equal(new Set(icons).size,4,'each club value uses an individual semantic symbol');
     const backgrounds=await page.locator('.v26-design-banner[data-art=about],.v26-about-identity').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).backgroundImage));
     assert.equal(backgrounds.length,2);assert.notEqual(backgrounds[0],backgrounds[1],'about history must not duplicate the hero art');
     const photographic=backgrounds.map(v=>v.match(/url\([^)]*\)/g)||[]);
     assert.ok(!photographic[0].some(path=>photographic[1].includes(path)),'history and hero must not reuse the same photographic layer');
    }
    if(key==='team'){
     const squad=page.locator('#volley-published-roster');
     const named=n=>squad.locator('.squad-card').filter({has:page.locator('h3').filter({hasText:n})});
     await named(approvedName).waitFor();
     assert.equal(await squad.locator('.squad-card').count(),squadPlayers.length);
     if(ownerProof&&[1672,390,320].includes(width)){
      const staff=page.locator('#volley-team-coaches');
      await staff.getByText('Тестовый тренер',{exact:true}).waitFor();
      const bounds=await Promise.all([staff.boundingBox(),squad.boundingBox(),page.locator('.v26-team-studio .v26-page-side').first().boundingBox()]);
      assert.ok(bounds.every(Boolean)&&bounds[0].y+bounds[0].height<=bounds[1].y+1&&bounds[0].y+bounds[0].height<=bounds[2].y+1,'staff must precede roster and sidebar');
      await crop(staff,'owner-team-staff');
      const gold=squad.locator('[data-v26-leader]').first();
      await gold.waitFor();
      await crop(gold.locator('xpath=ancestor::article[1]'),'owner-team-leaders');
     }
     const cards={approved:named(approvedName),nameOnly:named(namedOnly),private:squad.locator('.squad-card[data-public-fields=number]').filter({hasText:/№ 1$/u}).first(),long:named(longName),broken:named(brokenName),missing:named(missingName)};
     await cards.approved.scrollIntoViewIfNeeded();
     await squad.locator('img[loading=lazy]').evaluateAll(nodes=>nodes.forEach(n=>n.loading='eager'));
     await cards.approved.locator('.squad-art.has-photo').waitFor();
     await page.evaluate(()=>window.scrollTo(0,0));
     await cards.broken.locator('img').waitFor({state:'detached'});
     await cards.missing.locator('img').waitFor({state:'detached'});
     const privateText=(await cards.private.textContent()).trim();
     assert.equal(privateText,'№ 1');
     await jerseyCheck(cards.private);assert.equal(await cards.private.locator('img,button,.squad-caption,.squad-stats').count(),0);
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
      if(v4)await takeCrest('.volley-profile-banner .v3-profile-crest','v4-profile-club-crest');
      const high=squad.locator('.volley-profile-picture img.sport-profile-photo');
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
      await page.waitForFunction(()=>document.querySelector('#volley-published-roster .volley-profile-picture img.sport-profile-photo')?.naturalWidth===256);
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
      if(v4){
       assert.equal(await page.locator('.v26-cup-standing').count(),1,'one team placement card, no duplicated snapshot');
       await takeCrest('.v26-cup-standing img.tournament-club-crest','v4-tournament-club-crest');
       const rows=page.locator('.v26-table-team .team-icon img');
       for(const badge of await rows.all())assert.equal(await badge.evaluate(n=>new URL(n.src).pathname),canonical,'only real available logos; never infer or synthesize rival crests');
      }
      if(width===1672||width===390){
       const link=page.locator('.tournament-jumps button').first();
       await link.click();
       assert.equal(await page.locator('.tournament-group-heading h3').first().evaluate(n=>n===document.activeElement),true);
       await shot('tournament-group-switch');
      }
     }
     if(key==='media'){
      await covers();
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
  if(ownerProof&&[1672,390,320].includes(width)){
   const ground=page.locator('.live-court-ground');
   const markers=ground.locator('.live-court-player');
   const names=markers.locator('.live-court-name:not(:empty)');
   const count=async n=>page.waitForFunction(v=>document.querySelectorAll('.live-court-player .live-court-name:not(:empty)').length===v,n,{timeout:16000});
   await count(5);
   assert.equal(await markers.count(),12,'six zones per side');
   assert.equal(await ground.locator('.live-court-player[data-side=theirs] .live-court-name:not(:empty)').count(),0);
   const nameRects=await names.evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};}));
   const collisions=nameRects.flatMap((x,i)=>nameRects.slice(i+1).filter(y=>x.left<y.right-1&&x.right>y.left+1&&x.top<y.bottom-1&&x.bottom>y.top+1));
   assert.deepEqual(collisions,[],'published jersey names must not overlap');
   checks.push({width,height,screen:'owner-live-identity',allowed:5,denied:0,revokedRemaining:4,nameRects});
   await crop(ground,'owner-live-names-allowed');
   identityPermission='denied';await count(0);await crop(ground,'owner-live-names-denied');
   identityPermission='revoked';await count(4);await crop(ground,'owner-live-names-revoked');
   identityPermission='allowed';await count(5);
  }
  const hasFullHistory=await page.locator('.live-v26-history-all').count()>0;
  assert.equal(await page.locator('.live-studio-feed .live-feed-action').count(),hasFullHistory?events.length:8);
  await shot('home-live');
  await checkWords('live',fixtureNameCheck+',.live-court-side-name,.live-lineup-name,.live-lineup-jersey');
  await headerGeometry('live');
  const liveBoardBounds=await page.locator('.live-court-board').first().boundingBox();
  checks.push({width,height,screen:'v4-scoreboard-height',scoreboardHeight:Math.round(liveBoardBounds.height)});
  if(v4){
   assert.equal(await support.getAttribute('data-reaction-state'),'live');
   await takeCrest('.live-court-board .live-court-emblem[src*="fan-crest.svg"]','v4-live-club-crest');
   const top=page.locator('.live-court-side[data-point-leader] .live-court-sets');
   await top.getByText(/Лидер/).waitFor();
   await page.locator('[data-serving=true][data-latest-action] .live-lineup-caption').getByText(/Подача.*Момент/).first().waitFor({state:'attached'});
   assert.ok(await page.locator('.live-lineup-row[data-top-scorer] .live-v4-scorer-mark').count()>=1);
   const actions=page.locator('.live-studio-feed [data-rally-kind]');
   const distinct=await actions.evaluateAll(nodes=>[...new Set(nodes.map(n=>n.dataset.rallyKind))]);
   assert.ok(['ace','kill','block','tip'].every(key=>distinct.includes(key)), 'tape must preserve type-specific graphics');
   if(extended&&strengths.includes(width)){
    await openMenu();await nav.getByRole('button',{name:'Матчи',exact:true}).click();
    assert.equal(await support.getAttribute('data-reaction-state'),'live');
    await support.focus();await page.keyboard.press('Enter');
    await reaction.waitFor();
    assert.equal(await reaction.evaluate(n=>document.activeElement===n||n.contains(document.activeElement)),true);
    await shot('v4-support-live');
    await page.evaluate(()=>window.pauseVolley26());
    await page.locator('#volley26-support[data-reaction-state=info]').waitFor();
    await support.focus();await page.keyboard.press('Enter');await note.waitFor();
    assert.match(await note.textContent(),/нет актуального соединения|сейчас отправить реакцию нельзя/i);
    assert.equal(await reaction.count(),0,'stale score cannot expose reaction submission');
    await shot('v4-support-offline');
    await page.evaluate(()=>window.resumeVolley26());await push({...data,match});
    await page.locator('#volley26-support[data-reaction-state=live]').waitFor();
    await page.evaluate(()=>window.scrollTo(0,0));
   }
  }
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
    if(v4)assert.ok(geometry.timeline>0&&geometry.timeline<=height,'entire compact six-player tape fits by 941px: '+JSON.stringify(geometry));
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
