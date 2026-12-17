/* Synthetic local Chromium profile; no working data or network traffic. */
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const root=resolve(process.argv[2]??process.cwd());
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path==='/'){res.setHeader('content-type','text/html');return res.end('<!doctype html><title>Synthetic fixture</title>');}
  assert.match(path,/^\/js\/[a-z0-9/_-]+\.js$/);
  const dest=resolve(root,'.'+path);assert.ok(dest.startsWith(root+'/js/'));
  const body=await readFile(dest);res.writeHead(200,{'content-type':'text/javascript','Cache-Control':'no-store'});res.end(body);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined,args:['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 const context=await browser.newContext({serviceWorkers:'block'});await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const page=await context.newPage();await page.goto(origin);
 const result=await page.evaluate(async()=>{
  const D=await import('/js/db.js'),E=await import('/js/encrypted-storage.js'),M=await import('/js/model.js');
  const {projectTidData}=await import('/js/tid-sync.js'),{tidDataDigest}=await import('/js/tid-v2-delta.js');
  const data=Object.fromEntries(Object.keys(D.SCHEMA).map(n=>[n,[]]));
  data.meta=[M.defaultSettings()];
  for(let c=0;c<9;c++){
   const classId='class-'+c;data.classes.push({id:classId,name:'Synthetic '+c,gradeLevel:7});
   for(let p=0;p<29;p++)data.students.push({id:'student-'+c+'-'+p,classId,fullName:'Synthetic '+c+' '+p,number:p+1,normGroup:'girls'});
   for(let l=0;l<20;l++){
    const id='lesson-'+c+'-'+l,date=M.addDays('2026-09-01',l);
    data.lessons.push({id,classId,date,slot:1,time:'09:00',topicId:null,note:'',activityIds:[]});
    for(let p=0;p<29;p++)data.marks.push({id:'mark-'+c+'-'+p+'-'+l,studentId:'student-'+c+'-'+p,lessonId:id,value:String(2+(c+l+p)%4)});
   }
  }
  await D.replaceAll(data);
  const passwords={school:'qa-synthetic-school',coach:'qa-synthetic-coach',workspace:'qa-synthetic-owner'},backupPassword='qa-independent-recovery';
  const file=await E.prepareNativeEncryptionCopy({backupPassword});
  await E.activateNativeEncryption({passwords,backupPassword,file,confirmed:true});
  const v=await E.openEncryptedStorage({passwords}),binding='synthetic-binding';
  const view=projectTidData(data),digest=await tidDataDigest(view),key='b'.repeat(64),source={kind:'new',binding:'a'.repeat(64),revision:1,digest};
  await v.syncTransaction('meta','readwrite',s=>s.meta.put({id:'sync-checkpoint-tid-v2',phase:'active',binding:key,generation:1,source,checkpoint:{binding:key,revision:8,data:view,digest},pending:null}));
  const gen=await v.writeLogin(binding,null,'synthetic-slot');
  if(!gen)throw Error('Missing fixture');
  const saved=SubtleCrypto.prototype.decrypt;
  let decrypts=0;
  SubtleCrypto.prototype.decrypt=function(...args){decrypts++;return saved.apply(this,args);};
  async function time(name,fn){
   await fn();const samples=[],calls=[];
   for(let i=0;i<15;i++){
    const before=performance.now(),beforeCalls=decrypts;
    await fn();samples.push(performance.now()-before);calls.push(decrypts-beforeCalls);
   }
   samples.sort((a,b)=>a-b);
   return {name,p50:+samples[7].toFixed(2),p95:+samples[14].toFixed(2),decryptMin:Math.min(...calls),decryptMax:Math.max(...calls)};
  }
  try{
   const readCheckpoint=()=>v.transaction('meta','readonly',s=>s.meta.get('sync-checkpoint-tid-v2'));
   const reads=[await time('regular grant',()=>v.loadLogin(binding)), await time('regular checkpoint',readCheckpoint)];
   if(v.readTidWatchState){
    const same=await v.readTidWatchState(binding);
    if(same.revision!==8||same.login?.generation!==gen)throw Error('Incorrect narrow hint');
    reads.push(await time('narrow watch state',()=>v.readTidWatchState(binding)));
   }
   return {classes:data.classes.length,pupils:data.students.length,lessons:data.lessons.length,marks:data.marks.length,reads};
  }finally{SubtleCrypto.prototype.decrypt=saved;v.close();}
 });
 assert.equal(result.pupils,261);assert.equal(result.marks,5220);
 if(result.reads[2]){
  assert.ok(result.reads[0].decryptMin>5000);
  assert.ok(result.reads[2].decryptMax<=12,'The revision hint must not reopen school records');
 }
 console.log('SYNTHETIC WATCH PROFILE',JSON.stringify(result));
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
