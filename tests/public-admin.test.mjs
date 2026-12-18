import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountPublicAdmin} from '../js/public-admin.js';
import {connectPublicAdmin,adminDateTime,parseAdminDateTime,nextAdminFixture,editAdminFixture} from '../js/public-admin-service.js';
import {portalState} from '../js/public-portal.js';

const now=Date.parse('2026-12-11T03:00:00Z');
const team={apiKey:'AIza-demo12345',origin:'https://synthetic-default-rtdb.firebaseio.com',owner:'owner',slug:'club'};
const one={id:'match1',opponent:'Команда 1',startAt:now+3600000,competition:'Лига'},two={id:'match2',opponent:'Команда 2',startAt:now+7200000};
const archived={id:'archive',opponent:'Архив',startedAt:now-86400000,setsWon:{ours:1,theirs:0},sets:[{ours:25,theirs:10}]};
function transport({user=team.owner,grant=true,live=false,staffEnabled=true}={}){
 let raw={schema:1,team:'Клуб',updatedAt:now,schedule:[one,two],archive:[archived], ...(live?{match:{...archived,status:'live'}}:{reservedServerExtension:{keep:42}})};
 let media={schema:1,news:[{publicId:'news1',type:'news',title:'Заголовок',body:'Текст',date:'2026-12-11'}]};
 let tag=1,mediaTag=1,staffTag=1,staff=null,conflictOnPut=false;
 const calls=[];
 const reply=(value,status=200,etag=null)=>Response.json(value,{status,...(etag?{headers:{ETag:'"'+etag+'"'}}:{})});
 async function fetcher(url,options={}){
  const u=new URL(url),method=options.method??'GET';
  calls.push({url:u,method,options});
  if(u.hostname==='identitytoolkit.googleapis.com')return reply({localId:user,idToken:'test-token',refreshToken:'test-refresh',expiresIn:3600});
  assert.equal(u.origin,team.origin);
  if(u.pathname==='/publishers/owner.json')return grant==='unknown'?reply(null,401):reply(grant);
  if(u.pathname==='/publicTeams/owner/club.json'){
   if(method==='GET')return reply(raw,200,tag);
   assert.equal(u.searchParams.get('auth'),'test-token');assert.equal(method,'PUT');
   if(conflictOnPut){tag++;return reply(null,412);}
   assert.equal(options.headers['If-Match'],'"'+tag+'"');raw=JSON.parse(options.body);tag++;return reply(raw,200,tag);
  }
  if(u.pathname==='/publicMedia/owner/club.json'){
   assert.equal(u.searchParams.get('auth'),'test-token');
   if(method==='GET')return reply(media,200,mediaTag);
   assert.equal(options.headers['If-Match'],'"'+mediaTag+'"');media=JSON.parse(options.body);mediaTag++;return reply(media,200,mediaTag);
  }
  if(u.pathname==='/publicCoachingStaff/owner/club.json'){
   assert.equal(u.searchParams.get('auth'),'test-token');
   if(!staffEnabled)return reply(null,403);
   if(method==='GET')return reply(staff,200,staffTag);
   assert.equal(method,'PUT');
   if(options.headers['If-Match']!=='"'+staffTag+'"')return reply(null,412);
   staff=JSON.parse(options.body);staffTag++;return reply(staff,200,staffTag);
  }
  throw Error('Unexpected '+u.pathname);
 }
 return {fetcher,calls,raw:()=>raw,media:()=>media,staff:()=>staff,externalStaffChange:()=>staffTag++,externalChange:()=>tag++,conflictOnPut:()=>conflictOnPut=true};
}
const connect=t=>connectPublicAdmin({email:'test@example.invalid',password:'synthetic only',primary:team,fetcher:t.fetcher,now:()=>now});

