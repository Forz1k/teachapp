import * as T from '../tournaments.js';
import * as W from '../workbench.js';
import * as S from '../store.js';
import * as C from '../coach.js';
import {fmtFull} from '../model.js';
import {el,openSheet,openCoachWorkspace,closeSheet,toast,confirmDialog,downloadBlob} from '../ui.js';
import {metric} from '../dashboard.js';
const p=text=>el('p',{text});
const btn=(text,onclick,kind='')=>el('button',{type:'button',class:'btn wide '+kind,text,onclick});
const field=(name,node)=>el('label',{class:'field'},[el('span',{text:name}),node]);
const inp=(value='',type='text',props={})=>el('input',{type,value,...props});
const select=(opts,value)=>{const n=el('select',{},opts.map(([v,text])=>el('option',{value:v,text})));n.value=value??opts[0]?.[0]??'';return n;};
const card=(title,children)=>el('section',{class:'card-block coach-card'},[el('h3',{text:title}),...children]);
const stack=children=>el('div',{class:'coach-form'},children);
const value=n=>n.value.trim()===''?null:Number(n.value);
const label=(t,id)=>t.teams.find(x=>x.id===id)?.name||'Участник определится';
function exportCsv(t,type){downloadBlob(new Blob([T.tournamentCsv(t,type)],{type:'text/csv;charset=utf-8'}),'tournament-'+type+'.csv');}
function manualTournament(back){
 const name=inp(''),groups=[1,2].map(group=>({group,rows:[{name:inp(''),points:inp(0,'number',{min:0,max:1000,step:1})}],body:el('div',{class:'coach-stack'})}));
 function render(g){g.body.replaceChildren(...g.rows.map((r,i)=>el('div',{class:'coach-stack'},[el('div',{class:'coach-columns'},[field('Команда '+(i+1),r.name),field('Очки',r.points)]),btn('Удалить команду',()=>{g.rows.splice(i,1);render(g);})])));}
 const add=g=>{if(groups.reduce((n,x)=>n+x.rows.length,0)>=32){toast('Максимум 32 команды');return;}g.rows.push({name:inp(''),points:inp(0,'number',{min:0,max:1000,step:1})});render(g);};groups.forEach(render);
 const save=btn('Создать турнир',async()=>{save.disabled=true;try{const entries=groups.flatMap(g=>g.rows.map(r=>({name:r.name.value,group:g.group,points:value(r.points)})));await showTournament(await T.createTournament({name:name.value,manual:true,entries}),back);}catch(e){toast(e.message);}finally{save.disabled=false;}},'primary');
 openSheet(stack([el('h2',{text:'Турнир уже начался'}),field('Название',name),p('Введите команды в нужные группы и их текущие турнирные очки. Матчи и статистика не придумываются.'),...groups.map(g=>card('Группа '+(g.group===1?'А':'Б'),[g.body,btn('+ Команда',()=>add(g))])),save,btn('Назад',()=>newTournament(back))]));
}
function teamRoles(t,back){
 const own=select([['','Не выбрана'],...t.teams.map(x=>[x.id,x.name])],t.teams.find(x=>x.own)?.id||'');
 const checks=t.teams.map(x=>{const input=inp('','checkbox');input.checked=!!x.exhibition;return {id:x.id,input,label:field(x.name,input)};});
 const save=btn('Сохранить',async()=>{try{await showTournament(await T.saveTeamRoles(t.id,t.revision,own.value,checks.filter(x=>x.input.checked).map(x=>x.id)),back);}catch(e){toast(e.message);}},'primary');
 openSheet(stack([el('h2',{text:'Участники турнира'}),field('Наша команда',own),...(t.system==='knockout'?[]:[card('Вне зачёта',checks.map(x=>x.label))]),save,btn('Назад',()=>showTournament(t,back))]));
}
const teamTitle=r=>(r.place?r.place+'. ':'Вне зачёта · ')+r.name+(r.own?' ★ Наша команда':'');
function editManualGroups(t,back){
 const inputs=t.teams.map(r=>select([['1','Группа А'],['2','Группа Б']],String(r.group)));
 const save=btn('Сохранить группы',async()=>{save.disabled=true;try{await showTournament(await T.saveManualGroups(t.id,t.revision,inputs.map(n=>Number(n.value))),back);}catch(e){toast(e.message);}finally{save.disabled=false;}},'primary');
 openSheet(stack([el('h2',{text:'Редактировать группы'}),p('Очки и отметки участников сохраняются. Изменения не публикуются автоматически.'),...inputs.map((n,i)=>field(t.teams[i].name,n)),save,btn('Назад',()=>showTournament(t,back))]));
}
function editManualResults(t,back){
 const group=select([['1','Группа А'],['2','Группа Б']],String(t.teams.find(x=>x.own)?.group??1));
 const a=select([]),b=select([]),as=inp('','number',{min:0,max:3,step:1}),bs=inp('','number',{min:0,max:3,step:1});
 const status=el('p',{role:'status'});
 const fill=(node,teams)=>node.replaceChildren(...teams.map(r=>el('option',{value:r.id,text:r.name})));
 const current=()=>(t.manualResults??[]).find(r=>r.aId===a.value&&r.bId===b.value||r.bId===a.value&&r.aId===b.value);
 const show=()=>{const r=current(),direct=r?.aId===a.value;as.value=r?(direct?r.a:r.b):'';bs.value=r?(direct?r.b:r.a):'';status.textContent=r?'Счёт сохранён локально.':'Нет сохранённого счёта.';clear.disabled=!r;save.disabled=!b.value;};
 const choices=()=>t.teams.filter(x=>String(x.group)===group.value);
 const chooseB=()=>{fill(b,choices().filter(x=>x.id!==a.value));show();};
 const chooseGroup=()=>{fill(a,choices());const own=choices().find(x=>x.own);if(own)a.value=own.id;chooseB();};
 let busy=false;
 const update=async result=>{if(busy)return;busy=true;save.disabled=clear.disabled=true;try{const next=await T.saveManualResult(t.id,t.revision,a.value,b.value,result);if(!result){await showTournament(next,back);return;}t=next;show();toast('Результат сохранён');}catch(e){status.textContent=e.message;show();status.textContent=e.message;}finally{busy=false;}};
 const save=btn('Сохранить счёт',()=>update({a:value(as),b:value(bs)}),'primary');
 const clear=btn('Убрать счёт',async()=>{if(await confirmDialog({title:'Убрать результат?',text:'Турнирные очки не изменятся.',ok:'Убрать',danger:true}))await update(null);});
 group.onchange=chooseGroup;a.onchange=chooseB;b.onchange=show;chooseGroup();
 openSheet(stack([el('h2',{text:'Счёт встреч'}),p('Вводится итог по партиям первой и второй команды. Места и турнирные очки не меняются. Для сайта опубликуй обновлённый турнир в медиацентре.'),field('Группа',group),field('Первая команда',a),field('Вторая команда',b),field('Партии первой команды',as),field('Партии второй команды',bs),status,save,clear,btn('Назад',()=>showTournament(t,back))]));
}
const displayGroup=g=>g===2?'Б':'А';
const groupsFirstB=t=>T.groupStandings(t).slice().sort((a,b)=>b.group-a.group);
function tournamentHead(title,label,detail,action=null){
 return el('header',{class:'cs-v5-tournament-head'},[
  el('div',{},[el('small',{text:label}),el('h2',{text:title}),el('p',{text:detail})]),action
 ]);
}
function tournamentTable(rows,{title='Турнирная таблица',manual=false}={}){
 const headings=manual?['Место','Команда','Очки']:['Место','Команда','И','В','Н','П','Очки','Счёт'];
 const header=el('thead',{},[el('tr',{},headings.map(text=>el('th',{scope:'col',text})))]);
 const body=el('tbody',{},rows.map(r=>{
  const team=el('th',{scope:'row',class:'cs-v5-table-team'},[el('span',{text:r.name}),r.own?el('small',{text:'Наша команда'}):null]);
  const rank=el('td',{class:'cs-v5-table-rank',text:r.place?String(r.place):'Вне зачёта'});
  const numeric=manual?[]:[r.played,r.won,r.draw,r.lost].map(v=>el('td',{text:String(v)}));
  return el('tr',{class:r.own?'is-own':''},[rank,team,...numeric,el('td',{class:'standing-points',text:String(r.points)}),
   !manual?el('td',{text:r.for+':'+r.against}):null]);
 }));
 const panel=el('div',{class:'tournament-table-wrap cs-v5-tournament-table-wrap',role:'region',tabindex:'0','aria-label':title},[
  el('table',{class:'tournament-table cs-v5-tournament-table'+(manual?' is-manual':'')},[header,body])
 ]);
 return rows.length?el('div',{class:'cs-v7-tournament-table-frame'},[
  !manual?el('p',{class:'cs-v7-overflow-hint',text:'Сдвинь таблицу для остальных показателей.'}):null,panel
 ]):p('В группе пока нет команд.');
}
function tournamentGroup(g,{manual=false,tools=[]}={}){
 const name='Группа '+displayGroup(g.group);
 return el('section',{class:'card-block cs-v5-tournament-group','data-tournament-group':String(g.group)},[
  el('div',{class:'cs-v5-tournament-group-head'},[el('h3',{text:name}),el('span',{class:'status-pill',text:manual?'Ручной зачёт':g.complete?'Завершена':'Групповой этап'})]),
  tournamentTable(g.rows,{title:name,manual}),...tools
 ]);
}
function showManualTournament(t,back){
 const rows=groupsFirstB(t).map(g=>{
  const edits=g.rows.map(r=>{
   const n=inp(r.points,'number',{min:0,max:1000,step:1,'aria-label':'Очки '+r.name});
   const save=async points=>{try{await showTournament(await T.saveManualPoints(t.id,t.revision,r.id,points),back);}catch(e){toast(e.message);}};
   return el('div',{class:'cs-v5-tournament-editor'},[el('strong',{text:teamTitle(r)}),
    field('Текущие очки',n),btn('Сохранить',()=>save(value(n))),...([1,2,3].map(step=>btn('+'+step,()=>save(r.points+step))))]);
  });
  return tournamentGroup(g,{manual:true,tools:edits.length?[el('details',{class:'cs-v5-tournament-settings'},[el('summary',{text:'Изменить очки'}),...edits])]:[]});
 });
 const recent=(t.manualResults??[]).slice().sort((x,y)=>(label(t,x.aId)+label(t,x.bId)).localeCompare(label(t,y.aId)+label(t,y.bId),'ru'));
 const resultBoard=el('section',{class:'card-block cs-v5-tournament-group'},[
  el('div',{class:'cs-v5-tournament-group-head'},[el('h3',{text:'Счёт встреч'}),el('span',{class:'status-pill',text:'Записано: '+recent.length})]),
  recent.length?el('ul',{class:'cs-v5-tournament-scores'},recent.map(r=>el('li',{},[
   el('span',{text:label(t,r.aId)}),el('strong',{text:r.a+' : '+r.b}),el('span',{text:label(t,r.bId)})
  ]))):p('Сохранённых результатов нет.'),
  btn('Счёт встреч · '+recent.length,()=>editManualResults(t,back),'primary')
 ]);
 openCoachWorkspace('tournaments',el('div',{class:'coach-form cs-v5-tournament'},[
  tournamentHead(t.name,'ТУРНИРНЫЙ ЦЕНТР','Ручная таблица · очки обновляются вручную. Равные очки означают равное место.'),
  ...rows,resultBoard,el('details',{class:'cs-v5-tournament-settings'},[el('summary',{text:'Управление турниром'}),
   btn('Наша команда и зачёт',()=>teamRoles(t,back)),btn('Редактировать названия',()=>editNames(t,next=>showTournament(next,back))),
   btn('Редактировать группы',()=>editManualGroups(t,back)),btn('Экспорт таблиц CSV',()=>exportCsv(t,'standings'))]),
  btn('Назад',back)
 ]),{onBack:back});
}
async function newTournament(back){
 const name=inp(''),system=select(Object.entries(T.systems),'league'),format=select(Object.entries(T.formats),'volleyball'),best=select([['1','До одной победы'],['3','До двух побед'],['5','До трёх побед']],'3'),target=inp(25,'number',{min:2,max:99}),decider=inp(15,'number',{min:2,max:99}),names=el('textarea',{rows:8,placeholder:'Команда 1\nКоманда 2'});
 const qualifiers=select([['2','Две команды'],['4','Четыре команды']],'2'),tieBreak=select(Object.entries(T.tieBreakModes),'standard'),qualifierField=field('Выход из каждой группы',qualifiers);qualifierField.hidden=system.value!=='groups';system.onchange=()=>{qualifierField.hidden=system.value!=='groups';};
 const settings=el('div',{class:'coach-stack'},[field('Формат матча',best),field('Очков в обычной партии',target),field('Очков в решающей партии',decider)]);
 format.onchange=()=>settings.hidden=format.value!=='volleyball';
 const addNames=values=>{const old=names.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);names.value=[...new Set([...old,...values])].join('\n');};
 const save=btn('Создать турнир',async()=>{save.disabled=true;try{const namesList=names.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);const t=await T.createTournament({name:name.value,system:system.value,format:format.value,bestOf:Number(best.value),target:value(target),decider:value(decider),...(system.value==='groups'&&qualifiers.value==='4'?{qualifiers:4}:{}),...(tieBreak.value!=='standard'?{tieBreak:tieBreak.value}:{}),names:namesList});await showTournament(t,back);}catch(e){toast(e.message);}finally{save.disabled=false;}},'primary');
 openSheet(stack([el('h2',{text:'Новое соревнование'}),btn('Турнир уже начался',()=>manualTournament(back)),field('Название',name),field('Система',system),field('Вид счёта',format),btn('Шаблон: школьный волейбол (ШВЛ)',()=>{format.value=T.schoolVolleyballPreset.format;best.value=String(T.schoolVolleyballPreset.bestOf);target.value=String(T.schoolVolleyballPreset.target);decider.value=String(T.schoolVolleyballPreset.decider);system.value='groups';qualifiers.value='4';tieBreak.value='manual';format.onchange();system.onchange();}),settings,qualifierField,field('При равенстве очков',tieBreak),p('Порядок участников используется как посев: группы формируются поочерёдно. Для выхода четырёх команд из каждой группы требуется минимум восемь команд. Шаблон использует известный формат ШВЛ; критерии при равных очках подтверждает организатор. Дату, место и время заполняйте вручную.'),field('Участники, каждый с новой строки',names),btn('Жеребьёвка · перемешать порядок',async()=>{try{const list=names.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);if(!await confirmDialog({title:'Перемешать участников?',text:'Изменится посев будущей сетки. Проверьте получившийся порядок перед созданием турнира.',ok:'Жеребьёвка'}))return;names.value=T.drawTournamentNames(list).join('\n');}catch(e){toast(e.message);}}),btn('Добавить школьные классы',()=>addNames(S.state.classes.filter(c=>!c.isDemo).map(c=>c.name))),btn('Добавить тренерские команды',async()=>{try{addNames((await C.loadCoach()).coachTeams.filter(t=>!t.archived).map(t=>t.name));}catch(e){toast(e.message);}}),save,btn('Назад',back)]));
}
function editNames(t,back){const name=inp(t.name),names=t.teams.map(team=>inp(team.name));const save=btn('Сохранить названия',async()=>{save.disabled=true;try{const next=await T.saveTournamentNames(t.id,t.revision,{name:name.value,names:names.map(n=>n.value)});back(next);}catch(e){toast(e.message);}finally{save.disabled=false;}});openSheet(stack([el('h2',{text:'Редактировать турнир'}),p('Меняются только названия. Состав, сетка, результаты и расписание остаются прежними.'),field('Название',name),...names.map((n,i)=>field('Участник '+(i+1),n)),save,btn('Назад',()=>back(t))]));}
function gameForm(t,g,back){
 const date=inp(g.date,'date'),time=inp(g.time,'time'),venue=inp(g.venue),referee=inp(g.referee||''),status=p('');
 const scores=el('div',{class:'coach-stack'}),has=el('input',{type:'checkbox'});has.checked=!!g.result;
 const a=inp(g.result?.a??'','number',{min:0,max:999,step:1}),b=inp(g.result?.b??'','number',{min:0,max:999,step:1});
 let sets=(g.result?.sets.length?g.result.sets:[{a:null,b:null}]).map(x=>({...x}));
 function draw(){
  scores.replaceChildren();if(!has.checked)return;
  if(t.format==='score'){scores.append(field(label(t,g.a),a),field(label(t,g.b),b));return;}
  for(const [i,s] of sets.entries()){const x=inp(s.a??'','number',{min:0,max:999,step:1}),y=inp(s.b??'','number',{min:0,max:999,step:1});x.oninput=()=>s.a=value(x);y.oninput=()=>s.b=value(y);scores.append(card('Партия '+(i+1),[el('div',{class:'coach-columns'},[field(label(t,g.a),x),field(label(t,g.b),y)]),btn('Убрать партию',()=>{sets.splice(i,1);draw();})]));}
  scores.append(btn('+ Партия',()=>{if(sets.length<t.bestOf){sets.push({a:null,b:null});draw();}else toast('Достигнут максимум партий');}));
 }
 has.onchange=draw;draw();
 const save=btn('Сохранить игру',async()=>{save.disabled=true;try{const result=has.checked?T.resultOf(t,g,t.format==='score'?{a:value(a),b:value(b)}:{sets}):null;
  if(g.result&&!result&&!await confirmDialog({title:'Удалить результат?',text:'Результат этой игры будет очищен. Если от неё зависят уже сыгранные матчи, изменение будет отклонено.',ok:'Очистить',danger:true}))return;
  const next=await T.saveGame(t.id,t.revision,g.id,{date:date.value,time:time.value,venue:venue.value.trim(),referee:referee.value.trim(),result});await back(next);
 }catch(e){status.textContent=e.message;toast(e.message);}finally{save.disabled=false;}},'primary');
 const importMatch=g.ready&&t.format==='volleyball'?btn('Взять сохранённый результат',async()=>{try{const coach=await C.loadCoach(),choices=[];for(const m of coach.coachMatches){const team=coach.coachTeams.find(x=>x.id===m.teamId);if(!team)continue;try{const result=T.tournamentResultFromMatch(t,g,m,team.name);choices.push({m,team,result});}catch{}}if(!choices.length){toast('Нет совпадающих завершённых матчей');return;}openSheet(stack([el('h2',{text:'Выберите сохранённый матч'}),p('Совпадают названия команд, формат и дата, если она указана. Результат переносится в поля; сохранение остаётся ручным.'),...choices.map(({m,team,result})=>btn(m.date+' · '+team.name+' — '+m.opponent+' · '+result.a+':'+result.b,()=>{has.checked=true;sets=result.sets.map(s=>({...s}));if(!date.value)date.value=m.date;draw();openSheet(form);})),btn('Назад',()=>openSheet(form))]));}catch(e){toast(e.message);}}):null;
 const form=stack([el('h2',{text:label(t,g.a)+' — '+label(t,g.b)}),field('Дата',date),field('Время',time),field('Площадка / место',venue),field('Судья (приватно)',referee),p('Совпадения времени проверяются после сохранения. Продолжительность игр не учитывается.'),g.ready?field('Внести завершённый результат',has):p('Сначала определите участников предыдущих игр. Расписание можно задать заранее.'),scores,importMatch,status,save,btn('Назад',()=>back(t))]);openSheet(form);
}
async function showTournament(t,back){
 if(t.manual)return showManualTournament(t,back);
 const games=T.gamesOf(t),rounds=[...new Set(games.map(g=>g.round))],choose=select([['all','Все раунды'],...rounds.map(r=>[String(r),'Раунд '+r])],String(rounds.find(r=>games.some(g=>g.round===r&&!g.bye&&!g.result))||rounds[0])),pending=el('input',{type:'checkbox'}),body=el('div',{class:'coach-stack'});
 const champ=T.tournamentChampion(t),standing=T.standings(t);
 const standingsTable=tournamentTable(standing);
 function draw(){body.replaceChildren();const conflicts=T.tournamentScheduleConflicts(t);if(conflicts.length)body.append(card('Совпадения времени · проверить',[p('Проверены только одинаковые времена начала, не длительность игр.'),...conflicts.map(c=>{const a=games.find(g=>g.id===c.a),b=games.find(g=>g.id===c.b);return p(fmtFull(c.date)+' '+c.time+' · '+c.reasons.join(', ')+' · '+label(t,a.a)+' — '+label(t,a.b)+' / '+label(t,b.a)+' — '+label(t,b.b));})]));let round=0;for(const g of games){if(choose.value!=='all'&&String(g.round)!==choose.value||pending.checked&&(g.bye||g.result))continue;if(round!==g.round){round=g.round;body.append(el('h3',{text:'Раунд '+round}));}
  const name=g.bye?(label(t,g.winner)+' · проходит автоматически'):label(t,g.a)+' — '+label(t,g.b);
  body.append(el('article',{class:'card-block tournament-game'},[el('div',{class:'tournament-game-head'},[el('strong',{text:name}),el('span',{class:'status-pill',text:g.result?'Сыгран':g.bye?'Пропуск':'Ожидает'})]),g.group?p('Группа '+g.group):g.playoff?p(g.id==='final'?'Финал':g.id.startsWith('quarter')?'Четвертьфинал':'Полуфинал'):null,p(g.result?g.result.a+':'+g.result.b+(g.result.sets.length?' · '+g.result.sets.map(s=>s.a+':'+s.b).join(' / '):''):g.bye?'Пропуск раунда':g.ready?'Ожидает игры':'Ожидает участников'),p([g.date?fmtFull(g.date):'Дата не задана',g.time,g.venue,g.referee?'Судья: '+g.referee:''].filter(Boolean).join(' · ')),!g.bye?btn('Расписание / результат',()=>gameForm(t,g,next=>showTournament(next,back))):null]));
 }if(!body.children.length)body.append(p('Нет игр по фильтру.'));}
 choose.onchange=pending.onchange=draw;draw();
 const groupCards=t.system==='groups'?groupsFirstB(t).map(g=>{const controls=[];if(g.complete&&g.tied){const choices=i=>g.rows.filter(r=>r.place===g.rows[i].place).map(r=>[r.id,r.name]);const picks=Array.from({length:T.qualificationCount(t)},(_,i)=>select(choices(i),g.seeds?.[i]??g.rows[i].id));controls.push(p('При равенстве показателей подтвердите места по регламенту. Автоматический алфавитный посев запрещён.'),...picks.map((n,i)=>field((i+1)+'-е место',n)),btn('Подтвердить места',async()=>{if(!await confirmDialog({title:'Подтвердить места группы?',text:'Выбранные участники определят плей-офф. Убедитесь, что дополнительный критерий регламента проверен.',ok:'Подтвердить'}))return;try{await showTournament(await T.saveGroupSeeds(t.id,t.revision,g.group,picks.map(n=>n.value)),back);}catch(e){toast(e.message);}}));}return tournamentGroup(g,{tools:[p(g.seeds?'В плей-офф: '+g.seeds.map(id=>label(t,id)).join(', '):g.complete?'Требуется подтверждение мест':'Групповой этап не завершён'),...controls]});}):[];
 const summary=t.system==='groups'?stack([...groupCards,card('Плей-офф',[p(champ?'Победитель: '+champ.name:(T.qualificationCount(t)===4?'Четвертьфиналы: 1–4 и 2–3 между группами.':'Полуфиналы: 1–2 между группами.')+' Участники определяются после окончания групп.'),btn('Экспорт таблиц CSV',()=>exportCsv(t,'standings'))])]):t.system==='league'?card('Турнирная таблица',[p('3 очка за победу, 1 за ничью; в волейболе победа в решающей партии — 2/1. При равенстве: '+T.tieBreakModes[t.tieBreak??'standard']+'.'),standingsTable,btn('Экспорт таблицы CSV',()=>exportCsv(t,'standings'))]):card('Сетка на выбывание',[p(champ?'Победитель: '+champ.name:'Победители автоматически переходят в следующий раунд. Изменение уже сыгранной зависимой игры требует сначала очистить её результат.')]);
 openCoachWorkspace('tournaments',el('div',{class:'coach-form cs-v5-tournament'},[tournamentHead(t.name,'ТУРНИРНЫЙ ЦЕНТР',T.systems[t.system]+' · '+T.formats[t.format]+' · '+t.teams.length+' команд'),el('div',{class:'dashboard-metrics'},[metric('Команд',t.teams.length,'classes'),metric('Сыграно',games.filter(g=>g.result).length+' / '+games.filter(g=>!g.bye).length,'trophy')]),p('Турнирные результаты не меняют личную статистику спортсменок.'),btn('Наша команда и зачёт',()=>teamRoles(t,back)),btn('Редактировать названия',()=>editNames(t,next=>showTournament(next,back))),summary,field('Раунд',choose),field('Только незавершённые',pending),body,btn('Экспорт участников CSV',()=>exportCsv(t,'entries')),btn('Экспорт игр CSV',()=>exportCsv(t,'games')),btn('Назад',back)]),{onBack:back});
}
export async function openTournaments(){
 async function draw(){
  try{
   const list=await W.listWork('tournament');
   const add=btn('+ Создать соревнование',()=>newTournament(draw),'primary');
   const cards=list.map(t=>{
    const games=t.manual?(t.manualResults??[]):T.gamesOf(t).filter(g=>!g.bye);
    const played=t.manual?games.length:games.filter(g=>g.result).length;
    const complete=!t.manual&&games.length>0&&games.every(g=>g.result);
    return el('article',{class:'card-block cs-v5-tournament-league'},[
     el('div',{class:'cs-v5-tournament-group-head'},[el('h3',{text:t.name}),el('span',{class:'status-pill',text:t.manual?'Ручной зачёт':complete?'Завершён':played?'В игре':'Запланирован'})]),
     p(T.systems[t.system]+' · '+t.teams.length+' команд'),
     el('div',{class:'cs-v5-tournament-league-stat'},[el('strong',{text:String(played)}),el('small',{text:'записано результатов'})]),
     btn('Открыть',()=>showTournament(t,draw)),
     el('details',{class:'cs-v5-tournament-settings'},[el('summary',{text:'Управление'}),btn('Удалить турнир',async()=>{
      if(!await confirmDialog({title:'Удалить турнир?',text:'Все игры и результаты этого турнира будут удалены.',ok:'Удалить',danger:true}))return;
      try{await W.deleteWork(t.id,'tournament');await draw();}catch(e){toast(e.message);}
     })])
    ]);
   });
   openCoachWorkspace('tournaments',el('div',{class:'coach-form cs-v5-tournament'},[
    tournamentHead('Соревнования','ТУРНИРНЫЙ ЦЕНТР','Группы, расписание и результаты команды.',add),
    cards.length?el('div',{class:'cs-v5-tournament-grid'},cards):el('section',{class:'cs-v5-tournament-empty'},[
     el('h3',{text:'Турниров пока нет.'}),p('Создай новое соревнование или добавь уже начавшийся турнир с текущими очками.')
    ]),btn('Закрыть',closeSheet)
   ]));
  }catch(e){toast(e.message);}
 }
 await draw();
}
