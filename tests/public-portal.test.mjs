import test from 'node:test';
import assert from 'node:assert/strict';
import {primaryPortal,firebaseOrigin,portalAddress,shareUrl,viewerTarget,projectMatch,buildPortal,readPortal,portalState,countdown,matchingSchedule,archiveMatch,fixtureLink,fixtureState,viewerPageLink,scheduleSections} from '../js/public-portal.js';
import {detailEvent} from '../js/match-protocol.js';
const players=Array.from({length:6},(_,i)=>({id:'a'+i,number:i+1,name:'PRIVATE '+i}));
const away=players.map((p,i)=>({...p,id:'b'+i,name:'SECRET '+i}));
const d={id:'live_1',teamId:'private_team',date:'2026-11-24',mode:'dual',teamName:'Наши',opponent:'Гости',competition:'',venue:'PRIVATE VENUE',startedAt:'2026-11-24T12:00:00Z',ourPlayers:players,awayPlayers:away,roster:players.map(p=>p.id),lineup:players.map(p=>p.id),awayLineup:away.map(p=>p.id),libero:null,scheme:'5-1',bestOf:3,target:15,decider:15,firstServe:'ours',events:[]};
test('Публичная модель не передаёт закрытые данные, номера только по разрешению',()=>{
 const match=detailEvent(d,{type:'rally',side:'ours',kind:'tip',player:'a2',placement:4,secondary:{kind:'defenseError',player:'b2'}});
 const a=projectMatch(match),b=projectMatch(match,{numbers:true});
 assert.equal(a.score.ours,1);assert.equal(a.events[0].number,undefined);assert.equal(a.stats.length,0);assert.equal(b.events[0].number,3);assert.equal(b.stats[0].tip,1);
 const str=JSON.stringify(b);for(const value of [d.id,'PRIVATE','SECRET','private_team','placement','secondary','lineup','a2','b2'])assert.equal(str.includes(value),false,value);
 assert.equal(projectMatch(match,{events:false,numbers:false}).events.length,0);
 assert.equal(projectMatch(detailEvent(match,null)).score.ours,0);
});
test('До матча, ожидание, live и завершение выбираются по факту начала',()=>{
 const item={id:'fixture1',opponent:'Гости',startAt:100000};
 const data=buildPortal('Наши',[item],null,[],1);assert.equal(portalState(data,1).mode,'upcoming');assert.equal(portalState(data,100001).mode,'waiting');
 const live=projectMatch(d,{scheduledId:'fixture1'});assert.equal(portalState(buildPortal('Наши',[item],live,[],1),1).mode,'live');
 const finished={...live,status:'finished'};assert.equal(portalState(buildPortal('Наши',[item],finished,[],1),1).mode,'finished');
 assert.deepEqual(countdown(90061000),[1,1,1,1]);
 assert.equal(readPortal(buildPortal('Наши',[],live,[archiveMatch(finished)],1)).match.id,live.id);
});
test('Адрес Firebase проверяется, токен не входит в зрительскую ссылку',()=>{
 assert.equal(firebaseOrigin('https://demo-default-rtdb.europe-west1.firebasedatabase.app/'),'https://demo-default-rtdb.europe-west1.firebasedatabase.app');
 for(const v of ['http://demo.firebaseio.com','https://evil.com','https://demo.firebaseio.com.evil.com','https://demo.firebaseio.com/a','https://a@demo.firebaseio.com'])assert.throws(()=>firebaseOrigin(v));
 assert.throws(()=>portalAddress('https://demo.firebaseio.com','../x','a'));
 const link=shareUrl('https://example.com/teachapp/','https://demo.firebaseio.com','uid','slug');assert.equal(new URL(link).pathname,'/teachapp/live/');assert.equal(new URL(link).searchParams.get('team'),'slug');
});

test('Firebase возвращает массивы или индексированные объекты; неизвестные поля отбрасываются',()=>{
 const raw={schema:1,team:'Команда',updatedAt:10,schedule:{'1':{id:'second',opponent:'Б',startAt:20},'0':{id:'first',opponent:'А',startAt:10}},secret:'private',archive:null};
 const a=readPortal(raw);assert.deepEqual(a.schedule.map(x=>x.id),['first','second']);assert.equal(Object.hasOwn(a,'secret'),false);
 assert.equal(readPortal({...raw,schema:99}),null);
});

