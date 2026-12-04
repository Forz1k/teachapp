import {filterJournalLessons,lessonFilterLabels,periodMarks,journalDensityLabels,readJournalDensity,saveJournalDensity,planJournalPaste,journalNavigation,journalRectangle,journalAttendanceSnapshot,journalRefreshPlan,journalSwipeAxis,journalLessonHeading} from '../journal-filters.js';
import {animateOnce} from '../motion.js';
import { openHealth, warning, checkGrade } from './health.js';
/* screens/journal.js — сетка журнала класса: ученики × даты уроков.
   Здесь же шторка отметки с трёхрежимной постановкой ОСВ. */

import * as M from '../model.js';
import {periodName} from '../assessment.js';
import * as store from '../store.js';
import * as ui from '../ui.js';

import {openGradeHistory} from './grade-history.js';
import {openAchievements} from './resources.js';
import {lineageOf} from '../school-tools.js';
import {openPassport} from './school-tools.js';
import {metric,dashboardHeading,trendChart} from '../dashboard.js';
import {schoolAnalytics} from '../analytics.js';
const { el, icon } = ui;

/** Цвет класса бейджа по значению. */
const valueClass = (v) => `v${v}`;

function badgeKey(mark){return JSON.stringify([M.lessonMarkText(mark),Boolean(M.hasOsv(mark)),Boolean(mark)]);}
const badgesInLesson=mark=>Number(Boolean(mark?.value))+(mark?.extraGrades?.length||0)+Number(Boolean(mark?.uniform));
const labelMark=mark=>M.lessonMarkText(mark)||'нет отметки';
function badgeFor(mark) {
  if (!mark) return el('span', { class: 'cell-empty-dash', text: '·' });
  const wrap = el('span', { class: 'badge-pair' });

  for(const g of M.lessonGradeEntries(mark)){
    const badge=el('span',{class:`badge ${valueClass(g.value)}`,text:g.value});
    wrap.append(g.uniform?el('span',{class:'journal-uniform-penalty', title:'Форма забыта повторно'},[badge,el('small',{text:'Ф'})]):badge);
  }
  if(mark.uniform==='warning')wrap.append(el('span',{class:'badge journal-uniform-warning',text:'Ф',title:'Форма забыта впервые, без оценки'}));
  if (mark.flag === 'ОСВ') {
    wrap.append(el('span',{class:wrap.childNodes.length?'mini-osv':'badge osv',text:'ОСВ'}));
  } else if (mark.flag === 'Н') {
    wrap.append(el('span',{class:'badge absent',text:M.hasOsv(mark)?'Н':'—'}));
    if(M.hasOsv(mark))wrap.append(el('span',{class:'mini-osv',text:'ОСВ'}));
  } else if(!wrap.childNodes.length){
    wrap.append(el('span',{class:'cell-empty-dash',text:'·'}));
  }
  return wrap;
}

/** День недели сокращённо. */

/**
 * Рисует экран журнала в контейнер.
 * @param {HTMLElement} root
 * @param {{onOpenClassPicker: Function}} ctx
 */
