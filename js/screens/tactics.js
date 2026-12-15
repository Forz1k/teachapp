import {studioIcon} from '../coach-studio-design.js';
import * as C from '../coach.js';
import * as W from '../workbench.js';
import {testDefinitions} from '../coach-season.js';
import {opponentHistory} from '../match-tactics.js';
import {todayIso,uid} from '../model.js';
import {initialMarkers,saveBoard,lineupOptions,lineupRoles,roleNames} from '../tactics.js';
import {el,openSheet,openCoachWorkspace,closeCoachWorkspace,coachWorkspaceId,closeSheet,toast,confirmDialog} from '../ui.js';
const p=text=>el('p',{text}),btn=(text,onclick,kind='')=>el('button',{type:'button',class:'btn wide '+kind,text,onclick});
const inp=(value='',type='text',props={})=>el('input',{value,type,...props});
const field=(name,node)=>el('label',{class:'field'},[el('span',{text:name}),node]);
const select=(rows,value)=>{const n=el('select',{},rows.map(([value,text])=>el('option',{value,text})));n.value=value??rows[0]?.[0]??'';return n;};
const card=(title,children)=>el('section',{class:'card-block coach-card'},[el('h3',{text:title}),...children]);
const stack=children=>el('div',{class:'coach-form'},children);
const ns='http://www.w3.org/2000/svg';
const svgNode=(tag,attrs={})=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
let markerCounter=0;
export function boardGraphic(board,{selected='',pending=null,onPoint=null,onSelect=null,wide=false}={}){
 const svg=svgNode('svg',{viewBox:wide?'0 0 600 300':'0 0 300 600',class:wide?'tactic-board cs-tactic-wide':'tactic-board',role:onSelect?'group':'img','aria-label':board.name||'Тактическая схема'});
 const uid='tactic-'+(++markerCounter),defs=svgNode('defs');
 const floor=svgNode('linearGradient',{id:uid+'-floor',x2:1,y2:1,gradientUnits:'objectBoundingBox'});
 floor.append(svgNode('stop',{offset:'0%', 'stop-color':'#bd946d'}),svgNode('stop',{offset:'100%','stop-color':'#936548'}));defs.append(floor);
 const mesh=svgNode('pattern',{id:uid+'-mesh',patternUnits:'userSpaceOnUse',width:5,height:4});
 mesh.append(svgNode('path',{d:'M0 0H5 M0 0V4',stroke:'#c3cfda','stroke-width':.5}));defs.append(mesh);svg.append(defs);
 const court=svgNode('g',wide?{transform:'matrix(0 1 -1 0 600 0)'}:{});svg.append(court);
 court.append(svgNode('rect',{x:0,y:0,width:300,height:600,rx:10,fill:'url(#'+uid+'-floor)'}),svgNode('rect',{x:8,y:8,width:284,height:584,rx:3,fill:'none',stroke:'#fff','stroke-width':3}));
 for(const y of [200,400])court.append(svgNode('line',{x1:8,x2:292,y1:y,y2:y,stroke:'#fff','stroke-width':2,opacity:.8}));
 court.append(svgNode('rect',{x:4,y:296,width:292,height:8,fill:'#192832',rx:1}),svgNode('rect',{x:4,y:296,width:292,height:8,fill:'url(#'+uid+'-mesh)',rx:1}));
 const id=uid+'-arrow';
 for(const [style,color] of [['move','#123D80'],['ball','#8D2E24']]){const m=svgNode('marker',{id:id+'-'+style,markerWidth:7,markerHeight:7,refX:6,refY:3.5,orient:'auto'});m.append(svgNode('path',{d:'M0 0L7 3.5L0 7z',fill:color}));defs.append(m);}
 for(const a of board.arrows){const c=a.style==='ball'?'#8D2E24':'#123D80';court.append(svgNode('line',{x1:a.from.x,y1:a.from.y,x2:a.to.x,y2:a.to.y,stroke:c,'stroke-width':3.5,'stroke-dasharray':a.style==='ball'?'5 4':'none','marker-end':'url(#'+id+'-'+a.style+')'}));}
 for(const m of board.markers){
  const marker=svgNode('circle',{cx:m.x,cy:m.y,r:17,fill:m.side==='ours'?'#194F91':'#9A3D54',stroke:m.id===selected?'#FFF2A0':'#fff','stroke-width':m.id===selected?4:2,...(onSelect?{tabindex:0,role:'button','aria-label':'Фишка '+m.label,'aria-pressed':String(m.id===selected)}:{})});
  if(onSelect){marker.addEventListener('click',e=>{e.stopPropagation();onSelect(m.id);});marker.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(m.id);}});}
  court.append(marker);
  const t=svgNode('text',{x:wide?600-m.y:m.x,y:(wide?m.x:m.y)+5,'text-anchor':'middle','font-size':m.label.length>4?9:13,'font-weight':750,fill:'white','pointer-events':'none'});t.textContent=m.label;svg.append(t);
 }
 if(pending)court.append(svgNode('circle',{cx:pending.x,cy:pending.y,r:8,fill:'none',stroke:'#123D80','stroke-width':3}));
 if(onPoint)svg.addEventListener('click',e=>{
  const ctm=court.getScreenCTM();if(!ctm)return;
  const point=svg.createSVGPoint();point.x=e.clientX;point.y=e.clientY;
  const {x,y}=point.matrixTransform(ctm.inverse());
  onPoint({x:Math.max(15,Math.min(285,Math.round(x))),y:Math.max(15,Math.min(585,Math.round(y)))});
 });
 return svg;
}
export function playback(board,{wide=false}={}){
 const graphic=boardGraphic(board,{wide}),lines=[...graphic.querySelectorAll('line[marker-end]')];
 if(!lines.length)return graphic;
 let current=-1,playing=false,animation=null;
 const status=p('Готово к просмотру · '+lines.length+' шагов');
 status.setAttribute('role','status');
 const progress=el('progress',{value:0,max:lines.length,'aria-label':'Шаги схемы'});
 const transportIcon=kind=>{
  const icon=studioIcon(kind==='play'?'play':'arrow');
  if(kind==='pause')icon.firstElementChild.setAttribute('d','M9 5v14 M15 5v14');
  if(kind==='back')icon.firstElementChild.setAttribute('transform','translate(24 0) scale(-1 1)');
  return icon;
 };
 const control=(name,kind,action)=>el('button',{class:'btn cs-v5-tactic-control',type:'button','aria-label':name,title:name,onclick:action},[el('span',{class:'cs-v5-sr-label',text:name}),transportIcon(kind)]);
 const position=el('span',{class:'cs-v5-tactic-position','aria-hidden':'true'});
 const markers=lines.length<=12?el('div',{class:'cs-v7-tactic-steps',role:'group','aria-label':'Сохранённые шаги'},lines.map((_,i)=>el('button',{
  class:'btn',type:'button','aria-label':'Шаг '+(i+1),text:String(i+1),onclick:()=>show(i,false)}))):null;
 const previous=control('Назад на шаг','back',()=>show(current-1,false));
 const next=control('Вперёд на шаг','next',()=>show(current+1,false));
 const play=control('Воспроизвести','play',()=>{
  if(playing){animation?.pause();playing=false;update();return;}
  if(animation?.playState==='paused'){playing=true;animation.play();update();return;}
  const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches||document.documentElement.dataset.motion==='off';
  show(current>=lines.length-1||current<0?0:current+1,!reduced);
 });
 function update(){
  progress.value=Math.max(0,current+1);
  previous.disabled=current<0;
  next.disabled=current>=lines.length-1;
  const action=playing?'Пауза':animation?.playState==='paused'?'Продолжить':'Воспроизвести';
  play.setAttribute('aria-label',action);play.title=action;play.firstChild.textContent=action;if(play.dataset.icon!==action){play.dataset.icon=action;play.lastChild.replaceWith(transportIcon(playing?'pause':'play'));}
  position.textContent=Math.max(0,current+1)+' / '+lines.length;
  if(markers)for(const [i,button] of [...markers.children].entries())button.setAttribute('aria-pressed',String(i===current));
  if(current<0){status.textContent='Готово к просмотру · '+lines.length+' шагов';return;}
  const arrow=board.arrows[current];
  const state=playing?'Воспроизводится':animation?.playState==='paused'?'Пауза':current===lines.length-1?'Завершено':'Готово';
  status.textContent=state+' · Шаг '+(current+1)+' из '+lines.length+' · '+(arrow.style==='ball'?'Траектория мяча':'Перемещение');
 }
 function show(index,auto){
  animation?.cancel();animation=null;playing=false;
  current=Math.max(-1,Math.min(index,lines.length-1));
  lines.forEach((line,i)=>{
   line.classList.toggle('cs-tactic-current',i===current);
   line.classList.toggle('cs-tactic-muted',current>=0&&i!==current);
  });
  const line=lines[current];
  if(!auto||!line?.animate){update();return;}
  const length=line.getTotalLength(),motion=line.animate(
   [{opacity:.12,strokeDasharray:length+'px',strokeDashoffset:length+'px'},
    {opacity:1,strokeDasharray:length+'px',strokeDashoffset:'0px'}],{duration:720,easing:'ease-out'});
  playing=true;animation=motion;update();
  motion.onfinish=()=>{
   if(animation!==motion||!graphic.isConnected)return;
   animation=null;
   if(playing&&current+1<lines.length&&!document.hidden)show(current+1,true);
   else{playing=false;update();}
  };
 }
 graphic.classList.add('cs-tactic-preview');update();
 return el('div',{class:'cs-tactic-playback'},[graphic,
  el('div',{class:'cs-v5-tactic-transport',role:'group','aria-label':'Шаги тактической схемы'},[play,previous,position,next,progress]),markers,status,
  p('Порядок стрелок задан тренером. Это схема, а не запись перемещений игроков.')]);
}
export function openBoardView(board,back=closeSheet){openSheet(stack([el('h2',{text:board.name}),playback(board),p(board.note),btn('Назад',back)]));}
function boardForm(team,existing,back){
 const b=existing||{},name=inp(b.name||''),note=el('textarea',{rows:3,maxlength:2000},[b.note||'']),draft={markers:structuredClone(b.markers||initialMarkers()),arrows:structuredClone(b.arrows||[])},undo=[],redo=[],holder=el('div',{class:'tactic-board-holder'}),markers=select([]),label=inp(''),side=select([['ours','Наши'],['theirs','Соперник']]),mode=select([['place','Переместить фишку'],['move','Стрелка перемещения'],['ball','Траектория мяча']]),status=p('');
 let pending=null,selected=draft.markers[0]?.id||'';
 const original=JSON.stringify(draft);
 let saved=false;
 const dirty=()=>!saved&&(original!==JSON.stringify(draft)||name.value!==(b.name||'')||note.value!==(b.note||''));
 const protect=e=>{if(dirty()){e.preventDefault();e.returnValue='';}};
 const exit=async()=>{
  if(dirty()&&!await confirmDialog({title:'Выйти без сохранения схемы?',text:'Изменения фишек и траекторий не записаны.',ok:'Выйти без сохранения'}))return;
  saved=true;await back();
 };

 const tools=el('div',{class:'cs-tactic-tools',role:'group','aria-label':'Инструменты площадки'},
  [['place','pointer','Фишки'],['move','arrow','Перемещение'],['ball','ball','Траектория мяча']].map(([value,glyph,title])=>
   el('button',{class:'btn',type:'button','data-mode':value,'aria-label':title,title,onclick:()=>{mode.value=value;mode.onchange();}},
    [studioIcon(glyph)])));

 function checkpoint(){redo.length=0;undo.push(structuredClone(draft));if(undo.length>50)undo.shift();}
 function draw(){
  for(const button of tools.children)button.setAttribute('aria-pressed',String(button.dataset.mode===mode.value));
  markers.replaceChildren(...draft.markers.map(m=>el('option',{value:m.id,text:(m.side==='ours'?'Наши · ':'Соперник · ')+m.label})));
  if(!draft.markers.some(m=>m.id===selected))selected=draft.markers[0]?.id||'';markers.value=selected;
  const m=draft.markers.find(m=>m.id===selected);label.value=m?.label||'';side.value=m?.side||'ours';
  status.textContent=mode.value==='place'?'Коснитесь фишки, затем новой позиции на площадке.':pending?'Коснитесь конца стрелки.':'Коснитесь начала стрелки.';
  holder.replaceChildren(boardGraphic({...draft,name:name.value},{selected,pending,wide:true,onSelect:mode.value==='place'?id=>{selected=id;draw();}:null,onPoint:point=>{if(mode.value==='place'){const m=draft.markers.find(m=>m.id===selected);if(m&&(m.x!==point.x||m.y!==point.y)){checkpoint();Object.assign(m,point);}}else if(!pending)pending=point;else{if(draft.arrows.length>=100)return toast('Максимум 100 стрелок');if(point.x!==pending.x||point.y!==pending.y){checkpoint();draft.arrows.push({id:uid('arrow'),style:mode.value,from:pending,to:point});}pending=null;}draw();}}));
 }
 markers.onchange=()=>{selected=markers.value;draw();};mode.onchange=()=>{pending=null;draw();};draw();
 const save=btn('Сохранить схему',async()=>{save.disabled=true;try{await saveBoard({id:b.id,kind:'tacticBoard',teamId:team.id,name:name.value.trim(),note:note.value.trim(),markers:draft.markers,arrows:draft.arrows,revision:b.revision??0});saved=true;await back();}catch(e){toast(e.message);}finally{save.disabled=false;}},'primary');
 const sheet=stack([el('header',{class:'cs-v5-workspace-head'},[el('h2',{text:'Редактор схемы'}),p(team.name)]),
 el('div',{class:'cs-tactic-editor'},[el('div',{class:'coach-stack'},[el('div',{class:'cs-tactic-tool-court'},[tools,holder]),status,el('details',{class:'cs-v6-tactics-commands'},[el('summary',{text:'История изменений'}),el('div',{class:'cs-tactic-controls'},[
 btn('Отменить изменение',()=>{const prev=undo.pop();if(prev){redo.push(structuredClone(draft));Object.assign(draft,prev);pending=null;draw();}}),
 btn('Повторить изменение',()=>{const next=redo.pop();if(next){undo.push(structuredClone(draft));Object.assign(draft,next);pending=null;draw();}})
 ])])]),el('div',{class:'coach-stack'},[field('Название',name),field('Фишка',markers),el('div',{class:'coach-columns'},[field('Подпись (номер / роль)',label),field('Сторона',side)]),btn('Изменить фишку',()=>{const m=draft.markers.find(m=>m.id===selected);if(m&&label.value.trim()&&label.value.length<=12){checkpoint();m.label=label.value.trim();m.side=side.value;draw();}}),btn('+ Фишка',()=>{if(draft.markers.length<24){checkpoint();selected=uid('marker');draft.markers.push({id:selected,label:String(draft.markers.length+1),side:side.value,x:150,y:side.value==='ours'?500:100});draw();}}),btn('Убрать выбранную фишку',()=>{if(selected){checkpoint();draft.markers=draft.markers.filter(m=>m.id!==selected);draw();}}),btn('Убрать последнюю стрелку',()=>{if(draft.arrows.length){checkpoint();draft.arrows.pop();pending=null;draw();}}),field('Методические заметки',note),save,btn('Назад',exit)])])]);
 sheet.classList.add('cs-tactic-sheet');
 const workspace=openCoachWorkspace('tactics',sheet,{fullHeight:true,onBack:exit,canNavigate:()=>{
   if(!dirty())return true;toast('Сохрани схему или нажми «Назад», чтобы выйти без сохранения.');return false;
 },onClose:()=>window.removeEventListener('beforeunload',protect)});
 if(workspace?.classList.contains('cs-workspace-page'))window.addEventListener('beforeunload',protect);
}
export async function openTacticBoards(team){
 let selected=null;
 async function draw(){
  try{
   const rows=(await W.listWork('tacticBoard')).filter(b=>b.teamId===team.id);
   const detail=el('section',{class:'card-block cs-tactical-detail'}),list=el('nav',{'aria-label':'Мои схемы',class:'cs-tactical-list'});
   const picker=rows.length?select(rows.map(b=>[b.id,b.name]),selected??rows[0].id):null;
   picker?.classList.add('cs-tactic-mobile-picker');
   picker?.setAttribute('aria-label','Выбрать тактическую схему');
   if(picker)picker.onchange=()=>change(picker.value);
   const create=team.archived?null:btn('+ Схема',()=>boardForm(team,null,draw),'primary');
   function change(id){
    selected=id;if(picker)picker.value=id;const board=rows.find(b=>b.id===id);
    [...list.querySelectorAll('button[data-board]')].forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.board===id)));
    detail.replaceChildren(...(board?[
     el('h3',{text:board.name}),playback(board,{wide:true}),board.note?p(board.note):null,
     el('div',{class:'cs-tactic-controls cs-v7-tactic-actions'},[
      team.archived?null:btn('Открыть / редактировать',()=>boardForm(team,board,draw),'primary'),
      team.archived?null:el('details',{},[el('summary',{text:'Действия'}),
       btn('Копировать',()=>boardForm(team,{...board,id:undefined,name:board.name+' (копия)'},draw)),
       btn('Удалить',async()=>{if(!await confirmDialog({title:'Удалить схему?',text:'Снимки в конспектах останутся.',ok:'Удалить',danger:true}))return;try{await W.deleteWork(board.id,'tacticBoard');await draw();}catch(e){toast(e.message);}})])
     ])
    ]:[p('Сохрани первую схему, чтобы открыть площадку и воспроизведение.')]).filter(Boolean));
   }
   for(const board of rows){
    const button=btn(board.name,()=>change(board.id));
    button.dataset.board=board.id;button.prepend(studioIcon('tactic'));list.append(button);
   }
   if(create)list.append(create);
   change(rows.find(b=>b.id===selected)?.id??rows[0]?.id??null);
   const sheet=stack([
    el('header',{class:'cs-v5-workspace-head'},[el('h2',{text:'Тактические схемы'}),p(team.name),document.documentElement.dataset.workspace==='coach'?null:el('button',{class:'btn',type:'button',text:'Закрыть',onclick:()=>coachWorkspaceId()?closeCoachWorkspace():closeSheet()})]),
    el('div',{class:'cs-tactical-workspace'},[picker,el('div',{class:'cs-v5-tactic-library'},[el('strong',{text:'Мои схемы'}),list]),detail])
   ]);
   sheet.classList.add('cs-tactic-sheet');openCoachWorkspace('tactics',sheet,{fullHeight:true});
  }catch(e){toast(e.message);}
 }
 await draw();
}
const labelPlayer=p=>p?(p.number==null?'':'№'+p.number+' ')+p.name:'—';
export function openLineupAssistant(team,view,back=closeSheet){
 const scheme=select([['5-1','5–1'],['4-2','4–2']],'5-1'),date=inp(todayIso(),'date'),from=inp('','date'),to=inp(todayIso(),'date'),defs=testDefinitions(view.tests).filter(([,d])=>d.kind==='skill'),methods=Object.fromEntries(['setter','outside','middle','opposite'].map(role=>[role,select([['','Только амплуа'],...defs.map(([k,d])=>[k,d.name+' · '+d.protocol])])])),body=el('div',{class:'coach-stack'}),players=view.players.filter(p=>!p.archived);
 const opponent=select([['','Все соперники'],...opponentHistory(view.matches).map(o=>[o.key,o.name])]);
 const checks=players.map(player=>{const n=el('input',{type:'checkbox'});n.checked=true;return {player,n};}),picked=el('details',{},[el('summary',{text:'Участники (подтвердите вручную)'}),...checks.map(({player,n})=>field(labelPlayer(player),n))]);
 const clear=()=>body.replaceChildren(p('Нажмите «Предложить варианты» после изменения параметров.'));
 for(const n of [scheme,date,from,to,opponent,...Object.values(methods),...checks.map(x=>x.n)])n.onchange=clear;
 const gen=async()=>{
  try{
   const {data}=await C.loadCoachTeamScope(team.id,'dossier'),fresh=C.teamView(data,team.id),opts={scheme:scheme.value,date:date.value,from:from.value,to:to.value,opponent:opponent.value,methods:Object.fromEntries(Object.entries(methods).map(([k,n])=>[k,n.value])),selected:checks.filter(x=>x.n.checked).map(x=>x.player.id)};
   const a=lineupOptions(fresh,opts),byId=new Map(fresh.players.map(p=>[p.id,p]));
   body.replaceChildren(p('Доступны для рассмотрения: '+a.available+' · не предложены по внесённым ограничениям: '+a.excluded.length+'. Это не медицинский допуск.'));
   body.append(p('Совместная игра: подробных матчей '+a.matchEvidence.detailed+' из '+a.matchEvidence.total+(opts.opponent?' против выбранного соперника':' по всем соперникам')+'. Тесты не фильтруются по сопернику.'));
   if(!a.options.length)body.append(p('Не найден состав из шести разных игроков с заданными амплуа. Измените выбор вручную.'));
   for(const [i,o] of a.options.entries()){
    const name=inp('Вариант '+(i+1)+' · '+scheme.value),libero=select([['','Без либеро'],...a.liberos.map(id=>[id,labelPlayer(byId.get(id))])]);
    body.append(card('Вариант '+(i+1),[p('Точных амплуа: '+o.exact+'/6 · сопоставимых показателей: '+o.known+'/6 · пары с историей: '+o.paired),...o.ids.map((id,j)=>p('P'+(j+1)+' · '+roleNames[o.roles[j]]+' · '+labelPlayer(byId.get(id))+(o.evidence[j]?' · '+Math.round(o.evidence[j].value*10)/10+'% ('+o.evidence[j].attempts+' попыток)':' · без сравнимой выборки'))),field('Либеро',libero),field('Название шаблона',name),btn('Сохранить расстановку',async()=>{try{
      if(!await confirmDialog({title:'Сохранить предложенный шаблон?',text:'Проверьте состав, позиции и актуальные ограничения. Матч не запускается.',ok:'Сохранить'}))return;
      const latest=C.teamView((await C.loadCoachTeamScope(team.id,'dossier')).data,team.id),recheck=lineupOptions(latest,opts);
      if(!recheck.options.some(x=>JSON.stringify(x.ids)===JSON.stringify(o.ids))||libero.value&&!recheck.liberos.includes(libero.value))throw Error('Состав или данные изменились. Сформируйте варианты заново');
      await C.saveLineup({teamId:team.id,name:name.value,scheme:opts.scheme,lineup:o.ids,roster:[...o.ids,...(libero.value?[libero.value]:[])],libero:libero.value||null});toast('Шаблон сохранён');back();
     }catch(e){toast(e.message);}},'primary')]));
   }
  }catch(e){body.replaceChildren(p(e.message));}
 };
 clear();openSheet(stack([el('h2',{text:'Помощник стартового состава'}),p('Предложения эвристические: амплуа, достаточность выбранных сопоставимых тестов, наблюдаемая совместная игра. Универсальные игроки могут закрыть позицию. Не гарантирует оптимум и не заменяет решение тренера.'),field('Схема',scheme),field('Дата матча / проверки',date),el('div',{class:'coach-columns'},[field('Статистика с',from),field('По',to)]),field('Соперник для истории сочетаний',opponent),...Object.entries(methods).map(([role,n])=>field('Методика · '+roleNames[role],n)),picked,btn('Предложить варианты',gen,'primary'),body,btn('Назад',back)]));
}
