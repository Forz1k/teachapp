import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateCalendar} from '../server/fan-calendar.mjs';
import {calendarPreviewUrls} from '../fan-notify-candidate/calendar-preview.js';

const now=Date.UTC(2026,11,4,0),hour=3600000;
const source='https://calendar-fixture.firebaseio.com/publicTeams/privateowner/opaque-slug.json';
const endpoint='https://worker.test/v1/calendar.ics';
const env={FAN_NOTIFY_MODE:'candidate',FAN_CALENDAR_MODE:'candidate',FAN_NOTIFY_AUTOMATION:'candidate',FAN_NOTIFY_SOURCE_URL:source,EDGE_LIMIT:{limit:async()=>({success:true})}};
const fixture={id:'fixture1',opponent:'Команда; соперник\r\nBEGIN:VEVENT',startAt:now+hour};
const field=(ics,k)=>ics.replace(/\r\n /g,'').split('\r\n').find(x=>x.startsWith(k+':'));
const snapshot=(schedule,updatedAt=now)=>({schema:1,team:'Тестовая команда',updatedAt,schedule,privateRoster:['PRIVATE-SENTINEL']});
async function read(raw,{url=endpoint,headers,method='GET',settings=env,status=200,contentType='application/json'}={}){
 return candidateCalendar(new Request(url,{method,headers}),settings,{now,fetcher:async(received,opts)=>{
  assert.equal(received,source);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'manual');assert.equal(opts.headers.Accept,'application/json');
  return new Response(JSON.stringify(raw),{status,headers:{'Content-Type':contentType}});
 }});
}

test('polling the same subscription changes the time, retains opaque UID, and removes withdrawn fixtures',async()=>{
 let response=await read(snapshot([fixture]));assert.equal(response.status,200);
 const first=await response.text(),uid=field(first,'UID'),tag=response.headers.get('etag');
 assert.ok(uid&&tag);assert.doesNotMatch(first,/privateowner|opaque-slug|firebaseio|fixture1|PRIVATE-SENTINEL/);
 assert.equal(first.split('\r\n').filter(line=>line==='BEGIN:VEVENT').length,1);
 assert.match(first,/TRIGGER:-PT30M/);assert.ok(first.split('\r\n').every(line=>Buffer.byteLength(line)<=75));
 const unchanged=await read(snapshot([fixture]),{headers:{'If-None-Match':'W/'+tag}});assert.equal(unchanged.status,304);assert.equal(await unchanged.text(),'');
 const head=await read(snapshot([fixture]),{method:'HEAD'});assert.equal(head.status,200);assert.equal(head.headers.get('etag'),tag);assert.equal(await head.text(),'');
 response=await read(snapshot([{...fixture,startAt:now+2*hour}],now+1000),{headers:{'If-None-Match':tag}});assert.equal(response.status,200);
 const moved=await response.text();assert.equal(field(moved,'UID'),uid);assert.notEqual(field(moved,'DTSTART'),field(first,'DTSTART'));assert.notEqual(response.headers.get('etag'),tag);
 const removed=await read(snapshot([],now+2000),{headers:{'If-None-Match':tag}});assert.equal(removed.status,200);assert.doesNotMatch(await removed.text(),/BEGIN:VEVENT/);
 assert.equal((await read(null,{headers:{'If-None-Match':tag}})).status,410);
});

test('rescheduling across local midnight keeps the event UID and emits UTC, not the server zone',async()=>{
 const date=Date.parse('2026-12-05T00:15:00+05:00');
 const first=await read(snapshot([{...fixture,startAt:date}]));
 assert.equal(first.status,200);
 const body=await first.text(),uid=field(body,'UID');
 assert.equal(field(body,'DTSTART'),'DTSTART:20261204T191500Z');
 assert.match(body,/TRIGGER:-PT30M/);
 assert.doesNotMatch(body,/TZID=|VTIMEZONE/);

 const newDate=Date.parse('2026-12-05T13:00:00+05:00');
 const moved=await read(snapshot([{...fixture,startAt:newDate}],now+1000),{headers:{'If-None-Match':first.headers.get('etag')}});
 assert.equal(moved.status,200);
 const movedBody=await moved.text();
 assert.equal(field(movedBody,'DTSTART'),'DTSTART:20261205T080000Z');
 assert.equal(field(movedBody,'UID'),uid);
 assert.equal(movedBody.split('\r\n').filter(line=>line==='BEGIN:VEVENT').length,1);
});

test('calendar distinguishes invalid/upstream data from an authoritative empty schedule',async()=>{
 for(const value of [snapshot([fixture,fixture]),snapshot([fixture,null]),snapshot({'bad-key':fixture}),snapshot([{...fixture,startAt:8640000000000000}]),snapshot([fixture],now+61000)]){
  assert.equal((await read(value)).status,503);
 }
 assert.equal((await read(snapshot([]),{status:302})).status,503);
 assert.equal((await read(snapshot([]),{contentType:'text/html'})).status,503);
 assert.equal((await read(snapshot([]),{method:'POST'})).status,405);
 assert.equal((await read(snapshot([]),{url:endpoint+'?source=other'})).status,404);
 assert.equal((await read(snapshot([]),{url:'https://live.myteachapp.ru/v1/calendar.ics'})).status,404);
 assert.equal((await read(snapshot([]),{settings:{...env,EDGE_LIMIT:{limit:async()=>({success:false})}}})).status,429);
 const ended={...fixture,id:'past',startAt:now-1};
 const live={id:'m1',status:'live',startedAt:now-1000,opponent:'Гости',set:1,score:{ours:0,theirs:0},setsWon:{ours:0,theirs:0},serve:'ours',scheduledId:fixture.id};
 const response=await read({...snapshot([ended,fixture]),match:live});assert.equal(response.status,200);assert.doesNotMatch(await response.text(),/BEGIN:VEVENT/);
});

test('subscription UI exposes only the preconfigured isolated endpoint',()=>{
 const base='https://preview.test/fan-notify-candidate/',page=base+'calendar.html';
 const cfg={previewOrigin:'https://preview.test',workerOrigin:'https://worker.test',calendarEnabled:true};
 assert.deepEqual(calendarPreviewUrls(page,base,cfg),{https:endpoint,webcal:'webcal://worker.test/v1/calendar.ics'});
 for(const [url,b,c] of [[page,base,null],[page,base,{...cfg,calendarEnabled:false}],[page+'?worker=bad',base,cfg],[page+'#extra',base,cfg],[page,base,{...cfg,workerOrigin:'https://live.myteachapp.ru'}],[page,base,{...cfg,workerOrigin:'https://worker.test/path'}],[page,base,{...cfg,workerOrigin:'https://user@worker.test'}],['https://other.test/fan-notify-candidate/calendar.html',base,cfg]])assert.equal(calendarPreviewUrls(url,b,c),null);
});
