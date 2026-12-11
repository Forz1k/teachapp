/* Bundle-level SQLite audience verification. All outbound reads intercepted;
 * no secrets, real visitors, live publication, or deployment. */
import assert from 'node:assert/strict';
import {Miniflare,Response,convertV4MiniflareOptions} from 'miniflare';
import {readFile,readdir,mkdtemp,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {audiencePath,createAudienceClient} from '../js/public-audience.js';

assert.equal(process.argv.length,3,'Expected audience bundle directory');
const out=resolve(process.argv[2]);
const entry=(await readdir(out)).filter(n=>/\.m?js$/.test(n));assert.equal(entry.length,1);
const script=await readFile(join(out,entry[0]),'utf8'),root=await mkdtemp(join(tmpdir(),'teachapp-audience-workerd-'));
const origin='https://fan.example.invalid',api='https://audience.example.invalid';
const source='https://synthetic-audience-preview.firebaseio.com/publicTeams/test/club.json',id='match';
const t=Date.now()-4000,match={id,opponent:'Synthetic guests',startedAt:t,status:'live',set:1,score:{ours:0,theirs:0},
 setsWon:{ours:0,theirs:0},sets:[],serve:'ours'};
const snapshot={schema:1,team:'Synthetic club',updatedAt:t+100,schedule:[],archive:[],match};
const finished={...match,status:'finished',sets:[{ours:25,theirs:11}],setsWon:{ours:1,theirs:0},score:{ours:25,theirs:11}};
let publication=snapshot,reads=0,unexpected=0,mf;
const request=(url,init,where=origin)=>{const headers=new Headers(init?.headers);headers.set('Origin',where);return mf.dispatchFetch(url,{...init,headers});};
const start=async(mode='candidate')=>{
 mf=new Miniflare(convertV4MiniflareOptions({name:'teachapp-fan-audience-candidate',modules:true,script,compatibilityDate:'2026-11-01',
  bindings:{AUDIENCE_MODE:mode,AUDIENCE_SOURCE_URL:source,AUDIENCE_ORIGINS:origin},
  durableObjects:{AUDIENCE:{className:'FanAudience',useSQLite:true}},
  ratelimits:{EDGE_LIMIT:{namespace_id:'80000907',simple:{limit:40,period:60}}},
  resourcePersistencePath:root,enableDevRegistry:false,cf:{colo:'TST',country:'GB'},upstream:api,
  async outboundService(req){
   if(req.url!==source||req.method!=='GET'||req.headers.has('Authorization')||req.headers.has('Cookie')){unexpected++;return new Response(null,{status:403});}
   reads++;return new Response(JSON.stringify(publication),{headers:{'Content-Type':'application/json'}});
  }}));await mf.ready;
};
const stop=async()=>{if(mf){await mf.dispose();mf=null;}};
const a=createAudienceClient({origin:api,fetcher:request}),b=createAudienceClient({origin:api,fetcher:request});
try{
 await start('off');assert.equal((await request(api+audiencePath+id)).status,404);await stop();
 await start();
 assert.equal((await request(api+audiencePath+id,{},'https://unknown.example.invalid')).status,403);
 assert.equal((await request(api+audiencePath+'unrelated')).status,404);
 assert.equal((await a.heartbeat(id)).online,1);
 assert.equal((await a.heartbeat(id)).online,1);
 assert.equal((await b.heartbeat(id)).online,2);
 await Promise.all([a.react(id,'fire'),b.react(id,'heart')]);
 assert.deepEqual((await b.get(id)).counts,{cheer:0,fire:1,heart:1});
 await a.react(id,'cheer');
 assert.deepEqual((await b.get(id)).counts,{cheer:1,fire:0,heart:1});
 assert.equal(reads,1,'score source is shared across open clients');
 await stop();await start();
 assert.equal((await b.get(id)).peak,2,'restarted worker reads exact SQLite state');
 const stamp=Date.now();publication={...snapshot,updatedAt:stamp,match:finished,archive:[finished]};
 await stop();await start();
 const final=await a.get(id);assert.equal(final.phase,'finished');assert.equal(final.online,0);assert.equal(final.peak,2);
 assert.deepEqual(final.counts,{cheer:1,fire:0,heart:1});
 await assert.rejects(a.react(id,'fire'),/временно недоступна/);
 publication={...snapshot,updatedAt:stamp+1000,match:{...match,id:'next'},archive:[finished]};
 await stop();await start();
 assert.deepEqual(await a.get(id),final,'saved exact aggregate after the active match changed');
 publication={...publication,updatedAt:stamp+2000,archive:[]};
 await stop();await start();
 assert.equal((await request(api+audiencePath+id)).status,404,'withdrawal hides historical aggregate');
 assert.equal(unexpected,0);
 console.log('FAN AUDIENCE WORKERD PASS: two viewers, shared counts, SQLite restart, final freeze, withdrawal and disabled gate');
}finally{await stop();await rm(root,{recursive:true,force:true});}
