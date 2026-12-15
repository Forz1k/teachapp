/* Bundle-level test. SQLite and signature verification are real; the
 * identity provider is an intercepted fixture. No cloud requests or accounts. */
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Miniflare,Response,convertV4MiniflareOptions} from 'miniflare';
import {primaryPortal} from '../js/public-portal.js';
import {FIREBASE_JWKS} from '../server/platform-firebase-identity.mjs';

assert.equal(process.argv.length,3,'Expected publication bundle directory');
const out=resolve(process.argv[2]),files=(await readdir(out)).filter(n=>/\.m?js$/.test(n));
assert.equal(files.length,1);
const script=await readFile(join(out,files[0]),'utf8');
const root=await mkdtemp(join(tmpdir(),'teachapp-publication-workerd-'));
const origin='https://live.myteachapp.ru',base=origin+'/api/player-publication/';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const kid='closed-publication-test',key={...publicKey.export({format:'jwk'}),kid,alg:'RS256',use:'sig'};
const project='teachapp-96626',now=Math.floor(Date.now()/1000),owner=primaryPortal.owner;
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function token(sub,overrides={}){
 const data=encode({alg:'RS256',typ:'JWT',kid})+'.'+encode({sub,iss:'https://securetoken.google.com/'+project,
  aud:project,iat:now,auth_time:now,exp:now+600,firebase:{sign_in_provider:'password'},...overrides});
 return data+'.'+sign('sha256',Buffer.from(data),privateKey).toString('base64url');
}
const other='fictional-not-owner',ownerToken=token(owner),otherToken=token(other);
const revokedToken=token(owner,{auth_time:now-5});
const records=new Map([[ownerToken,owner],[otherToken,other],[revokedToken,owner]]);
const badSignature=ownerToken.slice(0,ownerToken.lastIndexOf('.')+1)+Buffer.alloc(256).toString('base64url');
let mf,grant=true,enabled=true,redirect=false,unexpected=0,lookups=0,grantReads=0;
const json=(value,headers={})=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json',...headers}});
const start=async(mode='enabled',enroll=false)=>{
 mf=new Miniflare(convertV4MiniflareOptions({name:'teachapp-player-publication-candidate',modules:true,script,compatibilityDate:'2026-03-01',
  bindings:{PLAYER_PUBLICATION_MODE:mode,PLAYER_IDENTITY_EPOCH:'8'.repeat(64),PLAYER_PUBLIC_TEAM:'fictional-public-scope',
   ...(enroll?{PLAYER_TEAM_ENROLLMENT:'explicit'}:{PLAYER_PRIVATE_TEAM:'fictional-private-team'})},durableObjects:{PLAYER_ROSTER:{className:'PlayerPublicationObject',useSQLite:true}},
  resourcePersistencePath:enroll?join(root,'explicit'):root,enableDevRegistry:false,upstream:origin,cf:{colo:'TST',country:'GB'},
  async outboundService(req){
   const url=new URL(req.url);
   if(req.url===FIREBASE_JWKS&&req.method==='GET')return json({keys:[key]},{'Cache-Control':'public, max-age=300'});
   if(url.origin==='https://identitytoolkit.googleapis.com'&&url.pathname==='/v1/accounts:lookup'&&
      url.searchParams.get('key')===primaryPortal.apiKey&&req.method==='POST'){
    lookups++;
    const {idToken}=await req.json(),uid=records.get(idToken);
    return uid?json({users:[{localId:uid,validSince:String(now),disabled:!enabled}]}):json({});
   }
   if(url.origin===primaryPortal.origin&&url.pathname==='/publishers/'+owner+'.json'&&
     req.method==='GET'&&url.searchParams.get('auth')===ownerToken){
    grantReads++;return redirect?new Response(null,{status:302,headers:{Location:'https://must-not-follow.invalid/'}}):json(grant);
   }
   unexpected++;return new Response(null,{status:403});
  }}));await mf.ready;
};
const stop=async()=>{if(mf){await mf.dispose();mf=null;}};
const teamId='fictional-private-team',playerId='fixture-athlete';
const body={action:'set',teamId,playerId,expected:0,allowed:true,confirmed:true,expiresAt:Date.now()+86400000,number:17,name:'Спортсменка из теста',
 position:'outside',stats:{points:8},photo:'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA'};
const read=(path='roster')=>mf.dispatchFetch(new URL(path,base));
const command=(data=body,to=ownerToken)=>mf.dispatchFetch(base+'coach',{method:'POST',
 headers:{Origin:'https://forz1k.github.io',Authorization:'Bearer '+to,'Content-Type':'application/json'},body:JSON.stringify(data)});
