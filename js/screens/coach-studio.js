import {studioIcon,studioTeamCrest} from '../coach-studio-design.js';
import {el,icon,coachSurfaceSelector} from '../ui.js';
import {coachPortraitRepository,localPortraitFrame} from '../coach-portraits.js';
import {isEncryptedStorage} from '../db.js';
import {PRIVACY_VISIBILITY_EVENT} from '../privacy-shield.js';
import {matchScore,playerAttendance,indexPlayerRecords} from '../coach-analytics.js';
import {filterPlayers,timeline,season} from '../coach-studio.js';
import {captureIssue,seasonCapture} from '../match-capture.js';
import {replayDetailed,courtDisplayZones} from '../match-protocol.js';

const action=(text,onclick,cls='btn')=>el('button',{type:'button',class:cls,text,onclick});
const small=text=>el('small',{text});
const strong=text=>el('strong',{text});
const memory=new Map();
// The local derivative is validated WebP; read only its header to distinguish cutouts.
async function portraitPresentation(blob){
  const header=new Uint8Array(await blob.slice(0,25).arrayBuffer());
  const kind=String.fromCharCode(...header.subarray(12,16));
  return kind==='VP8X'&&(header[20]&16)||kind==='VP8L'&&(header[24]&16)?'cutout':'full';
}
export function preference(key,value){
  try{
    if(value===undefined)return localStorage.getItem('teachapp.studio.'+key);
    localStorage.setItem('teachapp.studio.'+key,value);
  }catch{return null;}
}

