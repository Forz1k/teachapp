import test from 'node:test';
import assert from 'node:assert/strict';
import {createCoachTeamEnrollment,PlayerPublicationObject} from '../server/player-publication-worker.mjs';

import {rosterAvailability,rosterCapability} from '../js/player-publication-client.js';

const origin='https://live.myteachapp.ru',base=origin+'/api/player-publication/';
const setup=base+'setup';
function storage(){
 const data=new Map();let queue=Promise.resolve();
 const api={get:async k=>data.get(k),put:async(k,v)=>data.set(k,v)};
 return {...api,transaction:action=>{const job=queue.then(()=>action(api));queue=job.catch(()=>{});return job;},data};
}
const request=(teamId,options={})=>{
 const {token='signed.owner.token',cors=origin,confirmed=true,url=setup}=options;
 return new Request(url,{method:'POST',headers:{Origin:cors,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({teamId,confirmed})});
};

test('only explicit verified owner setup can durably bind; concurrent different team cannot replace it',async()=>{
 const db=storage();const authorize=async token=>token==='signed.owner.token';
 const handler=createCoachTeamEnrollment(db,authorize);
 assert.equal((await handler(request('team_good',{token:'unverified'}))).status,403);
 assert.equal((await handler(request('team_good',{cors:'https://third-party.invalid'}))).status,403);
 assert.equal((await handler(request('team_good',{confirmed:false}))).status,400);
 assert.equal((await handler(request('team_good',{url:setup+'?different'}))).status,404);
 assert.equal((await handler(request('team_good',{confirmed:'yes'}))).status,400);
 assert.equal(db.data.size,0);

 const [a,b]=await Promise.all([handler(request('team_good')),handler(request('team_other'))]);
 assert.equal(a.status,200);assert.deepEqual(await a.json(),{bound:true});
 assert.match(a.headers.get('Cache-Control'),/no-store/);
 assert.equal(b.status,409);
 assert.equal((await handler(request('team_good'))).status,200);
 assert.equal(db.data.size,1);
});
test('unbound production-ready worker exposes no cards or portraits; fixed test binding forbids self enrollment',async()=>{
 const db=storage();
 const env={PLAYER_PUBLICATION_MODE:'enabled',PLAYER_IDENTITY_EPOCH:'8'.repeat(64),
  PLAYER_PUBLIC_TEAM:'fictional_public_scope',PLAYER_TEAM_ENROLLMENT:'explicit'};
 const instance=new PlayerPublicationObject({storage:db},env);
 const read=p=>instance.fetch(new Request(base+p));
 assert.deepEqual(await (await read('capability')).json(),{schema:1,setup:1});
 assert.deepEqual(await (await read('roster')).json(),{players:[]});
 assert.equal((await read('profile/unknown_profile_123')).status,404);
 const fixed=new PlayerPublicationObject({storage:db},{...env,PLAYER_PRIVATE_TEAM:'fixed_team'});
 assert.equal((await fixed.fetch(request('wrong_team'))).status,404);
 const invalid=new PlayerPublicationObject({storage:db},{...env,PLAYER_PRIVATE_TEAM:''});
 assert.equal((await invalid.fetch(request('wrong_team'))).status,404);
 assert.equal(db.data.size,0);
});

test('setup only must not activate viewer-profile or coach grant logic',async()=>{
 const request=async (url,options)=>{assert.equal(url,base+'capability');assert.equal(options.cache,'no-store');return Response.json({schema:1,setup:1});};
 assert.equal(await rosterAvailability(request),'setup');
 assert.equal(await rosterCapability(request),false);
 assert.equal(await rosterAvailability(async()=>new Response(null,{status:404})),'unavailable');
 assert.equal(await rosterAvailability(async()=>Response.json({schema:1,rosterSync:1})),'ready');
});
