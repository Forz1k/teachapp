import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {inspectPortrait,portraitSourceRect,makeCoachPortrait,coachPortraitRepository,portraitWidths,stripCanvasWebpMetadata} from '../js/coach-portraits.js';
const webp=(w,h)=>Uint8Array.of(...Buffer.from('RIFF'),18,0,0,0,...Buffer.from('WEBPVP8L'),5,0,0,0,47,...Buffer.from(Uint32Array.of((w-1)|((h-1)<<14)).buffer),0);
const png=(w,h)=>{const a=Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,13,...Buffer.from('IHDR'),...Array(17).fill(0),0,0,0,0,...Buffer.from('IEND'),0,0,0,0);new DataView(a.buffer).setUint32(16,w);new DataView(a.buffer).setUint32(20,h);return a;};
import {portraitDerivatives} from '../tools/portrait-derivative-fixtures.mjs';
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

test('independent frames use source coordinates and persist only the cropped derivatives',async()=>{
 const {normalizePortraitFrames,localPortraitFrame}=await import('../js/coach-portraits.js');
 const moves=[],input=new Blob([png(400,500)],{type:'image/png'});
 const crops=normalizePortraitFrames({profile:{x:50,y:42,zoom:110},chip:{x:50,y:15,zoom:100},action:{x:35,y:70,zoom:100},award:{x:70,y:20,zoom:140}});
 const decode=async()=>({width:400,height:500,close(){}});
 const canvas=()=>({getContext(){return {drawImage(_image,x,y,w,h,_a,_b,dw,dh){moves.push([x,y,w,h,dw,dh]);}};},toBlob(done){done(new Blob([webp(this.width,this.height)],{type:'image/webp'}));}});
 const result=await makeCoachPortrait(input,{frameCrops:crops,decode,canvas});
 assert.deepEqual(result.crop,crops.profile);
 assert.deepEqual(Object.values(result.frames).map(x=>[x.width,x.height]),[[320,200],[512,320],[1024,1280]]);
 assert.equal(moves.find(row=>row[4]===320)[1],37.5);
 assert.equal(moves.find(row=>row[4]===512&&row[5]===320)[1],175);
 assert.notEqual(moves[3][0],moves.at(-1)[0],'award framing does not reuse the profile framing');
 const repo=coachPortraitRepository({indexedDB:new IDBFactory(),permitted:()=>true});
 const team={id:'synthetic',archived:false},player={id:'adult',teamId:team.id,archived:false};
 await repo.replace(team,player,result);
 const record=await repo.read(team,player);
 assert.deepEqual(record.frameCrops,crops);
 assert.equal(localPortraitFrame(record,'chip').width,320);
 assert.equal(localPortraitFrame(record,'profile').height,640);
 assert.equal(localPortraitFrame(record,'action').height,320);
 assert.equal(localPortraitFrame(record,'award').height,1280);
 assert.equal(record.frames.profile,undefined);
 assert.ok(Object.values(record.frames).every(frame=>frame.blob.type==='image/webp'&&!('bytes' in frame)));
 await assert.rejects(repo.replace(team,player,{...result,frames:{...result.frames,action:result.frames.chip}}),/JPEG/);
 assert.equal((await repo.read(team,player)).frameCrops.action.y,70);
});


