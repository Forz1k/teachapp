import * as M from '../model.js';
import {el,openSheet,closeSheet,icon} from '../ui.js';
import {taskLabels,orderTasks,filterTasks} from '../attention.js';
const icons={lesson:'journal',review:'shield',training:'calendar',goal:'chart',match:'trophy',custom:'check',backup:'shield'};
function taskRow(task,onOpen){return el('button',{type:'button',class:'attention-row priority-'+task.priority,onclick:()=>onOpen(task)},[el('span',{class:'metric-icon'},[icon(icons[task.kind]||'check')]),el('span',{class:'attention-text'},[el('strong',{text:task.title}),el('small',{text:M.fmtFull(task.date)+' · '+task.detail})]),icon('chevron')]);}
export function attentionPanel(tasks,onOpen,{compact=false}={}){
 const sorted=orderTasks(tasks),box=el('section',{class:'card-block attention-panel'+(compact?' cs-v7-attention':'')});
 function openAll(kind='all'){
  const body=el('div',{class:'coach-stack'}),filter=el('select',{'aria-label':'Тип рабочей задачи'},[el('option',{value:'all',text:'Все задачи'}),...Object.entries(taskLabels).filter(([id])=>sorted.some(t=>t.kind===id)).map(([value,text])=>el('option',{value,text}))]);
  const urgency=el('select',{'aria-label':'Срочность'},[el('option',{value:'all',text:'Любая срочность'}),el('option',{value:'3',text:'Приоритетные'}),el('option',{value:'4',text:'Очень срочные'})]);
  const search=el('input',{type:'search',placeholder:'Поиск по задачам','aria-label':'Поиск по задачам'});
  const count=el('p',{class:'profile-note','aria-live':'polite'}),more=el('button',{class:'btn wide',type:'button',text:'Показать ещё'});
  let limit=30;
  function draw(){
   const rows=filterTasks(sorted,{kind:filter.value,priority:urgency.value,query:search.value});
   body.replaceChildren(...rows.slice(0,limit).map(t=>taskRow(t,onOpen)));
   if(!rows.length)body.append(el('p',{text:'Нет задач по выбранным условиям.'}));
   count.textContent='Показано '+Math.min(rows.length,limit)+' из '+rows.length;
   more.hidden=rows.length<=limit;
   if(more.hidden)more.style.display='none';else more.style.removeProperty('display');
  }
  function reset(){limit=30;draw();}
  filter.onchange=reset;urgency.onchange=reset;search.oninput=reset;
  more.onclick=()=>{limit+=30;draw();};
  filter.value=kind;draw();openSheet(el('div',{class:'coach-form'},[el('h2',{text:'Центр управления'}),el('p',{text:'Уроки и тренировки за последние 30 дней, сроки на ближайшую неделю и незавершённые задачи. Подсказки не изменяют оценки и допуски.'}),search,filter,urgency,count,body,more,el('button',{class:'btn wide',type:'button',text:'Закрыть',onclick:closeSheet})]));
 }
 box.append(el('div',{class:'attention-heading'},[el('h2',{text:'Требуют внимания'}),el('span',{class:'attention-count',text:String(sorted.length)})]));
 if(!sorted.length)box.append(el('p',{class:'profile-note',text:'По проверенным записям срочных задач нет.'}));
 else{
  const groups=new Map();
  if(compact)for(const task of sorted){
   if(groups.has(task.kind))groups.get(task.kind).push(task);
   else groups.set(task.kind,[task]);
  }
  const urgencyLabel=['','Плановое','Важно','Срочно','Сейчас'];
  const preview=compact?[...groups.values()].slice(0,3).map(items=>{
   const head=items[0],grouped=items.length>1;
   return el('button',{type:'button',class:'attention-row priority-'+head.priority,onclick:()=>grouped?openAll(head.kind):onOpen(head)},[
    el('span',{class:'metric-icon'},[icon(icons[head.kind]||'check')]),
    el('span',{class:'attention-text'},[
     el('strong',{},[taskLabels[head.kind],grouped?el('span',{class:'cs-v7-task-count',text:String(items.length),'aria-label':items.length+' задач'}):null]),
     el('small',{text:head.title,title:head.title})
    ]),
    el('span',{class:'cs-v7-task-rank',text:urgencyLabel[head.priority]}),icon('chevron')
   ]);
  }):sorted.slice(0,3).map(t=>taskRow(t,onOpen));
  box.append(...preview,el('button',{class:'btn wide',type:'button',text:'Все задачи · '+sorted.length,onclick:()=>openAll()}));
 }
 return box;
}
