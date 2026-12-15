/* Spectator analysis. Only scores and bounded, already-public rally events;
 * never filled with guessed rallies, winning thresholds, or player data. */
import {readPublicCourtMotion} from './public-court-data.js';
import {reasons} from './match-protocol.js';

const sides=['ours','theirs'];
const pointKinds={kill:'attack',tip:'tip',block:'block',ace:'ace'};
const errorKinds=new Set(['serveError','attackError','receiveError','defenseError','setError','netError','otherError']);
const scoreOK=value=>sides.every(k=>Number.isInteger(value?.[k])&&value[k]>=0&&value[k]<=9999);
const zero=()=>({ours:0,theirs:0});
const totals=value=>value.ours+value.theirs;
const tally=()=>({attack:0,tip:0,ace:0,block:0,errors:0,unclassified:0});
const same=(a,b)=>a?.ours===b?.ours&&a?.theirs===b?.theirs;
const onePoint=(prior,next,side)=>sides.every(k=>next[k]-prior[k]===(k===side?1:0));
const maxRallies=500;
const MISSING_FORECAST='Оценка недоступна: недостаточно проверенных данных о регламенте и результатах команд.';

function parseEvent(raw){
 if(!raw||!Number.isInteger(raw.set)||raw.set<1||raw.set>5||!sides.includes(raw.actor)||!sides.includes(raw.side)||typeof raw.score!=='string'||!/^\d{1,4}:\d{1,4}$/.test(raw.score)||!Object.hasOwn(reasons,raw.kind))return null;
 const [ours,theirs]=raw.score.split(':').map(Number),score={ours,theirs};
 if(!score[raw.side])return null;
 return {set:raw.set,score,side:raw.side,actor:raw.actor,kind:raw.kind,cleanAttack:raw.kind==='kill'&&raw.cleanAttack===true,index:totals(score)};
}
function matchSetScores(match){
 const sets=new Map();
 for(const [i,v] of (Array.isArray(match?.sets)?match.sets.slice(0,5):[]).entries())if(scoreOK(v))sets.set(i+1,{score:{ours:v.ours,theirs:v.theirs},finished:true});
 const isDetail=['live','break','finished'].includes(match?.status)&&Number.isInteger(match.set)&&match.set>=1&&match.set<=5;
 if(isDetail&&scoreOK(match.score)&&!sets.has(match.set))sets.set(match.set,{score:{ours:match.score.ours,theirs:match.score.theirs},finished:match.status!=='live'});
 return sets;
}
export function publicMatchAnalytics(match,{events=match?.events}={}){
 const setScores=matchSetScores(match),rowsBySet=new Map();
 for(const raw of Array.isArray(events)?events.slice(-maxRallies):[]){
  const row=parseEvent(raw),bound=setScores.get(row?.set);
  if(!row||!bound||sides.some(k=>row.score[k]>bound.score[k]))continue;
  const rows=rowsBySet.get(row.set)||[],prior=rows.at(-1)?.score??zero();
  // Duplicate / reversed score points are not trusted as new events.
  if(totals(row.score)<=totals(prior)||sides.some(k=>row.score[k]<prior[k]+(k===row.side?1:0)))continue;
  rows.push({...row,connected:onePoint(prior,row.score,row.side)});
  rowsBySet.set(row.set,rows);
 }
 const sets=[...setScores].sort((a,b)=>a[0]-b[0]).map(([number,{score,finished}])=>{
  const rows=rowsBySet.get(number)||[],bySide={ours:tally(),theirs:tally()};
  for(const row of rows){
   const key=pointKinds[row.kind];
   if(key&&row.actor===row.side)bySide[row.side][key]++;
   else if(errorKinds.has(row.kind)&&row.actor!==row.side)bySide[row.actor].errors++;
   else bySide[row.side].unclassified++;
  }
  const last=rows.at(-1);
  const complete=rows.length===totals(score)&&rows.every(r=>r.connected)&&(!last||same(last.score,score));
  return {number,score,finished,rows,bySide,complete};
 });
 const bySide={ours:tally(),theirs:tally()};
 for(const s of sets)for(const side of sides)for(const key of Object.keys(bySide[side]))bySide[side][key]+=s.bySide[side][key];
 return {sets,bySide,pointTotal:sets.reduce((sum,s)=>({ours:sum.ours+s.score.ours,theirs:sum.theirs+s.score.theirs}),zero()),rallies:sets.reduce((n,s)=>n+s.rows.length,0)};
}