export function playerPortraitFallback(team,player,{showNumber=true}={}){
  const crest=studioTeamCrest(team.name);
  return el('span',{class:'cs-portrait-fallback','aria-hidden':'true'},[
    el('span',{class:'cs-portrait-jersey'},[crest?el('img',{src:crest,alt:'',width:26,height:26}):null,showNumber?el('b',{text:player.number??'—'}):null])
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
  const seasons=[...new Set([...view.trainings,...view.matches].map(t=>season(t.date)))].sort().reverse();
  const picks={role:picker('Амплуа','role',[['','Все амплуа'],...Object.entries(positions)]),
    order:picker('Сортировка','order',[['','По составу'],['name','По фамилии'],['number','По номеру']]),
    season:picker('Сезон статистики','season',[['','Все сезоны'],...seasons.map(x=>[x,x])])};
  const reset=action('Сбросить',()=>{for(const key of Object.keys(picks))picks[key].value=state[key]='';search.value=state.query='';draw();},'btn');
  const filters=el('details',{class:'cs-roster-filters'},[el('summary',{},[studioIcon('settings'),filterLabel]),
    el('div',{class:'cs-roster-filter-fields'},[...Object.values(picks),reset])]);
  const modes=[['grid','Галерея'],['list','Таблица']].map(([glyph,title],i)=>el('button',{type:'button',class:'btn',title,
    'aria-label':title,onclick:()=>{const next=Boolean(i);if(compact===next)return;compact=next;preference('layout',compact?'rows':'cards');draw();}},[studioIcon(glyph)]));
  const controls=el('div',{class:'cs-roster-tools'},[search,filters,el('div',{class:'cs-roster-layout',role:'group','aria-label':'Вид списка'},modes)]);
  let lastSeason,records,matchRecords,disposePortraits;
  function draw(){
    if(lastSeason!==state.season){
      lastSeason=state.season;
      records=indexPlayerRecords(view.trainings.filter(t=>!lastSeason||season(t.date)===lastSeason));
      matchRecords=new Map();
      for(const match of view.matches){
        if(lastSeason&&season(match.date)!==lastSeason)continue;
        for(const id of new Set(match.roster||[])){
          const relevant=matchRecords.get(id)||{matches:0,points:0,recorded:0};
          relevant.matches++;
          const points=match.stats?.[id]?.points;
          if(Number.isFinite(points)){relevant.points+=points;relevant.recorded++;}
          matchRecords.set(id,relevant);
        }
      }
    }
    const rows=filterPlayers(players,state.query,state.role,state.order);
    const enabled=Object.keys(picks).filter(key=>state[key]).length;
    filterLabel.textContent='Фильтры'+(enabled?' · '+enabled:'');
    reset.disabled=!enabled&&!state.query;
    count.textContent='Активный состав · '+rows.length+' из '+players.length;
    disposePortraits?.();
    list.classList.toggle('cs-compact',compact);
    modes.forEach((b,i)=>b.setAttribute('aria-pressed',String(Boolean(i)===compact)));
    list.replaceChildren(...rows.map(p=>{
      const a=playerAttendance(p.id,records.get(p.id)||[]);
      const match=matchRecords.get(p.id);
      const data=[
        ['Явка',a.pct==null?null:a.pct+'%'],
        ['В заявке',match?.matches],
        ['Очки',match?.recorded?match.points:null]
      ].filter(([,value])=>value!=null);
      const metrics=el('span',{class:'cs-v5-player-stats'},data.length?data.map(([label,value])=>
        el('span',{class:'cs-v5-player-stat'},[
          el('span',{},label==='В заявке'?[el('span',{class:'cs-v6-roster-label',text:label}),
            el('abbr',{class:'cs-v6-roster-abbr',title:'Матчи в заявке','aria-label':'Матчи в заявке',text:'Заяв.'})]:[label]),
          el('span',{text:String(value)})
        ])
      ):[el('span',{class:'cs-v5-player-stat-empty',text:'Нет записанной статистики'})]);
      const number=el('b',{class:'cs-card-jersey',text:p.number==null?'—':(compact?'№':'')+p.number,title:p.number==null?'Без игрового номера':'Игровой номер '+p.number});
      const name=el('strong',{text:p.name,title:p.name}),role=small(positions[p.position]||'Амплуа не указано');
      const card=el('button',{class:'cs-player player-directory-row cs-v5-player','data-number-missing':p.number==null?'true':null,type:'button',onclick:()=>open(p)},compact?
        [number,name,role,metrics]:[
          el('span',{class:'cs-v5-player-identity'},[number,name,role]),
          el('span',{class:'cs-v5-player-visual','aria-hidden':'true'},[playerPortraitFallback(team,p,{showNumber:false})]),
          metrics
        ]);
      if(!edit)return el('div',{class:'cs-player-tile'},[card]);
      const menu=el('details',{class:'cs-player-menu'},[
        el('summary',{title:'Действия игрока', 'aria-label':'Действия: '+p.name},[studioIcon('list')]),
        el('div',{class:'cs-player-menu-items'},[
          action('Открыть профиль',()=>{menu.open=false;open(p);},'btn'),
          action('Изменить номер, амплуа или фото',()=>{menu.open=false;edit(p);},'btn'),
          action('Разрешение на публикацию',()=>{menu.open=false;open(p,{publication:true});},'btn')
        ])
      ]);
      return el('div',{class:'cs-player-tile cs-v5-player-tile'},[card,menu]);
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
  const bar=el('div',{class:'cs-pages cs-profile-pages',role:'group','aria-label':'Профиль игрока'},names.map((name,i)=>action(name,()=>{
    active=i;update();
    const item=bar.children[i],outer=bar.getBoundingClientRect(),inner=item.getBoundingClientRect();
    if(inner.left<outer.left)bar.scrollLeft+=inner.left-outer.left-5;
    else if(inner.right>outer.right)bar.scrollLeft+=inner.right-outer.right+5;
  })));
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
    delete card.dataset.portrait;
    if(urls.has(card))URL.revokeObjectURL(urls.get(card));
    urls.delete(card);
  }
  async function load(card){
    if(!permitted()||!visible.has(card)||urls.has(card)||pending.has(card))return;
    const generation=revision,request={};
    pending.set(card,request);
    try{
      const data=await repo.read(team,players.get(card));
      const photo=localPortraitFrame(data,'chip');
      if(!photo||pending.get(card)!==request||generation!==revision||!permitted()||!visible.has(card))return;
      const presentation=await portraitPresentation(photo.blob);
      if(pending.get(card)!==request||generation!==revision||!permitted()||!visible.has(card))return;
      const url=URL.createObjectURL(photo.blob);
      urls.set(card,url);
      const frame=card.querySelector('.cs-v5-player-visual')||card;
      const image=el('img',{class:'cs-card-photo',src:url,alt:'',decoding:'async','data-framed':data?.frames?.chip?'true':null,
        onload:()=>{if(urls.get(card)===url&&permitted())card.dataset.portrait=presentation;},
        onerror:()=>{if(urls.get(card)===url)clear(card);}});
      frame.prepend(image);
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
    delete frame.dataset.portrait;
    if(url)URL.revokeObjectURL(url);
    url=null;
  }
  async function refresh(){
    clear();
    if(!permitted())return;
    const generation=revision;
    try{
      const saved=await repo.read(team,player);
      const variant=localPortraitFrame(saved,'profile');
      if(!variant||generation!==revision||!permitted())return;
      const presentation=await portraitPresentation(variant.blob);
      if(generation!==revision||!permitted())return;
      url=URL.createObjectURL(variant.blob);
      const imageUrl=url;
      frame.prepend(el('img',{src:url,alt:'',decoding:'async','data-framed':saved?.frameCrops?'true':null,
        onload:()=>{if(url===imageUrl&&permitted())frame.dataset.portrait=presentation;},
        onerror:()=>{if(url===imageUrl)clear();}}));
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
  return refresh;
}

export const exerciseToneLabels=Object.freeze({warm:'Разминка',serve:'Подача',receive:'Приём',pass:'Передача',attack:'Атака',block:'Блок',defense:'Защита',game:'Игра',neutral:'Другое',rest:'Резерв'});
export function exerciseToneIcon(tone){
 const glyph=studioIcon(({warm:'spark',serve:'arrow',receive:'swap',pass:'pointer',attack:'ball',block:'grid',defense:'crest',game:'users',rest:'clock'})[tone]??'list');
 glyph.classList.add('cs-training-tone-icon');
 return glyph;
}
export function exerciseColor(exercise){
  const n=String(exercise.name||'').toLocaleLowerCase('ru');
  if(exercise.category==='warmup'||/размин|разогрев/.test(n))return 'warm';
  if(/подач/.test(n))return 'serve';
  if(/при[её]м/.test(n))return 'receive';
  if(/атак|напада/.test(n))return 'attack';
  if(exercise.activityId==='pass'||/передач/.test(n))return 'pass';
  if(/блок/.test(n))return 'block';
  if(/защит/.test(n))return 'defense';
  if(exercise.category==='games'||/игра|розыгрыш/.test(n))return 'game';
  return 'neutral';
}

export function schedule(exercises,planned=null,onSelect=null,selected=-1){
  const {blocks,total}=timeline(exercises);
  const known=total!==null&&total>0&&Number.isFinite(planned)&&planned>0;
  const scale=known?Math.max(planned,total):null;
  const remaining=known?Math.max(0,planned-total):0;
  const description=(total===null?'Не все минуты указаны':total+' мин в плане')+
    (planned>0?' · занятие '+planned+' мин':'')+(known&&total>planned?' · превышение '+(total-planned)+' мин':remaining?' · свободно '+remaining+' мин':'');
  const blocksList=blocks.map(({start,end},i)=>{
    const label=exercises[i].name||'Упражнение '+(i+1),duration=end===null?'Время не указано':(end-start)+' мин';
    const layout=known?'--cs-segment:'+String((end-start)/scale*100)+'%':null;
    const tone=exerciseColor(exercises[i]);
    const labelLine=[el('span',{class:'cs-segment-short'},[exerciseToneIcon(tone)]),strong(label),small(duration)];
    return el('li',{style:layout,'data-exercise-tone':tone},[onSelect?el('button',{type:'button',class:'cs-segment-button',
      'aria-pressed':String(selected===i),'data-exercise-index':String(i),'aria-label':label+' · '+duration,onclick:()=>onSelect(i)},labelLine):el('span',{class:'cs-segment-description'},labelLine)]);
  });
  const units=known?[0,...new Set([1/6,2/6,3/6,4/6,5/6,1].map(n=>Math.round(scale*n)).filter(n=>n>0))]:[];
  const tick=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
  // The actual strip keeps exact proportions. On touch widths the secondary
  // rail offers full-size access without pretending short blocks last longer.
  const touch=onSelect&&blocks.length?el('div',{class:'cs-training-touch-track','aria-label':'Выбор отрезка хронометража'},exercises.map((x,i)=>{
    const tone=exerciseColor(x),label=x.name||'Упражнение '+(i+1);
    return el('button',{type:'button','data-touch-exercise':String(i),'data-exercise-tone':tone,'aria-pressed':String(selected===i),'aria-label':(i+1)+'. '+label,onclick:()=>onSelect(i,'touch')},
      [exerciseToneIcon(tone),el('span',{text:String(i+1)})]);
  })):null;
  return el('div',{class:'cs-timeline'},[
    el('div',{class:'cs-timeline-head'},[strong('Хронометраж'),small(description)]),
    known?el('div',{class:'cs-timeline-ticks','aria-hidden':'true'},units.map(n=>el('small',{text:tick(n),style:'--cs-tick:'+n/scale*100+'%'}))):null,
    blocks.length?el('ol',{
      class:'cs-timeline-blocks'+(known?' cs-timeline-proportional':''),
      'aria-label':'Последовательность упражнений'
    },[...blocksList,remaining?el('li',{class:'cs-unallocated',style:'--cs-segment:'+(remaining/scale*100)+'%'},[
      el('span',{class:'cs-segment-description',title:'Свободное время · '+remaining+' мин'},[el('span',{class:'cs-segment-short'},[exerciseToneIcon('rest')]),strong('Свободное время'),small(remaining+' мин')])
    ]):null]):small('Добавь упражнение, чтобы увидеть план.'),touch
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

function performanceRadar(indicators,activate){
  const axes=[[180,28],[266,78],[266,178],[180,228],[94,178],[94,78]],short=['Атака','Приём','Блок','Подача','Защита','Передача'];
  const ns='http://www.w3.org/2000/svg';
  const node=(name,attrs={})=>{
    const n=document.createElementNS(ns,name);
    for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
    return n;
  };
  const svg=node('svg',{viewBox:'0 0 360 256',class:'cs-team-radar cs-v5-radar',role:'img',
    'aria-label':'Радар показателей: шкала от −100% до +100%. '+indicators.map(([label,value])=>label+': '+(value.value==null?'нет данных':Math.round(value.value)+'%')).join('; ')});
  const project=(i,k)=>[180+(axes[i][0]-180)*k,128+(axes[i][1]-128)*k];
  for(const k of [.25,.5,.75,1])svg.append(node('polygon',{points:axes.map((_,i)=>project(i,k).join(',')).join(' '),class:k===.5?'cs-v5-radar-zero':'cs-v5-radar-grid'}));
  axes.forEach(([x2,y2])=>svg.append(node('line',{x1:180,y1:128,x2,y2,class:'cs-v5-radar-grid'})));
  const points=indicators.map(([,value],i)=>Number.isFinite(value.value)?project(i,(100+value.value)/200):null);
  if(points.every(Boolean))svg.append(node('polygon',{points:points.map(p=>p.join(',')).join(' '),class:'cs-v5-radar-shape'}));
  else points.forEach((point,i)=>{
    const after=points[(i+1)%points.length];
    if(point&&after)svg.append(node('line',{x1:point[0],y1:point[1],x2:after[0],y2:after[1],class:'cs-v5-radar-segment'}));
  });
  points.forEach((point,i)=>{
    const [x,y]=project(i,1.14);
    const label=node('text',{x,y:y+4,'text-anchor':i===1||i===2?'start':i===4||i===5?'end':'middle',class:'cs-v5-radar-label'});
    label.textContent=short[i];svg.append(label);
    if(point){
      const metric=indicators[i][1],dot=node('circle',{cx:point[0],cy:point[1],r:6,class:'cs-v5-radar-dot','data-radar-axis':i});
      const hint=node('title');hint.textContent=indicators[i][0]+': '+Math.round(metric.value)+'% · действий '+metric.total;
      dot.append(hint);dot.addEventListener('click',()=>activate(i));svg.append(dot);
    }
  });
  return svg;
}

function performanceComparisons(timelines,summary,players,period){
  const known=new Map(players.map(p=>[p.id,p]));
  const playersByPoints=new Map(),lineups=new Map();
  for(const timeline of timelines){
    for(const rally of timeline){
      if(rally.type!=='rally')continue;
      const six=rally.before?.lineups?.ours;
      if(six?.length===6&&new Set(six).size===6&&six.every(id=>known.has(id))){
        const ordered=six.slice().sort(),key=JSON.stringify(ordered);
        const row=lineups.get(key)??{ordered,won:0,total:0};
        row.total++;row.won+=Number(rally.side==='ours');lineups.set(key,row);
      }
      if(!rally.captureComplete||captureIssue(rally))continue;
      for(const touch of rally.touches??[]){
        if(touch.side!=='ours'||touch.result!=='point'||!known.has(touch.player))continue;
        playersByPoints.set(touch.player,(playersByPoints.get(touch.player)??0)+1);
      }
    }
  }
  const metrics=[];
  const pointLeaders=[...playersByPoints].sort((a,b)=>b[1]-a[1]||known.get(a[0]).name.localeCompare(known.get(b[0]).name,'ru')).slice(0,5);
  if(pointLeaders.length)metrics.push(['Очки игроков','Только зарегистрированные результативные действия в полных розыгрышах.',pointLeaders.map(([id,n])=>({name:known.get(id).name,value:String(n),scale:n/pointLeaders[0][1]}))]);
  const actualLineups=[...lineups.values()].filter(r=>r.total>=30).sort((a,b)=>b.total-a.total||b.won-a.won).slice(0,3);
  if(actualLineups.length)metrics.push(['Сочетания на площадке','Доля выигранных розыгрышей, не эффективность игроков. От 30 наблюдений на сочетание.',actualLineups.map(r=>{
    const roster=r.ordered.map(id=>known.get(id)),slots=roster.every(p=>Number.isInteger(p.number))&&new Set(roster.map(p=>p.number)).size===6;
    const name=slots?roster.map(p=>p.number).sort((a,b)=>a-b).map(n=>'№'+n).join(' · '):roster.map(p=>p.name).sort((a,b)=>a.localeCompare(b,'ru')).join(' · ');
    return {name,value:Math.round(r.won/r.total*100)+'%',detail:r.won+' из '+r.total+' розыгрышей',scale:r.won/r.total};
  })]);
  const names={serve:'Подача',receive:'Приём',set:'Передача',attack:'Атака',block:'Блок',defense:'Защита',freeball:'Свободный мяч'};
  const errors=Object.entries(summary.counts).filter(([,n])=>n.error>0).sort((a,b)=>b[1].error-a[1].error);
  if(errors.length){
    const count=errors.reduce((sum,[,n])=>sum+n.error,0);
    metrics.push(['Ошибки по действиям','Зафиксировано '+count+' ошибок в полных розыгрышах.',errors.map(([key,n])=>({
      name:names[key]??key,value:String(n.error),detail:'из '+n.resultKnown+' с известным исходом',scale:n.error/count
    }))]);
  }
  return metrics.length?el('section',{class:'cs-v6-analysis-extras','aria-label':'Сравнение по данным матчей'},metrics.map(([title,caption,rows])=>el('section',{class:'card-block cs-v6-analysis-extra'},[
    el('h3',{text:title}),el('p',{text:caption}),el('small',{class:'cs-v7-comparison-sample',text:period+' · протоколов: '+timelines.length}),el('ul',{},rows.map(({name,value,detail,scale})=>el('li',{},[
      el('div',{},[small(name),strong(value)]),el('span',{class:'cs-v6-evidence-scale','aria-hidden':'true'},[el('i',{style:'--cs-evidence-fill:'+scale*100+'%'})]),detail?small(detail):null
    ])))
  ]))):null;
}

export function performanceOverview(matches,openDetails,players=[]){
  const limit=12,timelines=[],checkedDates=[];
  const selected=matches.filter(m=>m.detail).slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,limit);
  for(const match of selected){
    try{timelines.push(replayDetailed(match.detail).timeline);if(match.date)checkedDates.push(match.date);}
    catch{/* Invalid old protocols cannot be used as evidence. */}
  }
  const {summary,zones}=seasonCapture(timelines,{action:'attack'});
  const block=summary.counts.block,setting=summary.counts.set;
  const indicators=[
    ['Атака',summary.attackEfficiency],['Положительный приём',summary.positiveReceive],
    ['Блок',{total:block.total,value:block.total&&block.resultKnown===block.total?100*(block.point-block.error)/block.total:null}],
    ['Подача',summary.serveEfficiency],['Очки после защиты',{...summary.defenseConversion,unit:'розыгрышей с защитой'}],
    ['Положительная передача',{total:setting?.total??0,value:setting?.total&&setting.qualityKnown===setting.total?100*setting.positive/setting.total:null}]
  ];
  const dates=checkedDates.sort();
  const localDate=s=>s.split('-').reverse().join('.');
  const period=dates.length?(dates[0]===dates.at(-1)?localDate(dates[0]):localDate(dates[0])+' — '+localDate(dates.at(-1))):'Период пока не определён';
  const activeMetric=el('p',{class:'cs-v5-analysis-selection',role:'status',text:'Выбери показатель, чтобы увидеть его значение и размер выборки.'});
  const valueLabel=value=>Number.isFinite(value)?Math.round(value)+'%':'—';
  const metricRows=indicators.map(([label,value],i)=>el('button',{class:'cs-v5-analysis-metric',type:'button',
    'aria-pressed':'false',onclick:()=>activate(i)},[small(label),strong(valueLabel(value.value)),small(value.total?(value.unit?'Розыгрышей: ':'Действий: ')+value.total:'Нет данных')]));
  const axisPicker=el('select',{'aria-label':'Ось радара',onchange:()=>{if(axisPicker.value!=='')activate(Number(axisPicker.value));}},[
    el('option',{value:'',text:'Выбрать ось радара'}),...indicators.map(([label],i)=>el('option',{value:String(i),text:label}))
  ]);
  function activate(i){
    const [label,value]=indicators[i];
    axisPicker.value=String(i);
    metricRows.forEach((row,n)=>row.setAttribute('aria-pressed',String(i===n)));
    radar?.querySelectorAll('[data-radar-axis]').forEach(dot=>dot.classList.toggle('is-selected',Number(dot.dataset.radarAxis)===i));
    activeMetric.textContent=label+' · '+(Number.isFinite(value.value)?valueLabel(value.value)+' · учтено '+(value.unit??'действий')+': '+value.total:
      value.total?'недостаточно сведений для расчёта · действий: '+value.total:'нет зафиксированных действий');
  }
  const radar=indicators.some(([,v])=>Number.isFinite(v.value))?performanceRadar(indicators,activate):null;
  const visualization=el('div',{class:'cs-v5-analysis-profile-body','data-analytics-view':'values'},[
      radar?el('figure',{class:'cs-v5-analysis-radar'},[radar,axisPicker,el('figcaption',{text:'Центр −100%, пунктир 0%, край +100%. Пропуски не заменяются нулём.'})]):
      el('p',{class:'cs-performance-empty',text:'Недостаточно данных для радара.'}),
      el('div',{class:'cs-performance-stats'},metricRows)
  ]);
  const modes=[['values','Показатели'],['radar','Радар']];
  const modeButtons=modes.map(([key,label])=>el('button',{type:'button',class:'btn',text:label,'aria-pressed':String(key==='values'),onclick:()=>{
    visualization.dataset.analyticsView=key;
    modeButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String(modes[i][0]===key)));
  }}));
  const stats=el('section',{class:'card-block cs-performance-card cs-v5-analysis-profile'},[
    el('div',{class:'cs-v5-analysis-head'},[small('КОМАНДНЫЙ ПРОФИЛЬ'),el('h2',{text:'Показатели команды'}),
      el('p',{text:'Полные розыгрыши: '+summary.complete+' из '+summary.rallies+' · протоколов: '+timelines.length+' (до '+limit+' последних)'}),
      small(period)]),
    radar?el('div',{class:'cs-v7-profile-switch',role:'group','aria-label':'Вид статистики'},modeButtons):null,
    visualization,
    activeMetric,
    el('details',{class:'cs-metric-definitions'},[el('summary',{text:'Как рассчитаны показатели'}),
      el('p',{text:'Атака, подача и блок: (очки − ошибки) ÷ попытки. Положительные приём и передача: положительные и идеальные действия ÷ оценённые попытки, если оценены все. Защита: выигранные розыгрыши после защиты ÷ розыгрыши с защитой.'}),
      el('p',{text:'Сравнивай с учётом количества действий; небольшая выборка не характеризует всю команду.'})])
  ]);
  let metric='count',selectedZone=null;
  const labels={count:'атак',point:'очков',error:'ошибок'};
  const legendMax=small(''),legendTitle=strong('');
  const zoneStatus=el('small',{class:'cs-zone-status',role:'status',text:'Выбери зону: покажу её долю среди атак с известной зоной.'});
  const zoneNodes=[];
  const controls=['count','point','error'].map((key,i)=>el('button',{class:'btn',type:'button',
    text:['Атаки','Очки','Ошибки'][i],'aria-pressed':String(i===0),onclick:()=>{metric=key;drawZone();}}));
  function drawZone(){
    const max=Math.max(0,...zones.zones.map(row=>row[metric]));
    controls.forEach((b,i)=>b.setAttribute('aria-pressed',String(['count','point','error'][i]===metric)));
    legendTitle.textContent=({count:'Атаки',point:'Очки',error:'Ошибки'})[metric];
    legendMax.textContent=max+' '+labels[metric];
    for(const [z,b] of zoneNodes){
      const n=zones.zones[z-1][metric];
      b.style.setProperty('--cs-heat',String(max?n/max:0));
      b.dataset.heat=n?'recorded':'zero';
      b.setAttribute('aria-label','Зона '+z+': '+n+' '+labels[metric]);
      b.setAttribute('aria-pressed',String(z===selectedZone));
      b.querySelector('strong').textContent=String(n);
    }
    if(selectedZone){
      const row=zones.zones[selectedZone-1],share=zones.known?Math.round(row.count/zones.known*100):0;
      zoneStatus.textContent='Зона '+selectedZone+' · '+row.count+' атак ('+share+'% с известной зоной) · очков: '+row.point+' · ошибок: '+row.error;
    }
  }
  const layout=zones.known?el('div',{class:'cs-v5-attack-court','aria-label':'Площадка: своя сторона слева, зоны направления атак справа'},[
    el('div',{class:'cs-v5-attack-origin','aria-hidden':'true'},[small('Своя сторона'),small('Зоны завершения не отмечены')]),
    el('div',{class:'cs-attack-map cs-zone-grid cs-v5-attack-destination',role:'group','aria-label':'Зоны назначения'},courtDisplayZones(1).map(z=>{
      const button=el('button',{class:'cs-attack-cell',type:'button',onclick:()=>{selectedZone=z;drawZone();}},[small('Зона '+z),strong('0')]);
      zoneNodes.push([z,button]);return button;
    }))
  ]):null;
  const heat=el('section',{class:'card-block cs-performance-card cs-v5-analysis-heat'},[
    el('div',{class:'cs-v5-analysis-head'},[small('КАРТА НАПРАВЛЕНИЙ'),el('h2',{text:'Зоны завершения атак'}),
      el('p',{text:'Зональные данные: '+zones.known+' из '+zones.total+'. Без точных координат.'})]),
    zones.known?el('div',{class:'cs-heat-modes',role:'group','aria-label':'Метрика карты атак'},controls):null,
    layout??el('p',{class:'cs-performance-empty',text:'Нет атак с указанной зоной.'}),
    zones.known?el('div',{class:'cs-v6-zone-legend'},[legendTitle,el('div',{class:'cs-heat-legend'},[small('0'),el('span',{'aria-hidden':'true'}),legendMax])]):null,
    zones.known?zoneStatus:null,
    action('Подробная карта и фильтры',openDetails,'btn wide')
  ]);
  if(zones.known)drawZone();
  return el('div',{class:'cs-performance-grid cs-v5-analysis'},[stats,heat,performanceComparisons(timelines,summary,players,period)]);
}
