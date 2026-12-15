import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlayerPublicationService} from '../server/player-publication-service.mjs';
import {createPrimaryCoachAuthorizer} from '../server/player-publication-worker.mjs';
import gateway from '../server/public-domain-gateway.mjs';
import {createCoachPublicationBinding,publicRosterRows} from '../js/player-publication-client.js';
import {primaryPortal} from '../js/public-portal.js';

const origin='https://viewer.example',coach='https://coach.example',base='/api/player-publication/';
const scope='demo-scope-public1',privateTeam='team-fixture';
const record='player-fixture';
const photo='UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
function fixture(){
 const map=new Map();let seq=0,tail=Promise.resolve(),owner=true;
 const get=async k=>structuredClone(map.get(k));
 const storage={get,put:async(k,v)=>map.set(k,structuredClone(v)),delete:async k=>map.delete(k)};
 storage.transaction=fn=>{const job=tail.then(()=>fn(storage));tail=job.catch(()=>null);return job;};
 const service=createPlayerPublicationService({origin,scope,privateTeam,coachOrigins:[coach],storage,authorize:async token=>owner&&token==='trusted-coach',
  identifier:()=>('unique-public-id-'+ ++seq)});
 const command=async(body,token='trusted-coach',src=coach)=>service(new Request(origin+base+'coach',{method:'POST',
  headers:{Origin:src,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}));
 const read=path=>service(new Request(origin+path));
 return {service,command,read,map,revokeOwner:()=>{owner=false;}};
}
const data={action:'set',teamId:privateTeam,playerId:record,expected:0,allowed:true,confirmed:true,number:7,name:'Тестовая спортсменка',position:'outside',
 stats:{points:8,birthDate:'PRIVATE',errors:12},photo};
test('coach switch binds to persisted server CAS; public roster and old photo turn to number-only on revoke',async()=>{
 const f=fixture(),local={read:async()=>{throw Error('must not fall back');},set:async()=>{throw Error('must not fall back');}};
 const client=createCoachPublicationBinding({drafts:local,available:async()=>true,describe:async()=>data,
  command:async(_team,body)=>{const r=await f.command(body);if(!r.ok)throw Error('status '+r.status);return r.json();}});
 assert.equal(await client.read(privateTeam,record),false);
 assert.equal(await client.set(privateTeam,record,true,true),true);
 const roster=await (await f.read(base+'roster')).json(),view=publicRosterRows(roster);
 assert.deepEqual(view.map(({photo,profile,...v})=>v),[{number:7,name:'Тестовая спортсменка',position:'Доигровщица',stats:{points:8}}]);
 assert.match(view[0].profile,/^[\w-]{16,80}$/);
 assert.doesNotMatch(JSON.stringify(roster),/PRIVATE|player-fixture|team-fixture/);
 const photoPath=view[0].photo;assert.equal((await f.read(photoPath)).status,200);
 assert.equal((await f.command({...data,allowed:false})).status,409,'stale tab cannot change the current grant');
 assert.equal(await client.set(privateTeam,record,false,false),false);
 assert.deepEqual(await (await f.read(base+'roster')).json(),{players:[{number:7}]});
 assert.equal((await f.read(photoPath)).status,404);
 assert.doesNotMatch(JSON.stringify([...f.map]),/Тестовая спортсменка|portrait:|PRIVATE/);
});
test('one opaque public profile keeps identity across jersey changes but drops the match history on revoke',async()=>{
 const f=fixture(),history=[{date:'2026-12-01',opponent:'Команда макета',score:'3:2',mvp:true,stats:{points:7,aces:2,privateMetric:42},notes:'PRIVATE'}];
 assert.equal((await f.command({...data,history})).status,200);
 const roster=await (await f.read(base+'roster')).json(),id=roster.players[0].profile,href=base+'profile/'+id;
 const before=await f.read(href);
 assert.equal(before.status,200);assert.match(before.headers.get('Cache-Control'),/no-store/);
 assert.deepEqual((await before.json()).history,[{date:'2026-12-01',opponent:'Команда макета',score:'3:2',stats:{points:7,aces:2},mvp:true}]);
 assert.equal((await f.command({...data,expected:1,number:8,history})).status,200);
 const changed=await (await f.read(href)).json();
 assert.equal(changed.number,8);assert.equal(changed.profile,id);
 assert.equal((await f.command({...data,expected:2,number:8,allowed:false})).status,200);
 assert.equal((await f.read(href)).status,404);
 assert.deepEqual(await (await f.read(base+'roster')).json(),{players:[{number:8}]});
 assert.doesNotMatch(JSON.stringify([...f.map]),/Команда макета|PRIVATE/);
});
test('rejects outsider, cross-origin and cross-team writes, unconfirmed consent and raw image types',async()=>{
 const f=fixture();
 assert.equal((await f.command(data,'other')).status,403);
 assert.equal((await f.command(data,'trusted-coach','https://other.example')).status,403);
 assert.equal((await f.command({...data,teamId:'other'})).status,404);
 assert.equal((await f.command({...data,confirmed:false})).status,400);
 assert.equal((await f.command({...data,photo:'aGVsbG8='})).status,400);
 assert.deepEqual(await (await f.read(base+'roster')).json(),{players:[]});
 assert.ok((await f.command(data)).ok);
 f.revokeOwner();assert.equal((await f.command({...data,allowed:false,expected:1})).status,403);
});
test('production gateway exposes nothing without the explicit private service binding',async()=>{
 const request=new Request('https://live.myteachapp.ru'+base+'roster');
 assert.equal((await gateway.fetch(request)).status,404);
 let called=false;
 const proxy=await gateway.fetch(request,{PLAYER_PUBLICATION:{fetch:async r=>{
  called=true;assert.equal(r.url,request.url);return new Response('[]');
 }}});
 assert.equal(proxy.status,200);assert.equal(called,true);
});
test('worker authorizer requires verified identity of the exact owner and a current publisher grant',async()=>{
 const cfg={issuer:'https://securetoken.google.com/example'},bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([cfg.issuer,primaryPortal.owner])));
 const identityHash=Buffer.from(bytes).toString('hex');let grant=true,owner=true;
 const verify=async()=>({identityHash:owner?identityHash:'another'});
 const auth=createPrimaryCoachAuthorizer(cfg,{verify,fetcher:async(url,opts)=>{
  assert.equal(url.origin,primaryPortal.origin);assert.equal(url.pathname,'/publishers/'+primaryPortal.owner+'.json');
  assert.equal(opts.redirect,'manual');return new Response(JSON.stringify(grant));
 }});
 assert.equal(await auth('synthetic'),true);
 grant=false;assert.equal(await auth('synthetic'),false);
 owner=false;grant=true;assert.equal(await auth('synthetic'),false);
});