export function renderJournal(root, ctx) {
  const classId = store.state.currentClassId;
  if (!classId) {
    root.append(el('div', { class: 'empty' }, ['Сначала добавьте класс в разделе «Настройки» или загрузите демо-данные.']));
    return;
  }

  const cls = store.state.classes.find((c) => c.id === classId);
  const students = store.studentsOfClass(classId);
  const settings = store.state.settings;
  const tr = store.currentTrimester();
  const periodLessons = store.lessonsInRange(classId, tr.from, tr.to);
  const today = M.todayIso();
  const attendanceIndex=store.attendanceContext(periodLessons,classId,today),markMap=attendanceIndex.marks;
  let attendanceSnapshot=journalAttendanceSnapshot(periodLessons,attendanceIndex.held,today);
  const topicsById = new Map(store.state.topics.map(t => [t.id,t]));
  const filterKey='teachapp.journal.filters.'+classId+'.'+tr.id;let filters={status:'all',from:'',to:'',query:''};try{const raw=JSON.parse(sessionStorage.getItem(filterKey)||'null');if(raw&&Object.hasOwn(lessonFilterLabels,raw.status))filters={...filters,...raw};}catch{}
  const lessons=filterJournalLessons(periodLessons,filters,{today,topics:topicsById,held:attendanceIndex.held});
  const filteredView=filters.status!=='all'||!!filters.from||!!filters.to||!!filters.query;
  const activeByStudent = new Map();
  for (const e of store.state.exemptions) if (M.exemptionActive(e) && !activeByStudent.has(e.studentId)) activeByStudent.set(e.studentId,e);

  /* ---- шапка ---- */
  const topbar = el('div', { class: 'topbar journal-topbar' });
  const row1 = el('div', { class: 'topbar-row' }, [
    el('button', {
      class: 'chip class-name-pill', type: 'button', text: `${cls ? M.displayClassName(cls.name) : 'Класс'} ▾`,
      onclick: () => ctx.onOpenClassPicker(),
    }),
    el('div', { style: 'flex:1' }),
    el('button',{class:'btn small journal-manage',type:'button',text:'Уроки триместра',onclick:()=>import('./lesson.js').then(m=>m.openTrimesterLessons(classId))}),
    el('button', {
      class: 'icon-btn', type: 'button', title: 'Проведение урока',
      onclick: () => import('./session.js').then(m=>m.openLessonPicker(classId,today)),
    }, [icon('quick')]),
    el('button', {
      class: 'icon-btn', type: 'button', title: 'Освобождения',
      onclick: () => ctx.onOpenExemptions(classId),
    }, [icon('shield')]),
  ]);

  const trChips = el('div', { class: 'segmented', style: 'margin-top:8px' },
    settings.trimesters.map((t) => el('button', {
      type: 'button',
      class: t.id === store.state.currentTrimesterId ? 'active' : '',
      text: periodName(t),
      onclick: () => {
        store.selectSchoolPeriod(t.id);
      },
    })));

  const search=el('input',{type:'search',placeholder:'Найти ученика','aria-label':'Найти ученика в журнале'});
  topbar.append(row1,trChips,el('div',{class:'journal-tools'},[search,el('span',{class:'journal-count',text:students.length+' учеников · '+lessons.length+' из '+periodLessons.length+' уроков'})]));

  const viewMode=(()=>{try{return localStorage.getItem('teachapp.journal.view')==='cards'?'cards':'table';}catch{return 'table';}})();
  const viewToggle=el('button',{type:'button',class:'btn small',text:viewMode==='cards'?'Таблица':'Карточки',onclick:()=>{try{localStorage.setItem('teachapp.journal.view',viewMode==='cards'?'table':'cards');}catch{}store.notify();}});
  const tools=el('div',{class:'journal-tools'},[viewToggle]);topbar.append(tools);
  if(students.length&&lessons.length)tools.append(el('button',{type:'button',class:'btn small',text:'Вставить оценки',onclick:()=>{const q=search.value.trim().toLocaleLowerCase('ru');openJournalPaste(classId,students.filter(s=>s.fullName.toLocaleLowerCase('ru').includes(q)),lessons);}}));
  const statusFilter=el('select',{'aria-label':'Статус уроков'},Object.entries(lessonFilterLabels).map(([value,text])=>el('option',{value,text})));statusFilter.value=filters.status;
  const fromFilter=el('input',{type:'date',min:tr.from,max:tr.to,value:filters.from,'aria-label':'Уроки с даты'}),toFilter=el('input',{type:'date',min:tr.from,max:tr.to,value:filters.to,'aria-label':'Уроки по дату'}),topicFilter=el('input',{type:'search',value:filters.query,placeholder:'Поиск по теме','aria-label':'Поиск по теме урока'});
  const saveFilters=next=>{try{sessionStorage.setItem(filterKey,JSON.stringify(next));}catch{}store.notify();};
  const filterBox=el('details',{class:'journal-lesson-filters'});filterBox.open=filteredView;filterBox.append(el('summary',{text:filteredView?'Фильтры уроков · активны':'Фильтры уроков'}),el('div',{class:'journal-filter-grid'},[el('label',{class:'field'},['Статус',statusFilter]),el('label',{class:'field'},['С даты',fromFilter]),el('label',{class:'field'},['По дату',toFilter]),el('label',{class:'field'},['Тема',topicFilter]),el('button',{type:'button',class:'btn primary',text:'Применить',onclick:()=>{if(fromFilter.value&&toFilter.value&&fromFilter.value>toFilter.value)return ui.toast('Начальная дата позже конечной');saveFilters({status:statusFilter.value,from:fromFilter.value,to:toFilter.value,query:topicFilter.value.trim()});}}),el('button',{type:'button',class:'btn',text:'Сбросить фильтры',onclick:()=>saveFilters({status:'all',from:'',to:'',query:''})})]),el('p',{class:'profile-note',text:'Итоги и посещаемость считаются за весь выбранный учебный период, даже если часть уроков скрыта.'}));topbar.append(filterBox);
  if(viewMode==='cards'&&lessons.length&&students.length){
   const lessonSelect=el('select',{'aria-label':'Выберите урок'},lessons.map(l=>el('option',{value:l.id,text:M.lessonLabel(l)+' · '+(topicsById.get(l.topicId)?.name||'Без темы')})));
   const storageKey='teachapp.journal.lesson.'+classId+'.'+tr.id;let chosen=lessons.find(l=>l.date===today)||lessons.filter(l=>l.date<=today).at(-1)||lessons[0];
   try{const id=sessionStorage.getItem(storageKey);chosen=lessons.find(l=>l.id===id)||chosen;}catch{}
   lessonSelect.value=chosen.id;let studentIndex=0;
   const cards=el('div',{class:'journal-mobile-cards'}),filtered=()=>students.filter(st=>st.fullName.toLocaleLowerCase('ru').includes(search.value.trim().toLocaleLowerCase('ru')));
   const nav=delta=>{const list=filtered();studentIndex=Math.max(0,Math.min(list.length-1,studentIndex+delta));draw();};
   function draw(currentMarks){const list=filtered();studentIndex=Math.max(0,Math.min(list.length-1,studentIndex));const st=list[studentIndex],l=lessons.find(x=>x.id===lessonSelect.value)||chosen;cards.replaceChildren();if(!st){cards.append(el('p',{class:'empty',text:'Ученики не найдены'}));return;}const marks=currentMarks??store.attendanceContext(periodLessons,classId).marks,mark=marks.get(l.id+'|'+st.id),head=el('article',{class:'card-block journal-pupil-card'},[el('p',{class:'profile-note',text:'Ученик '+(studentIndex+1)+' из '+list.length}),el('h2',{text:st.fullName}),el('p',{text:M.lessonLabel(l)+' · '+(topicsById.get(l.topicId)?.name||'Без темы')}),badgeFor(mark),warning(l,st.id),el('button',{type:'button',class:'btn primary wide',text:'Поставить или изменить отметку',onclick:()=>openMarkSheet(st.id,l.id,classId)}),el('button',{type:'button',class:'btn wide',text:'Карточка ученика',onclick:()=>openStudentSheet(st.id,classId)})]);
    const prev=el('button',{type:'button',class:'btn',text:'← Предыдущий',disabled:studentIndex===0,onclick:()=>nav(-1)}),next=el('button',{type:'button',class:'btn primary',text:'Следующий →',disabled:studentIndex===list.length-1,onclick:()=>nav(1)});
    cards.append(head,el('div',{class:'journal-card-nav'},[prev,next]),el('div',{class:'journal-card-list'},list.map((p,i)=>el('button',{type:'button',class:'btn wide'+(i===studentIndex?' primary':''),text:p.fullName+' · '+(M.lessonMarkText(marks.get(l.id+'|'+p.id))||'—'),onclick:()=>{studentIndex=i;draw();}}))));
   }
   lessonSelect.onchange=()=>{try{sessionStorage.setItem(storageKey,lessonSelect.value);}catch{}draw();};search.oninput=()=>{studentIndex=0;draw();};root.append(topbar,el('div',{class:'journal-card-select'},[lessonSelect]),cards);draw(markMap);return changedStudents=>{
    const date=M.todayIso(),index=store.attendanceContext(periodLessons,classId,date),next=journalAttendanceSnapshot(periodLessons,index.held,date);
    if(journalRefreshPlan(attendanceSnapshot,next,students,changedStudents,filters.status).rebuild)return false;
    attendanceSnapshot=next;draw(index.marks);
   };
  }

  /* ---- сетка ---- */
  const wrap = el('div', { class: 'grid-wrap journal-grid',tabindex:'0','data-density':readJournalDensity(),'aria-label':'Таблица журнала. Прокрутите для просмотра дат.' });
  let swipe;
  wrap.addEventListener('touchstart',event=>{
    swipe=null;
    if(event.touches.length!==1||wrap.scrollWidth<=wrap.clientWidth||!event.target.closest('table.journal'))return;
    const touch=event.touches[0];
    swipe={id:touch.identifier,x:touch.clientX,y:touch.clientY,left:wrap.scrollLeft,axis:null};
  },{passive:true});
  wrap.addEventListener('touchmove',event=>{
    if(!swipe||event.touches.length!==1){swipe=null;return;}
    const touch=event.touches[0];
    if(swipe.id!==touch.identifier){swipe=null;return;}
    const dx=touch.clientX-swipe.x,dy=touch.clientY-swipe.y;
    swipe.axis??=journalSwipeAxis(dx,dy);
    if(swipe.axis!=='x'||!event.cancelable)return;
    event.preventDefault();
    wrap.scrollLeft=swipe.left-dx;
  },{passive:false});
  for(const name of ['touchend','touchcancel'])wrap.addEventListener(name,()=>{swipe=null;},{passive:true});

  if (!lessons.length) {
    wrap.append(el('div', { class: 'empty' }, [
      el('div', { text: filteredView?'Нет уроков по выбранным фильтрам. Сбросьте фильтры.':`В периоде «${periodName(tr)}» (${M.fmtFull(tr.from)} – ${M.fmtFull(tr.to)}) уроков пока нет.` }),
      el('div', { style: 'margin-top:16px' }, [
        el('button', {
          class: 'btn primary', type: 'button', text: filteredView?'Сбросить фильтры':'Добавить уроки',
          onclick: () => filteredView?saveFilters({status:'all',from:'',to:'',query:''}):ctx.onOpenLessonPlanner(classId),
        }),
      ]),
    ]));
    root.append(topbar, wrap);
    return;
  }

  if (!students.length) {
    wrap.append(el('div', { class: 'empty' }, ['В классе нет учеников. Добавьте их в настройках класса.']));
    root.append(topbar, wrap);
    return;
  }

  const table = el('table', { class: 'journal',style:'--journal-lessons:'+lessons.length });
  const thead = el('thead');
  const headRow = el('tr'),lessonHeaders=new Map();
  function resizeColumns(marks){
    let extra=0;
    for(const lesson of lessons){
      let slots=1;
      for(const st of students)slots=Math.max(slots,badgesInLesson(marks.get(lesson.id+'|'+st.id)));
      const width=(slots-1)*38;
      extra+=width;
      lessonHeaders.get(lesson.id).style.setProperty('--journal-column-extra',width+'px');
    }
    table.style.setProperty('--journal-all-extra',extra+'px');
  }

  headRow.append(el('th', { class: 'col-num', text: '№' }));
  headRow.append(el('th', { class: 'col-name', text: 'Фамилия и имя' }));

  const scheduleByDate=new Map();
  for (const lesson of lessons) {
    const topic = topicsById.get(lesson.topicId);
    if(!scheduleByDate.has(lesson.date))scheduleByDate.set(lesson.date,store.scheduleForDate(lesson.date));
    const {date,time}=journalLessonHeading(lesson,scheduleByDate.get(lesson.date));
    const head=el('th', {
      class: 'col-lesson'+(lesson.date===today?' journal-today':''),
      title: topic ? topic.name : 'Тема не указана',
    }, [
      el('button',{type:'button',class:'journal-lesson-head','aria-label':'Изменить урок '+M.fmtFull(lesson.date)+(time==='—'?'':', '+time)+(lesson.slot==null?'':', урок №'+lesson.slot),title:topic?.name||'Без темы',onclick:()=>import('./lesson.js').then(m=>m.openLessonSheet(lesson.id,classId))},[
        el('span',{class:'date',text:date}),el('span',{class:'journal-lesson-time',text:time}),
      ]),
    ]);
    lessonHeaders.set(lesson.id,head);headRow.append(head);
  }
  resizeColumns(markMap);

  headRow.append(el('th', { class: 'col-sum', text: 'Средн.' }));
  headRow.append(el('th', { class: 'col-sum', text: 'Посещ.' }));

  thead.append(headRow);
  table.append(thead);

  const tbody = el('tbody');

  const rowByStudent = new Map(),cellBadges=new WeakMap(),cellCounts=new WeakMap();
  const studentById=new Map(students.map(s=>[s.id,s]));
  const attTitle=a=>'Проведено: '+a.held+'; будущих: '+a.future+'; не подтверждено уроков: '+a.unconfirmed+'; не отмечено: '+a.unknown+'; Н: '+a.absent+'; ОСВ: '+a.exempt;
  for (const st of students) {
    const tr_ = el('tr',{'data-name':st.fullName.toLocaleLowerCase('ru')});
    rowByStudent.set(st.id,tr_);

    tr_.append(el('td', { class: 'col-num', text: st.number ?? '' }));

    const activeEx = activeByStudent.get(st.id);
    const nameCell = el('td', { class: 'col-name' }, [
      el('button', { class:'name-cell',type:'button',text:M.surnameAndName(st.fullName),'aria-label':'Карточка ученика: '+st.fullName,title:st.fullName }),
    ]);
    if (activeEx) nameCell.firstChild.append(el('span', { class: 'ex-dot', title: M.exemptionLabel(activeEx) }));
    nameCell.addEventListener('click', () => openStudentSheet(st.id, classId));
    tr_.append(nameCell);

    for (const lesson of lessons) {
      const mark = markMap.get(`${lesson.id}|${st.id}`);

      const cell = el('td', {
        class: `cell ${mark ? 'filled' : ''}${lesson.date===today?' journal-today':''}`,
        'data-student': st.id,
        'data-lesson': lesson.id,
        tabindex:'-1','aria-label':st.fullName+' · '+M.lessonLabel(lesson)+' · '+labelMark(mark),
      }, [el('div', { class: 'cell-inner' }, [badgeFor(mark)])]);

      cellBadges.set(cell,badgeKey(mark));cellCounts.set(cell,badgesInLesson(mark));
      tr_.append(cell);
    }

    const avg = periodMarks(periodLessons,markMap,st.id);
    const att = attendanceIndex.forStudents([st]);

    tr_.append(el('td', { class: 'col-sum', text: avg === null ? '—' : M.fmtAvg(avg) }));
    tr_.append(el('td', {
      class: 'col-sum',
      title:attTitle(att),
      text: att.pct === null ? '—' : `${String(att.pct).replace('.', ',')}%`,
      style: att.pct !== null && att.pct < 80 ? `color: var(--mark-2)` : '',
    }));

    tbody.append(tr_);
  }

  table.append(tbody);
  // One delegated crosshair for mouse/pen or a visibly focused keyboard
  // cell. Mutate only the previous/new axes; never rebuild mark cells.
  let pointerCell=null,keyCell=null,guideCell=null,guideRow=null,guideColumn=-1;
  const guideTarget=node=>{
    const cell=node?.closest?.('td.cell');
    return cell&&tbody.contains(cell)&&!cell.parentElement.hidden?cell:null;
  };
  function drawGuide(){
    const cell=guideTarget(pointerCell)||guideTarget(keyCell);
    if(cell===guideCell)return;
    const row=cell?.parentElement||null,column=cell?.cellIndex??-1;
    guideCell?.classList.remove('journal-guide-active');
    if(row!==guideRow){
      guideRow?.classList.remove('journal-guide-row');
      row?.classList.add('journal-guide-row');
    }
    if(column!==guideColumn){
      if(guideColumn>=0){
        headRow.cells[guideColumn]?.classList.remove('journal-guide-column');
        for(const r of tbody.rows)r.cells[guideColumn]?.classList.remove('journal-guide-column');
      }
      if(column>=0){
        headRow.cells[column]?.classList.add('journal-guide-column');
        for(const r of tbody.rows)r.cells[column]?.classList.add('journal-guide-column');
      }
    }
    cell?.classList.add('journal-guide-active');
    guideCell=cell;guideRow=row;guideColumn=column;
  }
  const hovering=e=>e.pointerType==='mouse'||(e.pointerType==='pen'&&!e.buttons);
  tbody.addEventListener('pointerover',e=>{if(hovering(e)){pointerCell=guideTarget(e.target);drawGuide();}});
  tbody.addEventListener('pointerout',e=>{if(hovering(e)){pointerCell=guideTarget(e.relatedTarget);drawGuide();}});
  tbody.addEventListener('pointerleave',()=>{pointerCell=null;drawGuide();});
  tbody.addEventListener('pointercancel',()=>{pointerCell=null;drawGuide();});
  tbody.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'){pointerCell=null;keyCell=null;drawGuide();}});
  tbody.addEventListener('focusin',e=>{keyCell=e.target.matches?.(':focus-visible')?guideTarget(e.target):null;drawGuide();});
  tbody.addEventListener('focusout',e=>{keyCell=e.relatedTarget?.matches?.(':focus-visible')?guideTarget(e.relatedTarget):null;drawGuide();});
  // Delegate cell actions instead of allocating two listeners for every cell.
  // Keep native keyboard focus and identical click/keyboard behavior.
  let selecting=false,focusedCell=null,rangeAnchor=null;const chosenCells=new Set();
  const visibleRows=()=>[...tbody.rows].filter(row=>!row.hidden);
  const coordinates=(cell,rows)=>({row:rows.indexOf(cell.parentElement),col:cell.cellIndex-2});
  function roving(cell,focus=false){if(focusedCell)focusedCell.tabIndex=-1;focusedCell=cell||null;if(focusedCell){focusedCell.tabIndex=0;if(focus)focusedCell.focus();}}
  roving(tbody.querySelector('td.cell'));
  tbody.addEventListener('focusin',e=>{const cell=e.target.closest?.('td.cell');if(cell&&tbody.contains(cell)&&!cell.parentElement.hidden)roving(cell);});
  const selectionToggle=el('button',{type:'button',class:'btn small',text:'Выбрать ячейки','aria-pressed':'false'}),selectionApply=el('button',{type:'button',class:'btn small primary',text:'Изменить выбранные',disabled:true,hidden:true}),selectionStatus=el('span',{role:'status',class:'journal-count',hidden:true});
  function selectionDraw(){selectionToggle.setAttribute('aria-pressed',String(selecting));selectionToggle.textContent=selecting?'Отменить выбор':'Выбрать ячейки';selectionApply.hidden=selectionStatus.hidden=!selecting;selectionApply.disabled=!chosenCells.size;selectionStatus.textContent='Выбрано: '+chosenCells.size+' · Shift + стрелки / клик — прямоугольник';}
  function clearSelection(){for(const cell of chosenCells)cell.classList.remove('journal-selected');chosenCells.clear();rangeAnchor=null;selectionDraw();}
  function toggleCell(cell){if(chosenCells.has(cell)){chosenCells.delete(cell);cell.classList.remove('journal-selected');rangeAnchor=null;}else{if(chosenCells.size>=500)return ui.toast('Не более 500 ячеек');chosenCells.add(cell);cell.classList.add('journal-selected');rangeAnchor=cell;}selectionDraw();}
  function selectRange(anchor,target){
   const rows=visibleRows();let cells;
   try{cells=journalRectangle(coordinates(anchor,rows),coordinates(target,rows),rows.length,lessons.length).map(p=>rows[p.row].cells[p.col+2]);}catch(e){ui.toast(e.message);return false;}
   for(const cell of chosenCells)cell.classList.remove('journal-selected');chosenCells.clear();
   for(const cell of cells){chosenCells.add(cell);cell.classList.add('journal-selected');}
   rangeAnchor=anchor;selectionDraw();return true;
  }
  selectionToggle.onclick=()=>{selecting=!selecting;clearSelection();};selectionApply.onclick=()=>{if(!chosenCells.size)return;const cells=[...chosenCells].map(cell=>({student:studentById.get(cell.dataset.student),lesson:lessons.find(l=>l.id===cell.dataset.lesson)}));openJournalSelection(classId,cells,()=>{selecting=false;clearSelection();});};
  tools.append(selectionToggle,selectionApply,selectionStatus);
  tbody.addEventListener('click',e=>{const cell=e.target.closest?.('td.cell');if(!cell||!tbody.contains(cell))return;roving(cell,true);ui.haptic(6);if(selecting){if(e.shiftKey&&rangeAnchor)selectRange(rangeAnchor,cell);else toggleCell(cell);return;}openMarkSheet(cell.dataset.student,cell.dataset.lesson,classId);});
  tbody.addEventListener('keydown',e=>{if(e.key!=='Enter'&&e.key!==' ')return;const cell=e.target.closest?.('td.cell');if(!cell||!tbody.contains(cell))return;e.preventDefault();if(e.repeat)return;if(selecting){toggleCell(cell);return;}openMarkSheet(cell.dataset.student,cell.dataset.lesson,classId);});
  const filterStatus=el('p',{class:'empty',text:'Ученики не найдены',hidden:true});
  search.oninput=()=>{clearSelection();const q=search.value.trim().toLocaleLowerCase('ru');let count=0;for(const row of tbody.rows){row.hidden=!row.dataset.name.includes(q);if(!row.hidden)count++;}filterStatus.hidden=count!==0;drawGuide();if(!focusedCell||focusedCell.parentElement.hidden)roving(visibleRows()[0]?.querySelector('td.cell'));};
  wrap.append(table,filterStatus);
  wrap.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&selecting){e.preventDefault();selecting=false;clearSelection();return;}
   if(e.key==='Escape'&&wrap.classList.contains('journal-expanded')){e.preventDefault();wrap.querySelector('.journal-close-expanded')?.click();return;}
   const cell=e.target.closest?.('td.cell');if(!cell||!tbody.contains(cell)||e.altKey||((e.ctrlKey||e.metaKey)&&!['Home','End'].includes(e.key)))return;
   const rows=visibleRows(),p=coordinates(cell,rows),next=journalNavigation(p.row,p.col,rows.length,lessons.length,e.key,e.ctrlKey||e.metaKey);
   if(!next)return;e.preventDefault();const target=rows[next.row].cells[next.col+2];
   if(selecting&&e.shiftKey){if(!selectRange(rangeAnchor||cell,target))return;}
   else if(selecting)rangeAnchor=null;
   roving(target,true);
  });
  tools.append(el('button',{type:'button',class:'btn small',text:'Сегодня',onclick:()=>{const th=table.querySelector('th.journal-today');if(!th)return ui.toast('Сегодня нет урока в выбранном периоде');const left=th.getBoundingClientRect().left-wrap.getBoundingClientRect().left;wrap.scrollLeft+=left-(table.querySelector('.col-num').offsetWidth+table.querySelector('.col-name').offsetWidth);syncScroll();}}));
  const density=el('select',{'aria-label':'Масштаб журнала',class:'journal-density'},Object.entries(journalDensityLabels).map(([value,text])=>el('option',{value,text})));density.value=readJournalDensity();density.onchange=()=>{try{const value=saveJournalDensity(density.value);const left=wrap.scrollLeft;wrap.dataset.density=value;wrap.scrollLeft=left;syncScroll();}catch(e){density.value=readJournalDensity();ui.toast(e.message);}};tools.append(density);
  const full=el('button',{type:'button',class:'btn small',text:'Развернуть',onclick:()=>{wrap.classList.toggle('journal-expanded');if(wrap.classList.contains('journal-expanded')){const close=el('button',{type:'button',class:'btn wide journal-close-expanded',text:'Свернуть журнал',onclick:()=>{wrap.classList.remove('journal-expanded');close.remove();full.textContent='Развернуть';syncScroll();}});wrap.prepend(close);close.focus();}else wrap.querySelector('.journal-close-expanded')?.remove();full.textContent=wrap.classList.contains('journal-expanded')?'Свернуть':'Развернуть';syncScroll();}});tools.append(full);
  // Horizontal navigation is visible even when native scrollbars are hidden by the OS.
  const range=el('input',{type:'range',min:'0',max:'1000',step:'1',value:'0','aria-label':'Горизонтальная прокрутка журнала'});
  const left=el('button',{class:'icon-btn plain journal-scroll-prev',type:'button',title:'Предыдущие даты','aria-label':'Предыдущие даты'},[icon('back')]);
  const right=el('button',{class:'icon-btn plain journal-scroll-next',type:'button',title:'Следующие даты','aria-label':'Следующие даты'},[icon('chevron')]);
  const end=el('button',{class:'btn small journal-scroll-end',type:'button',text:'Итоги',title:'Показать последние уроки и итоговые колонки'});
  const maxScroll=()=>Math.max(0,wrap.scrollWidth-wrap.clientWidth);
  const syncScroll=()=>{const max=maxScroll();range.value=max?String(Math.round(wrap.scrollLeft/max*1000)):'0';};
  range.addEventListener('input',()=>{wrap.scrollLeft=maxScroll()*Number(range.value)/1000;});
  left.onclick=()=>{wrap.scrollLeft-=Math.max(80,wrap.clientWidth*.65);syncScroll();};
  right.onclick=()=>{wrap.scrollLeft+=Math.max(80,wrap.clientWidth*.65);syncScroll();};
  end.onclick=()=>{wrap.scrollLeft=maxScroll();syncScroll();};
  wrap.addEventListener('scroll',syncScroll,{passive:true});
  const scrollControls=el('div',{class:'journal-scroll-controls',role:'group','aria-label':'Перемещение по датам'},[left,range,right,end]);
  root.append(topbar,scrollControls,wrap);
  syncScroll();
  // Restore the visible slider after app.js restores scroll position on rerender.
  window.requestAnimationFrame?.(()=>{if(wrap.isConnected)syncScroll();});
  // При ручной отметке сохраняем DOM таблицы, прокрутку и остальные строки.
  return changedStudents => {
    const date=M.todayIso(),currentAttendance=store.attendanceContext(periodLessons,classId,date),latest=currentAttendance.marks;
    const next=journalAttendanceSnapshot(periodLessons,currentAttendance.held,date),plan=journalRefreshPlan(attendanceSnapshot,next,students,changedStudents,filters.status);
    if(plan.rebuild)return false;
    attendanceSnapshot=next;
    let needsResize=false;
    for (const id of plan.changed) {
      const row = rowByStudent.get(id);
      if (!row) continue;
      const cells = row.querySelectorAll('.cell');
      lessons.forEach((lesson,i) => {
        const mark = latest.get(lesson.id + '|' + id);
        const cell=cells[i],next=badgeKey(mark);
        if(cellBadges.get(cell)===next) return;
        const old=cell.getAttribute('aria-label'),slots=badgesInLesson(mark);
        if(Math.max(1,slots)!==Math.max(1,cellCounts.get(cell)))needsResize=true;
        cellCounts.set(cell,slots);
        cellBadges.set(cell,next);cell.classList.toggle('filled',Boolean(mark));
        cell.firstChild.replaceChildren(badgeFor(mark));
        cell.setAttribute('aria-label',studentById.get(id).fullName+' · '+M.lessonLabel(lesson)+' · '+labelMark(mark));
        if(old!==cell.getAttribute('aria-label'))animateOnce(cell.firstChild,'pulse',{duration:180});
      });
      const avg = row.querySelector('.col-sum');
      const whole=periodMarks(periodLessons,latest,id);avg.textContent = whole===null?'—':M.fmtAvg(whole);
    }
    if(needsResize){resizeColumns(latest);syncScroll();}
    for(const id of plan.rows){
      const attendance=rowByStudent.get(id).querySelectorAll('.col-sum')[1];
      const att=currentAttendance.forStudents([studentById.get(id)]);
      attendance.title=attTitle(att);
      attendance.textContent=att.pct===null?'—':String(att.pct).replace('.',',')+'%';
      attendance.style.color=att.pct!==null&&att.pct<80?'var(--mark-2)':'';
    }
  };
}

