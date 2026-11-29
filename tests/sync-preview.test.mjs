import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {relayPreviewConfig,probeSyncPreview} from '../tools/prepare-sync-preview.mjs';
import {syncPreviewOrigin} from '../tools/iphone-preview.mjs';
import {iphonePreviewOrigin} from '../server/platform-config.mjs';
import {createPersonalCode,personalCredentials} from '../js/personal-sync.js';
test('Sync preview uses separate Worker and fresh scoped credentials; empty authenticated reads only',async()=>{
 const template=JSON.parse(readFileSync('wrangler.jsonc','utf8')),config=relayPreviewConfig(process.cwd(),'1'.repeat(32),template);
 assert.equal(config.name,'teachapp-sync-id-preview');assert.equal(config.vars.TEACHAPP_SYNC_ORIGIN,iphonePreviewOrigin);assert.notEqual(config.name,template.name);assert.ok(!config.vars.TEACHAPP_SYNC_TOKEN_HASHES);
 assert.throws(()=>relayPreviewConfig(process.cwd(),'1'.repeat(32),{...template,name:'unexpected'}));
 const code=createPersonalCode(syncPreviewOrigin),tokens=Object.fromEntries(await Promise.all(['school','coach'].map(async a=>[a,(await personalCredentials(code,a)).token])));
 let calls=0,revision=0;
 const fetcher=async(url,opts)=>{
  calls++;const u=new URL(url);assert.equal(u.origin,syncPreviewOrigin);assert.ok(['GET','OPTIONS'].includes(opts.method||'GET'));assert.equal(opts.body,undefined);
  if(u.pathname==='/healthz')return Response.json({status:'ready'});
  const origin=opts.headers.Origin,allowed=origin===iphonePreviewOrigin,headers=allowed?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Authorization, Content-Type'}:{};
  if(opts.method==='OPTIONS')return new Response(null,{status:allowed?204:403,headers});
  if(!opts.headers.Authorization)return Response.json({error:'unauthorized'},{status:401,headers});
  assert.equal(opts.headers.Authorization,'Bearer '+tokens[u.pathname.split('/').at(-1)]);
  return Response.json({revision,envelope:null},{headers});
 };
 assert.equal(await probeSyncPreview(code,{fetcher}),true);assert.equal(calls,11);
 revision=1;await assert.rejects(probeSyncPreview(code,{fetcher}),/existing data/);
 await assert.rejects(probeSyncPreview(createPersonalCode('https://teachapp-sync-beta.forzik.workers.dev'),{fetcher}),/Wrong relay endpoint/);
});
