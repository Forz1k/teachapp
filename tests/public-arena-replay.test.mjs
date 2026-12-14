import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createPublicArenaReplay,publicArenaState} from '../js/public-arena-replay.js';

const court={version:1,left:'ours',ours:[7,-1,3,4,5,6],theirs:[1,2,3,4,5,6]};
const event={seq:2,set:2,kind:'ace',actor:'ours',winner:'ours',history:court,serve:'ours',
 before:{ours:5,theirs:7},after:{ours:6,theirs:7},clean:false,number:7,
 from:{side:'ours',zone:1},to:{side:'theirs',zone:2},author:{side:'ours',zone:1}};
const input={fresh:true,team:'Команда А',match:{
 id:'closed-fixture',status:'live',set:2,serve:'ours',score:event.after,
 court,courtMotion:{version:1,revision:8,transition:'rally',moments:[event]},
 opponent:'Команда Б',photo:'private',stats:[{side:'ours',number:7,points:4,attack:3,block:0,ace:1,
  capsule:'private',photoUrl:'https://private.invalid/a',name:'Private name'}],
}};
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

test('3D requires a fresh verified replay and never forwards identity or private fields',()=>{
 const state=publicArenaState(input);
 assert.equal(state.view.ours[1],-1);
 assert.equal(state.motion.moments[0].number,7);
 assert.deepEqual(state.stats,[{side:'ours',number:7,points:4,attack:3,block:0,ace:1}]);
 assert.doesNotMatch(JSON.stringify(state),/private|Photo/i);
 for(const variant of [
  {...input,fresh:false},{...input,timeoutActive:true},
  {...input,match:{...input.match,status:'finished'}},
  {...input,match:{...input.match,score:null}},
  {...input,match:{...input.match,courtMotion:null}},
  {...input,match:{...input.match,court:{...court,left:'unknown'}}},
  {...input,match:{...input.match,courtMotion:{...input.match.courtMotion,moments:[{...event,history:{...court,left:'unknown'}}]}}},
  {...input,match:{...input.match,courtMotion:{...input.match.courtMotion,moments:[{...event,exactBallPositions:[1,2,3]}]}}},
 ])assert.equal(publicArenaState(variant),null);
});

test('only explicit opening loads the assets, heartbeats reuse the engine and stale state closes it',async()=>{
 const {window}=new JSDOM('',{pretendToBeVisual:true});
 const doc=window.document,calls=[];
 const view=createPublicArenaReplay(doc,{load:async()=>{calls.push('load');return{mountArena(){
  calls.push('mount');return {update(state,advance){calls.push([state.id,advance]);},dispose(){calls.push('dispose');}};
 }};},style:async()=>{calls.push('style');}});
 doc.body.append(view.button,view.node);
 view.update(input);view.update({...input,match:{...input.match,heartbeat:1}});
 assert.equal(view.button.hidden,false);assert.equal(view.node.hidden,true);assert.deepEqual(calls,[]);
 view.button.click();await tick();
 assert.deepEqual(calls,['load','style','mount',['closed-fixture',false]]);
 assert.equal(view.button.getAttribute('aria-expanded'),'true');
 view.update({...input,match:{...input.match,heartbeat:2}});
 assert.equal(calls.length,4);
 view.update({...input,fresh:false});
 assert.equal(view.node.hidden,true);assert.equal(view.button.hidden,true);assert.equal(calls.at(-1),'dispose');
 view.update(input);assert.equal(view.button.hidden,false);assert.equal(view.node.hidden,true);
 window.close();
});

test('navigation while loading cannot resurrect a stale viewer; an unavailable renderer leaves 2D untouched',async()=>{
 const {window}=new JSDOM('',{pretendToBeVisual:true});
 const doc=window.document;
 let resolve,loads=0,mounts=0;
 const view=createPublicArenaReplay(doc,{load:()=>{loads++;return new Promise(r=>{resolve=r;});},style:async()=>{}});
 doc.body.append(Object.assign(doc.createElement('div'),{id:'live-2d'}),view.button,view.node);
 view.update(input);view.button.click();view.suspend();
 resolve({mountArena(){mounts++;throw Error('not called');}});await tick();
 assert.equal(mounts,0);assert.equal(view.node.hidden,true);
 view.update(input);view.button.click();
 resolve({mountArena(){mounts++;throw Error('WebGL unavailable');}});await tick();
 assert.equal(loads,2);assert.equal(mounts,1);
 assert.equal(view.button.getAttribute('aria-expanded'),'false');
 assert.match(view.node.textContent,/Схема 2D/);
 assert.equal(doc.querySelector('#live-2d').hidden,false);
 window.close();
});

test('automatic return restores 2D even without a single animation frame',async()=>{
 const {window}=new JSDOM('',{pretendToBeVisual:true});
 const doc=window.document,calls=[];
 let deadline,earlyReturn;
 const {setTimeout,clearTimeout}=window;
 window.setTimeout=(fn,ms)=>{assert.equal(ms,4900);deadline=fn;return 17;};
 window.clearTimeout=id=>{assert.equal(id,17);calls.push('clear');};
 const ground=doc.createElement('section');
 const view=createPublicArenaReplay(doc,{load:async()=>({mountArena(_node,_fail,goLive){
  earlyReturn=goLive;return {update(){},replayLatest(){calls.push('replay');},dispose(){calls.push('dispose');}};
 }}),style:async()=>{},onOpen:()=>{ground.hidden=true;},onClose:()=>{ground.hidden=false;}});
 doc.body.append(ground,view.button,view.node);
 view.update(input);view.button.click();await tick();
 assert.ok(ground.hidden);assert.equal(view.node.hidden,false);
 const obsoleteDeadline=deadline;
 deadline();assert.ok(view.node.hidden);assert.ok(!ground.hidden);
 assert.deepEqual(calls,['replay','clear','dispose']);
 view.button.click();await tick();
 obsoleteDeadline();assert.equal(view.node.hidden,false,'old replay cannot close the next one');
 earlyReturn();assert.ok(view.node.hidden);assert.equal(doc.activeElement,view.button);
 Object.assign(window,{setTimeout,clearTimeout});
 window.close();
});