/* ---------- шторка отметки ---------- */

/**
 * Шторка ячейки. Главная логика: выбор значения, затем — при ОСВ — второй шаг со сроком.
 */
export function openMarkSheet(studentId, lessonId, classId) {
  const student = store.state.students.find((s) => s.id === studentId);
  const lesson = store.state.lessons.find((l) => l.id === lessonId);
  if (!student || !lesson) return;

  const existing = store.state.marks.find((m) => m.lessonId === lessonId && m.studentId === studentId) || null;
  const exemption = store.activeExemption(studentId, lesson.date);

  const sheet = el('div');

  const header = el('div', {}, [
    el('h2', { text: M.shortName(student.fullName) }),
    el('div', { class: 'sub', text: `${M.lessonLabel(lesson)} · ${topicName(lesson.topicId)}` }),
  ]);
  sheet.append(header,warning(lesson,studentId),el('button',{type:'button',class:'btn wide',text:'История изменения оценки',onclick:()=>openGradeHistory(studentId,{lessonId},()=>openMarkSheet(studentId,lessonId,classId))}));

  if (exemption) {
    sheet.append(el('div', {
      class: 'compare-line',
      style: 'margin-top:0;margin-bottom:12px',
      text: `Ученик освобождён: ${M.exemptionLabel(exemption)}${exemption.reason ? ` (${exemption.reason})` : ''}`,
    }));
  }

  const grades=M.ordinaryLessonGrades(existing),modeLabel=el('p',{class:'sub',role:'status',text:grades.length?'Выберите оценку или добавьте ещё одну.':'Выберите оценку.'});
  let gradeEdit=null;
  const choose=(action,index)=>{gradeEdit={action,index,expected:grades[index]};modeLabel.textContent=action==='append'?'Выберите дополнительную оценку.':'Выберите новую оценку вместо '+grades[index]+'.';};
  if(existing)sheet.append(badgeFor(existing));
  if(grades.length){
    sheet.append(el('div',{class:'journal-grade-tools'},[
      grades.length<M.MAX_LESSON_GRADES?el('button',{type:'button',class:'btn primary',text:'+ Оценка',onclick:()=>choose('append')}):null,
      el('details',{},[el('summary',{text:'Изменить или удалить оценку'}),...grades.map((v,index)=>el('div',{class:'journal-grade-row'},[
        el('span',{text:(index+1)+'. Оценка '+v}),
        el('button',{type:'button',class:'btn small',text:'Изменить','aria-label':'Изменить оценку '+(index+1),onclick:e=>{choose('replace',index);e.currentTarget.closest('details').open=false;}}),
        el('button',{type:'button',class:'btn small',text:'Удалить','aria-label':'Удалить оценку '+(index+1),onclick:()=>applyAndClose({gradeEdit:{action:'remove',index,expected:v}})})
      ]))])
    ]));
  }
  sheet.append(modeLabel);
  sheet.append(el('div', { class: 'sheet-buttons' }, [
    ...[5, 4, 3, 2, 1].map((v) => el('button', {
      type: 'button', class: `v${v} ${existing?.value === String(v) ? 'on' : ''}`, text: String(v),
      onclick: () => applyAndClose({ value: String(v), flag: null, gradeEdit }),
    })),
    el('button', {
      type: 'button', class: `osv ${M.hasOsv(existing) && !existing?.value ? 'on' : ''}`, text: 'ОСВ',
      onclick: () => showOsvStep(sheet, student, lesson, existing, exemption),
    }),
    el('button', {
      type: 'button', class: `absent ${existing?.flag === 'Н' ? 'on' : ''}`, text: 'Н',
      onclick: () => handleAbsent(student, lesson, exemption, existing),
    }),
    el('button',{
      type:'button',class:'journal-uniform-button'+(existing?.uniform?' on':''),text:'Ф',
      'aria-label':'Ф — забыл форму',disabled:Boolean(existing?.uniform||existing?.flag==='Н'||M.hasOsv(existing)||exemption),
      onclick:()=>applyAndClose({uniform:true})
    }),
    el('button', {
      type: 'button', class: 'm small-label', text: 'Нагрузка',
      onclick: () => {
        ui.closeSheet();
        import('./participation.js').then(m => m.openParticipation(studentId, lesson.id));
      },
    }),
    el('button', {
      type: 'button', class: 'clear-cell', text: '✕','aria-label':'Очистить ячейку',
      onclick: async () => {
        if((grades.length>1||existing?.uniform)&&!await ui.confirmDialog({title:'Очистить ячейку?',text:'Удалятся все оценки и отметки этого ученика за урок.',ok:'Очистить',danger:true}))return;
        await applyAndClose({value:null,flag:null});
      },
    }),
  ]));
  if(!existing?.uniform&&existing?.flag!=='Н'&&!M.hasOsv(existing)&&!exemption)sheet.append(el('p',{class:'sub',text:'Ф: первый случай в учебном году без оценки, повторный — 2.'}));

  if(existing?.uniform)sheet.append(el('div',{class:'actions'},[
    el('button',{type:'button',class:'btn small',text:'Убрать Ф',onclick:()=>applyAndClose({uniform:false})}),
    el('button',{type:'button',class:'btn small',text:'Пересчитать Ф',onclick:async()=>{
      if(!await ui.confirmDialog({title:'Пересчитать отметки «Ф»?',text:'Только для этого ученика за учебный год: самый ранний урок остаётся без двойки. Обычные оценки не изменятся.',ok:'Пересчитать'}))return;
      await applyAndClose({recheckUniform:true});
    }})
  ]));
  // Вес первой оценки — для режима B «средневзвешенное»
  if (store.state.settings.rules.mode === 'B' && existing?.value) {
    const wRow = el('div', { class: 'preset-chips' }, [
      el('button', {
        type: 'button', class: existing.weight === 2 ? '' : 'active', text: 'обычная',
        onclick: async () => { await store.setMarkWeight(studentId, lessonId, 1); ui.closeSheet(); },
      }),
      el('button', {
        type: 'button', class: existing.weight === 2 ? 'active' : '', text: 'вес 2 (норматив)',
        onclick: async () => { if (!checkGrade(lesson,studentId)) return; await store.setMarkWeight(studentId, lessonId, 2); ui.closeSheet(); },
      }),
    ]);
    sheet.append(el('div', { class: 'sub', style: 'margin-top:14px;margin-bottom:0', text: grades.length>1?'Вес первой оценки':'Вес оценки' }), wRow);
  }

  const actions = el('div', { class: 'actions' }, [
    el('button', {
      class: 'btn small', type: 'button', text: 'Изменить дату или тему урока',
      onclick: () => {
        ui.closeSheet();
        import('./lesson.js').then((m) => m.openLessonSheet(lessonId, classId));
      },
    }),
  ]);
  sheet.append(actions);

  ui.openSheet(sheet);

  async function applyAndClose(vals) {
    if (vals.value && !checkGrade(lesson,studentId)) return;
    if(sheet.dataset.saving)return;
    sheet.dataset.saving='1';
    try{
      const {mark,undo}=await store.setMark(studentId,lessonId,vals);
      ui.closeSheet();
      ui.haptic(10);
      if(vals.recheckUniform){ui.toast('Отметки «Ф» проверены');return;}
      ui.toast(vals.uniform===true?(mark?.uniform==='penalty'?'Повтор: поставлена 2 с подписью «Ф»':'Ф сохранена, без оценки'):'Сохранено',ui.undoAction({undo}));
    }catch(error){ui.toast(error.message);}
    finally{delete sheet.dataset.saving;}
  }

  /** Обработка «Н» с учётом освобождения: требуется подтверждение. */
  async function handleAbsent(st, ls, ex, cur) {
    if (M.hasOsv(cur) || M.exemptionCovers(ex, ls.date)) {
      const ok = await ui.confirmDialog({
        title: 'Ученик освобождён',
        text: 'Отметить отсутствие на этом уроке? В журнале сохранятся ОСВ и Н.',
        ok: 'Отметить Н',
        danger: true,
      });
      if (!ok) return;
      const { undo } = await store.setMark(studentId, lessonId, { flag: 'Н' });
      ui.closeSheet();
      ui.toast('Отмечено: ОСВ + Н', ui.undoAction({undo}));
      return;
    }
    if((grades.length>1||cur?.uniform)&&!await ui.confirmDialog({title:'Отметить отсутствие?',text:'Оценки и отметка «Ф» этого ученика за урок будут сняты.',ok:'Поставить Н',danger:true}))return;
    await applyAndClose({ value: null, flag: 'Н' });
  }
}

