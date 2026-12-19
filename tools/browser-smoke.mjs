import {withRehearsal} from './volley-lab/harness.mjs';
/* Real Chromium smoke: synthetic data in a temporary profile, no external network. */
import {createServer} from 'node:http';
import {readFile,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const root=process.cwd(),dir=resolve('artifacts/ui');await mkdir(dir,{recursive:true});
const profile=await mkdtemp(join(tmpdir(),'teachapp-browser-'));
const binaries=[process.env.CHROME_BIN,'google-chrome','google-chrome-stable','chromium','chromium-browser','C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].filter(Boolean);
const binary=binaries.find(p=>existsSync(p)||spawnSync(p,['--version'],{stdio:'ignore'}).status===0);
if(!binary)throw Error('Chromium / Chrome not found; set CHROME_BIN');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 try{const u=new URL(req.url,'http://localhost'),path=resolve(root,'.'+decodeURIComponent(u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname));
  if(path!==root&&!path.startsWith(root+sep))throw Error('path');
  const data=await readFile(path);res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(withRehearsal(path,data));
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const proc=spawn(binary,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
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
 async function viewport(width,height){await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700});await sleep(100);}
 async function capture(name){
  const g=await evalJs('(()=>{const w=innerWidth,doc=document.documentElement,nav=document.querySelector(".workspace-nav"),sheet=document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))");return {w,scroll:doc.scrollWidth,nav:nav?nav.getBoundingClientRect().toJSON():null,sheet:sheet?sheet.getBoundingClientRect().toJSON():null,theme:doc.dataset.theme}})()');
  assert.ok(g.scroll<=g.w+3,name+' document overflow '+JSON.stringify(g));
  if(g.nav)assert.ok(g.nav.left>=-2&&g.nav.right<=g.w+2,name+' navigation outside viewport');
  if(g.sheet)assert.ok(g.sheet.left>=-2&&g.sheet.right<=g.w+2,name+' sheet outside viewport');
  const s=await send('Page.captureScreenshot',{format:'png',fromSurface:true});await writeFile(join(dir,name+'.png'),Buffer.from(s.data,'base64'));report.push({name,...g});console.log('UI PASS '+name+' '+g.w+'px '+g.theme);
 }
 await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
 // A separate registration before the application worker exists. Real CDP
 // synthetic push dispatch (no external push provider or subscription).
 const pushScope=origin+'/tools/prototypes/push-receiver/',pushPage=pushScope+'index.html';
 await send('ServiceWorker.enable');
 await send('Browser.grantPermissions',{origin,permissions:['notifications']});
 await send('Page.navigate',{url:pushPage});await wait(()=>evalJs('location.href==='+JSON.stringify(pushPage)+'&&document.readyState==="complete"'),'push fixture page');
 await evalJs("(async()=>{await navigator.serviceWorker.register('./worker.mjs',{type:'module'});await navigator.serviceWorker.ready;return true})()");
 await wait(()=>evalJs('Boolean(navigator.serviceWorker.controller)'),'push fixture controller');
 const reg=await wait(()=>{const r=registrations.get(pushScope);return r&&!r.isDeleted?r:null;},'isolated push registration');
 const request=command=>evalJs(`(async()=>{const c=new MessageChannel();return new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('LAB message timeout')),5000);c.port1.onmessage=e=>{clearTimeout(timeout);c.port1.close();resolve(e.data);};navigator.serviceWorker.controller.postMessage(${JSON.stringify(command)},[c.port2]);});})()`);
 const notice=()=>evalJs("(async()=>{const r=await navigator.serviceWorker.getRegistration();return (await r.getNotifications()).map(n=>({title:n.title,body:n.body,tag:n.tag}));})()");
 const signal='{"version":1,"kind":"workspace-update"}';
 assert.deepEqual(await request('status'),{enabled:false});
 assert.deepEqual(await request({kind:'rehearse',text:signal}),{shown:false});assert.deepEqual(await notice(),[]);
 assert.deepEqual(await request('enable'),{enabled:true});
 assert.deepEqual(await request({kind:'rehearse',text:'{"version":1,"kind":"workspace-update","url":"https://example.invalid"}'}),{shown:false});assert.deepEqual(await notice(),[]);
 await send('ServiceWorker.deliverPushMessage',{origin,registrationId:reg.registrationId,data:signal});
 const shown=await wait(async()=>{const n=await notice();return n.length?n:null;},'actual synthetic push notification');
 assert.deepEqual(shown,[{title:'TeachApp',body:'В личном кабинете есть обновления.',tag:'teachapp-workspace-update-lab'}]);
 await request('disable');
 await evalJs("(async()=>{const r=await navigator.serviceWorker.getRegistration();for(const n of await r.getNotifications())n.close();await r.unregister();return true})()");
 assert.deepEqual(await request({kind:'rehearse',text:signal}),{shown:false});
 await send('ServiceWorker.disable');await send('Browser.resetPermissions');
 console.log('CHROMIUM PUSH RECEIVER LAB PASS: real isolated service worker and synthetic CDP push, opt-in and generic notification; no subscription.');
 await viewport(390,844);await send('Page.navigate',{url:origin+'/index.html'});await ready('.workspace-nav');
 await evalJs("(async()=>{const S=await import('./js/store.js'),M=await import('./js/model.js'),C=await import('./js/coach.js'),W=await import('./js/workbench.js'),T=await import('./js/tournaments.js');\n const today=M.todayIso(),y=today.slice(0,4),year={from:y+'-01-01',to:y+'-12-31'};\n await S.saveSettings({year,trimesters:[{id:'t1',kind:'custom',name:'Тестовый период',from:year.from,to:year.to}],theme:'light'});\n const cls=await S.addClass('7А'),other=await S.addClass('8Б');\n const pupils=[];for(let i=1;i<=8;i++)pupils.push(await S.addStudent(cls.id,'Демо Ученик '+i,i,i%2?'girls':'boys'));\n await S.addStudent(other.id,'Демо Ученик 9',1,'girls');\n const lesson=await S.addLesson(cls.id,today);await S.setMark(pupils[0].id,lesson.id,{value:'5'});await S.setScheduleEntry({weekday:M.weekdayOf(today),slot:1,classId:cls.id,time:'10:00'});\n S.state.currentClassId=cls.id;S.notify();\n const team=await C.saveTeam({name:'Демо-команда'}),players=[];for(let i=1;i<=7;i++)players.push(await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'setter'}));\n await C.saveTraining({teamId:team.id,date:today,time:'16:00',title:'Демо-тренировка',minutes:60,roster:players.map(p=>p.id),exercises:[],attendance:{},held:false});\n await C.saveMatch({teamId:team.id,date:today,opponent:'Демо-соперник',competition:'Демо',sets:[{ours:25,theirs:19},{ours:25,theirs:21}],roster:players.map(p=>p.id),stats:{[players[0].id]:{points:5,aces:2,serves:10,serveErrors:1}}});\n const away=Array.from({length:6},(_,i)=>({id:'away'+i,name:'Гость '+(i+1),number:i+1}));\n const draft=await C.startDetailedMatch({teamId:team.id,date:today,teamName:team.name,opponent:'Гости',competition:'Демо',venue:'Зал',roster:players.map(p=>p.id),ourPlayers:players,awayPlayers:away,lineup:players.slice(0,6).map(p=>p.id),awayLineup:away.map(p=>p.id),libero:null,scheme:'5-1',bestOf:3,target:25,decider:15,firstServe:'ours'});\n await W.saveWork({kind:'event',name:'Демо-задача',date:today,time:'12:00',minutes:30,eventType:'task',note:'',remind:30,done:false});\n await T.createTournament({name:'Демо-кубок',system:'league',format:'score',bestOf:3,target:25,decider:15,names:['7А','8Б','9В']});\n window.__smoke={draftId:draft.id};return true;})()");
 await evalJs("(async()=>{const W=await import('./js/workbench.js'),C=await import('./js/coach.js'),R=await import('./js/resources.js'),T=await import('./js/tactics.js');const team=(await C.loadCoach()).coachTeams[0];await W.saveWork({kind:'plan',name:'Демо-конспект',context:'school',minutes:45,goal:'Учебная цель',equipment:'Мячи',audience:'7А',items:[{phase:'intro',exercise:W.builtinExercises[0],minutes:5,notes:'Разминка'}]});await R.saveInventory({name:'Демо-мячи',category:'Волейбол',unit:'шт.',location:'Зал',minimum:5,initial:{good:8,repair:1,unusable:0},archived:false});await T.saveBoard({kind:'tacticBoard',teamId:team.id,name:'Демо-схема',note:'Приём',markers:T.initialMarkers(),arrows:[],revision:0});return true;})()");
 await theme('light');await ready('.dashboard');await ready('.attention-panel');await ready('.focus-hero');await capture('390-school-light');
 await clickText('button','Подготовить следующий урок');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) select[aria-label="Конспект для подготовки"]');
 await evalJs('(()=>{const n=document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) select");n.selectedIndex=1;n.dispatchEvent(new Event("change"));return true})()');
 await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Конспект не назначен уроку автоматически")'),'lesson preparation');
 await capture('390-lesson-preparation');
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Конструктор круговой тренировки');await ready('.circuit-stations');
 await capture('390-circuit-builder');await closeSheet();
 await clickText('button','Подготовить следующий урок');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) select[aria-label="Конспект для подготовки"]');
 await evalJs('(()=>{const n=document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) select");n.selectedIndex=1;n.dispatchEvent(new Event("change"));return true})()');
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Резервный сценарий этого конспекта');await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Резервный сценарий урока")'),'reserve plan');
 await capture('390-fallback-builder');await closeSheet();
 await clickText('button','Закрытие периода');await ready('.period-class-summary');assert.equal(await evalJs('document.querySelectorAll(".period-class-summary").length'),2);
 await capture('390-period-center');await click('.period-class-summary button');await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Проверить уроки")'),'period class review');
 await capture('390-period-class');await closeSheet();
 await click('[aria-label="Поиск"]');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) input[type="search"]');await evalJs('(()=>{const n=document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) input[type=search]");n.value="Демо Ученик 1";n.dispatchEvent(new Event("input"));return true})()');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Демо Ученик 1 · 7А');await ready('.student-profile');await capture('390-search-student');await closeSheet();
 await clickText('button','Документы');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Предпросмотр');await ready('.document-preview');await capture('390-document-preview');await closeSheet();
 await evalJs(`(async()=>{const S=await import('./js/store.js'),W=await import('./js/workbench.js'),n=await S.saveNorm({name:'Тестовый прыжок',activityId:'standing',unit:'см',direction:'max',scale:[100,120,140,160,180]}),y=S.state.settings.year;await W.saveWork({kind:'normAssignment',name:'Тестовый прыжок',classId:S.state.currentClassId,normId:n.id,yearFrom:y.from,yearTo:y.to,from:y.from,to:y.to,targetGrade:4});await (await import('./js/screens/school-tools.js')).openNormAssignments();return true;})()`);await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Тестовый прыжок")'),'norm assignment');await capture('390-norm-assignment');await closeSheet();
 await clickText('button','Инвентарь');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Демо-мячи")'),'inventory card');await capture('390-inventory');await closeSheet();
 await nav('Классы');await ready('.class-entry');await capture('390-classes');
 await click('.class-entry .class-card');await ready('table.journal');await capture('390-journal');
 // Use only generated records. Verify the width changes in the layout, not just a custom property.
 const markFixture=await evalJs('(async()=>{const S=await import("./js/store.js"),cell=document.querySelector("td.cell"),pupil=cell.dataset.student,first=S.state.lessons.find(l=>l.id===cell.dataset.lesson);const second=await S.addLesson(first.classId,first.date,null,"",{slot:2});return {pupil,first:first.id,second:second.id}})()');
 const markCell=id=>'td.cell[data-student="'+markFixture.pupil+'"][data-lesson="'+id+'"]';
 const columnWidth=id=>evalJs('document.querySelector('+JSON.stringify(markCell(id))+').getBoundingClientRect().width');
 await ready(markCell(markFixture.second));
 const initialColumnWidth=await columnWidth(markFixture.first),otherColumnWidth=await columnWidth(markFixture.second);
 await click(markCell(markFixture.first));await ready('.sheet [aria-label="Ф — забыл форму"]');await click('.sheet [aria-label="Ф — забыл форму"]');await ready(markCell(markFixture.first)+' .journal-uniform-warning');
 await click(markCell(markFixture.first));await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','+ Оценка');await clickText('.sheet .sheet-buttons button','4');await wait(()=>evalJs('Array.from(document.querySelectorAll('+JSON.stringify(markCell(markFixture.first)+' .badge')+')).map(n=>n.textContent).join(",")==="5,4,Ф"'),'multiple journal grades');
 await click(markCell(markFixture.second));await click('.sheet [aria-label="Ф — забыл форму"]');await ready(markCell(markFixture.second)+' .journal-uniform-penalty');
 assert.equal(await evalJs('document.querySelector('+JSON.stringify(markCell(markFixture.second)+' .journal-uniform-penalty')+').textContent'),'2Ф');
 assert.ok(await columnWidth(markFixture.first)>initialColumnWidth+25,'lesson column expands in the mobile layout');
 assert.ok(Math.abs((await columnWidth(markFixture.second))-otherColumnWidth)<2,'unrelated lesson keeps its compact width');
 await capture('390-journal-uniform-grades');
 await click(markCell(markFixture.first));await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Убрать Ф');
 await ready(markCell(markFixture.second)+' .journal-uniform-warning');
 assert.equal(await exists(markCell(markFixture.second)+' .journal-uniform-penalty'),false);
 assert.deepEqual(await evalJs('Array.from(document.querySelectorAll('+JSON.stringify(markCell(markFixture.first)+' .badge')+')).map(n=>n.textContent)'),['5','4']);
 await evalJs(`(async()=>{const S=await import("./js/store.js"),f=${JSON.stringify(markFixture)};await S.setMark(f.pupil,f.first,{gradeEdit:{action:"remove",index:1,expected:"4"}});await S.setMark(f.pupil,f.first,{uniform:false});await S.deleteLesson(f.second);})()`);

 await clickText('button','Карточки');await ready('.journal-pupil-card');await capture('390-journal-cards');assert.ok(await evalJs('document.querySelector(".journal-pupil-card").textContent.includes("Демо Ученик 1")'));await clickText('.journal-card-nav button','Следующий →');assert.ok(await evalJs('document.querySelector(".journal-pupil-card").textContent.includes("Демо Ученик 2")'));await clickText('.journal-pupil-card button','Поставить или изменить отметку');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');await closeSheet();await clickText('button','Таблица');await ready('table.journal');
 await click('.name-cell');await ready('.student-profile');await sleep(320);await capture('390-student');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','История оценок');await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Ручная запись")'),'grade history');await capture('390-grade-history');await closeSheet();
 await nav('Календарь');await clickText('button','Общий рабочий календарь');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');
 await evalJs('(()=>{const n=[...document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) select")].find(s=>[...s.options].some(o=>o.value==="month"));n.value="month";n.dispatchEvent(new Event("change"));return true})()');
 await ready('.month-grid');await capture('390-calendar');await closeSheet();
 await nav('Ещё');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Настройки');await ready('.settings-group');await sleep(350);await capture('390-settings');assert.equal(await evalJs('document.querySelectorAll(".settings-group:not([hidden])").length'),1);await clickText('.settings-nav button','Оформление');await evalJs(`(()=>{const n=document.querySelector('select[aria-label="Анимации"]');n.value='off';n.dispatchEvent(new Event('change'));return true;})()`);assert.equal(await evalJs('document.documentElement.dataset.motion'),'off');assert.equal(await evalJs('getComputedStyle(document.querySelector(".workspace-nav")).animationName'),'none');await capture('390-motion-off');await evalJs(`(()=>{const n=document.querySelector('select[aria-label="Анимации"]');n.value='full';n.dispatchEvent(new Event('change'));return true;})()`);
 await clickText('.settings-nav button','Данные');await clickText('button','Синхронизация устройств · бета');await ready('select[aria-label="Контур синхронизации"]');await capture('390-sync-settings');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Доверенные устройства v2');await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Создать одноразовое приглашение")'),'device manager');await capture('390-device-manager');await closeSheet();
 await clickText('.workspace-option','Тренер');await ready('.cs-hub-metrics');await capture('390-coach-light');
 assert.equal(await evalJs('document.querySelectorAll(".cs-hub-metrics .cs-stat").length'),4);
 assert.ok(await evalJs('document.querySelector(".cs-hub-trend svg").getAttribute("aria-label").includes("100 %")'));
 await viewport(1440,900);await theme('dark');await capture('1440-coach-hub-reference');
 assert.equal(await evalJs('getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()'),'#0b0d12');
 assert.equal(await evalJs('document.querySelectorAll(".workspace-nav .tab .cs-kit-icon").length'),10);
 const menuIconGeometry=()=>evalJs(`(()=>{const n=document.querySelector('.cs-shell-menu>summary'),svg=n.querySelector('svg');
  const box=n.getBoundingClientRect(),icon=svg.getBoundingClientRect();
  return {x:Math.abs(box.left+box.width/2-icon.left-icon.width/2),y:Math.abs(box.top+box.height/2-icon.top-icon.height/2),transform:getComputedStyle(svg).transform};
 })()`);
 const checkMenuIcon=async()=>{const {x,y,transform}=await menuIconGeometry();assert.ok(x<1&&y<1,'menu icon is centered');assert.equal(transform,'none','menu icon is not a disclosure chevron');};
 await checkMenuIcon();await click('.cs-shell-menu > summary');await checkMenuIcon();await click('.cs-shell-menu > summary');
 assert.equal(await evalJs(`document.querySelector('.cs-sidebar-toggle').getAttribute('aria-expanded')`),'true');
 assert.notEqual(await evalJs(`document.querySelector('.cs-nav-other svg path').getAttribute('d')`),await evalJs(`document.querySelector('.cs-sidebar-toggle svg path').getAttribute('d')`));
 await click('.cs-sidebar-toggle');assert.equal(await evalJs('localStorage.getItem("teachapp.studio.sidebar-compact")'),'1');
 await wait(()=>evalJs('document.querySelector(".workspace-nav").getBoundingClientRect().width<90'),'collapsed sidebar');
 assert.equal(await evalJs(`document.querySelector('.cs-sidebar-toggle').getAttribute('aria-expanded')`),'false');
 assert.equal(await evalJs(`document.querySelector('.cs-shell-menu').open`),false);
 await click('.cs-sidebar-toggle');assert.equal(await evalJs('localStorage.getItem("teachapp.studio.sidebar-compact")'),'0');
 await viewport(1024,768);await capture('1024-coach-hub-reference');
 await viewport(1440,900);
