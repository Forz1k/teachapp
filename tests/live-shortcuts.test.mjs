import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultLiveShortcuts, readLiveShortcuts, liveShortcutAction, liveShortcutLabel} from '../js/live-shortcuts.js';
const config=readLiveShortcuts({enabled:true,bindings:{...defaultLiveShortcuts}});
const order=['ours','theirs'];
test('Physical score keys follow the displayed court sides, including after a side switch',()=>{
 assert.deepEqual(liveShortcutAction({code:'KeyA',key:'ф'},config,{order}),{action:'point',side:'ours'});
 assert.deepEqual(liveShortcutAction({code:'KeyA',key:'ф'},config,{order:[...order].reverse()}),{action:'point',side:'theirs'});
 assert.deepEqual(liveShortcutAction({code:'KeyL'},config,{order:[...order].reverse()}),{action:'point',side:'ours'});
 assert.equal(liveShortcutAction({code:'KeyL'},config,{order:['ours','ours']}),null);
 assert.deepEqual(liveShortcutAction({code:'KeyT'},config,{order}),{action:'timeout'});
 assert.deepEqual(liveShortcutAction({code:'KeyZ'},config,{order}),{action:'undo'});
 assert.deepEqual(liveShortcutAction({code:'KeyH'},config,{order}),{action:'history'});
});
test('Rejects accidental capture, key repeat, modifiers, IME, forms, and ambiguous bindings',()=>{
 const e={code:'KeyA'};
 for(const patch of [{repeat:true},{isComposing:true},{altKey:true},{metaKey:true},{ctrlKey:true},{shiftKey:true},{defaultPrevented:true},
  {target:{isContentEditable:true}},{target:{closest:()=>({})}}])assert.equal(liveShortcutAction({...e,...patch},config,{order}),null);
 assert.equal(liveShortcutAction(e,config,{order,blocked:true}),null);
 assert.equal(liveShortcutAction(e,readLiveShortcuts(null),{order}),null);
 assert.equal(readLiveShortcuts({enabled:true,bindings:{...defaultLiveShortcuts,right:'KeyA'}}).enabled,false);
 assert.equal(readLiveShortcuts({enabled:true,bindings:{...defaultLiveShortcuts,right:'Tab'}}).enabled,false);
 assert.equal(liveShortcutLabel('Digit8'),'8');
});