function topicName(topicId) {
  const t = store.state.topics.find((x) => x.id === topicId);
  return t ? t.name : 'тема не указана';
}

/* ---------- второй шаг ОСВ: срок освобождения ---------- */

/**
 * Второй экран шторки: «На какой срок?».
 * Режимы: только этот урок / до даты / бессрочно.
 */
function showOsvStep(sheet, student, lesson, existing, activeEx) {
  sheet.innerHTML = '';
  sheet.append(
    el('h2', { text: 'ОСВ — на какой срок?' }),
    el('div', { class: 'sub', text: `${M.shortName(student.fullName)} · урок ${M.lessonLabel(lesson)}` }),
  );

  const modeRow = el('div', { class: 'actions', style: 'margin-top:0' });
  const step2 = el('div');
  sheet.append(modeRow, step2);

  if (activeEx) {
    sheet.insertBefore(el('div', {
      class: 'compare-line',
      text: `Уже есть освобождение: ${M.exemptionLabel(activeEx)}. Новое заменит его для этого периода.`,
    }), modeRow);
  }

  /** Вариант 1: только этот урок — запись mark, exemption не создаётся. */
  modeRow.append(el('button', {
    class: 'btn wide', type: 'button', text: 'Только этот урок',
    onclick: async () => {
      const { mark, undo } = await store.setMark(student.id, lesson.id, { value: null, flag: 'ОСВ' });
      ui.closeSheet();
      ui.toast('ОСВ на один урок', ui.undoAction({undo}));
    },
  }));

  /** Вариант 3: бессрочно. */
  modeRow.append(el('button', {
    class: 'btn wide', type: 'button', text: 'Бессрочно (до конца года)',
    onclick: () => applyExemption(lesson.date, null),
  }));

  /** Вариант 2: до даты — раскрываем пикер с пресетами. */
  const toDateBtn = el('button', {
    class: 'btn wide primary', type: 'button', text: 'До даты…',
    onclick: () => buildDateStep(),
  });
  modeRow.append(toDateBtn);

  function buildDateStep() {
    step2.innerHTML = '';
    const tr = store.currentTrimester();
    const presets = [
      { label: '1 урок', days: null, date: nextLessonDate(lesson.date) },
      { label: '1 неделя', days: 7, date: M.addDays(lesson.date, 7) },
      { label: '2 недели', days: 14, date: M.addDays(lesson.date, 14) },
      { label: 'до конца триместра', days: null, date: tr.to },
      { label: 'до конца года', days: null, date: store.state.settings.year.to },
      { label: 'выбрать дату', days: null, date: null },
    ];

    let chosen = M.addDays(lesson.date, 7);
    const dateInput = el('input', { type: 'date', value: chosen, min: lesson.date });

    const chips = el('div', { class: 'preset-chips' },
      presets.map((p) => el('button', {
        type: 'button',
        class: p.date === chosen ? 'active' : '',
        text: p.label,
        onclick: (e) => {
          if (p.label === 'выбрать дату') {
            chips.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
            e.currentTarget.classList.add('active');
            dateInput.focus();
            try { dateInput.showPicker?.(); } catch { /* необязательно */ }
            return;
          }
          chosen = p.date;
          dateInput.value = p.date;
          chips.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
          e.currentTarget.classList.add('active');
        },
      })));

    step2.append(
      el('div', { class: 'sub', style: 'margin-top:16px;margin-bottom:0', text: 'Освобождение до:' }),
      chips,
      el('label', { class: 'field', style: 'margin-top:12px' }, [dateInput]),
      el('div', { class: 'actions' }, [
        el('button', {
          class: 'btn primary wide', type: 'button', text: 'Поставить освобождение',
          onclick: () => applyExemption(lesson.date, dateInput.value || chosen),
        }),
        el('button', {
          class: 'btn wide', type: 'button', text: 'Назад',
          onclick: () => showOsvStep(sheet, student, lesson, existing, activeEx),
        }),
      ]),
    );
    setTimeout(() => { try { dateInput.showPicker?.(); } catch { /* Safari может не дать */ } }, 220);
  }

  async function applyExemption(from, to) {
    const affected = store.countOsvAffected(student.id, from, to, activeEx?.id);
    if (affected > 0 && activeEx) {
      const ok = await ui.confirmDialog({
        title: 'Сократить освобождение?',
        text: `Будет удалено ${affected} отметок ОСВ за период. Продолжить?`,
        ok: 'Продолжить',
      });
      if (!ok) return;
    }

    try {
      let result;
      if (activeEx) {
        result = await store.updateExemption(activeEx.id, { dateFrom: from, dateTo: to });
      } else {
        result = await store.addExemption({ studentId: student.id, dateFrom: from, dateTo: to, reason: '' });
      }
      ui.closeSheet();
      ui.haptic(12);
      ui.toast(to === null ? 'Освобождение до конца года' : `Освобождение до ${M.fmtFull(to)}`, ui.undoAction(result));
    } catch (err) {
      ui.toast('Не удалось сохранить: ' + err.message);
    }
  }
}

