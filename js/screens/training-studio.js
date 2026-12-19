/* DOM components reused by the existing Coach Studio constructor. */
import {el,toast,confirmDialog} from '../ui.js';
import {trainingLevels,trainingIntensities,participantNotice,liveSnapshot,remainingMs,clockLabel} from '../training-studio.js';
const button=(text,onclick,kind='')=>el('button',{type:'button',class:'btn '+kind,text,onclick});
const svgNS='http://www.w3.org/2000/svg';
function svgNode(tag,attrs={},text){
  const n=document.createElementNS(svgNS,tag);
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));
  if(text!==undefined)n.textContent=text;
  return n;
}
const coords=pts=>pts.map(p=>p.join(',')).join(' ');
function lineArrow(svg,pts,color,dashed=false){
  if(pts.length<2)return;
  svg.append(svgNode('polyline',{points:coords(pts),fill:'none',stroke:color,'stroke-width':.13,'stroke-linecap':'round','stroke-linejoin':'round',...(dashed?{'stroke-dasharray':'.28 .23'}:{})}));
  const [x,y]=pts.at(-1),[a,b]=pts.at(-2),len=Math.hypot(x-a,y-b);
  if(len<.001)return;
  const ux=(x-a)/len,uy=(y-b)/len;
  svg.append(svgNode('polygon',{points:coords([[x,y],[x-.4*ux+.17*uy,y-.4*uy-.17*ux],[x-.4*ux-.17*uy,y-.4*uy+.17*ux]]),fill:color}));
}
export function trainingDiagram(entry,{compact=false}={}){
  const scene=entry?.scene;
  if(!scene)return null;
  const court=scene.kind==='court';
  const svg=svgNode('svg',{viewBox:court?'-1.7 -1 21.4 11':'-1 -1 11 11',role:'img','aria-label':'Учебная схема: '+entry.name,class:'ts-diagram-svg'});
  svg.append(svgNode('title',{},entry.name),svgNode('rect',{x:court?-1.7:-1,y:-1,width:court?21.4:11,height:11,rx:.45,fill:'#152333'}));
  svg.append(svgNode('rect',{x:0,y:0,width:court?18:9,height:9,rx:.12,fill:'#b97451',stroke:'#f9e9d8','stroke-width':.1}));
  if(court){
    for(const x of [6,12])svg.append(svgNode('line',{x1:x,y1:0,x2:x,y2:9,stroke:'#fff0df','stroke-width':.08}));
    svg.append(svgNode('line',{x1:9,y1:-.25,x2:9,y2:9.25,stroke:'#f8fafc','stroke-width':.16,'stroke-dasharray':'.17 .11'}));
    for(const [x,y,t] of [[7.5,1.5,'4'],[7.5,4.5,'3'],[7.5,7.5,'2'],[3,1.5,'5'],[3,4.5,'6'],[3,7.5,'1'],[10.5,1.5,'2'],[10.5,4.5,'3'],[10.5,7.5,'4'],[15,1.5,'1'],[15,4.5,'6'],[15,7.5,'5']]){
      svg.append(svgNode('text',{x,y,fill:'#fff1d7',opacity:.36,'font-size':.76,'text-anchor':'middle','dominant-baseline':'central','font-weight':'700'},t));
    }
  }
  for(const t of scene.targets)svg.append(svgNode('rect',{x:t.x,y:t.y,width:t.w,height:t.h,rx:.16,fill:'#76e3ab','fill-opacity':.26,stroke:'#b9ffcf','stroke-width':.09,'stroke-dasharray':'.22 .16'}));
  for(const points of scene.movementPaths)lineArrow(svg,points,'#82e5ed');
  for(const points of scene.ballPaths)lineArrow(svg,points,'#ffe57d',true);
  for(const player of scene.players){
    svg.append(svgNode('circle',{cx:player.x,cy:player.y,r:.44,fill:player.side==='a'?'#942b50':'#285c9a',stroke:'#fff','stroke-width':.1}),
      svgNode('text',{x:player.x,y:player.y,fill:'#fff','text-anchor':'middle','dominant-baseline':'central','font-size':.34,'font-weight':700},player.role));
  }
  const wrap=el('figure',{class:'ts-diagram'+(compact?' ts-compact':'')},[svg]);
  if(compact)return wrap;
  const ball=scene.ballPaths.find(p=>p.length>1);
  if(ball){
    const path='M '+ball.map(p=>p.join(' ')).join(' L ');
    const marker=svgNode('circle',{r:.18,fill:'#fff4a8',stroke:'#554300','stroke-width':.06,opacity:0});
    const motion=svgNode('animateMotion',{path,dur:'2.4s',begin:'indefinite',fill:'freeze'});
    marker.append(motion);svg.append(marker);
    wrap.append(button('▶ Траектория мяча',()=>{
      if(typeof motion.beginElement!=='function'){toast('Анимация недоступна; используйте пунктирную траекторию.');return;}
      marker.setAttribute('opacity','1');motion.beginElement();
    }));
  }
  wrap.append(el('figcaption',{text:scene.note+' · Голубая линия — игрок, жёлтый пунктир — мяч, зелёная область — цель. Схема не является биомеханическим показом.'}));
  return wrap;
}
export function trainingDetails(entry,count){
  if(!entry?.catalogItem)return null;
  const e=entry.catalogItem,notice=participantNotice(entry,count);
  const fields=[['Цель',e.objective],['Выполнение',e.execution],['Тренерский акцент',e.coachingCue],['Критерий успеха',e.successMetric],['Инвентарь',entry.equipment],['Упростить',e.easier],['Усложнить',e.harder],['Безопасность',e.safety]];
  return el('div',{class:'ts-detail'},[
    trainingDiagram(entry),
    el('div',{class:'ts-meta',text:[entry.categoryLabel,trainingLevels[e.level],trainingIntensities[e.intensity]+' нагрузка',e.participants.min+'–'+e.participants.max+' участников',e.suggestedAge].join(' · ')}),
    notice?el('p',{class:'ts-warning',text:notice}):null,
    e.featured?el('p',{class:'ts-featured-note',text:'✦ Рекомендуем · '+e.featuredReason+' Редакционная подборка, не рейтинг популярности.'}):null,
    e.recognizedFormat?el('p',{text:'Известный формат: '+e.recognizedFormat}):null,
    e.variantFamily?el('small',{text:'Вариант базового упражнения · '+e.variantFamily}):null,
    el('dl',{class:'ts-method'},fields.flatMap(([label,value])=>[el('dt',{text:label}),el('dd',{text:value})])),
    el('small',{text:'Методический черновик. Тренер подтверждает технику, дозировку и ограничения; один тег нагрузки не заменяет проверку.'})
  ]);
}
export function trainingLivePanel(getPlan,getSource){
  let items=[],index=0,ms=0,deadline=0,running=false,interval=null;
  const heading=el('h4',{text:'Проведение тренировки'}),time=el('strong',{class:'ts-clock',text:'—:—'}),status=el('p',{role:'status',text:'Таймер работает по снимку текущего плана. Посещаемость сохраняется отдельно.'}),
    current=el('p'),next=el('p'),picture=el('div',{class:'ts-live-picture'}),controls=el('div',{class:'ts-live-controls'});
  const panel=el('section',{class:'ts-live-panel'},[heading,time,status,current,picture,next,controls]);
  const clear=()=>{clearInterval(interval);interval=null;};
  const paintTime=()=>{time.textContent=clockLabel(running?remainingMs(deadline,Date.now()):ms);};
  function pause(){
    if(!running)return;
    ms=remainingMs(deadline,Date.now());running=false;clear();paintTime();toggle.textContent='Продолжить';
  }
  function tick(){
    if(!panel.isConnected){running=false;clear();return;}
    if(document.body.classList.contains('privacy-covered')){pause();status.textContent='Пауза: экран защищён';return;}
    ms=remainingMs(deadline,Date.now());paintTime();
    if(ms===0){pause();status.textContent='Время вышло. Перейдите к следующему упражнению.';}
  }
  function resume(){
    if(!items.length||ms<=0||running)return;
    deadline=Date.now()+ms;running=true;toggle.textContent='Пауза';status.textContent='Идёт упражнение';clear();interval=setInterval(tick,250);paintTime();
  }
  const start=button('Начать по текущему плану',()=>{
    try{items=liveSnapshot(getPlan());index=0;setCurrent();resume();}catch(e){toast(e.message);}
  },'primary');
  const toggle=button('Пауза',()=>{if(running){pause();status.textContent='Пауза';}else resume();});
  const adjust=n=>{
    if(!items.length)return;
    if(running)ms=remainingMs(deadline,Date.now());
    ms=Math.max(0,Math.min(600*60000,ms+n*60000));
    if(running){deadline=Date.now()+ms;if(!ms){pause();status.textContent='Время вышло.';}}
    paintTime();
  };
  const less=button('−1 мин',()=>adjust(-1)),more=button('+1 мин',()=>adjust(1));
  const advance=button('Следующее',()=>{
    pause();index++;
    if(index>=items.length){finish('Упражнения завершены. Отметьте фактическую посещаемость и сохраните тренировку.');return;}
    setCurrent();resume();
  },'primary');
  const stop=button('Завершить таймер',async()=>{
    if(await confirmDialog({title:'Завершить таймер?',text:'План и посещаемость не изменятся.',ok:'Завершить'}))finish('Таймер остановлен.');
  });
  function setCurrent(){
    const item=items[index];ms=item.minutes*60000;running=false;clear();
    current.textContent=(index+1)+' / '+items.length+' · '+item.name;
    next.textContent=items[index+1]?'Далее: '+items[index+1].name:'Последнее упражнение';
    picture.replaceChildren();const figure=trainingDiagram(getSource(item));if(figure)picture.append(figure);
    start.hidden=true;for(const b of [toggle,less,more,advance,stop])b.hidden=false;
    toggle.textContent='Продолжить';paintTime();
  }
  function finish(message){
    clear();running=false;items=[];index=0;ms=0;status.textContent=message;
    time.textContent='—:—';current.textContent='';next.textContent='';picture.replaceChildren();
    start.hidden=false;for(const b of [toggle,less,more,advance,stop])b.hidden=true;
  }
  controls.append(start,toggle,less,more,advance,stop);finish(status.textContent);
  return panel;
}
