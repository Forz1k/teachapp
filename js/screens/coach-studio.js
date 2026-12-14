import {el,icon} from '../ui.js';
import {coachPortraitRepository} from '../coach-portraits.js';
import {isEncryptedStorage} from '../db.js';
import {PRIVACY_VISIBILITY_EVENT} from '../privacy-shield.js';
import {matchScore,playerAttendance,indexPlayerRecords} from '../coach-analytics.js';
import {filterPlayers,timeline,season} from '../coach-studio.js';
import {seasonCapture} from '../match-capture.js';
import {replayDetailed,courtDisplayZones} from '../match-protocol.js';

const action=(text,onclick,cls='btn')=>el('button',{type:'button',class:cls,text,onclick});
const small=text=>el('small',{text});
const strong=text=>el('strong',{text});
const memory=new Map();
export function preference(key,value){
  try{
    if(value===undefined)return localStorage.getItem('teachapp.studio.'+key);
    localStorage.setItem('teachapp.studio.'+key,value);
  }catch{return null;}
}

export function directory(team,view,positions,open){
  const state=memory.get(team.id)||{query:'',role:'',order:'',season:''};
  memory.set(team.id,state);
  const players=view.players.filter(p=>!p.archived);
  const search=el('input',{type:'search',placeholder:'Имя или номер',value:state.query,'aria-label':'Найти игрока'});
  const list=el('div',{class:'cs-players'}),count=el('small',{role:'status'});
  const toggle=action('',()=>{preference('layout',compact?'cards':'rows');compact=!compact;draw();});
  let compact=preference('layout')==='rows';
  function picker(name,key,options){
    const select=el('select',{'aria-label':name},options.map(([value,text])=>el('option',{value,text})));
    if(!options.some(([value])=>value===state[key]))state[key]='';
    select.value=state[key];
    select.onchange=()=>{state[key]=select.value;draw();};
    return select;
  }
  const seasons=[...new Set(view.trainings.map(t=>season(t.date)))].sort().reverse();
  const controls=el('div',{class:'cs-controls'},[search,picker('Амплуа','role',[['','Все амплуа'],...Object.entries(positions)]),
    picker('Сортировка','order',[['','По составу'],['name','По фамилии'],['number','По номеру']]),
    picker('Сезон посещаемости','season',[['','Все сезоны'],...seasons.map(x=>[x,x])]),toggle]);
  let lastSeason,records;
  function draw(){
    if(lastSeason!==state.season){
      lastSeason=state.season;
      records=indexPlayerRecords(view.trainings.filter(t=>!lastSeason||season(t.date)===lastSeason));
    }
    const rows=filterPlayers(players,state.query,state.role,state.order);
    count.textContent='Активный состав · '+rows.length+' из '+players.length+' · посещаемость по отметкам';
    list.classList.toggle('cs-compact',compact);
    toggle.textContent=compact?'Галерея':'Таблица';
    list.replaceChildren(...rows.map(p=>{
      const a=playerAttendance(p.id,records.get(p.id)||[]);
      const initials=p.name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
      return el('button',{class:'cs-player player-directory-row',type:'button',onclick:()=>open(p)},[
        el('span',{class:'cs-initials',text:initials,'aria-hidden':'true'}),
        el('b',{text:p.number==null?'—':'№'+p.number}),strong(p.name),small(positions[p.position]||'Амплуа не указано'),
        small(a.pct==null?'Явка · —':'Явка · '+a.pct+'%')]);
    }));
    if(!rows.length)list.append(small(players.length?'Нет совпадений. Измени фильтры.':'Нет действующих игроков'));
  }
  search.oninput=()=>{state.query=search.value;draw();};
  draw();
  return [controls,count,list];
}

export function profilePages(content){
  const names=['Обзор','Матчи','Тренировки','Тестирования','Цели'];
  let active=0;
  const bar=el('div',{class:'cs-pages',role:'group','aria-label':'Профиль игрока'},names.map((name,i)=>action(name,()=>{active=i;update();})));
  function update(){
    [...bar.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===active)));
    for(const child of content.children)child.hidden=Number(child.dataset.page||0)!==active;
  }
  return {bar,update};
}