/** Ближайшая дата урока после указанной (для пресета «1 урок»). */
function nextLessonDate(afterIso) {
  const lessons = store.lessonsOfClass(store.state.currentClassId).filter((l) => l.date > afterIso);
  return lessons.length ? lessons[0].date : afterIso;
}

/* ---------- шторка ученика ---------- */

export async function openStudentSheet(studentId, classId, periodId) {
  const student = store.state.students.find((s) => s.id === studentId);
  if (!student || student.classId!==classId) return;
  const exs = store.exemptionsOfStudent(studentId).sort((a, b) => a.dateFrom.localeCompare(b.dateFrom));

  const period=store.state.settings.trimesters.find(t=>t.id===periodId)||store.currentTrimester();
  const today=M.todayIso();
  const analytics=schoolAnalytics(classId,period.from,period.to,studentId,today);
  const row=analytics.rows[0],att=row.att;
  const results=store.state.normResults.filter(r=>r.studentId===studentId&&M.inRange(r.date,period.from,period.to)&&r.date<=today);
  const completed=results.filter(r=>r.status==='done'),restricted=results.filter(r=>r.status==='restricted');
  const changePeriod=el('select',{'aria-label':'Учебный период ученика'},store.state.settings.trimesters.map(t=>el('option',{value:t.id,text:periodName(t)+' · '+M.fmtFull(t.from)+' — '+M.fmtFull(t.to)})));
  changePeriod.value=period.id;
  changePeriod.onchange=()=>openStudentSheet(studentId,classId,changePeriod.value);
  const back=()=>openStudentSheet(studentId,classId,period.id);
  const cls=store.state.classes.find(c=>c.id===classId);
  const sheet = el('div', {class:'student-profile coach-stack'}, [
    el('div',{class:'profile-avatar',text:student.number??'—','aria-hidden':'true'}),
    el('h2', { text: student.fullName }),
    el('div', { class: 'sub', text: (cls?.name||'')+' · № '+(student.number??'—')+' в списке' }),
    el('label',{class:'field'},[el('span',{text:'Учебный период'}),changePeriod]),
  ]);

  sheet.append(dashboardHeading(periodName(period)),
    el('div',{class:'dashboard-metrics'},[
      metric('Средняя оценка',row.mean==null?'—':M.fmtAvg(row.mean),'journal'),
      metric('Посещаемость',att.pct==null?'—':att.pct+'%','check'),
      metric('Оценок',row.count,'chart'),
      metric('Попыток нормативов',completed.length,'quick'),
      metric('Итоговая оценка',row.final??'—','journal')]),
    el('div',{class:'profile-note',text:'Проведено уроков: '+att.held+' · не отмечено: '+att.unknown+' · отсутствия: '+att.absent+' · ОСВ: '+att.exempt}),
    dashboardHeading('Динамика оценок','Среднее по месяцам; месяцы без оценок не считаются нулём.'),
    trendChart(analytics.trend.map(r=>({date:r.month,value:r.mean})),{min:1,max:5,label:'Средняя оценка',unit:'балл'}),
    ...analytics.trend.filter(r=>r.count>0).map(r=>el('p',{class:'profile-note',text:r.month+' · '+M.fmtAvg(r.mean)+' · оценок '+r.count})),
    dashboardHeading('Нормативы за период','Записанные попытки, не список обязательных нормативов.'),
    el('p',{class:'profile-note',text:'Выполненных попыток: '+completed.length+' · не выполнялись по ограничениям: '+restricted.length}));
  const normRows=results.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(r=>el('div',{class:'profile-result'},[
    el('strong',{text:r.definition?.name||'Норматив'}),
    el('span',{text:M.fmtFull(r.date)+' · '+(r.status==='restricted'?'Не выполнялся по ограничению':(r.value??'—')+' '+(r.definition?.unit||'')+' · оценка '+(r.grade??'—'))})]));
  sheet.append(...normRows.slice(0,10));
  if(normRows.length>10)sheet.append(el('details',{},[el('summary',{text:'Ещё попыток: '+(normRows.length-10)}),...normRows.slice(10)]));
  if(!normRows.length)sheet.append(el('p',{text:'Нет результатов за выбранный период.'}));
  sheet.append(dashboardHeading('Участие и ограничения'));
  sheet.append(el('button',{class:'btn wide',type:'button',text:'История оценок',onclick:()=>openGradeHistory(studentId,{},back)}));
  sheet.append(el('button',{class:'btn wide',type:'button',text:'Паспорт физической подготовки',onclick:()=>openPassport(studentId,back)}));
  sheet.append(el('button',{class:'btn wide',type:'button',text:'Спортивные достижения',onclick:()=>openAchievements({area:'school',subjectType:'student',subjectId:lineageOf(student)},back)}));
  sheet.append(el('button',{class:'btn',type:'button',text:'Группа здоровья и ограничения',onclick:() => openHealth(studentId)}));
  if (exs.length) {
    const block = el('div', { class: 'card-block', style: 'margin-top:8px' }, [
      el('div', { class: 'head', text: 'Освобождения' }),
    ]);
    for (const ex of exs) {
      block.append(el('div', { class: 'row-item' }, [
        el('div', { class: 'label' }, [
          el('div', { text: M.exemptionLabel(ex), style: 'font-size:14px' }),
          el('div', { text: ex.reason || 'без причины', style: 'font-size:12px;color:var(--text-3)' }),
        ]),
        el('button', {
          class: 'btn small danger', type: 'button', text: 'Снять',
          onclick: async () => {
            const n = store.countOsvAffected(studentId,null,null,ex.id);
            const ok = await ui.confirmDialog({
              title: 'Снять освобождение?',
              text: n ? `Будет удалено ${n} отметок ОСВ, проставленных автоматически. Оценки не пострадают.` : 'Автоматических отметок ОСВ нет.',
              ok: 'Снять', danger: true,
            });
            if (!ok) return;
            const result = await store.removeExemption(ex.id);
            ui.closeSheet();
            ui.toast('Освобождение снято', ui.undoAction(result));
          },
        }),
      ]));
    }
    sheet.append(block);
  }

  sheet.append(el('div', { class: 'actions' }, [
    el('button', {
      class: 'btn wide', type: 'button', text: 'Добавить освобождение',
      onclick: () => openAddExemptionSheet(studentId),
    }),
    el('button', {
      class: 'btn wide', type: 'button', text: 'Переименовать / изменить №',
      onclick: async () => {
        const name = await ui.promptDialog({ title: 'ФИО', value: student.fullName, ok: 'Сохранить' });
        if (name === null) return;
        const num = await ui.promptDialog({
          title: 'Номер в списке', value: String(student.number ?? ''),
          ok: 'Сохранить',
        });
        if (num === null) return;
        await store.updateStudent(studentId, {
          fullName: name.trim() || student.fullName,
          number: Number(num) || student.number,
        });
        ui.closeSheet();
        ui.toast('Данные ученика обновлены');
      },
    }),
    el('button', {
      class: 'btn wide danger', type: 'button', text: 'Удалить ученика',
      onclick: async () => {
        const ok = await ui.confirmDialog({
          title: `Удалить ${M.shortName(student.fullName)}?`,
          text: 'Вместе с учеником удалятся все его оценки, отметки посещаемости, освобождения и месячные отметки. Действие необратимо.',
          ok: 'Удалить', danger: true,
        });
        if (!ok) return;
        await store.deleteStudent(studentId);
        ui.closeSheet();
        ui.toast('Ученик удалён');
      },
    }),
  ]));

  ui.openSheet(sheet);
}

