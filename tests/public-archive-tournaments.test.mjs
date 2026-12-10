import test from 'node:test';
import assert from 'node:assert/strict';
import {archiveKey} from '../js/public-archive.js';
import {archiveTournamentIndex,archiveTournamentLink,tournamentArchiveView,readArchiveTournamentVersion,saveArchiveTournamentLink,fetchArchiveTournamentLink,fetchArchiveTournamentLinks} from '../js/public-archive-tournaments.js';

const when=Date.UTC(2026,11,10),tournament={id:'winter_cup',name:'Зимний кубок'};
const match=(id,startedAt=when)=>({id,opponent:'Школа',startedAt,setsWon:{ours:1,theirs:0},
 sets:[{ours:25,theirs:23}],competition:'Закрытая пометка',roster:['PRIVATE']});
const publish=(row,entry=tournament)=>archiveTournamentLink(row,entry,{confirmed:true});
const data=links=>archiveTournamentIndex({version:1,links});

test('association is explicit and emits only exact public archive key and public tournament identity',()=>{
 assert.throws(()=>archiveTournamentLink(match('a'),tournament),/Подтвердите/);
 assert.throws(()=>publish(match('test_1')),/Тестовый/);
 assert.throws(()=>publish(match('a'),{...tournament,coachId:'PRIVATE'}),/Некорректный/);
 const row=match('a');
 assert.deepEqual(publish(row),{resultKey:archiveKey(row),tournament});
 assert.doesNotMatch(JSON.stringify(publish(row)),/PRIVATE|Закрытая|Школа/);
});
test('same date and opponent do not join other results, and corrected date cannot reuse stale metadata',()=>{
 const a=match('a'),b=match('b'),moved=match('a',when+86400000);
 const links=data([publish(a)]);
 assert.deepEqual(tournamentArchiveView([a,b,moved],links,{tournament:tournament.id}).matches,[{row:a,tournament}]);
 assert.deepEqual(tournamentArchiveView([b,moved],links).options,[]);
 assert.equal(tournamentArchiveView([{...b,archiveKey:archiveKey(a)}],links).matches[0].tournament,null);
});
test('same display name can identify two tournaments, duplicate or contradictory records fail closed',()=>{
 const a=match('a'),b=match('b'),other={id:'other_cup',name:tournament.name},one=publish(a),two=publish(b,other);
 assert.deepEqual(tournamentArchiveView([a,b],data([one,two])).options.map(x=>x.id),['other_cup','winter_cup']);
 assert.throws(()=>data([one,one]),/Неоднозначная/);
 assert.throws(()=>data([one,publish(b,{...tournament,name:'Другое название'})]),/Неоднозначное/);
 assert.throws(()=>data([{...one,private:true}]),/Неоднозначная/);
 assert.throws(()=>archiveTournamentIndex({version:2,links:[one]}),/Некорректный/);
});

const address='https://demo-teachapp-default-rtdb.firebaseio.com/publicTeams/coach/team.json';
const response=(body,code=200,etag=null)=>new Response(JSON.stringify(body),{status:code,headers:etag?{ETag:etag}:{}});
test('legacy server only gets one public capability read, no token or trial write',async()=>{
 const calls=[],fetcher=async(url,opts)=>{calls.push({url,opts});return response(null,401);};
 assert.equal(await readArchiveTournamentVersion(address,'game',{token:'private',fetcher}),null);
 assert.equal(calls.length,1);
 assert.match(calls[0].url,/publicPortalCapabilities\/archiveTournamentLinks\.json$/);
 assert.equal(calls[0].opts.method,undefined);
 assert.equal(calls[0].opts.redirect,'error');
 assert.equal(calls[0].opts.referrerPolicy,'no-referrer');
});

test('owner CAS requires a real version for this exact portal and a separate confirmation',async()=>{
 const m=match('game'),signed={token:'secret'},calls=[];
 let wire=null,revision='"0"';
 const fetcher=async(url,opts)=>{
  calls.push({url,opts});
  if(url.includes('Capabilities'))return response(true);
  if(!opts.method)return response(wire,200,revision);
  if(opts.headers['If-Match']!==revision)return response(null,412);
  wire=opts.method==='DELETE'?null:JSON.parse(opts.body);
  revision=revision==='"0"'?'"1"':'"2"';
  return response(wire);
 };
 const opts={...signed,fetcher},expected=await readArchiveTournamentVersion(address,m.id,opts);
 await assert.rejects(saveArchiveTournamentLink(address,m,tournament,{...opts,expected}),/подтверждённая/);
 await assert.rejects(saveArchiveTournamentLink(address.replace('/team.json','/other.json'),m,tournament,{...opts,expected,confirmed:true}),/подтверждённая/);
 await assert.rejects(saveArchiveTournamentLink(address,m,tournament,{...opts,expected:{...expected},confirmed:true}),/подтверждённая/);
 assert.equal(calls.length,2);
 const current=await saveArchiveTournamentLink(address,m,tournament,{...opts,expected,confirmed:true});
 assert.deepEqual(current.value,{version:1,...publish(m)});
 assert.deepEqual(await fetchArchiveTournamentLink(address,m,{fetcher}),current.value);
 assert.doesNotMatch(calls.at(-1).url,/auth|secret/);
 const moved=match('game',when+10);
 assert.equal(await fetchArchiveTournamentLink(address,moved,{fetcher}),null);
 await assert.rejects(saveArchiveTournamentLink(address,m,tournament,{...opts,expected,confirmed:true}),{status:412});
 assert.equal((await saveArchiveTournamentLink(address,m,null,{...opts,expected:current,confirmed:true})).value,null);
});

test('viewer link reads are bounded and concurrent only in small groups',async()=>{
 const rows=Array.from({length:55},(_,i)=>match('game'+i)),seen=[];
 let active=0,peak=0;
 const index=await fetchArchiveTournamentLinks(address,rows,{fetcher:async(url,options)=>{
  active++;peak=Math.max(active,peak);
  const target=new URL(url);assert.equal(target.search,'');assert.equal(options.method,undefined);
  seen.push(target.pathname);
  await new Promise(resolve=>setTimeout(resolve,1));active--;
  return response(null);
 }});
 assert.equal(index.size,0);
 assert.equal(seen.length,40);
 assert.ok(peak>1&&peak<=4);
});
