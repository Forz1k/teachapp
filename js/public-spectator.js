/* Presentation only. Identity, results and permissions remain in the public projection. */
const sides=['ours','theirs'];
const number=value=>Number.isInteger(value)&&value>=0&&value<=99;
const same=(a,b)=>String(a??'').trim().toLocaleLowerCase('ru')===String(b??'').trim().toLocaleLowerCase('ru');
const safeCount=value=>Number.isInteger(value)&&value>=0?String(value):'—';
export function confirmedSpectatorAwards(match,team){
 const marker=match?.status==='finished'&&match.spotlight?.kind==='mvp'?match.spotlight:null;
 if(!marker)return [];
 return sides.filter(side=>number(marker[side])).map(side=>({
  side,number:marker[side],team:side==='ours'?team:match.opponent,
  stats:match.stats?.find(row=>row.side===side&&row.number===marker[side])??null,
 }));
}
function control(el,label,action,style='sport-link'){
 const button=el('button',style,label);button.type='button';button.onclick=action;return button;
}
function link(el,label,href,style='sport-link'){
 const a=el('a',style,label);a.href=href;return a;
}
function smallCard(el,label,body,...extra){
 return el('section','card sport-brief-card',null,el('h2','',label),body,...extra);
}
export function spectatorBadge(el,{number:jersey,side='ours'}={}){
 const b=el('span','sport-portrait',null,number(jersey)?el('span','sport-portrait-number','№'+jersey):null);
 b.dataset.side=side;b.setAttribute('aria-hidden','true');return b;
}
export function spectatorAwards(el,match,team){
 const entries=confirmedSpectatorAwards(match,team);if(!entries.length)return null;
 return el('section','sport-award-section',null,
  el('div','sport-section-heading',null,el('h2','','MVP матча'),el('p','muted','Подтверждено тренером')),
  el('div','sport-award-grid',null,...entries.map(({team,number,side,stats})=>{
   const player=el('article','sport-award',null,spectatorBadge(el,{number,side}),
    el('div','sport-award-body',null,el('span','sport-eyebrow','MVP команды'),el('strong','sport-award-title','Игрок №'+number),el('span','sport-award-team',team),
     stats?el('dl','sport-metrics',null,...[['Очки',stats.points],['Атаки',stats.attack],['Эйсы',stats.ace],['Блоки',stats.block]].map(([label,value])=>
      el('div','',null,el('dt','',label),el('dd','',safeCount(value))))):el('p','muted','Индивидуальная статистика не опубликована.')));
   player.dataset.side=side;return player;
  })));
}
export function spectatorMatchNav(el,tab,choose){
 const nav=el('nav','sport-subnav');nav.setAttribute('aria-label','Разделы матчей');
 for(const [key,label] of [['matches','Сейчас'],['schedule','Предстоящие'],['results','Завершённые']]){
  const b=control(el,label,()=>choose(key),'sport-segment');b.dataset.tab=key;b.setAttribute('aria-pressed',String(tab===key));if(tab===key)b.setAttribute('aria-current','page');nav.append(b);
 }
 return nav;
}
function resultLine(el,row,href,team){
 const sets=row.setsWon,score=sets?.ours!=null&&sets?.theirs!=null?sets.ours+' : '+sets.theirs:'—';
 const a=el('a','sport-result',null,el('span','',team+' — '+row.opponent),el('strong','',score));a.href=href;
 if(sets?.ours>sets?.theirs)a.dataset.outcome='win';return a;
}
export function spectatorOverview(el,{team,upcoming,past,fixtureHref,resultHref,choose,dayLabel,tournament,matchHref,mode,match,crest}){
 const future=upcoming[0],award=confirmedSpectatorAwards(match,team)[0];
 const group=tournament?.find(g=>g.rows?.some(r=>r.own||same(r.name,team)));
 const standing=group?.rows?.find(r=>r.own||same(r.name,team));
 const next=future?el('div','sport-next-line',null,el('time','sport-eyebrow',dayLabel(future.startAt)),link(el,team+' — '+future.opponent,fixtureHref(future.id))):
  el('p','muted','Расписание пока не опубликовано.');
 const records=past.length?el('div','sport-results-mini',null,...past.slice(0,3).map(r=>resultLine(el,r,resultHref(r),team))):el('p','muted','Опубликованных результатов пока нет.');
 const label=standing?(standing.place?standing.place+' место · '+standing.points+' очк.':'Вне зачёта'):null;
 const standingBox=el('div','sport-standing',null,
  award?spectatorBadge(el,award):crest?el('img','sport-mini-crest'):null,
  el('div','',null,el('strong','',award?'MVP · №'+award.number:label||team),el('p','muted',award?award.team:label?'Турнирная таблица':'Положение в группе смотрите в турнире')));
 const standImage=standingBox.querySelector('img');if(standImage){standImage.alt='';standImage.width=42;standImage.height=42;standImage.src=crest;}
 const grid=el('div','sport-dashboard',null,smallCard(el,'Ближайшая встреча',next,control(el,'Расписание',()=>choose('schedule'))),
  smallCard(el,'Последние результаты',records,control(el,'Все результаты',()=>choose('results'))),
  smallCard(el,award?'MVP матча':'Положение команды',standingBox,control(el,'Турниры',()=>choose('tournaments'))));
 if(mode==='live'&&matchHref)grid.prepend(smallCard(el,'Матч идёт',el('p','muted','Счёт и события обновляются автоматически.'),link(el,'В матч-центр',matchHref,'sport-primary')));
 return grid;
}
function publishedMetrics(el,rows){
 return el('dl','sport-metrics',null,...rows.map(([label,value])=>
  el('div','',null,el('dt','',label),el('dd','',safeCount(value)))));
}
export function spectatorTeam(el,{team,competition,crest,match,upcoming,past,dayLabel,resultHref,fixtureHref,choose,isClub,tournament}){
 const img=el('img','sport-club-crest');img.src=crest;img.width=88;img.height=88;img.alt='';
 const intro=el('header','sport-club-banner',null,img,el('div','',null,el('p','sport-eyebrow',competition||'Волейбол'),el('h1','',team),el('p','muted','Матчи и результаты команды')));
 intro.dataset.club=isClub?'home':'other';
 const wins=past.filter(r=>r.setsWon.ours>r.setsWon.theirs).length;
 const lost=past.filter(r=>r.setsWon.ours<r.setsWon.theirs).length;
 const draws=past.filter(r=>r.setsWon.ours===r.setsWon.theirs).length;
 const group=tournament?.find(g=>g.rows?.some(r=>r.own||same(r.name,team)));
 const standing=group?.rows?.find(r=>r.own||same(r.name,team));
 const data=el('section','card sport-club-record',null,el('div','sport-section-heading',null,el('h2','','Команда в цифрах'),el('p','muted','По загруженному публичному архиву')),
  past.length?publishedMetrics(el,[['Матчи',past.length],['Победы',wins],['Поражения',lost],...(draws?[['Ничьи',draws]]:[]),...(standing?.place?[['Место в группе',standing.place]]:[])]):el('p','muted','Матчи пока не опубликованы.'));
 const rotation=match?.status==='live'?spectatorLineup(match.court?.ours,match.stats,'ours'):null;
 if(rotation?.active.some(entry=>entry.number!==null)){
  const published=rotation.active.filter(entry=>entry.number!==null);
  data.append(el('div','sport-section-heading',null,el('h2','','Состав на площадке'),el('p','muted','По текущему матчу')),
   el('div','sport-jersey-strip',null,...published.map(entry=>spectatorBadge(el,{number:entry.number,side:'ours'}))));
 }
 return [intro,data,spectatorOverview(el,{team,upcoming,past,dayLabel,resultHref,fixtureHref,choose,match,crest,tournament})];
}
export function spectatorPlayerList(el,{team,match,rows,openStats,active=null,onSelect=()=>{}}){
 const detail=el('section','card sport-player-detail');detail.hidden=true;detail.setAttribute('aria-live','polite');detail.tabIndex=-1;
 const buttons=[];
 let restore=null;
 function inspect(r,side,label,button,interactive=true){
  for(const other of buttons)other.setAttribute('aria-pressed',String(other===button));
  detail.hidden=false;
  const award=confirmedSpectatorAwards(match,team).some(x=>x.side===side&&x.number===r.number);
  detail.replaceChildren(
   el('div','sport-player-detail-hero',null,spectatorBadge(el,{number:r.number,side}),
    el('div','',null,el('p','sport-eyebrow',award?'MVP команды':'Статистика матча'),el('h2','','Игрок №'+r.number),el('p','muted',label))),
   publishedMetrics(el,[['Очки',r.points],['Атаки',r.attack],['Скидки',r.tip],['Эйсы',r.ace],['Блоки',r.block]]),
   el('p','muted','Только зарегистрированные действия этого матча. Показатели не дополняются оценками.'));
  if(interactive){onSelect(side,r.number);detail.focus({preventScroll:match?.status==='live'});}
 }
 const blocks=sides.map(side=>{
  const label=side==='ours'?team:match?.opponent,stats=rows[side]||[];
  if(!label||!stats.length)return null;
  return el('section','card sport-player-list',null,el('h2','',label),el('div','sport-player-grid',null,...stats.map(r=>{
   const button=el('button','sport-player',null,spectatorBadge(el,{number:r.number,side}),el('strong','','Игрок №'+r.number),el('small','muted','Очки: '+safeCount(r.points)));
   button.type='button';button.setAttribute('aria-label','Игрок №'+r.number+' · '+label);button.setAttribute('aria-pressed','false');
   button.onclick=()=>inspect(r,side,label,button);buttons.push(button);
   if(active?.side===side&&active.number===r.number)restore=()=>inspect(r,side,label,button,false);return button;
  })));
 }).filter(Boolean);
 restore?.();
 const base=el('header','sport-plain-banner',null,el('p','sport-eyebrow','Матч-центр'),el('h1','','Игроки'),
  el('p','muted','Здесь только опубликованные номера и статистика матча. Номер не идентифицирует игрока между матчами.'));
 return [base,detail,...blocks,blocks.length?control(el,'К матчу',openStats,'sport-primary'):smallCard(el,'Статистика игроков',el('p','muted','Индивидуальная статистика пока не опубликована.'))];
}

