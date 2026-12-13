import {reasons} from './match-protocol.js';
import {clamp,flight,qualityAfter} from './arena-model.js';
import {renderer} from './arena-render.js';

const cameras=[[.32,.62,1],[0,Math.PI/2,1],[0,.16,1],[Math.PI/2,.45,1]];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function mountArena(root,onFailure){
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
 function select(parent,title,values,change){
  const node=element(parent,'select','');
  node.setAttribute('aria-label',title);
  for(const [i,label] of values.entries())element(node,'option','',label).value=i;
  node.onchange=()=>change(node.selectedIndex);return node;
 }
 const stage=element(root,'div','arena-stage'),canvas=element(stage,'canvas','');
 const engine=renderer(canvas);
 const labels=Array.from({length:12},()=>button(stage,'',()=>{}));
 const info=element(root,'p','arena-info');
 const tools=element(root,'div','arena-tools');
 const reduced=win.matchMedia('(prefers-reduced-motion: reduce)');
 let angles=[...cameras[0]],quality=2,auto=true,speed=1,trail=true,analysis=false;
 let state,prior,progress=1,rows=[],moment=null,t=0,playing=false,automatic=false;
 let frame=0,last=0,frames=0,total=0,visible=true,disposed=false;
 const camera=select(tools,'Камера',['Перспектива','Сверху','Сбоку','За линией','Свободная','Автокамера'],i=>{
  if(i<4)angles=[...cameras[i]];
  if(i===5)direct();
  invalidate();
 });
 button(tools,'Сбросить вид',()=>{camera.selectedIndex=0;camera.onchange();});
 const toggle=button(tools,'След включён',()=>{trail=!trail;toggle.textContent=trail?'След включён':'След выключен';invalidate();});
 const net=select(tools,'Модельная высота сетки',['Сетка 2,24 м','Сетка 2,43 м','Сетка 2,20 м','Сетка 2,10 м'],invalidate);
 select(tools,'Графика',['Авто','Низкая','Средняя','Высокая','Ультра'],i=>{
  auto=i===0;quality=auto?2:i-1;frames=total=0;invalidate();
 });
 const multi=button(tools,'Три ракурса',()=>{
  split=!split;multi.setAttribute('aria-pressed',String(split));invalidate();
 });
 let split=false;
 const playback=element(root,'div','arena-tools');
 const prev=button(playback,'Назад',()=>seek(neighbour(-1)));
 const play=button(playback,'Повтор',()=>{
  if(!moment||t>=1)seek(moment?rows.indexOf(moment):rows.findLastIndex(matches));
  else {playing=!playing;automatic=false;last=0;sync();invalidate();}
 });
 const next=button(playback,'Далее',()=>seek(neighbour(1)));
 const rate=select(playback,'Скорость',['0,25×','0,5×','1×','1,5×','2×'],i=>{speed=[.25,.5,1,1.5,2][i];});
 rate.selectedIndex=2;
 const live=button(playback,'К эфиру',back);
 const slider=element(root,'input','arena-time');
 slider.type='range';slider.min=0;slider.max=1000;slider.setAttribute('aria-label','Положение в реконструкции');
 slider.oninput=()=>{
  const value=slider.valueAsNumber;
  if(!moment)seek(rows.findLastIndex(matches));
  t=value/1000;automatic=playing=false;sync();invalidate();
 };
 const filters=element(root,'details','arena-filters');
 element(filters,'summary','','Фильтры розыгрышей');
 const fields=element(filters,'div','arena-tools');
 const events=element(root,'div','arena-events');
 const choices=new Map();
 function options(){
  fields.replaceChildren();
  const specs=[
   ['Команда',m=>state.names[m.actor]],
   ['Партия',m=>'Партия '+m.set],
   ['Игрок',m=>m.number==null?null:state.names[m.actor]+' №'+m.number],
   ['Действие',m=>reasons[m.kind]],
   ['Результат',m=>m.kind==='point'?null:m.actor===m.winner?'Результативные':'Ошибки'],
   ['Зона игрока',m=>m.author?'Зона '+m.author.zone:null]
  ];
  for(const [title,read] of specs){
   const values=[...new Set(rows.map(read).filter(Boolean))];
   const current=choices.get(title)?.value;
   const field=select(fields,title,[title+' · все',...values],i=>{
    choices.set(title,{read,value:values[i-1]});sync();invalidate();
   });
   field.selectedIndex=values.indexOf(current)+1;
   choices.set(title,{read,value:values[field.selectedIndex-1]});
  }
 }
 function matches(m){
  return [...choices.values()].every(({read,value})=>!value||read(m)===value);
 }
 function neighbour(step){
  for(let i=rows.indexOf(moment)+step;rows[i];i+=step)if(matches(rows[i]))return i;
  return -1;
 }
 const map=button(tools,'Карта атак',()=>{const show=!analysis;back();analysis=show;sync();invalidate();});
 element(root,'small','arena-caption','Визуальная реконструкция по данным матча. Зоны условные, время и полёт мяча приблизительные.');
 function direct(){
  if(camera.selectedIndex!==5)return;
  angles=[...cameras[!moment||reduced.matches?0:moment.kind==='ace'?3:moment.kind==='block'?2:0]];
 }
 function seek(i,isAuto=false){
  if(!rows[i])return;
  analysis=false;moment=rows[i];t=last=0;playing=true;automatic=isAuto;
  direct();sync();invalidate();
 }
 function back(){
  moment=prior=null;progress=1;playing=analysis=automatic=false;t=last=0;
  direct();sync();invalidate();
 }
 function sync(){
  const index=rows.indexOf(moment);
  playback.hidden=slider.hidden=map.hidden=!rows.length;
  live.hidden=!moment&&!analysis;
  filters.hidden=!rows.length;
  prev.disabled=neighbour(-1)<0;next.disabled=index<0||neighbour(1)<0;
  play.textContent=playing?'Пауза':!moment||t>=1?'Повтор':'Продолжить';
  slider.value=Math.round(t*1000);
  map.textContent=analysis?'Закрыть карту':'Карта атак';
  const recent=moment&&index<rows.length-1?' · Есть новые розыгрыши':'';
  info.textContent=analysis?'Зоны результативных атак · '+attacks().reduce((n,a)=>n+a.count,0)+' из '+rows.filter(matches).length+' эпизодов':
   moment?'Повтор · '+moment.set+' партия · '+moment.after.ours+':'+moment.after.theirs+' · '+reasons[moment.kind]+
   (flight(moment)?' · Примерное направление':' · Без траектории')+recent:
   (state.status==='break'?'Перерыв · Расстановка до последнего очка':state.serve?'Подаёт '+state.names[state.serve]:'Текущая расстановка')+
   (state.view.theirs?'':' · Состав соперника не опубликован');
  for(const [i,b] of [...events.children].entries()){
   b.hidden=!matches(rows[i]);b.setAttribute('aria-pressed',String(i===index));
  }
  filters.querySelector('summary').textContent='Фильтры · '+rows.filter(matches).length+' из '+rows.length;
  play.disabled=slider.disabled=!moment&&!rows.some(matches);
 }
 function attacks(){
  const counts=new Map();
  for(const m of rows)if(matches(m)&&m.kind==='kill'&&m.from){
   const key=m.from.side+m.from.zone;
   counts.set(key,{...m.from,count:(counts.get(key)?.count??0)+1});
  }
  return [...counts.values()];
 }
 function update(value,advance){
  const old=state,changed=old?.id!==value.id;
  state=value;
  const incoming=value.motion?.moments.filter(m=>m.history.left!=='unknown')??[];
  if(changed||!same(rows,incoming)){
   const active=incoming.find(m=>same(m,moment));
   rows=incoming;
   if(changed)choices.clear();
   options();
   events.replaceChildren();
   rows.forEach((m,i)=>button(events,m.set+'П · '+m.after.ours+':'+m.after.theirs+' '+reasons[m.kind],()=>seek(i)));
   if(changed||!active&&moment)back();
   else if(active)moment=active;
  }
  if(!changed&&!same(old.view,value.view)&&!reduced.matches&&old.view.left===value.view.left){
   prior=old.view;progress=0;last=0;
  }
  if(!changed&&advance&&!moment&&!analysis&&!reduced.matches&&visible&&!doc.hidden&&rows.length&&
    matches(rows.at(-1))&&rows.at(-1).seq===value.motion.moments.at(-1).seq)seek(rows.length-1,true);
  sync();invalidate();
 }
 function place(points,w,h){
  const used=[],small=w<560,dx=small?11:16,dy=small?10:14;
  labels.forEach((b,i)=>{
   const p=points[i];b.hidden=!p||p.x<0||p.x>w||p.y<0||p.y>h;
   if(b.hidden)return;
   let y=clamp(p.y-7,16,h-16),x=clamp(p.x,17,w-17);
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
  if(auto&&dt&&playing){
   total+=dt;
   if(++frames===40){quality=qualityAfter(quality,total/frames);total=frames=0;}
  }
  progress=clamp(progress+dt/420);
  if(playing){
   t=clamp(t+speed*dt/2400);slider.value=Math.round(1000*t);
   if(t===1){playing=false;if(automatic)back();else sync();}
  }
  const width=stage.clientWidth,height=stage.clientHeight;
  if(width&&height)try{
   stage.classList.toggle('arena-compact',width<560);
   const compact=width<560&&camera.selectedIndex===0;
   multi.hidden=width<740||quality<2;
   const points=engine.draw({split:split&&!multi.hidden,view:moment?.history??state.view,prior:moment?null:prior,progress,m:moment,t,
    net:[2.24,2.43,2.2,2.1][net.selectedIndex],angles:compact?[.11,.96,1]:angles,quality,trail,heat:analysis?attacks():null,routes:analysis?rows.filter(matches):null,
    serve:state.serve,width,height,dpr:Math.min(win.devicePixelRatio||1,[1,1.25,1.75,2][quality])});
   place(points,width,height);
  }catch{onFailure();return;}
  if(playing||progress<1)invalidate();else last=0;
 }
 const pointers=new Map();
 const distance=()=>{const [a,b]=pointers.values();return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);};
 listen(canvas,'pointerdown',e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,e);});
 for(const type of ['lostpointercapture','pointerup','pointercancel'])listen(canvas,type,e=>pointers.delete(e.pointerId));
 listen(canvas,'pointermove',e=>{
  const old=pointers.get(e.pointerId);if(!old)return;
  const gap=pointers.size===2?distance():0;
  pointers.set(e.pointerId,e);camera.selectedIndex=4;
  if(gap)angles[2]=clamp(angles[2]*distance()/gap,.72,2);
  else {angles[0]-=(e.clientX-old.clientX)*.009;angles[1]=clamp(angles[1]+(e.clientY-old.clientY)*.008,.12,Math.PI/2);}
  invalidate();
 });
 listen(canvas,'wheel',e=>{e.preventDefault();camera.selectedIndex=4;angles[2]=clamp(angles[2]*Math.exp(-e.deltaY*.001),.72,2);invalidate();});
 listen(canvas,'webglcontextlost',onFailure);
 const resize=new win.ResizeObserver(invalidate);resize.observe(stage);
 const observer=new win.IntersectionObserver(([item])=>{visible=item.isIntersecting;last=0;invalidate();});
 observer.observe(stage);
 listen(doc,'visibilitychange',()=>{last=0;invalidate();});
 return {update,dispose(){
  disposed=true;abort.abort();resize.disconnect();observer.disconnect();
  win.cancelAnimationFrame(frame);engine.dispose();root.replaceChildren();
 }};
}
