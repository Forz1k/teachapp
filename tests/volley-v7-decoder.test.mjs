import test from 'node:test';
import assert from 'node:assert/strict';
import {Engine} from '../js/volley26-fx-v7/engine.js';

test('a slow rally does not disable full playback for a subsequent final or MVP',()=>{
 let now=0,available=true;const frames=[],resizes=[],requests=[];
 const engine=new Engine({mode:'Standard',clock:()=>now,raf:()=>1,caf:()=>{},
  renderer:{capped:true,prepare:(e,m)=>requests.push([e.type,m]),hasPlate:()=>available,resize:m=>resizes.push(m),draw:f=>frames.push([f.event.type,f.mode]),clear(){},dispose(){}}});
 engine.connect({matchId:'m'});
 const show=(type,more={})=>engine.start({events:[{id:type,matchId:'m',type,players:[],...more}]});
 show('streak',{streak:3});
 for(let i=0;i<8;i++){now+=180;engine.tick(now);}
 assert.equal(engine.active.mode,'Lite');
 assert.equal(engine.mode,'Standard');
 engine.finish();
 available=false;
 show('matchWin');
 assert.equal(frames.at(-1)[0],'streak','waiting does not draw an unready final');
 available=true;now+=200;engine.tick(now);
 assert.deepEqual(frames.at(-1),['matchWin','Standard']);
 for(let i=0;i<10;i++){now+=180;engine.tick(now);}
 assert.equal(engine.active.slowCadence,true);
 assert.deepEqual(frames.at(-1),['matchWin','Standard']);
 engine.finish();
 show('mvp',{players:[{number:8}]});
 assert.deepEqual(frames.at(-1),['mvp','Standard']);
 assert.deepEqual(requests.map(a=>a[1]),['Standard','Standard','Standard']);
 assert.deepEqual(resizes,['Standard','Lite','Standard','Standard']);
 engine.dispose();
});
