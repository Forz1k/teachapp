import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {buildPortal,primaryPortal} from '../js/public-portal.js';
import * as P from '../js/public-publisher.js';

test('Coach keeps LIVE and fallback, prefers /admin only for verified primary publisher',async()=>{
 const dom=new JSDOM('<!doctype html><body></body>',{url:'https://app.example.test/'});
 const globals={window:dom.window,document:dom.window.document,location:dom.window.location,Node:dom.window.Node,localStorage:dom.window.localStorage,requestAnimationFrame:fn=>{fn();return 1;}};
 const previous=Object.fromEntries(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{configurable:true,value});
 const store=dom.window.localStorage,doc=dom.window.document,id='primary-site-editor-ui',other='other-site-editor-ui';
 const fixture={id:'fixture',opponent:'Команда',startAt:Date.now()+86400000};
 const base=buildPortal('Наши',[fixture],null,[]);
 const data={...primaryPortal,team:'Наши',schedule:[fixture],enabled:true,confirmedEtag:'baseline'};
 store.setItem('teachapp:public-portal:'+id,JSON.stringify(data));
 store.setItem('teachapp:public-portal:'+other,JSON.stringify({...data,slug:'other'}));
 let grant=false,reads=0;
 const reply=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers});
 const fetcher=async(url,options={})=>{
  const u=new URL(url);
  if(u.hostname==='identitytoolkit.googleapis.com')return reply({localId:primaryPortal.owner,idToken:'EXAMPLE_TOKEN',refreshToken:'EXAMPLE_REFRESH',expiresIn:'3600'});
  if(u.pathname.startsWith('/publishers/')){reads++;return reply(grant?true:null,grant?200:403);}
  if(options.method==='PUT')assert.equal(options.headers['If-Match'],'baseline');
  return reply(base,200,{ETag:'baseline'});
 };
 const wait=async cond=>{for(let i=0;i<100;i++){if(cond())return;await new Promise(r=>setTimeout(r,5));}assert.fail('Expected editor state');};
 try{
  const {openPublicPortal}=await import('../js/screens/public-portal.js');
  const show=team=>openPublicPortal({id:team,name:'Наши'},()=>{});
  const sheet=()=>doc.querySelector('.sheet.show');
  const link=()=>sheet().querySelector('a[href="https://live.myteachapp.ru/admin/"]');
  const reserve=()=>sheet().querySelector('details.card-block');
  const sync=()=>[...sheet().querySelectorAll('button')].find(x=>x.textContent==='Загрузить расписание с сайта');
  show(id);
  assert.ok(link());assert.equal(reserve().open,true);assert.equal(sync().hidden,true);
  await P.connectPortal(id,{...primaryPortal,email:'owner@example.test',password:'test',team:'Наши'},fetcher);
  show(id);await wait(()=>reads>=1);assert.equal(reserve().open,true);assert.equal(sync().hidden,true);
  grant=true;show(id);await wait(()=>reserve()?.open===false);
  assert.ok(link());assert.equal(sync().hidden,false);
  assert.match(sheet().textContent,/Текущая трансляция/);
  assert.match(reserve().textContent,/Эмблемы команд/);
  assert.match(reserve().textContent,/Медиацентр команды/);
  reserve().open=true;assert.equal(reserve().open,true);
  show(other);assert.equal(link(),null);assert.equal(reserve(),null);
  assert.match(sheet().textContent,/Предстоящие матчи/);
 }finally{
  await P.disconnectPortal(id);
  dom.window.close();
  for(const [key,descriptor] of Object.entries(previous))if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
 }
});
