import {studioIcon,studioTeamCrest} from '../coach-studio-design.js';
import {el,icon,coachSurfaceSelector} from '../ui.js';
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

export function playerPortraitFallback(team,player){
  const crest=studioTeamCrest(team.name);
  return el('span',{class:'cs-portrait-fallback','aria-hidden':'true'},[
    el('span',{class:'cs-portrait-jersey'},[crest?el('img',{src:crest,alt:'',width:26,height:26}):null,el('b',{text:player.number??'—'})])
  ]);
}

export function directory(team,view,positions,open,edit=null){
  const state=memory.get(team.id)||{query:'',role:'',order:'',season:''};
  memory.set(team.id,state);
  const players=view.players.filter(p=>!p.archived);
  const search=el('input',{type:'search',placeholder:'Имя или номер',value:state.query,'aria-label':'Найти игрока'});
  const list=el('div',{class:'cs-players'}),count=el('small',{role:'status'});
  const filterLabel=el('span',{text:'Фильтры'});
  let compact=preference('layout')==='rows';
  function picker(name,key,options){
    const select=el('select',{'aria-label':name},options.map(([value,text])=>el('option',{value,text})));
    if(!options.some(([value])=>value===state[key]))state[key]='';
    select.value=state[key];
    select.onchange=()=>{state[key]=select.value;draw();};
    return select;
  }
  const seasons=[...new Set(view.trainings.map(t=>season(t.date)))].sort().reverse();
  const picks={role:picker('Амплуа','role',[['','Все амплуа'],...Object.entries(positions)]),
    order:picker('Сортировка','order',[['','По составу'],['name','По фамилии'],['number','По номеру']]),
    season:picker('Сезон посещаемости','season',[['','Все сезоны'],...seasons.map(x=>[x,x])])};
  const reset=action('Сбросить',()=>{for(const key of Object.keys(picks))picks[key].value=state[key]='';search.value=state.query='';draw();},'btn');
  const filters=el('details',{class:'cs-roster-filters'},[el('summary',{},[studioIcon('settings'),filterLabel]),
    el('div',{class:'cs-roster-filter-fields'},[...Object.values(picks),reset])]);
  const modes=[['grid','Галерея'],['list','Таблица']].map(([glyph,title],i)=>el('button',{type:'button',class:'btn',title,
    'aria-label':title,onclick:()=>{const next=Boolean(i);if(compact===next)return;compact=next;preference('layout',compact?'rows':'cards');draw();}},[studioIcon(glyph)]));
  const controls=el('div',{class:'cs-roster-tools'},[search,filters,el('div',{class:'cs-roster-layout',role:'group','aria-label':'Вид списка'},modes)]);
  let lastSeason,records,disposePortraits;
  function draw(){
    if(lastSeason!==state.season){
      lastSeason=state.season;
      records=indexPlayerRecords(view.trainings.filter(t=>!lastSeason||season(t.date)===lastSeason));
    }
    const rows=filterPlayers(players,state.query,state.role,state.order);
    const enabled=Object.keys(picks).filter(key=>state[key]).length;
    filterLabel.textContent='Фильтры'+(enabled?' · '+enabled:'');
    reset.disabled=!enabled&&!state.query;
    count.textContent='Активный состав · '+rows.length+' из '+players.length+' · посещаемость по отметкам';
    disposePortraits?.();
    list.classList.toggle('cs-compact',compact);
    modes.forEach((b,i)=>b.setAttribute('aria-pressed',String(Boolean(i)===compact)));
    list.replaceChildren(...rows.map(p=>{
      const a=playerAttendance(p.id,records.get(p.id)||[]);
      const card=el('button',{class:'cs-player player-directory-row',type:'button',onclick:()=>open(p)},[
        playerPortraitFallback(team,p),el('b',{class:'cs-card-jersey',text:p.number==null?'—':'№'+p.number}),
        strong(p.name),small(positions[p.position]||'Амплуа не указано'),
        small(a.pct==null?'Явка · —':'Явка · '+a.pct+'%')]);
      if(!edit)return el('div',{class:'cs-player-tile'},[card]);
      const menu=el('details',{class:'cs-player-menu'},[
        el('summary',{title:'Действия игрока', 'aria-label':'Действия: '+p.name},[studioIcon('list')]),
        el('div',{class:'cs-player-menu-items'},[
          action('Открыть профиль',()=>{menu.open=false;open(p);},'btn'),
          action('Изменить номер, амплуа или фото',()=>{menu.open=false;edit(p);},'btn'),
          action('Разрешение на публикацию',()=>{menu.open=false;open(p,{publication:true});},'btn')
        ])
      ]);
      return el('div',{class:'cs-player-tile'},[card,menu]);
    }));
    if(!rows.length)list.append(small(players.length?'Нет совпадений. Измени фильтры.':'Нет действующих игроков'));
    if(!compact&&rows.length)disposePortraits=bindGalleryPortraits(list,team,rows);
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

// Private coach-only derivatives. The public consent flag is neither read nor changed here.
export function bindGalleryPortraits(list,team,rows){
  if(typeof IntersectionObserver!=='function'||typeof MutationObserver!=='function')return ()=>{};
  const cards=[...list.querySelectorAll(':scope > .cs-player-tile > .cs-player')],visible=new Set(),pending=new Map(),urls=new Map();
  const players=new Map(cards.map((card,i)=>[card,rows[i]]));
  let active=true,revision=0;
  const permitted=()=>active&&list.isConnected&&document.documentElement.dataset.workspace==='coach'&&
    !document.hidden&&!isEncryptedStorage()&&!document.body.classList.contains('privacy-covered');
  const repo=coachPortraitRepository({permitted});
  function clear(card){
    pending.delete(card);
    card.querySelector('.cs-card-photo')?.remove();
    if(urls.has(card))URL.revokeObjectURL(urls.get(card));
    urls.delete(card);
  }
  async function load(card){
    if(!permitted()||!visible.has(card)||urls.has(card)||pending.has(card))return;
    const generation=revision,request={};
    pending.set(card,request);
    try{
      const data=await repo.read(team,players.get(card));
      const photo=data?.variants.find(item=>item.width===256);
      if(!photo||pending.get(card)!==request||generation!==revision||!permitted()||!visible.has(card))return;
      const url=URL.createObjectURL(photo.blob);
      urls.set(card,url);
      card.prepend(el('img',{class:'cs-card-photo',src:url,alt:'',decoding:'async'}));
    }catch{/* Fall back to the original initials. */}
    finally{if(pending.get(card)===request)pending.delete(card);}
  }
  const intersection=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const card=entry.target;
      if(entry.isIntersecting){visible.add(card);void load(card);}
      else{visible.delete(card);clear(card);}
    }
  });
  const removal=new MutationObserver(()=>{if(!list.isConnected)stop();});
  function refresh(){
    revision++;
    for(const card of cards)clear(card);
    if(permitted())for(const card of visible)void load(card);
  }
  function stop(){
    if(!active)return;
    active=false;refresh();visible.clear();intersection.disconnect();removal.disconnect();
    window.removeEventListener('pagehide',stop);
    window.removeEventListener(PRIVACY_VISIBILITY_EVENT,refresh);
    window.removeEventListener('teachapp:sheet-content',refresh);
    document.removeEventListener('visibilitychange',refresh);
  }
  window.addEventListener('pagehide',stop,{once:true});
  window.addEventListener(PRIVACY_VISIBILITY_EVENT,refresh);
  window.addEventListener('teachapp:sheet-content',refresh);
  document.addEventListener('visibilitychange',refresh);
  requestAnimationFrame(()=>{
    if(!active||!list.isConnected){stop();return;}
    const desk=list.closest('.coach-desk'),app=list.closest('#app')||document.body;
    removal.observe(app,{childList:true});
    if(desk){removal.observe(desk,{childList:true});removal.observe(desk.parentNode,{childList:true});}
    for(const card of cards)intersection.observe(card);
  });
  return stop;
}

