import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createReplayCoordinator} from '../tools/broadcast-lab/replay-coordinator.mjs';
function scenarios(createReplayCoordinator, test, assert) {
  function fixture() {
    let media = null, current = true;
    const c = createReplayCoordinator({buffer:{select:()=>media},isCurrent:()=>current,timeoutMs:1000});
    c.reset('lease-1');
    const req = {session:'lease-1',matchId:'m',eventIndex:1,eventKey:'ace-1',start:1000,end:9000};
    return {c,req,media:v=>{media=v;},current:v=>{current=v;}};
  }
  test('waits for post-roll and complete coverage, emits once',()=>{
    const f=fixture();assert(f.c.submit(f.req,8000));f.media({clips:[1]});assert(f.c.poll(8999).status==='waiting');f.media(null);assert(f.c.poll(9000).status==='waiting');f.media({clips:[1]});assert(f.c.poll(9100).status==='ready');assert(f.c.poll(9101).status==='idle');assert(!f.c.submit(f.req,9102));
  });
  test('expires incomplete coverage at deadline',()=>{
    const f=fixture();assert(f.c.submit(f.req,8000));assert(f.c.poll(10000).reason==='expired');assert(f.c.poll(10001).status==='idle');
  });
  test('correction or lease loss invalidates pending and ready requests',()=>{
    const f=fixture();assert(f.c.submit(f.req,8000));f.current(false);assert(f.c.poll(8100).reason==='invalidated');assert(!f.c.canPresent(f.req));
    f.current(true);const next={...f.req,eventIndex:2};assert(f.c.submit(next,8200));f.media({clips:[1]});const ready=f.c.poll(9000);assert(f.c.canPresent(ready.request));f.current(false);assert(!f.c.canPresent(ready.request));f.current(true);assert(!f.c.canPresent(ready.request));
  });
  test('newer event supersedes pending, old events cannot return',()=>{
    const f=fixture();assert(f.c.submit(f.req,8000));const next={...f.req,eventIndex:2};assert(f.c.submit(next,8100));assert(!f.c.submit(f.req,8200));assert(!f.c.canPresent(f.req));f.media({clips:[1]});assert(f.c.poll(9000).request.eventIndex===2);
  });
  test('only emitted request can be presented; cancellation is irreversible',()=>{
    const f=fixture();assert(f.c.submit(f.req,8000));assert(!f.c.canPresent(f.req));f.media({clips:[1]});const ready=f.c.poll(9000);assert(!f.c.canPresent({...ready.request}));assert(f.c.canPresent(ready.request));f.c.cancel();assert(!f.c.canPresent(ready.request));
  });
  test('session switch clears queued media and rejects previous lease',()=>{
    const f=fixture();assert(f.c.submit(f.req,8000));f.c.reset('lease-2');assert(f.c.poll(8100).status==='idle');assert(!f.c.submit(f.req,8200));assert(!f.c.canPresent(f.req));assert(f.c.submit({...f.req,session:'lease-2'},8300));
  });
  test('invalid input and cancellation do not replay pending history',()=>{
    const f=fixture();assert(!f.c.submit({...f.req,start:-1},8000));assert(!f.c.submit({...f.req,eventKey:''},8001));assert(f.c.submit(f.req,8002));f.c.cancel();assert(f.c.poll(8003).status==='idle');assert(!f.c.submit(f.req,8004));let rejected=false;try{f.c.poll(7000);}catch{rejected=true;}assert(rejected);
  });
}
scenarios(createReplayCoordinator,test,assert);