test('closed portrait recovery reopens real WebP derivatives exactly, never restores consent or replaces a newer portrait',async()=>{
 const {coachPortraitRecoveryLab}=await import('../tools/coach-portrait-recovery-lab.mjs');
 const {decryptBackup,encryptBackup}=await import('../js/privacy.js');
 const {normalizePortraitFrames,portraitFrames}=await import('../js/coach-portraits.js');
 const sourceIdb=new IDBFactory(),targetIdb=new IDBFactory(),active=()=>true;
 const team={id:'synthetic-team',archived:false},player={id:'synthetic-player',teamId:team.id,archived:false},password='synthetic independent password';
 const src=coachPortraitRepository({indexedDB:sourceIdb,permitted:active}),dst=coachPortraitRepository({indexedDB:targetIdb,permitted:active});
 const fixtures=portraitDerivatives.map(v=>new Blob([Buffer.from(v,'base64')],{type:'image/webp'}));
 const crop=normalizePortraitFrames({profile:{x:52,y:37,zoom:110},chip:{x:20,y:60,zoom:130},action:{x:30,y:20,zoom:140},award:{x:70,y:73,zoom:150}});
 const packed={crop:crop.profile,frameCrops:crop,variants:portraitWidths.map((width,i)=>({width,height:width*5/4,blob:fixtures[i]})),
  frames:Object.fromEntries(['chip','action','award'].map((k,i)=>[k,{width:portraitFrames[k].width,height:portraitFrames[k].height,blob:fixtures[i+4]}])),
  consent:{allowed:true},sourceFile:'private source omitted'};
 await src.replace(team,player,packed);
 let permitted=true;
 const copy=coachPortraitRecoveryLab({indexedDB:sourceIdb,permitted:active}),recover=coachPortraitRecoveryLab({indexedDB:targetIdb,permitted:()=>permitted});
 const file=await copy.export({team,player,password});
 assert.doesNotMatch(file,/synthetic-team|consent|sourceFile|frameCrops/);
 const plain=await decryptBackup(JSON.parse(file),password);
 assert.deepEqual(Object.keys(plain.portrait).sort(),['crop','frameCrops','frames','variants']);
 assert.deepEqual(Object.keys(plain).sort(),['app','ids','portrait','version']);
 const restore={team,player,password,file,confirmed:true};
 await assert.rejects(recover.restore({...restore,confirmed:false}));
 await assert.rejects(recover.restore({...restore,password:'different password'}));
 await assert.rejects(recover.restore({...restore,player:{...player,id:'another-player'}}));
 await assert.rejects(recover.restore({...restore,file:'x'.repeat(10*1024*1024+1)}));
 const corrupt=structuredClone(plain);corrupt.portrait.frames.action=corrupt.portrait.frames.chip;
 await assert.rejects(recover.restore({...restore,file:JSON.stringify(await encryptBackup(corrupt,password))}),/чужая копия/);
 const extra=structuredClone(plain);extra.consent={allowed:true};
 await assert.rejects(recover.restore({...restore,file:JSON.stringify(await encryptBackup(extra,password))}),/чужая копия/);
 assert.equal(await dst.read(team,player),undefined);
 const attempts=await Promise.allSettled([recover.restore(restore),recover.restore(restore)]);
 assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(attempts.find(x=>x.status==='rejected').reason.name,'ConstraintError');
 const fresh=await dst.read(team,player);
 assert.equal(fresh.visibility,'private');assert.equal(fresh.consent,undefined);
 assert.deepEqual(fresh.frameCrops,crop);
 const resulting=[...fresh.variants,...Object.values(fresh.frames)];
 for(const [i,v] of resulting.entries())assert.deepEqual(new Uint8Array(await v.blob.arrayBuffer()),new Uint8Array(await fixtures[i].arrayBuffer()));
 await dst.replace(team,player,{...packed,crop:{...crop.profile,x:60},frameCrops:{...crop,profile:{...crop.profile,x:60}}});
 await assert.rejects(recover.restore(restore),{name:'ConstraintError'});
 assert.equal((await dst.read(team,player)).crop.x,60);
 permitted=false;await assert.rejects(recover.restore(restore),/закрыт/);
});