/** Шторка добавления освобождения для ученика (когда урок не выбран). */
export function openAddExemptionSheet(studentId) {
  const student = store.state.students.find((s) => s.id === studentId);
  if (!student) return;
  const today = M.todayIso();
  const fromInput = el('input', { type: 'date', value: today });
  const toInput = el('input', { type: 'date', value: M.addDays(today, 14), min: today });
  const reasonInput = el('input', { type: 'text', placeholder: 'например: справка после ОРВИ' });

  const sheet = el('div', {}, [
    el('h2', { text: 'Освобождение' }),
    el('div', { class: 'sub', text: student.fullName }),
    el('label', { class: 'field' }, [el('span', { text: 'С даты' }), fromInput]),
    el('label', { class: 'field' }, [el('span', { text: 'По дату (оставьте пустым — бессрочно)' }), toInput]),
    el('label', { class: 'field' }, [el('span', { text: 'Причина' }), reasonInput]),
    el('div', { class: 'actions' }, [
      el('button', {
        class: 'btn primary wide', type: 'button', text: 'Сохранить',
        onclick: async () => {
          const to = toInput.value || null;
          if (to && to < fromInput.value) { ui.toast('Дата окончания раньше начала'); return; }
          const { changed } = await store.addExemption({
            studentId, dateFrom: fromInput.value, dateTo: to, reason: reasonInput.value.trim(),
          });
          ui.closeSheet();
          ui.toast(changed ? `Готово: отмечено ${changed} уроков` : 'Освобождение сохранено');
        },
      }),
      el('button', {
        class: 'btn wide', type: 'button', text: 'Сделать бессрочным',
        onclick: async () => {
          await store.addExemption({ studentId, dateFrom: fromInput.value, dateTo: null, reason: reasonInput.value.trim() });
          ui.closeSheet();
          ui.toast('Освобождение до конца года');
        },
      }),
    ]),
  ]);

  ui.openSheet(sheet);
}