test('accept only the original Firebase publisher UID, not email or unrelated account; denied grant refuses editor',async()=>{
 const unrelated=transport({user:'viewer'});
 await assert.rejects(connect(unrelated),/не является владельцем/);
 assert.equal(unrelated.calls.length,1);
 const denied=transport({grant:false});
 await assert.rejects(connect(denied),/Право публикации не подтверждено/);
 assert.equal(denied.calls.filter(c=>c.method==='PUT').length,0);
 await assert.rejects(connect(transport({grant:'unknown'})),/Право публикации не подтверждено/);
 await assert.rejects(connect(transport({grant:null})),/Право публикации не подтверждено/);
});
test('schedule publishes exact safe root CAS while preserving score timestamp, archive and other wire fields',async()=>{
 const t=transport(),service=await connect(t);
 const v=await service.readSchedule();
 assert.equal(nextAdminFixture(v.value,null,now).id,one.id);
 const changed=now+10800000;
 const saved=await service.publishSchedule(rows=>editAdminFixture(rows,{id:one.id,opponent:'Новый соперник',startAt:changed}),{expected:v});
 assert.equal(saved.value[0].id,two.id);
 assert.deepEqual(t.raw().archive,[archived]);assert.equal(t.raw().updatedAt,now);
 assert.deepEqual(t.raw().reservedServerExtension,{keep:42});
 assert.equal(t.raw().schedule.find(r=>r.id===one.id).competition,'Лига');
 assert.equal(t.calls.filter(c=>c.method==='PUT').length,1);
 await assert.rejects(service.publishSchedule(rows=>rows,{expected:v}),e=>e.status===412);
 t.conflictOnPut();
 await assert.rejects(service.publishSchedule(rows=>rows.slice(1),{expected:saved}),e=>e.status===412);
 service.close();await assert.rejects(service.readSchedule(),/завершён/);
});
test('schedule is locked during live while independent news writes can still succeed',async()=>{
 const t=transport({live:true}),service=await connect(t),v=await service.readSchedule();
 assert.equal(v.blocked,true);
 await assert.rejects(service.publishSchedule(rows=>rows.slice(1),{expected:v}),/во время LIVE/);
 const initial=await service.readMedia();
 const saved=await service.publishMedia(value=>({...value,news:value.news.map(row=>({...row,title:'Новая редакция'}))}),{expected:initial});
 assert.equal(saved.value.news[0].title,'Новая редакция');
 assert.equal(t.calls.filter(c=>c.method==='PUT').length,1);
 assert.equal(t.raw().match.status,'live');
 await assert.rejects(service.publishMedia(value=>value,{expected:initial}),e=>e.status===412);
});
test('fixed team timezone round trips and a real future fixture beats a stale same-day countdown',()=>{
 assert.equal(parseAdminDateTime('2026-12-11T08:00'),now);
 assert.equal(adminDateTime(now),'2026-12-11T08:00');
 assert.throws(()=>parseAdminDateTime('2026-02-31T08:00'));
 const past={...one,startAt:now-60000},future={...two,startAt:now+86400000};
 assert.equal(nextAdminFixture([past,future],null,now).id,two.id);
 assert.equal(portalState({schedule:[past,future],archive:[]},now).next.id,two.id);
});
test('editor entry renders just login until owner auth; new schedule and edited news use explicit publish',async()=>{
 const dom=new JSDOM('<main/>',{url:'https://live.myteachapp.ru/admin/'}),doc=dom.window.document;
 const root=doc.querySelector('main'),t=transport();
 let tour=0;
 const ctl=mountPublicAdmin(root,{connect:()=>connect(t),now:()=>now,loadTournaments:async()=>({mountAdminTournaments(){tour++;}})});
 const tick=()=>new Promise(r=>setTimeout(r,5));
 const button=label=>[...root.querySelectorAll('button')].find(x=>x.textContent===label);
 const form=selector=>root.querySelector(selector);
 const submit=x=>x.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
 try{
  assert.match(root.textContent,/Вход в редактор/);assert.doesNotMatch(root.textContent,/Турнир|Опубликовать/);assert.equal(t.calls.length,0);
  root.querySelector('[name=email]').value='owner@example.invalid';root.querySelector('[name=password]').value='synthetic';
  submit(form('form'));await tick();
  assert.match(root.textContent,/Ближайшая будущая встреча/);
  assert.match(root.querySelector('.admin-next').textContent,/Команда 1/);
  button('Изменить время ближайшей встречи').click();root.querySelector('[name=startAt]').value='2026-12-11T14:00';submit(form('.admin-form'));await tick();
  assert.equal(t.raw().schedule.find(r=>r.id===one.id).startAt,parseAdminDateTime('2026-12-11T14:00'));
  button('Новости').click();await tick();button('Заголовок · 2026-12-11').click();
  root.querySelector('[name=title]').value='Обновлённая новость';submit(form('.admin-form'));await tick();
  assert.equal(t.media().news[0].title,'Обновлённая новость');
  button('Турнир').click();await tick();assert.equal(tour,1);
  button('Выйти').click();assert.match(root.textContent,/Вход в редактор/);assert.doesNotMatch(root.textContent,/Турнир|Опубликовать/);
 }finally{ctl.close();dom.window.close();}
});