test('protected local portrait persists only authenticated ciphertext and enforces revision and scope',async()=>{
 const {coachProtectedPortraitLab}=await import('../tools/coach-protected-portrait-lab.mjs');
 const indexedDB=new IDBFactory(),permitted=()=>active;let active=true;
 const slot=crypto.randomUUID(),context={slot,owner:'synthetic-owner',team:'synthetic-team',player:'synthetic-player',password:'synthetic vault passphrase'};
 const portrait={crop:{x:40,y:25,zoom:120},variants:portraitWidths.map((width,i)=>({width,height:width*5/4,blob:new Blob([Buffer.from(portraitDerivatives[i],'base64')],{type:'image/webp'})})),
   consent:true,publicGrant:'keep out of storage'};
 const lab=()=>coachProtectedPortraitLab({indexedDB,permitted});
 assert.equal(await lab().load(context),null);
 const initial=await lab().save({...context,expectedGeneration:null,portrait});assert.ok(initial);
 const db=await new Promise((ok,fail)=>{const rq=indexedDB.open('teachapp-portrait-at-rest-lab');rq.onsuccess=()=>ok(rq.result);rq.onerror=()=>fail(rq.error);});
 try{
  const read=()=>new Promise((ok,fail)=>{const rq=db.transaction('encrypted').objectStore('encrypted').get(slot);rq.onsuccess=()=>ok(rq.result);rq.onerror=()=>fail(rq.error);});
  const first=await read();
  assert.deepEqual(Object.keys(first),['sealed']);
  assert.ok(!/synthetic-(owner|player|team)|keep out of storage|frameCrops/.test(first.sealed));
  assert.equal((await indexedDB.databases()).length,1);
  const reopened=await lab().load(context);assert.equal(reopened.generation,initial);
  assert.deepEqual(reopened.portrait.crop,portrait.crop);assert.equal(reopened.portrait.consent,undefined);
  for(const [i,record] of reopened.portrait.variants.entries())assert.deepEqual(Buffer.from(await record.blob.arrayBuffer()),Buffer.from(portraitDerivatives[i],'base64'));
  for(const input of [{...context,owner:'other-owner'},{...context,player:'other-player'},{...context,password:'another password'}]){
   await assert.rejects(lab().load(input));await assert.rejects(lab().save({...input,expectedGeneration:initial,portrait}));
  }
  assert.deepEqual(await read(),first);
  const otherSlot=crypto.randomUUID();
  await new Promise((ok,fail)=>{const tx=db.transaction('encrypted','readwrite');tx.objectStore('encrypted').add(first,otherSlot);tx.oncomplete=ok;tx.onabort=()=>fail(tx.error);});
  await assert.rejects(lab().load({...context,slot:otherSlot}),/другому защищённому профилю/);
  const updates=await Promise.all([56,63].map(x=>lab().save({...context,expectedGeneration:initial,portrait:{...portrait,crop:{...portrait.crop,x}}})));
  assert.equal(updates.filter(Boolean).length,1);
  const second=await lab().load(context);
  assert.equal(second.generation,updates.find(Boolean));assert.ok([56,63].includes(second.portrait.crop.x));
  assert.equal(await lab().remove({...context,expectedGeneration:initial}),false);
  active=false;await assert.rejects(lab().load(context),/закрыто/);active=true;
  assert.equal(await lab().remove({...context,expectedGeneration:second.generation}),true);
  assert.equal(await lab().load(context),null);
 }finally{db.close();}
});

