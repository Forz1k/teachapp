import test from 'node:test';
import assert from 'node:assert/strict';
import {budgetLimits,reserveModelCall,TeachAiBudget} from '../server/teach-ai-budget.mjs';
function storage(){const rows=new Map();return {rows,kv:{get:k=>rows.get(k),put:(k,v)=>rows.set(k,structuredClone(v))},transactionSync:fn=>fn()};}
test('Global budget uses a persistent bounded counter; UTC day and month renew independently',()=>{
 const s=storage(),date=d=>new Date(d+'T12:00:00Z');
 for(let day=1;day<=10;day++){const d=date('2026-12-'+String(day).padStart(2,'0'));for(let i=0;i<budgetLimits.day;i++)assert.equal(reserveModelCall(s,d),true);assert.equal(reserveModelCall(s,d),false);}
 assert.equal(reserveModelCall(s,date('2026-12-11')),false);
 assert.equal(reserveModelCall(s,date('2027-01-01')),true);
 assert.deepEqual(s.rows.get('budget'),{day:'2027-01-01',month:'2027-01',dayCount:1,monthCount:1});
 assert.throws(()=>reserveModelCall(s,date('2026-12-31')));
 assert.equal(s.rows.size,1);
});
test('Budget storage errors fail closed and internal route is POST-only',async()=>{
 const s=storage(),d=new TeachAiBudget({storage:s});
 assert.equal((await d.fetch(new Request('https://internal.invalid/reserve'))).status,404);
 assert.equal((await d.fetch(new Request('https://internal.invalid/reserve',{method:'POST'}))).status,204);
 s.rows.set('budget',{day:'broken'});assert.equal((await d.fetch(new Request('https://internal.invalid/reserve',{method:'POST'}))).status,503);
});
