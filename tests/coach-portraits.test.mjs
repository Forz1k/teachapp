import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {inspectPortrait,portraitSourceRect,makeCoachPortrait,coachPortraitRepository,portraitWidths,stripCanvasWebpMetadata} from '../js/coach-portraits.js';
const webp=(w,h)=>Uint8Array.of(...Buffer.from('RIFF'),18,0,0,0,...Buffer.from('WEBPVP8L'),5,0,0,0,47,...Buffer.from(Uint32Array.of((w-1)|((h-1)<<14)).buffer),0);
const png=(w,h)=>{const a=Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,13,...Buffer.from('IHDR'),...Array(17).fill(0),0,0,0,0,...Buffer.from('IEND'),0,0,0,0);new DataView(a.buffer).setUint32(16,w);new DataView(a.buffer).setUint32(20,h);return a;};
test('headers, image budget, metadata and crop boundaries',()=>{
 assert.deepEqual(inspectPortrait(webp(180,240)),{type:'image/webp',width:180,height:240});
 assert.deepEqual(inspectPortrait(png(200,150)),{type:'image/png',width:200,height:150});
 assert.throws(()=>inspectPortrait(png(5000,5000)),/Размер/);
 assert.throws(()=>inspectPortrait(webp(200,150).slice(0,-1)),/JPEG/);
 const contaminated=Uint8Array.from([...webp(180,240),...Buffer.from('EXIF'),0,0,0,0]);contaminated[4]+=8;
 assert.throws(()=>inspectPortrait(contaminated,{encoded:true}),/JPEG/);
 assert.deepEqual(stripCanvasWebpMetadata(contaminated),webp(180,240));
 assert.deepEqual(portraitSourceRect(200,100,{x:100,y:50,zoom:200}),{x:160,y:25,width:40,height:50});
 assert.throws(()=>portraitSourceRect(200,100,{x:-1}),/кадрирование/);
});
test('four derivative sizes; mismatched MIME or failed encoding rejected and bitmap released',async()=>{
 const input=new Blob([webp(120,160)],{type:'image/webp'});let closed=0,painted=0;
 const decode=async (b,w)=>{assert.equal(b.type,'image/webp');assert.equal(w.imageOrientation,'from-image');return {width:160,height:120,close(){closed++;}};};
 const canvas=()=>({getContext(){return {fillRect(){},drawImage(){painted++;}};},toBlob(done){done(new Blob([webp(this.width,this.height)],{type:'image/webp'}));}});
 const result=await makeCoachPortrait(input,{decode,canvas});
 assert.deepEqual(result.variants.map(x=>[x.width,x.height]),[[96,120],[256,320],[512,640],[1024,1280]]);
 assert.equal(closed,1);assert.equal(painted,4);
 await assert.rejects(makeCoachPortrait(new Blob([webp(120,160)],{type:'image/jpeg'}),{decode,canvas}),/JPEG/);
 await assert.rejects(makeCoachPortrait(input,{decode,canvas:()=>({...canvas(),toBlob(done){done(new Blob([png(120,160)],{type:'image/png'}));}})}),/WebP/);
 assert.equal(closed,2);
});
test('private screen gate blocks all storage when not explicitly enabled',async()=>{
 const repo=coachPortraitRepository({indexedDB:{open(){assert.fail('never open');}}});
 await assert.rejects(repo.read({id:'team',archived:false},{id:'player',teamId:'team',archived:false}),/недоступно/);
});
test('private portraits replace atomically and delete without persisting originals',async()=>{
 const idb=new IDBFactory(),repo=coachPortraitRepository({indexedDB:idb,permitted:()=>true});
 const team={id:'synthetic-team',archived:false},player={id:'synthetic-player',teamId:team.id,archived:false};
 const variant=(width)=>({width,height:width*5/4,blob:new Blob([webp(width,width*5/4)],{type:'image/webp'})});
 const synthetic={crop:{x:50,y:50,zoom:110},variants:portraitWidths.map(variant),file:'source should never persist'};
 assert.equal(await repo.read(team,player),undefined);
 await repo.replace(team,player,synthetic);
 const saved=await repo.read(team,player);
 assert.equal(saved.visibility,'private');assert.equal(saved.file,undefined);
 assert.ok(saved.variants.every(x=>x.blob.type==='image/webp'));
 await assert.rejects(repo.replace(team,player,{...synthetic,variants:[...synthetic.variants.slice(0,3),variant(512)]}));
 assert.equal((await repo.read(team,player)).crop.zoom,110);
 await repo.remove(team,player);
 assert.equal(await repo.read(team,player),undefined);
});

test('store uses binary buffers instead of Blob records while it still reads previous private portraits',async()=>{
 const idb=new IDBFactory(),repo=coachPortraitRepository({indexedDB:idb,permitted:()=>true});
 const team={id:'synthetic-team',archived:false},player={id:'synthetic-adult',teamId:team.id,archived:false};
 const crop={x:50,y:50,zoom:110},variants=portraitWidths.map(width=>({width,height:width*5/4,blob:new Blob([webp(width,width*5/4)],{type:'image/webp'})}));
 await repo.replace(team,player,{crop,variants});
 const db=await new Promise((ok,fail)=>{const r=idb.open('teachapp-coach-portraits',1);r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
 const key=JSON.stringify([team.id,player.id]);
 const raw=await new Promise(ok=>{const r=db.transaction('portraits').objectStore('portraits').get(key);r.onsuccess=()=>ok(r.result);});
 assert.equal(raw.visibility,'private');
 assert.ok(raw.variants.every(x=>x.bytes instanceof ArrayBuffer&&!('blob' in x)));
 assert.ok((await repo.read(team,player)).variants.every(x=>x.blob.type==='image/webp'&&!('bytes' in x)));
 await new Promise(ok=>{const tx=db.transaction('portraits','readwrite');tx.objectStore('portraits').put({schema:1,visibility:'private',crop,variants},key);tx.oncomplete=ok;});
 assert.ok((await repo.read(team,player)).variants.every(x=>x.blob.type==='image/webp'));
 db.close();
});
