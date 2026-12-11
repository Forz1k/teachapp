/* Fail closed for checked-in synthetic configuration, not a cloud audit.
 * Configs intentionally use the strict JSON subset of JSONC. */
import {readFileSync} from 'node:fs';
const lab=Object.freeze({
 'wrangler.delta-candidate.jsonc':['teachapp-delta-v3-candidate','server/delta-worker.mjs','DELTA_LEDGERS','DeltaLedger'],
 'wrangler.delta-dev.jsonc':['teachapp-delta-synthetic','server/delta-worker.mjs','DELTA_LEDGERS','DeltaLedger'],
 'wrangler.platform-dev.jsonc':['teachapp-platform-synthetic','server/platform-worker.mjs','WORKSPACES','PlatformWorkspace'],
 'wrangler.platform-candidate.jsonc':['teachapp-platform-https-candidate','server/platform-worker.mjs','WORKSPACES','PlatformWorkspace'],
 'wrangler.migration-source-dev.jsonc':['teachapp-migration-source-synthetic','server/cloudflare-relay.mjs','SNAPSHOTS','SyncSnapshot']
});
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
const assert=(ok,file,reason)=>{if(!ok)throw Error(file+': '+reason);};
export function validateLabConfigs(read=path=>readFileSync(path,'utf8')){
 const readConfig=file=>{try{return JSON.parse(read(file));}catch{throw Error(file+': strict JSON required');}};
 const production=readConfig('wrangler.jsonc'),names=new Set([production.name]),results=[];
 assert(typeof production.name==='string'&&production.name.length>0,'wrangler.jsonc','missing worker name');
 for(const [file,[name,main,binding,className]] of Object.entries(lab)){
  const c=readConfig(file),platform=file.startsWith('wrangler.platform-'),candidate=file==='wrangler.platform-candidate.jsonc';
  assert(exact(c,['name','main','compatibility_date',...(platform?['compatibility_flags']:[]),'workers_dev','preview_urls','observability','durable_objects','migrations',...(candidate?['ratelimits']:[])]),file,'unexpected configuration fields (routes, env, vars and external bindings forbidden)');
  assert(c.name===name&&!names.has(c.name)&&c.main===main,file,'unexpected worker identity or entrypoint');
  assert(typeof c.compatibility_date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(c.compatibility_date),file,'invalid compatibility date');
  if(platform)assert(Array.isArray(c.compatibility_flags)&&c.compatibility_flags.length===1&&c.compatibility_flags[0]==='nodejs_compat',file,'exact Node compatibility flag required');
  assert(c.workers_dev===false&&c.preview_urls===false,file,'public or preview endpoint enabled');
  assert(exact(c.observability,['enabled'])&&c.observability.enabled===false,file,'observability must stay disabled');
  const b=c.durable_objects?.bindings;
  assert(exact(c.durable_objects,['bindings'])&&Array.isArray(b)&&b.length===(platform?2:1)&&exact(b[0],['name','class_name'])&&b[0].name===binding&&b[0].class_name===className&&(!platform||exact(b[1],['name','class_name'])&&b[1].name==='INGRESS'&&b[1].class_name==='PlatformIngress'),file,'unexpected Durable Object binding');
  const m=c.migrations;
  const migrations=platform?(candidate?[{tag:'v1',new_sqlite_classes:[className,'PlatformIngress']}]:[{tag:'v1',new_sqlite_classes:[className]},{tag:'v2',new_sqlite_classes:['PlatformIngress']}]):[{tag:'v1',new_sqlite_classes:[className]}];
  assert(Array.isArray(m)&&m.length===migrations.length&&m.every((x,i)=>exact(x,['tag','new_sqlite_classes'])&&x.tag===migrations[i].tag&&Array.isArray(x.new_sqlite_classes)&&x.new_sqlite_classes.join('|')===migrations[i].new_sqlite_classes.join('|')),file,'unexpected migration; review required');
  if(candidate){const a=c.ratelimits;assert(Array.isArray(a)&&a.length===1&&exact(a[0],['name','namespace_id','simple'])&&a[0].name==='EDGE_LIMIT'&&a[0].namespace_id==='80000601'&&exact(a[0].simple,['limit','period'])&&a[0].simple.limit===120&&a[0].simple.period===60,file,'unexpected edge binding');}
  names.add(c.name);results.push(file);
 }
 const aiFile='wrangler.teach-ai-candidate.jsonc',ai=readConfig(aiFile);
 assert(exact(ai,['name','main','compatibility_date','workers_dev','preview_urls','observability','vars','ai','ratelimits','durable_objects','migrations']),aiFile,'unexpected AI configuration fields');
 assert(ai.name==='teachapp-ai-review-candidate'&&!names.has(ai.name)&&ai.main==='server/teach-ai-model.mjs',aiFile,'unexpected AI identity');
 assert(typeof ai.compatibility_date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(ai.compatibility_date)&&ai.workers_dev===false&&ai.preview_urls===false&&exact(ai.observability,['enabled'])&&ai.observability.enabled===false,aiFile,'public or observable AI candidate');
 assert(exact(ai.vars,['TEACH_AI_MODE'])&&ai.vars.TEACH_AI_MODE==='off'&&exact(ai.ai,['binding'])&&ai.ai.binding==='AI',aiFile,'AI must stay off');
 const limits=ai.ratelimits;assert(Array.isArray(limits)&&limits.length===1&&exact(limits[0],['name','namespace_id','simple'])&&limits[0].name==='RATE_LIMIT'&&limits[0].namespace_id==='80000903'&&exact(limits[0].simple,['limit','period'])&&limits[0].simple.limit===5&&limits[0].simple.period===60,aiFile,'unexpected AI rate limit');
 const budget=ai.durable_objects?.bindings,migration=ai.migrations;
 assert(exact(ai.durable_objects,['bindings'])&&Array.isArray(budget)&&budget.length===1&&exact(budget[0],['name','class_name'])&&budget[0].name==='AI_BUDGET'&&budget[0].class_name==='TeachAiBudget',aiFile,'unexpected AI budget binding');
 assert(Array.isArray(migration)&&migration.length===1&&exact(migration[0],['tag','new_sqlite_classes'])&&migration[0].tag==='v1'&&Array.isArray(migration[0].new_sqlite_classes)&&migration[0].new_sqlite_classes.join('|')==='TeachAiBudget',aiFile,'unexpected AI budget migration');
 results.push(aiFile);
 const fanFile='wrangler.fan-poll-candidate.jsonc',fan=readConfig(fanFile);
 assert(exact(fan,['name','main','compatibility_date','workers_dev','preview_urls','observability','vars','durable_objects','migrations','ratelimits'])&&fan.name==='teachapp-fan-poll-candidate'&&!names.has(fan.name)&&fan.name!==ai.name&&fan.main==='server/fan-poll.mjs'&&/^\d{4}-\d{2}-\d{2}$/.test(fan.compatibility_date)&&fan.workers_dev===false&&fan.preview_urls===false&&exact(fan.observability,['enabled'])&&fan.observability.enabled===false&&exact(fan.vars,['FAN_POLL_MODE'])&&fan.vars.FAN_POLL_MODE==='off',fanFile,'unexpected or exposed polling candidate');
 const fb=fan.durable_objects?.bindings,fm=fan.migrations,fl=fan.ratelimits;
 assert(exact(fan.durable_objects,['bindings'])&&Array.isArray(fb)&&fb.length===1&&exact(fb[0],['name','class_name'])&&fb[0].name==='POLLS'&&fb[0].class_name==='FanPolls'&&Array.isArray(fm)&&fm.length===1&&exact(fm[0],['tag','new_sqlite_classes'])&&fm[0].tag==='v1'&&Array.isArray(fm[0].new_sqlite_classes)&&fm[0].new_sqlite_classes.join('|')==='FanPolls',fanFile,'unexpected polling storage');
 assert(Array.isArray(fl)&&fl.length===1&&exact(fl[0],['name','namespace_id','simple'])&&fl[0].name==='EDGE_LIMIT'&&fl[0].namespace_id==='80000904'&&exact(fl[0].simple,['limit','period'])&&fl[0].simple.limit===120&&fl[0].simple.period===60,fanFile,'unexpected polling limit');results.push(fanFile);
 const noticeFile='wrangler.fan-notify-candidate.jsonc',notice=readConfig(noticeFile);
 assert(exact(notice,['name','main','compatibility_date','workers_dev','preview_urls','observability','vars','durable_objects','migrations','ratelimits'])&&notice.name==='teachapp-fan-notify-candidate'&&!names.has(notice.name)&&notice.name!==ai.name&&notice.name!==fan.name&&notice.main==='server/fan-notify.mjs'&&/^\d{4}-\d{2}-\d{2}$/.test(notice.compatibility_date)&&notice.workers_dev===false&&notice.preview_urls===false&&exact(notice.observability,['enabled'])&&notice.observability.enabled===false&&exact(notice.vars,['FAN_NOTIFY_MODE'])&&notice.vars.FAN_NOTIFY_MODE==='off',noticeFile,'unexpected or exposed notification candidate');
 const nb=notice.durable_objects?.bindings,nm=notice.migrations,nl=notice.ratelimits;
 assert(exact(notice.durable_objects,['bindings'])&&Array.isArray(nb)&&nb.length===1&&exact(nb[0],['name','class_name'])&&nb[0].name==='NOTICES'&&nb[0].class_name==='FanNotices'&&Array.isArray(nm)&&nm.length===1&&exact(nm[0],['tag','new_sqlite_classes'])&&nm[0].tag==='v1'&&Array.isArray(nm[0].new_sqlite_classes)&&nm[0].new_sqlite_classes.join('|')==='FanNotices',noticeFile,'unexpected notification storage');
 assert(Array.isArray(nl)&&nl.length===1&&exact(nl[0],['name','namespace_id','simple'])&&nl[0].name==='EDGE_LIMIT'&&nl[0].namespace_id==='80000905'&&exact(nl[0].simple,['limit','period'])&&nl[0].simple.limit===60&&nl[0].simple.period===60,noticeFile,'unexpected notification limit');results.push(noticeFile);
 const audienceFile='wrangler.fan-audience-candidate.jsonc',audience=readConfig(audienceFile);
 assert(exact(audience,['name','main','compatibility_date','workers_dev','preview_urls','observability','vars','durable_objects','migrations','ratelimits'])&&audience.name==='teachapp-fan-audience-candidate'&&!names.has(audience.name)&&audience.main==='server/fan-audience.mjs'&&/^\d{4}-\d{2}-\d{2}$/.test(audience.compatibility_date)&&audience.workers_dev===false&&audience.preview_urls===false&&exact(audience.observability,['enabled'])&&audience.observability.enabled===false&&exact(audience.vars,['AUDIENCE_MODE'])&&audience.vars.AUDIENCE_MODE==='off',audienceFile,'unexpected or exposed audience candidate');
 const ab=audience.durable_objects?.bindings,am=audience.migrations,al=audience.ratelimits;
 assert(exact(audience.durable_objects,['bindings'])&&Array.isArray(ab)&&ab.length===1&&exact(ab[0],['name','class_name'])&&ab[0].name==='AUDIENCE'&&ab[0].class_name==='FanAudience'&&Array.isArray(am)&&am.length===1&&exact(am[0],['tag','new_sqlite_classes'])&&am[0].tag==='v1'&&Array.isArray(am[0].new_sqlite_classes)&&am[0].new_sqlite_classes.join('|')==='FanAudience',audienceFile,'unexpected audience storage');
 assert(Array.isArray(al)&&al.length===1&&exact(al[0],['name','namespace_id','simple'])&&al[0].name==='EDGE_LIMIT'&&al[0].namespace_id==='80000907'&&exact(al[0].simple,['limit','period'])&&al[0].simple.limit===40&&al[0].simple.period===60,audienceFile,'unexpected audience limit');
 results.push(audienceFile);
 const file='firebase.json',c=readConfig(file);
 assert(exact(c,['database','emulators'])&&exact(c.database,['rules'])&&c.database.rules==='firebase-portal.rules.json',file,'unexpected service or rules path');
 assert(exact(c.emulators,['database','auth','ui']),file,'unexpected emulator');
 for(const [kind,port] of [['database',9000],['auth',9099]]){
  const e=c.emulators[kind];
  assert(exact(e,['host','port'])&&e.host==='127.0.0.1'&&e.port===port,file,'emulator must use loopback and expected port');
 }
 assert(exact(c.emulators.ui,['enabled'])&&c.emulators.ui.enabled===false,file,'emulator UI must stay disabled');
 return [...results,file];
}
