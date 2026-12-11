/* Owner editor UI on loopback with an isolated media transport. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const root=process.cwd();
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path==='/test')return res.writeHead(200,{'Content-Type':'text/html'}).end('<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/css/public-admin.css"><link rel="stylesheet" href="/css/public-admin-tournaments.css"><main id="box" class="public-admin"></main><p id="status"></p>');
  const file=resolve(root,'.'+path);if(!file.startsWith(root+sep))throw Error('path');
  res.writeHead(200,{'Content-Type':extname(file)==='.css'?'text/css':'text/javascript'}).end(await readFile(file));
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 const page=await browser.newPage({...devices['Pixel 7'],viewport:{width:320,height:760},locale:'ru-RU'});
 await page.goto('http://127.0.0.1:'+server.address().port+'/test');
 await page.evaluate(async()=>{
  const {mountAdminTournaments}=await import('/js/public-admin-tournaments.js');
  const row=(name,group,place,points,own=false)=>({name,group,place,points,played:0,won:0,draw:0,lost:0,...(own?{own:true}:{})});
  window.version={etag:'a',value:{schema:1,news:[{publicId:'unchanged'}],tournament:{name:'Тестовый турнир',system:'groups',format:'volleyball',manual:true,rows:[row('Другая команда',1,1,3),row('26',2,1,15,true),row('94',2,1,15),row('Гости',2,0,9)],games:[]}}};
  window.saves=0;
  await mountAdminTournaments(document.getElementById('box'),{document,isActive:()=>true,notify:t=>document.getElementById('status').textContent=t,services:{
   readMedia:async()=>structuredClone(window.version),
   publishMedia:async(change,{expected})=>{
    if(window.version.etag!==expected.etag)throw Object.assign(Error('stale'),{status:412});
    window.version={etag:'v'+(++window.saves),value:change(window.version.value)};
    return structuredClone(window.version);
   }
  }});
 });
 assert.equal(await page.locator('caption').first().textContent(),'Группа Б');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=visualViewport.width));
 await page.getByRole('button',{name:'26 — 94: нет результата'}).tap();
 await page.getByRole('spinbutton',{name:'26',exact:true}).fill('3');
 await page.getByRole('spinbutton',{name:'94',exact:true}).fill('2');
 await page.getByRole('button',{name:'Опубликовать счёт'}).tap();
 await page.getByText('Счёт и таблица опубликованы.',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'94 — 26: 2:3'}).textContent(),'2:3');
 assert.equal(await page.evaluate(()=>window.version.value.news[0].publicId),'unchanged');
 const moves=await page.evaluate(()=>window.version.value.tournament.rows.filter(r=>r.group===2).map(r=>[r.points,r.place]));
 assert.deepEqual(moves,[[17,1],[16,2],[9,0]]);
 await page.getByRole('button',{name:'94 — 26: 2:3'}).tap();
 await page.getByRole('spinbutton',{name:'94',exact:true}).fill('3');
 await page.getByRole('spinbutton',{name:'26',exact:true}).fill('0');
 await page.evaluate(()=>{window.version.etag='concurrent';});
 await page.getByRole('button',{name:'Опубликовать счёт'}).tap();
 await page.getByText(/Таблица изменилась в другом окне/).waitFor();
 assert.equal(await page.evaluate(()=>window.saves),1);
 console.log('ADMIN TOURNAMENT PASS: mobile, owner module, publish, mirror, points, places, untouched news and stale-version refusal');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