/* ---------- быстрый ввод на один урок ---------- */

/**
 * Режим «на один урок»: список всех учеников класса крупными строками
 * с сегмент-контролом 1–5 / ОСВ / М / Н. Для ввода прямо в спортзале.
 */
export function openQuickEntrySheet(classId, initialDate) {
  const students = store.studentsOfClass(classId);
  const cls = store.state.classes.find((c) => c.id === classId);
  if (!students.length) { ui.toast('В классе нет учеников'); return; }

  const classLessons = store.lessonsOfClass(classId);
  let currentDate = initialDate || (classLessons.length ? classLessons[classLessons.length - 1].date : M.todayIso());

  const sheet = el('div');
  const headerWrap = el('div');
  const listWrap = el('div', { class: 'quick-list' });
  const search = el('input',{type:'search',placeholder:'Найти ученика','aria-label':'Найти ученика'});
  const status = el('div',{class:'quick-status',role:'status','aria-live':'polite'});
  const topicLine = el('div',{class:'quick-topic'});
  sheet.append(headerWrap,topicLine,search,status,listWrap);
  const filter = () => {
    const query = search.value.trim().toLocaleLowerCase('ru');
    for (const row of listWrap.querySelectorAll('.quick-row')) row.hidden = !row.dataset.name.includes(query);
  };
  search.addEventListener('input',filter);

  async function ensureLesson() {
    const rows=store.lessonsOfClass(classId).filter(l=>l.date===currentDate);
    if(lesson&&rows.some(l=>l.id===lesson.id))return lesson;
    if(rows.length===1)return rows[0];
    if(rows.length>1)throw Error('Выберите конкретный урок');
    return store.addLesson(classId,currentDate);
  }

  let lesson = classLessons.find((l) => l.date === currentDate) || null;

  function drawHeader() {
    headerWrap.innerHTML = '';
    const input = el('input', { type: 'date', value: currentDate, max: store.state.settings.year.to });
    input.addEventListener('change', async () => {
      if (!input.value || input.value > store.state.settings.year.to) { input.value = currentDate; return; }
      const previous = currentDate;
      currentDate = input.value;lesson=store.lessonsOfClass(classId).find(l=>l.date===currentDate)||null;
      input.disabled = true;
      try { lesson = await ensureLesson(); drawHeader();draw(); }
      catch { currentDate = previous; input.value = previous; ui.toast('Не удалось открыть урок'); }
      finally { input.disabled = false; }
    });

    headerWrap.append(
      el('h2', { text: 'Быстрый ввод' }),
      el('div', { class: 'sub', text: `${cls ? cls.name : ''} · ${students.length} учеников` }),
      el('label', { class: 'field' }, [el('span', { text: 'Дата урока' }), input]),
    );
    const rows=store.lessonsOfClass(classId).filter(l=>l.date===currentDate);
    if(rows.length>1){const choice=el('select',{'aria-label':'Урок на выбранную дату'},rows.map(l=>el('option',{value:l.id,text:M.lessonLabel(l)})));choice.value=lesson?.id||rows[0].id;choice.onchange=()=>{lesson=rows.find(l=>l.id===choice.value);draw();};headerWrap.append(el('label',{class:'field'},['Урок',choice]));}
  }

  function draw() {
    const topic = store.state.topics.find(t => t.id === lesson?.topicId);
    topicLine.textContent = topic ? topic.name : 'Тема КТП не указана';
    listWrap.replaceChildren(warning(lesson || {classId,date:currentDate},null,() => { draw(); ui.openSheet(sheet); }));
    const markMap = store.markMap(classId);
    for (const st of students) listWrap.append(buildRow(st,markMap));
    filter();
  }

  function buildRow(st,markMap) {
      const key = lesson ? `${lesson.id}|${st.id}` : null;
      const mark = key ? markMap.get(key) : null;
      const ex = lesson ? store.activeExemption(st.id, lesson.date) : null;

      const row = el('div', { class: 'quick-row', 'data-name':st.fullName.toLocaleLowerCase('ru') });
      row.append(el('div', { class: 'who' }, [
        el('span', { class: 'n', text: st.number ?? '' }),
        el('span', { class: 'fio', text: M.shortName(st.fullName) }),
      ]));

      if (ex && !mark) {
        row.append(el('span', { class: 'hint', text: `освобождён: ${M.exemptionLabel(ex)}` }));
      }

      const btns = el('div', { class: 'mark-buttons' });
      const set = async (value, flag, uniform) => {
        if (!lesson) lesson = await ensureLesson();
        if (value && !checkGrade(lesson,st.id)) return;
        if (flag === 'Н' && (M.hasOsv(mark) || ex) && !window.confirm('Отметить отсутствие вместе с ОСВ?')) return;
        for (const button of btns.querySelectorAll('button')) button.disabled = true;
        status.textContent = 'Сохранение…';
        try {
          await store.setMark(st.id, lesson.id, {value,flag,uniform});
          ui.haptic(8);
          row.replaceWith(buildRow(st,store.markMap(classId)));
          filter();
          status.textContent = 'Сохранено';
        } catch { status.textContent = 'Не удалось сохранить отметку'; }
        finally { for (const button of btns.querySelectorAll('button')) button.disabled = false; }
      };

      [5, 4, 3, 2, 1].forEach((v) => {
        btns.append(el('button', {
          type: 'button',
          class: `v${v} ${mark?.value === String(v) && !mark.flag ? 'on' : ''}`,
          text: String(v),
          onclick: () => set(String(v), null),
        }));
      });
      btns.append(el('button', {
        type: 'button', class: `osv small-label ${M.hasOsv(mark) ? 'on' : ''}`, text: 'ОСВ',
        onclick: () => set(null, 'ОСВ'),
      }));
      btns.append(el('button',{
        type:'button',class:'journal-uniform-button'+(mark?.uniform?' on':''),text:mark?.uniform==='penalty'?'2 · Ф':'Ф','aria-label':'Ф — забыл форму',
        disabled:Boolean(mark?.uniform||mark?.flag==='Н'||M.hasOsv(mark)||ex),onclick:()=>set(null,null,true)
      }));
      btns.append(el('button', {
        type: 'button', class: 'm small-label', text: 'Нагрузка',
        onclick: async () => {
          try {
            if (!lesson) lesson = await ensureLesson();
            const m = await import('./participation.js');
            m.openParticipation(st.id, lesson.id);
          } catch { ui.toast('Не удалось открыть урок'); }
        },
      }));
      btns.append(el('button', {
        type: 'button', class: `absent ${mark?.flag === 'Н' ? 'on' : ''}`, text: 'Н',
        onclick: () => set(null, 'Н'),
      }));

      row.append(btns);
      return row;
  }

  return (async () => {
    try {
      lesson = await ensureLesson();
      drawHeader();
      draw();
      ui.openSheet(sheet);
    } catch { ui.toast('Не удалось открыть урок'); }
  })();
}

