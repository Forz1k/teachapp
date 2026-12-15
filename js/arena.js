import {reasons} from './match-protocol.js';
import {clamp,flight,qualityAfter,replayCamera} from './arena-model.js';
import {renderer} from './arena-render.js';

const overhead=[0,Math.PI/2,1];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function mountArena(root,onFailure,onLive){
 const doc=root.ownerDocument,win=doc.defaultView;
 const abort=new win.AbortController();
 const listen=(target,type,fn)=>target.addEventListener(type,fn,{signal:abort.signal});
 function element(parent,tag,cls,label){
  const node=doc.createElement(tag);node.className=cls;
  if(label)node.textContent=label;
  parent.append(node);return node;
 }
 function button(parent,label,fn){
  const node=element(parent,'button','live-court-button',label);node.type='button';
  node.onclick=fn;return node;
 }
 const stage=element(root,'div','arena-stage'),canvas=element(stage,'canvas','');
 const cameraBadge=element(stage,'div','arena-camera-badge','Реконструкция');
 cameraBadge.setAttribute('aria-hidden','true');
 if(typeof win?.ResizeObserver!=='function'||typeof win.IntersectionObserver!=='function'||typeof win.matchMedia!=='function')
  throw Error('Arena capabilities unavailable');
 const engine=renderer(canvas);
 const labels=Array.from({length:12},()=>button(stage,'',()=>{}));
 const info=element(root,'p','arena-info');
 const tools=element(root,'div','arena-tools');
 const reduced=win.matchMedia('(prefers-reduced-motion: reduce)');
 const lowPower=reduced.matches||Boolean(win.navigator.connection?.saveData)||
  (typeof win.navigator.hardwareConcurrency==='number'&&win.navigator.hardwareConcurrency<=4)||
  (typeof win.navigator.deviceMemory==='number'&&win.navigator.deviceMemory<=4);
 let angles=null,quality=lowPower?0:2,top=false;
 let state,prior,progress=1,rows=[],moment=null,t=0,playing=false,automatic=false;
 let frame=0,last=0,frames=0,total=0,visible=true,disposed=false;
 const viewButton=button(tools,'Сверху',()=>{
  top=!top;angles=top?[...overhead]:null;
  viewButton.textContent=top?'Перспектива':'Сверху';invalidate();
 });
 const play=button(tools,'Повтор',()=>{
  if(!moment||t>=1)seek(moment?rows.indexOf(moment):rows.length-1);
  else {playing=!playing;automatic=false;last=0;sync();invalidate();}
 });
 const live=button(tools,'К эфиру',onLive??back);
 const slider=element(tools,'input','arena-time');
 slider.type='range';slider.min=0;slider.max=1000;slider.setAttribute('aria-label','Положение в реконструкции');
 slider.oninput=()=>{
  const value=slider.valueAsNumber;
  if(!moment)seek(rows.length-1);
  t=value/1000;automatic=playing=false;sync();invalidate();
 };
 tools.insertBefore(play,viewButton);
 tools.insertBefore(slider,viewButton);
 const history=element(root,'details','arena-history');
 element(history,'summary','','Последние розыгрыши');
 const events=element(history,'div','arena-events');
 element(root,'small','arena-caption','Условная реконструкция по данным матча: не видео и не трекинг. Координаты и полёт приблизительные.');
 function seek(i,isAuto=false){
  if(!rows[i])return;
  history.open=false;moment=rows[i];t=last=0;playing=true;automatic=isAuto;
  sync();invalidate();
 }
 function back(){
  moment=prior=null;progress=1;playing=automatic=false;t=last=0;
  sync();invalidate();
 }
 function sync(){
  const index=rows.indexOf(moment);
  play.hidden=!rows.length;
  history.hidden=rows.length<2;
  slider.hidden=live.hidden=!moment;
  play.textContent=playing?'Пауза':!moment||t>=1?'Повтор':'Продолжить';
  slider.value=Math.round(t*1000);
  const recent=moment&&index<rows.length-1?' · Есть новые розыгрыши':'';
  info.textContent=moment?'Повтор · '+moment.set+' партия · '+moment.after.ours+':'+moment.after.theirs+' · '+reasons[moment.kind]+
   (flight(moment)?'':' · Без траектории')+recent:
   (state.status==='break'?'Перерыв · Расстановка до последнего очка':state.serve?'Подаёт '+state.names[state.serve]:'Текущая расстановка')+
   (state.view.theirs?'':' · Состав соперника не опубликован');
  for(const [i,b] of [...events.children].entries())b.setAttribute('aria-pressed',String(i===index));
 }
 function update(value,advance){
  const old=state,changed=old?.id!==value.id;
  state=value;
  const incoming=value.motion?.moments.filter(m=>m.history.left!=='unknown')??[];
  if(changed||!same(rows,incoming)){
   const active=incoming.find(m=>same(m,moment));
   rows=incoming;
   events.replaceChildren();
   rows.forEach((m,i)=>button(events,m.set+'П · '+m.after.ours+':'+m.after.theirs+' '+reasons[m.kind],()=>seek(i)));
   if(changed||!active&&moment)back();
   else if(active)moment=active;
  }
  if(!changed&&!same(old.view,value.view)&&!reduced.matches&&old.view.left===value.view.left&&!moment){
   prior=old.view;progress=0;last=0;
  }
  if(old?.view.left!==value.view.left){prior=null;progress=1;}
  if(!changed&&advance&&!moment&&!reduced.matches&&visible&&!doc.hidden&&rows.length&&
    rows.at(-1).seq===value.motion.moments.at(-1).seq)seek(rows.length-1,true);
  sync();invalidate();
 }
 function place(points,w,h){
  const used=[],small=w<560,dx=small?11:16,dy=small?10:14;
  labels.forEach((b,i)=>{
   const p=points[i];b.hidden=!p||p.x<0||p.x>w||p.y<0||p.y>h;
   if(b.hidden)return;
   let y=clamp(p.y-(small?10:17),16,h-16),x=clamp(p.x,17,w-17);
   const free=(u,v)=>u>=dx&&u<=w-dx&&v>=dy&&v<=h-dy&&!used.some(([a,c])=>Math.abs(a-u)<2*dx+2&&Math.abs(c-v)<2*dy+2);
   for(let j=1;j<=6&&!free(x,y);j++){
    const slot=[[x,y-31*j],[x,y+31*j],[x-35*j,y],[x+35*j,y]].find(([u,v])=>free(u,v));
    if(slot)[x,y]=slot;
   }
   used.push([x,y]);b.style.transform='translate('+Math.round(x-dx)+'px,'+Math.round(y-dy)+'px)';
   b.dataset.side=p.side;b.dataset.active=p.active;
   const label=p.number<0?'З'+p.zone:String(p.number);
   if(b.textContent!==label)b.textContent=label;
   const title=state.names[p.side]+' · Зона '+p.zone+(p.number<0?'':' · №'+p.number);
   b.setAttribute('aria-label',title);
   b.onclick=()=>{
    const stat=p.unique&&state.stats?.find(r=>r.side===p.side&&r.number===p.number);
    info.textContent=title+(stat?' · Очки '+stat.points+' · Атаки '+stat.attack+' · Блоки '+stat.block+' · Эйсы '+stat.ace:'');
   };
  });
 }
 function invalidate(){
  if(!disposed&&visible&&!doc.hidden&&!frame&&state)frame=win.requestAnimationFrame(render);
 }
 function render(now){
  frame=0;
  if(disposed||!visible||doc.hidden)return;
  const dt=last?Math.min(now-last,100):0;
  if(quality===0&&dt&&dt<31){invalidate();return;}
  last=now;
  if(dt&&playing){
   total+=dt;
   if(++frames===40){quality=qualityAfter(quality,total/frames);total=frames=0;}
  }
  if(!moment)progress=clamp(progress+dt/720);
  if(playing){
   t=clamp(t+dt/2900);slider.value=Math.round(1000*t);
   if(t===1){playing=false;if(automatic){
    const from=moment.history;
    back();
    if(!reduced.matches&&from.left===state.view.left&&!same(from,state.view)){
     prior=from;progress=0;
    }
   }else sync();}
  }
  const width=stage.clientWidth,height=stage.clientHeight;
  if(width&&height)try{
   stage.classList.toggle('arena-compact',width<560);
   const detail=quality===0?'light':'full';
   if(stage.dataset.detail!==detail)stage.dataset.detail=detail;
   const view=moment?.history??state.view;
   const shot=angles||reduced.matches?{angles:angles??defaultView(),focus:null}:replayCamera(view,defaultView(),moment,t);
   const angleLabel=shot.label??'Реконструкция';
   if(cameraBadge.textContent!==angleLabel)cameraBadge.textContent=angleLabel;
   const points=engine.draw({view,prior:moment?null:prior,progress:moment?1:progress,m:moment,t,
    net:2.24,...shot,quality,
    serve:state.serve,width,height,dpr:Math.min(win.devicePixelRatio||1,[1,1.25,1.75,2][quality])});
   place(points,width,height);
  }catch{onFailure();return;}
  if(playing||!moment&&progress<1)invalidate();else last=0;
 }
 function defaultView(){
  return stage.clientWidth<560?[.12,.86,1.04]:[.25,.58,1.045];
 }
 function manual(){
  angles??=defaultView();top=true;viewButton.textContent='Сбросить';
 }
 const pointers=new Map();
 const distance=()=>{const [a,b]=pointers.values();return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);};
 listen(canvas,'pointerdown',e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,e);});
 for(const type of ['lostpointercapture','pointerup','pointercancel'])listen(canvas,type,e=>pointers.delete(e.pointerId));
 listen(canvas,'pointermove',e=>{
  const old=pointers.get(e.pointerId);if(!old)return;
  const gap=pointers.size===2?distance():0;
  pointers.set(e.pointerId,e);manual();
  if(gap)angles[2]=clamp(angles[2]*distance()/gap,.72,2);
  else {angles[0]-=(e.clientX-old.clientX)*.009;angles[1]=clamp(angles[1]+(e.clientY-old.clientY)*.008,.12,Math.PI/2);}
  invalidate();
 });
 listen(canvas,'wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();manual();angles[2]=clamp(angles[2]*Math.exp(-e.deltaY*.001),.72,2);invalidate();});
 listen(canvas,'webglcontextlost',onFailure);
 const resize=new win.ResizeObserver(invalidate);resize.observe(stage);
 const observer=new win.IntersectionObserver(([item])=>{visible=item.isIntersecting;last=0;invalidate();});
 observer.observe(stage);
 listen(doc,'visibilitychange',()=>{last=0;invalidate();});
 return {update,replayLatest(){
  if(!rows.length)return;
  seek(rows.length-1);
  if(reduced.matches){t=1;playing=false;sync();}
 },dispose(){
  disposed=true;abort.abort();resize.disconnect();observer.disconnect();
  win.cancelAnimationFrame(frame);engine.dispose();root.replaceChildren();
 }};
}
