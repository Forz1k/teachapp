import {enterGroup} from './motion.js';
import {el,icon,openSheet,closeSheet,toast} from './ui.js';
import {attendanceDetails} from './assessment.js';
import {exemptionCovers,todayIso} from './model.js';
import {readHidden,saveHidden} from './dashboard-preferences.js';
export function metric(label,value,glyph,detail=''){
 return el('div',{class:'dashboard-metric'},[el('span',{class:'metric-icon','aria-hidden':'true'},[icon(glyph)]),el('span',{class:'metric-value',text:String(value)}),el('span',{class:'metric-label',text:label}),detail?el('small',{text:detail}):null]);
}
export function actionTile(label,glyph,onclick){return el('button',{class:'dashboard-action',type:'button','data-action-label':label,onclick},[el('span',{class:'metric-icon','aria-hidden':'true'},[icon(glyph)]),el('span',{text:label}),icon('chevron')]);}
export function dashboardHeading(title,description=''){return el('div',{class:'dashboard-heading'},[el('h2',{text:title}),description?el('p',{text:description}):null]);}
export function lessonOverview(rows,held){return {total:rows.length,done:rows.filter(r=>r.lesson&&held(r.lesson)).length,next:rows.find(r=>!r.lesson||!held(r.lesson))||null};}

export function curriculumProgress(topics,classes,lessons,held){
 const ids=new Set(topics.map(t=>t.id)),classIds=new Set(classes),done=new Set();
 for(const l of lessons)if(ids.has(l.topicId)&&classIds.has(l.classId)&&held(l))done.add(JSON.stringify([l.classId,l.topicId]));
 return {done:done.size,total:ids.size*classIds.size};
}