const within=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
const validateFormat=f=>f&&[1,3,5].includes(f.bestOf)&&within(f.target,1,99)&&within(f.decider,1,99)&&within(f.winBy,1,3)&&(f.pointCap===null||within(f.pointCap,f.bestOf===1?f.target:Math.max(f.target,f.decider),120));

/* Optional forecast input is not read from the current Firebase payload. It
 * is accepted only from a future verified source with a relevant sample and
 * the actual rules of the fixture. Point odds are fixed by the model, not an
 * implied proof of momentum, fitness, lineup, or results of fan voting. */
function setWinProbability(f,target,ours,theirs,p){
 const memo=new Map(),cap=f.pointCap,w=f.winBy;
 const ratio=(1-p)/p;
 function visit(a,b){
  const high=Math.max(a,b),d=a-b;
  if(high>=target&&d!==0&&(Math.abs(d)>=w||(cap!==null&&high>=cap)))return d>0?1:0;
  if(cap===null&&Math.min(a,b)>=Math.max(0,target-w)){
   return Math.abs(p-.5)<1e-10?(d+w)/(2*w):(1-ratio**(d+w))/(1-ratio**(2*w));
  }
  const key=a+':'+b;if(memo.has(key))return memo.get(key);
  const v=p*visit(a+1,b)+(1-p)*visit(a,b+1);memo.set(key,v);return v;
 }
 return visit(ours,theirs);
}

export function publicVictoryEstimate(match,{fresh=false,rehearsal=false,forecast=null}={}){
 if(!fresh||rehearsal||!['live','break'].includes(match?.status)||!scoreOK(match.score)||!scoreOK(match.setsWon)||!forecast||forecast.verified!==true||forecast.matchId!==match.id)return null;
 const {format:f,won,sample,matches}=forecast;
 if(!validateFormat(f)||!within(matches,8,10000)||!within(sample,300,100000)||!within(won,1,sample-1))return null;
 const wins=Math.floor(f.bestOf/2)+1,{ours,theirs}=match.setsWon,played=ours+theirs;
 if(ours>=wins||theirs>=wins||played>=f.bestOf||match.set!==played+(match.status==='live'?1:0)||!Array.isArray(match.sets)||match.sets.length!==played||match.sets.some(s=>!scoreOK(s)||s.ours===s.theirs)||match.sets.filter(s=>s.ours>s.theirs).length!==ours)return null;
 const cap=f.pointCap, targetFor=n=>f.bestOf>1&&n===f.bestOf?f.decider:f.target;
 const winner=(s,target)=>{const hi=Math.max(s.ours,s.theirs),gap=Math.abs(s.ours-s.theirs);return hi>=target&&gap>0&&(gap>=f.winBy||(cap!==null&&hi>=cap));};
 for(let i=0;i<played;i++){
  const s=match.sets[i],prior=s.ours>s.theirs?{...s,ours:s.ours-1}:{...s,theirs:s.theirs-1},target=targetFor(i+1);
  if(!winner(s,target)||winner(prior,target)||(cap!==null&&Math.max(s.ours,s.theirs)>cap))return null;
 }
 if(match.status==='break'&&!same(match.sets.at(-1),match.score))return null;
 if(match.status==='live'){
  const high=Math.max(match.score.ours,match.score.theirs);
  if(winner(match.score,targetFor(match.set))||(cap!==null&&high>=cap))return null;
 }
 // Wilson bounds for the point-rate sample, then propagate them through the
 // deterministic scoring model. Omit an estimate that is not informative.
 const mean=won/sample,z=1.96,mid=(mean+z*z/(2*sample))/(1+z*z/sample),half=z*Math.sqrt(mean*(1-mean)/sample+z*z/(4*sample*sample))/(1+z*z/sample);
 const rate=x=>Math.max(.001,Math.min(.999,x));
 function evaluate(p){
  const memo=new Map();
  function visit(a,b,first=false){
   if(a===wins)return 1;if(b===wins)return 0;
   const key=a+':'+b;if(!first&&memo.has(key))return memo.get(key);
   const target=targetFor(a+b+1),score=first&&match.status==='live'?match.score:zero(),q=setWinProbability(f,target,score.ours,score.theirs,p);
   const v=q*visit(a+1,b)+(1-q)*visit(a,b+1);
   if(!first)memo.set(key,v);return v;
  }
  return visit(ours,theirs,true);
 }
 const low=evaluate(rate(mid-half)),high=evaluate(rate(mid+half)),center=evaluate(rate(mean));
 if(!Number.isFinite(center)||!Number.isFinite(low)||!Number.isFinite(high)||high-low>.35)return null;
 const bounded=v=>Math.max(0,Math.min(100,v));
 return {percent:bounded(Math.round(center*20)*5),low:bounded(Math.floor(low*20)*5),high:bounded(Math.ceil(high*20)*5),sample,matches};
}

