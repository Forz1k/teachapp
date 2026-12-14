import {el,icon} from '../ui.js';
import {matchScore,playerAttendance,indexPlayerRecords} from '../coach-analytics.js';
import {filterPlayers,timeline,season} from '../coach-studio.js';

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

export function schedule(exercises){
  const {blocks,total}=timeline(exercises);
  return el('div',{class:'cs-timeline'},[strong('План · '+(total===null?'уточни длительность':total+' мин')),
    ...blocks.map(({start,end},i)=>el('div',{},[small(end===null?'—':start+'–'+end+' мин'),strong(exercises[i].name||'Упражнение '+(i+1))]))]);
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
