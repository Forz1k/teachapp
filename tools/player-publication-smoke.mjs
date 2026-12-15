/* Closed browser smoke. Synthetic identities and portrait; no Firebase,
 * private records, or production origins. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {chromium} from 'playwright';
import {createPlayerPublicationService} from '../server/player-publication-service.mjs';

const root=process.cwd();
let service;
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,origin).pathname;
  if(path.startsWith('/api/player-publication/')){
   const request=new Request(origin+req.url,{method:req.method,headers:req.headers,
    ...(req.method==='POST'?{body:req,duplex:'half'}:{})});
   const result=await service(request);
   res.writeHead(result.status,Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));return;
  }
  if(path==='/coach-fixture'||path==='/viewer-fixture'){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<!doctype html><meta charset="utf-8"><main id="root"></main>');
   return;
  }
  const file=resolve(root,'.'+path);
  if(!file.startsWith(root+sep)||extname(file)!=='.js')throw Error('wrong fixture route');
  res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'}).end(await readFile(file));
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const data=new Map();
const storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),
 delete:async k=>data.delete(k)};
let queue=Promise.resolve();
storage.transaction=fn=>{const job=queue.then(()=>fn(storage));queue=job.catch(()=>{});return job;};
service=createPlayerPublicationService({origin,coachOrigins:[origin],scope:'fixture-public-0001',privateTeam:'fixture-cabinet',
 storage,requireRosterSync:true,authorize:async token=>token==='local-fixture-coach'});
let b;
try{
 b=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 const testRoster=await fetch(origin+'/api/player-publication/coach',{method:'POST',headers:{Origin:origin,Authorization:'Bearer local-fixture-coach','Content-Type':'application/json'},body:JSON.stringify({action:'roster-sync',teamId:'fixture-cabinet',expected:0,players:[{playerId:'fixture-player',number:7},{playerId:'fixture-never-consented',number:9}]})});
 assert.equal(testRoster.status,200);
 const viewer=await b.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),coach=await b.newPage({serviceWorkers:'block'});
 for(const page of [viewer,coach])await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await viewer.clock.install();await viewer.goto(origin+'/viewer-fixture');
 await viewer.evaluate(async()=>{
  const {mountPublishedRoster}=await import('/js/player-publication-client.js');
  const el=(tag,cls,text,...children)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;n.append(...children.filter(Boolean));return n;};
  document.querySelector('#root').append(mountPublishedRoster(el,{fallback:[7]}));
 });
 await coach.goto(origin+'/coach-fixture');
 await coach.evaluate(async()=>{
  const {coachPublicationPermissionCard}=await import('/js/screens/coach.js');
  const {createCoachPublicationBinding,rosterCapability,prepareCoachPublicPortraits}=await import('/js/player-publication-client.js');
  const {stripCanvasWebpMetadata}=await import('/js/coach-portraits.js');
  const team={id:'fixture-cabinet',archived:false},player={id:'fixture-player',number:7,archived:false};
  const createFixture=async(w,h,color)=>{
   const c=document.createElement('canvas');c.width=w;c.height=h;
   const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,w,h);
   ctx.fillStyle='#ffdeae';ctx.fillRect(w/4,h/5,w/2,h/2);
   const image=await new Promise(r=>c.toBlob(r,'image/webp',0.84));
   return {width:w,height:h,blob:new Blob([stripCanvasWebpMetadata(new Uint8Array(await image.arrayBuffer()))],{type:'image/webp'})};
  };
  const photos=await prepareCoachPublicPortraits({variants:[await createFixture(256,320,'#631034')],
   frames:{profile:await createFixture(512,640,'#293051')}});
  const drafts=createCoachPublicationBinding({
   drafts:{read(){throw Error('unexpected fallback');},set(){throw Error('unexpected fallback');}},
   available:()=>rosterCapability(fetch,location.origin),
   describe:async()=>({name:'Учебный пример',number:7,position:'libero',stats:{points:8},...photos}),
   command:async(_team,body)=>{
    const r=await fetch('/api/player-publication/coach',{method:'POST',headers:{Authorization:'Bearer local-fixture-coach','Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!r.ok)throw Error('fixture status '+r.status);return r.json();
   }
  });
  document.querySelector('#root').append(coachPublicationPermissionCard(team,player,{drafts,encrypted:false}));
 });
 await viewer.getByText('№ 7',{exact:true}).waitFor();assert.equal(await viewer.locator('img').count(),0);
 const expiry=new Date(Date.now()+86400000).toISOString().slice(0,10);
 await coach.locator('input[type=date]').fill(expiry);
 await coach.getByRole('button',{name:'Разрешение: нет',exact:true}).click();
 await coach.getByRole('button',{name:'Да, разрешение есть',exact:true}).click();
 await coach.getByRole('button',{name:'Разрешение: есть',exact:true}).waitFor();
 await viewer.clock.fastForward(11000);
 await viewer.getByText('№ 7 · Учебный пример',{exact:true}).waitFor();
 const noConsent=viewer.locator('.squad-card').filter({hasText:'№ 9'});
 await noConsent.waitFor();
 assert.equal(await noConsent.getAttribute('data-public-fields'),'number');
 assert.equal(await noConsent.locator('.v6-squad-jersey').count(),1);
 assert.equal(await noConsent.locator('img,button,.squad-caption').count(),0);
 const image=viewer.locator('.volley-public-squad .sport-profile-photo');
 await viewer.waitForFunction(()=>document.querySelector('.volley-public-squad .sport-profile-photo')?.naturalWidth===256);
 const src=await image.getAttribute('src');assert.ok(src);
 await viewer.getByRole('button',{name:'Профиль · № 7 · Учебный пример',exact:true}).click();
 await viewer.waitForFunction(()=>document.querySelector('.volley-public-profile .sport-profile-photo')?.naturalWidth===512);
 const profileSrc=await viewer.locator('.volley-public-profile .sport-profile-photo').getAttribute('src');
 assert.ok(profileSrc&&profileSrc!==src);
 await viewer.getByRole('button',{name:/К составу/}).click();
 await viewer.context().setOffline(true);
 await viewer.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await viewer.getByText('№ 7',{exact:true}).waitFor();assert.equal(await viewer.locator('img').count(),0);
 await viewer.context().setOffline(false);
 await viewer.evaluate(()=>window.dispatchEvent(new Event('online')));
 await viewer.getByText('№ 7 · Учебный пример',{exact:true}).waitFor();
 await coach.getByRole('button',{name:'Разрешение: есть',exact:true}).click();
 await coach.getByRole('button',{name:'Разрешение: нет',exact:true}).waitFor();
 assert.equal((await fetch(origin+src)).status,404);
 assert.equal((await fetch(origin+profileSrc)).status,404);
 await viewer.clock.fastForward(11000);
 await image.waitFor({state:'detached'});
 await viewer.getByText('№ 7',{exact:true}).waitFor();assert.equal(await viewer.locator('img').count(),0);
 console.log('PLAYER PUBLICATION PASS: real coach control → authorized server → open viewer; profile reads 512px, list reads 256px; revoke removes both URLs');
}finally{await b?.close();await new Promise(r=>server.close(r));}