const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);return n;};
const svg=(tag,attrs={})=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
const createButton=(label,cls='archive-link')=>{const b=el('button',cls,label);b.type='button';return b;};
const sep=' : ',scoreText=s=>s.ours+sep+s.theirs,margin=s=>s.ours-s.theirs;
const signed=v=>v<0?'−'+Math.abs(v):v>0?'+'+v:'0';
const choices=new Map();
function saveChoice(key,value){
 choices.delete(key);choices.set(key,value);
 if(choices.size>24)choices.delete(choices.keys().next().value);
}
const metrics=[['attack','Атаки навылет'],['tip','Скидки навылет'],['block','Блоки с очком'],['ace','Эйсы'],['errors','Ошибки, отмеченные как причина очка']];

function eventDescription(row,names){
 if(!row)return '';
 const kind=row.cleanAttack?'Атака в чистое поле':row.kind==='point'?'Очко без детализации':reasons[row.kind];
 return row.actor===row.side?kind:kind+' · '+names[row.actor];
}
function chart(rows,current,mode,names,select){
 const width=400,height=148,left=36,right=12,top=10,bottom=28,rep=height-bottom,chartWidth=width-left-right;
 const domain=rows[0].connected?[{index:0,score:zero(),connected:false},...rows]:rows;
 const isLead=mode==='lead';
 const max=Math.max(1,...domain.map(r=>isLead?Math.abs(margin(r.score)):Math.max(r.score.ours,r.score.theirs)));
 const min=isLead?-max:0,first=domain[0].index,last=domain.at(-1).index;
 const x=i=>left+(last===first?chartWidth/2:chartWidth*(i-first)/(last-first));
 const y=n=>top+(rep-top)*(max-n)/(max-min);
 const graphic=svg('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':isLead?'Преимущество по опубликованным розыгрышам':'Изменение счёта по опубликованным розыгрышам',class:'match-flow-chart v5-flow-chart'});
 // Convert taps to chart coordinates even inside a scaled or letterboxed SVG.
 graphic.onclick=event=>{
  const matrix=graphic.getScreenCTM?.();
  if(!matrix)return;
  const point=graphic.createSVGPoint();point.x=event.clientX;point.y=event.clientY;
  const tap=point.matrixTransform(matrix.inverse()).x;
  if(tap<left-4||tap>width-right+4)return;
  let closest=0;
  for(let i=1;i<rows.length;i++){
   if(Math.abs(x(rows[i].index)-tap)<Math.abs(x(rows[closest].index)-tap))closest=i;
  }
  select(closest);
 };
 const axes=isLead?[max,0,-max]:[max,Math.floor(max/2),0];
 for(const value of new Set(axes)){
  graphic.append(svg('line',{x1:left,x2:width-right,y1:y(value),y2:y(value),class:value===0?'flow-zero':'flow-grid'}));
  const label=svg('text',{x:left-6,y:y(value)+4,'text-anchor':'end',class:'flow-text'});label.textContent=isLead?signed(value):value;graphic.append(label);
 }
 for(const i of new Set([first,last])){
  const label=svg('text',{x:x(i),y:height-9,'text-anchor':first===last?'middle':i===first?'start':'end',class:'flow-text'});label.textContent=i===0?'Старт':'№ '+i;graphic.append(label);
 }
 graphic.append(svg('line',{x1:x(current.index),x2:x(current.index),y1:top,y2:rep,class:'flow-cursor'}));
 const series=isLead?[['lead',r=>margin(r.score)]]:[['ours',r=>r.score.ours],['theirs',r=>r.score.theirs]];
 for(const [name,value] of series){
  const words=domain.map((r,i)=>(i>0&&r.connected?'L':'M')+x(r.index).toFixed(2)+' '+y(value(r)).toFixed(2));
  // Each known sequence has its own area. Never shade across an unpublished gap.
  let start=0;
  for(let end=0;end<domain.length;end++){
   if(domain[end+1]?.connected)continue;
   if(start<end){
    const d=words.slice(start,end+1).join(' ')+' L'+x(domain[end].index)+' '+y(0)+' H'+x(domain[start].index)+'Z';
    graphic.append(svg('path',{d,class:'flow-area flow-'+name}));
   }
   start=end+1;
  }
  graphic.append(svg('path',{d:words.join(' '),class:'flow-line flow-'+name}));
  for(const row of domain){
   const dot=svg('circle',{cx:x(row.index),cy:y(value(row)),r:row===current?4.7:domain.length>42?1.2:1.9,class:'flow-dot flow-'+name});
   const label=svg('title');label.textContent=(name==='lead'?'Разница '+signed(value(row)):names[name]+': '+value(row))+' · '+scoreText(row.score);dot.append(label);graphic.append(dot);
  }
 }
 return graphic;
}

