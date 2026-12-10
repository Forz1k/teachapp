import test from 'node:test';
import assert from 'node:assert/strict';
import {tournamentView,filterNews,publishedMvpCandidates,readFanChoice,saveFanChoice,fixturePoster,fanNoticeEvents,fanNoticeReminder,fanNewsNotices,rememberFanNotice} from '../js/public-fan.js';
import {fixtureCalendar} from '../js/public-archive.js';
const t={rows:[{name:'А',place:1,group:1},{name:'Б',place:2,group:1},{name:'В',place:1,group:2}],games:[{a:'А',b:'Б',group:1,status:'finished',round:1,date:'2026-12-01',time:'13:00',score:'3:2'},{a:'В',b:'А',group:0,status:'scheduled',round:2,date:'2026-12-05',time:'13:00'},{a:'Б',b:'В',group:0,status:'waiting',round:3,date:'',time:''}]};
test('Tournament groups and filters preserve published scores and do not infer missing dates',()=>{const all=tournamentView(t);assert.equal(all.finished,1);assert.equal(all.total,3);assert.equal(all.groups.length,2);assert.equal(all.games[0].status,'scheduled');assert.deepEqual(tournamentView(t,{team:'а',status:'finished'}).games.map(g=>g.score),['3:2']);assert.equal(tournamentView(t,{group:'0'}).games.length,2);assert.equal(tournamentView(t,{team:'X'}).games.length,0);});
test('Fan choices are scoped, replaceable, validated and bounded, without fabricated totals',()=>{const data=new Map(),storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};saveFanChoice('one','f1','prediction','ours',storage);assert.equal(readFanChoice('one','f1','prediction',storage),'ours');assert.equal(readFanChoice('two','f1','prediction',storage),null);saveFanChoice('one','f1','prediction','theirs',storage);assert.equal(readFanChoice('one','f1','prediction',storage),'theirs');assert.throws(()=>saveFanChoice('one','f1','mvp',100,storage));assert.throws(()=>saveFanChoice('one','f1','prediction','draw',storage));for(let i=0;i<80;i++)saveFanChoice('one','f'+i,'mvp',1,storage);assert.equal(JSON.parse([...data.values()][0]).length,60);});
test('MVP only includes positive published own-team numbers after the match',()=>{const stats=[{side:'ours',number:8,points:3},{side:'theirs',number:2,points:5},{side:'ours',number:7,points:0},{side:'ours',number:8,points:2}];assert.deepEqual(publishedMvpCandidates({status:'live',stats}),[]);assert.deepEqual(publishedMvpCandidates({status:'finished',stats}),[8]);});
test('News filtering, poster and calendar reminder use public fields only',()=>{assert.equal(filterNews([{title:'Анонс',body:'Игра',type:'announcement'}],'announcement','ИГРА').length,1);const fixture={id:'f1',opponent:'Гости',startAt:Date.parse('2026-12-05T08:00:00Z'),private:'SECRET'};assert.equal(fixturePoster('Школа',fixture).template,'matchday');assert.doesNotMatch(JSON.stringify(fixturePoster('Школа',fixture)),/SECRET/);const ics=fixtureCalendar('Школа',fixture,{reminderMinutes:30});assert.match(ics,/BEGIN:VALARM\r\nTRIGGER:-PT30M/);assert.doesNotMatch(ics,/SECRET/);assert.throws(()=>fixtureCalendar('Школа',fixture,{reminderMinutes:0}));});

test('Viewer notices only describe consecutive published transitions, never the first snapshot or elapsed start time',()=>{
 const now=Date.now(),fixture={id:'f',startAt:now+60000,opponent:'Гости'},previous={updatedAt:now-1000,schedule:[fixture],match:null};
 const live={id:'m',scheduledId:'f',status:'live',opponent:'Гости'},next={updatedAt:now,schedule:[],match:live};
 assert.deepEqual(fanNoticeEvents(null,next,now),[]);
 assert.deepEqual(fanNoticeEvents(previous,next,now).map(x=>x.key),['start:m']);
 assert.deepEqual(fanNoticeEvents(next,next,now),[]);
 const finished={...next,match:{...live,status:'finished',setsWon:{ours:3,theirs:1}}};
 assert.deepEqual(fanNoticeEvents(next,finished,now),[{key:'result:m',text:'Матч завершён · Гости · 3:1'}]);
 assert.deepEqual(fanNoticeEvents(finished,next,now),[]);
 assert.deepEqual(fanNoticeEvents(previous,{...previous,updatedAt:now-2000,schedule:[]},now),[]);
 assert.equal(fanNoticeEvents(previous,{...previous,updatedAt:now,schedule:[{...fixture,startAt:now+120000}]},now)[0].key,'reschedule:f:'+(now+120000));
 assert.equal(fanNoticeEvents(previous,{...previous,updatedAt:now,schedule:[]},now)[0].key,'removed:f:'+fixture.startAt);
 assert.deepEqual(fanNoticeEvents({...previous,schedule:[]},{...previous,updatedAt:now},now),[{key:'scheduled:f:'+fixture.startAt,text:'Новая встреча в расписании · Гости'}]);
 assert.deepEqual(fanNoticeEvents(previous,{...previous,updatedAt:now,match:null},now),[]);
 const seen=new Set(),reminder=fanNoticeReminder(previous,now);assert.ok(reminder);assert.equal(rememberFanNotice(seen,reminder),true);assert.equal(rememberFanNotice(seen,reminder),false);assert.equal(fanNoticeReminder(previous,now+60000),null);assert.equal(fanNoticeReminder({...previous,match:live},now),null);
});
test('news notices never replay the initial read, edited text, removals or withdrawn-and-restored items',()=>{
 const old={publicId:'old',title:'Прежняя'}, added={publicId:'new',title:'Новая'}, prior={news:[old]}, next={news:[{...old,title:'Правка'},added]};
 const seen=new Set();
 assert.deepEqual(fanNewsNotices(null,prior,seen),[]);
 assert.deepEqual(fanNewsNotices(prior,{news:[]},seen),[]);
 assert.deepEqual(fanNewsNotices({news:[]},prior,seen),[]);
 const [item]=fanNewsNotices(prior,next,seen);
 assert.deepEqual(item,{key:'news:new',text:'Новая публикация · Новая'});
 assert.deepEqual(fanNewsNotices(next,next,seen),[]);
 assert.deepEqual(fanNewsNotices(prior,next,seen),[]);
});