test('Основная команда получает короткую постоянную ссылку, дополнительные — отдельные адреса',()=>{assert.equal(shareUrl('https://example.com/teachapp/',primaryPortal.origin,primaryPortal.owner,primaryPortal.slug),'https://example.com/teachapp/live/');assert.equal(new URL(shareUrl('https://example.com/teachapp/',primaryPortal.origin,primaryPortal.owner,'other')).searchParams.get('team'),'other');});

test('Короткая ссылка указывает на действующую команду, старые URL не теряют адрес назначения',()=>{const base='https://forz1k.github.io/teachapp/live/',origin='https://teachapp-96626-default-rtdb.europe-west1.firebasedatabase.app',owner='nVMf7mGnsQgdjjAEjnuoJlbXhOY2',slug='b7d0cf3a3e88b316d6766f5929f5696e';const old=new URL(base);old.search=new URLSearchParams({db:origin,owner,team:slug});const address=origin+'/publicTeams/'+owner+'/'+slug+'.json';assert.deepEqual(viewerTarget(base),{address,primary:true,share:base});assert.deepEqual(viewerTarget(old.href),viewerTarget(base));assert.equal(viewerTarget(base+'?utm_source=chat').address,address);assert.equal(viewerTarget(base+'index.html').share,base);assert.equal(shareUrl('https://forz1k.github.io/teachapp/',origin,owner,slug),base);const other=new URL(old);other.searchParams.set('team','volleyball');assert.equal(viewerTarget(other.href).share,other.href);assert.equal(viewerTarget(other.href).primary,false);assert.throws(()=>viewerTarget(base+'?team=other'));});

import {publicMatchMoments} from '../js/public-portal.js';
test('visible rally moments are derived only from consecutive published scores',()=>{const e=(score,side,set=1)=>({set,score,side,actor:side,kind:'point'});const m={sets:[{ours:5,theirs:3}],events:[e('1:2','theirs'),e('2:2','ours'),e('3:2','ours'),e('4:2','ours'),e('4:3','theirs'),e('5:3','ours'),e('8:4','ours',2),e('9:4','ours',2)]};const rows=publicMatchMoments(m);assert.ok(rows[1].notes.includes('Счёт сравнялся'));assert.ok(rows[2].notes.includes('Смена лидера'));assert.match(rows[3].notes.join(' '),/Серия: 3/);assert.ok(rows[5].notes.includes('Партия завершена'));assert.deepEqual(rows[6].notes,[]);assert.deepEqual(rows[7].notes,[]);});

import {checkHandoffMatch} from '../js/public-portal.js';
test('handoff rejects differing score, public reason and serve; returns only public summary',()=>{const local=detailEvent(d,{type:'rally',side:'ours',kind:'point'}),remote=projectMatch(local);assert.equal(checkHandoffMatch(local,remote).score.ours,1);assert.throws(()=>checkHandoffMatch(d,remote));assert.throws(()=>checkHandoffMatch(local,{...remote,serve:'theirs'}));assert.throws(()=>checkHandoffMatch(local,{...remote,events:[{...remote.events[0],kind:'kill'}]}));assert.ok(!JSON.stringify(checkHandoffMatch(local,remote)).includes('PRIVATE'));});

test('Fixture deep links preserve public target, strip credentials and select exact scheduledId',()=>{
 const base='https://example.com/live/?db=https%3A%2F%2Fdemo.firebaseio.com&owner=uid&team=slug&auth=secret#private';
 const url=fixtureLink(base,'fixture1'),u=new URL(url);assert.equal(u.searchParams.get('fixture'),'fixture1');assert.equal(u.searchParams.get('team'),'slug');assert.ok(!url.includes('secret'));assert.ok(!u.hash);
 assert.equal(viewerTarget(url).share,url);assert.equal(new URL(viewerPageLink(url)).searchParams.get('fixture'),null);
 assert.equal(new URL(fixtureLink('https://example.com/live/?match=m','fixture1')).searchParams.has('match'),false);
 const item={id:'fixture1',opponent:'Гости',startAt:100000},other={...item,id:'fixture2'},live=projectMatch(d,{scheduledId:'fixture2'});
 assert.equal(fixtureState(buildPortal('Наши',[item,other],live,[],1),'fixture1',1).mode,'upcoming');
 assert.equal(fixtureState(buildPortal('Наши',[item],live,[],1),'fixture1',100001).mode,'waiting');
 assert.equal(fixtureState(buildPortal('Наши',[],live,[],1),'fixture2',1).match.id,live.id);
 assert.equal(fixtureState(buildPortal('Наши',[],{...live,status:'finished'},[],1),'fixture2',1).mode,'finished');
 assert.equal(fixtureState(buildPortal('Наши',[],live,[],1),'fixture1',1).mode,'unavailable');
 assert.throws(()=>fixtureLink(base,'../bad'));
});
test('Schedule keeps past unpublished dates separate and does not let old fixtures hide the next one',()=>{
 const now=new Date(2026,10,25,12).getTime(),make=(id,days)=>({id,opponent:id,startAt:now+days*86400000});
 const data=buildPortal('Наши',[make('past',-3),make('next',2),make('later',4)],null,[],now);
 const g=scheduleSections(data,now);assert.deepEqual(g.past.map(x=>x.id),['past']);assert.deepEqual(g.future.map(x=>x.id),['next','later']);
 assert.equal(portalState(data,now).next.id,'next');
});