test('unreachable capability only permits an explicit local draft and never uploads or queues it',async()=>{
 let dial=0,value=false,described=0,commands=0,reachable=false;
 const client=createCoachPublicationBinding({drafts:{
  read:async()=>value,
  set:async(_team,_player,allowed,confirmed)=>{assert.equal(confirmed,true);return value=allowed;}
 },available:async()=>{dial++;if(!reachable)throw new TypeError('Cross-origin capability unavailable');return true;},
 describe:async()=>{described++;return data;},
 command:async(_team,x)=>{commands++;assert.deepEqual(x,{action:'read',teamId:privateTeam,playerId:record});return {allowed:false,revision:0};}});
 assert.equal(await client.read(privateTeam,record),false);
 assert.equal(client.online,false);assert.equal(client.localOnly,true);assert.equal(client.capabilityUnavailable,true);
 await assert.rejects(client.set(privateTeam,'another-player',true,true),/заново/);
 assert.equal(await client.set(privateTeam,record,true,true),true);assert.equal(value,true);
 assert.equal(dial,1);assert.equal(described,0);assert.equal(commands,0);
 reachable=true;
 assert.equal(await client.read(privateTeam,record),false,'local draft never becomes a public grant');
 assert.equal(client.online,true);assert.equal(client.localOnly,false);assert.equal(client.capabilityUnavailable,false);
 assert.equal(dial,2);assert.equal(commands,1);assert.equal(described,0);
});

test('server permission rejection cannot fall back to a local acknowledgement',async()=>{
 let localCalls=0,describeCalls=0;
 const client=createCoachPublicationBinding({
  drafts:{read:async()=>{localCalls++;},set:async()=>{localCalls++;}},available:async()=>true,
  command:async()=>{throw Error('Server rejected permission');},describe:async()=>{describeCalls++;return data;}
 });
 await assert.rejects(client.read(privateTeam,record),/rejected/);
 await assert.rejects(client.set(privateTeam,record,true,true),/заново/);
 assert.equal(localCalls,0);assert.equal(describeCalls,0);assert.equal(client.localOnly,false);
});