test('private portrait backup restores across independent encrypted profiles without transferring consent or local keys',async()=>{
 const {coachProtectedPortraitLab}=await import('../tools/coach-protected-portrait-lab.mjs');
 const {decryptBackup}=await import('../js/privacy.js');
 const {normalizePortraitFrames,portraitFrames}=await import('../js/coach-portraits.js');
 const sourceIdb=new IDBFactory(),targetIdb=new IDBFactory(),fresh=()=>new IDBFactory();
 const root={owner:'synthetic-owner',team:'synthetic-team',player:'synthetic-person',backupPassword:'synthetic third independent password'};
 const source={...root,slot:crypto.randomUUID(),password:'synthetic source password'};
 const target={...root,slot:crypto.randomUUID(),password:'synthetic target password'};
 const sourceRepo=coachProtectedPortraitLab({indexedDB:sourceIdb,permitted:()=>true});
 const authored=normalizePortraitFrames({profile:{x:52,y:20,zoom:110},chip:{x:20,y:60,zoom:130},action:{x:30,y:20,zoom:140},award:{x:70,y:73,zoom:150}});
 const blob=i=>new Blob([Buffer.from(portraitDerivatives[i],'base64')],{type:'image/webp'});
 const variants=portraitWidths.map((width,i)=>({width,height:width*5/4,blob:blob(i)}));
 const frames=Object.fromEntries(['chip','action','award'].map((k,i)=>[k,{width:portraitFrames[k].width,height:portraitFrames[k].height,blob:blob(i+4)}]));
 const portrait={crop:authored.profile,frameCrops:authored,variants,frames,consent:true};
 const saved=await sourceRepo.save({...source,expectedGeneration:null,portrait});assert.ok(saved);
 await assert.rejects(sourceRepo.exportBackup({...source,backupPassword:source.password,expectedGeneration:saved}),/независимый пароль/);
 const file=await sourceRepo.exportBackup({...source,expectedGeneration:saved});assert.ok(file);
 const plaintext=await decryptBackup(JSON.parse(file),source.backupPassword);
 assert.deepEqual(Object.keys(plaintext).sort(),['app','context','portrait','sourceGeneration','version']);
 assert.doesNotMatch(JSON.stringify(plaintext),/synthetic (source|target) password|consent/);
 assert.equal(plaintext.sourceGeneration,saved);
 assert.equal(await sourceRepo.exportBackup({...source,expectedGeneration:crypto.randomUUID()}),null);
 const permitted=()=>true;
 const expectedScope={owner:root.owner,team:root.team,player:root.player,sourceGeneration:saved};
 const noAuthority=coachProtectedPortraitLab({indexedDB:targetIdb,permitted});
 const attempt={...target,confirmed:true,file};
 await assert.rejects(noAuthority.restoreBackup(attempt),/не разрешено/);
 let calls=0;
 const revokedWhileWriting=coachProtectedPortraitLab({indexedDB:targetIdb,permitted,canRestore:scope=>{assert.deepEqual(scope,expectedScope);return ++calls<4;}});
 await assert.rejects(revokedWhileWriting.restoreBackup(attempt),/не разрешено/);
 assert.equal(await noAuthority.load(target),null);
 const dest=coachProtectedPortraitLab({indexedDB:targetIdb,permitted,canRestore:scope=>{assert.deepEqual(scope,expectedScope);return true;}});
 await assert.rejects(dest.restoreBackup({...attempt,confirmed:false}));
 for(const different of [{owner:'other-owner'},{team:'other-team'},{player:'other-person'}]){
  await assert.rejects(dest.restoreBackup({...attempt,...different}),/другому защищённому профилю/);
 }
 const races=await Promise.all([dest.restoreBackup(attempt),dest.restoreBackup(attempt)]);
 assert.equal(races.filter(Boolean).length,1);const restored=races.find(Boolean);
 assert.notEqual(restored,saved);
 const actual=await dest.load(target);
 assert.equal(actual.generation,restored);assert.deepEqual(actual.portrait.frameCrops,authored);
 for(const [i,row] of [...actual.portrait.variants,...Object.values(actual.portrait.frames)].entries())assert.deepEqual(Buffer.from(await row.blob.arrayBuffer()),Buffer.from(portraitDerivatives[i],'base64'));
 await assert.rejects(dest.load({...target,password:source.password}));
 assert.equal(await dest.restoreBackup(attempt),null,'Restore never overwrites an existing slot');
 assert.equal((await dest.load(target)).generation,restored);
 assert.equal((await sourceRepo.load(source)).generation,saved);
 // Permission for a different file generation isn't permission for the old backup.
 const later=coachProtectedPortraitLab({indexedDB:fresh(),permitted,canRestore:scope=>scope.sourceGeneration===crypto.randomUUID()});
 await assert.rejects(later.restoreBackup(attempt),/не разрешено/);
});
