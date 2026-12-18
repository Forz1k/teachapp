/* Presentation only. Identity, results and permissions remain in the public projection. */
import {boardPalette} from './match-protocol.js';
import {publicIdentityFrameKey} from './public-match-identity.js';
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
export function spectatorBadge(el,{number:jersey,side='ours'}={},match){
 const b=el('span','sport-portrait',null,number(jersey)?el('span','sport-portrait-number','№'+jersey):null);
 const colors=match?.colors;
 if(colors&&colors.ours!==colors.theirs&&sides.every(key=>Object.hasOwn(boardPalette,colors[key]))){
  b.style.setProperty('--kit-color',boardPalette[colors[side]].end);
 }
 b.dataset.side=side;b.setAttribute('aria-hidden','true');return b;
}
function awardJersey(el,jersey){
 const art=el('div','award-jersey',null,el('span','award-jersey-number',String(jersey)));
 art.setAttribute('aria-hidden','true');
 const svg=art.ownerDocument.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 220 236');svg.setAttribute('focusable','false');
 for(const [cls,d] of [
  ['award-jersey-shell','M79 22 58 31 33 42 13 83 46 99 58 78 56 216Q110 235 164 216L162 78 174 99 207 83 187 42 162 31 141 22Q129 38 110 38T79 22Z'],
  ['award-jersey-trim','M79 22Q87 52 110 54Q133 52 141 22M33 42 49 51 24 88M187 42 171 51 196 88M58 78 71 60M162 78 149 60'],
  ['award-jersey-folds','M76 84 78 193M144 84 142 193M60 188Q110 207 160 188M60 201Q110 220 160 201'],
 ]){
  const piece=art.ownerDocument.createElementNS(svg.namespaceURI,'path');piece.setAttribute('class',cls);piece.setAttribute('d',d);svg.append(piece);
 }
 art.prepend(svg);
 return art;
}
function awardLaurel(doc){
 const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');
 svg.setAttribute('class','award-laurel');svg.setAttribute('viewBox','0 0 34 64');
 svg.setAttribute('focusable','false');svg.setAttribute('aria-hidden','true');
 const branch=doc.createElementNS(ns,'path');
 branch.setAttribute('d','M29 60C9 55 6 36 13 13');
 branch.setAttribute('fill','none');branch.setAttribute('stroke','currentColor');branch.setAttribute('stroke-width','2');
 svg.append(branch);
 for(const d of ['M11 27Q2 21 5 10Q14 15 11 27Z','M11 23Q12 10 20 7Q23 19 11 23Z',
  'M10 40Q0 37 2 25Q11 28 10 40Z','M12 40Q11 29 22 24Q22 34 12 40Z',
  'M17 51Q6 48 4 39Q14 39 17 51Z','M18 53Q16 42 27 38Q28 48 18 53Z',
  'M26 59Q14 62 8 53Q18 51 26 59Z']){
  const leaf=doc.createElementNS(ns,'path');leaf.setAttribute('d',d);leaf.setAttribute('fill','currentColor');svg.append(leaf);
 }
 return svg;
}
function awardCrown(doc){
 const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg'),outline=doc.createElementNS(ns,'path');
 for(const [key,value] of Object.entries({class:'v3-award-crown',viewBox:'0 0 42 25','aria-hidden':'true',focusable:'false'}))svg.setAttribute(key,value);
 outline.setAttribute('d','M4 5 13 12 21 3l8 9 9-7-4 14H8ZM10 22h22');outline.setAttribute('fill','none');outline.setAttribute('stroke','currentColor');outline.setAttribute('stroke-width','2.1');outline.setAttribute('stroke-linejoin','round');outline.setAttribute('stroke-linecap','round');
 svg.append(outline);return svg;
}
export function spectatorAwards(el,match,team,{crest=null,reveal=false,identity=null}={}){
 const entries=confirmedSpectatorAwards(match,team);if(!entries.length)return null;
 const heading=el('h2','award-stage-title','MVP матча');heading.id='match-mvp-title';
 const intro=el('header','award-stage-header',null,el('span','award-stage-preamble','✦  Награды матча  ✦'),heading,
  el('p','award-stage-caption','Подтверждено тренером'));
 const awards=el('div','sport-award-grid',null,...entries.map(({team,number,side,stats})=>{
  const teamLogo=side==='ours'&&crest?crest:match.logos?.[side];
  const mark=teamLogo?el('img','award-team-mark'):null;
  if(mark){Object.assign(mark,{src:teamLogo,alt:'',width:32,height:32,decoding:'async',loading:'lazy'});mark.onerror=()=>mark.remove();}
  const who=side==='ours'&&identity?.number===number?identity:null;
  const kit=awardJersey(el,number),stage=el('div','award-art',null,kit);
  if(who?.photo){
   const image=el('img','v4-award-portrait');
   Object.assign(image,{src:who.photo,alt:'',decoding:'async',referrerPolicy:'no-referrer',width:256,height:320});
   image.onload=()=>{kit.hidden=true;stage.dataset.portrait='ready';};
   image.onerror=()=>{delete stage.dataset.portrait;kit.hidden=false;image.remove();};stage.append(image);
  }
  const tag=el('span','award-wordmark','MVP');tag.setAttribute('aria-hidden','true');
  const laurel=awardLaurel(tag.ownerDocument),mirror=laurel.cloneNode(true);mirror.classList.add('award-laurel-mirror');
  const copy=el('div','sport-award-body',null,el('div','award-heading-lockup',null,laurel,el('div','v3-award-seal',null,awardCrown(tag.ownerDocument),tag),mirror),el('p','award-role','MVP команды'),
   el('h3','sport-award-title',who?.name??'Игрок №'+number),el('p','sport-award-team',null,mark,el('span','',team)));
  const metrics=[['Очки',stats?.points],['Атаки',stats?.attack],['Эйсы',stats?.ace],['Блоки',stats?.block]]
   .filter(([,v])=>Number.isSafeInteger(v)&&v>=0);
  const plate=metrics.length?el('dl','award-stat-plate',null,...metrics.map(([label,value])=>
   el('div','',null,el('dt','',label),el('dd','',safeCount(value))))):
   el('p','award-stat-empty','Индивидуальная статистика не опубликована.');
  const player=el('article','sport-award',null,el('div','award-player-scene',null,stage,copy),plate);
  player.dataset.side=side;
  // Both confirmed team awards share the same honour; the schema has no rank.
  player.dataset.awardTone='gold';
  return player;
 }));
 awards.dataset.count=String(entries.length);
 const particles=el('div','volley-award-particles v5-award-atmosphere');particles.setAttribute('aria-hidden','true');
 for(let i=0;i<14;i++){
  const spark=el('i','');spark.style.setProperty('--x',((i*37+9)%100)+'%');
  spark.style.setProperty('--y',((i*23+14)%83)+'%');spark.style.setProperty('--d',(i%5*80)+'ms');
  particles.append(spark);
 }
 const section=el('section','sport-award-section',null,particles,intro,awards);
 section.setAttribute('aria-labelledby',heading.id);
 if(reveal)section.dataset.reveal='true';
 return section;
}
export function spectatorMatchNav(el,tab,choose){
 const nav=el('nav','sport-subnav');nav.setAttribute('aria-label','Разделы матчей');
 for(const [key,label] of [['matches','Сейчас'],['schedule','Предстоящие'],['results','Завершённые']]){
  const b=control(el,label,()=>choose(key),'sport-segment');b.dataset.tab=key;b.setAttribute('aria-pressed',String(tab===key));if(tab===key)b.setAttribute('aria-current','page');nav.append(b);
 }
 return nav;
}
function outcome(row){
 const {ours,theirs}=row.setsWon;
 return ours>theirs?'win':ours<theirs?'loss':'draw';
}
function record(el,past){
 const wins=past.filter(r=>outcome(r)==='win').length;
 const lost=past.filter(r=>outcome(r)==='loss').length;
 const draws=past.length-wins-lost;
 const bar=el('div','sport-balance');
 bar.setAttribute('aria-hidden','true');
 for(const [key,count] of [['win',wins],['draw',draws],['loss',lost]]){
  if(!count)continue;
  const segment=el('span');segment.dataset.outcome=key;segment.style.flexGrow=String(count);bar.append(segment);
 }
 return el('div','sport-record-body',null,
  publishedMetrics(el,[['Матчи',past.length],['Победы',wins],...(draws?[['Ничьи',draws]]:[]),['Поражения',lost]]),bar);
}
function resultLine(el,row,href,team,expanded=false){
 const {ours,theirs}=row.setsWon;
 const key=outcome(row),label={win:'Победа',loss:'Поражение',draw:'Ничья'}[key];
 const date=new Date(row.startedAt).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric',...(row.id.startsWith('result_')?{timeZone:'UTC'}:{})});
 const sets=expanded&&row.sets?.length?el('span','sport-game-sets',null,...row.sets.map(set=>{
  const score=el('span','',set.ours+':'+set.theirs);
  if(set.ours>set.theirs)score.dataset.won='true';
  return score;
 })):null;
 const a=el('a','sport-result',null,el('b','sport-outcome',key==='win'?'В':label[0]),
  el('span','sport-game-name',null,el('small','',date),el('b','',row.opponent)),sets,el('strong','',ours+' : '+theirs));
 a.href=href;a.dataset.outcome=key;
 a.setAttribute('aria-label',[date,team+' — '+row.opponent,label,ours+':'+theirs,sets?'По партиям '+row.sets.map(s=>s.ours+':'+s.theirs).join(', '):null].filter(Boolean).join(' · '));
 return a;
}
function nextGame(el,future,dayLabel,fixtureHref){
 const time=el('time','sport-eyebrow',dayLabel(future.startAt));
 time.dateTime=new Date(future.startAt).toISOString();
 const opponent=link(el,future.opponent,fixtureHref(future.id),'sport-link v5-fixture-name');
 return el('div','sport-next-line v5-fixture-row',null,time,opponent,
  future.competition?el('small','muted v5-fixture-context',future.competition):null);
}
export function spectatorOverview(el,{team,upcoming,past,fixtureHref,resultHref,choose,dayLabel,tournament,matchHref,mode,match,crest,awardIdentity=null}){
 // Only the current confirmed final may supply a last-match award. Unknown
 // archive projections never inherit an award or a photograph by jersey.
 const lastFinal=match?.status==='finished'&&!past.some(row=>row.id!==match.id&&row.startedAt>=match.startedAt)?match:null;
 const awards=confirmedSpectatorAwards(lastFinal,team),award=awards.find(row=>row.side==='ours')??awards[0];
 const group=tournament?.find(g=>g.rows?.some(r=>r.own||same(r.name,team)));
 const standing=group?.rows?.find(r=>r.own||same(r.name,team));
 const next=upcoming.slice(mode==='upcoming'?1:0,mode==='upcoming'?3:2);
 const cards=[];
 if(mode==='live'&&matchHref)cards.push(smallCard(el,'Матч идёт',el('p','muted','Счёт и события обновляются автоматически.'),link(el,'В матч-центр',matchHref,'sport-primary')));
 if(next.length)cards.push(smallCard(el,next.length===1?'Ближайшая встреча':'Ближайшие встречи',el('div','v5-next-games',null,...next.map(row=>nextGame(el,row,dayLabel,fixtureHref))),
  control(el,'Всё расписание',()=>choose('schedule'))));
 if(past.length)cards.push(smallCard(el,'Последние результаты',
  el('div','sport-results-mini',null,...past.slice(0,3).map(r=>resultLine(el,r,resultHref(r),team))),
  control(el,'Все результаты',()=>choose('results'))));
 if(standing){
  const rank=el('div','v5-standing-data',null,el('div','v5-standing-label',null,el('strong','',team),
    el('small','muted',standing.place?'Место в группе':'Вне зачёта')),
   standing.place?el('dl','v5-standing-numbers',null,...[['Место',standing.place],['Очки',standing.points]].map(([label,value])=>
    el('div','',null,el('dt','',label),el('dd','',safeCount(value))))):null);
  const mark=crest?el('img','sport-mini-crest'):null;
  if(mark)Object.assign(mark,{src:crest,alt:'',width:42,height:42,loading:'lazy',decoding:'async'});
  cards.push(smallCard(el,'Положение команды',el('div','sport-standing v5-overview-standing',null,mark,rank),
    control(el,'Турнирная таблица',()=>choose('tournaments'))));
 }
 if(award){
  const who=award.side==='ours'&&awardIdentity?.matchId===lastFinal.id&&awardIdentity.profile?.number===award.number?awardIdentity.profile:null;
  const portrait=spectatorBadge(el,award,lastFinal);
  if(who?.photo){
   const image=el('img','v5-mvp-portrait');
   Object.assign(image,{alt:'',width:96,height:120,loading:'lazy',decoding:'async',referrerPolicy:'no-referrer'});
   image.onload=()=>{portrait.dataset.mvpPhoto='ready';};
   image.onerror=()=>{delete portrait.dataset.mvpPhoto;image.remove();};
   portrait.append(image);image.src=who.photo;
  }
  const brief=smallCard(el,'MVP последнего матча',el('div','sport-standing',null,portrait,
   el('div','',null,el('strong','',who?.name??'Игрок №'+award.number),el('p','muted',award.team),
    Number.isSafeInteger(award.stats?.points)?el('small','v5-mvp-caption',award.stats.points+' очк. · подтверждено тренером'):null)),
   link(el,'Итоги матча',resultHref(lastFinal),'sport-link'));
  brief.classList.add('v5-home-award');cards.push(brief);
 }
 if(!cards.length)cards.push(smallCard(el,'Клубный календарь',
  el('p','muted',mode==='upcoming'?'Других опубликованных встреч пока нет.':'Расписание и результаты появятся здесь после публикации.'),
  control(el,'Расписание',()=>choose('schedule')),control(el,'О команде',()=>choose('teams'))));
 return el('div','sport-dashboard v5-club-dashboard',null,...cards);
}
function publishedMetrics(el,rows){
 return el('dl','sport-metrics',null,...rows.map(([label,value])=>
  el('div','',null,el('dt','',label),el('dd','',safeCount(value)))));
}
export function spectatorTeam(el,{team,competition,crest,match,upcoming,past,dayLabel,resultHref,fixtureHref,choose,isClub,tournament,achievements=[],season=null}){
 const img=el('img','sport-club-crest');img.src=crest;img.width=88;img.height=88;img.alt='';
 const caption=competition||(isClub?'Волейбол · Челябинск':'Волейбол');
 const intro=el('header','sport-club-banner',null,img,el('div','sport-club-copy',null,
  el('p','sport-eyebrow',isClub?'Волейбол · Челябинск':'Волейбол'),el('h1','',team),
  competition?el('p','sport-club-competition',caption):null,season?el('p','sport-club-season',season):null,el('p','muted','Профиль команды')));
 intro.id='volley-team-overview';
 intro.dataset.club=isClub?'home':'other';
 intro.classList.add('v5-club-profile');
 const group=tournament?.find(g=>g.rows?.some(r=>r.own||same(r.name,team)));
 const standing=group?.rows?.find(r=>r.own||same(r.name,team));
 const mark=img.cloneNode();mark.className='sport-watermark';intro.append(mark);
 if(standing){
  intro.querySelector('.muted').textContent=standing.place?standing.place+' место в группе · '+standing.points+' очк.':'Вне зачёта';
  const jump=control(el,'Турнирная таблица',()=>choose('tournaments'),'sport-segment sport-club-table');
  intro.querySelector('.sport-club-copy').append(jump);
 }
 const history=el('section','card sport-history',null,
  el('div','sport-section-heading',null,el('h2','','Последние встречи'),control(el,'Все результаты',()=>choose('results'))),
  past.length?el('div','sport-games',null,...past.slice(0,5).map(r=>resultLine(el,r,resultHref(r),team,true))):
   el('p','muted','Матчи пока не опубликованы.'));
 const sidebar=el('div','sport-club-side');
 history.id='volley-team-matches';
 if(past.length){
  const total=side=>past.reduce((n,r)=>n+r.setsWon[side],0);
  const summary=smallCard(el,'Статистика команды',record(el,past),
   el('div','sport-set-total',null,el('span','','Партии'),el('strong','',total('ours')+' : '+total('theirs'))),
   el('small','muted','По опубликованной части архива'));
  summary.id='volley-team-stats';sidebar.append(summary);
 }
 if(upcoming.length)sidebar.append(smallCard(el,'Следующий соперник',nextGame(el,upcoming[0],dayLabel,fixtureHref),control(el,'Расписание',()=>choose('schedule'))));
 const data=el('div','sport-club-body v5-club-body',null,history,sidebar.childElementCount?sidebar:null);
 if(!sidebar.childElementCount)data.dataset.compact='true';
 const rotation=match?.status==='live'?spectatorLineup(match.court?.ours,match.stats,'ours'):null;
 const active=rotation?.active.filter(entry=>entry.number!==null)||[];
 const roster=active.length?el('section','card sport-club-roster',null,
  el('div','sport-section-heading',null,el('h2','','Состав на площадке'),el('p','muted','По текущему матчу'),
   control(el,'Все игроки',()=>choose('players'))),
  el('ul','sport-club-roster-grid',null,...active.map(({number,zone,stats})=>el('li','sport-club-roster-item',null,
   spectatorBadge(el,{number,side:'ours'},match),el('div','',null,el('strong','','Игрок №'+number),el('small','muted','Зона '+zone)),
   Number.isSafeInteger(stats?.points)?el('span','sport-club-roster-points',stats.points+' очк.'):null)))):null;
 if(roster)roster.id='volley-team-lineup';
 const honors=achievements.length?el('section','card volley-club-honors',null,el('h2','','Достижения'),
  ...achievements.slice(0,4).map(n=>el('article','volley-club-honor',null,el('b','volley-medal','✦'),
   el('div','',null,el('h3','',n.title),el('p','muted',n.date.split('-').reverse().join(' · '))))),
  control(el,'Новости команды',()=>choose('news'))):null;
 if(honors)honors.id='volley-team-honors';
 const nav=el('nav','sport-subnav volley-team-nav');nav.setAttribute('aria-label','Разделы команды');
 const jump=(title,ids,otherwise)=>control(el,title,()=>{
  const target=[ids].flat().map(id=>intro.ownerDocument.getElementById(id)).find(Boolean);
  if(!target){otherwise?.();return;}
  target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView?.({block:'start'});
 },'sport-segment');
 nav.append(jump('Обзор','volley-team-overview'),
  jump('Состав',['volley-published-roster','volley-team-lineup'],()=>choose('players')),
  jump('Матчи','volley-team-matches'));
 if(past.length)nav.append(jump('Статистика','volley-team-stats'));
 if(honors)nav.append(jump('Достижения','volley-team-honors'));
 return [intro,nav,...(roster?[roster]:[]),data,...(honors?[honors]:[])];
}
/** Number and recorded actions belong to this match, not a season identity. */
export function spectatorPlayerBreakdown(el,{row,side,team,match,heading='h2'}){
 const award=confirmedSpectatorAwards(match,side==='ours'?team:null).some(x=>x.side===side&&x.number===row.number);
 const art=el('div','sport-player-profile-art',null,awardJersey(el,row.number));
 art.dataset.side=side;
 const banner=el('div','sport-player-profile-banner',null,art,el('div','sport-player-profile-title',null,
  el('p','sport-eyebrow',award?'MVP команды':'Статистика матча'),el(heading,'','Игрок №'+row.number),el('p','',team)));
 banner.dataset.side=side;
 const metrics=publishedMetrics(el,[['Очки',row.points],['Атаки*',row.attack],['Скидки',row.tip],['Эйсы',row.ace],['Блоки',row.block]]);
 return [banner,metrics,el('p','muted sport-player-profile-note','Только зарегистрированные действия этого матча. * Скидки входят в результативные атаки.')];
}
export function spectatorPlayerList(el,{team,match,rows,openStats,active=null,onSelect=()=>{}}){
 const detail=el('section','card sport-player-detail');detail.hidden=true;detail.setAttribute('aria-live','polite');detail.tabIndex=-1;
 const buttons=[];
 let restore=null;
 function inspect(r,side,label,button,interactive=true){
  for(const other of buttons)other.setAttribute('aria-pressed',String(other===button));
  detail.hidden=false;
  detail.replaceChildren(...spectatorPlayerBreakdown(el,{row:r,side,team:label,match}));
  if(interactive){onSelect(side,r.number);detail.focus({preventScroll:match?.status==='live'});}
 }
 const blocks=sides.map(side=>{
  const label=side==='ours'?team:match?.opponent,stats=rows[side]||[];
  if(!label||!stats.length)return null;
  return el('section','card sport-player-list',null,el('h2','',label),el('div','sport-player-grid',null,...stats.map(r=>{
   const button=el('button','sport-player',null,spectatorBadge(el,{number:r.number,side},match),el('strong','','Игрок №'+r.number),el('small','muted','Очки: '+safeCount(r.points)));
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

/** Palette by feed identity and optional published tokens, never by screen
 * position or team names. Similar published kits retain their base color;
 * the opponent receives a differentiated treatment and contrast stripe. */
export function spectatorLivePalette(colors,{club=false}={}){
 const resolve=side=>typeof colors?.[side]==='string'&&Object.hasOwn(boardPalette,colors[side])?boardPalette[colors[side]].end:null;
 const home=club?'#800020':resolve('ours')||'#293445';
 const away=resolve('theirs')||'#185791';
 const rgb=color=>color.match(/[a-f0-9]{2}/gi).map(x=>Number.parseInt(x,16));
 const a=rgb(home),b=rgb(away);
 const similar=Math.hypot(...a.map((v,i)=>v-b[i]))<72;
 // Preserve explicit guest settings. For a club red/red match, the away
 // color is a contrast kit (not a claim about their official brand).
 return {ours:home,theirs:similar&&(club||!resolve('theirs'))?'#0c5970':away,similar};
}
const lineupPortrait=/^\/api\/player-publication\/[\w-]{16,80}\/[\w-]{16,80}\/portrait\/[1-9][0-9]{0,15}\/[\w-]{16,80}$/;
export function spectatorIdentityScope(identities,match){
 const frame=identities&&publicIdentityFrameKey(match);
 return frame&&identities.key===frame?identities:null;
}
export function exactLineupPlayer(identities,side,entry){
 if(side!=='ours'||!number(entry.number)||!entry.zone)return null;
 const card=identities?.onCourt?.[entry.zone-1];
 if(card?.number!==entry.number||typeof card.name!=='string'||typeof card.profile!=='string')return null;
 return card;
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
 const benchOpen=new Set();
 const mediaJobs=new WeakMap(),Observer=doc.defaultView?.IntersectionObserver;
 const visibility=Observer?new Observer(entries=>{
  for(const entry of entries)if(entry.isIntersecting){
   visibility.unobserve(entry.target);
   if(entry.target.isConnected)mediaJobs.get(entry.target)?.();
   mediaJobs.delete(entry.target);
  }
 }):null;
 const marks=order.map(side=>{
  const b=el('button','sport-segment');b.type='button';b.dataset.side=side;
  b.onclick=()=>{focusSide=side;switchSide();};toolbar.append(b);return b;
 });
 function switchSide(){
  left.node.dataset.mobileActive=String(focusSide===leftSide);
  right.node.dataset.mobileActive=String(focusSide!==leftSide);
  for(const [i,b] of marks.entries())b.setAttribute('aria-pressed',String(focusSide===order[i]));
 }
 function row(entry,side,serving,moment,changed,who,premium=false,high=0){
  const involved=moment?.actor===side&&((entry.zone&&moment.author?.zone===entry.zone)||entry.number!=null&&moment.number===entry.number);
  const isLeader=premium&&high>0&&entry.stats?.points===high;
  const leaderLabel='Лучший результат команды по опубликованным очкам';
  const jersey=entry.number!=null?'№'+entry.number:'Номер не опубликован';
  const zone=entry.zone?(serving?(premium?'◉':'⬤')+' Подача':'Зона '+entry.zone):'Вне текущей шестёрки';
  const descriptor=premium&&involved?(serving?'◉ Подача · Момент':'↯ Момент · '+zone):zone;
  const tag=el('span','live-lineup-caption',descriptor);
  const title=el('span','live-lineup-jersey',who?.name??(entry.number==null?jersey:'Игрок '+jersey));
  title.title=title.textContent;
  if(who?.position)tag.textContent=[descriptor,who.position].filter(Boolean).join(' · ');
  const main=el('span','live-lineup-label',null,title,tag);
  if(entry.number!=null&&who?.name){const badge=el('span','live-lineup-number',jersey);main.prepend(badge);}
  const stat=entry.stats?el('span','live-lineup-stat',safeCount(entry.stats.points)):null;
  if(stat){
   stat.setAttribute('aria-label',safeCount(entry.stats.points)+' очков по опубликованным действиям'+(isLeader?' · '+leaderLabel:''));
   if(isLeader){
    const mark=el('span','live-v4-scorer-mark','★');
    mark.setAttribute('aria-hidden','true');mark.title=leaderLabel;stat.prepend(mark);
   }
  }
  const jerseyArt=el('span','lineup-kit',entry.number??'');
  const portrait=el('span','v6-lineup-media',null,jerseyArt);
  portrait.setAttribute('aria-hidden','true');
  if(typeof who?.photo==='string'&&lineupPortrait.test(who.photo)&&who.photo.split('/')[4]===who.profile){
   const photo=el('img','v4-lineup-portrait');
   Object.assign(photo,{alt:'',width:48,height:54,decoding:'async',referrerPolicy:'no-referrer'});
   // While this exact image is being decoded, the only rendered child is
   // the jersey. A removed row (scope change, expiry, consent revocation)
   // can never resurrect a late image.
   photo.onload=()=>{if(portrait.isConnected)portrait.replaceChildren(photo);};
   photo.onerror=()=>{if(portrait.isConnected)portrait.replaceChildren(jerseyArt);};
   if(visibility){mediaJobs.set(portrait,()=>{photo.src=who.photo;});visibility.observe(portrait);}
   else photo.src=who.photo;
  }
  const opts=[portrait,main,...(stat?[stat]:[])];
  const key=side+':'+(entry.zone?'zone'+entry.zone:'number'+entry.number);
  const n=entry.stats?
   el('details','live-lineup-row',null,el('summary','live-lineup-line',null,...opts),
    el('dl','live-lineup-details',null,...[['Очки',entry.stats.points],['Атаки',entry.stats.attack],['Эйсы',entry.stats.ace],['Блоки',entry.stats.block]].map(([label,value])=>
     el('div','',null,el('dt','',label),el('dd','',safeCount(value)))))):
   el('div','live-lineup-row',null,el('div','live-lineup-line',null,...opts));
  n.dataset.lineupKey=key;
  if(entry.stats){
   n.open=selected===key;n.firstElementChild.setAttribute('aria-label',[who?.name,jersey,
    premium?zone.replace(/^◉ /u,''):descriptor,who?.position,premium&&involved?'Последнее действие':null,
    premium?'Очки: '+safeCount(entry.stats.points):null,isLeader?leaderLabel:null,'статистика'].filter(Boolean).join(' · '));
   n.firstElementChild.onclick=()=>{selected=n.open?null:key;};
  }
  if(serving)n.dataset.serving='true';
  if(isLeader)n.dataset.topScorer='true';
  if(involved)n.dataset.latestAction=moment.kind;
  if(involved&&changed)n.dataset.action=moment.kind;
  return n;
 }
 return {left:left.node,right:right.node,toolbar,update({match,team,view,moment,identities=null,showMoment=false,animateEvent=false,serving=null,premium=false}){
  if(matchId!==match.id){matchId=match.id;focusSide='ours';selected=null;previousKey='';lastMomentKey=null;benchOpen.clear();}
  const scope=spectatorIdentityScope(identities,match);
  const labels=[team,match.opponent];
  leftSide=view.left==='theirs'?'theirs':'ours';
  const data=Object.fromEntries(order.map(side=>[side,spectatorLineup(view[side],match.stats,side)]));
  const nextMomentKey=showMoment&&moment?.seq!=null?match.set+':'+moment.seq:null;
  const animate=animateEvent&&nextMomentKey!=null&&nextMomentKey!==lastMomentKey;
  if(nextMomentKey!=null)lastMomentKey=nextMomentKey;
  const key=JSON.stringify([labels,leftSide,data,serving,nextMomentKey,scope?.onCourt,premium]);
  for(const [i,b] of marks.entries())if(b.textContent!==labels[i])b.textContent=labels[i];
  switchSide();
  if(key===previousKey)return;
  previousKey=key;visibility?.disconnect();
  const focusedBench=doc.activeElement?.closest?.('.live-v26-bench')?.closest('.live-lineup')?.dataset.side;
  const active=doc.activeElement?.closest?.('[data-lineup-key]');
  for(const [place,side] of [[left,leftSide],[right,leftSide==='ours'?'theirs':'ours']]){
   const label=labels[order.indexOf(side)]||'Команда';
   place.node.dataset.side=side;place.node.setAttribute('aria-label','Состав: '+label);
   if(place.header.textContent!==label)place.header.textContent=label;
   const roster=data[side];
   const totals=premium&&roster?roster.active.concat(roster.other).map(entry=>entry.stats?.points).filter(Number.isInteger):[];
   const maximum=Math.max(0,...totals);
   const high=totals.filter(points=>points===maximum).length===1?maximum:0;
   let others=[];
   if(roster?.other.length){
    const rows=roster.other.map(entry=>row(entry,side,false,moment,animate,null,premium,high));
    if(premium){
     const label=el('summary','live-bench-toggle','Запасные · '+rows.length);
     const disclosure=el('details','live-v26-bench',null,label,el('div','live-v26-bench-list',null,...rows));
     disclosure.open=benchOpen.has(side);
     label.onclick=()=>{if(disclosure.open)benchOpen.delete(side);else benchOpen.add(side);};
     others=[disclosure];
    }else others=[el('p','live-lineup-group','Другие игроки матча'),...rows];
   }
   const content=roster?[el('p','live-lineup-group','На площадке'),...roster.active.map(entry=>row(entry,side,serving===side&&entry.zone===1,moment,animate,exactLineupPlayer(scope,side,entry),premium,high)),
    ...others]:
    [el('p','live-lineup-empty','Расстановка команды не опубликована.')];
   place.list.replaceChildren(...content);
   if(active&&!active.isConnected){
    const target=[...place.list.querySelectorAll('details')].find(x=>x.dataset.lineupKey===active.dataset.lineupKey);
    target?.firstElementChild?.focus({preventScroll:true});
   }else if(!active&&focusedBench===side){place.list.querySelector('.live-bench-toggle')?.focus({preventScroll:true});}
  }
 }};
}