try{
 await start('off');assert.equal((await read()).status,404);assert.equal((await command()).status,404);await stop();
 await start();
 assert.deepEqual(await (await read()).json(),{players:[]});
 assert.equal((await command(body,badSignature)).status,403);
 assert.equal(lookups,0,'invalid signature cannot reach account provider');
 assert.equal((await command(body,otherToken)).status,403);
 assert.equal((await command(body,revokedToken)).status,403);
 enabled=false;assert.equal((await command()).status,403);enabled=true;
 assert.equal(grantReads,0,'other or disabled identities cannot check publishing grant');
 grant=false;assert.equal((await command()).status,403);grant=true;
 redirect=true;assert.equal((await command()).status,403);redirect=false;
 assert.equal((await command()).status,200);
 const roster=await read();assert.match(roster.headers.get('Cache-Control'),/no-store/);
 const [row]=(await roster.json()).players;
 assert.equal(row.name,body.name);assert.equal(row.number,17);assert.equal(row.stats.points,8);
 assert.doesNotMatch(JSON.stringify(row),/fictional-private-team|fixture-athlete/);
 const path=row.photo;
 const picture=await read(path);assert.equal(picture.headers.get('Content-Type'),'image/webp');
 assert.match(picture.headers.get('Cache-Control'),/no-store/);
 assert.equal(Buffer.from(await picture.arrayBuffer()).toString('base64'),body.photo);
 await stop();await start();
 assert.equal((await (await read()).json()).players[0].name,body.name);
 assert.equal((await command({...body,action:'set',allowed:false,expected:0})).status,409);
 assert.equal((await command({action:'set',teamId,playerId,allowed:false,expected:1,number:17})).status,200);
 assert.equal((await read(path)).status,404);
 await stop();await start();
 assert.deepEqual(await (await read()).json(),{players:[{number:17}]});
 assert.equal((await read(path)).status,404);
 const commandFor=(action,data={})=>command({teamId,playerId,action,...data});
 assert.equal((await commandFor('roster-version')).status,200);
 const snapshot=[{playerId,number:17},{playerId:'fixture-never-approved',number:25}];
 assert.equal((await commandFor('roster-sync',{expected:2,players:snapshot})).status,200);
 assert.deepEqual(await (await read()).json(),{authoritative:true,players:[{number:17},{number:25}]});
 assert.equal((await commandFor('refresh',{expected:2,rosterExpected:3,number:17,name:'Новая подпись'})).status,409);
 assert.equal((await command({...body,expected:2,rosterExpected:3})).status,200);
 const next=(await (await read()).json()).players[0];assert.equal((await read(next.photo)).status,200);
 assert.equal((await commandFor('refresh',{expected:3,rosterExpected:4,number:17,name:'Новая подпись'})).status,200);
 assert.equal((await read(next.photo)).status,404);
 assert.equal((await commandFor('roster-remove',{expected:4,rosterExpected:5})).status,200);
 assert.equal((await read('profile/'+next.profile)).status,404);
 assert.deepEqual(await (await read()).json(),{authoritative:true,players:[{number:25}]});
 await stop();await start('enabled',true);
 assert.deepEqual(await (await read('capability')).json(),{schema:1,setup:1});
 const originHeader='https://forz1k.github.io';
 const probe=()=>mf.dispatchFetch(base+'capability',{headers:{Origin:originHeader}});
 const before=await probe();
 assert.equal(before.headers.get('Access-Control-Allow-Origin'),originHeader);
 assert.match(before.headers.get('Vary'),/Origin/i);
 assert.deepEqual(await before.json(),{schema:1,setup:1});
 assert.equal((await mf.dispatchFetch(base+'capability',{headers:{Origin:'https://other.invalid'}})).headers.get('Access-Control-Allow-Origin'),null);
 assert.equal((await mf.dispatchFetch(base+'roster',{headers:{Origin:originHeader}})).headers.get('Access-Control-Allow-Origin'),null);
 assert.deepEqual(await (await read()).json(),{players:[]});
 assert.equal((await command()).status,404);
 const bind=(id=teamId,to=ownerToken,confirmed=true)=>mf.dispatchFetch(base+'setup',{method:'POST',
  headers:{Origin:'https://forz1k.github.io',Authorization:'Bearer '+to,'Content-Type':'application/json'},body:JSON.stringify({teamId:id,confirmed})});
 assert.equal((await bind(teamId,otherToken)).status,403);
 assert.equal((await bind(teamId,ownerToken,false)).status,400);
 grant=false;assert.equal((await bind()).status,403);grant=true;
 assert.equal((await bind()).status,200);
 const after=await probe();
 assert.equal(after.headers.get('Access-Control-Allow-Origin'),originHeader);
 assert.deepEqual(await after.json(),{schema:1,rosterSync:1});
 assert.equal((await bind('different-team')).status,409);
 assert.equal((await command()).status,428,'grant requires initial anonymous roster');
 assert.equal((await commandFor('roster-sync',{expected:0,players:snapshot})).status,200);
 assert.deepEqual(await (await read()).json(),{authoritative:true,players:[{number:17},{number:25}]});
 await stop();await start('enabled',true);
 assert.equal((await bind('different-team')).status,409);
 const large=Buffer.alloc(224*1024);
 large.write('RIFF');large.writeUInt32LE(large.length-8,4);large.write('WEBPVP8 ',8);large.writeUInt32LE(large.length-20,16);
 large.set([0,0,0,157,1,42],20);large.writeUInt16LE(512,26);large.writeUInt16LE(640,28);
 assert.equal((await command({...body,expected:1,rosterExpected:1,profilePhoto:large.toString('base64')})).status,200);
 await stop();await start('enabled',true);
 const explicit=await (await read()).json();
 const publicId=explicit.players[0].profile;
 assert.equal(explicit.players[0].profilePhoto,undefined);
 const largePath=(await (await read('profile/'+publicId)).json()).profilePhoto;
 const largeResponse=await read(largePath);
 assert.equal(largeResponse.status,200);
 assert.deepEqual(Buffer.from(await largeResponse.arrayBuffer()),large);
 const photoURL=explicit.players[0].photo;assert.equal((await read(photoURL)).status,200);
 assert.deepEqual(explicit.players[1],{number:25});
 assert.equal((await commandFor('set',{allowed:false,expected:2,rosterExpected:2})).status,200);
 assert.equal((await read(photoURL)).status,404);
 assert.equal((await read(largePath)).status,404);
 assert.deepEqual(await (await read()).json(),{authoritative:true,players:[{number:17},{number:25}]});
 assert.equal(unexpected,0);
 console.log('PLAYER PUBLICATION WORKERD PASS: signed owner only, publisher grant, SQLite persistence, revocation and disabled gate');
}finally{await stop();await rm(root,{recursive:true,force:true});}
