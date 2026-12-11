import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {buildMatchRecap,buildMatchStory,storyFrameAt,storyStudioModel,storyPackage} from '../js/match-story.js';
import {legacyRegulation} from '../js/match-rules.js';

const at='2026-12-01T10:00:00Z',opponent='Гости',team='Наши';
const manual={id:'match-1',teamId:'test-team',opponent,date:'2026-12-01',sets:[{ours:25,theirs:20},{ours:25,theirs:23}],stats:{secretId:{points:20}},roster:['secretId']};
const ourPlayers=Array.from({length:6},(_,i)=>({id:'secret-'+i,name:'Имя '+i,number:i+1}));
const ids=ourPlayers.map(p=>p.id);
const detail={mode:'dual',teamName:team,opponent,competition:'',venue:'',startedAt:at,ourPlayers,awayPlayers:[],roster:ids,lineup:ids,awayLineup:[],libero:null,bestOf:1,target:3,decider:3,
 regulation:legacyRegulation,firstServe:'ours',scheme:'5-1',events:[
  {type:'rally',side:'ours',kind:'ace',player:ids[0],at},
  {type:'rally',side:'theirs',kind:'point',at},
  {type:'rally',side:'ours',kind:'kill',at},
  {type:'rally',side:'ours',kind:'block',at},
 ]};