export function trendDomain(values,{min,max}={}){
 const valid=values.filter(Number.isFinite);
 let low=Number.isFinite(min)?min:Math.min(0,...valid),high=Number.isFinite(max)?max:Math.max(0,...valid);
 if(high<=low)high=low+1;return {low,high};
}
let trendSequence=0;
export function trendChart(entries,{unit='',min,max,label='Динамика',area=false,dateTicks=false}={}){
 const rows=entries.filter(r=>Number.isFinite(r.value)),wrap=el('div',{class:'trend-chart'+(dateTicks?' cs-v7-dated-chart':'')});
 if(!rows.length)return el('p',{class:'profile-note',text:'Нет сопоставимых записей для графика.'});
 const {low,high}=trendDomain(rows.map(r=>r.value),{min,max}),ns='http://www.w3.org/2000/svg';
 const node=(tag,props={})=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(props))n.setAttribute(k,String(v));return n;};
 const fillId='cs-trend-fill-'+(++trendSequence);
 const svg=node('svg',{viewBox:dateTicks?'0 0 320 130':'0 0 320 124',role:area?'group':'img','aria-label':label+' · '+rows.map(r=>r.value+' '+unit).join(', ')});
 const x=i=>rows.length===1?174:36+i*272/(rows.length-1),y=v=>104-(v-low)*88/(high-low);
 for(const v of (unit==='%'&&low===0&&high===100?[0,25,50,75,100]:[low,(low+high)/2,high])){
  svg.append(node('line',{x1:36,y1:y(v),x2:308,y2:y(v),class:'trend-grid'}));
  const t=node('text',{x:2,y:y(v)+4,class:'trend-tick'});t.textContent=String(Math.round(v*10)/10)+(unit==='%'?'%':'');svg.append(t);
 }
 if(dateTicks){
  const count=Math.min(rows.length,5),indices=Array.from({length:count},(_,i)=>count===1?0:Math.round(i*(rows.length-1)/(count-1)));
  for(const idx of indices){
   const t=node('text',{x:x(idx),y:122,'text-anchor':idx===rows.length-1&&rows.length>1?'end':'middle',class:'cs-v6-chart-date'});
   t.textContent=rows[idx].date||String(idx+1);svg.append(t);
  }
 }
 if(area&&rows.length>1){
  const stops=node('linearGradient',{id:fillId,x1:'0%',y1:'0%',x2:'0%',y2:'100%'});
  stops.append(node('stop',{offset:'0%','stop-color':'#b33b60','stop-opacity':dateTicks?'.34':'.24'}),node('stop',{offset:'100%','stop-color':'#b33b60','stop-opacity':'0'}));
  const defs=node('defs');defs.append(stops);svg.append(defs,node('polygon',{
   points:[x(0)+',104',...rows.map((r,i)=>x(i)+','+y(r.value)),x(rows.length-1)+',104'].join(' '),
   fill:'url(#'+fillId+')'
  }));
 }
 if(rows.length>1)svg.append(node('polyline',{points:rows.map((r,i)=>x(i)+','+y(r.value)).join(' '),class:'trend-line',pathLength:1,fill:'none'}));
 const annotation=area?el('output',{class:'cs-trend-selection','aria-live':'polite'}):null;
 rows.forEach((r,i)=>{
  const description=[r.date,r.opponent,r.result,Math.round(r.value*100)/100+unit].filter(Boolean).join(' · ');
  const dot=node('circle',{cx:x(i),cy:y(r.value),r:dateTicks&&i===rows.length-1?4.7:3.4,class:'trend-dot'});
  if(dateTicks&&i===rows.length-1)svg.append(node('circle',{cx:x(i),cy:y(r.value),r:8,class:'cs-v7-chart-last','aria-hidden':'true'}));
  if(annotation){
   const target=node('circle',{cx:x(i),cy:y(r.value),r:dateTicks&&rows.length<9?18:14,class:'cs-trend-hit',role:'button',tabindex:'0','aria-label':description});
   const update=()=>{annotation.textContent=description;for(const old of svg.querySelectorAll('.cs-trend-active'))old.classList.remove('cs-trend-active');dot.classList.add('cs-trend-active');};
   for(const event of ['pointerenter','focus','click'])target.addEventListener(event,update);
   target.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();update();}});
   svg.append(dot,target);
   if(i===rows.length-1)update();
  }else svg.append(dot);
 });
 wrap.append(svg);
 if(!dateTicks)wrap.append(el('div',{class:'trend-caption'},[el('span',{text:rows[0].date||'Первая запись'}),el('span',{text:rows.at(-1).date||'Последняя запись'})]));
 wrap.append(el('small',{text:'По порядку записей · '+rows.length+' · '+(unit||'значения')}));
 if(annotation)wrap.append(annotation);
 return wrap;
}

export function calendarMonth(date){
 const [y,m]=String(date).split('-').map(Number);
 if(!Number.isInteger(y)||y<1000||y>9999||!Number.isInteger(m)||m<1||m>12)throw Error('Выберите дату');
 const count=new Date(y,m,0).getDate(),prefix=y+'-'+String(m).padStart(2,'0')+'-';
 return {from:prefix+'01',to:prefix+count,offset:(new Date(y,m-1,1).getDay()+6)%7,days:Array.from({length:count},(_,i)=>prefix+String(i+1).padStart(2,'0'))};
}

