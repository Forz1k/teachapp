import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const code=readFileSync(new URL('../fan-notify-candidate/push-sw.js',import.meta.url),'utf8');

test('Candidate service worker drops unselected, malformed, expired and revoked signals',async()=>{
 const listeners=new Map(),storage=new Map(),alerts=[],opened=[];
 let now=Date.now();
 const scope='https://preview.example.invalid/fan-notify-candidate/',page=scope+'index.html';
 const self={registration:{scope,showNotification:async(...a)=>alerts.push(a),getNotifications:async()=>[]},clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)},addEventListener:(k,v)=>listeners.set(k,v)};
 const cache={match:async k=>storage.get(k)?.clone(),put:async(k,v)=>storage.set(k,v),delete:async k=>storage.delete(k)};
 runInNewContext(code,{self,caches:{open:async()=>cache},URL,Response,Date:{now:()=>now}});
 const dispatch=async(kind,event)=>{let task;listeners.get(kind)({...event,waitUntil:x=>task=x});await task;};
 const message=async(action,kinds=[],source=page)=>{let value;await dispatch('message',{source:{type:'window',url:source},data:{action,kinds,expiresAt:now+1000},ports:[{postMessage:x=>value=x}]});return value;};
 const push=(kind,extra={})=>dispatch('push',{data:{text:()=>JSON.stringify({kind,version:1,...extra})}});
 assert.equal((await message('status')).enabled,false);
 assert.equal(await message('set',['set'],scope+'other.html'),undefined);
 assert.equal((await message('set',['set'])).enabled,true);
 await push('fan-result');await push('fan-set',{name:'forbidden'});assert.equal(alerts.length,0);
 await push('fan-set');assert.equal(alerts.length,1);assert.equal(alerts[0][1].tag,'teachapp-fan-set');
 await dispatch('notificationclick',{notification:{tag:'teachapp-fan-set',close(){}}});assert.deepEqual(opened,[page]);
 now+=2000;await push('fan-set');assert.equal(alerts.length,1);
 await message('set',['set']);await message('disable');await push('fan-set');assert.equal(alerts.length,1);
});
