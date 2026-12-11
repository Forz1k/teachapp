import test from 'node:test';
import assert from 'node:assert/strict';
import {forecast,scenarios} from '../tools/candidates/yandex-portal-cost.mjs';

test('pilot, regular and stress forecast use exact request totals and free allowance',()=>{
 const a=forecast(scenarios.pilot),b=forecast(scenarios.regular),c=forecast(scenarios.stress);
 assert.equal(a.requests,20500);assert.equal(a.total,0);
 assert.equal(b.polls,216000);assert.equal(b.requests,226000);
 assert.equal(b.ydbRU,912000);assert.equal(b.total.toFixed(2),'17.93');
 assert.equal(c.requests,2180000);assert.equal(c.ydbRU,8736000);
 assert.equal(c.total.toFixed(2),'1032.78');assert.ok(c.egressGiB<9);
});
test('supports consumed allowances and catches invalid intervals',()=>{
 const none={gateway:0,functions:0,memoryHour:0,ydb:0};
 assert.equal(forecast(scenarios.regular,{free:none}).total.toFixed(2),'89.43');
 assert.equal(forecast(scenarios.stress,{free:none}).total.toFixed(2),'1155.42');
 assert.throws(()=>forecast({...scenarios.pilot,pollSeconds:0}),/Некорректные/);
 assert.throws(()=>forecast(scenarios.pilot,{free:{...none,ydb:1000001}}),/Некорректные/);
});
