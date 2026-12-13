const pw=require(process.env.ARENA_PLAYWRIGHT||'playwright-core'),assert=require('node:assert/strict');
const fixture=`<!doctype html><meta charset=utf-8><link rel=stylesheet href=css/public-match-court.css>
<style>body{background:#100910;font:16px system-ui;margin:0;color:white}*{box-sizing:border-box}button{font:inherit}</style>
<script type=module>
import {createLiveCourt} from './js/public-match-court.js';
const c=createLiveCourt(document);document.body.append(c.node);
const court={version:1,left:'ours',ours:[1,2,3,4,5,6],theirs:[7,8,9,10,11,12]};
const m={seq:1,set:1,kind:'kill',actor:'ours',winner:'ours',serve:'ours',author:{side:'ours',zone:4},number:4,from:{side:'ours',zone:4},to:{side:'theirs',zone:5},history:court,before:{ours:0,theirs:0},after:{ours:1,theirs:0},clean:true};
const match={id:'a',court,status:'live',opponent:'Волна',serve:'ours',set:1,score:m.after,setsWon:m.before,courtMotion:{version:1,revision:1,moments:[m],transition:'rally'}};
const input={match,team:'Гимназия №26',fresh:true};
c.update(input);
await c.node.querySelector('.live-court-controls button').onclick();
const s=document.querySelector('input');if(s){s.value=768;s.oninput()}
window.demo={c,input,m,match,s};
</script><body></body>`;
(async()=>{
 const b=await pw.webkit.launch();
 try{
 const p=await b.newPage({viewport:{width:375,height:844}});
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 const url='http://127.0.0.1:8765/arena-test.html?arena=3d';
 await p.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:fixture}));
 await p.goto(url);
 await p.waitForFunction(()=>window.demo?.s);
 const result=await p.evaluate(async()=>{
  const {c,input,m,match,s}=demo;
  const mode=document.querySelector('.live-court-controls button');
  const label=()=>document.querySelector('.arena-info')?.innerText;
  const canvas=()=>document.querySelector('canvas');
  const checks=[];
  c.update(input);checks.push(s.value==='768');
  const score={ours:2,theirs:0};
  c.update({...input,match:{...match,score,courtMotion:{version:1,revision:2,transition:'rally',
   moments:[m,{...m,seq:2,before:m.after,after:score}]}}});
  checks.push(s.value==='768'&&label().includes('Есть новые')&&document.querySelector('.live-court-points').innerText==='2');
  const changed={...match,courtMotion:{version:1,revision:2,moments:[{...m,kind:'tip',clean:false}]}};
  c.update({...input,match:changed});checks.push(s.value==='0'&&!label().includes('Повтор'));
  c.update({...input,match:{...match,court:{...match.court,left:'unknown'}}});checks.push(!canvas()&&mode.hidden);
  c.update(input);await mode.onclick();checks.push(!!canvas());
  c.update({...input,timeoutActive:true});checks.push(!canvas()&&mode.hidden);
  c.update(input);await mode.onclick();canvas().dispatchEvent(new Event('webglcontextlost'));checks.push(!canvas()&&mode.innerText.includes('недоступно'));
  const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=()=>null;
  await mode.onclick();checks.push(!canvas()&&mode.innerText.includes('недоступно'));
  HTMLCanvasElement.prototype.getContext=original;
  await mode.onclick();
  for(let i=0;i<500;i++){
   const court={...match.court,left:i%2?'ours':'theirs',ours:[1,2,3,4,5,6+i%10]};
   c.update({...input,match:{...match,court}});
  }
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  checks.push(document.querySelectorAll('.arena-stage button').length===12);
  await mode.onclick();checks.push(!canvas()&&document.querySelector('.live-court-ground').offsetWidth>0);
  return checks;
 });
 console.log(result,errors);assert.ok(result.every(Boolean));assert.deepEqual(errors,[]);
 }finally{await b.close()}
})();