test('manual results render exact set totals and a contiguous 60 seconds without inventing match events',()=>{
 const story=buildMatchStory(manual,team);
 assert.equal(story.duration,60);assert.equal(story.frames[0].score,'2:0');
 assert.equal(story.frames.find(f=>f.kind==='stats').score,'50:43');
 assert.equal(story.frames.some(f=>f.kind==='moment'),false);
 assert.equal(story.frames[0].from,0);assert.equal(story.frames.at(-1).until,60);
 for(let i=1;i<story.frames.length;i++){assert.equal(story.frames[i-1].until,story.frames[i].from);assert.equal(storyFrameAt(story,story.frames[i].from),i);}
 assert.equal(storyFrameAt(story,60),story.frames.length-1);
 assert.doesNotMatch(JSON.stringify(story),/secretId|match-1|test-team/);
 assert.equal(buildMatchStory({...manual,teamId:'test-rehearsal'},team),null);
 assert.equal(buildMatchStory({...manual,sets:[{ours:2,theirs:2}]},team),null);
});
test('replays a recorded scoring moment, rejects inconclusive or conflicting details, and excludes identifiers',()=>{
 const match={...manual,sets:[{ours:3,theirs:1}],detail},story=buildMatchStory(match,team);
 assert.deepEqual(story.frames.filter(x=>x.kind==='moment').map(({title,score})=>[title,score]),[['Блок · 1-я партия','3:1']]);
 assert.doesNotMatch(JSON.stringify(story),/secret-|Имя /);
 assert.equal(buildMatchStory({...match,sets:manual.sets},team),null);
 assert.equal(buildMatchStory({...match,detail:{...detail,events:detail.events.slice(0,-1)}},team),null);
});
test('a recap contains recorded scores and only verified team-level highlights',()=>{
 const recap=buildMatchRecap(manual,team);
 assert.equal(recap.date,manual.date);
 assert.match(recap.body,/Наши — Гости: 2:0 по партиям[\s\S]*25:20[\s\S]*25:23[\s\S]*50:43/);
 assert.doesNotMatch(recap.body,/розыгрыш|secretId/);
 const completed={...manual,sets:[{ours:3,theirs:1}],detail};
 const verified=buildMatchRecap(completed,team);
 assert.match(verified.body,/Блок · 1-я партия · Наши · счёт после розыгрыша: 3:1\./);
 assert.doesNotMatch(verified.body,/secret|Имя |№/);
 assert.equal(buildMatchRecap({...completed,sets:manual.sets},team),null);
 assert.equal(buildMatchRecap({...manual,teamId:'test-rehearsal'},team),null);
});
test('exports every frame in the chosen Studio format plus a timing note, with cancellation',async()=>{
 const story=buildMatchStory(manual,team),dims=[];
 assert.throws(()=>storyStudioModel(story,0,'square'),/формат/);
 const ctx={measureText:s=>({width:s.length*10}),fillRect(){},fillText(){}};
 const canvas={getContext:()=>ctx,toBlob(cb){dims.push([this.width,this.height]);cb(new Blob(['mock-png']));}};
 for(const [format,dimension] of [['portrait',[1080,1350]],['story',[1080,1920]],['wide',[1920,1080]]]){
  dims.length=0;const archive=await storyPackage(canvas,story,format);
  assert.equal(archive.type,'application/zip');assert.deepEqual(dims,story.frames.map(()=>dimension));
  const filenameText=new TextDecoder().decode(await archive.arrayBuffer());
  assert.match(filenameText,/story-01.png/);assert.match(filenameText,/story-timing.txt/);assert.match(filenameText,/60 с/);
  assert.equal(canvas.height,1);
 }
 await assert.rejects(storyPackage(canvas,story,'story',{cancelled:()=>true}),/отменён/);
});
test('a coach can open, navigate and leave a saved match Story from Media Center without network or publication',async()=>{
 const dom=new JSDOM('<!doctype html><body><main id="app"></main></body>',{url:'http://localhost/',pretendToBeVisual:true});
 const w=dom.window;
 const install=(k,value)=>Object.defineProperty(globalThis,k,{value,writable:true,configurable:true});
 for(const k of ['window','document','navigator','Element','HTMLElement','Node','localStorage'])install(k,k==='window'?w:w[k]);
 install('requestAnimationFrame',w.requestAnimationFrame.bind(w));w.matchMedia=()=>({matches:true});
 const privateFetch=globalThis.fetch;
 install('fetch',()=>{throw Error('Network forbidden in local story');});
 try{
  const {saveTeam,saveMatch}=await import('../js/coach.js'),{openMediaCenter}=await import('../js/screens/public-media.js'),W=await import('../js/workbench.js');
  const savedTeam=await saveTeam({name:team});
  await saveMatch({...manual,id:undefined,teamId:savedTeam.id,roster:[],stats:{},competition:''});
  await openMediaCenter(savedTeam,()=>{});
  const all=()=>[...document.querySelectorAll('button')];
  const click=name=>{const node=all().find(x=>x.textContent===name);assert.ok(node,name);node.click();};
  click('Материалы завершённых матчей');
  for(let n=0;n<20&&!all().some(x=>x.textContent==='Открыть историю матча');n++)await new Promise(r=>setTimeout(r,20));
  click('Открыть историю матча');
  let view=document.querySelector('[data-match-story]');assert.ok(view);
  assert.match(view.textContent,/Кадр 1 из 4/);
  click('Следующий кадр');assert.match(view.textContent,/2-я: 25:23/);
  click('Воспроизвести');assert.match(view.textContent,/Пауза/);
  click('Назад к материалам');assert.equal(document.querySelector('[data-match-story]'),null);
  assert.ok(all().some(x=>x.textContent==='Открыть историю матча'));
  click('Редактировать черновик обзора');
  const editor=document.querySelector('[aria-label="Текст новости"]');assert.match(editor.value,/2:0 по партиям/);
  editor.value+='\nПроверенная редактором версия.';
  click('Сохранить локально');
  for(let n=0;n<40&&!all().some(x=>x.textContent==='Предпросмотр и публикация');n++)await new Promise(r=>setTimeout(r,20));
  const drafts=await W.listWork('publicNewsDraft');assert.equal(drafts.length,1);
  assert.match(drafts[0].body,/Проверенная редактором версия\./);
  assert.equal(all().find(x=>x.textContent==='Предпросмотр и публикация')?.disabled,true);
 }finally{install('fetch',privateFetch);w.close();}
});