test('coaching editor is disabled on old rules and requires explicit consent under new rules',async()=>{
 for(const staffEnabled of [false,true]){
  const dom=new JSDOM('<main/>',{url:'https://live.myteachapp.ru/admin/'}),root=dom.window.document.querySelector('main');
  const t=transport({staffEnabled}),ctl=mountPublicAdmin(root,{connect:()=>connect(t),now:()=>now});
  const tick=()=>new Promise(r=>setTimeout(r,5));
  const button=label=>[...root.querySelectorAll('button')].find(x=>x.textContent===label);
  const submit=selector=>root.querySelector(selector).dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  try{
   root.querySelector('[name=email]').value='owner@example.invalid';root.querySelector('[name=password]').value='synthetic';
   submit('form');await tick();button('Штаб').click();await tick();
   const form=root.querySelector('.admin-form');
   const [name,role,consent]=form.querySelectorAll('input');
   name.value='Тестовый тренер';role.value='Ведущий тренер';
   submit('.admin-form');await tick();
   assert.equal(t.staff(),null);
   assert.equal(button('Опубликовать карточку').disabled,!staffEnabled);
   consent.checked=true;submit('.admin-form');await tick();
   if(staffEnabled){
    const [row]=t.staff().coaches;
    assert.equal(row.name,'Тестовый тренер');
    assert.equal(row.consentConfirmed,true);
   }else{
    assert.equal(t.staff(),null);
    assert.match(root.textContent,/Раздел недоступен/);
   }
   assert.equal(t.media().news.length,1);
   assert.equal(t.calls.filter(c=>c.method==='PUT'&&c.url.pathname.startsWith('/publicMedia/')).length,0);
  }finally{ctl.close();dom.window.close();}
 }
});
test('coaching editor requires exact current independently versioned staff snapshot',async()=>{
 const t=transport(),service=await connect(t);
 const v=await service.readStaff();t.externalStaffChange();
 await assert.rejects(service.publishStaff(list=>list,{expected:v}),e=>e.status===412);
 await assert.rejects(service.publishStaff(list=>list,{expected:{...v}}),/текущую версию/);
 assert.equal(t.calls.filter(c=>c.method==='PUT').length,0);
 service.close();
});

test('coach portrait consent, preview, publication and independent revocation in real admin',async()=>{
 const {sampleCoachPhoto}=await import('./coach-photo-fixture.mjs');
 const dom=new JSDOM('<main/>',{url:'https://live.myteachapp.ru/admin/',pretendToBeVisual:true}),root=dom.window.document.querySelector('main');
 const t=transport(),preparePhoto=async file=>{assert.equal(file.name,'synthetic.png');return sampleCoachPhoto;};
 const ctl=mountPublicAdmin(root,{connect:()=>connect(t),now:()=>now,preparePhoto});
 const tick=()=>new Promise(r=>setTimeout(r,5));
 const button=label=>[...root.querySelectorAll('button')].find(x=>x.textContent===label);
 const submit=selector=>root.querySelector(selector).dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
 const originalConfirm=globalThis.confirm;globalThis.confirm=()=>true;
 try{
  root.querySelector('[name=email]').value='owner@example.invalid';root.querySelector('[name=password]').value='synthetic';
  submit('form');await tick();button('Штаб').click();await tick();
  const form=root.querySelector('.admin-form'),[name,role,consent]=form.querySelectorAll('input'),pick=form.querySelector('input[type=file]');
  name.value='Тестовый тренер';role.value='Ведущий тренер';consent.checked=true;
  const file=new dom.window.File(['synthetic'],'synthetic.png',{type:'image/png'});
  Object.defineProperty(pick,'files',{value:[file]});pick.dispatchEvent(new dom.window.Event('change'));await tick();
  assert.equal(form.querySelector('img').getAttribute('src'),'data:image/webp;base64,'+sampleCoachPhoto);
  Object.defineProperty(dom.window.document,'hidden',{configurable:true,value:true});
  dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
  assert.equal(form.querySelector('img').hasAttribute('src'),false);
  Object.defineProperty(dom.window.document,'hidden',{configurable:true,value:false});
  dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
  assert.equal(form.querySelector('img').getAttribute('src'),'data:image/webp;base64,'+sampleCoachPhoto);
  assert.equal(button('Опубликовать карточку').disabled,true);
  submit('.admin-form');await tick();assert.equal(t.staff(),null);
  const allow=form.querySelector('[name=coach-photo-consent]');allow.checked=true;allow.dispatchEvent(new dom.window.Event('change'));
  submit('.admin-form');await tick();
  assert.deepEqual(t.staff().coaches[0].photo,{consentConfirmed:true,webp:sampleCoachPhoto});
  button('Тестовый тренер · Ведущий тренер').click();button('Снять опубликованное фото').click();await tick();
  assert.equal(t.staff().coaches[0].name,'Тестовый тренер');assert.equal(Object.hasOwn(t.staff().coaches[0],'photo'),false);
 }finally{globalThis.confirm=originalConfirm;ctl.close();dom.window.close();}
});
