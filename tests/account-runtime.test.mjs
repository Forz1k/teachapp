import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {accountConfiguration,createAccountRuntime} from '../js/account-runtime.js';
import {firebaseDeviceVault} from '../js/account-login.js';
const cfg={origin:'https://pwa.example.invalid',apiOrigin:'https://id.example.invalid',appPath:'/teachapp/',workspace:'demo',firebase:{projectId:'synthetic-project',apiKey:'synthetic_public_key'}};
const location=new URL(cfg.origin+cfg.appPath),token1='a'.repeat(64),token2='b'.repeat(64),idToken='synthetic.header.signature',member={id:'owner',role:'owner'};
const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
const reply=(value,status=200)=>new Response(JSON.stringify(value),{status});
test('Approved PWA account restores encrypted device, shares only exact Firebase UID and denies revoked grant',async()=>{
 let passwords=0,refreshes=0,issues=0,renews=0,revoked=false,expired=false,current=token1;
 const fetcher=async(url,opts)=>{
  const u=new URL(url);
  if(u.origin==='https://identitytoolkit.googleapis.com'){passwords++;return reply({localId:'owner-uid',idToken,refreshToken:'refresh1',expiresIn:'3600'});}
  if(u.origin==='https://securetoken.googleapis.com'){refreshes++;return reply({user_id:'owner-uid',id_token:idToken,refresh_token:'refresh'+(refreshes+1),expires_in:'3600'});}
  assert.equal(u.origin,cfg.apiOrigin);
  const path=u.pathname.split('/').slice(4).join('/');
  if(path==='identity/device'){issues++;assert.equal(opts.headers.Authorization,'Bearer '+idToken);return reply({workspaceId:'demo',token:current,device:{id:'pc'}},201);}
  if(path==='identity/device-renew'){renews++;assert.equal(JSON.parse(opts.body).credential,current);if(revoked)return reply({error:'unauthorized'},401);current=token2;expired=false;return reply({workspaceId:'demo',token:current,device:{id:'pc'}});}
  assert.equal(opts.headers.Authorization,'Bearer '+current);
  if(revoked||expired)return reply({error:'unauthorized'},401);
  if(path==='me')return reply({workspaceId:'demo',member,deviceId:'pc',deviceExpiresAt:Date.now()+600000});
  if(path==='session/revoke'){revoked=true;return reply({revoked:true});}
  throw Error('Unexpected request '+path);
 };
 const locks={request:async(_key,fn)=>fn()},options={config:cfg,location,storage,fetcher,permitted:()=>true,encrypted:()=>false,locks};
 const runtime=createAccountRuntime(options);assert.ok(runtime.configured);assert.ok(runtime.canRemember());
 assert.equal(accountConfiguration(cfg,new URL(cfg.origin+'/platform-candidate/')),null);
 assert.equal(accountConfiguration(cfg,new URL(cfg.origin+cfg.appPath+'?origin=evil')),null);
 assert.equal(accountConfiguration(cfg,new URL(cfg.origin+cfg.appPath+'index.html#coach')),cfg);
 assert.equal(accountConfiguration(cfg,new URL(cfg.origin+cfg.appPath+'index.html#unknown')),null);
 assert.equal(accountConfiguration(null,location),null);
 await runtime.signIn({email:'synthetic@example.invalid',password:'synthetic-password',deviceName:'PC',rememberLogin:true});assert.equal(passwords,1);assert.equal(issues,1);
 assert.ok(!JSON.stringify([...map]).includes('synthetic-password'));assert.ok(!JSON.stringify([...map]).includes(token1));
 const borrowed=await runtime.borrowFirebase(cfg.firebase.apiKey,'owner-uid');assert.equal(await borrowed.getToken(),idToken);
 await assert.rejects(runtime.borrowFirebase(cfg.firebase.apiKey,'foreign-uid'),/исходный аккаунт/);
 await assert.rejects(runtime.borrowFirebase('foreign_key','owner-uid'),/не связан/);
 runtime.close();assert.equal(borrowed.isActive(),false);await assert.rejects(borrowed.getToken());
 const after=createAccountRuntime(options);assert.ok(after.remembered());await after.restore();assert.equal(after.status().deviceId,'pc');assert.equal(passwords,1);assert.equal(issues,1);assert.equal(refreshes,1);
 after.close();expired=true;await after.restore();assert.equal(renews,1);assert.equal(issues,1);assert.equal(after.status().deviceId,'pc');
 const link=await after.borrowFirebase(cfg.firebase.apiKey,'owner-uid');assert.equal(await link.getToken(),idToken);
 revoked=true;await assert.rejects(link.getToken(),e=>e.status===401);
 assert.equal(after.status(),null);assert.equal(link.isActive(),false);assert.equal(after.remembered(),true);
 await assert.rejects(after.restore(),e=>e.status===401);assert.equal(after.status(),null);assert.equal(issues,1);
 const result=await after.logout();assert.equal(result.revoked,false);assert.equal(result.forgotten,true);assert.equal(after.remembered(),false);
 assert.equal(await firebaseDeviceVault(cfg,'demo',{location}).load(),null);
});