// The profile reads only a local derivative. Closing or covering the sheet drops its URL.
export function bindLocalProfilePortrait(sheet,frame,team,player){
  let active=true,revision=0,url=null;
  const permitted=()=>active&&sheet.isConnected&&sheet.closest('.sheet')?.classList.contains('show')&&
    !document.hidden&&!isEncryptedStorage()&&!document.body.classList.contains('privacy-covered');
  const repo=coachPortraitRepository({permitted});
  function clear(){
    revision++;
    frame.querySelector('img')?.remove();
    if(url)URL.revokeObjectURL(url);
    url=null;
  }
  async function refresh(){
    clear();
    if(!permitted())return;
    const generation=revision;
    try{
      const saved=await repo.read(team,player);
      const variant=saved?.variants.find(x=>x.width===512)??saved?.variants.find(x=>x.width===256);
      if(!variant||generation!==revision||!permitted())return;
      url=URL.createObjectURL(variant.blob);
      frame.prepend(el('img',{src:url,alt:''}));
    }catch{/* The number remains visible without a local portrait. */}
  }
  function stop(){
    active=false;clear();
    window.removeEventListener('teachapp:sheet-content',onSheetChange);
    window.removeEventListener('pagehide',stop);
    window.removeEventListener(PRIVACY_VISIBILITY_EVENT,refresh);
    document.removeEventListener('visibilitychange',refresh);
  }
  function onSheetChange(){if(!sheet.isConnected||!sheet.closest('.sheet')?.classList.contains('show'))stop();}
  window.addEventListener('teachapp:sheet-content',onSheetChange);
  window.addEventListener('pagehide',stop,{once:true});
  window.addEventListener(PRIVACY_VISIBILITY_EVENT,refresh);
  document.addEventListener('visibilitychange',refresh);
  requestAnimationFrame(refresh);
}

export function schedule(exercises,planned=null){
  const {blocks,total}=timeline(exercises);
  const known=total!==null&&total>0&&blocks.length<=6;
  return el('div',{class:'cs-timeline'},[
    el('div',{class:'cs-timeline-head'},[strong('Хронометраж'),small((total===null?'Не все минуты указаны':total+' мин в плане')+(planned>0?' · занятие '+planned+' мин':''))]),
    blocks.length?el('ol',{
      class:'cs-timeline-blocks'+(known?' cs-timeline-scaled':''),
      'aria-label':'Последовательность упражнений',
      style:known?'--cs-track:'+blocks.map(({start,end})=>'minmax(68px,'+(end-start)+'fr)').join(' '):null
    },blocks.map(({start,end},i)=>el('li',{},[
      small(end===null?'Время не указано':start+'–'+end+' мин'),
      strong(exercises[i].name||'Упражнение '+(i+1))
    ]))):small('Добавь упражнение, чтобы увидеть план.')
  ]);
}

export function results(matches,open){
  const rows=matches.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,6);
  const box=el('section',{class:'card-block cs-results'},[el('h2',{text:'Последние матчи'})]);
  if(!rows.length)box.append(small('Здесь появятся результаты завершённых матчей.'));
  for(const match of rows){
    const {ours,theirs}=matchScore(match);
    const row=action('',()=>open(match),'cs-result');
    row.append(small(match.date.slice(5).split('-').reverse().join('.')),strong(match.opponent),
      el('span',{class:'cs-bars','aria-hidden':'true'},[ours,theirs].map(n=>el('i',{style:'flex-grow:'+n}))),
      strong(ours+' : '+theirs));
    box.append(row);
  }
  return box;
}

export function quickLinks(items){
  return el('div',{class:'cs-links'},items.filter(Boolean).map(([label,glyph,onclick])=>
    el('button',{type:'button',class:'btn',onclick},[icon(glyph),label])));
}

export function performanceOverview(matches,openDetails){
  const limit=12,timelines=[];
  const selected=matches.filter(m=>m.detail).slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,limit);
  for(const match of selected){
    try{timelines.push(replayDetailed(match.detail).timeline);}
    catch{/* Invalid old protocols cannot be used as evidence. */}
  }
  const {summary,zones}=seasonCapture(timelines,{action:'attack'});
  const indicators=[
    ['Атака',summary.attackEfficiency],['Подача',summary.serveEfficiency],
    ['Положительный приём',summary.positiveReceive],['Очки после защиты',summary.defenseConversion]
  ];
  const stats=el('section',{class:'card-block cs-performance-card'},[
    el('h2',{text:'Профиль команды'}),
    el('p',{text:'Полные розыгрыши: '+summary.complete+' из '+summary.rallies+' · протоколов: '+timelines.length+' (до '+limit+' последних)'}),
    el('div',{class:'cs-performance-stats'},indicators.map(([label,value])=>el('div',{},[
      small(label),strong(value.value==null?'—':Math.round(value.value)+'%'),small(value.total?'Действий: '+value.total:'Нет данных')
    ])))
  ]);
  const max=Math.max(1,...zones.zones.map(z=>z.count));
  const heat=el('section',{class:'card-block cs-performance-card'},[
    el('h2',{text:'Зоны завершения атак'}),
    el('p',{text:'Указана зона у '+zones.known+' из '+zones.total+' записанных атак. Неизвестные зоны не распределяются.'}),
    zones.known?el('div',{class:'cs-attack-map','aria-label':'Число атак с известной зоной на стороне соперника'},courtDisplayZones(1).map(z=>{
      const n=zones.zones[z-1].count;
      return el('div',{class:'cs-attack-cell',style:'--cs-heat:'+(n/max)},[small('Зона '+z),strong(String(n))]);
    })):el('p',{class:'cs-performance-empty',text:'Нет атак с указанной зоной.'}),
    action('Подробная карта и фильтры',openDetails,'btn wide')
  ]);
  return el('div',{class:'cs-performance-grid'},[stats,heat]);
}
