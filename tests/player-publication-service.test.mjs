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
 assert.deepEqual(view.map(({photo,...v})=>v),[{number:7,name:'Тестовая спортсменка',position:'Доигровщица',stats:{points:8}}]);
 assert.doesNotMatch(JSON.stringify(roster),/PRIVATE|player-fixture|team-fixture/);
 const photoPath=view[0].photo;assert.equal((await f.read(photoPath)).status,200);
 assert.equal((await f.command({...data,allowed:false})).status,409,'stale tab cannot change the current grant');
 assert.equal(await client.set(privateTeam,record,false,false),false);
 assert.deepEqual(await (await f.read(base+'roster')).json(),{players:[{number:7}]});
 assert.equal((await f.read(photoPath)).status,404);
 assert.doesNotMatch(JSON.stringify([...f.map]),/Тестовая спортсменка|portrait:|PRIVATE/);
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