test('Non-remembered PWA device renews in memory without reissue or IndexedDB writes',async()=>{
 const config={...cfg,workspace:'memory'},mem=new Map(),st={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)};
 let current=token1,issues=0,refreshes=0,renews=0,revoked=false;
 const fetcher=async(url,opts)=>{
  if(url.startsWith('https://identitytoolkit.googleapis.com/'))return reply({localId:'owner-uid',idToken,refreshToken:'memory-refresh',expiresIn:'3600'});
  if(url.startsWith('https://securetoken.googleapis.com/')){refreshes++;return reply({user_id:'owner-uid',id_token:'fresh.header.signature',refresh_token:'rotated',expires_in:'3600'});}
  const path=new URL(url).pathname.split('/').slice(4).join('/');
  if(path==='identity/device'){issues++;return reply({workspaceId:'memory',token:current,device:{id:'pc'}},201);}
  if(path==='identity/device-renew'){assert.equal(opts.headers.Authorization,'Bearer fresh.header.signature');assert.equal(JSON.parse(opts.body).credential,current);renews++;current=token2;return reply({workspaceId:'memory',token:current,device:{id:'pc'}});}
  assert.equal(opts.headers.Authorization,'Bearer '+current);
  if(path==='me')return revoked?reply({error:'unauthorized'},401):reply({workspaceId:'memory',member,deviceId:'pc',deviceExpiresAt:Date.now()+(renews?600000:30000)});
  if(path==='session/revoke'){revoked=true;return reply({revoked:true});}
  throw Error(path);
 };
 const runtime=createAccountRuntime({config,location,storage:st,fetcher,permitted:()=>true,encrypted:()=>false});
 await runtime.signIn({email:'synthetic@example.invalid',password:'synthetic-password',deviceName:'Memory',rememberLogin:false});
 assert.equal((await runtime.request('me')).deviceId,'pc');
 assert.equal(issues,1);assert.equal(renews,1);assert.equal(refreshes,1);assert.equal(mem.size,0);
 assert.equal(await firebaseDeviceVault(config,'memory',{location}).load(),null);
 assert.deepEqual(await runtime.logout(),{revoked:true,forgotten:true});assert.equal(runtime.status(),null);
});

test('Rejected API bearer clears connected state without replay or sign-in; 503 preserves state',async()=>{
 const config={...cfg,workspace:'reject'},mem=new Map(),st={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)};
 let status=200,calls=0,issued=0,changes=0;
 const fetcher=async(url,opts)=>{
  if(url.startsWith('https://identitytoolkit.googleapis.com/'))return reply({localId:'owner-uid',idToken,refreshToken:'memory-refresh',expiresIn:'3600'});
  const path=new URL(url).pathname.split('/').slice(4).join('/');
  if(path==='identity/device'){issued++;return reply({workspaceId:'reject',token:token1,device:{id:'pc'}},201);}
  if(path==='me')return reply({workspaceId:'reject',member,deviceId:'pc',deviceExpiresAt:Date.now()+600000});
  if(path==='devices/revoke'){calls++;return reply({error:'unavailable'},status);}
  throw Error(path);
 };
 const runtime=createAccountRuntime({config,location,storage:st,fetcher,permitted:()=>true,encrypted:()=>false,notify:()=>changes++});
 await runtime.signIn({email:'synthetic@example.invalid',password:'synthetic-password',deviceName:'PC'});
 status=503;await assert.rejects(runtime.request('devices/revoke','POST',{deviceId:'peer'}),e=>e.status===503);assert.equal(runtime.status().deviceId,'pc');
 const link=await runtime.borrowFirebase(cfg.firebase.apiKey,'owner-uid');assert.equal(link.isActive(),true);
 status=401;await assert.rejects(runtime.request('devices/revoke','POST',{deviceId:'peer'}),e=>e.status===401);
 assert.equal(runtime.status(),null);assert.equal(link.isActive(),false);assert.equal(runtime.remembered(),false);assert.equal(issued,1);assert.equal(calls,2);assert.equal(changes,2);
 await assert.rejects(runtime.request('devices'));assert.equal(calls,2);
});

