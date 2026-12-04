/* Coach-only Story acceptance; test data and a loopback server, no outgoing network. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
const root=resolve(process.argv[2]||process.cwd());
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml'};
const server=createServer((req,res)=>{
 let path;try{const url=new URL(req.url,'http://127.0.0.1');path=resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));if(!path.startsWith(root+sep))throw Error();}catch{res.writeHead(400).end();return;}
 createReadStream(path).on('error',()=>{if(!res.headersSent)res.writeHead(404);res.end();}).once('open',function(){res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store'});this.pipe(res);});
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const local=process.env.STORY_CHROME_BIN;let browser;
try{
 browser=local?await chromium.launch({executablePath:local}):await webkit.launch();
 const context=await browser.newContext({...devices['iPhone 13'],acceptDownloads:true,serviceWorkers:'block',reducedMotion:'reduce'});
 await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin);await page.locator('.workspace-nav').waitFor();
 await page.evaluate(async()=>{
  const {saveTeam,saveMatch}=await import('/js/coach.js'),{openPublicPortal}=await import('/js/screens/public-portal.js');
  const team=await saveTeam({name:'Демо команда'});
  await saveMatch({teamId:team.id,opponent:'Команда гостей',date:'2026-01-01',competition:'',sets:[{ours:25,theirs:20},{ours:25,theirs:23}],roster:[],stats:{}});
  openPublicPortal(team);
 });
 const button=name=>page.getByRole('button',{name,exact:true});
 await button('Медиацентр команды').tap();await button('Материалы завершённых матчей').tap();await button('Открыть историю матча').tap();
 const card=page.locator('[data-match-story]');await card.waitFor();
 assert.match(await card.textContent(),/Кадр 1 из 4/);
 await button('Следующий кадр').tap();assert.match(await card.textContent(),/2-я: 25:23/);
 await button('Воспроизвести').tap();await button('Пауза').waitFor();await page.waitForFunction(()=>document.querySelector('[data-match-story] progress')?.value>15);
 await button('Пауза').tap();
 assert.equal(await card.evaluate(node=>node.scrollWidth<=node.clientWidth),true);
 assert.equal(await card.locator('section').evaluate(n=>n.getAnimations().length),0);
 for(const [format,width,height] of [['portrait',1080,1350],['story',1080,1920],['wide',1920,1080]]){
  await page.getByLabel('Формат кадров истории').selectOption(format);
  await button('Скачать кадры ZIP').tap();
  const [archive]=await Promise.all([page.waitForEvent('download'),page.getByRole('alertdialog').getByRole('button',{name:'Скачать',exact:true}).tap()]);
  await page.getByRole('alertdialog').waitFor({state:'detached'});
  assert.equal(archive.suggestedFilename(),'teachapp-match-story-'+format+'.zip');
  const data=await readFile(await archive.path());
  assert.equal(data.readUInt32LE(0),0x04034b50);
  const fileAt=30+data.readUInt16LE(26)+data.readUInt16LE(28);
  assert.equal(data.subarray(fileAt,fileAt+8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(data.readUInt32BE(fileAt+16),width);assert.equal(data.readUInt32BE(fileAt+20),height);
  assert.ok(data.includes(Buffer.from('story-04.png')));assert.ok(data.includes(Buffer.from('story-timing.txt')));
 }
 await button('Назад к материалам').tap();await button('Открыть историю матча').waitFor();assert.deepEqual(errors,[]);
 console.log('MATCH STORY MOBILE '+(local?'CHROMIUM':'WEBKIT')+' PASS: coach portal to saved match, navigation, explicit playback, reduced motion, real PNG archives in three sizes, back.');
}finally{try{await browser?.close();}finally{await new Promise(r=>server.close(r));}}