test('viewer freshness separates transport and age; public sorting is immutable and metric-specific',async()=>{
 const {viewerFreshness,publicStatRows}=await import('../js/public-portal.js');const data={updatedAt:100000,match:{status:'live'}};
 assert.equal(viewerFreshness(data,{connected:true,awaitingSnapshot:false,now:100001}).fresh,true);
 const stale=viewerFreshness(data,{connected:true,awaitingSnapshot:false,now:191000});assert.equal(stale.transport,true);assert.equal(stale.fresh,false);assert.equal(stale.age,91);
 assert.equal(viewerFreshness(data,{connected:true,awaitingSnapshot:true,now:100001}).fresh,false);
 assert.equal(viewerFreshness(data,{connected:true,awaitingSnapshot:false,now:1000}).clockMismatch,true);
 const rows=[{side:'ours',number:1,points:5,ace:1},{side:'ours',number:2,points:3,ace:3},{side:'theirs',number:1,points:8,ace:8}];const original=structuredClone(rows);assert.deepEqual(publicStatRows(rows,'ours','ace').map(r=>r.number),[2,1]);assert.deepEqual(rows,original);
});

test('Home shows published result through the match day, then the next future fixture',()=>{
 const now=new Date(2026,10,28,18).getTime(),tomorrow=new Date(2026,10,29,12).getTime();
 const result={id:'result_manual',opponent:'Гости',startedAt:Date.parse('2026-11-28T12:00:00Z'),setsWon:{ours:3,theirs:1},sets:[{ours:25,theirs:18},{ours:22,theirs:25},{ours:25,theirs:20},{ours:25,theirs:17}]};
 const old={id:'old',opponent:'Гости',startAt:new Date(2026,10,28,10).getTime()},next={id:'next',opponent:'Другие',startAt:new Date(2026,11,5,12).getTime()};
 const data=buildPortal('Наши',[old,next],null,[result],now);
 assert.equal(portalState(data,now).mode,'finished');
 assert.deepEqual(portalState(data,now).result,result);
 assert.equal(portalState(data,tomorrow).next.id,'next');
 assert.equal(portalState(buildPortal('Наши',[old],null,[result],now),tomorrow).result.id,result.id);
 assert.equal(portalState(buildPortal('Наши',[old],null,[],now),tomorrow).mode,'empty');
 const live=projectMatch(d);
 assert.equal(portalState(buildPortal('Наши',[old,next],live,[result],now),now).mode,'live');
});