// A target is a schematic receiving zone, not a measured landing coordinate.
function targetMap(moments,set,names){
 const counts={ours:Array(7).fill(0),theirs:Array(7).fill(0)};
 const seen=new Set();
 for(const m of moments){
  if(m.set!==set.number||!m.to||!['kill','ace','tip','receiveError'].includes(m.kind))continue;
  if(m.to.side===m.winner||!set.rows.some(r=>r.kind===m.kind&&r.actor===m.actor&&r.side===m.winner&&same(r.score,m.after)))continue;
  const key=scoreText(m.after);
  if(seen.has(key))continue;
  seen.add(key);counts[m.to.side][m.to.zone]++;
 }
 const sample=seen.size;
 if(!sample)return null;
 const block=el('section','flow-map'),court=el('div','flow-map-court');
 block.append(el('h3','','Зоны приёма'),el('p','match-flow-note','Последние розыгрыши с указанной зоной · '+sample));
 const peak=Math.max(...counts.ours,...counts.theirs);
 for(const side of sides){
  const half=el('div','flow-map-team'),grid=el('div','flow-map-grid');
  const order=side==='ours'?[5,4,6,3,1,2]:[2,1,3,6,4,5];
  for(const zone of order){
   const count=counts[side][zone],cell=el('div','flow-map-cell');
   cell.style.setProperty('--intensity',String(count/peak));
   cell.append(el('small','','Зона '+zone),el('strong','',count||'·'));
   grid.append(cell);
  }
  half.append(el('b','',names[side]),grid);court.append(half);
 }
 block.append(court,el('p','match-flow-note','Схема по данным розыгрышей. Число показывает, сколько раз мяч направляли в зону. Точка означает, что таких эпизодов в выборке нет.'));
 return block;
}