await viewport(390,844);await theme('light');await nav('Матчи');await expandCoach('Разбор матчей');await clickText('button','Соперники');await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Демо-соперник")'),'opponent cards');await capture('390-opponents');await closeSheet();await nav('Тренировки');await expandCoach('Тестирования и нагрузка');await clickText('button','Нагрузка');await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("RPE")'),'training load');await capture('390-training-load');await closeSheet();await nav('Матчи');await expandCoach('Соревнования и публикация');await ready('.competition-card');await capture('390-competition-center');await nav('Команда');await expandCoach('Расстановка и развитие');await clickText('button','Цели спортсменок');await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Развитие команды")'),'team goals');await capture('390-team-goals');await closeSheet();
 await clickText('button','Тактическая доска');await ready('.tactic-board');await capture('390-tactics');await closeSheet();
 await nav('Тренировки');await expandCoach('Подготовка и конспекты');await clickText('button','План сезона и недельные циклы');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','+ План сезона');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Сохранить план');await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Недельные циклы")'),'season saved');await capture('390-season-plan');await closeSheet();
 await nav('Команда');await ready('.player-directory-row');await click('.player-directory-row');await ready('.cs-workspace-page[data-page=profile] .player-profile');
 assert.equal(await exists('.sheet.show'),false,'profile is a page, not a dialog');await sleep(320);await capture('390-player');
 assert.equal(await evalJs('document.querySelectorAll(".cs-profile-metrics > div").length'),5);
 assert.equal(await evalJs('document.querySelectorAll(".cs-profile-portrait img").length'),0);
 await clickText('.cs-pages button','Матчи');assert.equal(await evalJs('document.querySelector(".cs-profile-overview").hidden'),true);
 await clickText('.cs-pages button','Обзор');assert.equal(await evalJs('document.querySelector(".cs-profile-overview").hidden'),false);await closeSheet();
 // Port the approved portrait card without fetching any public photo or setting consent.
 await evalJs(`(async()=>{
  const C=await import('./js/coach.js'),P=await import('./js/coach-portraits.js');
  const data=await C.loadCoach(),team=data.coachTeams[0],player=data.coachPlayers[0];
  const canvas=document.createElement('canvas');canvas.width=120;canvas.height=150;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#ff7cab';ctx.fillRect(0,0,120,150);
  const bytes=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  const ready=await P.makeCoachPortrait(new File([bytes],'fixture.png',{type:'image/png'}));
  await P.coachPortraitRepository({permitted:()=>true}).replace(team,player,ready);
  return true;
 })()`);
 await nav('Тренировки');await nav('Команда');await ready('.cs-player .cs-card-photo');
 const blobUrl=await evalJs('document.querySelector(".cs-card-photo").src');assert.match(blobUrl,/^blob:/);
 await evalJs(`(async()=>{(await import('./js/ui.js')).coverPrivacy();return true;})()`);
 await wait(()=>evalJs('!document.querySelector(".cs-card-photo")'),'private gallery is covered');
 assert.equal(await evalJs('fetch('+JSON.stringify(blobUrl)+').then(()=>false,()=>true)'),true,'private blob URL is revoked');
 await clickText('button','Показать данные');await ready('.cs-player .cs-card-photo');
 await nav('Тренировки');assert.equal(await exists('.cs-card-photo'),false,'leaving roster clears photos');

 await nav('Тренировки');await clickText('button','Открыть план и посещаемость');await ready('.cs-workspace-page[data-page=training] .cs-training-form');
 await wait(()=>evalJs('document.querySelector(".cs-training-form .ts-meta")?.textContent.includes("400 карточек")'),'Training Studio catalog');
 assert.equal(await evalJs('document.querySelectorAll(".cs-training-form .ts-library-card").length'),8);
 assert.equal(await evalJs('document.querySelectorAll(".cs-training-form .ts-library-card .ts-badge").length'),8);
 await click('.cs-training-form .ts-library-card summary');await ready('.cs-training-form .ts-library-detail[open] .ts-method');
 assert.equal(await exists('.cs-training-form .ts-library-detail[open] svg.ts-diagram-svg'),true);
 await capture('390-training-studio-catalog');
 await viewport(1440,900);await theme('dark');await capture('1440-training-studio-catalog');
 await viewport(390,844);await theme('light');
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','+ Упражнение');await ready('.cs-training-form .cs-timeline-blocks li');
 assert.match(await evalJs('document.querySelector(".cs-training-form .cs-timeline-head").textContent'),/10 мин в плане · занятие 60 мин/);
 assert.deepEqual(await evalJs('Array.from(document.querySelectorAll(".cs-timeline-proportional > li")).map(x=>Math.round(parseFloat(x.style.getPropertyValue("--cs-segment"))))'),[17,83]);
 await closeSheet();
 await nav('Тренировки');await clickText('button','+ Тренировка');await ready('.cs-training-form');
 await wait(()=>evalJs('document.querySelector("select[aria-label=\\"Готовый шаблон тренировки\\"]")?.options.length===16'),'15 training templates');
 await evalJs('(()=>{const s=document.querySelector("select[aria-label=\\"Готовый шаблон тренировки\\"]");s.value="basics";s.dispatchEvent(new Event("change"));return true;})()');
 await clickText('.cs-training-form button','Применить шаблон');await ready('.cs-training-form .cs-training-cards li');
 assert.match(await evalJs('document.querySelector(".cs-training-form .cs-timeline-head").textContent'),/60 мин в плане · занятие 60 мин/);
 await clickText('.cs-training-form button','Начать по текущему плану');assert.match(await evalJs('document.querySelector(".ts-live-panel .ts-clock").textContent'),/^[0-9]+:[0-9]{2}$/);
 await clickText('.cs-training-form button','Пауза');assert.equal(await exists('.ts-live-panel .ts-live-picture svg'),true);
 await clickText('.cs-training-form button','Следующее');assert.match(await evalJs('document.querySelector(".ts-live-panel").textContent'),/2 \/ 7/);
 await capture('390-training-studio-live');await closeSheet();
 // Media center: real local editor; public actions are disabled until a server version is available.
 await evalJs('(async()=>{const C=await import("./js/coach.js"),M=await import("./js/screens/public-media.js");await M.openMediaCenter((await C.loadCoach()).coachTeams[0],()=>{});return true})()');
 await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Медиацентр команды")'),'media center');assert.equal(await evalJs('Array.from(document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) .vb-stack").childNodes).some(n=>n.nodeType===3&&n.textContent==="null")'),false);
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','+ Новая публикация');await ready('[aria-label="Заголовок новости"]');
 await evalJs(`(()=>{document.querySelector('[aria-label="Заголовок новости"]').value='Демо-новость';document.querySelector('[aria-label="Текст новости"]').value='Публичный тестовый текст';return true})()`);
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Сохранить локально');await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Демо-новость")'),'saved media draft');
 assert.equal(await evalJs('Array.from(document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button")).find(b=>b.textContent==="Предпросмотр и публикация").disabled'),true);
 assert.equal(await evalJs('(async()=>{const W=await import("./js/workbench.js");return (await W.listWork("publicNewsDraft")).some(x=>x.title==="Демо-новость")})()'),true);
 await capture('390-media-draft');
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Материалы завершённых матчей');
 await wait(()=>evalJs('[...document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button")].some(b=>b.textContent==="Редактировать черновик обзора")'),'recap action');
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Редактировать черновик обзора');await ready('[aria-label="Текст новости"]');
 assert.match(await evalJs(`document.querySelector('[aria-label="Текст новости"]').value`),/Демо-соперник: 2:0 по партиям[\s\S]*25:19[\s\S]*25:21/);
 await evalJs(`document.querySelector('[aria-label="Текст новости"]').value+=String.fromCharCode(10)+'Проверено тренером.'`);
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Сохранить локально');
 await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Проверено тренером.")'),'local recap saved');
 assert.deepEqual(await evalJs('[...document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button")].filter(b=>b.textContent==="Предпросмотр и публикация").map(b=>b.disabled)'),[true,true]);
 await capture('390-media-recap');await closeSheet();
 await nav('Матчи');await ready('.match-history');await capture('390-match-history');
 await expandCoach('Разбор матчей');await clickText('button','TeachAI · Анализ матчей');await ready('.teach-ai');await capture('390-teachai-hub');
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Сравнение матчей');await ready('.teach-ai');await capture('390-teachai-compare');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Назад');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Тактическая разведка');await ready('.teach-ai');await capture('390-teachai-scout');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Назад');
 await evalJs('(async()=>{const C=await import("./js/coach.js"),A=await import("./js/screens/teach-ai.js"),data=await C.loadCoach(),m=data.coachMatches.find(m=>m.sets.length);if(!m)throw Error("No saved demo match");A.openTeachAI(m,C.teamView(data,m.teamId));return true})()');
 await ready('.teach-ai-score');await capture('390-teachai-review');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Каких данных не хватает?');assert.match(await evalJs('document.querySelector(".teach-ai-answer").textContent'),/Источник/);
 assert.equal(await evalJs('document.querySelectorAll(".teach-ai input[type=password]").length'),0);await closeSheet();
 // The test match uses the production screen/engine but must not alter production IndexedDB or publish.
 const coachBefore=await evalJs('(async()=>{const C=await import("./js/coach.js");return JSON.stringify(await C.loadCoach())})()');
 await nav('Матчи');await expandCoach('Подготовка и завершение матча');await clickText('button','Тестовый LIVE-матч');await ready('.sheet.show');await evalJs('Array.from(document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) label")).find(n=>n.textContent.startsWith("Формат теста")).querySelector("select").value="1"');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Быстрый тест · до 5 очков');await ready('.vp-board-points');
 assert.ok(await evalJs('document.querySelector(".match-live-label").textContent.includes("ТЕСТ")'));
 assert.equal(await evalJs('document.querySelectorAll(".vp-mini-player").length'),12);
 async function assertCourtComposition(){
  assert.ok(await evalJs(`(()=>{
   const [left,right]=[...document.querySelectorAll('.vp-board-score .vp-mini-court')].map(n=>n.getBoundingClientRect());
   return Math.abs(left.right-right.left)<2&&Math.abs(left.top-right.top)<2&&Math.abs(left.bottom-right.bottom)<2
    &&[...document.querySelectorAll('.cs-live-scorecard')].every(n=>n.getBoundingClientRect().bottom<=left.top)
    &&[...document.querySelectorAll('.vp-board-score .vp-mini-player')].every(n=>n.getBoundingClientRect().height>=44);
  })()`),'aligned court halves, score above the net and 44px touch targets');
 }
 await assertCourtComposition();
 await viewport(320,720);await assertCourtComposition();await capture('320-coach-live-reference');
 await viewport(1440,900);await theme('dark');await assertCourtComposition();await capture('1440-coach-live-reference');
 await viewport(390,844);await theme('light');
 await click('.vp-points .vp-ours');await click('[data-reason="tip"]');await click('.vp-author-grid [data-player][data-position-zone="3"]');await ready('[data-assist-player="test-a-2"]');await click('[data-assist-player="test-a-2"]');await click('[data-ending="clean"]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Начислить очко');
 await wait(()=>evalJs('document.querySelector(".vp-score-side.ours strong")?.textContent==="1"'),'rehearsal first point');
 assert.ok(await evalJs('document.querySelector("[data-live-save-status]").textContent.includes("Сохранено")'));
 assert.equal(await evalJs('JSON.parse(localStorage.getItem("teachapp.live.rehearsal.v1")).events[0].assist'),'test-a-2');
 await capture('390-live-rehearsal');
 await click('.vp-points .vp-ours');await click('[data-reason="ace"]');await ready('[data-ending="error"]');
 assert.equal(await evalJs('document.querySelectorAll(".match-attribution [data-player]").length'),0);
 await click('[data-ending="error"]');await click('[data-defender="test-b-1"]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Начислить очко');
 await wait(()=>evalJs('document.querySelector(".vp-score-side.ours strong")?.textContent==="2"'),'ace and reception error single score');
 assert.deepEqual(await evalJs('(()=>{const e=JSON.parse(localStorage.getItem("teachapp.live.rehearsal.v1")).events.at(-1);return [e.kind,e.player,e.ending,e.secondary.kind,e.secondary.player]})()'),['ace','test-a-1','error','receiveError','test-b-1']);
 await click('.vp-undo');await wait(()=>evalJs('document.querySelector(".vp-score-side.ours strong")?.textContent==="1"'),'undo ace with error');
 assert.ok(await evalJs('document.querySelector(".vp-live-studio")&&document.querySelector(".vp-live-status-strip")&&document.querySelectorAll(".vp-tabs button").length===4'));
 await clickText('.vp-tabs button','Эфир');await ready('.vp-broadcast-intro');
 assert.equal(await evalJs('document.querySelectorAll(".vp-board-points").length'),0);
 assert.match(await evalJs('document.querySelector(".vp-broadcast-intro").textContent'),/Тестовый матч/);
 await capture('390-live-broadcast');
 await clickText('.vp-tabs button','Матч');await ready('.vp-board-points');
 for(const [w,h] of [[320,740],[844,390],[1280,900]]){
  await viewport(w,h);await capture(w+'-live-studio');
  assert.ok(await evalJs('(()=>{const p=document.querySelector(".vp-board-points"),r=p.getBoundingClientRect();return r.left>=-2&&r.right<=innerWidth+2&&p.querySelectorAll("button").length===3})()'));
 }
 await viewport(390,844);

 assert.ok(await evalJs('document.querySelector(".court-time-panel").textContent.includes("Пауза времени")'));
 const ownTimeout='.vp-live button[data-timeout-side=ours]';
 await ready(ownTimeout);
 assert.ok(await evalJs('(()=>{const n=document.querySelector('+JSON.stringify(ownTimeout)+');return n.getClientRects().length>0&&!n.disabled&&n.getAttribute("aria-label")?.startsWith("Тайм-аут ")})()'),'our actual timeout button is visible and enabled');
 await click(ownTimeout);await ready('.vp-timeout-screen[data-side=ours] [data-timeout-remaining]');
 assert.ok(await evalJs('document.querySelector(".vp-points .vp-ours").disabled'));
 const heldClock=await evalJs('document.querySelector(".court-time-panel [data-court-time]").textContent');await sleep(1100);assert.equal(await evalJs('document.querySelector(".court-time-panel [data-court-time]").textContent'),heldClock);
 assert.ok(await evalJs('(()=>{const n=document.querySelector(".vp-timeout-screen"),r=n.getBoundingClientRect();return Math.abs(r.width-innerWidth)<2&&Math.abs(r.height-innerHeight)<2})()'));
 await clickText('.vp-timeout-screen button','Закончить тайм-аут');await wait(()=>evalJs('!document.querySelector("[data-timeout-remaining]")'),'timeout ended');
 await wait(()=>evalJs('document.querySelector(".court-time-panel").textContent.includes("Пауза времени")'),'timeout resume');
 // Undo only the two timeout events so the subsequent replay fixture stays unchanged.
 await click('.vp-undo');await ready('[data-timeout-remaining]');await click('.vp-undo');await wait(()=>evalJs('!document.querySelector("[data-timeout-remaining]")'),'undo timeout');
 console.log('LIVE 6.0.7 PASS: auto-start clock, assist step, timeout countdown and early resume.');
 const smokeFixture=await evalJs('window.__smoke');
 await send('Page.reload',{ignoreCache:false});await ready('.vp-board-points');await wait(()=>evalJs('document.querySelector(".vp-score-side.ours strong")?.textContent==="1"'),'automatic rehearsal recovery');
 await evalJs('window.__smoke='+JSON.stringify(smokeFixture));
 await closeSheet();await nav('Матчи');await expandCoach('Подготовка и завершение матча');await clickText('button','Тестовый LIVE-матч');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Продолжить / открыть тест');
 await wait(()=>evalJs('document.querySelector(".vp-score-side.ours strong")?.textContent==="1"'),'rehearsal resumed');
 await click('.vp-undo');await wait(()=>evalJs('document.querySelector(".vp-score-side.ours strong")?.textContent==="0"'),'rehearsal undo');
 assert.equal(await evalJs('(async()=>{const C=await import("./js/coach.js");return JSON.stringify(await C.loadCoach())})()'),coachBefore);
 assert.equal(await evalJs('JSON.parse(localStorage.getItem("teachapp.live.rehearsal.v1")).events.length'),0);
 // The same end-of-match controls are used in real and test matches.
 await click('.vp-points .vp-theirs');await click('[data-reason="kill"]');
 await click('.vp-author-grid [data-player][data-position-zone="3"]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Без ассиста');await click('[data-ending="clean"]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Начислить очко');
 await wait(()=>evalJs('document.querySelector(".vp-score-side.theirs strong")?.textContent==="1"'),'rehearsal away MVP point');
 await click('.vp-points .vp-ours');await click('[data-reason="tip"]');
 await click('.vp-author-grid [data-player][data-position-zone="3"]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Без ассиста');await click('[data-ending="clean"]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Начислить очко');
 await wait(()=>evalJs('document.querySelector(".vp-score-side.ours strong")?.textContent==="1"'),'rehearsal own MVP point');
 for(let i=2;i<=5;i++){await click('.vp-points .vp-ours');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Без детализации');await wait(()=>evalJs('document.querySelector(".vp-score-side.ours strong")?.textContent==='+JSON.stringify(String(i))),'finish test point '+i);}
 await ready('.vp-mvp-review');
 const proposed=await evalJs('Array.from(document.querySelectorAll(".vp-mvp-review select")).map(n=>n.value)');
 assert.deepEqual(proposed,['p:test-a-3','p:test-b-3']);
 await evalJs(`(()=>{const n=document.querySelector('.vp-mvp-review select');n.value='p:test-a-2';n.dispatchEvent(new Event('change'));return true})()`);
 await capture('390-live-mvp-review');
 await clickText('.vp-mvp-review button','Подтвердить MVP и сохранить матч');await ready('.cs-result-saved');
 assert.match(await evalJs('document.querySelector(".cs-result-saved").textContent'),/MVP обеих команд.*№2.*№3/s);
 await clickText('.cs-result-saved button','Просмотреть протокол');await ready('.vp-report');
 assert.match(await evalJs('document.querySelector(".vp-report").textContent'),/MVP обеих команд.*№2.*№3/s);
 assert.equal(await evalJs('(async()=>{const C=await import("./js/coach.js");return JSON.stringify(await C.loadCoach())})()'),coachBefore);
 console.log('LIVE MVP PASS: suggested for both teams, coach override, report, rehearsal isolation.');
 await closeSheet();
 await expandCoach('Подготовка и завершение матча');
 // Instrument the real LIVE center: opening it must not read archived matches or other teams.
 await evalJs(`(()=>{const seen=[],idx=IDBIndex.prototype.getAll,all=IDBObjectStore.prototype.getAll;IDBIndex.prototype.getAll=function(...a){seen.push([this.objectStore.name,this.name,a[0]]);return idx.apply(this,a);};IDBObjectStore.prototype.getAll=function(...a){seen.push([this.name,'all']);return all.apply(this,a);};window.__liveReads={seen,restore:()=>{IDBIndex.prototype.getAll=idx;IDBObjectStore.prototype.getAll=all;}};})()`);
 await clickText('button','Площадка и LIVE-матч');await wait(()=>evalJs('Array.from(document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button")).some(n=>n.textContent==="+ Новый подробный матч")'),'scoped LIVE center');
 const liveReads=await evalJs(`(()=>{const r=window.__liveReads;r.restore();delete window.__liveReads;return r.seen.filter(x=>x[0].startsWith('coach'));})()`);
 assert.deepEqual(liveReads.map(x=>x[0]).sort(),['coachLineups','coachLive','coachPlayers']);assert.ok(liveReads.every(x=>x[1]==='teamId'&&x[2]===liveReads[0][2]));console.log('LIVE CENTER READ BUDGET PASS: 3 team indexes, no historical match reads.');
 await closeSheet();
 await clickText('button','Предматчевое досье');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) input[aria-label="Соперник для досье"]');await capture('390-pre-match-dossier');await closeSheet();await expandCoach('Разбор и действия');await clickText('button','Результат на зрительский сайт');await ready('.public-result-score');assert.equal(await evalJs('document.querySelector(".public-result-score").textContent'),'2 : 0');await capture('390-public-result-preview');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','PNG результата');await ready('.sheet canvas');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','+ Прямоугольник');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Слой по центру');assert.equal(await evalJs('document.querySelector(\'input[aria-label="X (%) слоя 1"]\').value'),'30');assert.equal(await evalJs('document.querySelector(\'input[aria-label="Y (%) слоя 1"]\').value'),'44');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Удалить слой');await capture('390-studio');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Сохранить фирменный стиль');assert.ok(await evalJs('document.querySelector(".studio-status").textContent.includes("сохранено")'));await wait(()=>evalJs('document.querySelector(".studio-editor textarea[aria-label]")?.value.includes("2 : 0")'),'studio publication');await capture('390-studio-batch');await closeSheet();await clickText('button','Площадка и LIVE-матч');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Предматчевая проверка');await wait(()=>evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("пробная запись и удаление прошли")'),'pre-match storage probe');await capture('390-live-preflight');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Назад');await wait(()=>evalJs('Array.from(document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button")).some(n=>n.textContent==="Публичная страница команды")'),'return from preflight to loaded match center');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Публичная страница команды');await ready('.vp-portal-status');await capture('390-public-portal-settings');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','+ Добавить результат из истории');await ready('input[aria-label="Поиск результата"]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Выбрать результат');await ready('.public-result-score');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Назад');await ready('input[aria-label="Поиск результата"]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Назад');await ready('.vp-portal-status');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Назад');await wait(()=>evalJs('Array.from(document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button")).some(n=>n.textContent==="Продолжить матч")'),'back to match center');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Продолжить матч');await ready('.vp-court');await sleep(320);await capture('390-live');
 assert.equal(await evalJs('document.querySelectorAll(".vp-mini-player").length'),12);
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Запустить время');await wait(()=>evalJs('document.querySelector(".court-time-panel")?.textContent.includes("Пауза времени")'),'clock running');
 await wait(()=>evalJs('document.querySelector(".court-time-panel [data-court-time]").textContent!=="0:00"'),'live clock ticks');
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Пауза времени');await wait(()=>evalJs('document.querySelector(".court-time-panel")?.textContent.includes("Возобновить время")'),'clock paused');
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Возобновить время');await wait(()=>evalJs('document.querySelector(".court-time-panel")?.textContent.includes("Пауза времени")'),'clock resumed');
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','↔ Сменить стороны');
 assert.equal(await evalJs('document.querySelector(".vp-board-score .vp-score-side").classList.contains("theirs")'),true);
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','↔ Сменить стороны');
 await click('.vp-score-side.ours .vp-mini-player');await ready('.vp-player-overlay');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Отмена');await ready('.vp-board-points');
 await click('.vp-bench-open');await ready('[data-sub-out]');await capture('390-live-bench');await click('[data-sub-out]');await ready('[data-sub-in]');await capture('390-live-substitute');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Отмена');await ready('.vp-board-points');
 await click('.vp-points .vp-ours');await ready('.match-attribution');
 assert.equal(await evalJs('document.querySelector(".vp-score-side.ours strong").textContent'),'0');
 await capture('390-live-reasons');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Отмена');await ready('.vp-points');
 assert.equal(await evalJs('document.querySelector(".vp-score-side.ours strong").textContent'),'0');
 await click('.vp-points .vp-ours');await ready('.match-attribution');await click('[data-reason="tip"]');await ready('.vp-author-grid [data-player]');await capture('390-live-author');
 await click('.vp-author-grid [data-player]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Без ассиста');await click('[data-ending="unknown"]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Начислить очко');await ready('.vp-points');
 assert.equal(await evalJs('document.querySelector(".vp-score-side.ours strong").textContent'),'1');
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) summary','Детали последнего очка');await click('[data-zone="4"]');
 await wait(()=>evalJs('document.querySelector(".vp-recent-history li")?.textContent.includes("зона 4")'),'placement saved');
 await clickText('.vp-tabs button','Статистика');await ready('.vp-heat-grid');
 assert.equal(await evalJs('Array.from(document.querySelectorAll(".vp-heat-cell")).some(n=>n.getAttribute("aria-label")==="Зона 4: 1")'),true);
 assert.ok(await evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Связка передачи и атаки")&&document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("До и после замен")&&document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("На приёме")'));
 assert.ok(await evalJs('document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Результативные связки (ассисты)")&&document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Фактический порядок P1–P6")&&document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))")?.textContent.includes("Серии набранных и потерянных очков")'));
 await ready('.vp-live-overview');assert.ok(await evalJs('document.querySelector(".vp-live-overview").textContent.includes("Детализация 1/1")'));
 await capture('390-live-analytics');
 await clickText('.vp-tabs button','События');await clickText('.vp-history-row button','Уточнить');await ready('[data-rally-attribution-preview]');
 const saveRally='[...document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button")].find(b=>b.textContent==="Сохранить уточнение")';
 assert.equal(await evalJs(saveRally+'?.disabled'),true,'an unchanged rally should not write a new revision');
 assert.ok(await evalJs('document.querySelector("[data-rally-attribution-preview]").textContent.includes("Пока без изменений")'));
 await evalJs(`(()=>{const n=[...document.querySelectorAll(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) label')].find(l=>l.firstElementChild?.textContent==='Зона завершения').querySelector('select');n.value='5';n.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 assert.equal(await evalJs(saveRally+'?.disabled'),false,'a valid zone change can be saved');
 assert.ok(await evalJs('document.querySelector("[data-rally-attribution-preview]").textContent.includes("Счёт 1 : 0 и подача не меняются")'));
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Сохранить уточнение');
 await wait(()=>evalJs('[...document.querySelectorAll(".vp-history-row")].some(row=>row.textContent.includes(" · 1:0 · ")&&row.textContent.includes("зона 5"))'),'saved zone and unchanged score in history');
 await clickText('.vp-tabs button','Матч');await ready('.vp-undo');
 await click('.vp-scout-open');await ready('.vp-scout-panel');await capture('390-live-scout');await click('.vp-radar-grid .vp-scout-cell');assert.equal(await evalJs('document.querySelector(".vp-scout-cell[aria-pressed=true]")?.getAttribute("aria-pressed")'),'true');
 await click('[data-scout-entry]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Вернуться к матчу');await ready('.vp-undo');
 await click('.vp-undo');await wait(()=>evalJs('document.querySelector(".vp-score-side.ours strong")?.textContent==="0"'),'undo score');
 await click('.vp-points .vp-ours');await click('[data-reason="tip"]');await click('.vp-author-grid [data-player]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Без ассиста');await click('[data-ending="error"]');await click('[data-defender][data-position-zone="6"]');await ready('[data-scout-zone]');await click('[data-scout-zone="6"]');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Начислить очко');await wait(()=>evalJs('document.querySelector(".vp-score-side.ours strong")?.textContent==="1"'),'scout point saved');
 await click('.vp-scout-open');await ready('.vp-scout-panel');assert.ok(await evalJs('document.querySelector(".vp-scout-panel").textContent.includes("с зоной: 1 из 1")'));await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Вернуться к матчу');await click('.vp-undo');await wait(()=>evalJs('document.querySelector(".vp-score-side.ours strong")?.textContent==="0"'),'scout undo');
 await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Пауза времени');await wait(()=>evalJs('document.querySelector(".court-time-panel")?.textContent.includes("Возобновить время")'),'clock paused before leaving');
 await closeSheet();
 await nav('Главная');await ready('.coach-body .dashboard-metrics');await theme('dark');await ready('.coach-body .dashboard-metrics');await capture('390-coach-dark');
 await viewport(320,740);await capture('320-coach-dark');
 await click('.cs-shell-menu > summary');await clickText('.cs-shell-menu button','Школьный кабинет');await nav('Главная');await ready('.dashboard');await capture('320-school-dark');
 await viewport(844,390);await capture('844-landscape-dark');
 await viewport(768,1024);await nav('Журнал');await ready('table.journal');await capture('768-journal-dark');

 await viewport(1280,900);
 // Populate a full trimester and verify real scroll geometry, not only DOM presence.
 await evalJs("(async()=>{const S=await import('./js/store.js'),M=await import('./js/model.js');const id=S.state.currentClassId,period=S.currentTrimester();for(let i=0;i<32;i++){const d=M.addDays(period.from,i);if(d<=period.to)await S.addLesson(id,d);}return true})()");
 // A pre-existing journal table may still be visible while store notifications
 // finish rendering the new lessons. Wait for the actual populated geometry.
 await wait(()=>evalJs('(()=>{const g=document.querySelector(".journal-grid");return Boolean(g&&g.querySelectorAll("th.col-lesson").length>=32&&g.scrollWidth>g.clientWidth)})()'),'populated trimester journal with horizontal overflow');
 const geometry=await evalJs('(()=>{const g=document.querySelector(".journal-grid"),a=g.querySelector("th.col-num"),b=g.querySelector("th.col-name"),end=g.querySelector("th.col-sum:last-child");document.querySelector(".journal-scroll-end").click();const right=g.getBoundingClientRect().right;const reached=end.getBoundingClientRect().right<=right+2;const scrolled=g.scrollLeft>0;document.querySelector(".journal-scroll-controls input").value=0;document.querySelector(".journal-scroll-controls input").dispatchEvent(new Event("input"));return {scrolled,reached,aligned:getComputedStyle(a).verticalAlign==="middle"&&getComputedStyle(b).verticalAlign==="middle",back:g.scrollLeft===0}})()');
 assert.deepEqual(geometry,{scrolled:true,reached:true,aligned:true,back:true});
 await capture('1280-journal-dark');
 // Larger synthetic class, isolated from the pre-existing fixture, removed only after this smoke.
 await evalJs(`(async()=>{const S=await import('./js/store.js'),D=await import('./js/db.js'),M=await import('./js/model.js'),period=S.currentTrimester(),old=S.state.currentClassId,c='perf-synthetic-class';window.__smoke.oldClass=old;await D.transaction(['classes','students','lessons','marks'],'readwrite',async s=>{await s.classes.add({id:c,name:'10Б'});for(let p=0;p<30;p++)await s.students.add({id:'perf-p'+p,classId:c,number:p+1,fullName:'Синтетический Ученик '+p,normGroup:'girls'});for(let l=0;l<36;l++){const date=M.addDays(period.from,l),id='perf-l'+l;await s.lessons.add({id,classId:c,date,topicId:null,note:'',held:date<=M.todayIso()});for(let p=0;p<30;p++)if(date<=M.todayIso())await s.marks.add({id:'perf-m'+l+'-'+p,lessonId:id,studentId:'perf-p'+p,value:'4',flag:null,source:'manual',weight:1});}});await S.load();S.state.currentClassId=c;S.notify();return true})()`);
 await wait(()=>evalJs('document.querySelectorAll("table.journal tbody tr").length===30'),'large journal rendered');
 for(const [w,h] of [[1280,720],[812,375],[375,812]]){
  await viewport(w,h);
  const y=await evalJs(`(()=>{const grid=document.querySelector('.journal-grid'),last=grid.querySelector('tbody tr:last-child .name-cell');const overflow=grid.scrollHeight-grid.clientHeight;const before=document.scrollingElement.scrollTop;last.scrollIntoView({block:'end',inline:'nearest',behavior:'instant'});return {overflow,gridY:grid.scrollTop,moved:document.scrollingElement.scrollTop>before,visible:last.getBoundingClientRect().bottom<=innerHeight+1}})()`);
  assert.deepEqual(y,{overflow:0,gridY:0,moved:true,visible:true},'Last student reached through page scroll at '+w+'x'+h);
  await evalJs('window.scrollTo({top:0,behavior:"instant"})');
 }

 const dimensions=[[320,740],[375,812],[390,844],[430,932],[768,1024],[844,390],[1280,720],[1920,1080]];
 for(const [w,h] of dimensions){await viewport(w,h);await capture(w+'x'+h+'-large-journal-dark');const g=await evalJs('(()=>{const w=document.querySelector(".journal-grid"),t=w.querySelector("table");document.querySelector(".journal-scroll-end").click();const last=t.querySelector("th.col-sum:last-child"),reachable=last.getBoundingClientRect().right<=w.getBoundingClientRect().right+3;document.querySelector(".journal-scroll-controls input").value=0;document.querySelector(".journal-scroll-controls input").dispatchEvent(new Event("input"));return {rows:t.tBodies[0].rows.length,columns:t.tHead.rows[0].cells.length,reachable,atStart:w.scrollLeft===0}})()');assert.deepEqual(g,{rows:30,columns:40,reachable:true,atStart:true});}
 // Use real mouse input on a filled cell and a different row/date. The
 // active row includes the sticky pupil name; the active column includes its header.
 const hoverCell=async(student,lesson)=>{
  const box=await evalJs(`(()=>{const n=document.querySelector('[data-student="${student}"][data-lesson="${lesson}"]');n.scrollIntoView({block:'center',inline:'nearest'});return n.getBoundingClientRect().toJSON()})()`);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:Math.floor(box.x+box.width/2),y:Math.floor(box.y+box.height/2)});
  await wait(()=>evalJs(`document.querySelector('.journal-guide-active')?.dataset.student==="${student}"&&document.querySelector('.journal-guide-active')?.dataset.lesson==="${lesson}"`),'journal hover intersection');
 };
 await hoverCell('perf-p1','perf-l1');
 assert.deepEqual(await evalJs(`(()=>{const t=document.querySelector('.journal'),h=t.querySelector('thead .journal-guide-column'),r=t.querySelector('.journal-guide-row');return {headers:t.querySelectorAll('thead .journal-guide-column').length,col:t.querySelectorAll('tbody .journal-guide-column').length,rows:t.querySelectorAll('.journal-guide-row').length,header:h.cellIndex,sticky:getComputedStyle(r.querySelector('.col-name')).backgroundImage!=='none',intersection:getComputedStyle(t.querySelector('.journal-guide-active')).backgroundImage!=='none'}})()`),{headers:1,col:30,rows:1,header:3,sticky:true,intersection:true});
 await hoverCell('perf-p2','perf-l2');
 assert.equal(await evalJs("document.querySelector('.journal-guide-column').cellIndex"),4);
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
 await wait(()=>evalJs("!document.querySelector('.journal-guide-active,.journal-guide-column,.journal-guide-row')"),'journal hover cleared outside grid');
 await evalJs(`document.querySelector('[data-student="perf-p0"][data-lesson="perf-l0"]').dispatchEvent(new PointerEvent('pointerover',{pointerType:'touch',bubbles:true}))`);
 assert.equal(await exists('.journal-guide-active'),false,'touch is not hover');
 console.log('JOURNAL CROSSHAIR PASS: mouse row, sticky name, date header, move, leave, touch isolation.');
 await theme('light');await viewport(375,812);await capture('375-large-journal-light');
 // Keyboard navigation between cells in the actual table.
 await evalJs('document.querySelector("table.journal .cell").focus()');await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});assert.equal(await evalJs('document.activeElement.cellIndex'),3);assert.equal(await evalJs('document.activeElement.classList.contains("journal-guide-active")'),true);

 const keyboardState=await evalJs(`(()=>{const t=document.querySelector('table.journal'),cell=t.querySelector('td[data-student=perf-p0][data-lesson=perf-l0]'),key=(name,opts={})=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...opts}));cell.focus();key('End');const end=document.activeElement.cellIndex;key('Home');const home=document.activeElement.cellIndex;key('End',{ctrlKey:true});const last=document.activeElement.dataset.student;key('Home',{ctrlKey:true});const first=document.activeElement.dataset.student;[...document.querySelectorAll('button')].find(b=>b.textContent==='Выбрать ячейки').click();cell.focus();key('ArrowRight',{shiftKey:true});key('ArrowDown',{shiftKey:true});const chosen=[...t.querySelectorAll('.journal-selected')].map(c=>c.dataset.student+'|'+c.dataset.lesson);key('Escape');const cleared=t.querySelectorAll('.journal-selected').length;const search=document.querySelector('[aria-label="Найти ученика в журнале"]');search.value='Ученик 2';search.dispatchEvent(new Event('input',{bubbles:true}));const focusable=[...t.querySelectorAll('td.cell[tabindex="0"]')];const visible=focusable.length===1&&!focusable[0].parentElement.hidden;search.value='';search.dispatchEvent(new Event('input',{bubbles:true}));return {end,home,last,first,chosen,cleared,visible}})()`);
 assert.deepEqual(keyboardState,{end:37,home:2,last:'perf-p29',first:'perf-p0',chosen:['perf-p0|perf-l0','perf-p0|perf-l1','perf-p1|perf-l0','perf-p1|perf-l1'],cleared:0,visible:true});
 console.log('JOURNAL KEYBOARD RANGE PASS: roving focus, Home/End, filtered rows, Shift rectangle and Escape cancellation.');

 // The delegated Enter handler opens the correct cell and the incremental
 // mark patch keeps the table and all unchanged badge nodes alive.
 await evalJs('document.querySelector("table.journal td[data-student=perf-p0][data-lesson=perf-l0]").focus()');
 await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) .sheet-buttons');await closeSheet();
 await evalJs(`(async()=>{const S=await import('./js/store.js');const table=document.querySelector('table.journal'),cells=[...table.querySelectorAll('td.cell')],target=cells.find(c=>c.dataset.student==='perf-p0'&&c.dataset.lesson==='perf-l0');const unrelated=table.querySelector('td[data-student=perf-p1]').parentElement.querySelector('.col-sum:last-child');let otherWrites=0;const observer=new MutationObserver(records=>{otherWrites+=records.length;});observer.observe(unrelated,{attributes:true,childList:true,characterData:true,subtree:true});window.__journalPatch={table,target,unchanged:cells.filter(c=>c!==target).map(c=>[c,c.firstChild.firstChild]),otherWrites:()=>otherWrites+observer.takeRecords().length,stop:()=>observer.disconnect()};await S.setMark('perf-p0','perf-l0',{value:'5'});return true;})()`);
 await wait(()=>evalJs('document.querySelector("td[data-student=perf-p0][data-lesson=perf-l0] .badge")?.textContent==="5"'),'incremental journal mark');
 assert.deepEqual(await evalJs('(()=>{const p=window.__journalPatch;return {sameTable:p.table===document.querySelector("table.journal"),sameCell:p.target.isConnected,unchanged:p.unchanged.every(([c,n])=>c.isConnected&&c.firstChild.firstChild===n),count:p.unchanged.length,otherWrites:p.otherWrites()};})()'),{sameTable:true,sameCell:true,unchanged:true,count:1079,otherWrites:0});await evalJs('window.__journalPatch.stop();delete window.__journalPatch');
 console.log('JOURNAL PATCH PASS: delegated keyboard action, 1079 unchanged badge nodes retained after one saved grade.');
 console.log('LARGE JOURNAL PASS: 30 pupils x 36 lessons, 8 viewport sizes, light/dark, scroll to totals and keyboard navigation; DOM cells '+await evalJs('document.querySelectorAll("table.journal td").length'));
 await evalJs(`(async()=>{const S=await import('./js/store.js');await S.deleteClass('perf-synthetic-class');S.state.currentClassId=window.__smoke.oldClass;S.notify();return true})()`);await wait(()=>evalJs('document.querySelectorAll("table.journal tbody tr").length===8'),'restore original synthetic fixture');
 await viewport(1280,900);await theme('dark');await nav('Главная');await capture('1280-school-dark');
 await theme('light');await capture('1280-school-light');
 await click('.privacy-action');await ready('.privacy-cover');assert.equal(await evalJs('document.querySelector("#app").inert'),true);await clickText('.privacy-cover button','Показать данные');assert.equal(await evalJs('document.querySelector("#app").inert'),false);
 await evalJs('(async()=>{await (await import("./js/privacy-shield.js")).changeScreenLock({next:"384729"});return true;})()');await send('Page.reload',{ignoreCache:false});await ready('.privacy-cover input[type=password]:not([hidden])');await ready('.workspace-nav');assert.equal(await evalJs('document.querySelector("#app").inert'),true);await capture('1280-screen-lock');await evalJs('document.querySelector(".privacy-cover input").value="384729"');await clickText('.privacy-cover button','Разблокировать');await wait(()=>evalJs('!document.querySelector(".privacy-cover")&&!document.querySelector("#app").inert'),'unlock');await evalJs('(async()=>{await (await import("./js/privacy-shield.js")).changeScreenLock({current:"384729",next:null});return true;})()');
 await viewport(390,844);
 await nav('Ещё');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Настройки');await ready('.settings-group');await sleep(350);await clickText('.settings-nav button','Данные');await clickText('button','Выборочная копия / восстановление');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','Создать выборочную копию');await ready('select[aria-label="Область выборочной копии"]');await capture('390-selective-backup');await closeSheet();await nav('Главная');await ready('.dashboard');
 await wait(()=>evalJs('(async()=>{const r=await navigator.serviceWorker.getRegistration();return Boolean(r?.active&&navigator.serviceWorker.controller)})()'),'service worker active',30000);
 // Public viewer is a separate navigation even when the private PWA worker controls the origin.
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.pathname.startsWith('/live/')){window.EventSource=class{constructor(url){this.handlers={};window.__portalTestPush=data=>this.handlers.put?.({type:'put',data:JSON.stringify({path:'/',data})});setTimeout(()=>this.onopen?.(),0);}addEventListener(k,f){this.handlers[k]=f;}close(){}};}`});
 await send('Page.navigate',{url:origin+'/live/?db=https%3A%2F%2Fdemo.firebaseio.com&owner=owner&team=team'});await ready('#portal');
 await wait(()=>evalJs('typeof window.__portalTestPush==="function"'),'mock public stream');
 const upcoming={schema:1,team:'Демо-команда',updatedAt:Date.now(),schedule:[{id:'f1',opponent:'Гости',startAt:Date.now()+3600000}],archive:[]};
 await evalJs('window.__portalTestPush('+JSON.stringify(upcoming)+')');await ready('.clock');
 const checkPublicNav=async()=>{
  const result=await evalJs(`(()=>{
   const nav=document.querySelector('.portal-nav'),rect=nav.getBoundingClientRect();
   const items=[...nav.querySelectorAll('button')].map(button=>{
    const range=document.createRange();
    range.selectNodeContents(button);
    return {
     label:button.textContent,box:button.getBoundingClientRect().toJSON(),
     text:range.getBoundingClientRect().toJSON(),fragments:range.getClientRects().length
    };
   });
   return {width:innerWidth,nav:rect.toJSON(),items};
  })()`);
  assert.deepEqual(result.items.map(item=>item.label),['Главная','Матчи','Турниры','Команды','Игроки']);
  assert.ok(result.nav.left>=-1&&result.nav.right<=result.width+1,'Navigation outside viewport');
  for(const [index,{label,box,text,fragments}] of result.items.entries()){
   assert.equal(fragments,1,'Wrapped navigation label: '+label+' @ '+result.width);
   assert.ok(text.left>=box.left-1&&text.right<=box.right+1&&text.top>=box.top-1&&text.bottom<=box.bottom+1,'Label outside button: '+label+' @ '+result.width);
   for(const {box:other} of result.items.slice(index+1)){
    assert.ok(box.right<=other.left+1||other.right<=box.left+1||box.bottom<=other.top+1||other.bottom<=box.top+1,'Navigation buttons overlap');
   }
  }
  console.log('PUBLIC NAV PASS: '+result.width+'px, five single-line labels contained in disjoint buttons');
 };
 await checkPublicNav();await capture('390-public-upcoming');await ready('.fan-choice-row');await click('.fan-choice-row button');assert.ok(await evalJs('document.querySelector(".fan-choice-status").textContent.includes("Ваш выбор")'));
 const longTeam='Волейбольная команда '+('Сверхдлинноеназвание'.repeat(3));await evalJs('window.__portalTestPush('+JSON.stringify({...upcoming,team:longTeam})+')');
 const checkTeamLayout=async width=>{
  await viewport(width,844);
  await checkPublicNav();
  const bounds=await evalJs(`({
   content:document.documentElement.scrollWidth,
   brandRight:document.querySelector('.brand').getBoundingClientRect().right
  })`);
  assert.ok(bounds.content<=width+1,'Long team name widened '+width+'px viewport to '+bounds.content);
  assert.ok(bounds.brandRight<=width+1,'Brand overflows '+width+'px viewport');
 };
 for(const width of [320,360,375,390,430,768,1024,1440])await checkTeamLayout(width);
 await viewport(390,844);await evalJs('window.__portalTestPush('+JSON.stringify(upcoming)+')');assert.equal(await evalJs('document.querySelectorAll(".credit a").length'),0);assert.ok(await evalJs('document.querySelector(".credit").textContent.includes("Дочерний проект TeachApp")'));assert.equal(await evalJs('document.querySelector("#brand-team").textContent'),upcoming.team);assert.ok(await evalJs('parseFloat(getComputedStyle(document.querySelector("#connection")).fontSize)>=14'));await click('#portal-nav [data-tab=matches]');await click('#portal [data-tab=schedule]');await ready('.fixture');await capture('390-public-schedule');const fixtureHref=await evalJs('document.querySelector(".fixture a").href');assert.equal(new URL(fixtureHref).searchParams.get('fixture'),'f1');await send('Page.navigate',{url:fixtureHref});await wait(()=>evalJs('typeof window.__portalTestPush==="function"&&location.search.includes("fixture=f1")'),'fixture route');await evalJs('window.__portalTestPush('+JSON.stringify(upcoming)+')');await ready('.clock');await capture('390-public-fixture');
 const current={id:'m1',opponent:'Гости',startedAt:Date.now(),status:'live',set:1,score:{ours:8,theirs:6},setsWon:{ours:0,theirs:0},sets:[],serve:'ours',colors:{ours:'blue',theirs:'red'},events:[{set:1,score:'7:6',side:'theirs',kind:'point',actor:'theirs'},{set:1,score:'8:6',side:'ours',kind:'tip',actor:'ours',number:8}],stats:[{side:'ours',number:8,points:1,attack:1,tip:1,ace:0,block:0}],scheduledId:'f1'};
 await evalJs('window.__portalTestPush('+JSON.stringify({...upcoming,team:longTeam,match:{...current,opponent:longTeam}})+')');
 for(const width of [320,390,1280])await checkTeamLayout(width);
 await viewport(390,844);
 await evalJs('window.__portalTestPush('+JSON.stringify({...upcoming,match:current})+')');await click('[data-live-match-tab=timeline]');await ready('.event');assert.equal(await exists('.workspace-nav'),false);await click('[data-live-match-tab=stats]');await ready('.fan-stat-sort');assert.ok(await evalJs('document.querySelector(".portal-age")?.textContent.includes("Последняя публикация")'));await capture('390-public-live');await evalJs('window.__portalTestPush('+JSON.stringify({...upcoming,match:{...current,score:{ours:9,theirs:6}}})+')');await wait(()=>evalJs('document.querySelector("[data-score-side=ours]")?.textContent==="9"'),'animated public score');assert.equal(await evalJs('document.querySelector("#fan-motion").hidden'),true);await evalJs('document.querySelector("#fan-motion").click();document.querySelector("#fan-motion").click();true');assert.equal(await evalJs('document.documentElement.dataset.motion'),'off');await capture('390-public-motion-off');
 await click('[data-live-match-tab=timeline]');
 await evalJs('document.querySelector(".rally-slider").focus({preventScroll:true})');
 for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'ArrowLeft',code:'ArrowLeft',windowsVirtualKeyCode:37});
 assert.equal(await evalJs('document.querySelector(".rally-score").textContent'),'7:6');
 await click('.rally-latest');
 assert.equal(await evalJs('document.querySelector(".rally-score").textContent'),'8:6');
 await evalJs('window.scrollTo(0,0)');
 await viewport(320,740);await checkPublicNav();await capture('320-public-live');assert.equal(await evalJs('document.querySelector("#theme").hidden'),true);await evalJs('document.querySelector("#theme").click();true');assert.equal(await evalJs('document.documentElement.dataset.theme'),'light');await capture('320-public-light');await viewport(1280,900);await checkPublicNav();await capture('1280-public-live');await click('.scoreboard-toggle');await ready('#match-scoreboard');assert.equal(await evalJs('document.querySelector("#match-scoreboard").getAttribute("aria-modal")'), 'true');await capture('1280-public-scoreboard');await evalJs('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');assert.equal(await exists('body.fan-fullscreen'),false);await send('Page.navigate',{url:origin+'/live/?db=https%3A%2F%2Fdemo.firebaseio.com&owner=owner&team=team'});await wait(()=>evalJs('typeof window.__portalTestPush==="function"&&!location.search.includes("fixture=")'),'general portal route');
 const archiveDemo=[0,1,2,3,4].map((i)=>({id:'result_'+i,opponent:['Школа 94','Лицей 102','Школа 115','СОШ №147','Очень длинное название команды для проверки'][i],startedAt:Date.UTC(2026,10,15)-i*86400000,setsWon:i===2?{ours:0,theirs:3}:{ours:3,theirs:1},sets:i===2?[{ours:20,theirs:25},{ours:22,theirs:25},{ours:19,theirs:25}]:[{ours:23,theirs:25},{ours:25,theirs:19},{ours:25,theirs:15},{ours:25,theirs:21}]}));
 await evalJs('window.__portalTestPush('+JSON.stringify({...upcoming,schedule:[],archive:archiveDemo})+')');await ready('.result-card');await capture('1280-public-results-light');assert.equal(await evalJs('document.querySelector("#theme").hidden'),true);await evalJs('document.querySelector("#theme").click();true');await capture('1280-public-results-dark');await click('#portal-nav [data-tab=matches]');await click('#portal [data-tab=results]');await click('[data-filter=loss]');assert.equal(await evalJs('document.querySelectorAll(".result-card").length'),1);await click('[data-filter=win]');assert.equal(await evalJs('document.querySelectorAll(".result-card .trophy").length'),4);await click('[data-filter=all]');assert.equal(await evalJs('document.querySelectorAll(".result-card").length'),5);
 assert.ok(await evalJs('document.querySelector("#portal").textContent.includes("одинаковый перевес в 4 партиях") && document.querySelector("#portal").textContent.includes("98 · одинаковый итог в 4 матчах")'));
 await evalJs('(()=>{const n=document.querySelector(".archive-search");n.value="Лицей 102";n.dispatchEvent(new Event("input"));})()');assert.equal(await evalJs('document.querySelectorAll(".result-card").length'),1);await capture('1280-public-search');await clickText('button','Очистить поиск');assert.equal(await evalJs('document.querySelectorAll(".result-card").length'),5);
 await click('[data-tab=overview]');const cardPng=await evalJs('(async()=>{const a=await import("../js/public-archive.js"),m=await import("../js/media-studio.js"),c=document.createElement("canvas");m.paintStudio(c,a.publicResultCard("Демо",'+JSON.stringify(archiveDemo[0])+'));const b=await m.canvasPng(c);const v=new Uint8Array(await b.arrayBuffer());return {type:b.type,width:c.width,height:c.height,signature:Array.from(v.slice(0,8))};})()');assert.deepEqual(cardPng,{type:'image/png',width:1080,height:1080,signature:[137,80,78,71,13,10,26,10]});await click('#portal-nav [data-tab=matches]');await click('#portal [data-tab=results]');await viewport(320,740);await capture('320-public-results');await viewport(390,844);await capture('390-public-results');
 await send('Page.navigate',{url:origin+'/index.html'});await ready('.workspace-nav');await ready('.dashboard');
 const version=JSON.parse(await readFile(join(root,'package.json'),'utf8')).version;
 const cached=await evalJs('(async()=>{const keys=await caches.keys();return keys.some(k=>k.endsWith('+JSON.stringify('v'+version)+'))})()');assert.equal(cached,true);
 await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 server.close();server.closeAllConnections?.();closed=true;
 await send('Page.reload',{ignoreCache:false});await ready('.workspace-nav');await ready('.dashboard');
 const count=await evalJs('(async()=>{const S=await import("./js/store.js"),C=await import("./js/coach.js");return {pupils:S.state.students.length,teams:(await C.loadCoach()).coachTeams.length,marks:S.state.marks.length}})()');assert.deepEqual(count,{pupils:9,teams:1,marks:1});assert.equal(await evalJs(`(async()=>{const W=await import('./js/workbench.js');return (await W.listWork('normAssignment')).length})()`),1);
 await capture('390-offline-reload');
 const studioOffline=await evalJs('(async()=>{const m=await import("./js/media-studio.js"),c=document.createElement("canvas"),b=await m.studioBatch(c,{team:"Демо",score:"2:0"},["square","story","wide"],{text:"Демо"});const v=new DataView(await b.arrayBuffer());return {type:b.type,signature:v.getUint32(0,true),count:v.getUint16(v.byteLength-12,true),size:b.size};})()');assert.equal(studioOffline.type,'application/zip');assert.equal(studioOffline.signature,0x04034b50);assert.equal(studioOffline.count,4);assert.ok(studioOffline.size>10000);
 await click('[aria-label="Поиск"]');await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) input[type="search"]');await evalJs('(()=>{const n=document.querySelector(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) input[type=search]");n.value="7А";n.dispatchEvent(new Event("input"));return true})()');await clickText(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) button','7А · Класс');await ready('table.journal');await capture('390-offline-search');
 await nav('Журнал');await ready('table.journal');await capture('390-offline-journal');
 // Exercise the real archive panel with a synthetic, detached-from-storage history.
 const archivePaging=await evalJs(`(async()=>{const {historyPanel}=await import('./js/screens/match-history.js');const matches=Array.from({length:45},(_,i)=>({id:'hist-'+String(i).padStart(2,'0'),date:'2026-11-10',opponent:i===42?'Ёлочка':'Гости',competition:'Кубок',sets:[{ours:25,theirs:20}]}));let renders=0;const panel=historyPanel(matches,(m,e)=>{renders++;const n=document.createElement('article');n.dataset.id=m.id;n.textContent=e.setsWon+':'+e.setsLost;return n;});document.body.append(panel);try{const cards=()=>[...panel.querySelectorAll('article[data-id]')],more=[...panel.querySelectorAll('button')].find(b=>b.textContent==='Показать ещё'),first=cards();more.click();const retained=first.every((n,i)=>cards()[i]===n),afterSecond=cards().length;more.click();const all=cards().length,hidden=more.hidden,beforeFilter=renders;const q=panel.querySelector('[aria-label="Поиск матчей"]');q.value='елочка';q.dispatchEvent(new Event('input'));return {retained,afterSecond,all,hidden,beforeFilter,filtered:cards().map(n=>n.dataset.id),renders};}finally{panel.remove();}})()`);
 assert.deepEqual(archivePaging,{retained:true,afterSecond:40,all:45,hidden:true,beforeFilter:45,filtered:['hist-42'],renders:46});console.log('MATCH HISTORY INDEX PASS: append-only paging preserves visible nodes and filters reset the selection.');
 // Synthetic imported protocol: review provenance filters use all selected rows without inventing timestamps.
 await evalJs(`(async()=>{const {openVideoReview}=await import('./js/screens/video-review.js');await openVideoReview({id:'synthetic-rc5-review',opponent:'Demo',roster:[],sets:[{},{}],imported:{rallies:[{set:1,ours:1,theirs:0,kind:'aces',winner:'ours'},{set:2,ours:0,theirs:1,kind:'unknown',winner:'theirs'}]}});})()`);
 await ready(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) [aria-label="Происхождение времени"]');
 assert.equal(await evalJs('document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) [data-review-rally]").length'),2);
 assert.equal(await evalJs('document.querySelectorAll(\'[aria-label="Сводка по партиям"] p\').length'),2);
 await evalJs(`(()=>{const n=document.querySelector('[aria-label="Происхождение времени"]');n.value='manual';n.dispatchEvent(new Event('change'));})()`);
 assert.equal(await evalJs('document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) [data-review-rally]").length'),0);
 await evalJs(`(()=>{const n=document.querySelector('[aria-label="Происхождение времени"]');n.value='unlinked';n.dispatchEvent(new Event('change'));})()`);
 assert.equal(await evalJs('document.querySelectorAll(":is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *)) [data-review-rally]").length'),2);
 await closeSheet();console.log('RC5 REVIEW PASS: provenance filters and per-set summary; Studio alignment controls.');
 assert.deepEqual(exceptions,[],'Unhandled browser exceptions');
 console.log('BROWSER PASS: '+report.length+' screenshots; real Chromium, offline reload, persistent IndexedDB, score/undo.');
}finally{
 await writeFile(join(dir,'report.json'),JSON.stringify({screens:report,exceptions},null,2));
 ws?.close();proc.kill();if(!closed){server.close();server.closeAllConnections?.();}
 await sleep(500);await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100}).catch(()=>{});
}
