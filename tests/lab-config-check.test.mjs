import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateLabConfigs} from '../tools/lab-config-check.mjs';
const actual=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const changed=(file,fn)=>path=>{const raw=actual(path);if(path!==file)return raw;const v=JSON.parse(raw);fn(v);return JSON.stringify(v);};
test('Checked-in LAB configs have independent names, local bindings and no public routes',()=>{
 assert.equal(validateLabConfigs(actual).length,10);
});
test('LAB config check refuses routes, preview, env, credentials and cross-worker binding even if disabled elsewhere',()=>{
 for(const fn of [c=>c.routes=[],c=>c.workers_dev=true,c=>c.preview_urls=true,c=>c.env={production:{}},c=>c.vars={SECRET:'synthetic'},c=>c.name='teachapp-sync-beta',c=>c.durable_objects.bindings[0].script_name='teachapp-sync-beta',c=>c.durable_objects.bindings[0].class_name='SyncSnapshot',c=>c.observability.enabled=true]){
  assert.throws(()=>validateLabConfigs(changed('wrangler.platform-dev.jsonc',fn)),/wrangler.platform-dev/);
 }
 assert.throws(()=>validateLabConfigs(changed('firebase.json',c=>c.emulators.database.host='0.0.0.0')),/firebase.json/);
 assert.throws(()=>validateLabConfigs(changed('firebase.json',c=>c.hosting={})),/firebase.json/);
 assert.throws(()=>validateLabConfigs(changed('wrangler.jsonc',c=>c.name='teachapp-delta-synthetic')),/wrangler.delta-dev/);
});

test('HTTPS Delta candidate config cannot silently expose public routes',()=>{assert.throws(()=>validateLabConfigs(changed('wrangler.delta-candidate.jsonc',c=>c.workers_dev=true)),/wrangler.delta-candidate/);});

test('HTTPS Platform candidate config remains route-free and forbids external binding substitutions',()=>{for(const fn of [c=>c.routes=[],c=>c.vars={TEACHAPP_PLATFORM_STAGE:'candidate'},c=>c.preview_urls=true,c=>c.ratelimits[0].simple.limit=100000,c=>c.durable_objects.bindings[1].script_name='production'])assert.throws(()=>validateLabConfigs(changed('wrangler.platform-candidate.jsonc',fn)),/wrangler.platform-candidate/);});

test('Only exact nodejs_compat allowed on Platform LAB; no additional flags or other worker changes',()=>{
 for(const file of ['wrangler.platform-dev.jsonc','wrangler.platform-candidate.jsonc'])for(const fn of [c=>delete c.compatibility_flags,c=>c.compatibility_flags=[],c=>c.compatibility_flags=['nodejs_compat','unsafe_module'],c=>c.compatibility_flags=['nodejs_compat_v2'],c=>c.compatibility_flags='nodejs_compat'])assert.throws(()=>validateLabConfigs(changed(file,fn)),/compatibility|unexpected configuration/);
 assert.throws(()=>validateLabConfigs(changed('wrangler.delta-dev.jsonc',c=>c.compatibility_flags=['nodejs_compat'])),/wrangler.delta-dev/);
});

test('TeachAI model candidate is isolated and off by default',()=>{
 for(const fn of [c=>c.routes=[],c=>c.workers_dev=true,c=>c.preview_urls=true,c=>c.vars.TEACH_AI_MODE='candidate',c=>c.vars.TEACH_AI_TOKEN_HASH='x',c=>c.ai.binding='PRODUCTION',c=>c.ratelimits[0].simple.limit=10000,c=>c.observability.enabled=true,c=>delete c.durable_objects,c=>c.durable_objects.bindings[0].script_name='production',c=>c.migrations[0].new_sqlite_classes=['Other']])assert.throws(()=>validateLabConfigs(changed('wrangler.teach-ai-candidate.jsonc',fn)),/wrangler.teach-ai-candidate/);
});

test('Fan polling candidate must remain isolated and disabled',()=>{for(const fn of [c=>c.routes=[],c=>c.vars.FAN_POLL_MODE='candidate',c=>c.vars.FAN_POLL_OWNER_HASH='secret',c=>c.durable_objects.bindings[0].script_name='production',c=>c.workers_dev=true,c=>c.ratelimits[0].simple.limit=10000])assert.throws(()=>validateLabConfigs(changed('wrangler.fan-poll-candidate.jsonc',fn)),/wrangler.fan-poll-candidate/);});

test('Fan notification candidate must remain isolated and disabled',()=>{for(const fn of [c=>c.routes=[],c=>c.vars.FAN_NOTIFY_MODE='candidate',c=>c.vars.FAN_NOTIFY_OWNER_HASH='secret',c=>c.durable_objects.bindings[0].script_name='production',c=>c.workers_dev=true,c=>c.ratelimits[0].simple.limit=10000])assert.throws(()=>validateLabConfigs(changed('wrangler.fan-notify-candidate.jsonc',fn)),/wrangler.fan-notify-candidate/);});

test('Audience candidate is SQLite only, unopened and separate from prediction',()=>{for(const fn of [c=>c.routes=[],c=>c.vars.AUDIENCE_MODE='live',c=>c.vars.AUDIENCE_SOURCE_URL='https://invalid.example',c=>c.durable_objects.bindings[0].script_name='production',c=>c.workers_dev=true,c=>c.ratelimits[0].namespace_id='80000906'])assert.throws(()=>validateLabConfigs(changed('wrangler.fan-audience-candidate.jsonc',fn)),/wrangler.fan-audience-candidate/);});