function teamComparison(stats,names,title,{published,points,continuous}){
 const block=el('div','match-flow-stats v5-stat-card'),table=el('table','v5-stat-comparison');
 const classified=published-stats.ours.unclassified-stats.theirs.unclassified;
 const complete=continuous&&classified===points;
 const observed=metrics.filter(([key])=>complete||sides.some(side=>stats[side][key]>0));
 block.append(el('h3','',title),el('p','match-flow-note','Причина известна для '+classified+' из '+points+' розыгрышей по счёту.'));
 if(!observed.length){block.append(el('p','match-flow-note','Опубликованных причин недостаточно для сравнения.'));return block;}
 const caption=el('caption','visually-hidden',title+' · опубликованные розыгрыши');
 table.append(caption);
 const thead=table.createTHead(),header=thead.insertRow();
 for(const label of ['Показатель',names.ours,names.theirs]){const cell=el('th','',label);cell.scope='col';header.append(cell);}
 const body=table.createTBody();
 for(const [key,label] of observed){
  const row=body.insertRow(),title=el('th','',label);title.scope='row';row.append(title);
  const peak=Math.max(1,stats.ours[key],stats.theirs[key]);
  for(const side of sides){
   const count=stats[side][key],cell=row.insertCell();
   cell.append(el('span','v5-stat-number',count||(!complete?'—':'0')));
   cell.dataset.side=side;
   cell.style.setProperty('--extent',100*count/peak+'%');
  }
 }
 block.append(table,el('p','match-flow-note',complete?'Только опубликованные причины очков, не все игровые действия.':'Только опубликованные причины очков. Прочерк означает, что данных нет, а не ноль.'));
 return block;
}

