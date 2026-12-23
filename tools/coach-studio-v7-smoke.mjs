/* Real Chromium smoke: synthetic data in a temporary profile, no external network. */
import {createServer} from 'node:http';
import {readFile,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {qaPortrait} from './coach-studio-playground/qa-portraits.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const root=process.cwd(),dir=resolve(process.env.TEACHAPP_QA_OUT||'artifacts/coach-studio-v7');await mkdir(dir,{recursive:true});
const fixtureDir=process.env.TEACHAPP_QA_PORTRAITS;
const portraits=fixtureDir?await Promise.all(['synthetic-square.png','synthetic-cutout.png','synthetic-portrait.png'].map(file=>readFile(join(fixtureDir,file)).then(b=>'data:image/png;base64,'+b.toString('base64')))):null;
const profile=await mkdtemp(join(tmpdir(),'teachapp-browser-'));
const binaries=[process.env.CHROME_BIN,'google-chrome','google-chrome-stable','chromium','chromium-browser','C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].filter(Boolean);
const binary=binaries.find(p=>existsSync(p)||spawnSync(p,['--version'],{stdio:'ignore'}).status===0);
if(!binary)throw Error('Chromium / Chrome not found; set CHROME_BIN');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'};
let originUnavailable=false;
const server=createServer(async(req,res)=>{
 if(originUnavailable){res.destroy();return;}
 try{const u=new URL(req.url,'http://localhost'),path=resolve(root,'.'+decodeURIComponent(u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname));
  if(path!==root&&!path.startsWith(root+sep))throw Error('path');
  const data=await readFile(path);res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const proc=spawn(binary,['--headless=new','--lang=ru-RU','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
let ws,closed=false;const pending=new Map(),exceptions=[],report=[],registrations=new Map();
const wait=async(fn,label,timeout=20000)=>{const end=Date.now()+timeout;let last;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e.message;}await sleep(100);}throw Error(label+' timed out'+(last?': '+last:''));};
try{
 const port=await wait(async()=>Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]),'Chrome port');
 const page=await wait(async()=>{const a=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());return a.find(x=>x.type==='page');},'CDP target');
 ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
 let id=0;
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}if(m.method==='ServiceWorker.workerRegistrationUpdated')for(const registration of m.params.registrations)registrations.set(registration.scopeURL,registration);if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception?.description||''));};
 function send(method,params={}){return new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error('CDP timeout '+method));},30000);pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));});}
 async function evalJs(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
 const exists=selector=>evalJs('Boolean(document.querySelector('+JSON.stringify(selector)+'))');
 const ready=selector=>wait(()=>exists(selector),selector);
 const click=selector=>evalJs('(()=>{const n=document.querySelector('+JSON.stringify(selector)+');if(!n)throw Error("Missing selector");n.click();return true})()');
 const clickText=(selector,value)=>wait(()=>evalJs('(()=>{const n=[...document.querySelectorAll('+JSON.stringify(selector)+')].find(n=>n.textContent.trim()==='+JSON.stringify(value)+');if(!n)return false;n.click();return true})()'),value);
 async function closeSheet(){await evalJs('(async()=>{const u=await import("./js/ui.js");if(u.coachWorkspaceId()&&!u.isSheetOpen())u.closeCoachWorkspace();else u.closeSheet();return true})()');await sleep(350);}
 const expandCoach=title=>evalJs(`(()=>{const n=[...document.querySelectorAll('.coach-desk-disclosure > summary strong')].find(n=>n.textContent===${JSON.stringify(title)});if(!n)throw Error('Missing coach tools group');const d=n.closest('details');if(!d.open)d.querySelector('summary').click();return d.open})()`);
 async function nav(label){await click('.workspace-nav [aria-label="'+label+'"]');await sleep(120);}
 async function theme(value){await evalJs('(async()=>{const s=await import("./js/store.js"),v=await import("./js/screens/settings.js");await s.saveSettings({theme:'+JSON.stringify(value)+'});v.applyTheme('+JSON.stringify(value)+');return true})()');await sleep(100);}
 async function viewport(width,height){await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700||height<=520});await sleep(100);}
 async function capture(name){
  const g=await evalJs('(()=>{const w=innerWidth,doc=document.documentElement,nav=document.querySelector(".workspace-nav"),sheet=document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))");return {w,scroll:doc.scrollWidth,nav:nav?nav.getBoundingClientRect().toJSON():null,sheet:sheet?sheet.getBoundingClientRect().toJSON():null,theme:doc.dataset.theme}})()');
  assert.ok(g.scroll<=g.w+3,name+' document overflow '+JSON.stringify(g));
  if(g.nav)assert.ok(g.nav.left>=-2&&g.nav.right<=g.w+2,name+' navigation outside viewport');
  if(g.sheet)assert.ok(g.sheet.left>=-2&&g.sheet.right<=g.w+2,name+' sheet outside viewport');
  const s=await send('Page.captureScreenshot',{format:'png',fromSurface:true});await writeFile(join(dir,name+'.png'),Buffer.from(s.data,'base64'));report.push({name,...g});console.log('UI PASS '+name+' '+g.w+'px '+g.theme);
 }
 await send('Page.enable');await send('Runtime.enable');await send('Network.enable');

 await send('Network.setBlockedURLs',{urls:['https://*']});
 await send('Performance.enable');
 const metrics=[];
 const recordEnabled=process.argv.includes('--record');
 async function clip(name,run){
  if(!recordEnabled)return;
  const folder=join(dir,'frames',name);await mkdir(folder,{recursive:true});
  let done=false,problem=null;
  const task=(async()=>{await sleep(680);try{await run();await sleep(850);}catch(e){problem=e;}finally{done=true;}})();
  const times=[];
  while(!done&&times.length<530){
   const pic=await send('Page.captureScreenshot',{format:'jpeg',quality:68,fromSurface:true});
   const file=String(times.length).padStart(4,'0')+'.jpg';
   await writeFile(join(folder,file),Buffer.from(pic.data,'base64'));
   times.push({file,ms:performance.now()});await sleep(58);
  }
  await task;
  await writeFile(join(folder,'frames.json'),JSON.stringify(times));
  if(problem)throw problem;
 }
 const pause=()=>sleep(900);
 const sizes=[[1920,1080],[1440,900],[1024,768],[430,932],[402,874],[390,844],[360,800],[320,740],[844,390],[874,402],[932,430],[800,360],[667,375]];
 await viewport(1440,900);await send('Page.navigate',{url:origin+'/index.html'});await ready('.workspace-nav');
 await clickText('.workspace-option','Тренер');await ready('.coach-desk');await theme('dark');await capture('1440-00-empty-coach');
 await evalJs(`(async()=>{
  const C=await import('./js/coach.js'),V=await import('./js/match-protocol.js'),M=await import('./js/model.js'),
    T=await import('./js/tactics.js'),W=await import('./js/workbench.js'),P=await import('./js/coach-portraits.js');
  const today=M.todayIso(),team=await C.saveTeam({name:'Демо «Северные совы»'}),players=[];
  const names=['Александра Ростовская-Волконская','Софья Долгорукая','Елизавета Ветрова','Мария Соколова','Дарья Янтарная','Алина Северина','Анна Светлова','Вероника Зорина','Ольга Громова','Ирина Горская','Наталья Морская','Полина Крылова'];
  const roles=Object.keys(C.positions);
  for(let i=0;i<names.length;i++)players.push(await C.savePlayer({teamId:team.id,name:names[i],number:i===11?null:i+1,position:roles[i%roles.length]}));
  const roster=players.map(p=>p.id),lineup=roster.slice(0,6),away=Array.from({length:6},(_,i)=>({id:'away'+i,name:'Соперник '+(i+1),number:i+1})),awayLineup=away.map(p=>p.id);
  const elements=[['Разминка',15],['Приём в парах',18],['Атака по диагонали',20],['Групповой блок',12],['Игра 6×6',15]].map(([name,minutes])=>({name,minutes,activityId:'volley'}));
  await C.saveTraining({teamId:team.id,date:today,time:'17:45',title:'Приём и переход в атаку',minutes:90,roster,exercises:elements,held:false});
  await C.saveTraining({teamId:team.id,date:M.addDays(today,-2),time:'15:45',title:'Скоростная подача',minutes:90,roster,exercises:elements,held:true,attendance:Object.fromEntries(roster.slice(0,10).map(p=>[p,'present']))});
  for(const [i,s] of [[0,2],[1,1],[2,2],[3,0]])await C.saveMatch({teamId:team.id,date:M.addDays(today,-9+i),opponent:['Рубин','Волна','Высота','Олимп'][i],competition:'Контрольные игры',sets:s===2?[{ours:25,theirs:20},{ours:25,theirs:21}]:[{ours:18,theirs:25},{ours:25,theirs:20},{ours:11,theirs:15}],roster,stats:{[roster[0]]:{points:5+i,blocks:i}}});
  const base={teamId:team.id,date:today,teamName:team.name,opponent:'Демо «Волна»',competition:'Тестовая лига',roster,ourPlayers:players,awayPlayers:away,awayLineup,lineup,libero:null,scheme:'5-1',bestOf:3,target:25,decider:15,firstServe:'ours'};
  let d=await C.startDetailedMatch({...base,date:M.addDays(today,-1),opponent:'Демо «Высота»'});
  const touch=(st,side,action,result,quality='unknown',zone=null)=>({side,action,result,quality,zone,player:(side==='ours'?st.lineup:st.awayLineup)[0]});
  for(let j=0;j<90;j++){
    const st=V.replayDetailed(d);if(st.finished)break;
    if(st.setEnded){d=await C.changeLiveMatch(d.id,d.revision,{type:'next',lineup,awayLineup,serve:'theirs'});continue;}
    const j0=st.score.ours+st.score.theirs,winner=j0%5===3?'theirs':'ours',server=st.serve,other=server==='ours'?'theirs':'ours';
    const action=winner==='ours'&&j%6===0?'block':'attack',kind=action==='block'?'block':'kill';
    const touches=[touch(st,server,'serve','continue'),touch(st,other,'receive','continue',j%3?'positive':'perfect'),
      touch(st,'ours','defense','continue','positive'),touch(st,'ours','set','continue','positive'),
      {...touch(st,winner,action,'point','positive',j%4===0?6:1+j%4),player:(winner==='ours'?st.lineup:st.awayLineup)[action==='block'?1:0]}];
    d=await C.changeLiveMatch(d.id,d.revision,{type:'rally',side:winner,kind,player:(winner==='ours'?st.lineup:st.awayLineup)[action==='block'?1:0],captureMode:'pro',captureComplete:true,touches});
  }
  await C.finishLiveMatch(d.id,d.revision);
  let live=await C.startDetailedMatch(base);
  for(let n=0;n<29;n++)live=await C.changeLiveMatch(live.id,live.revision,{type:'rally',side:n%7<4?'ours':'theirs',kind:'point',player:null,captureMode:'quick'});
  await W.saveWork({kind:'event',name:'Подготовить мячи на игру',date:today,time:'17:20',minutes:15,eventType:'task',note:'',remind:30,done:false});
  const markers=T.initialMarkers();
  for(let i=0;i<3;i++)await T.saveBoard({kind:'tacticBoard',teamId:team.id,name:['Блок и страховка','Выход связующей','Переход после приёма'][i],note:'Синтетическая схема для проверки',markers,arrows:[{id:'motion-a',style:'move',from:{x:150,y:530},to:{x:220,y:370}},{id:'motion-b',style:'ball',from:{x:220,y:370},to:{x:135,y:95}}],revision:0});
  const {newNewsDraft}=await import('./js/public-media-drafts.js');
  const Publisher=await import('./js/public-publisher.js');
  Publisher.saveFixture(team.id,{id:'fixture_qa_v7_demo',opponent:'Демо «Северный спортивный клуб»',competition:'Тестовый кубок',startAt:Date.now()+86400000});
  if(Publisher.portalInfo(team.id).data.enabled)throw Error('Synthetic preview fixture must never be published');
  for(const [type,title] of [
    ['result','Контрольный матч в двух партиях'],
    ['announcement','Приглашение на следующий матч команды'],
    ['news','Очень длинный заголовок новости для проверки переносов и читаемости в мобильной карточке'],
    ['achievement','Командное достижение в тестовом сезоне']
  ]){
   const draft=newNewsDraft(team.id,{type,date:today,title,body:'Демонстрационный материал для локальной приёмки. Не публикуется.'});
   delete draft.id;await W.saveWork(draft);
  }
  const portraitSources=${JSON.stringify(portraits||[qaPortrait(),qaPortrait({cutout:true,variant:1}),qaPortrait({wide:true,variant:1})])};
  for(let i=0;i<portraitSources.length;i++){
    const svg=portraitSources[i].startsWith('data:')?await fetch(portraitSources[i]).then(r=>r.blob()):new Blob([portraitSources[i]],{type:'image/svg+xml'});
    const url=URL.createObjectURL(svg),img=new Image();img.src=url;
    try{
      await img.decode();
      const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
      const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
      const blob=await new Promise(r=>canvas.toBlob(r,'image/png'));
      const portrait=await P.makeCoachPortrait(new File([blob],'adult-illustration.png',{type:'image/png'}));
      if(i===1){
        const decoded=await createImageBitmap(portrait.variants.find(v=>v.width===256).blob);
        ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(decoded,0,0);decoded.close();
        if(ctx.getImageData(0,0,1,1).data[3]!==0)throw Error('PNG alpha must survive local WebP conversion');
      }
      await P.coachPortraitRepository({permitted:()=>true}).replace(team,players[i],portrait);
    }finally{URL.revokeObjectURL(url);}
  }
  return {team:team.id,live:live.id};
 })()`);
 await evalJs('navigator.serviceWorker.register("./sw.js").then(()=>true)');
 await wait(()=>evalJs('Boolean(navigator.serviceWorker.controller)'),'application cache installed');
 await send('Page.reload',{ignoreCache:false});await ready('.cs-hub-metrics');
 const surface=async(id,element)=>{await ready('.cs-workspace-page[data-page='+id+'] '+element);assert.equal(await exists('.sheet.show'),false,id+' must not be a dialog');};
 const activate=key=>evalJs('document.querySelector(".cs-nav-'+key+'").click()');
 async function routeShots(w,prefix=w){
  const before=performance.now();
  await nav('Главная');await ready('.cs-hub-metrics');await capture(prefix+'-01-hub');
  await nav('Команда');await ready('.cs-card-photo');
  if(w<=700)assert.equal(await evalJs(`[...document.querySelectorAll('.cs-players .cs-player')].every(card=>{
    const photo=card.querySelector('.cs-card-photo')||card.querySelector('.cs-portrait-jersey');
    const label=(card.querySelector('.cs-v5-player-identity > strong')||card.querySelector(':scope > strong'));
    const a=photo.getBoundingClientRect(),b=label.getBoundingClientRect();
    return a.height>=42&&(a.bottom<=b.top+1||a.left>=b.right-1||a.right<=b.left+1||b.bottom<=a.top+1);
  })`),true,'portraits do not obscure mobile player names');
  await capture(prefix+'-02-roster');await click('.cs-player');await surface('profile','.cs-profile-hero');await ready('.cs-profile-portrait img');await capture(prefix+'-03-profile');
  await nav('Матчи');await clickText('.coach-desk button','Продолжить матч');await surface('live','.vp-board-score');await capture(prefix+'-04-live');
  if(w===1440&&prefix===1440){
    await click('[data-judge-toggle]');await ready('.vp-judge-more');
    await capture('1440-judge-focus');
    await click('[data-judge-toggle]');await ready('.vp-board-points');
  }
  if(w===1440){assert.equal(await evalJs('document.querySelector(".vp-board-points").getBoundingClientRect().bottom<=innerHeight'),true,'point controls fit');await click('.cs-workspace-focus');assert.equal(await evalJs('getComputedStyle(document.querySelector(".workspace-nav")).display'),'none');await click('.cs-workspace-focus');}
  await activate('analytics');await ready('.cs-team-radar');await ready('.cs-attack-cell');await capture(prefix+'-05-analytics');
  await nav('Тренировки');await clickText('.coach-desk button','Открыть план и посещаемость');await surface('training','.cs-timeline-proportional');await capture(prefix+'-06-training');
  await activate('tactics');await surface('tactics','.cs-tactical-workspace');await ready('.cs-tactic-playback');await capture(prefix+'-07-tactics');
  await activate('ai');await surface('ai','.cs-v5-ai-result');await capture(prefix+'-08-ai');
  await activate('media');await surface('media','.cs-media-preview');
  await ready('.cs-v7-event-cover[data-type=announcement]');await ready('.cs-v7-event-cover[data-type=result]');
  await capture(prefix+'-09-media');
  if(w===390&&prefix===390){
   assert.equal(await evalJs('document.querySelectorAll(".cs-v5-media-grid .cs-media-material").length'),4);
   await click('[data-preview-draft]');await clickText('.cs-media-preview button','Телефон');await capture('390-media-mobile-preview');
   await clickText('.cs-v5-media-health button','Получить серверную версию');
   await ready('.cs-v5-media-health [role=alert]');
   assert.ok(await evalJs('document.querySelector(".cs-viewer-preview .media-news")?.textContent.length>0'));
   await evalJs('document.querySelector(".cs-v5-media-health [role=alert]").scrollIntoView({block:"center",behavior:"instant"});true');
   await capture('390-media-sync-error');
  }
  const sample=Object.fromEntries((await send('Performance.getMetrics')).metrics.map(({name,value})=>[name,value]));
  metrics.push({width:w,theme:await evalJs('document.documentElement.dataset.theme'),sequenceSeconds:(performance.now()-before)/1000,
    jsHeapUsedBytes:sample.JSHeapUsedSize,nodes:sample.Nodes,layoutCount:sample.LayoutCount});

 }
 for(const [w,h] of sizes){await viewport(w,h);if([1920,1440,1024,430,402,390,360,320].includes(w))await routeShots(w);else {
   await nav('Матчи');await clickText('.coach-desk button','Продолжить матч');await surface('live','.vp-board-score');await capture(w+'-live-'+h);
   if(h<=520){
     const geometry=await evalJs(`(()=>{
      const geo=s=>{const n=document.querySelector(s),r=n.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,r.height]};
      return {court:[...document.querySelectorAll('.vp-mini-court')].map(n=>n.getBoundingClientRect().toJSON()),
       points:geo('.vp-board-points'),undo:geo('.vp-undo'),bench:geo('.cs-landscape-bench'),score:geo('.cs-live-scorecard'),
       timeouts:[...document.querySelectorAll('.vp-timeout-button')].map(n=>n.getBoundingClientRect().toJSON()),
       nav:getComputedStyle(document.querySelector('.workspace-nav')).display,h:innerHeight,w:innerWidth};
     })()`);
     assert.equal(geometry.nav,'none');
     assert.equal(geometry.court.length,2);
     for(const c of geometry.court){
       assert.ok(c.height>=132&&c.bottom<=h-2&&c.top>=0,'court in first view '+JSON.stringify(geometry));
       assert.ok(c.right<=geometry.points[0]+1,'no overlap with score controls');
     }
     for(const key of ['points','undo','bench','score'])assert.ok(geometry[key][1]>=0&&geometry[key][3]<=h,key+' in first view');
     assert.ok(geometry.timeouts.every(r=>r.height>=44&&r.bottom<=h&&r.top>=0),'timeouts in first view');
   }else if(w===1920){
     const width=await evalJs('[...document.querySelectorAll(".vp-mini-court")].reduce((n,c)=>n+c.getBoundingClientRect().width,0)');
     assert.ok(width>=910,'widescreen uses court width');
   }
  }}
 await nav('Главная');await theme('light');await viewport(1440,900);await routeShots(1440,'light-1440');
 await nav('Главная');await viewport(390,844);await routeShots(390,'light-390');
 await nav('Главная');await theme('dark');
 await viewport(1440,900);
 await nav('Команда');await ready('.cs-card-photo');
 await evalJs(`(()=>{const img=document.querySelector('.cs-card-photo');img.setAttribute('src','data:image/png;base64,invalid');return true;})()`);
 await wait(()=>evalJs('!document.querySelector(".cs-player")?.querySelector(".cs-card-photo")'),'failed image falls back to jersey');
 await capture('1440-portrait-load-failure');

 await nav('Команда');await ready('.cs-player');await click('.cs-player-tile:nth-child(4) .cs-player');await surface('profile','.cs-profile-hero');
 assert.equal(await exists('.cs-profile-portrait img'),false);await capture('empty-03-profile');
 await nav('Матчи');await expandCoach('Подготовка и завершение матча');await clickText('.coach-desk button','Тестовый LIVE-матч');
 await clickText('.sheet.show button','Начать тест · до 25 очков');await surface('live','.vp-board-score');await capture('empty-04-live');
 await viewport(320,740);
 assert.ok(await evalJs('(()=>{const box=document.querySelector(".vp-board-points").getBoundingClientRect();return box.left>=0&&box.right<=innerWidth})()'),'320 portrait scoring rail inside viewport for long competition');
 await capture('320-live-long-competition');await viewport(1440,900);
 await nav('Главная');await ready('.cs-hub-metrics');
 const emptyId=await evalJs('(async()=>{const C=await import("./js/coach.js");return (await C.saveTeam({name:"Демо: команда без записей"})).id;})()');
 await nav('Команда');await ready('select[aria-label="Текущая команда"] option[value="'+emptyId+'"]');
 await evalJs(`(()=>{const n=document.querySelector('select[aria-label="Текущая команда"]');n.value=${JSON.stringify(emptyId)};n.dispatchEvent(new Event('change'));return true;})()`);
 await wait(()=>evalJs('document.querySelector(".cs-roster-directory")?.textContent.includes("Нет действующих игроков")'),'empty roster');await capture('empty-02-roster');
 await nav('Главная');await ready('.cs-hub-metrics');await capture('empty-01-hub');
 await activate('analytics');await ready('.cs-performance-empty');await capture('empty-05-analytics');
 await nav('Тренировки');await clickText('.coach-desk button','+ Тренировка');await surface('training','.cs-timeline');await capture('empty-06-training');
 await activate('tactics');await surface('tactics','.cs-tactical-workspace');await capture('empty-07-tactics');
 await activate('ai');await surface('ai','.cs-ai-hub');await capture('empty-08-ai');
 await activate('media');await surface('media','.cs-media-preview');await capture('empty-09-media');
 await nav('Тренировки');await clickText('.coach-desk button','+ Тренировка');await surface('training','.cs-timeline');
 await evalJs(`(()=>{const n=document.querySelector('.cs-training-meta input');n.value='QA: сохранение плана';return true;})()`);
 await clickText('.cs-training-form button','+ Упражнение');await ready('.cs-training-exercise-fields input');
 await evalJs(`(()=>{const n=document.querySelector('.cs-training-exercise-fields input');n.value='Приём в парах';n.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
 await clickText('.cs-training-form button','Сохранить');
 await wait(()=>evalJs('(async()=>{const C=await import("./js/coach.js");return (await C.loadCoach()).coachTrainings.some(t=>t.title==="QA: сохранение плана"&&t.exercises.some(e=>e.name==="Приём в парах"));})()'),'saved training in local database');
 await nav('Главная');await theme('dark');
 // The first team is restored before recording. All records and photos below are synthetic.
 const pick=await evalJs(`Array.from(document.querySelector('select[aria-label="Текущая команда"]').options).find(o=>o.textContent.includes('Северные совы'))?.value`);
 await evalJs(`(()=>{const n=document.querySelector('select[aria-label="Текущая команда"]');n.value=${JSON.stringify(pick)};n.dispatchEvent(new Event('change'));return true;})()`);
 await ready('.cs-hub-metrics');
 if(recordEnabled){
   await viewport(1024,768);
   await clip('01-navigation',async()=>{await nav('Команда');await ready('.cs-player');await pause();await nav('Тренировки');await ready('.cs-training-schedule');await pause();await activate('analytics');await ready('.cs-team-radar');});
   await nav('Команда');await ready('.cs-player');
   await clip('02-player',async()=>{await click('.cs-player');await surface('profile','.cs-profile-hero');await pause();await clickText('.cs-pages button','Матчи');await pause();await clickText('.cs-pages button','Обзор');});
   await nav('Матчи');await clickText('.coach-desk button','Продолжить матч');await surface('live','.vp-board-score');
   await clip('03-rally',async()=>{await click('.vp-board-points .vp-ours');await ready('.match-attribution');await pause();await clickText('.cs-workspace-page button','Без детализации');await ready('.vp-board-points');});
   await clip('04-substitution',async()=>{await click('.vp-score-side.ours .vp-mini-player');await ready('[data-sub-in]');await pause();await click('[data-sub-in]');await pause();await clickText('.cs-workspace-page button','Подтвердить замену');await ready('.vp-board-points');});
   await nav('Тренировки');await clickText('.coach-desk button','Открыть план и посещаемость');await surface('training','.cs-timeline-proportional');
   await clip('05-training',async()=>{await click('.cs-segment-button');await ready('.cs-exercise-card[open] input');await pause();await clickText('.cs-training-form button','+ Упражнение');await pause();await clickText('.cs-exercise-card[open] button','Выше');});
   await activate('tactics');await surface('tactics','.cs-tactic-playback');
   await clip('06-tactics',async()=>{await clickText('.cs-tactic-playback button','Воспроизвести');await sleep(1550);});
   await activate('media');await surface('media','.cs-media-preview');
   await clip('09-draft-preview',async()=>{
    await clickText('.cs-workspace-page button','+ Новая публикация');await ready('[aria-label="Заголовок новости"]');
    await evalJs(`(()=>{const e=document.querySelector('[aria-label="Заголовок новости"]'),b=document.querySelector('[aria-label="Текст новости"]');e.value='Синтетический материал · не публиковать';b.value='Демо для визуальной приёмки. Не отправляется в сеть.';b.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    await pause();await clickText('.cs-editor button','Сохранить локально');await surface('media','.cs-v5-media-grid');
    await click('[data-preview-draft]');await capture('1024-media-editorial-preview');await pause();
   });
   await viewport(390,844);await nav('Матчи');await clickText('.coach-desk button','Продолжить матч');await surface('live','.vp-board-score');
   await clip('07-mobile-live',async()=>{await click('.vp-board-points .vp-theirs');await ready('.match-attribution');await pause();await clickText('.cs-workspace-page button','Без детализации');await ready('.vp-board-points');await pause();await evalJs('window.scrollTo(0,document.documentElement.scrollHeight);true');});
 }
 await viewport(390,844);await nav('Матчи');await expandCoach('Подготовка и завершение матча');
 await clickText('.coach-desk button','Тестовый LIVE-матч');await ready('.sheet.show');
 await clickText('.sheet.show button','Удалить тест и начать заново');await clickText('.dialog-backdrop.show button','Удалить');
 await clickText('.sheet.show button','Начать тест · до 25 очков');await surface('live','.vp-board-score');
 assert.equal(await evalJs('getComputedStyle(document.querySelector(".workspace-nav")).display'),'none');
 const startingHalf=await evalJs('document.querySelector(".vp-board-score .vp-score-side.ours").dataset.courtHalf');
 await click('[data-judge-toggle]');
 const rallyTimes=[];
 await evalJs(`(()=>{window.__studioPerf={tasks:[],turns:0};
  const M=window.__studioPerf;try{new PerformanceObserver(list=>M.tasks.push(...list.getEntries().map(e=>e.duration))).observe({type:'longtask',buffered:false});}catch{}
  const root=document.querySelector('.vp-live-studio');
  new MutationObserver(list=>{if(list.some(m=>m.target===root))M.turns++;}).observe(root,{childList:true});
  return true;})()`);
 async function takeSet(){
  for(let n=1;n<=25;n++){
   const transition=await evalJs(`new Promise((resolve,reject)=>{
    const from=performance.now(),read=()=>document.querySelector('.vp-score-side.ours strong')?.textContent;
    const watch=new MutationObserver(()=>{if(read()!==${JSON.stringify(String(n))})return;watch.disconnect();clearTimeout(timer);requestAnimationFrame(()=>resolve(performance.now()-from));});
    const timer=setTimeout(()=>{watch.disconnect();reject(Error('point did not update'));},5000);
    watch.observe(document.querySelector('.vp-live-studio'),{childList:true,subtree:true});
    document.querySelector('.vp-board-points .vp-ours').click();
   })`);
   rallyTimes.push(transition);await sleep(360);
  }
 }
 const playFullMatch=async()=>{
  await click('.vp-timeout-button[data-timeout-side=ours]');await ready('[data-timeout-remaining]');
  await capture('844-timeout');await pause();await clickText('.vp-timeout-screen button','Закончить тайм-аут');
  await wait(()=>evalJs('!document.querySelector("[data-timeout-remaining]")'),'timeout ended');
  await takeSet();await capture('844-live-set-break');
  await clickText('.cs-workspace-page button','Начать партию');await ready('.vp-board-points');
  assert.notEqual(await evalJs('document.querySelector(".vp-board-score .vp-score-side.ours").dataset.courtHalf'),startingHalf);
  await takeSet();await capture('844-live-two-sets');
  await ready('.cs-mvp-selection');await capture('844-mvp-selection');
  await evalJs(`(()=>{for(const n of document.querySelectorAll('.cs-mvp-selection select')){
   n.value='none';n.dispatchEvent(new Event('change'));
  }return true;})()`);
  await clickText('.cs-workspace-page button','Подтвердить MVP и сохранить матч');await ready('.cs-result-pane.cs-result-saved');await capture('844-match-finished');
 };
 await viewport(844,390);
 assert.equal(await evalJs('innerWidth'),844,'start the full-match recording in landscape');
 if(recordEnabled)await clip('08-two-sets-timeout-mvp',playFullMatch);else await playFullMatch();
 await viewport(390,844);
 assert.equal(await evalJs('innerWidth'),390,'capture switches outside the recording loop');
 await capture('390-match-finished');
 const livePerf={pointToNextFrameMs:rallyTimes,measurements:await evalJs('window.__studioPerf'),source:'CDP + performance.now() in isolated Chromium, synthetic LIVE; no physical phone'};
 console.log('MOBILE MATCH PASS: two 25-point sets, timeout, side change, judge mode and final MVP confirmation flow.');
 await closeSheet();await nav('Главная');
 const navigationTimes=[];
 async function timedRoute(navSelector,selector){
  return evalJs(`new Promise((resolve,reject)=>{
   const start=performance.now();
   const observer=new MutationObserver(()=>{const n=document.querySelector(${JSON.stringify(selector)});if(!n||!n.getClientRects().length)return;observer.disconnect();clearTimeout(timer);requestAnimationFrame(()=>resolve(performance.now()-start));});
   const timer=setTimeout(()=>{observer.disconnect();reject(Error('section loading'));},6000);
   observer.observe(document.querySelector('#app'),{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
   document.querySelector(${JSON.stringify(navSelector)}).click();
  })`);
 }
 for(let cycle=0;cycle<4;cycle++)for(const [id,selector] of [['roster','.cs-roster-directory'],['analytics','.cs-performance-grid'],['trainings','.cs-training-schedule'],['matches','.match-history'],['home','.cs-hub-metrics']]){
  navigationTimes.push({id,ms:await timedRoute('.cs-nav-'+id,selector)});
 }
 const pAfter=Object.fromEntries((await send('Performance.getMetrics')).metrics.map(({name,value})=>[name,value]));
 await activate('tournaments');await surface('tournaments','.coach-form');await capture('390-tournaments');
 await closeSheet();await nav('Команда');await ready('.cs-player');await click('.cs-player-menu summary');await capture('390-player-actions');
 await clickText('.cs-player-menu-items button','Разрешение на публикацию');
 await surface('profile','.cs-profile-hero');await ready('.cs-profile-intro details[open] [role=status]');await capture('390-permission');
 await closeSheet();await nav('Главная');await ready('.cs-shell-menu > summary');
 await click('.cs-shell-menu > summary');await click('.cs-shell-menu details > summary');await clickText('.cs-shell-menu button','Переименовать команду');await ready('.sheet.show');
 await capture('390-team-editor');
 await closeSheet();await nav('Команда');await clickText('.coach-desk button','+ Игрок');await ready('.sheet.show');
 await capture('390-player-editor');await closeSheet();
 await nav('Главная');
 await viewport(320,680);await ready('.cs-team-full-name');
 const qaLongTeam='Демо: Северная волейбольная команда спортивной школы';
 const qaLongId=await evalJs('(async()=>{const C=await import("./js/coach.js");return (await C.saveTeam({name:'+JSON.stringify(qaLongTeam)+'})).id;})()');
 await nav('Команда');await ready('select[aria-label="Текущая команда"] option[value="'+qaLongId+'"]');
 await evalJs(`(()=>{const n=document.querySelector('select[aria-label="Текущая команда"]');n.value=${JSON.stringify(qaLongId)};n.dispatchEvent(new Event('change'));return true;})()`);
 await wait(()=>evalJs('document.querySelector(".cs-team-full-name")?.textContent==='+JSON.stringify(qaLongTeam)),'long team name updated');
 const header=await evalJs(`(()=>{
  const title=document.querySelector('.cs-team-full-name'),menu=document.querySelector('.cs-shell-menu summary'),head=document.querySelector('.cs-app-shell');
  return {name:title.textContent,width:title.clientWidth,scroll:title.scrollWidth,height:title.clientHeight,scrollY:title.scrollHeight,menu:menu.getBoundingClientRect().width,actions:[...head.querySelectorAll(':scope>.icon-btn')].length};
 })()`);
 assert.equal(header.name,qaLongTeam);
 assert.ok(header.width>0&&header.height>0&&header.width>=header.scroll&&header.height>=header.scrollY&&header.menu>=44&&header.actions===0,JSON.stringify(header));
 await click('.cs-shell-menu > summary');await capture('320-coach-menu');await click('.cs-shell-menu > summary');
 await capture('320-coach-header');
 await wait(()=>evalJs('Boolean(navigator.serviceWorker.controller)'),'application service worker controls the page');
 originUnavailable=true;
 await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 const priorNavigation=await evalJs('performance.timeOrigin');
 await send('Page.reload',{ignoreCache:false});
 await wait(()=>evalJs('performance.timeOrigin!=='+priorNavigation+'&&document.querySelector(".cs-team-full-name")?.textContent==='+JSON.stringify(qaLongTeam)),'new offline document restored from PWA cache');
 // Cached documents can be restored with navigator.onLine still true in Chromium's
 // CDP emulation; check actual reachability of a resource outside the PWA allowlist.
 const networkUnavailable=await evalJs('(async()=>{try{return !(await fetch("/tools/coach-studio-playground/playground.css?offlineProbe=1",{cache:"no-store"})).ok;}catch{return true;}})()');
 assert.equal(networkUnavailable,true,'an uncached online resource cannot be fetched');
 await wait(()=>evalJs('document.querySelector(".cs-team-full-name")?.textContent==='+JSON.stringify(qaLongTeam)),'team name after offline initialization');
 assert.equal(await evalJs('!![...document.styleSheets].find(s=>s.href?.endsWith("coach-studio-v5-core.css")&&s.cssRules.length>0)'),true);
 await capture('320-coach-offline-reload');
 originUnavailable=false;
 await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
 // The local-only playground is deliberately excluded from the app's PWA cache.
 await send('Network.setBypassServiceWorker',{bypass:true});
 await send('Page.navigate',{url:origin+'/tools/coach-studio-playground/'});await ready('.cs-lab');
 await viewport(1440,900);
 await ready('#lab-roster .cs-player');await ready('#lab-scoreboard .cs-result-hero');
 await ready('#lab-publications .cs-v7-event-cover');await ready('#lab-tactics .cs-tactic-playback');
 await ready('#lab-insight .cs-v5-ai-evidence');
 await capture('1440-playground-dark');await click('[data-theme-choice=light]');
 await click('#lab-stats');assert.equal(await evalJs('document.querySelector("#lab-stats").getAttribute("aria-selected")'),'true');
 await click('[data-action=delete]');assert.equal(await exists('dialog[open]'),true);
 await capture('1440-playground-light-dialog');await click('dialog button[value=cancel]');
 await viewport(390,844);await capture('390-playground-light');
 await writeFile(join(dir,'performance.json'),JSON.stringify({metrics,livePerf,navigationTimes,photorealisticQAProvided:Boolean(portraits),afterCycles:{
  jsHeapUsedBytes:pAfter.JSHeapUsedSize,nodes:pAfter.Nodes,jsEventListeners:pAfter.JSEventListeners
 }},null,2));
 assert.deepEqual(exceptions,[]);
 console.log('STUDIO VII QA COMPLETE',report.length);
}finally{
 await writeFile(join(dir,'report.json'),JSON.stringify({screens:report,exceptions},null,2));
 ws?.close();proc.kill();if(!closed){server.close();server.closeAllConnections?.();}
 await sleep(500);await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100}).catch(()=>{});
}