/** Keep every action reachable via the customization panel; only hide home shortcuts. */
export function personalizedActions(area,nodes){
 const actions=nodes.filter(Boolean),grid=el('div',{class:'dashboard-actions'}),root=el('div',{},[grid]);
 function draw(){const hidden=new Set(readHidden(area));grid.replaceChildren(...actions.filter(n=>!hidden.has(n.dataset.actionLabel)));}
 const edit=()=>{const hidden=new Set(readHidden(area)),rows=actions.map(n=>{const name=n.dataset.actionLabel,c=el('input',{type:'checkbox'});c.checked=!hidden.has(name);return {name,c,node:el('label',{class:'field'},[el('span',{text:name}),c])};});
 openSheet(el('div',{class:'coach-form'},[el('h2',{text:'Быстрые действия'}),el('p',{text:'Настройте ярлыки главной страницы. Скрытые действия остаются доступны здесь и в основных разделах.'}),...rows.map(r=>r.node),el('button',{type:'button',class:'btn primary wide',text:'Сохранить',onclick:()=>{try{saveHidden(area,rows.filter(r=>!r.c.checked).map(r=>r.name));draw();closeSheet();}catch(e){toast('Не удалось сохранить настройки');}}}),el('button',{type:'button',class:'btn wide',text:'Показать все',onclick:()=>{try{saveHidden(area,[]);draw();closeSheet();}catch(e){toast('Не удалось сохранить настройки');}}}),el('button',{type:'button',class:'btn wide',text:'Закрыть',onclick:closeSheet}),...actions.filter(n=>hidden.has(n.dataset.actionLabel)).map(n=>el('button',{type:'button',class:'btn wide',text:'Открыть: '+n.dataset.actionLabel,onclick:()=>{closeSheet();n.click();}}))]));};
 root.prepend(el('button',{type:'button',class:'btn small',text:'Настроить быстрые действия',onclick:edit}));draw();return root;
}

/** Explicit completion is distinct from attendance evidence. Never create records here. */
export function lessonDayStatus(row,attendance){
 if(!row.lesson)return 'planned';
 if(row.lesson.held)return attendance.unknown?'review':'done';
 return 'unfinished';
}
export function dayReview(rows,attendanceFor){
 const items=rows.map(row=>{const attendance=row.lesson?attendanceFor(row):{unknown:0,present:0,absent:0,exempt:0};return {row,attendance,status:lessonDayStatus(row,attendance)};});
 return {items,confirmed:items.filter(x=>['review','done'].includes(x.status)).length,review:items.filter(x=>x.status==='review').length,next:items.find(x=>['unfinished','planned'].includes(x.status))||null};
}

/** Index only the lessons shown, once per day view. */
export function dayDataIndex(state,rows,date=todayIso()){
 const ids=new Set(rows.flatMap(r=>r.lesson?[r.lesson.id]:[])),classes=new Set(rows.map(r=>r.classId)),students=new Map(),marks=new Map(),byLesson=new Map(),parts=new Map();
 for(const p of state.students)if(classes.has(p.classId)){if(!students.has(p.classId))students.set(p.classId,[]);students.get(p.classId).push(p);}
 for(const m of state.marks)if(ids.has(m.lessonId)){marks.set(m.lessonId+'|'+m.studentId,m);if(!byLesson.has(m.lessonId))byLesson.set(m.lessonId,new Map());byLesson.get(m.lessonId).set(m.studentId,m);}
 for(const p of state.participation)if(ids.has(p.lessonId))parts.set(p.lessonId+'|'+p.studentId,p);
 const exempt=new Set(state.exemptions.filter(e=>exemptionCovers(e,date)).map(e=>e.studentId));
 return {students,byLesson,exempt,attendance:row=>attendanceDetails([row.lesson],students.get(row.classId)||[],marks,parts)};
}

export function focusHero({eyebrow,title,subtitle='',glyph='calendar',action=null,progress=null}){
 const meter=progress&&progress.total>0?el('div',{class:'focus-meter'},[el('div',{class:'focus-meter-label'},[el('span',{text:progress.label}),el('strong',{text:progress.done+' / '+progress.total})]),el('progress',{max:progress.total,value:Math.max(0,Math.min(progress.total,progress.done)),'aria-label':progress.label})]):null;
 return el('section',{class:'focus-hero'},[el('div',{class:'focus-hero-copy'},[el('small',{class:'focus-eyebrow',text:eyebrow}),el('h2',{text:title}),subtitle?el('p',{text:subtitle}):null]),el('span',{class:'focus-hero-glyph','aria-hidden':'true'},[icon(glyph)]),meter,action]);
}
export function animateDashboard(root){if(!root?.isConnected)return;const first=[...root.children].filter(n=>n.matches('.focus-hero,.dashboard-metrics,.competition-card,.attention-holder,.day-lesson-list,.player-directory')).slice(0,5);enterGroup(first);}