/** Side+number is a match-local label; a private profile is never inferred. */
export function spectatorLineup(rotation,stats,side){
 if(!Array.isArray(rotation)||rotation.length!==6)return null;
 const published=new Map((stats||[]).filter(r=>r.side===side&&number(r.number)).map(r=>[r.number,r]));
 const onCourt=new Set(rotation.filter(number));
 return {
  active:rotation.map((slot,i)=>({zone:i+1,number:number(slot)?slot:null,stats:published.get(slot)??null})),
  other:[...published.values()].filter(r=>!onCourt.has(r.number)).slice(0,20).map(r=>({zone:null,number:r.number,stats:r})),
 };
}

export function createSpectatorLineups(doc){
 const el=(tag,cls,label,...children)=>{
  const n=doc.createElement(tag);if(cls)n.className=cls;if(label!=null)n.textContent=label;n.append(...children.filter(Boolean));return n;
 };
 const order=['ours','theirs'];
 const make=()=>{
  const header=el('h3','live-lineup-name');
  const list=el('div','live-lineup-list');
  const node=el('aside','live-lineup',null,header,list);
  return {node,header,list};
 };
 const left=make(),right=make(),toolbar=el('div','live-lineup-switch');
 toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','Составы команд');
 let focusSide='ours',matchId=null,leftSide='ours',previousKey='',lastMomentKey=null;
 let selected=null;
 const marks=order.map(side=>{
  const b=el('button','sport-segment');b.type='button';b.dataset.side=side;
  b.onclick=()=>{focusSide=side;switchSide();};toolbar.append(b);return b;
 });
 function switchSide(){
  left.node.dataset.mobileActive=String(focusSide===leftSide);
  right.node.dataset.mobileActive=String(focusSide!==leftSide);
  for(const [i,b] of marks.entries())b.setAttribute('aria-pressed',String(focusSide===order[i]));
 }
 function row(entry,side,serving,moment,changed){
  const jersey=entry.number!=null?'№'+entry.number:'Номер не опубликован';
  const descriptor=entry.zone?(serving?'⬤ Подача':'Зона '+entry.zone):'Вне текущей шестёрки';
  const tag=el('span','live-lineup-caption',descriptor);
  const title=el('span','live-lineup-jersey',jersey);
  const main=el('span','live-lineup-label',null,title,tag);
  const stat=entry.stats?el('span','live-lineup-stat',safeCount(entry.stats.points)):null;
  if(stat)stat.setAttribute('aria-label',safeCount(entry.stats.points)+' очков по опубликованным действиям');
  const portrait=spectatorBadge(el,{number:null,side});
  const opts=[portrait,main,...(stat?[stat]:[])];
  const key=side+':'+(entry.zone?'zone'+entry.zone:'number'+entry.number);
  const n=entry.stats?
   el('details','live-lineup-row',null,el('summary','live-lineup-line',null,...opts),
    el('dl','live-lineup-details',null,...[['Очки',entry.stats.points],['Атаки',entry.stats.attack],['Эйсы',entry.stats.ace],['Блоки',entry.stats.block]].map(([label,value])=>
     el('div','',null,el('dt','',label),el('dd','',safeCount(value)))))):
   el('div','live-lineup-row',null,el('div','live-lineup-line',null,...opts));
  n.dataset.lineupKey=key;
  if(entry.stats){
   n.open=selected===key;n.firstElementChild.setAttribute('aria-label',jersey+' · '+descriptor+' · статистика');
   n.firstElementChild.onclick=()=>{selected=n.open?null:key;};
  }
  if(serving)n.dataset.serving='true';
  if(changed&&moment?.actor===side&&((entry.zone&&moment.author?.zone===entry.zone)||entry.number!=null&&moment.number===entry.number))n.dataset.action=moment.kind;
  return n;
 }
 return {left:left.node,right:right.node,toolbar,update({match,team,view,moment,showMoment=false,animateEvent=false,serving=null}){
  if(matchId!==match.id){matchId=match.id;focusSide='ours';selected=null;previousKey='';lastMomentKey=null;}
  const labels=[team,match.opponent];
  leftSide=view.left==='theirs'?'theirs':'ours';
  const data=Object.fromEntries(order.map(side=>[side,spectatorLineup(view[side],match.stats,side)]));
  const nextMomentKey=showMoment&&moment?.seq!=null?match.set+':'+moment.seq:null;
  const animate=animateEvent&&nextMomentKey!=null&&nextMomentKey!==lastMomentKey;
  if(nextMomentKey!=null)lastMomentKey=nextMomentKey;
  const key=JSON.stringify([labels,leftSide,data,serving,nextMomentKey]);
  for(const [i,b] of marks.entries())if(b.textContent!==labels[i])b.textContent=labels[i];
  switchSide();
  if(key===previousKey)return;
  previousKey=key;
  const active=doc.activeElement?.closest?.('[data-lineup-key]');
  for(const [place,side] of [[left,leftSide],[right,leftSide==='ours'?'theirs':'ours']]){
   const label=labels[order.indexOf(side)]||'Команда';
   place.node.dataset.side=side;place.node.setAttribute('aria-label','Состав: '+label);
   if(place.header.textContent!==label)place.header.textContent=label;
   const roster=data[side];
   const content=roster?[el('p','live-lineup-group','На площадке'),...roster.active.map(entry=>row(entry,side,serving===side&&entry.zone===1,moment,animate)),
    ...(roster.other.length?[el('p','live-lineup-group','Другие игроки матча'),...roster.other.map(entry=>row(entry,side,false,moment,animate))]:[])]:
    [el('p','live-lineup-empty','Расстановка команды не опубликована.')];
   place.list.replaceChildren(...content);
   if(active&&!active.isConnected){
    const target=[...place.list.querySelectorAll('details')].find(x=>x.dataset.lineupKey===active.dataset.lineupKey);
    target?.firstElementChild?.focus({preventScroll:true});
   }
  }
 }};
}