// The profile reads only a local derivative. Closing or covering the sheet drops its URL.
export function bindLocalProfilePortrait(sheet,frame,team,player){
  let active=true,revision=0,url=null;
  const permitted=()=>active&&sheet.isConnected&&sheet.closest(coachSurfaceSelector)&&
    !document.hidden&&!isEncryptedStorage()&&!document.body.classList.contains('privacy-covered');
  const repo=coachPortraitRepository({permitted});
  function clear(){
    revision++;
    frame.querySelector(':scope > img')?.remove();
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
  function onSheetChange(){if(!sheet.isConnected||!sheet.closest(coachSurfaceSelector))stop();}
  window.addEventListener('teachapp:sheet-content',onSheetChange);
  window.addEventListener('pagehide',stop,{once:true});
  window.addEventListener(PRIVACY_VISIBILITY_EVENT,refresh);
  document.addEventListener('visibilitychange',refresh);
  requestAnimationFrame(refresh);
}

function exerciseColor(exercise){
  const n=String(exercise.name||'').toLocaleLowerCase('ru');
  if(/размин|разогрев/.test(n))return 'warm';
  if(/подач/.test(n))return 'serve';
  if(/при[её]м/.test(n))return 'receive';
  if(/атак|напада/.test(n))return 'attack';
  if(/блок/.test(n))return 'block';
  if(/игра|розыгрыш/.test(n))return 'game';
  return 'neutral';
}

export function schedule(exercises,planned=null,onSelect=null,selected=-1){
  const {blocks,total}=timeline(exercises);
  const known=total!==null&&total>0&&Number.isFinite(planned)&&planned>0;
  const scale=known?Math.max(planned,total):null;
  const remaining=known?Math.max(0,planned-total):0;
  const description=(total===null?'Не все минуты указаны':total+' мин в плане')+
    (planned>0?' · занятие '+planned+' мин':'')+(known&&total>planned?' · превышение '+(total-planned)+' мин':'');
  const blocksList=blocks.map(({start,end},i)=>{
    const label=exercises[i].name||'Упражнение '+(i+1),duration=end===null?'Время не указано':(end-start)+' мин';
    const layout=known?'--cs-segment:'+String((end-start)/scale*100)+'%':null;
    const labelLine=[strong(label),small(duration)];
    return el('li',{style:layout,'data-exercise-tone':exerciseColor(exercises[i])},[onSelect?el('button',{type:'button',class:'cs-segment-button',
      'aria-pressed':String(selected===i),'data-exercise-index':String(i),'aria-label':label+' · '+duration,onclick:()=>onSelect(i)},labelLine):el('span',{class:'cs-segment-description'},labelLine)]);
  });
  const units=known?[0,...new Set([.25,.5,.75,1].map(n=>Math.round(scale*n)).filter(n=>n>0))]:[];
  const tick=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
  return el('div',{class:'cs-timeline'},[
    el('div',{class:'cs-timeline-head'},[strong('Хронометраж'),small(description)]),
    known?el('div',{class:'cs-timeline-ticks','aria-hidden':'true'},units.map(n=>small(tick(n)))):null,
    blocks.length?el('ol',{
      class:'cs-timeline-blocks'+(known?' cs-timeline-proportional':''),
      'aria-label':'Последовательность упражнений'
    },[...blocksList,remaining?el('li',{class:'cs-unallocated',style:'--cs-segment:'+(remaining/scale*100)+'%'},[
      el('span',{class:'cs-segment-description'},[strong('Свободное время'),small(remaining+' мин')])
    ]):null]):small('Добавь упражнение, чтобы увидеть план.')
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

function performanceRadar(indicators){
  const axes=[[210,27],[292,74],[292,168],[210,215],[128,168],[128,74]];
  const ns='http://www.w3.org/2000/svg';
  const node=(name,attrs={})=>{
    const n=document.createElementNS(ns,name);
    for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
    return n;
  };
  const svg=node('svg',{viewBox:'0 0 420 250',class:'cs-team-radar',role:'img',
    'aria-label':'Радар показателей; от минус 100% в центре до плюс 100% по краю. '+indicators.map(([label,value])=>label+': '+(value.value==null?'нет данных':Math.round(value.value)+'%')).join('; ')});
  const project=(i,k)=>[210+(axes[i][0]-210)*k,121+(axes[i][1]-121)*k];
  for(const k of [.25,.5,.75,1])svg.append(node('polygon',{points:axes.map((_,i)=>project(i,k).join(',')).join(' '),fill:'none',stroke:'#69707c','stroke-opacity':k===.5?'1':'.45'}));
  axes.forEach(([x2,y2])=>svg.append(node('line',{x1:210,y1:121,x2,y2,stroke:'#69707c','stroke-opacity':'.55'})));
  const points=indicators.map(([,value],i)=>Number.isFinite(value.value)?project(i,(100+value.value)/200):null);
  if(points.every(Boolean))svg.append(node('polygon',{points:points.map(p=>p.join(',')).join(' '),fill:'#a32b4e55',stroke:'#d55a80','stroke-width':2}));
  points.forEach((point,i)=>{
    const [x,y]=project(i,1.15);
    const label=node('text',{x,y:y+4,'text-anchor':i===1||i===2?'start':i===4||i===5?'end':'middle',fill:'currentColor'});
    label.textContent=['Атака','Приём','Блок','Подача','Защита','Передача'][i];
    svg.append(label);
    if(point){
      const metric=indicators[i][1],dot=node('circle',{cx:point[0],cy:point[1],r:4,fill:'#f4a1ba'});
      const hint=node('title');hint.textContent=indicators[i][0]+': '+Math.round(metric.value)+'% · действий '+metric.total;
      dot.append(hint);svg.append(dot);
    }
  });
  return svg;
}

export function performanceOverview(matches,openDetails){
  const limit=12,timelines=[];
  const selected=matches.filter(m=>m.detail).slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,limit);
  for(const match of selected){
    try{timelines.push(replayDetailed(match.detail).timeline);}
    catch{/* Invalid old protocols cannot be used as evidence. */}
  }
  const {summary,zones}=seasonCapture(timelines,{action:'attack'});
  const block=summary.counts.block,setting=summary.counts.set;
  const indicators=[
    ['Атака',summary.attackEfficiency],['Положительный приём',summary.positiveReceive],
    ['Блок',{total:block.total,value:block.total&&block.resultKnown===block.total?100*(block.point-block.error)/block.total:null}],
    ['Подача',summary.serveEfficiency],['Очки после защиты',summary.defenseConversion],
    ['Положительная передача',{total:setting?.total??0,value:setting?.total&&setting.qualityKnown===setting.total?100*setting.positive/setting.total:null}]
  ];
  const stats=el('section',{class:'card-block cs-performance-card'},[
    el('h2',{text:'Профиль команды'}),
    el('p',{text:'Полные розыгрыши: '+summary.complete+' из '+summary.rallies+' · протоколов: '+timelines.length+' (до '+limit+' последних)'}),
    indicators.some(([,v])=>Number.isFinite(v.value))?performanceRadar(indicators):null,
    el('details',{class:'cs-metric-definitions'},[el('summary',{text:'Как рассчитаны показатели'}),
      el('p',{text:'Атака, подача и блок: (очки − ошибки) ÷ попытки. Положительные приём и передача: положительные и идеальные действия ÷ оценённые попытки, если оценены все. Защита: выигранные розыгрыши после защиты ÷ розыгрыши с защитой.'}),
      el('p',{text:'Сравнивай с учётом количества действий; небольшая выборка не характеризует всю команду.'})]),
    el('div',{class:'cs-performance-stats'},indicators.map(([label,value])=>el('div',{},[
      small(label),strong(value.value==null?'—':Math.round(value.value)+'%'),small(value.total?'Действий: '+value.total:'Нет данных')
    ])))
  ]);
  let metric='count',selectedZone=null;
  const labels={count:'атак',point:'очков',error:'ошибок'};
  const legendMax=small('');
  const zoneStatus=el('small',{class:'cs-zone-status',role:'status',text:'Выбери зону: покажу её долю среди атак с известной зоной.'});
  const zoneNodes=[];
  const controls=['count','point','error'].map((key,i)=>el('button',{class:'btn',type:'button',
    text:['Атаки','Очки','Ошибки'][i],'aria-pressed':String(i===0),onclick:()=>{metric=key;drawZone();}}));
  function drawZone(){
    const max=Math.max(0,...zones.zones.map(row=>row[metric]));
    controls.forEach((b,i)=>b.setAttribute('aria-pressed',String(['count','point','error'][i]===metric)));
    legendMax.textContent=max+' '+labels[metric];
    for(const [z,b] of zoneNodes){
      const n=zones.zones[z-1][metric];
      b.style.setProperty('--cs-heat',String(max?n/max:0));
      b.setAttribute('aria-label','Зона '+z+': '+n+' '+labels[metric]);
      b.setAttribute('aria-pressed',String(z===selectedZone));
      b.querySelector('strong').textContent=String(n);
    }
    if(selectedZone){
      const row=zones.zones[selectedZone-1],share=zones.known?Math.round(row.count/zones.known*100):0;
      zoneStatus.textContent='Зона '+selectedZone+' · '+row.count+' атак ('+share+'% с известной зоной) · очков: '+row.point+' · ошибок: '+row.error;
    }
  }
  const heat=el('section',{class:'card-block cs-performance-card'},[
    el('h2',{text:'Зоны завершения атак'}),
    el('p',{text:'Зональные данные: '+zones.known+' из '+zones.total+'. Точных координат нет.'}),
    zones.known?el('div',{class:'cs-heat-modes',role:'group','aria-label':'Метрика карты атак'},controls):null,
    zones.known?el('div',{class:'cs-attack-map cs-zone-grid','aria-label':'Зональная карта атак'},courtDisplayZones(1).map(z=>{
      const button=el('button',{class:'cs-attack-cell',type:'button',onclick:()=>{selectedZone=z;drawZone();}},[small('Зона '+z),strong('0')]);
      zoneNodes.push([z,button]);return button;
    })):el('p',{class:'cs-performance-empty',text:'Нет атак с указанной зоной.'}),
    zones.known?el('div',{class:'cs-heat-legend'},[small('0'),el('span',{'aria-hidden':'true'}),legendMax]):null,
    zones.known?zoneStatus:null,
    action('Подробная карта и фильтры',openDetails,'btn wide')
  ]);
  if(zones.known)drawZone();
  return el('div',{class:'cs-performance-grid'},[stats,heat]);
}