export function publicMatchAnalyticsPanel(match,teamName,options={}){
 const data=options.analysis??publicMatchAnalytics(match,options);if(!data.sets.length)return null;
 const names={ours:teamName||'Наша команда',theirs:match.opponent||'Соперник'};
 const key=(options.rehearsal?'test:':'match:')+String(match.id??'');
 let saved=choices.get(key)??null;
 const panel=el('section','card match-flow-panel v5-flow-analyst');
 const sectionTitle=el('h2','',options.compact?'График счёта':'Ход матча и статистика');
 const header=el('header','volley-flow-header');
 const title=el('div','volley-flow-title');
 title.append(el('p','sport-eyebrow','АНАЛИТИКА МАТЧА'),sectionTitle);
 const teams=el('ul','volley-flow-teams');
 for(const side of sides){const item=el('li','',names[side]);item.dataset.side=side;teams.append(item);}
 header.append(title,teams);panel.append(header);
 const summaries=el('ol','match-flow-sets'),summaryTitle=el('h3','','Счёт по партиям');
 const available=data.sets.filter(s=>s.rows.length);
 for(const s of data.sets){
  const row=el('li','flow-set-slot');
  row.dataset.edge=s.score.ours===s.score.theirs?'equal':s.score.ours>s.score.theirs?'ours':'theirs';
  const selectable=available.length>1&&s.rows.length>0;
  const gap=Math.abs(margin(s.score));
  const leadName=s.score.ours===s.score.theirs?null:names[s.score.ours>s.score.theirs?'ours':'theirs'];
  const item=selectable?createButton('','match-flow-set-result'):el('div','match-flow-set-result'),label=el('span','','Партия '+s.number+(s.finished?'':' · текущая')),value=el('strong','',scoreText(s.score)),diff=el('small','v5-set-magnitude',null,
   el('span','v5-set-edge-team',leadName?leadName+' ':null),el('b','',leadName?'+'+gap:'Равный счёт'));
  if(selectable){
   item.dataset.matchControl='flow-set-'+s.number;
   item.onclick=()=>selectSet(s);
  }
  item.append(label,value,diff);row.append(item);summaries.append(row);
 }
 panel.append(summaryTitle,summaries);
 if(data.sets.length>1)panel.append(el('p','match-flow-note','Очки по опубликованным партиям: '+scoreText(data.pointTotal)));
 let forecastNote=null;
 if(match.status==='live'||match.status==='break'){
  const estimate=publicVictoryEstimate(match,options);
  const note=estimate?'Оценка победы '+names.ours+': около '+estimate.percent+'% (диапазон '+estimate.low+'–'+estimate.high+'%; '+estimate.matches+' матчей, '+estimate.sample+' розыгрышей). Оценка зависит от модели и не гарантирует результат.':MISSING_FORECAST;
  if(estimate||!options.compact)forecastNote=el('p','match-flow-note match-flow-forecast',note);
  if(estimate){panel.append(forecastNote);forecastNote=null;}
 }

 if(!available.length){
  panel.append(el('p','match-flow-note','Розыгрыши не опубликованы. График, повтор и детализация недоступны.'));
  if(forecastNote)panel.append(forecastNote);
  return panel;
 }

 const supportsReplay=match.status==='finished'||(!['live','break','finished'].includes(match.status)&&data.sets.every(s=>s.finished));
 let set=available.find(s=>s.number===saved?.set)||available.at(-1),mode=['lead','score'].includes(saved?.mode)?saved.mode:options.broadcast?'lead':'score',picked=selectInitial(),timer=null;
 function selectInitial(){return set.rows.findIndex(r=>r.index===saved?.index)>=0?set.rows.findIndex(r=>r.index===saved.index):set.rows.length-1;}
 const lottery=el('div','match-flow-actions');
 const picker=el('select','match-flow-select');picker.dataset.matchControl='flow-set';picker.setAttribute('aria-label','Выберите партию для графика');
 for(const s of available){const option=el('option','','Партия '+s.number);option.value=String(s.number);picker.append(option);}
 const scoreBtn=createButton('Счёт'),leadBtn=createButton('Преимущество');scoreBtn.dataset.matchControl='flow-score';leadBtn.dataset.matchControl='flow-lead';
 const modePicker=el('div','match-flow-actions match-flow-mode');modePicker.setAttribute('role','group');modePicker.setAttribute('aria-label','График');modePicker.append(scoreBtn,leadBtn);
 if(available.length>1)lottery.append(picker);
 else lottery.append(el('strong','flow-current-set','Партия '+available[0].number));
 lottery.append(modePicker);
 const coverage=el('p','match-flow-note match-flow-coverage');
 const graph=el('div','match-flow-graph'),legend=el('div','match-flow-legend');
 const home=el('span','our-team',names.ours),away=el('span','away-team',names.theirs);
 legend.append(home,away);
 const detail=el('div','match-flow-selected'),point=el('strong','rally-score match-flow-score'),description=el('div','match-flow-description');
 detail.append(point,description);
 const slider=el('input','rally-slider match-flow-slider');slider.type='range';slider.min='0';slider.step='1';
 const previous=createButton('Назад'),next=createButton('Вперёд'),latest=createButton('К последнему','archive-link rally-latest'),play=createButton('Начать повтор');
 previous.dataset.matchControl='flow-previous';next.dataset.matchControl='flow-next';play.dataset.matchControl='flow-play';
 const controls=el('div','match-flow-actions');controls.append(previous,next,latest);if(supportsReplay)controls.append(play);
 const comparison=el('div','match-flow-comparison');
 const motion=match.courtMotion&&scoreOK(match.score)?readPublicCourtMotion(match.courtMotion,match):null;
 const columns=el('div','flow-columns'),reader=el('div','flow-reader'),mapSlot=el('div','v4-flow-map-slot');
 reader.append(lottery,legend,graph,slider,detail,controls,coverage);
 columns.append(reader,comparison,mapSlot);mapSlot.hidden=true;panel.append(columns);
 if(supportsReplay)panel.append(el('p','match-flow-note','Повтор показывает только опубликованные события. Паузы между ними условные.'));
 if(available.length>1){
  const combined=el('details','match-flow-combined'),label=el('summary','','Сравнение за матч · '+data.rallies+' опубликованных розыгрышей');
  const totalScope={published:data.rallies,points:totals(data.pointTotal),continuous:data.sets.every(s=>s.complete)};
  combined.append(label);combined.ontoggle=()=>{
   if(combined.open&&!combined.lastElementChild.matches('.match-flow-stats'))combined.append(teamComparison(data.bySide,names,'Сравнение за матч',totalScope));
   remember();
  };
  combined.open=saved?.summaryOpen===true;
  if(combined.open)combined.append(teamComparison(data.bySide,names,'Сравнение за матч',totalScope));
  panel.append(combined);
 }

 function remember(){saved={summaryOpen:panel.querySelector('.match-flow-combined')?.open===true,set:set===available.at(-1)&&picked===set.rows.length-1?null:set.number,index:picked===set.rows.length-1?null:set.rows[picked].index,mode};saveChoice(key,saved);}
 function paint({whole=false}={}){
  const row=set.rows[picked];
  picker.value=String(set.number);slider.max=String(set.rows.length-1);slider.value=String(picked);slider.disabled=set.rows.length<2;
  slider.setAttribute('aria-label','Выбрать розыгрыш партии '+set.number);
  slider.setAttribute('aria-valuetext','Розыгрыш № '+row.index+' · '+scoreText(row.score)+' · Очко: '+names[row.side]+' · '+eventDescription(row,names));
  point.textContent=row.score.ours+':'+row.score.theirs;
  detail.dataset.side=row.side;
  description.textContent='Розыгрыш № '+row.index+' · Очко: '+names[row.side]+'. '+eventDescription(row,names)+'. '+(margin(row.score)?'Впереди '+names[margin(row.score)>0?'ours':'theirs']+' · '+Math.abs(margin(row.score))+'.':'Равный счёт.');
  const ordinal=available.indexOf(set);
  previous.disabled=picked===0&&ordinal===0;
  next.disabled=picked===set.rows.length-1&&ordinal===available.length-1;
  latest.hidden=next.disabled;
  play.disabled=data.rallies<2;
  play.textContent=timer===null?'Начать повтор':'Приостановить';
  scoreBtn.setAttribute('aria-pressed',String(mode==='score'));leadBtn.setAttribute('aria-pressed',String(mode==='lead'));
  legend.hidden=mode==='lead';
  graph.replaceChildren(chart(set.rows,row,mode,names,index=>{
   stop();picked=index;remember();paint();slider.focus({preventScroll:true});
  }));
  [...summaries.children].forEach((slot,i)=>{
   const item=slot.firstElementChild,active=data.sets[i]===set;
   item.toggleAttribute('data-selected',active);
   if(item.tagName==='BUTTON')item.setAttribute('aria-pressed',String(active));
  });
  if(whole){
   coverage.textContent=set.complete?'История партии с первого розыгрыша до опубликованного счёта.':'Неполная история: опубликовано '+set.rows.length+' из '+totals(set.score)+' розыгрышей. Линии не соединяют разрывы.';
   comparison.replaceChildren(teamComparison(set.bySide,names,'Сравнение команд · партия '+set.number,{published:set.rows.length,points:totals(set.score),continuous:set.complete}));
   const map=targetMap(motion?.moments??[],set,names);
   mapSlot.replaceChildren(...(map?[map]:[]));mapSlot.hidden=!map;columns.toggleAttribute('data-placement',Boolean(map));
  }
 }
 function stop(){if(timer!==null)clearTimeout(timer);timer=null;play.textContent='Начать повтор';}
 function move(delta){
  const index=picked+delta;
  if(index>=0&&index<set.rows.length){picked=index;remember();paint();return true;}
  const ordinal=available.indexOf(set)+delta;
  if(ordinal<0||ordinal>=available.length)return false;
  set=available[ordinal];picked=delta>0?0:set.rows.length-1;remember();paint({whole:true});return true;
 }
 function tick(){
  if(!panel.isConnected||document.hidden){stop();return;}
  if(!move(1)||next.disabled){stop();return;}
  timer=setTimeout(tick,1050);
 }
 function selectSet(target){
  stop();set=target;picked=set.rows.length-1;remember();paint({whole:true});
 }
 picker.onchange=()=>selectSet(available.find(s=>s.number===Number(picker.value))||available.at(-1));
 scoreBtn.onclick=()=>{mode='score';remember();paint();};
 leadBtn.onclick=()=>{mode='lead';remember();paint();};
 slider.oninput=()=>{stop();picked=Number(slider.value);remember();paint();};
 previous.onclick=()=>{stop();move(-1);};next.onclick=()=>{stop();move(1);};
 latest.onclick=()=>{stop();set=available.at(-1);picked=set.rows.length-1;remember();paint({whole:true});slider.focus();};
 play.onclick=()=>{if(timer!==null){stop();return;}if(next.disabled){set=available[0];picked=0;remember();paint({whole:true});}timer=setTimeout(tick,1050);play.textContent='Приостановить';};
 if(forecastNote)panel.append(forecastNote);
 paint({whole:true});
 return panel;
}