import {writeHighlightCompatible,rallyHighlight} from '../js/public-portal.js';
test('clean attack is projected and survives handoff; old remote without flag remains compatible',()=>{const local=detailEvent(d,{type:'rally',side:'ours',kind:'kill',player:'a2',ending:'clean'}),remote=projectMatch(local);assert.equal(remote.events[0].cleanAttack,true);assert.equal(rallyHighlight(remote.events[0]),'Атака в чистое поле!');assert.equal(checkHandoffMatch(local,remote).score.ours,1);const {cleanAttack,...old}=remote.events[0];assert.equal(checkHandoffMatch(local,{...remote,events:[old]}).score.ours,1);const other=detailEvent(d,{type:'rally',side:'ours',kind:'kill',player:'a2',ending:'error'});assert.throws(()=>checkHandoffMatch(other,remote));});
test('legacy rules fallback preserves CAS and all score data, never retries a conflict',async()=>{const desired={match:{score:{ours:1,theirs:0},events:[{kind:'kill',cleanAttack:true}]}};const calls=[];let checkpoint;const client={write:async(data,etag)=>{calls.push({data,etag});if(calls.length===1)throw Object.assign(Error('legacy rules'),{status:401});return {data,etag:'next'};}};const result=await writeHighlightCompatible(client,desired,'same',data=>{checkpoint=data;});assert.deepEqual(calls.map(x=>x.etag),['same','same']);assert.deepEqual(checkpoint,{match:{score:{ours:1,theirs:0},events:[{kind:'kill'}]}});assert.deepEqual(result.data,checkpoint);assert.equal(desired.match.events[0].cleanAttack,true);let n=0;await assert.rejects(writeHighlightCompatible({write:async()=>{n++;throw Object.assign(Error('conflict'),{status:412});}},desired,'same'));assert.equal(n,1);});

test('timeout wire carries deadline, per-set allowance and only the trailing run',()=>{
 let m={...d,liveTiming:true};
 for(let i=0;i<6;i++)m=detailEvent(m,{type:'rally',side:'ours',kind:'point',player:null});
 m=detailEvent(m,{type:'timeout',side:'theirs'});
 const projected=projectMatch(m,{events:false}),t=projected.timeout;
 assert.deepEqual(t,{side:'theirs',startedAt:Date.parse(m.events.at(-1).at),deadline:Date.parse(m.events.at(-1).at)+30000,remaining:1,ownStreak:6});
 const raw=buildPortal('Наши',[],projected,[],t.startedAt);
 assert.deepEqual(readPortal(raw).match.timeout,t);
 assert.equal(publicTimeoutRemaining(projected,t.startedAt-10),30);
 assert.equal(publicTimeoutRemaining(projected,t.startedAt+17001),13);
 assert.equal(publicTimeoutRemaining(projected,t.deadline),null);
 assert.equal(projectMatch(detailEvent(m,{type:'timeoutEnd'})).timeout,undefined);
 const invalid=[{...t,deadline:t.deadline+1},{...t,remaining:5},{...t,ownStreak:8},{...t,side:'other'}];
 for(const timeout of invalid){const parsed=readPortal({...raw,match:{...projected,timeout}});assert.equal(parsed.match.timeout,undefined);assert.equal(parsed.match.score.ours,6);}
 assert.deepEqual(readPortal({...raw,match:{...projected,timeout:{...t,private:'x'}}}).match.timeout,t);
 assert.equal(archiveMatch(projected).timeout,undefined);
});
import {publicTimeoutRemaining} from '../js/public-portal.js';
test('old rules keep clean attack if only the timeout field is rejected',async()=>{
 const desired={match:{timeout:{side:'ours'},score:{ours:1,theirs:0},events:[{kind:'kill',cleanAttack:true}]}};
 for(const rejectClean of [false,true]){
  const writes=[],persisted=[];
  const result=await writeHighlightCompatible({write:async (data,etag)=>{
   writes.push(data);assert.equal(etag,'etag-1');
   if(data.match.timeout||rejectClean&&data.match.events[0].cleanAttack)throw Object.assign(Error('rules'),{status:401});
   return {data};
  }},desired,'etag-1',x=>persisted.push(x));
  assert.equal(writes.length,rejectClean?3:2);assert.deepEqual(persisted,writes.slice(1));
  assert.equal(result.data.match.timeout,undefined);assert.equal(result.data.match.events[0].cleanAttack,rejectClean?undefined:true);
  assert.deepEqual(result.data.match.score,desired.match.score);
 }
});

test('schedule competition is an optional bounded public label, not a local record',()=>{
 const fixture={id:'public_fixture',opponent:'Гости',startAt:200000};
 const project=metadata=>readPortal(buildPortal('Наши',[{...fixture,...metadata}],null,[],1)).schedule[0];
 assert.deepEqual(project({competition:'  Кубок школы  ',venue:'PRIVATE',players:['PRIVATE']}),{...fixture,competition:'Кубок школы'});
 for(const competition of [undefined,null,42,'','x'.repeat(101),'bad\nline',{name:'Private'}])
  assert.deepEqual(project({competition}),fixture);
});
