import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSignalState} from '../tools/broadcast-lab/signal-state.mjs';
function registerTests(factory,test,assert){
 const id='a'.repeat(32),offer=JSON.stringify({type:'offer',sdp:'v=0'}),answer=JSON.stringify({type:'answer',sdp:'v=0'});
 const req=(role,action,body={},now=100)=>({role,action,body,now});
 test('separate roles and one offer and answer per session',()=>{
 const s=factory();assert(s.apply(req('viewer','offer',{id,signal:offer})).status===403);assert(s.apply(req('camera','offer',{id,signal:offer})).status===201);assert(s.apply(req('camera','offer',{id,signal:offer})).status===409);assert(s.apply(req('viewer','read')).data.offer===offer);assert(s.apply(req('camera','read')).data.offer===undefined);assert(s.apply(req('camera','answer',{id,signal:answer})).status===403);assert(s.apply(req('viewer','answer',{id,signal:answer})).status===200);assert(s.apply(req('viewer','answer',{id,signal:answer})).status===409);assert(s.apply(req('camera','read')).data.answer===answer);assert(s.apply(req('viewer','read')).data.answer===undefined);
 });
 test('expiry and close invalidate pending sessions',()=>{
 const s=factory({ttlMs:1000});s.apply(req('camera','offer',{id,signal:offer}));assert(s.apply(req('viewer','close',{id})).status===409);assert(s.apply(req('viewer','read',{},1100)).data.state==='idle');assert(s.apply(req('viewer','answer',{id,signal:answer},1100)).status===409);assert(s.apply(req('camera','offer',{id,signal:offer},1200)).status===201);assert(s.apply(req('camera','close',{id},1201)).status===200);assert(s.apply(req('viewer','read',{},1202)).data.state==='idle');
 });
 test('reject malformed signaling and mismatched session',()=>{
 const s=factory();assert(s.apply(req('camera','offer',{id:'x',signal:offer})).status===400);assert(s.apply(req('camera','offer',{id,signal:answer})).status===400);s.apply(req('camera','offer',{id,signal:offer}));assert(s.apply(req('viewer','answer',{id:'b'.repeat(32),signal:answer})).status===409);
 });
 test('scorer can commit only synthetic CAS events and cannot see media signals',()=>{
 const s=factory();s.apply(req('camera','offer',{id,signal:offer}));assert(s.apply(req('scorer','read')).data.offer===undefined);assert(s.apply(req('scorer','read')).data.answer===undefined);
 assert(s.apply(req('viewer','event',{id,revision:0,kind:'ace'})).status===403);
 assert(s.apply(req('camera','event',{id,revision:0,kind:'ace'})).status===403);
 const e=s.apply(req('scorer','event',{id,revision:0,kind:'ace'},200));assert(e.status===200);assert(e.data.score.ours===1);
 assert(s.apply(req('scorer','event',{id,revision:0,kind:'block'},201)).status===409);
 const c=s.apply(req('camera','read',{},202)).data;assert(c.events.length===1&&c.events[0].kind==='ace'&&c.serverNow===202);
 assert(s.apply(req('viewer','read')).data.events===undefined);assert(s.apply(req('scorer','read')).data.events===undefined);
 assert(s.apply(req('scorer','event',{id,revision:1,kind:'undo'},203)).data.score.ours===0);
 assert(s.apply(req('camera','read',{},204)).data.events.length===0);
 });
 test('explicit long private soak lease permits 120 minutes and expires by 150',()=>{
 const s=factory({ttlMs:9000000});assert(s.apply(req('camera','offer',{id,signal:offer})).status===201);
 assert(s.apply(req('camera','read',{},7200100)).data.state==='open');
 assert(s.apply(req('camera','read',{},9000100)).data.state==='idle');
 });
}
registerTests(createSignalState,test,assert);