function journalPreviewLabel(lesson){return M.lessonLabel(lesson)+' · '+(store.state.topics.find(t=>t.id===lesson.topicId)?.name||'Без темы');}
/** Explicit start cell, local TSV preview, then transactional write. */
export function openJournalPaste(classId,students,lessons){
 if(!students.length||!lessons.length)return ui.toast('Нет видимых учеников или уроков');
 const select=(label,rows)=>el('select',{'aria-label':label},rows.map(([value,text])=>el('option',{value,text}))),field=(title,node)=>el('label',{class:'field'},[title,node]);
 const pupil=select('Начальный ученик',students.map(s=>[s.id,s.fullName])),lesson=select('Начальный урок',lessons.map(l=>[l.id,M.lessonLabel(l)])),source=el('textarea',{rows:6,maxlength:20000,placeholder:'5\t4\tН\n3\t5\t4','aria-label':'Блок оценок TSV'}),preview=el('div',{role:'status','aria-live':'polite'});let planned=null,busy=false;
 const apply=el('button',{type:'button',class:'btn primary wide',text:'Записать блок',disabled:true,onclick:async()=>{if(!planned||busy)return;const snapshot=planned;busy=true;apply.disabled=true;try{if(!await ui.confirmDialog({title:'Записать оценки?',text:'Отметок: '+snapshot.entries.length+'. Существующие ячейки не перезаписываются. Подтвердите участие и ограничения нагрузки для всех выбранных уроков.',ok:'Записать'}))return;if(!preview.isConnected||planned!==snapshot)return;const n=await store.applyJournalPaste(classId,snapshot.entries,true,{requireLessonSnapshot:true});ui.closeSheet();ui.toast('Записано отметок: '+n);}catch(e){preview.replaceChildren(el('p',{text:e.message}));planned=null;}finally{busy=false;apply.disabled=!planned;}}});
 const invalidate=()=>{planned=null;preview.replaceChildren();apply.disabled=true;};pupil.onchange=lesson.onchange=source.oninput=invalidate;
 const inspect=el('button',{type:'button',class:'btn wide',text:'Предпросмотр',onclick:()=>{invalidate();try{const plan=planJournalPaste(source.value,students,lessons,{studentId:pupil.value,lessonId:lesson.value}),marks=store.markMap(classId),byLesson=new Map(),parts=new Map(store.state.participation.map(p=>[p.lessonId+'|'+p.studentId,p])),blocked=[];for(const e of plan.entries){const l=lessons.find(x=>x.id===e.lessonId);e.expectedLesson=store.journalLessonSnapshot(l);if(!byLesson.has(l.id)){const check=store.lessonCheck(l);byLesson.set(l.id,new Set([...check.matches,...check.potentialMatches].map(m=>m.studentId)));}const reason=l.date>M.todayIso()?'Будущий урок':store.lessonBatchReason(e.value==='Н'?'absent':'grade',marks.get(e.lessonId+'|'+e.studentId),parts.get(e.lessonId+'|'+e.studentId),!!store.activeExemption(e.studentId,l.date),byLesson.get(l.id).has(e.studentId));if(reason)blocked.push(e.studentName+' · '+M.lessonLabel(l)+' · '+reason);}
  preview.append(el('p',{text:plan.rows+' строк × '+plan.columns+' столбцов · '+plan.entries.length+' отметок'}),...plan.entries.map(e=>el('p',{text:e.studentName+' · '+journalPreviewLabel(lessons.find(l=>l.id===e.lessonId))+' → '+e.value})));if(blocked.length){preview.prepend(el('p',{class:'profile-note',text:'Весь блок заблокирован: '+blocked.join('; ')}));return;}planned=plan;apply.disabled=false;}catch(e){preview.replaceChildren(el('p',{text:e.message}));}}});
 ui.openSheet(el('div',{class:'coach-stack'},[el('h2',{text:'Вставка блока оценок'}),el('p',{text:'Скопируйте прямоугольный блок без заголовков из электронной таблицы. Порядок — видимые ученики и уроки. Пустые ячейки пропускаются. Допустимы 1–5 и Н. Существующие отметки не заменяются.'}),field('Начальная строка',pupil),field('Начальный столбец',lesson),source,inspect,preview,apply]));
}

/** Explicit selected-cell replacement: only ordinary grades, never attendance or norm marks. */
export function openJournalSelection(classId,cells,onSaved=()=>{}){
 const grade=el('select',{'aria-label':'Новая оценка'},['5','4','3','2','1'].map(v=>el('option',{value:v,text:v}))),preview=el('div',{role:'status','aria-live':'polite'});let plan=null,busy=false;
 const save=el('button',{type:'button',class:'btn primary wide',text:'Подтвердить замену',disabled:true,onclick:async()=>{if(!plan||busy)return;const snapshot=plan;busy=true;save.disabled=true;try{if(!await ui.confirmDialog({title:'Изменить выбранные оценки?',text:'Ячеек: '+snapshot.length+'. Обычные существующие оценки будут заменены, веса сохранены. Подтвердите участие и ограничения нагрузки.',ok:'Изменить'}))return;if(!preview.isConnected||snapshot!==plan)return;await store.applyJournalPaste(classId,snapshot,true,{replace:true,requireLessonSnapshot:true});onSaved();ui.closeSheet();ui.toast('Обновлено ячеек: '+snapshot.length);}catch(e){plan=null;preview.replaceChildren(el('p',{text:e.message}));}finally{busy=false;save.disabled=!plan;}}});
 function draw(){plan=null;save.disabled=true;preview.replaceChildren();try{const marks=store.markMap(classId),parts=new Map(store.state.participation.map(p=>[p.lessonId+'|'+p.studentId,p])),checks=new Map(),rows=[],blocked=[];for(const {student,lesson} of cells){const old=marks.get(lesson.id+'|'+student.id)||null;if(!checks.has(lesson.id)){const v=store.lessonCheck(lesson);checks.set(lesson.id,new Set([...v.matches,...v.potentialMatches].map(x=>x.studentId)));}const reason=lesson.date>M.todayIso()?'Будущий урок':store.journalReplacementReason(old)||store.lessonBatchReason('grade',null,parts.get(lesson.id+'|'+student.id),!!store.activeExemption(student.id,lesson.date),checks.get(lesson.id).has(student.id));if(reason)blocked.push(student.fullName+' · '+M.lessonLabel(lesson)+' · '+reason);rows.push({studentId:student.id,studentName:student.fullName,lessonId:lesson.id,date:lesson.date,slot:lesson.slot??null,time:lesson.time||'',value:grade.value,expectedMark:store.journalMarkSnapshot(old),expectedLesson:store.journalLessonSnapshot(lesson)});preview.append(el('p',{text:student.fullName+' · '+journalPreviewLabel(lesson)+' · '+(old?.value||old?.flag||'—')+' → '+grade.value}));}
  if(blocked.length){preview.prepend(el('p',{text:'Замена заблокирована: '+blocked.join('; ')}));return;}if(rows.length){plan=rows;save.disabled=false;}
 }catch(e){preview.replaceChildren(el('p',{text:e.message}));}}
 grade.onchange=draw;draw();ui.openSheet(el('div',{class:'coach-stack'},[el('h2',{text:'Массовое изменение оценок'}),el('p',{text:'Только выбранные ячейки. Н, ОСВ, нормативы и ограничения не изменяются; при конфликте весь блок отменяется.'}),el('label',{class:'field'},['Оценка',grade]),preview,save]));
}