test('Revoke-all requires a server receipt, stops borrowed sessions and forgets this device only after success',async()=>{
 const config={...cfg,workspace:'all-devices'};
 let ack=null,calls=0;
 const fetcher=async(url,opts)=>{
  if(url.startsWith('https://identitytoolkit.googleapis.com/'))return reply({localId:'owner-uid',idToken,refreshToken:'test-refresh',expiresIn:'3600'});
  const path=new URL(url).pathname.split('/').slice(4).join('/');
  if(path==='identity/device')return reply({workspaceId:config.workspace,token:token1,device:{id:'pc'}},201);
  if(path==='me')return reply({workspaceId:config.workspace,member,deviceId:'pc',deviceExpiresAt:Date.now()+600000});
  if(path==='devices/revoke-all'){calls++;assert.equal(opts.method,'POST');assert.equal(opts.body,'{}');return ack?reply(ack):reply({error:'route'},404);}
  throw Error('Unexpected request '+path);
 };
 const runtime=createAccountRuntime({config,location,storage,fetcher,permitted:()=>true,encrypted:()=>false,locks:{request:async(_,fn)=>fn()}});
 await runtime.signIn({email:'synthetic@example.invalid',password:'synthetic-password',deviceName:'PC',rememberLogin:true});
 const linked=await runtime.borrowFirebase(cfg.firebase.apiKey,'owner-uid');
 await assert.rejects(runtime.logoutEverywhere(),e=>e.status===404);
 ack={revoked:true,revokedCount:0};
 await assert.rejects(runtime.logoutEverywhere(),/не подтвердил/);
 assert.equal(runtime.remembered(),true);assert.ok(linked.isActive());
 ack={revoked:true,revokedCount:2};
 assert.deepEqual(await runtime.logoutEverywhere(),{revokedCount:2,forgotten:true});
 assert.equal(runtime.status(),null);assert.equal(runtime.remembered(),false);assert.equal(linked.isActive(),false);
 assert.equal(await firebaseDeviceVault(config,config.workspace,{location}).load(),null);assert.equal(calls,3);
});

test('Synthetic remembered watch needs an unchanged local grant and never holds the account lock during the wait',async()=>{
 const config={...cfg,origin:'https://platform-ui.example.invalid',apiOrigin:'https://platform-api.example.invalid',workspace:'remembered-watch',tidV2Lab:true,tidWatchSynthetic:true,tidRestoreSynthetic:true,tidConflictSynthetic:true,tidGradeFenceSynthetic:true,tidGradePartialSynthetic:true,firebase:{...cfg.firebase,projectId:'teachapp-synthetic'}};
 const location=new URL(config.origin+config.appPath),markers=new Map();
 const storage={getItem:k=>markers.get(k)??null,setItem:(k,v)=>markers.set(k,v),removeItem:k=>markers.delete(k)};
 let row,held=0,watches=0;
 const entered=Promise.withResolvers(),release=Promise.withResolvers();
 const protectedStore=()=>({
  async load(){return row&&{...row};},
  async loadForWatch(){return row&&{...row};},
  async remember(_b,value){row={generation:'synthetic-generation',refreshToken:value};return row.generation;},
  async rotate(_b,generation,value){if(row?.generation!==generation)return false;row={generation,refreshToken:value};return true;}
 });
 const fetcher=async(url,opts)=>{
  if(url.startsWith('https://identitytoolkit.googleapis.com/'))return reply({localId:'owner-uid',idToken,refreshToken:'test-refresh',expiresIn:'3600'});
  const path=new URL(url).pathname.split('/').slice(4).join('/');
  if(path==='identity/device')return reply({workspaceId:config.workspace,token:token1,device:{id:'pc'}},201);
  assert.equal(opts.headers.Authorization,'Bearer '+token1);
  if(path==='me')return reply({workspaceId:config.workspace,member,deviceId:'pc',deviceExpiresAt:Date.now()+600000});
  if(path==='account-sync/v2/watch/3'){assert.equal(held,0);watches++;entered.resolve();await release.promise;return reply({revision:4});}
  throw Error('Unexpected request '+path);
 };
 const locks={async request(_name,fn){assert.equal(++held,1);try{return await fn();}finally{held--;} }};
 const runtime=createAccountRuntime({config,location,storage,fetcher,permitted:()=>true,encrypted:()=>true,protectedStore,locks});
 assert.equal(runtime.canCaptureSyntheticGradeConflicts(),true);
 assert.equal(runtime.canPartiallySyncSyntheticGrades(),true);
 assert.equal(createAccountRuntime({config,location,encrypted:()=>false,locks}).canCaptureSyntheticGradeConflicts(),false);
 const foreign={...config,origin:cfg.origin,apiOrigin:cfg.apiOrigin};
 assert.equal(createAccountRuntime({config:foreign,location:new URL(foreign.origin+foreign.appPath),encrypted:()=>true,locks}).canCaptureSyntheticGradeConflicts(),false);
 assert.equal(createAccountRuntime({config:foreign,location:new URL(foreign.origin+foreign.appPath),encrypted:()=>true,locks}).canPartiallySyncSyntheticGrades(),false);
 assert.equal(createAccountRuntime({config:{...config,tidGradeFenceSynthetic:false},location,encrypted:()=>true,locks}).canPartiallySyncSyntheticGrades(),false);
 await runtime.signIn({email:'synthetic@example.invalid',password:'synthetic-password',deviceName:'PC',rememberLogin:true});
 assert.equal(markers.size,0);
 const wait=runtime.waitForTidRevision(3),rejected=assert.rejects(wait,/Сохранённый вход изменился/);
 await entered.promise;
 try{
  assert.equal((await runtime.request('me')).deviceId,'pc');
  row=null; // Simulates a local removal while the response is outstanding.
 }finally{release.resolve();}
 await rejected;
 await assert.rejects(runtime.waitForTidRevision(3),/Сохранённый вход изменился/);
 assert.equal(watches,1);
 runtime.close();
});
