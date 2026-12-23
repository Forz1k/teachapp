import {rehearsalLab} from '../match-protocol.js';
export const canOpenRehearsal=()=>Boolean(rehearsalLab()||globalThis.location?.protocol==='https:');
// Network rehearsal is reserved for the isolated loopback provider, never the hosted app.
const networkRehearsal=()=>Boolean(rehearsalLab());
const networkTestEnabled=id=>networkRehearsal()&&Portal.rehearsalPublicEnabled(id);
import {localRehearsalLink,primaryPortal} from '../public-portal.js';
import {audienceOrigin,createAudienceClient} from '../public-audience.js';
import {defaultLiveShortcuts,liveShortcutLabels,liveShortcutAction,liveShortcutLabel,readLiveShortcuts} from '../live-shortcuts.js';
import {teachLiveReview,liveLossLabels,teachTimeoutComparison,teachLiveTactics} from '../teach-ai-scout.js';
import {courtTimeLabel} from '../court-time.js';
import {defaultRegulation,regulationOf,validMatchFormat,saveMatchRegulation,targetForSet} from '../match-rules.js';
import {listWork,deleteWork} from '../workbench.js';
import {captureModes,attackDirections,touchActions,touchQuality,touchResults,captureSummary,captureZoneSummary} from '../match-capture.js';
import {animateOnce,scoreChanges,recentRallies,rallyStreak,capturePositions,animatePositions,motionAllowed} from '../motion.js';
import * as C from '../coach.js';
import {rehearsalStore,rememberLive,clearLiveResume} from '../volleyball.js';
import * as V from '../match-protocol.js';
import {matchTactics,rotationPerformance,recordedConnections,substitutionWindows,setterAnalysis,orderedLineups,rallyStreaks,tacticalIntelligence,courtLayers,courtLayerValues,setStory,tacticalVulnerabilities,playerInfluenceEvidence,influenceActions,matchDebrief} from '../match-tactics.js';
import {postMatchMaterials} from '../public-media-drafts.js';
import {openMediaCenter} from './public-media.js';
import {openPublicPortal} from './public-portal.js';
import * as Portal from '../public-publisher.js';
import {makeDraftTransfer} from '../match-transfer.js';
import {todayIso,uid} from '../model.js';
import {readMatchSetup,writeMatchSetup,clearMatchSetup,setupToss,readyMatchSetup,announcementTime} from '../match-setup-draft.js';
import {loadSavedOpponentRoster} from '../coach-opponents.js';
import * as ui from '../ui.js';
import {lineupPicker} from './lineup-picker.js';
import {buildPlayerMatchReview} from '../player-match-review.js';
const {el,openSheet,toast}=ui;
const btn=(text,onclick,kind='')=>el('button',{type:'button',class:'btn '+kind,text,onclick});
const p=text=>el('p',{text});
const field=(text,input)=>el('label',{class:'field'},[el('span',{text}),input]);
const input=(value='',type='text',extra={})=>el('input',{type,value,...extra});
const select=(rows,value)=>{const node=el('select',{},rows.map(([v,text])=>el('option',{value:String(v),text})));if(value!=null)node.value=String(value);return node;};
const sideName=(d,side)=>side==='ours'?d.teamName:d.opponent;
const roster=(d,side)=>side==='ours'?d.ourPlayers:d.awayPlayers;
const name=(d,side,id)=>{const r=roster(d,side).find(x=>x.id===id);return r?(r.number==null?'':'#'+r.number+' ')+r.name:'Без автора';};
const seconds=t=>[Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(x=>String(x).padStart(2,'0')).join(':');
const audienceMatchId=d=>Number.isSafeInteger(Date.parse(d?.startedAt))?'match_'+Date.parse(d.startedAt):null;
function coachAudience(source){
 if(!audienceOrigin||!source||source.origin!==primaryPortal.origin||source.owner!==primaryPortal.owner||source.slug!==primaryPortal.slug||
  !['https://app.myteachapp.ru','https://forz1k.github.io'].includes(globalThis.location?.origin))return null;
 return createAudienceClient({origin:audienceOrigin});
}

const score=x=>x.ours+' : '+x.theirs;
const sides=['ours','theirs'];
function playerLabel(p){return (p.number==null?'':'№'+p.number+' · ')+p.name;}
function six(players,initial=[],options={}){return lineupPicker(players,initial,options);}
function teamEmblem(d,side){const src=d.boardLogos?.[side];return src?el('img',{class:'vp-team-emblem',src,alt:'Эмблема '+sideName(d,side)}):null;}
function scoreEmblem(d,side){
 const team=sideName(d,side);
 const words=team.match(/[\p{L}\p{N}]+/gu)||[];
 const mark=words.at(-1)?.slice(0,2).toLocaleUpperCase('ru')||'ВБ';
 return teamEmblem(d,side)||el('span',{class:'vp-team-emblem cs-live-emblem-fallback','aria-hidden':'true',text:mark});
}
function colorFields(initial=V.defaultBoardColors,initialLogos={ours:null,theirs:null},onChange){
 const rows=Object.entries(V.boardPalette).map(([id,c])=>[id,c.label]);
 const ours=select(rows,initial.ours),theirs=select(rows,initial.theirs);
 const logos={...initialLogos},preview=el('div',{class:'vp-color-preview'}),logoRows=[];
 function draw(){preview.replaceChildren(...[ours,theirs].map((n,i)=>{const c=V.boardPalette[n.value];return el('span',{style:'background:'+c.end},[logos[sides[i]]?el('img',{class:'vp-team-emblem',src:logos[sides[i]],alt:'Эмблема'}):null,el('span',{text:i?'Соперник':'Наши'})]);}));}
 for(const side of sides){
  const file=el('input',{type:'file',accept:'image/png,image/jpeg,image/webp'});let revision=0;
  file.onchange=async()=>{const current=++revision;try{const data=await V.prepareLogo(file.files[0]);if(current===revision){logos[side]=data;draw();onChange?.();}}catch(e){if(current===revision)toast(e.message);}finally{file.value='';}};
  logoRows.push(field(side==='ours'?'Эмблема нашей команды':'Эмблема соперника',file),btn('Убрать эмблему '+(side==='ours'?'нашей команды':'соперника'),()=>{revision++;logos[side]=null;draw();onChange?.();},'wide'));
 }
 const changed=()=>{draw();onChange?.();};ours.addEventListener('change',changed);theirs.addEventListener('change',changed);draw();
 return {node:el('div',{class:'vp-stack'},[preview,field('Цвет нашей команды',ours),field('Цвет соперника',theirs),...logoRows]),get:()=>({ours:ours.value,theirs:theirs.value}),getLogos:()=>({...logos})};
}
// Wake lock is opt-in, scoped to this mounted match and released on navigation.
export function matchWakeLock(doc=document,api=globalThis.navigator?.wakeLock){
 let enabled=false,closed=false,lock=null,pending=false;
 const release=()=>{const old=lock;lock=null;if(old)Promise.resolve(old.release()).catch(()=>{});};
 const acquire=async()=>{if(!enabled||closed||pending||lock&&!lock.released||doc.visibilityState!=='visible')return false;
  pending=true;try{const next=await api.request('screen');if(!enabled||closed||doc.visibilityState!=='visible'){await next.release();return false;}lock=next;next.addEventListener?.('release',()=>{if(lock===next)lock=null;});return true;}catch{return false;}finally{pending=false;}};
 const visibility=()=>{if(doc.visibilityState==='visible')void acquire();else release();};
 doc.addEventListener('visibilitychange',visibility);
 return {supported:typeof api?.request==='function',get enabled(){return enabled;},async toggle(){if(closed||!api?.request)return false;enabled=!enabled;if(!enabled){release();return false;}const ok=await acquire();if(!ok&&doc.visibilityState==='visible')enabled=false;return enabled;},stop(){closed=true;enabled=false;release();doc.removeEventListener('visibilitychange',visibility);}};
}
function parseAway(text){
 const rows=text.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 if(!rows.length)return [];
 if(rows.length<6||rows.length>30)throw Error('У соперника укажите 6–30 игроков или оставьте список пустым');
 const result=rows.map(l=>{
  const m=l.match(/^#?(\d{1,2})\s*(?:[;,]\s*|\s+)(.*)$/);
  if(!m){if(/^\d{1,2}$/.test(l))return {id:uid('opp'),number:Number(l),name:'Игрок '+l};throw Error('Строка соперника: номер и имя, например 7 Иванова');}
  const number=Number(m[1]),name=m[2].trim()||'Игрок '+number;return {id:uid('opp'),number,name};
 });
 if(new Set(result.map(p=>p.number)).size!==result.length)throw Error('Номера соперника не должны повторяться');
 return result;
}
export async function openDetailedSetup(team,players,back,refresh,preset=null,{matches=[],presets=[],fixture=null,onPreMatch=null}={}){
 const fixtureId=fixture?.id??null;
 let stored;try{stored=await readMatchSetup(team.id,fixtureId);}catch(e){toast(e.message);return;}
 const placedDate=Number.isFinite(fixture?.startAt)?new Date(fixture.startAt):null;
 const localDate=placedDate?[placedDate.getFullYear(),String(placedDate.getMonth()+1).padStart(2,'0'),String(placedDate.getDate()).padStart(2,'0')].join('-'):todayIso();
 const date=input(localDate,'date'),opp=input(fixture?.opponent||'','text',{placeholder:'Название соперника',maxlength:200,...(fixture?{readOnly:true}:{})}),comp=input(fixture?.competition||'','text',{placeholder:'Турнир',maxlength:200}),venue=input('','text',{placeholder:'Спортивный зал',maxlength:200});
 const best=select([[1,'Одна партия'],[3,'До двух выигранных партий (2:0 / 2:1)'],[5,'До трёх выигранных партий (3:0 / 3:1 / 3:2)']],5),target=input('25','number',{min:1,max:99,step:1}),decider=input('15','number',{min:1,max:99,step:1});
 const scheme=select([['5-1','5–1'],['4-2','4–2'],['free','Свободная']],preset?.scheme||'5-1');
 const substitutions=select([['simple','Упрощённые'],['paired','Парные (возврат стартового игрока)']],'simple');
 const subLimit=el('input',{type:'number',min:0,max:20,step:1,value:6}),timeoutLimit=el('input',{type:'number',min:0,max:5,step:1,value:2});
 const colors=colorFields(stored?.colors,stored?.logos||fixture?.logos||{ours:null,theirs:null},()=>void persist());
 const ruleName=input(defaultRegulation.name,'text',{maxlength:100}),winBy=select([[2,'2 очка'],[1,'1 очко'],[3,'3 очка']],2),cap=input('','number',{min:1,max:999,step:1,placeholder:'Без потолка'}),interval=select([['manual','Решение тренера / судьи'],['oneRally','Один завершённый розыгрыш между записанными сменами']],'manual'),ends=select([['manual','Без напоминаний'],['betweenSets','После партии'],['betweenSetsDecider','После партии и в решающей']],'manual'),switchAt=input('8','number',{min:1,max:98,step:1}),rulePick=select([['','Выберите сохранённый регламент']],'');
 const currentRules=()=>({bestOf:Number(best.value),target:Number(target.value),decider:Number(decider.value),substitutionMode:substitutions.value,limits:{substitutions:Number(subLimit.value),timeouts:Number(timeoutLimit.value)},regulation:{name:ruleName.value.trim(),winBy:Number(winBy.value),pointCap:cap.value.trim()===''?null:Number(cap.value),liberoInterval:interval.value,ends:ends.value,deciderSwitchAt:Number(switchAt.value)}});
 const applyRules=r=>{best.value=String(r.bestOf);target.value=String(r.target);decider.value=String(r.decider);substitutions.value=r.substitutionMode;subLimit.value=String(r.limits.substitutions);timeoutLimit.value=String(r.limits.timeouts);ruleName.value=r.regulation.name;winBy.value=String(r.regulation.winBy);cap.value=r.regulation.pointCap??'';interval.value=r.regulation.liberoInterval;ends.value=r.regulation.ends;switchAt.value=String(r.regulation.deciderSwitchAt);};
 const savedInputs={date,opponent:opp,competition:comp,venue,best,target,decider,scheme,substitutions,subLimit,timeoutLimit,ruleName,winBy,cap,interval,ends,switchAt};
 if(stored)for(const [k,n] of Object.entries(savedInputs))if(!(fixture&&k==='opponent'))n.value=stored.values[k];
 let rules=[];const refreshRules=async()=>{rules=(await listWork('matchRegulation')).sort((a,b)=>a.regulation.name.localeCompare(b.regulation.name,'ru'));rulePick.replaceChildren(el('option',{value:'',text:'Выберите сохранённый регламент'}),...rules.map(r=>el('option',{value:r.id,text:r.regulation.name})));};
 void refreshRules().catch(e=>toast(e.message));const ruleFields=el('details',{class:'vp-match-more'},[el('summary',{text:'Пользовательский регламент'}),p('Настройки применяются только к этому матчу и сохраняются в его истории. Это не официальный регламент федерации.'),field('Шаблон',rulePick),btn('Применить регламент',()=>{const r=rules.find(x=>x.id===rulePick.value);if(r){applyRules(r);void persist();}},'wide'),field('Название регламента',ruleName),field('Разница для победы',winBy),field('Потолок очков (пусто — без потолка)',cap),field('Интервал смены либеро',interval),field('Напоминания смены сторон',ends),field('Очко смены сторон в решающей партии',switchAt),btn('Сохранить как новый регламент',async()=>{try{const r=await saveMatchRegulation(currentRules());await refreshRules();rulePick.value=r.id;toast('Регламент сохранён');}catch(e){toast(e.message);}},'wide'),btn('Удалить выбранный регламент',async()=>{const r=rules.find(x=>x.id===rulePick.value);if(!r)return;if(!await ui.confirmDialog({title:'Удалить шаблон?',text:'Уже начатые матчи сохранят свой регламент.',ok:'Удалить',danger:true}))return;try{await deleteWork(r.id,r.kind);await refreshRules();}catch(e){toast(e.message);}},'wide')]);
 const previousMatches=matches.filter(m=>m.teamId===team.id&&m.detail?.mode==='dual').sort((a,b)=>b.date.localeCompare(a.date)||b.detail.startedAt.localeCompare(a.detail.startedAt));
 const previous=previousMatches[0]?.detail;
 const templates=presets.filter(x=>x.teamId===team.id);
 if(preset?.id&&!templates.some(t=>t.id===preset.id))templates.push(preset);
 const history=V.opponentHistory(matches,team.id);
 const awayInput=el('textarea',{placeholder:'7 Иванова\n8 Петрова\n9\n10\n11\n12',rows:5,maxlength:6500});awayInput.value=stored?.awayRaw??'';const awayArea=el('div',{class:'vp-stack'}),ownArea=el('div',{class:'vp-stack'});
 let awayPlayers=[],awayFields=six([]),parsedText=null,ownFields,eligible=[],libero,libero2;
 let awayNumbers=stored?.awayLineup??[],step=stored?.step??0,toss=stored?.toss??setupToss();
 const checked=new Set(stored?.checked??players.map(p=>p.id));
 const template=select([['','Выберите шаблон']],'');
 const purposePick=select([['','Все шаблоны'],['serve','На подачу'],['receive','На приём']],'');
 const servePurpose=()=>toss.firstServe==='ours'?'serve':'receive';
 let filteredFor=null;
 const role=()=>purposePick.value||servePurpose(),roleName=x=>({serve:'Подача',receive:'Приём',any:'Универсальная'}[x]||'Универсальная');
 const fillTemplates=()=>{const prev=template.value;template.replaceChildren(el('option',{value:'',text:'Выберите шаблон'}),...templates.filter(t=>!purposePick.value||!t.purpose||t.purpose==='any'||t.purpose===purposePick.value).map(t=>el('option',{value:t.id,text:t.name+' · '+roleName(t.purpose)})));if([...template.options].some(o=>o.value===prev))template.value=prev;};
 purposePick.onchange=fillTemplates;fillTemplates();
 const loadOwn=(line,lib,second=null)=>{libero.value=eligible.some(p=>p.id===lib)?lib:'';libero2.value=eligible.some(p=>p.id===second)?second:'';ownFields.setExcluded([libero.value,libero2.value].filter(Boolean));ownFields.set(line);void persist();};
 const shortcuts=el('div',{class:'vp-stack'},[field('Назначение шаблона',purposePick),field('Шаблон стартовой расстановки',template),btn('Применить шаблон',()=>{const t=templates.find(x=>x.id===template.value);if(!t)return toast('Выберите шаблон стартовой расстановки');if([...t.lineup,...[t.libero,t.libero2].filter(Boolean)].some(id=>!eligible.some(p=>p.id===id)))return toast('В шаблоне есть игроки вне текущей заявки');scheme.value=t.scheme;loadOwn(t.lineup,t.libero,t.libero2);},'wide'),btn('Сохранить текущую шестёрку как шаблон',async()=>{try{const line=ownFields.get(),lib=libero.value||null,second=libero2.value||null;if(new Set(line).size!==6||line.some(id=>!eligible.some(p=>p.id===id))||line.includes(lib)||line.includes(second)||second&&!lib)throw Error('Проверьте стартовую шестёрку и либеро');const purpose=role(),title=await ui.promptDialog({title:'Новый шаблон · '+roleName(purpose),text:'Название расстановки для '+(purpose==='serve'?'подачи':'приёма'),ok:'Сохранить'});if(!title?.trim())return;const t=await C.saveLineup({teamId:team.id,name:title.trim(),scheme:scheme.value,roster:eligible.map(p=>p.id),lineup:line,libero:lib,libero2:second,purpose});templates.push(t);fillTemplates();template.value=t.id;toast('Шаблон сохранён');}catch(e){toast(e.message);}},'wide'),previous?btn('Старт последнего матча',()=>{scheme.value=previous.scheme;loadOwn(previous.lineup,previous.libero,previous.libero2);},'wide'):null]);
 const opponentPick=select([['','Выберите соперника'],...history.map(m=>[m.id,m.opponent+' · '+m.date])],'');
 const loadOpponent=async()=>{
  const m=history.find(x=>x.id===opponentPick.value),before=awayInput.value;
  if(!m)return;
  if(fixture&&m.opponent.trim().toLocaleLowerCase('ru')!==opp.value.trim().toLocaleLowerCase('ru'))return toast('Выберите матч с этим соперником');
  if(before.trim()&&!await ui.confirmDialog({title:'Заменить текущий состав соперника?',text:'Состав из истории заменит список для этого матча.',ok:'Заменить'}))return;
  if(awayInput.value!==before||!panel.isConnected)return;
  if(!fixture)opp.value=m.opponent;
  awayInput.value=m.detail.awayPlayers.map(p=>p.number+' '+p.name).join('\n');awayNumbers=[];parse();void persist();
 };
 const reusableField=btn('Загрузить из карточки соперника',async()=>{
  const requested=opp.value.trim(),before=awayInput.value;
  if(!requested)return toast('Укажите название соперника на первом шаге');
  try{
   const players=await loadSavedOpponentRoster(team.id,requested);
   if(!players?.length)return toast('В карточке этого соперника нет состава');
   if(awayInput.value!==before||opp.value.trim()!==requested||!panel.isConnected)return;
   if(before.trim()&&!await ui.confirmDialog({title:'Заменить текущий состав соперника?',text:'Состав из карточки заменит список для этого матча.',ok:'Заменить'}))return;
   if(awayInput.value!==before||opp.value.trim()!==requested||!panel.isConnected)return;
   awayInput.value=rawOpponent(players);awayNumbers=[];parse();void persist();
  }catch(e){toast(e.message);}
 },'wide');
 const rawOpponent=rs=>rs.map(x=>String(x.number)+(x.name?' '+x.name:'')).join('\n');
 function refreshOwn(){
  const previous=ownFields?.get()||stored?.lineup||[],previousLib=libero?.value??stored?.libero??'',previousLib2=libero2?.value??stored?.libero2??'';
  const warnings=C.trainingWarnings({date:date.value,roster:players.map(p=>p.id),exercises:[{name:'Волейбол',activityId:'volley'},{name:'Прыжки',activityId:'jump'},{name:'Соревнование',activityId:'competition'}]},players);
  const restricted=new Set(warnings.map(x=>x.player.id));
  eligible=players.filter(p=>!p.archived&&!restricted.has(p.id)&&checked.has(p.id));
  libero=select([['','Без либеро'],...eligible.map(p=>[p.id,playerLabel(p)])],eligible.some(p=>p.id===previousLib)?previousLib:'');
  libero2=select([['','Без второго либеро'],...eligible.map(p=>[p.id,playerLabel(p)])],eligible.some(p=>p.id===previousLib2)?previousLib2:'');
  ownFields=six(eligible,previous,{excluded:[libero.value,libero2.value].filter(Boolean),onChange:()=>void persist()});
  const updateLibero=()=>{if(!libero.value||libero2.value===libero.value)libero2.value='';ownFields.setExcluded([libero.value,libero2.value].filter(Boolean));};libero.onchange=libero2.onchange=updateLibero;
  const rows=players.map(p=>{
   const check=el('input',{type:'checkbox'});check.checked=checked.has(p.id)&&!restricted.has(p.id);check.disabled=restricted.has(p.id);
   check.onchange=()=>{if(check.checked)checked.add(p.id);else checked.delete(p.id);refreshOwn();void persist();};
   return field(playerLabel(p)+(restricted.has(p.id)?' · ограничение нагрузки':''),check);
  });
  ownArea.replaceChildren(p('Выберите фактический состав. Совпадения с внесёнными ограничениями исключены; отсутствие совпадений не является допуском.'),el('details',{},[el('summary',{text:'Заявка · '+eligible.length}),...rows]));
  ownPositions.replaceChildren(shortcuts,ownFields.node,field('Либеро нашей команды (не входит в стартовую шестёрку)',libero),field('Второй либеро (необязательно)',libero2),p('Поддерживается один либеро на площадке. Это упрощённый регламент: интервалы между заменами либеро и исключительные судейские решения контролирует тренер.'));
 }
 function parse(){
  awayPlayers=parseAway(awayInput.value);parsedText=awayInput.value;
  const byNumber=new Map(awayPlayers.map(x=>[String(x.number),x.id]));
  awayFields=six(awayPlayers,awayNumbers.map(n=>byNumber.get(n)),{side:'theirs',onChange:slots=>{
   awayNumbers=slots.map(id=>String(awayPlayers.find(p=>p.id===id)?.number??''));void persist();
  }});
  awayArea.replaceChildren(awayPlayers.length?awayFields.node:p('Соперник без состава: счёт и причины очков доступны, авторы и расстановка неизвестны.'));
 }
 function lastSide(){
  if(!toss.mode)return p('Начните жеребьёвку, когда обе команды готовы. Если она прошла без TeachApp, введите результат вручную.');
  if(toss.mode==='manual')return el('div',{class:'vp-stack'},[p('Укажите итог жеребьёвки'),pickField('Наша сторона',toss.ourSide),pickServe()]);
  const winner=toss.winner==='ours'?team.name:(opp.value.trim()||'Соперник');
  if(!toss.winner)return el('button',{type:'button',class:'btn primary vp-setup-toss-button',text:'Провести жеребьёвку','data-match-setup-draw':'',onclick:()=>void changeToss({type:'draw'})});
  return el('div',{class:'vp-stack'},[el('h3',{text:'Выбирает команда «'+winner+'»'}),p('Капитан выбирает первую подачу или сторону площадки. Второе решение принимает другой капитан.'),
   !toss.choice?el('div',{class:'vp-setup-toss-choices'},[btn('Первую подачу',()=>void changeToss({type:'choice',choice:'serve'}),'wide'),btn('Сторону площадки',()=>void changeToss({type:'choice',choice:'field'}),'wide')]):null,
   toss.choice==='serve'?pickField('Наша сторона площадки',toss.ourSide):null,
   toss.choice==='field'?pickField('Сторона команды «'+winner+'»',toss.winner==='theirs'?(toss.ourSide==='left'?'right':toss.ourSide==='right'?'left':null):toss.ourSide):null,
   toss.choice==='field'?pickServe():null]);
 }
 function pickField(label,current){
  const n=select([['','Выберите сторону'],['left','Слева'],['right','Справа']],current??'');
  n.onchange=()=>{if(n.value)void changeToss({type:'field',side:n.value});};return field(label,n);
 }
 function pickServe(){
  const n=select([['','Выберите команду'],['ours',team.name],['theirs',opp.value.trim()||'Соперник']],toss.firstServe??'');
  n.onchange=()=>{if(n.value)void changeToss({type:'serve',side:n.value});};return field('Первая подача',n);
 }
 const announce=el('input',{type:'checkbox'}), announceTime=input(stored?.announcement?.time||'','time'), announceStatus=el('p',{role:'status',class:'sub',hidden:true});
 const announcementCompetition=input(stored?.announcement?.competition||'','text',{maxlength:100});
 const competitionField=field('Публичное название турнира (необязательно)',announcementCompetition);
 competitionField.hidden=true;let competitionSupported=false,competitionPending=false;
 let announcementId=stored?.announcement?.id??null;
 announce.checked=stored?.announcement?.enabled===true;
 const currentAnnouncement=()=>announcementId?Portal.portalInfo(team.id).data.schedule.find(item=>item.id===announcementId):null;
 const updateAnnouncement=()=>{
  const existing=currentAnnouncement();
  // A queued or published item is managed in the existing public schedule,
  // so edits in the private draft cannot silently change its identity.
  if(!fixture){date.readOnly=opp.readOnly=announce.disabled=!!existing;announceTime.disabled=!!existing;}
  competitionField.hidden=!competitionSupported&&!existing?.competition;
  announcementCompetition.disabled=!!existing;
  if(existing){
   const info=Portal.portalInfo(team.id);
   announceStatus.hidden=false;
   announceStatus.textContent=(info.accessDenied||info.conflict?'Анонс не подтверждён: проверь настройки публикации.':info.running||info.dirty||info.data.pendingWrite?'Анонс ждёт подтверждения сайта.':'Анонс в расписании.')+(announcementCompetition.value.trim()&&!existing.competition?' Название турнира не входит в этот анонс.':'')+' Изменить время или снять анонс можно в настройках публичной страницы.';
  }
 };
 announce.onchange=()=>{
  if(announce.checked&&!announcementId)announcementId='setup_'+crypto.randomUUID().replaceAll('-','');
  void persist();
 };
 announceTime.onchange=()=>{if(announcementId)void persist();};
 announcementCompetition.onchange=()=>{if(announcementId)void persist();};
 const announcementFields=fixture?null:el('details',{class:'vp-match-more'},[el('summary',{text:'Анонс на зрительском сайте'}),field('Автоматически добавить в расписание при переходе дальше',announce),field('Время начала матча',announceTime),competitionField,p('На сайт уйдут соперник, дата, время и логотипы. Название турнира попадёт в анонс только из отдельного публичного поля. Нужна ранее включённая публикация.')]);
 async function refreshCompetition(){
  if(!announcementFields?.open||competitionPending||currentAnnouncement())return;
  competitionPending=true;
  try{competitionSupported=await Portal.checkScheduleCompetition(team.id);updateAnnouncement();}
  finally{competitionPending=false;}
 }
 announcementFields?.addEventListener('toggle',()=>void refreshCompetition());

 const draftStatus=el('p',{class:'sub vp-setup-status',role:'status',text:stored?'Черновик сохранён на устройстве':'Изменения сохраняются на устройстве'});
 const stageLabel=el('p',{class:'vp-setup-step',role:'status'}),heading=el('h2',{text:'Подготовка матча'}),tossArea=el('div',{class:'vp-stack'});
 const prepLabel=el('span',{role:'status','aria-live':'polite',text:'Подготовка'});
 const prepDetail=p('Проверка сайта выполняется отдельно от сохранения матча.');
 const lastConfirmed=p('');
 const updateLastConfirmed=()=>{
  const stamp=Portal.portalInfo(team.id).data.confirmedAt;
  const time=Number.isSafeInteger(stamp)&&stamp>0&&stamp<=8640000000000000?new Date(stamp):null;
  lastConfirmed.textContent=time?'Последнее подтверждение сайта: '+new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'}).format(time):'На этом устройстве ещё нет подтверждённой отправки.';
 };
 const retryReadiness=btn('Повторить проверку',()=>void monitor.refresh(),'wide');
 const publicationSettings=btn('Настройки публикации',async()=>{
  if(transitioning||starting)return;
  transitioning=true;
  try{
   if(!await persist()||!panel.isConnected||!panel.closest(ui.coachSurfaceSelector))return;
   openPublicPortal(team,()=>openDetailedSetup(team,players,back,refresh,preset,{matches,presets,fixture,onPreMatch}));
  }finally{transitioning=false;}
 },'wide');
 retryReadiness.hidden=publicationSettings.hidden=true;
 const prepDetails=el('details',{class:'vp-match-more'},[el('summary',{},[prepLabel]),prepDetail,lastConfirmed,retryReadiness,publicationSettings]);
 const controls=el('div',{class:'vp-setup-controls'}),panel=el('div',{class:'vp-stack vp-setup vp-setup-wizard'},[heading,stageLabel,draftStatus,prepDetails,announceStatus]);
 const labels={checking:'Проверяем связь',offline:'Нет подключения',disabled:'Локальный матч',ready:'Связь с сайтом есть',pending:'Синхронизация',active:'Требуется внимание',auth:'Требуется внимание',blocked:'Требуется внимание',mismatch:'Требуется внимание',error:'Требуется внимание',check:'Требуется внимание'};
 const monitor=Portal.setupReadinessMonitor({
  check:()=>Portal.checkLiveReadiness(team.id),
  visible:()=>panel.isConnected&&document.visibilityState!=='hidden'&&!document.body.classList.contains('privacy-covered'),
  online:()=>navigator.onLine!==false,
  render:result=>{
   prepDetails.dataset.setupNetwork=result.state;prepLabel.textContent=labels[result.state]||'Подготовка';
   prepDetail.textContent=result.text+' Проверка не меняет счёт и не блокирует начало матча.';
   retryReadiness.hidden=['checking','disabled'].includes(result.state);
   publicationSettings.hidden=!['disabled','auth','blocked','mismatch','pending','error'].includes(result.state);
   updateLastConfirmed();
  }
 });
 function startReadiness(){
  const controller=new window.AbortController(),opts={signal:controller.signal};
  const refreshNetwork=()=>{void monitor.refresh();void refreshCompetition();};
  let connected=Portal.portalInfo(team.id).connected;
  const unwatch=Portal.watchPortal(team.id,()=>{
   updateAnnouncement();updateLastConfirmed();
   const next=Portal.portalInfo(team.id).connected;
   if(next!==connected){connected=next;void refreshCompetition();}
  });
  const stop=()=>{monitor.stop();controller.abort();unwatch();};
  for(const event of ['online','offline','teachapp:account-changed','teachapp:privacy-visibility'])window.addEventListener(event,refreshNetwork,opts);
  document.addEventListener('visibilitychange',refreshNetwork,opts);
  window.addEventListener('pagehide',stop,opts);
  window.addEventListener('teachapp:sheet-content',()=>{if(!panel.isConnected||!panel.closest(ui.coachSurfaceSelector))stop();},opts);
  refreshNetwork();
 }
 let writing=Promise.resolve(),revision=stored?.revision??null,transitioning=false,starting=false;
 function setupFields(){
  return {step,values:Object.fromEntries(Object.entries(savedInputs).map(([k,n])=>[k,n.value])),checked:[...checked],lineup:ownFields.get(),libero:libero.value,libero2:libero2.value,awayRaw:awayInput.value,awayLineup:awayNumbers,colors:colors.get(),logos:colors.getLogos(),...(announcementId?{announcement:{id:announcementId,enabled:announce.checked,time:announceTime.value,...(announcementCompetition.value?{competition:announcementCompetition.value}:{})}}:{})};
 }
 function persist(tossAction){
  const fields=setupFields();
  draftStatus.textContent='Сохраняем подготовку…';
  const save=writing.catch(()=>{}).then(async()=>{
   const r=await writeMatchSetup(team.id,fixtureId,{expected:revision,fields,tossAction});
   revision=r.revision;toss=r.toss;draftStatus.textContent='Сохранено на устройстве';if(step===0&&!toss.winner&&!discard.isConnected)controls.append(discard);return true;
  });
  writing=save;
  return save.catch(e=>{draftStatus.textContent='Не сохранено · '+e.message;return false;});
 }
 function publicPhase(phase){
  if(typeof onPreMatch!=='function')return;
  try{Promise.resolve(onPreMatch({teamId:team.id,fixtureId:fixtureId??currentAnnouncement()?.id??null,opponent:opp.value.trim(),phase})).catch(()=>{});}catch{}
 }
 async function changeToss(action){
  if(transitioning||starting)return;
  transitioning=true;
  const wasReady=readyMatchSetup(toss),hadWinner=!!toss.winner,previousMode=toss.mode;
  try{
   if(!await persist(action))return;
   if(!wasReady&&readyMatchSetup(toss))publicPhase('ready');
   else if(action.type==='draw'&&!hadWinner&&toss.winner&&previousMode==='app')publicPhase('toss');
   drawStep();
  }finally{transitioning=false;}
 }
 function ensureRules(){
  if(!opp.value.trim())throw Error('Укажите соперника');
  if(!date.value)throw Error('Укажите дату матча');
  if(!V.validBoardColors(colors.get()))throw Error('Выберите два разных цвета команд');
  const r=currentRules();if(![target,decider,subLimit,timeoutLimit,switchAt].every(x=>x.value.trim()!=='')||!validMatchFormat(r)||!V.validMatchLimits(r.limits))throw Error('Проверьте формат и пользовательский регламент');return r;
 }
 function ensureOwn(){
  const line=ownFields.get();
  if(new Set(line).size!==6||line.some(id=>!eligible.some(p=>p.id===id))||line.includes(libero.value)||line.includes(libero2.value)||libero2.value&&(!libero.value||libero2.value===libero.value))throw Error('Проверьте шесть стартовых игроков и либеро');
  return line;
 }
 function ensureAway(){
  if(parsedText!==awayInput.value)parse();
  const line=awayPlayers.length?awayFields.get():[];
  if(awayPlayers.length&&(new Set(line).size!==6||line.some(id=>!awayPlayers.some(p=>p.id===id))))throw Error('Проверьте расстановку соперника');return line;
 }
 async function navigate(next){
  if(transitioning||starting)return;transitioning=true;
  const old=step;
  try{
   if(next>step){
    if(step===0)ensureRules();
    if(step===2&&parsedText!==awayInput.value)parse();
    if(step===3&&!readyMatchSetup(toss))return;
   }
   step=next;if(!await persist()){step=old;return;}
   if(old===0&&next===1&&!fixture&&announce.checked&&!currentAnnouncement()){
    const startAt=announcementTime(date.value,announceTime.value);
    const result=Portal.queueSetupAnnouncement(team.id,{id:announcementId,startAt,opponent:opp.value,logos:colors.getLogos(),competition:announcementCompetition.value},{consent:true,competitionConsent:true});
    const messages={queued:'Анонс сохранён для отправки.',existing:'Анонс уже находится в расписании.',invalid:'Анонс не создан: укажи действительные дату, время и название соперника. Матч остаётся локальным.',blocked:'Анонс не отправлен: проверь настройки публикации и права.',duplicate:'Похожая встреча уже есть. Подготовь её из расписания.',full:'В публичном расписании нет места.',storage:'Анонс не сохранён на устройстве.'};
    announceStatus.textContent=messages[result.state]||'Анонс не изменён.';
    announceStatus.hidden=false;
    updateAnnouncement();
   }
   drawStep();panel.closest('.sheet')?.scrollTo?.(0,0);
  }catch(e){toast(e.message);}finally{transitioning=false;}
 }
 const saved=btn('Начать матч',async()=>{
  if(transitioning||starting||step!==4||!readyMatchSetup(toss))return;
  starting=true;saved.disabled=true;
  try{
   const rules=ensureRules(),line=ensureOwn(),away=ensureAway();
   if(date.value>todayIso())throw Error('Матч запланирован на '+date.value+'. Начните его в день игры.');
   if(!await persist())return;
   await C.probeLiveStorage();
   if(!panel.isConnected)return;
   // Local launch should not wait on a long Firebase connection.

   const d=await C.startDetailedMatch({teamId:team.id,teamName:team.name,opponent:opp.value,date:date.value,competition:comp.value,venue:venue.value,
    roster:eligible.map(p=>p.id),ourPlayers:eligible,awayPlayers,awayLineup:away,lineup:line,libero:libero.value||null,libero2:libero2.value||null,...rules,firstServe:toss.firstServe,ourSide:toss.ourSide,liveTiming:true,scheme:scheme.value,boardColors:colors.get(),boardLogos:colors.getLogos(),setup:{fixtureId,revision}});
   try{Portal.syncPortalMatch(d,{start:true,preMatch:{opponent:d.opponent,...((fixtureId??currentAnnouncement()?.id)?{scheduledId:fixtureId??currentAnnouncement()?.id}:{})}});}catch(e){toast('Матч сохранён локально. Публикация: '+e.message);}
   openDetailedMatch(d,back,refresh);
  }catch(e){toast(e.message);}finally{starting=false;saved.disabled=false;}
 },'primary wide');
 saved.dataset.matchSetupStart='';
 const discard=btn('Удалить подготовку',async()=>{
  if(transitioning||starting||revision===null||toss.winner)return;
  if(currentAnnouncement())return toast('Сначала сними анонс в настройках публичной страницы.');
  if(!await ui.confirmDialog({title:'Удалить черновик подготовки?',text:'Введённые настройки и составы в этом матче будут удалены.',ok:'Удалить',danger:true}))return;
  transitioning=true;
  try{await writing;await clearMatchSetup(team.id,fixtureId,revision);await back();}catch(e){toast(e.message);}finally{transitioning=false;}
 },'wide');
 const ownPositions=el('div',{class:'vp-stack'}),lineupSummary=p('');
 const tossSummary=()=> 'Первая подача: '+(toss.firstServe==='ours'?team.name:opp.value.trim())+' · Наша сторона: '+(toss.ourSide==='left'?'слева':'справа');
 const pages=[
  el('section',{class:'vp-stack','data-match-setup-page':'rules'},[field('Соперник',opp),field('Дата',date),announcementFields,field('Турнир',comp),field('Место',venue),field('Формат',best),field('Очков в партии',target),field('Решающая партия',decider),p('Формат определяет число выигранных партий; разница для победы относится к очкам внутри партии.'),field('Тактическая схема',scheme),field('Правила замен',substitutions),field('Лимит замен на команду за партию',subLimit),field('Лимит тайм-аутов на команду за партию',timeoutLimit),ruleFields,el('details',{class:'vp-match-more'},[el('summary',{text:'Цвета табло'}),colors.node]),p('Парные замены: один запасной на стартового игрока, один возврат за партию.')]),
  el('section',{class:'vp-stack','data-match-setup-page':'ours'},[el('h3',{text:team.name}),ownArea]),
  el('section',{class:'vp-stack','data-match-setup-page':'theirs'},[el('h3',{text:'Состав соперника (необязательно)'}),p('Один игрок в строке: номер и имя. Если фамилии неизвестны, достаточно номера.'),reusableField,history.length?field('Состав из истории',opponentPick):null,history.length?btn('Загрузить состав соперника',loadOpponent,'wide'):null,awayInput,p('Игроков по зонам расставите после жеребьёвки.')]),
  el('section',{class:'vp-stack','data-match-setup-page':'toss'},[tossArea]),
  el('section',{class:'vp-stack','data-match-setup-page':'lineups'},[lineupSummary,el('h3',{text:'Наша стартовая расстановка'}),ownPositions,el('h3',{text:'Стартовая расстановка соперника'}),awayArea])
 ];
 panel.append(...pages,controls);
 function drawStep(){
  const label=['Регламент','Наша команда','Соперник','Жеребьёвка','Стартовые расстановки'][step],ready=readyMatchSetup(toss);
  panel.dataset.matchSetupStep=String(step+1);
  pages.forEach((p,i)=>{p.hidden=i!==step;});
  stageLabel.textContent='Шаг '+(step+1)+' из '+pages.length+' · '+label;
  tossArea.replaceChildren();
  if(step===3){
   if(ready)tossArea.append(el('h3',{text:'Жеребьёвка завершена'}),p(tossSummary()));
   else {
    if(!toss.mode)tossArea.append(el('div',{class:'vp-setup-toss-choices'},[btn('Жеребьёвка в TeachApp',()=>void changeToss({type:'mode',mode:'app'}),'primary wide'),btn('Указать итог вручную',()=>void changeToss({type:'mode',mode:'manual'}),'wide')]));
    tossArea.append(lastSide());
    if(toss.mode&&!toss.winner)tossArea.append(btn(toss.mode==='app'?'Указать итог вручную':'Жеребьёвка в TeachApp',()=>void changeToss({type:'mode',mode:toss.mode==='app'?'manual':'app'}),'wide'));
   }
  }
  if(step===4&&ready){
   const purpose=servePurpose();
   if(purpose!==filteredFor){
    purposePick.value=purpose;fillTemplates();
    if(preset?.id&&[...template.options].some(o=>o.value===preset.id))template.value=preset.id;
    filteredFor=purpose;
   }
   lineupSummary.textContent=tossSummary()+' · Мы '+(purpose==='serve'?'подаём':'на приёме')+(date.value>todayIso()?'. Начать матч можно в день игры.':'.');
  }
  saved.disabled=date.value>todayIso();
  controls.replaceChildren(...[
   step<3?btn('Далее',()=>void navigate(step+1),'primary wide'):ready?(step===3?btn('К расстановкам',()=>void navigate(4),'primary wide'):saved):null,
   step>0?btn('Назад',()=>void navigate(step-1),'wide'):null,
   btn(step===0?'Выйти из подготовки':'Выйти · оставить черновик',()=>{if(!starting)back();},'wide'),
   step===0&&!toss.winner&&revision!==null?discard:null
  ].filter(Boolean));
 }
 for(const n of Object.values(savedInputs))n.addEventListener('input',()=>{
  if(n===date&&date.value)refreshOwn();void persist();
 });
 for(const n of Object.values(savedInputs))n.addEventListener('change',()=>{
  if(n===date&&date.value)refreshOwn();void persist();
 });
 awayInput.addEventListener('input',()=>{void persist();});
 if(!stored&&fixture?.opponent){
  try{const reusable=await loadSavedOpponentRoster(team.id,fixture.opponent);if(reusable?.length)awayInput.value=rawOpponent(reusable);}catch{}
 }
 refreshOwn();
 try{parse();}catch{awayArea.replaceChildren(p('Проверьте список игроков на шаге «Соперник».'));}
 updateAnnouncement();drawStep();ui.openCoachWorkspace('matchSetup',panel,{fullHeight:true,onBack:back});startReadiness();if(!stored&&awayInput.value)void persist();
}

function court(d,lineups,serve,selected,choose,order=['ours','theirs']){
 function half(side,zones){
  const ids=lineups[side];
  return el('div',{class:'vp-half '+side},zones.map(z=>{
   const id=ids[z-1],player=roster(d,side).find(p=>p.id===id);
   const active=selected?.side===side&&selected?.id===id;
   return el('button',{type:'button',class:'vp-player'+(active?' selected':'')+(serve===side&&z===1?' serving':''),disabled:!player||!choose,onclick:()=>choose?.(side,id),'aria-label':sideName(d,side)+', зона '+z+', '+(player?playerLabel(player):'нет игрока')},
     [el('small',{text:'P'+z+(serve===side&&z===1?' • подача':'')}),el('strong',{text:player?.number??'—'}),el('span',{text:player?.name||'—'})]);
  }));
 }
 return el('div',{class:'vp-court'},[half(order[0],[1,6,5,2,3,4]),el('div',{class:'vp-net',text:'СЕТКА'}),half(order[1],[4,3,2,5,6,1])]);
}
// Player ids are recorded separately from court positions and landing zones.
const courtRows=[4,3,2,5,6,1];
function positionedPlayers(d,lineups,side){
 return (lineups[side]||[]).flatMap((id,i)=>{
  const player=roster(d,side).find(p=>p.id===id);
  return player?[{...player,zone:i+1}]:[];
 });
}
const positionLabel=player=>'P'+player.zone+' · '+playerLabel(player);
function positionPicker(d,side,players,{attribute,selected=null,choose,lineups,order}){
 const teamOnLeft=order[0]===side;
 const eligible=new Map(players.map(p=>[p.zone,p])),lineup=new Map(positionedPlayers(d,lineups,side).map(p=>[p.zone,p]));
 const half=el('div',{class:'vp-position-half '+side,'data-position-side':side},[
  el('strong',{class:'vp-position-team',text:sideName(d,side)}),
  el('div',{class:'vp-actions vp-author-grid vp-position-grid',role:'group','aria-label':'Расстановка: '+sideName(d,side)},V.courtDisplayZones(teamOnLeft?0:1).map(zone=>{
   const player=eligible.get(zone),occupied=lineup.get(zone);
   const detail=[el('small',{class:'vp-position-zone',text:'P'+zone}),el('strong',{text:occupied?.number==null?'—':'№'+occupied.number}),el('span',{text:occupied?.name||'—'})];
   const label='Зона '+zone+', '+(occupied?playerLabel(occupied):'нет игрока');
   if(!player)return el('div',{class:'vp-position-slot is-unavailable','data-position-zone':zone,'aria-label':label+(occupied?', недоступно':'')},detail);
   return el('button',{type:'button',class:'btn vp-position-slot'+(selected===player.id?' primary':''),[attribute]:player.id,'data-position-zone':zone,'aria-label':label,'aria-pressed':selected===null&&attribute==='data-player'?null:String(selected===player.id),onclick:()=>choose(player)},detail);
  }))
 ]);
 const net=el('div',{class:'vp-position-net','aria-hidden':'true',text:'Сетка'});
 return el('div',{class:'vp-position-picker','data-net-edge':teamOnLeft?'right':'left'},teamOnLeft?[half,net]:[net,half]);
}
function shown(d,s){return {ours:V.visibleCourtLineup(s,'ours'),theirs:V.visibleCourtLineup(s,'theirs')};}
// A local, read-only scoreboard in a separate same-device window. No network or player data.
export function renderSpectatorBoard(doc,snapshot,connected=true){
 const make=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=String(text);return n;};
 if(!doc.head.querySelector('#teachapp-score-style')){
  const style=make('style');style.id='teachapp-score-style';style.textContent='*{box-sizing:border-box}body{margin:0;background:#111827;color:white;font:600 clamp(14px,2vw,24px)/1.3 system-ui,sans-serif;min-height:100vh;display:grid;place-items:center;padding:3vw}main{width:100%;max-width:1600px;text-align:center}header{display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:2vw}.boards{display:grid;grid-template-columns:1fr 1fr;gap:2vw}.side{border-radius:24px;padding:3vw 2vw;min-width:0;display:grid;gap:1vw}.team{font-size:clamp(20px,4vw,60px);overflow-wrap:anywhere}.score{font-size:clamp(68px,15vw,230px);line-height:1;font-variant-numeric:tabular-nums}.sets{font-size:clamp(18px,3vw,40px)}footer{padding:2vw;color:#cbd5e1}.set-list{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin-top:2vw}.set-list span{background:#253248;padding:8px 14px;border-radius:10px}button{font:inherit;color:white;background:#374151;border:0;border-radius:10px;padding:10px 14px}.obs-toolbar{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-bottom:12px}.obs-compact body{place-items:start center;background:#111827;padding:8px}.obs-compact main{max-width:1050px}.obs-compact header{margin-bottom:5px;font-size:14px}.obs-compact .boards{gap:6px}.obs-compact .side{padding:8px;border-radius:8px;grid-template-columns:1fr auto;align-items:center;gap:8px}.obs-compact .team{font-size:clamp(16px,3vw,32px)}.obs-compact .score{font-size:clamp(36px,7vw,84px)}.obs-compact .sets{font-size:16px}.obs-compact .emblem{display:none}.obs-compact footer,.obs-compact .set-list{display:none}';
  doc.head.append(style);doc.title='TeachApp · Табло';const meta=make('meta');meta.name='viewport';meta.content='width=device-width,initial-scale=1';doc.head.append(meta);
 }
 const status=snapshot.status==='finished'?'МАТЧ ЗАВЕРШЁН · итоговый счёт':connected?(snapshot.status==='break'?'ПЕРЕРЫВ':'● LIVE'):'НЕТ СВЯЗИ С ТРЕНЕРОМ · последний счёт';
 const main=make('main'),head=make('header');head.append(make('span','',status),make('span','','Партия '+snapshot.set));
 const full=make('button','','На весь экран');full.type='button';full.onclick=()=>{try{const p=doc.documentElement.requestFullscreen?.();p?.catch?.(()=>{});}catch{}};head.append(full);const compact=make('button','','Компактное табло');compact.type='button';compact.setAttribute('aria-pressed',String(doc.documentElement.classList.contains('obs-compact')));compact.onclick=()=>{const on=doc.documentElement.classList.toggle('obs-compact');compact.textContent=on?'Полное табло':'Компактное табло';compact.setAttribute('aria-pressed',String(on));};if(doc.documentElement.classList.contains('obs-compact'))compact.textContent='Полное табло';head.append(compact);main.append(head);
 const boards=make('div','boards');
 for(const side of snapshot.order||sides){const n=make('div','side'),c=V.boardPalette[snapshot.colors[side]];n.style.background=c.end;if(snapshot.logos?.[side]){const img=make('img','emblem');img.src=snapshot.logos[side];img.alt='Эмблема';img.style.cssText='width:clamp(36px,7vw,100px);height:clamp(36px,7vw,100px);object-fit:contain;margin:auto';n.append(img);}n.append(make('div','team',side==='ours'?snapshot.teamName:snapshot.opponent),make('strong','score',snapshot.score[side]),make('span','sets','Партии: '+snapshot.setsWon[side]),make('span','',snapshot.status==='live'?(snapshot.serve===side?'● Подача':'Приём'):' '));boards.append(n);}
 main.append(boards);const sets=make('div','set-list');snapshot.sets.forEach((s,i)=>sets.append(make('span','',(i+1)+' · '+s.ours+' : '+s.theirs)));main.append(sets,make('footer','','TeachApp · Зрительское табло'));doc.body.replaceChildren(main);
}

export function openRehearsal(){
 if(!canOpenRehearsal()){toast('Тестовый матч доступен в защищённом приложении или на закрытом стенде');return;}
 try{
  const store=rehearsalStore(),draft=store.read();
  const body=el('div',{class:'vp-stack'},[el('h2',{text:'Тестовый LIVE-матч'}),p('ТЕСТ · Только на этом устройстве. Вымышленные команды: по 10 игроков, готовые шестёрки, запасные и два наших либеро. Реальные команды, история и синхронизация не изменяются. Внутри матча можно открыть тестовое зрительское табло на этом устройстве. Сетевой тест доступен только на закрытом стенде.')]);
  let busy=false;
  const run=async fn=>{if(busy)return;busy=true;try{await fn();}catch(e){toast(e.message);}finally{busy=false;}};
  const enter=d=>openDetailedMatch(d,openRehearsal,()=>{},store);
  if(draft){
   const state=V.replayDetailed(draft);
   body.append(p((state.finished?'Тест завершён':'Тестовый черновик')+' · '+state.score.ours+':'+state.score.theirs+' · событий '+draft.events.length),
    btn('Продолжить / открыть тест',()=>enter(draft),'primary wide'),
    btn('Удалить тест и начать заново',()=>run(async()=>{if(!await ui.confirmDialog({title:'Удалить тест?',text:'Удалится только тренировочный матч.',ok:'Удалить',danger:true}))return;if(networkTestEnabled(draft.id))await Portal.syncRehearsalPublication(draft,{clear:true});Portal.setRehearsalPublicEnabled(draft.id,false);await store.discard(draft.id,draft.revision);openRehearsal();}),'wide'));
  }else{
   const first=select([['ours','Наши'],['theirs','Соперник']],'ours'),side=select([['left','Слева'],['right','Справа']],'left'),margin=select([[1,'1 очко'],[2,'2 очка'],[3,'3 очка']],2),format=select([[1,'Одна партия'],[3,'До двух побед'],[5,'До трёх побед']],3);
   const options=short=>({short,liveTiming:true,firstServe:first.value,ourSide:side.value,winBy:Number(margin.value),bestOf:Number(format.value)});
   body.append(field('Первая подача',first),field('Наша команда на площадке',side),field('Разница для победы',margin),field('Формат теста',format),btn('Начать тест · до 25 очков',()=>run(async()=>enter(await store.start(options(false)))),'primary wide'),
    btn('Быстрый тест · до 5 очков',()=>run(async()=>enter(await store.start(options(true)))),'wide'));
  }
  body.append(btn('Закрыть',ui.closeSheet,'wide'));openSheet(body);
 }catch(e){toast(e.message);}
}
export function matchResultHero(d,s,{saved=false,rehearsal=false}={}){
 const wins=[s.sets.filter(set=>set.ours>set.theirs).length,s.sets.filter(set=>set.theirs>set.ours).length];
 const winner=wins[0]===wins[1]?null:wins[0]>wins[1]?'ours':'theirs';
 const points=sides.map(side=>s.sets.reduce((sum,set)=>sum+set[side],0));
 const recorded=s.timeline.filter(event=>event.type==='rally').length;
 const resultPalette=d.boardColors||V.defaultBoardColors;
 return el('header',{class:'cs-match-finish cs-result-hero', 'aria-label':'Спортивный итог',style:'--result-edge:'+V.boardPalette[resultPalette[winner||'ours']].start},[
  el('div',{class:'cs-result-kicker'},[el('span',{text:rehearsal?'ТЕСТ · МАТЧ ЗАВЕРШЁН':'МАТЧ ЗАВЕРШЁН'}),
    el('span',{class:'cs-result-badge',text:saved?(rehearsal?'Тестовый результат':'Сохранён'):'Черновик'})]),
  el('h2',{text:winner?sideName(d,winner)+' · победитель':'Итог матча'}),
  el('div',{class:'cs-result-score'},[
   el('div',{class:'cs-result-team','data-winner':String(winner==='ours')},[scoreEmblem(d,'ours'),el('b',{text:sideName(d,'ours')})]),
   el('strong',{text:wins.join(' : '),'aria-label':'По партиям '+wins.join(' : ')}),
   el('div',{class:'cs-result-team','data-winner':String(winner==='theirs')},[scoreEmblem(d,'theirs'),el('b',{text:sideName(d,'theirs')})])]),
  el('ol',{class:'cs-final-set-scores','aria-label':'Результаты партий'},s.sets.map((set,i)=>el('li',{},[
   el('small',{text:'Сет '+(i+1)}),el('b',{text:score(set)})]))),
  el('dl',{class:'cs-result-keyfacts'},[
   el('div',{},[el('dt',{text:'Очки за матч'}),el('dd',{text:points.join(' : ')})]),
   el('div',{},[el('dt',{text:'Розыгрыши в протоколе'}),el('dd',{text:String(recorded)})])
  ]),
  d.competition?el('p',{class:'cs-result-context',text:d.competition+' · '+d.date}):null
 ]);
}
function matchMvpReview(d,s,draft,onConfirm){
 const options=V.matchMvpOptions(d,s),controls=[];
 const wrap=el('section',{class:'card-block vp-stack vp-mvp-review','aria-label':'Подтверждение MVP'},[
  el('div',{class:'cs-result-section-head'},[el('h3',{text:'MVP обеих команд'}),
   p('Предложения основаны на личных очках в протоколе, без ассистов и очков на ошибках соперника.')])]);
 const choices=el('div',{class:'cs-mvp-selection-grid'});wrap.append(choices);
 const save=btn('Подтвердить MVP и сохранить матч',async()=>{
  if(controls.some(c=>!c.valid()))return;
  const selection=Object.fromEntries(controls.map(c=>[c.side,c.read()]));
  save.disabled=true;
  try{await onConfirm(selection);}finally{sync();}
 },'primary wide');
 const sync=()=>{save.disabled=controls.some(c=>!c.valid());};
 for(const side of sides){
  const {players,tied,suggested}=options[side],manual=side==='theirs'&&!d.awayPlayers.length;
  const remembered=draft[side]??(suggested?'p:'+suggested:manual?'number':'');
  const choice=select([['','Выберите игрока'],...players.map(x=>['p:'+x.id,playerLabel(x)+' · '+x.points+' очк.'+(x.id===suggested?' (предложение TeachApp)':'')]),
   ...(manual?[['number','Указать номер игрока']]:[]),['none','Не выбирать MVP']],remembered);
  choice.setAttribute('aria-label','MVP · '+(side==='ours'?'наша команда':'соперник'));
  const number=input(draft.number??'','text',{'aria-label':'Номер MVP соперника',inputmode:'numeric',maxlength:2,placeholder:'0–99',pattern:'[0-9]{1,2}'});
  const numberRow=field('Номер игрока соперника',number);
  const numberOK=()=>/^[0-9]{1,2}$/.test(number.value.trim());
  const preview=el('div',{class:'cs-mvp-player-card','aria-live':'polite'});
  const describeSelection=()=>{
   const candidate=choice.value.startsWith('p:')?players.find(p=>p.id===choice.value.slice(2)):null;
   const jersey=choice.value==='number'&&numberOK()?Number(number.value):candidate?.number;
   const caption=candidate?playerLabel(candidate):choice.value==='none'?'MVP не выбран':choice.value==='number'?'Игрок соперника':'Выбери игрока';
   preview.replaceChildren(el('strong',{class:'cs-mvp-jersey',text:jersey==null?'—':'№'+jersey}),el('div',{},[
    el('b',{text:caption}),candidate?el('small',{text:'Личных очков в протоколе: '+candidate.points}):null]));
  };
  const changed=()=>{draft[side]=choice.value;numberRow.hidden=choice.value!=='number';number.disabled=numberRow.hidden;describeSelection();sync();};
  choice.onchange=changed;number.oninput=()=>{draft.number=number.value;describeSelection();sync();};
  controls.push({side,valid:()=>Boolean(choice.value)&&(choice.value!=='number'||numberOK()),
   read:()=>choice.value==='none'?null:choice.value==='number'?{number:Number(number.value.trim())}:{playerId:choice.value.slice(2)}});
  choices.append(el('section',{class:'cs-mvp-selection','data-side':side},[teamEmblem(d,side),preview,field(sideName(d,side),choice),numberRow,
   manual?p('Состав соперника не был указан. Можно выбрать MVP по номеру вручную, без личной статистики.'):
   tied?p('Лидеры набрали поровну. Выбери MVP вручную.'):
   !suggested?p('Личных очков в протоколе нет. Выбери игрока вручную или пропусти выбор.'):null]));
  changed();
 }
 wrap.append(el('div',{class:'cs-result-save'},[el('h3',{text:'Сохранение'}),p('Подтверди MVP либо выбери «Не выбирать MVP». Итог будет сохранён отдельно от публикации.'),save]));
 return wrap;
}

const liveReviewSeenByMatch=new Map();
export function openDetailedMatch(initial,back,refresh,rehearsal=null){
 if(initial.teamId==='test-rehearsal'&&!rehearsal)throw Error('Откройте матч в тестовом режиме');
 const seenLiveReviews=liveReviewSeenByMatch.get(initial.id)||new Set();
 let reviewThreshold=4,reviewSettingsOpen=false;
 const reviewKey='teachapp:coach-live:teach-ai-cadence:v1';
 try{const saved=localStorage.getItem(reviewKey);if(['0','4','6','8'].includes(saved))reviewThreshold=Number(saved);}catch{}
 liveReviewSeenByMatch.delete(initial.id);liveReviewSeenByMatch.set(initial.id,seenLiveReviews);
 if(liveReviewSeenByMatch.size>24)liveReviewSeenByMatch.delete(liveReviewSeenByMatch.keys().next().value);
 let d=initial,busy=false,selected=null,pointDraft=null,section='match',nextDraft=null,quick=false,captureMode='standard',swapped=false,scoutOpen=false,scoutSide='theirs',scoutKind='all',scoutSet=0,scoutEntry=false,historySet=0,historyEdit=null,historyLimit=80,historyType='all',historyQuery='',benchOpen=false,detailOpen=false,observationOpen=false;
 const body=el('div',{class:'vp-stack vp-live vp-live-studio coach-live-console'});
 const scrollToCourtTop=()=>{
  const surface=body.closest(ui.coachSurfaceSelector);
  if(surface?.classList.contains('sheet'))surface.scrollTop=0;
  else if(surface)document.scrollingElement?.scrollTo?.(0,0);
 };
 let scoreObserver=null;
 const updateWorkspaceScore=state=>{
  const bar=body.closest('.cs-workspace-match')?.querySelector('.cs-workspace-bar');
  if(!bar)return;
  let compact=bar.querySelector('.cs-live-compact-score');
  if(!compact){
   compact=el('span',{class:'cs-live-compact-score','aria-hidden':'true'});
   bar.querySelector('.cs-workspace-focus')?.before(compact);
  }
  const picked=V.courtOrder(d,state);
  const order=swapped?[...picked].reverse():picked;
  const left=order[0],right=order[1];
  const compactName=side=>{const full=sideName(d,side),short=rehearsal?full.replace(/^ТЕСТ · /,''):full.length>12?(side==='ours'?'Наши':'Гости'):full;return el('span',{text:short,title:full});};
  compact.replaceChildren(compactName(left),
   el('strong',{text:state.score[left]+' : '+state.score[right]}),compactName(right));
  scoreObserver?.disconnect();
  const score=body.querySelector('.cs-live-scorecard')??body.querySelector('.vp-scoreboard');
  if(score&&typeof IntersectionObserver==='function'){
   scoreObserver=new IntersectionObserver(([entry])=>compact.classList.toggle('cs-score-is-away',!entry.isIntersecting&&entry.boundingClientRect.top<=64),{rootMargin:'-56px 0px 0px'});
   scoreObserver.observe(score);
  }else compact.classList.add('cs-score-is-away');
 };
 const keyboardKey='teachapp:coach-live:keyboard:v1';
 let keyboard=readLiveShortcuts(null),keyboardOpen=false,openKeyboardHistory=null;
 try{keyboard=readLiveShortcuts(localStorage.getItem(keyboardKey));}catch{}
 const saveKeyboard=cfg=>{keyboard=cfg;try{localStorage.setItem(keyboardKey,JSON.stringify(cfg));}catch{}};
 const onLiveKey=e=>{
  const sheet=body.closest(ui.coachSurfaceSelector);
  const modal=document.querySelector('.dialog-backdrop.show,.vp-timeout-screen,dialog[open]')||(ui.coachWorkspaceId()==='live'&&ui.isSheetOpen());
  const command=liveShortcutAction(e,keyboard,{order:[...body.querySelectorAll('.vp-score-number[data-score-side]')].map(n=>n.dataset.scoreSide),
   blocked:!sheet||busy||stopped||blocked||body.inert||Boolean(modal)||document.hidden||document.body.classList.contains('privacy-covered')||
    !['match','events'].includes(section)||pointDraft||selected||benchOpen||scoutOpen||courtFix||section==='events'&&historyEdit!==null});
  if(!command)return;
  if(command.action==='history'&&openKeyboardHistory){e.preventDefault();openKeyboardHistory();return;}
  if(section!=='match')return;
  const selector=command.action==='point'?'[data-live-score-key="'+command.side+'"]':command.action==='timeout'?'[data-timeout-side=ours]':'[data-live-undo-key]';
  const button=[...body.querySelectorAll(selector)].find(b=>!b.disabled&&b.getClientRects().length);
  if(button){e.preventDefault();button.click();}
 };

 let judgeMode=false,judgeToolsOpen=false,normalInfoOpen=false,breakLineupOpen=false,showReasonShortcuts=true,courtFix=null,courtLayer='lineup';
 let judgeExtra=null,rehearsalControls=null;
 const shortcutPref='teachapp:coach-live:reason-shortcuts';
 try{showReasonShortcuts=localStorage.getItem(shortcutPref)!=='hidden';}catch{}
 let mvpDraft={revision:null};
 const wake=matchWakeLock();let timeoutView=null,observer=null,spectator=null,clockState=null,marker=null,renderEpoch=0,lastQuickAt=-Infinity,blocked=false,timeoutAutoFailed=false,matchTemplates=rehearsal?[{id:'test-serve',name:'Тест · на подачу',purpose:'serve',lineup:[...d.lineup]},{id:'test-receive',name:'Тест · на приём',purpose:'receive',lineup:[...d.lineup.slice(1),d.lineup[0]]}]:[];
 const tickClock=()=>{if(!clockState||!body.isConnected)return;updateBroadcast();const remaining=V.timeoutRemaining(clockState);updateTimeoutView(remaining);if(remaining===0&&!busy&&!blocked&&!stopped&&!timeoutAutoFailed&&document.visibilityState!=='hidden'){timeoutAutoFailed=true;void perform({type:'timeoutEnd'},()=>{timeoutAutoFailed=false;});}const clocks=body.querySelectorAll('[data-court-time]');if(!clocks.length)return;const t=V.courtTime(clockState,Date.now());for(const n of clocks){const id=n.dataset.courtTime,side=n.dataset.courtSide||'ours',set=n.dataset.courtSet?t.sets[Number(n.dataset.courtSet)-1]:null;n.textContent=courtTimeLabel(set?(set.started?(id?set.players[side][id]||0:set.elapsedMs):null):id?(t.measured?t.players[side][id]||0:null):(t.measured?t.elapsedMs:null));}};
 const clockTicker=window.setInterval(tickClock,1000);
 let testEnabled=!!rehearsal&&networkTestEnabled(d.id),testStatus=testEnabled?'Подключаем тестовый эфир…':'Тестовый матч · без публикации',testNext=null,testRunning=false,testQueue=Promise.resolve();
 const testUpdate=()=>{if(!stopped)updateBroadcast();};
 function queueTest(){
  if(!testEnabled)return false;if(!networkTestEnabled(d.id)){testEnabled=false;testStatus='Тест снят с сайта';testUpdate();return false;}testNext=rehearsal.read()||d;
  if(testRunning)return true;
  testRunning=true;testQueue=(async()=>{
   try{while(testEnabled&&testNext){const snapshot=testNext;testNext=null;testStatus='ТЕСТ · отправка счёта';testUpdate();
    try{await Portal.syncRehearsalPublication(snapshot);testStatus='ТЕСТ · счёт подтверждён сервером';}
    catch(e){testStatus='ТЕСТ · '+e.message;}
   }}finally{testRunning=false;testUpdate();}
  })();return true;
 }
 async function clearTest(){
  testEnabled=false;testNext=null;await testQueue;
  if(!networkRehearsal()){Portal.setRehearsalPublicEnabled(d.id,false);return;}
  if(!networkTestEnabled(d.id))return;
  try{await Portal.syncRehearsalPublication(d,{clear:true});Portal.setRehearsalPublicEnabled(d.id,false);testStatus='Тест снят с сайта';}
  catch(e){testStatus='ТЕСТ · не удалось снять: '+e.message;throw e;}finally{testUpdate();}
 }
 const publish=(options={})=>{if(rehearsal)return options.discard?false:queueTest();try{return Portal.syncPortalMatch(d,options);}catch(e){toast('Публикация: '+e.message);return false;}};
 let viewing=null,audienceNext=0,audienceBusy=false;
 async function refreshAudience(force=false){
  if(rehearsal||stopped||!body.isConnected||document.visibilityState==='hidden'||audienceBusy||(!force&&Date.now()<audienceNext))return;
  const info=Portal.portalInfo(d.teamId),status=Portal.livePublicationStatus(info,d.id);
  if(status.state!=='confirmed'||needsVerification){viewing=null;updateAudience();return;}
  const client=coachAudience(info.data),id=audienceMatchId(d);
  if(!client||!id)return;
  audienceBusy=true;audienceNext=Date.now()+20000;
  try{const row=await client.get(id);viewing=row&&['live','break'].includes(row.phase)?row:null;}
  catch{viewing=null;}
  finally{audienceBusy=false;if(!stopped)updateAudience();}
 }
 function updateAudience(){
  const n=body.querySelector('[data-live-audience]');if(!n)return;
  const info=Portal.portalInfo(d.teamId),enabled=Portal.livePublicationStatus(info,d.id).state==='confirmed'&&!needsVerification&&Boolean(coachAudience(info.data));
  n.hidden=!enabled;
  const label=viewing?'Зрителей сейчас: '+viewing.online+' · пик: '+viewing.peak:'Зрители: нет подтверждённых данных';
  if(n.textContent!==label)n.textContent=label;
 }
 const heartbeat=window.setInterval(()=>{if(rehearsal){if(!stopped&&!busy&&document.visibilityState!=='hidden')queueTest();}else{void reconnect();void refreshAudience();}},15000);
 let needsVerification=!rehearsal,ackBefore=null;
 const confirmationMarker=data=>JSON.stringify([data.confirmedEtag,data.confirmedAt]);
 if(!rehearsal)ackBefore=confirmationMarker(Portal.portalInfo(d.teamId).data);
 const requireVerification=()=>{if(!rehearsal){needsVerification=true;ackBefore=confirmationMarker(Portal.portalInfo(d.teamId).data);}};
 const updateBroadcast=()=>{
  const n=body.querySelector('[data-live-network]');if(!n)return;
  const info=rehearsal?null:Portal.portalInfo(d.teamId),offline=navigator.onLine===false;
  const live=rehearsal?{state:testEnabled?(testStatus.includes('подтверждён сервером')?'confirmed':'pending'):networkTestEnabled(d.id)?'pending':'local',text:testStatus}:Portal.livePublicationStatus(info,d.id);
  if(!offline&&info&&live.state==='confirmed'&&confirmationMarker(info.data)!==ackBefore)needsVerification=false;
  const unconfirmed=(offline||needsVerification)&&live.state==='confirmed';
  const statusText=(offline?'Нет сети · ':'')+(unconfirmed?'сверяем эфир с сайтом · счёт сохранён на устройстве':live.text);
  const publicationState=unconfirmed?'pending':live.state;
  if(n.textContent!==statusText)n.textContent=statusText;
  if(n.dataset.publicationState!==publicationState)n.dataset.publicationState=publicationState;
  const strip=n.closest('.vp-live-status-strip');
  const warning=String(offline||['auth','blocked','paused','conflict','retry','error'].includes(live.state)||live.state==='pending'&&!rehearsal&&!saving);
  if(strip&&strip.dataset.networkWarning!==warning)strip.dataset.networkWarning=warning;
  const meta=strip?.closest('.cs-live-meta');
  const disclosure=meta?.querySelector('.cs-live-information');
  if(disclosure){
   const urgent=warning==='true'||strip.dataset.saveWarning==='true';
   if(urgent&&strip.parentElement===disclosure)meta.insertBefore(strip,disclosure);
   else if(!urgent&&strip.parentElement===meta)disclosure.append(strip);
  }
  if(!rehearsal)updateAudience();
  const signIn=body.querySelector('[data-live-signin]'),hideSignIn=offline||live.state!=='auth';
  if(signIn&&signIn.hidden!==hideSignIn)signIn.hidden=hideSignIn;
  const copy=body.querySelector('[data-live-record-copy]');
  if(copy){
   const record=[body.querySelector('[data-live-save-status]')?.textContent,statusText].filter(Boolean).join(' · ');
   if(copy.textContent!==record)copy.textContent=record;
  }
  const label=body.querySelector('.match-live-label');
  if(label&&clockState&&!clockState.finished&&!clockState.setEnded){
   const headline=rehearsal?'ТЕСТ · МАТЧ':!unconfirmed&&live.state==='confirmed'?'● LIVE':'МАТЧ';
   if(label.textContent!==headline)label.textContent=headline;
   if(label.dataset.publicationState!==publicationState)label.dataset.publicationState=publicationState;
   if(label.getAttribute('aria-label')!==statusText)label.setAttribute('aria-label',statusText);
  }
 };
 const unwatch=rehearsal?()=>{}:Portal.watchPortal(d.teamId,()=>{updateBroadcast();for(const n of body.querySelectorAll('.vp-portal-live-status'))n.textContent=Portal.portalInfo(d.teamId).status;});
 let saving=false,saveFailure='',savedScreenFailure=false;
 const updateSaveStatus=()=>{
  const n=body.querySelector('[data-live-save-status]');if(n)n.textContent=saving?'Сохранение события…':saveFailure?(savedScreenFailure?'Ввод остановлен: ':blocked?'Запись не подтверждена; ввод остановлен: ':'Действие отклонено: ')+saveFailure:'Сохранено на устройстве · событий '+d.events.length+' · рев. '+d.revision;
  const recovery=body.querySelector('[data-live-recovery]');if(recovery)recovery.hidden=!saveFailure;
  const strip=n?.closest('.vp-live-status-strip');if(strip)strip.dataset.saveWarning=String(Boolean(saveFailure));
  if(blocked)for(const b of body.querySelectorAll('.vp-points button,.vp-timeout-button,.vp-author-grid button'))b.disabled=true;
  updateTimeoutView();updateBroadcast();
 };
 const refreshNetwork=()=>updateSaveStatus();
 let reconnecting=false,followUpReconnect=false,nextReconnect=0,reconnectFailures=0;
 const reconnect=async(force=false)=>{
  const permitted=()=>!stopped&&!blocked&&!busy&&body.isConnected&&document.visibilityState!=='hidden'&&!document.body.classList.contains('privacy-covered');
  if(rehearsal||!permitted()||navigator.onLine===false||!force&&Date.now()<nextReconnect)return;
  if(force)requireVerification();
  if(reconnecting){followUpReconnect ||= force;return;}
  reconnecting=true;updateBroadcast();const current=d;
  try{
   const result=await Portal.recoverLivePublication(current,{permitted:()=>permitted()&&d.revision===current.revision,readCurrent,verify:needsVerification});
   if(['confirmed','queued'].includes(result.state))needsVerification=false;
   if(['auth','retry','pending','interrupted'].includes(result.state))reconnectFailures=Math.min(3,reconnectFailures+1);else reconnectFailures=0;
   nextReconnect=Date.now()+15000*2**reconnectFailures;
  }catch{reconnectFailures=Math.min(3,reconnectFailures+1);nextReconnect=Date.now()+15000*2**reconnectFailures;}
  finally{reconnecting=false;if(!stopped){updateBroadcast();void refreshAudience();if(followUpReconnect){followUpReconnect=false;queueMicrotask(()=>void reconnect(true));}}}
 };
 const offline=()=>{requireVerification();refreshNetwork();};
 const online=()=>{refreshNetwork();if(rehearsal)queueTest();else void reconnect(true);};
 const accountChanged=()=>{if(!rehearsal&&Portal.portalInfo(d.teamId).data.accountLinked)void reconnect(true);};
 const visibility=()=>{if(document.visibilityState==='visible'){if(rehearsal)queueTest();else void reconnect(true);}};
 window.addEventListener('online',online);window.addEventListener('offline',offline);window.addEventListener('teachapp:account-changed',accountChanged);window.addEventListener('teachapp:privacy-visibility',visibility);document.addEventListener('visibilitychange',visibility);
 const liberoChange=async event=>{if(busy||blocked||stopped)return;const revision=d.revision,s=V.replayDetailed(d);if(V.liberoIntervalPending(d,s)){const reason=await ui.promptDialog({title:'Судейское исключение?',text:'Между записанными сменами либеро ещё не было розыгрыша. Только по фактическому решению судьи укажите причину (до 200 символов).',ok:'Записать исключение'});if(!reason)return;event={...event,exception:reason.trim()};}if(busy||blocked||stopped||d.revision!==revision)return;await perform(event,()=>{selected=null;benchOpen=false;});};
 const spectatorUpdate=(s,connected=true)=>{try{if(spectator&&!spectator.closed)renderSpectatorBoard(spectator.document,V.spectatorSnapshot(d,s),connected);else spectator=null;}catch{spectator=null;}};
 const spectatorOpen=()=>{try{if(!spectator||spectator.closed)spectator=window.open('','teachapp-score-'+d.id,'popup,width=1000,height=600');if(!spectator)return toast('Разрешите открытие отдельного окна');spectatorUpdate(V.replayDetailed(d));spectator?.focus?.();}catch{toast('Отдельное окно недоступно');}};
 let stopped=false;
 if(!rehearsal){queueMicrotask(()=>void reconnect(true));}else if(testEnabled)queueMicrotask(()=>{if(!stopped)queueTest();});
 const stop=(preserve=false)=>{if(stopped)return;stopped=true;closeTimeoutView(false);if(!preserve)clearLiveResume(marker);window.clearInterval(heartbeat);window.clearInterval(clockTicker);unwatch();if(spectator&&!spectator.closed)spectatorUpdate(V.replayDetailed(d),false);spectator=null;wake.stop();scoreObserver?.disconnect();observer?.disconnect();window.removeEventListener('keydown',onLiveKey);window.removeEventListener('pagehide',pagehide);window.removeEventListener('online',online);window.removeEventListener('offline',offline);window.removeEventListener('teachapp:account-changed',accountChanged);window.removeEventListener('teachapp:privacy-visibility',visibility);document.removeEventListener('visibilitychange',visibility);};
 const pagehide=()=>stop(true);window.addEventListener('pagehide',pagehide);
 const readCurrent=async()=>rehearsal?rehearsal.read():C.readLiveMatch(d.id);
 const recover=async()=>{if(busy||stopped)return;busy=true;try{const current=await readCurrent();if(!current||current.id!==d.id){stop();ui.closeCoachWorkspace({restore:false});await back();toast('Черновик отсутствует: возможно, матч уже завершён на другом экране.');return;}V.replayDetailed(current);d=current;blocked=false;timeoutAutoFailed=false;saveFailure='';savedScreenFailure=false;pointDraft=null;selected=null;nextDraft=null;historyEdit=null;benchOpen=false;courtFix=null;section='match';requireVerification();draw();queueMicrotask(()=>void reconnect(true));toast('Восстановлена сохранённая ревизия '+d.revision);}catch(e){blocked=true;saveFailure=e.message||'Не удалось прочитать черновик';updateSaveStatus();toast(saveFailure);}finally{busy=false;}};
 const perform=async(event,after)=>{
  if(busy||stopped||blocked)return;busy=true;saving=true;saveFailure='';savedScreenFailure=false;updateSaveStatus();
  const buttons=[...body.querySelectorAll('button')].filter(x=>!x.disabled);buttons.forEach(x=>x.disabled=true);
  try{
   let next;try{next=await (rehearsal?rehearsal.change(d.id,d.revision,event):C.changeLiveMatch(d.id,d.revision,event));}
   catch(e){saveFailure=e.message||'Неизвестная ошибка';try{const current=await readCurrent();blocked=!current||current.id!==d.id||current.revision!==d.revision;}catch{blocked=true;}if(blocked){pointDraft=null;selected=null;scoutOpen=false;benchOpen=false;courtFix=null;historyEdit=null;draw();}toast(saveFailure);return;}
   d=next;saving=false;if(stopped)return;
   try{if(event?.type!=='clock')publish();after?.();draw();}catch(e){blocked=true;savedScreenFailure=true;saveFailure='Событие сохранено (рев. '+d.revision+'), но экран не обновился: '+e.message;toast(saveFailure);}
  }finally{saving=false;busy=false;buttons.forEach(x=>x.disabled=false);updateSaveStatus();}
 };
 function updateTimeoutView(remaining=clockState?V.timeoutRemaining(clockState):null){
  if(!timeoutView||remaining===null)return;
  const {count,bar,end,retry,status,node}=timeoutView;
  const label='0:'+String(remaining).padStart(2,'0');
  if(count.textContent!==label)count.textContent=label;
  bar.style.transform='scaleX('+remaining/(V.timeoutDurationMs/1000)+')';
  node.dataset.ending=String(remaining<=5);
  end.disabled=busy||blocked||stopped;
  retry.hidden=!blocked;retry.disabled=busy||stopped;
  status.textContent=saving?'Сохраняем событие…':saveFailure?saveFailure:'';
  if(blocked&&node.contains(document.activeElement)&&document.activeElement?.disabled)node.focus({preventScroll:true});
 }
 function closeTimeoutView(restore){
  const view=timeoutView;if(!view)return;timeoutView=null;
  window.removeEventListener('keydown',view.keydown,true);view.node.remove();
  body.inert=view.wasInert;
  if(!restore||view.wasInert||document.body.classList.contains('privacy-covered')||!view.sheet?.classList.contains('show'))return;
  const trigger=body.querySelector('[data-timeout-side="'+view.side+'"]');
  (trigger&&!trigger.disabled?trigger:view.sheet).focus({preventScroll:true});
 }
 function syncTimeoutView(s,set){
  const current=s.activeTimeout;
  if(!current){closeTimeoutView(true);return;}
  if(stopped||!body.isConnected)return;
  if(timeoutView?.deadline===current.deadline&&timeoutView?.side===current.side){updateTimeoutView(V.timeoutRemaining(s));return;}
  closeTimeoutView(false);
  const timeoutCount=V.matchLimits(d).timeouts-s.timeouts[current.side];
  const count=el('strong',{class:'vp-timeout-digits',role:'timer','aria-live':'off','aria-label':'Осталось времени','data-timeout-remaining':''});
  const bar=el('span',{class:'vp-timeout-bar-fill'});
  const end=btn('Закончить тайм-аут',()=>perform({type:'timeoutEnd'},()=>{timeoutAutoFailed=false;}),'vp-timeout-end');
  const retry=btn('Восстановить сохранённый черновик',recover,'vp-timeout-retry');
  const status=el('p',{class:'vp-timeout-save',role:'status'});
  const tactics=reviewThreshold&&!judgeMode&&current.side==='ours'?teachLiveTactics(s.timeline,{set}):null;
  const review=tactics?.review;
  const lineup=review?.sample?V.visibleCourtLineup(s,'ours').map((id,i)=>{
   const player=d.ourPlayers.find(x=>x.id===id);
   return 'P'+(i+1)+' '+(player?.number!=null?'№'+player.number:player?.name||'—');
  }):[];
  const leaders=review?.sample?V.liveMatchOverview(s).teams.ours.leaders.filter(x=>x.points>=3):[];
  const more=tactics&&review?.sample?el('details',{class:'vp-timeout-detail'},[el('summary',{text:'Расстановка и наблюдения'}),
   lineup.length?p(lineup.join(' · ')):null,
   leaders.length?p('Отмеченные очки в партии: '+leaders.filter(x=>x.points===leaders[0].points).map(x=>name(d,'ours',x.id)+' · '+x.points).join('; ')):null,
   ...tactics.recommendations.filter(x=>x.text!==review.advice?.text).map(x=>p(x.text+' '+x.evidence+'.'))
  ]):null;
  const tip=review?.sample?el('section',{class:'vp-timeout-review','aria-label':'Подсказка тренеру'},[
   el('strong',{text:'Последние '+review.sample+' розыгрышей · потери '+review.lost}),
   review.lost?p(Object.entries(review.counts).filter(([,n])=>n).map(([k,n])=>liveLossLabels[k]+': '+n).join(' · ')):null,
   review.advice?p(review.advice.text+' ('+review.advice.count+'/'+review.advice.lost+' потерь)'):null,more
  ]):null;
  const node=el('section',{class:'vp-timeout-screen',role:'dialog','aria-modal':'true','aria-labelledby':'vp-timeout-title','aria-describedby':'vp-timeout-team',tabindex:'-1'},[
   el('div',{class:'vp-timeout-art','aria-hidden':'true'}),
   el('p',{class:'vp-timeout-overline',text:(rehearsal?'ТЕСТ · ':'')+'LIVE  /  ПАРТИЯ '+set}),
   el('div',{class:'vp-timeout-main'},[
    el('h2',{class:'vp-timeout-title',id:'vp-timeout-title',text:'Тайм-аут'}),
    el('p',{class:'vp-timeout-team',id:'vp-timeout-team'},[teamEmblem(d,current.side),el('span',{text:sideName(d,current.side)})]),
    count,
    el('div',{class:'vp-timeout-bar','aria-hidden':'true'},[bar]),
    el('p',{class:'vp-timeout-quota',text:'В партии осталось: '+timeoutCount+' из '+V.matchLimits(d).timeouts})
   ]),
   el('div',{class:'vp-timeout-actions'},[tip,status,end,retry,el('p',{class:'vp-timeout-hint',text:'Можно закончить досрочно'})])
  ]);
  const sheet=body.closest(ui.coachSurfaceSelector),wasInert=body.inert===true;
  const keydown=e=>{
   if(document.body.classList.contains('privacy-covered'))return;
   if(e.key==='Escape'||/^[1-9]$/.test(e.key)){e.preventDefault();e.stopImmediatePropagation();return;}
   if(e.key!=='Tab')return;
   const targets=[more?.querySelector('summary'),end,retry].filter(b=>b&&!b.hidden&&!b.disabled);
   e.preventDefault();e.stopImmediatePropagation();
   const idx=targets.indexOf(document.activeElement),step=e.shiftKey?-1:1;
   (targets.length?targets[idx<0?(e.shiftKey?targets.length-1:0):(idx+step+targets.length)%targets.length]:node).focus({preventScroll:true});
  };
  timeoutView={node,count,bar,end,retry,status,sheet,wasInert,side:current.side,deadline:current.deadline,keydown};
  node.dataset.side=current.side;
  const color=V.boardPalette[(d.boardColors||V.defaultBoardColors)[current.side]];
  node.style.setProperty('--vp-timeout-team',color.start);
  updateTimeoutView(V.timeoutRemaining(s));
  document.body.append(node);body.inert=true;
  window.addEventListener('keydown',keydown,true);
  if(!document.body.classList.contains('privacy-covered')){node.focus({preventScroll:true});if(!sheet?.classList.contains('show'))requestAnimationFrame(()=>{if(node.isConnected&&!document.body.classList.contains('privacy-covered'))node.focus({preventScroll:true});});}
 }
 let previousBoard=null,previousOverlay='';
 function draw(){
  const drawEpoch=++renderEpoch,s=V.replayDetailed(d),last=s.timeline.at(-1),won=s.sets.filter(x=>x.ours>x.theirs).length;
  spectatorUpdate(s);clockState=s;
  const set=s.setEnded?s.sets.length:s.sets.length+1;
  const displaySwapped=(V.courtOrder(d,s)[0]==='theirs')!==swapped;
  const lineups=Object.fromEntries(sides.map(side=>[side,V.visibleCourtLineup(s,side)]));
  const snapshot={id:d.id,set,score:{...s.score},ended:s.setEnded,finished:s.finished,order:displaySwapped,section,serve:s.serve,lineups,revision:d.revision};
  const changes=scoreChanges(previousBoard,snapshot),newSetEnd=previousBoard&&(!previousBoard.ended&&s.setEnded||!previousBoard.finished&&s.finished);
  const sameCourt=previousBoard&&previousBoard.set===set&&previousBoard.order===displaySwapped&&previousBoard.section==='match'&&section==='match'&&!previousBoard.ended&&!s.setEnded;
  const rotation=sameCourt&&sides.some(side=>lineups[side].some((id,i)=>id!==previousBoard.lineups[side][i]));
  const oldPositions=rotation&&motionAllowed()?capturePositions(body):new Map();
  const servedChanged=sameCourt&&previousBoard.serve!==s.serve;
  const substitution=rotation&&last?.type==='sub'&&d.revision!==previousBoard.revision;
  previousBoard=snapshot;
  const navigateSection=(id,edit=null)=>{
   if(busy||stopped||pointDraft||selected||benchOpen||scoutOpen||courtFix||s.activeTimeout||drawEpoch!==renderEpoch)return;
   section=id;historyEdit=edit;
   if(edit!==null){historySet=0;historyType='all';historyQuery='';historyLimit=80;}
   draw();
   if(id==='events')body.querySelector('.vp-history-title')?.focus({preventScroll:true});
  };
  openKeyboardHistory=()=>navigateSection(section==='events'?'match':'events');
  const pre=pointDraft?.before;
  const begin=(side,editing=false,kind=null)=>{
   if(busy||stopped||blocked||s.activeTimeout&&!editing||drawEpoch!==renderEpoch||kind&&!V.rallyReasonOptions(side,s.serve).includes(kind))return;
   pointDraft={side,editing,kind,before:editing?last?.before:{lineups:shown(d,s),serve:s.serve,set,score:{...s.score}}};selected=null;draw();scrollToCourtTop();};
  const cancel=()=>{pointDraft=null;selected=null;scoutOpen=false;benchOpen=false;courtFix=null;draw();};
  const courtState=pre?.lineups??shown(d,s),serve=pre?.serve??s.serve;
  const active=section==='match'&&!s.setEnded&&!s.finished;
  body.classList.toggle('cs-live-intermission',section==='match'&&s.setEnded&&!s.finished);
  const layer=active&&!judgeMode?courtLayer:'lineup',layerData=courtLayerValues(s,layer,{set});
  const layerText={errors:'Ошибки',points:'Очки',weakness:'Ошибки, %',heat:'Завершения',serve:'Эйсы в зону',attack:'Атаки в зону'};

  const palette=d.boardColors||V.defaultBoardColors;
  for(const side of sides){const c=V.boardPalette[palette[side]];body.style.setProperty('--vp-'+side+'-start',c.start);body.style.setProperty('--vp-'+side+'-end',c.end);}
  body.classList.toggle('vp-live-board',active);
  body.classList.toggle('coach-live-judge',judgeMode&&active);
  body.classList.toggle('cs-live-phase-final',section==='match'&&s.finished);
  body.classList.toggle('cs-live-phase-break',section==='match'&&s.setEnded&&!s.finished);
  judgeExtra=null;rehearsalControls=null;
  const order=displaySwapped?[...sides].reverse():sides;
  const utilities=[];
  const choose=(side,id)=>{if(!busy&&!blocked&&!stopped&&drawEpoch===renderEpoch){benchOpen=false;selected={side,id};draw();}};
  const displayScore=el('div',{class:'vp-scoreboard'+(active?' vp-board-score':''),'data-court-layer':active?layer:null},order.map((side,index)=>{
   const ids=lineups[side],serving=s.serve===side&&!s.activeTimeout,server=ids[0];
   const player=roster(d,side).find(p=>p.id===server);
   const zones=V.courtDisplayZones(index),limits=V.matchLimits(d),players=new Map(roster(d,side).map(p=>[p.id,p]));
   const canReplace=id=>id&&!s.activeTimeout&&!blocked&&!pointDraft&&V.legalSubstitutions(d,s,side,id).length>0;
   const mini=active?el('div',{class:'vp-court vp-mini-court','aria-label':'Расстановка '+sideName(d,side)},zones.map(z=>{
    const id=ids[z-1],pl=players.get(id),replace=active&&!layerData&&canReplace(id);
    const measure=layerData?.values[side][z-1]??null,caption=layerData?layerText[layer]+': '+(measure===null?'—':measure+(layer==='weakness'?'%':'')):null;
    return el('button',{type:'button',class:'vp-mini-player'+(selected?.side===side&&selected?.id===id?' is-selected':'')+(z===1&&serving?' serving':'')+(side==='ours'&&V.liberoIds(d).includes(id)?' libero':''),'data-motion-player':pl?side+':'+pl.id:null,'data-court-zone':String(z),'data-substitution-ready':replace?'true':null,'aria-pressed':String(Boolean(pl&&selected?.side===side&&selected?.id===id)),'aria-description':[z===1&&serving?'Подача':null,replace?'Доступна замена':null,caption].filter(Boolean).join(' · ')||null,style:layerData?'--vp-layer-heat:'+(measure===null?0:measure/layerData.max):null,disabled:!pl||!!pointDraft||!!layerData,onclick:()=>choose(side,id),'aria-label':sideName(d,side)+', зона '+z+', '+(pl?playerLabel(pl):'нет игрока'),title:pl?.name||null},[
     el('span',{class:'vp-mini-number',text:pl?.number??'—'}),el('small',{text:'Зона '+z}),
     z===1&&serving?el('span',{class:'vp-service-ball','aria-hidden':'true',text:'🏐'}):null,
     replace?el('span',{class:'cs-court-sub-tag','aria-hidden':'true',text:'↔'}):null,
     pl?.name?el('span',{class:'vp-mini-name',text:pl.name}):null,
     pl?.name?el('span',{class:'cs-court-compact-name','aria-hidden':'true',text:pl.name.trim().replace(/\s+\d+$/,'').split(/\s+/).at(-1)}):null,caption?el('span',{class:'vp-layer-value','data-court-measure':measure===null?'unknown':String(measure),text:caption}):null]);
   })):null;
   const emblem=teamEmblem(d,side),teamLabel=el('span',{class:'vp-score-team',text:sideName(d,side)}),
    scoreNode=el('strong',{class:'vp-score-number','data-score-side':side,text:String(s.score[side])}),
    setCount=el('small',{class:'cs-live-team-meta'},[
     el('span',{text:'Партии '+(side==='ours'?won:s.sets.length-won)}),
     active?el('span',{class:serving?'cs-live-serve-indicator':'cs-live-receive-indicator',text:serving?'◉ Подаёт '+(player?.number!=null?'№'+player.number:'команда'):'Приём'}):null
    ]);
   if(active)utilities.push(el('div',{class:'vp-board-indicators '+side,'data-court-half':index===0?'left':'right'},[
    el('div',{class:'vp-pips','aria-label':'Замены '+s.subCounts[side]+' из '+limits.substitutions},[
     el('span',{text:'Замены '+(limits.substitutions-s.subCounts[side])+'/'+limits.substitutions})]),
    el('button',{type:'button',class:'vp-timeout-button','data-timeout-side':side,disabled:s.timeouts[side]>=limits.timeouts||!!pointDraft||!!s.activeTimeout||blocked,
     onclick:()=>perform({type:'timeout',side},()=>{selected=null;timeoutAutoFailed=false;}),'aria-label':'Тайм-аут '+sideName(d,side),text:'Тайм-аут · '+(limits.timeouts-s.timeouts[side])}),
    el('small',{class:'vp-board-serving',text:serving?'Подаёт '+(player?.number!=null?'№'+player.number:player?.name||'команда'):'Приём'})
   ]));
   return el('div',{class:'vp-score-side '+side+(serving?' score-serving':''),'data-court-half':index===0?'left':'right'},[
    ...(active?[el('div',{class:'cs-live-scorecard'},[
      el('div',{class:'cs-live-team-label'},[scoreEmblem(d,side),teamLabel,setCount]),scoreNode
    ]),mini,el('div',{class:'cs-live-roster','aria-hidden':'true'},[
      el('b',{text:side==='ours'?'Наш состав':'Соперник'}),
      ...Array.from({length:6},(_,i)=>{
       const item=players.get(ids[i]),isServer=i===0&&serving&&item,chosen=selected?.side===side&&selected?.id===item?.id;
       return el('span',{class:(isServer?'cs-roster-server ':'')+(chosen?'is-selected':'')},[
        el('span',{text:String(item?.number??'—')}),
        el('span',{text:item?.name||'Зона '+(i+1),title:item?.name||null}),
        isServer?el('small',{text:'Подача'}):null
       ]);
      })
    ])]:[emblem,teamLabel,scoreNode,setCount])
   ]);
  }));
  body.replaceChildren(el('div',{class:'vp-match-head'+(active?' cs-live-arena':'')},[el('div',{class:'vp-match-title'},[el('span',{class:'match-live-label',text:(rehearsal?'ТЕСТ · ':'')+(s.finished?'ЗАВЕРШЁН':s.setEnded?'ПЕРЕРЫВ':'МАТЧ')}),el('strong',{text:'Партия '+set}),d.competition?el('span',{class:'cs-live-league',text:d.competition}):null]),displayScore,el('div',{class:'match-sets'+(s.sets.length?'':' cs-first-set')},s.sets.length?s.sets.map((x,i)=>el('span',{class:'match-set',text:(i+1)+' · '+score(x)})):[el('span',{text:'Первая партия'})])]),
   el('div',{class:'vp-tabs',role:'group','aria-label':'Раздел матча'},judgeMode&&active?[]:judgeMode&&section!=='match'?[btn('На площадку',()=>navigateSection('match'),'primary')]:[['match','Матч'],['stats','Статистика'],['events','События'],['broadcast','Эфир']].map(([id,t])=>btn(t,()=>navigateSection(id),section===id?'primary':''))));
  updateWorkspaceScore(s);
  for(const [i,b] of [...body.querySelectorAll('.vp-tabs button')].entries())b.setAttribute('aria-pressed',String(['match','stats','events','broadcast'][i]===section));
  const liveStatus=el('div',{class:'vp-stack vp-live-status-strip','aria-label':'Состояние записи матча'},[
   el('small',{'data-live-save-status':'',role:'status'}),el('small',{'data-live-network':'',role:'status'}),!rehearsal?el('small',{'data-live-audience':'',hidden:true}):null,
   !rehearsal?el('button',{type:'button',class:'btn wide','data-live-signin':'',hidden:true,text:'Восстановить вход для эфира',onclick:async()=>{
    if(busy||blocked||stopped||pointDraft)return;
    const matchId=d.id,team={id:d.teamId,name:d.teamName};
    stop(true);ui.closeCoachWorkspace({restore:false});openPublicPortal(team,async()=>{try{const current=await C.readLiveMatch(matchId);if(current)openDetailedMatch(current,back,refresh);else await back();}catch(e){toast(e.message);await back();}});
   }}):null,
   !rehearsal&&Portal.portalInfo(d.teamId).data.enabled?el('small',{class:'vp-portal-live-status vp-live-status-detail',role:'status',text:Portal.portalInfo(d.teamId).status}):null,
   el('button',{type:'button',class:'btn wide','data-live-recovery':'',hidden:true,text:'Восстановить сохранённый черновик',onclick:async()=>{if(busy)return;if(pointDraft&&!await ui.confirmDialog({title:'Восстановить черновик?',text:'Незаписанное уточнение очка будет закрыто. Сохранённые события останутся.',ok:'Восстановить'}))return;await recover();}})
  ]);
  const judgeToggle=el('button',{type:'button',class:'btn vp-judge-toggle'+(judgeMode?' primary':''),'data-judge-toggle':'','aria-pressed':String(judgeMode),text:'Режим судьи',onclick:()=>{
   if(busy||stopped||blocked||pointDraft||selected||scoutOpen||benchOpen||courtFix||s.activeTimeout||drawEpoch!==renderEpoch)return;
   judgeMode=!judgeMode;section='match';historyEdit=null;draw();
   body.querySelector('[data-judge-toggle]')?.focus({preventScroll:true});
  }});
  const pressure=active&&!s.activeTimeout?V.matchPressure(d,s):null;
  if(pressure){
   const key=pressure.matchPoint.length?'match':pressure.setPoint.length?'set':pressure.closeFinish?'close':pressure.decider?'decider':null;
   const teams=(key==='match'?pressure.matchPoint:pressure.setPoint).map(side=>sideName(d,side));
   if(key)body.querySelector('.vp-match-head').append(el('p',{class:'vp-pressure-note','data-match-pressure':key,text:
    key==='match'?'Матчбол · '+teams.join(' / '):key==='set'?'Сетбол · '+teams.join(' / '):key==='close'?'Напряжённая концовка':'Решающая партия · до '+pressure.target}));
   if(!judgeMode&&key!=='match'&&key!=='set'){
    const story=setStory(s.timeline,{set,target:pressure.target}),comeback=story?.comeback,run=story?.run;
    let message=null;
    if(comeback){
     const phase={closing:'Отставание сократилось',level:'Счёт сравняли',ahead:'Вышли вперёд'}[comeback.phase];
     message=sideName(d,comeback.side)+' · '+phase+' после −'+comeback.deficit;
    }else if(run?.length>=4)message=sideName(d,run.side)+' · очков подряд: '+run.length;
    if(message)body.querySelector('.vp-match-head').append(el('p',{class:'vp-pressure-note','data-match-story':comeback?.phase||'streak',text:message}));
   }
  }
  const arena=body.querySelector('.vp-match-head');
  const matchMeta=active?el('div',{class:'cs-live-meta'}):null;
  const neutralInfo=active&&!judgeMode?el('details',{class:'cs-live-information vp-match-more',open:normalInfoOpen},[
   el('summary',{text:'Ход матча и состояние записи'})
  ]):null;
  if(active){
   arena.querySelector('.vp-match-title').append(judgeToggle);
   const sets=arena.querySelector('.match-sets'),notes=[...arena.querySelectorAll('.vp-pressure-note')];
   const important=notes.filter(note=>note.dataset.matchPressure&&!['close'].includes(note.dataset.matchPressure));
   if(neutralInfo){
    neutralInfo.ontoggle=()=>{if(neutralInfo.isConnected)normalInfoOpen=neutralInfo.open;};
    neutralInfo.append(sets,...notes.filter(note=>!important.includes(note)),liveStatus);
    matchMeta.append(...important,neutralInfo);
   }else matchMeta.append(sets,...important,liveStatus);
   arena.append(el('div',{class:'cs-live-utilities','aria-label':'Тайм-ауты и лимиты замен'},utilities),matchMeta);
  }else arena.append(liveStatus);
  // The replacement timeout button must be connected before restoring focus.
  syncTimeoutView(s,set);
  updateSaveStatus();
  if(rehearsal){
   const controls=el('div',{class:'vp-stack vp-live-status-strip'},[p('Тестовый эфир отделён от настоящего матча и результатов команды.')]);
   controls.append(el('a',{class:'btn primary wide',href:localRehearsalLink(location.href,d.id),target:'_blank',rel:'noopener noreferrer',text:'Открыть тестовое табло'}));
   if(networkRehearsal()&&(testEnabled||networkTestEnabled(d.id))){
    controls.append(el('a',{class:'btn primary wide',href:Portal.rehearsalLink(location.href,d.id),target:'_blank',rel:'noopener noreferrer',text:'Открыть тест на зрительском сайте'}),btn('Снять тест с сайта',async()=>{if(busy||stopped)return;busy=true;try{await clearTest();draw();}catch(e){toast(e.message);}finally{busy=false;}},'wide'));
   }else if(networkRehearsal())controls.append(btn('Показать тест на сайте',async()=>{if(busy||stopped)return;try{Portal.setRehearsalPublicEnabled(d.id,true);testEnabled=true;testStatus='ТЕСТ · отправка счёта';draw();queueTest();}catch(e){toast(e.message);}},'primary wide'));
   rehearsalControls=el('details',{class:'vp-match-more cs-rehearsal-broadcast',open:section==='broadcast'},[el('summary',{text:'Управление тестовым эфиром'}),controls]);
   if(!(judgeMode&&active))body.append(rehearsalControls);
  }
  for(const [side,kind] of Object.entries(changes)){const n=displayScore.querySelector('[data-score-side="'+side+'"]');if(n)animateOnce(n,kind,{duration:260});}
  if(oldPositions.size&&!pointDraft&&!scoutOpen)animatePositions(displayScore,oldPositions);
  if(servedChanged)animateOnce(displayScore.querySelector('.score-serving .cs-live-serve-indicator'),'correction',{duration:180});
  if(substitution)animateOnce([...displayScore.querySelectorAll('[data-motion-player]')].find(node=>node.dataset.motionPlayer===last.side+':'+last.in),'enter',{duration:210});
  if(selected)animateOnce(displayScore.querySelector('.vp-mini-player.is-selected .vp-mini-number'),'pulse',{duration:150});
  if(section==='match'&&!s.finished&&!pointDraft&&!scoutOpen&&!s.activeTimeout&&s.changeDue){const change=btn('Зафиксировать смену сторон',()=>perform({type:'changeEnds'},()=>{selected=null;swapped=false;}),'wide');body.append(el('div',{class:'card-block vp-stack'},[p(s.changeDue?'По выбранному регламенту пора проверить смену сторон. Подтвердите только фактическую смену.':'Фактическая смена сторон записывается в историю. Переворот табло не меняет счёт.'),change]));}
  if(!pointDraft&&!scoutOpen&&!courtFix)previousOverlay='';
  let clockPanel=null;
  if(section==='match'&&!pointDraft&&!scoutOpen&&(!active||!judgeMode||judgeToolsOpen)){const t=V.courtTime(s,Date.now());clockPanel=el('section',{class:'card-block vp-stack court-time-panel','aria-label':'Игровое время'},[el('div',{class:'court-time-head'},[el('div',{},[el('small',{text:s.setEnded?'Измерено за матч':t.running?'Идёт учёт · время матча':'Учёт игрового времени'}),el('strong',{'data-court-time':'',text:courtTimeLabel(t.measured?t.elapsedMs:null)}),el('span',{class:'court-time-set'},['Партия '+set+': ',el('span',{'data-court-time':'','data-court-set':set,text:courtTimeLabel(t.sets[set-1]?.started?t.sets[set-1].elapsedMs:null)})])]),!s.setEnded&&!s.finished&&!s.activeTimeout?btn(t.running?'Пауза времени':t.measured?'Возобновить время':'Запустить время',()=>perform({type:'clock',running:!t.running}),'primary'):null]),p(s.activeTimeout?'Игровое время остановлено на тайм-аут.':s.setEnded?'Время остановлено до запуска следующей партии.':t.running?'Тайм-аут и смена сторон остановят учёт. Время продолжается при блокировке экрана.':d.liveTiming?'Возобновите время по свистку.':'Запустите по свистку. После тайм-аута, смены сторон и начала следующей партии возобновите вручную.'),t.untrackedRallies?p((t.measured?'Частичный замер: ':'Учёт ещё не запускался: ')+'розыгрышей вне измерения '+t.untrackedRallies+'.'):null,t.idleExcludedMs?el('p',{class:'cs-live-time-warning',text:'Тест: длительные интервалы без событий исключены из замера. Время является частичным.'}):null]);}
  if(clockPanel&&(!judgeMode||!active)&&!s.finished&&!s.setEnded)body.append(clockPanel);

  if(!judgeMode&&active&&!pointDraft&&!scoutOpen){const rows=recentRallies(s.timeline,set),streak=rallyStreak(recentRallies(s.timeline,set,s.timeline.length));if(rows.length){const meter=el('div',{class:'vp-rally-meter'},[el('div',{class:'vp-rally-meter-head'},[el('small',{text:'Последние '+rows.length+' розыгрышей'}),el('strong',{text:streak.count>=2?'Серия '+sideName(d,streak.side)+' · '+streak.count:'Последнее очко · '+sideName(d,streak.side)})]),el('div',{class:'vp-rally-strip','aria-label':rows.map(x=>x.score+' '+sideName(d,x.side)).join(', ')},rows.map(x=>el('span',{class:x.side,title:x.score}))) ]);(neutralInfo||body).append(meter);if(Object.keys(changes).length)animateOnce(meter.querySelector('.vp-rally-strip span:last-child'),'enter',{duration:180});}}
  if(!judgeMode&&active&&!pointDraft&&!scoutOpen&&section==='match'){
   const current=rotationPerformance(s.timeline,{set,min:5}).ours.rows[s.rotations.ours],phase=s.serve==='ours'?'serve':'receive';
   if(current[phase])body.append(el('details',{class:'vp-match-more'},[el('summary',{text:'Текущий цикл P'+current.position+' · '+(phase==='serve'?'подача':'приём')+' '+current[phase+'Won']+'/'+current[phase]}),p(current[phase+'Eligible']?'Зафиксированная доля выигранных розыгрышей: '+Math.round(current[phase+'Rate'])+'%.':'Малая выборка — пока менее 5 розыгрышей в этой фазе.'),p('Только текущая партия и цикл относительно стартового состава. Это не прогноз и не автоматическая рекомендация замены.')]));
  }
  if(section==='stats'){body.append(liveOverviewPanel(d,s),courtTimeBlock(d,s,true),momentumBlock(d,s),liveAnalysis(d,s),captureBlock(d,s));}
  else if(section==='broadcast'){body.append(el('section',{class:'vp-broadcast-intro card-block vp-stack'},[el('h3',{text:'Управление эфиром'}),p(rehearsal?'Тестовый матч · зрительское табло на этом устройстве открывается кнопкой в верхней части матча.':'Счёт публикуется отдельно от локального протокола. Подтверждение сервера видно на табло.'),!rehearsal?btn('Восстановить связь',()=>void reconnect(true),'primary wide'):null]));}
  else if(section==='events'){
   const entries=liveHistoryEntries(d.events,s.timeline);
   const filter=select([[0,'Все партии'],...Array.from({length:set},(_,i)=>[i+1,'Партия '+(i+1)])],historySet);filter.onchange=()=>{historySet=Number(filter.value);historyEdit=null;historyLimit=80;draw();};
   const types=select([['all','Все действия'],['rally','Розыгрыши'],['sub','Замены'],['courtFix','Расстановка'],['libero','Либеро'],['timeout','Тайм-ауты'],['other','Прочее']],historyType);types.onchange=()=>{historyType=types.value;historyEdit=null;historyLimit=80;draw();};
   const query=el('input',{type:'search',value:historyQuery,placeholder:'Счёт, игрок, причина','aria-label':'Поиск события'});
   body.append(el('h3',{class:'vp-history-title',tabindex:'-1',text:'История матча'}),p('Событий: '+d.events.length),field('Партия',filter),field('Тип события',types),query,btn('Найти события',()=>{historyQuery=query.value.trim();historyEdit=null;historyLimit=80;draw();},'wide'));query.onkeydown=e=>{if(e.key==='Enter'){historyQuery=query.value.trim();historyEdit=null;historyLimit=80;draw();}};
   if(historyEdit!==null){const e=entries.find(r=>r.index===historyEdit);if(e)body.append(historyRallyEditor(d,e.x,e.index,patch=>perform({type:'editRally',index:e.index,patch},()=>{historyEdit=null;}),()=>{historyEdit=null;draw();},side=>{if(drawEpoch!==renderEpoch)return;perform({type:'correctRally',index:e.index,side},()=>{historyEdit=null;});}));}
   else {const visible=entries.filter(r=>(!historySet||r.x.set===historySet)&&(historyType==='all'||historyType===r.x.type||historyType==='timeout'&&r.x.type==='timeoutEnd'||historyType==='other'&&!['rally','sub','libero','timeout','timeoutEnd'].includes(r.x.type))&&(!historyQuery||(r.x.score+' '+eventText(d,r.x)).toLocaleLowerCase('ru').includes(historyQuery.toLocaleLowerCase('ru')))).reverse();if(!visible.length)body.append(p('Нет подходящих событий'));for(const {x,index} of visible.slice(0,historyLimit))body.append(el('div',{class:'vp-history-row','data-event-index':index},[p('Сет '+x.set+' · '+x.score+' · '+eventText(d,x)),index!==null?btn('Уточнить',()=>{historyEdit=index;draw();scrollToCourtTop();}):null]));if(visible.length>historyLimit)body.append(btn('Показать ещё события · '+(visible.length-historyLimit),()=>{historyLimit+=80;draw();},'wide'));}
  }else{
   const controls=el('div',{class:'vp-board-controls'},[
    ...(!judgeMode?Object.entries(captureModes).map(([id,label])=>btn(label,()=>{captureMode=id;quick=id==='quick';if(quick)scoutEntry=false;selected=null;draw();},captureMode===id?'primary':'')):[]),
    btn('↔ Сменить стороны',()=>{if(s.activeTimeout)return;if(d.ourSide!==undefined)perform({type:'changeEnds'},()=>{selected=null;swapped=false;});else{swapped=!swapped;selected=null;draw();}})]);
   if(!pointDraft){
    if(active&&!judgeMode){
     const layerPick=select(Object.entries(courtLayers),layer);
     layerPick.setAttribute('aria-label','Слой площадки');layerPick.disabled=!!s.activeTimeout;
     layerPick.onchange=()=>{
      if(busy||blocked||stopped||drawEpoch!==renderEpoch)return;
      courtLayer=layerPick.value;draw();body.querySelector('[aria-label="Слой площадки"]')?.focus({preventScroll:true});
     };
     const help=layerData?p((['heat','serve','attack'].includes(layer)?'Зоны завершения текущей партии, не траектории и не все попытки. ':layer==='weakness'?'Доля ошибок среди отмеченных наблюдений текущей партии: от пяти попыток и с успешными действиями. ':'Отмеченные действия за матч следуют за игроком. ')+'«—» означает отсутствие отметки. Для замен вернитесь к расстановке.'):null;
     controls.append(el('div',{class:'vp-court-layer-control'},[field('Слой площадки',layerPick),help]));
    }
    if(!(judgeMode&&active))body.append(controls);
   }
   if(!active&&!pointDraft)body.append(court(d,courtState,serve,selected,choose,order));
   const showOverlay=area=>{
    for(const child of [...body.children]){child.inert=true;child.setAttribute('inert','');}
    if(pointDraft&&area.classList.contains('coach-live-capture')){
     const header=el('div',{class:'cs-capture-header'}),content=el('div',{class:'cs-capture-content'}),footer=el('div',{class:'cs-capture-footer'});
     for(const child of [...area.children])if(child.matches('.vp-rally-context,.vp-rally-heading,.vp-rally-step'))header.append(child);
     const actions=[];while(area.lastElementChild?.matches('button.btn')){actions.unshift(area.lastElementChild);area.lastElementChild.remove();}
     content.append(...area.children);footer.append(...actions);
     area.classList.add('cs-capture-dialog');area.replaceChildren(header,content,footer);
    }
    const overlay=el('div',{class:'vp-rally-overlay',onkeydown:e=>{
     if(e.key==='Escape'&&!busy){e.stopPropagation();cancel();return;}
     if(e.key==='Tab'){
      const items=[...area.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,[tabindex="0"]')].filter(n=>n.getClientRects().length);
      if(!items.length){e.preventDefault();return;}
      if(e.shiftKey&&(document.activeElement===area||document.activeElement===items[0])){e.preventDefault();items.at(-1).focus();}
      else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0].focus();}
     }
    }},[area]);
    body.append(overlay);
    const key=courtFix?'court-fix':benchOpen?'bench':scoutOpen?'scout':pointDraft?'point:'+String(pointDraft.kind)+':'+String(!!pointDraft.extra):'player';if(previousOverlay!==key){animateOnce(area,'enter',{duration:180});previousOverlay=key;}
    area.setAttribute('tabindex','-1');area.setAttribute('role','dialog');area.setAttribute('aria-modal','true');area.focus({preventScroll:true});
   };
   if(scoutOpen){
    const area=scoutPanel(d,s,{side:scoutSide,kind:scoutKind,set:scoutSet,entry:scoutEntry},patch=>{if(Object.hasOwn(patch,'side'))scoutSide=patch.side;if(Object.hasOwn(patch,'kind'))scoutKind=patch.kind;if(Object.hasOwn(patch,'set'))scoutSet=patch.set;if(Object.hasOwn(patch,'entry')){scoutEntry=patch.entry;if(scoutEntry){quick=false;if(captureMode==='quick')captureMode='standard';}}draw();},cancel);
    showOverlay(area);return;
   }
   if(pointDraft){
    const {side:winner,editing,kind,before}=pointDraft,rallyMode=judgeMode&&captureMode==='quick'?'standard':captureMode;
    const submit=(k,player=null,extra={})=>{const assist=V.canAssist(k)&&player&&pointDraft.assist&&player!==pointDraft.assist?pointDraft.assist:null;return perform(editing?{type:'attribute',kind:k,player,assist}:{type:'rally',side:winner,kind:k,player,captureMode:rallyMode,...(assist?{assist}:{}),...extra},()=>{pointDraft=null;selected=null;});};
    const finishAuthor=(k,player=null)=>{if(!editing&&V.secondaryKind(k)){pointDraft={...pointDraft,author:player,extra:true,defender:null,zone:null,ending:null};draw();return;}if(!editing&&rallyMode==='pro'){pointDraft={...pointDraft,author:player,touchEntry:true};draw();return;}if(!editing&&scoutEntry&&V.canPlace(k)){pointDraft={...pointDraft,author:player,extra:true,defender:null,zone:null};draw();}else submit(k,player);};
    const afterAuthor=(k,player=null)=>{if(player&&V.canAssist(k)&&rallyMode==='standard'){pointDraft={...pointDraft,author:player,assist:pointDraft.assist===player?null:pointDraft.assist,assistEntry:true};draw();return;}if(player&&pointDraft.assist===player){toast('Автор атаки и передачи должны быть разными игроками');return;}finishAuthor(k,player);};
    const options=V.rallyReasonOptions(winner,serve).filter(k=>k!=='point');
    const area=el('section',{class:'vp-attribution match-attribution coach-live-capture','aria-label':editing?'Уточнение очка':'Новое очко'},[
     !editing&&before?.score?el('p',{class:'vp-rally-context','data-rally-context':'',text:'Партия '+before.set+' · до розыгрыша '+score(before.score)+' · подаёт '+sideName(d,before.serve)}):null,
      el('div',{class:'vp-rally-heading '+winner},[el('div',{},[el('small',{text:editing?'Исправление протокола':'Запись розыгрыша'}),el('strong',{text:sideName(d,winner)})]),el('span',{class:'vp-rally-heading-score',text:editing?last?.score:'+1'})]),
      el('small',{class:'vp-rally-step',text:pointDraft.touchEntry?'Последовательность касаний':pointDraft.extra?'Завершение розыгрыша':pointDraft.assistEntry?'Передача · необязательно':kind?'Игрок на площадке':'Причина очка'})]);
    if(pointDraft.assistEntry){
      const author=pointDraft.author,positions=positionedPlayers(d,courtState,winner),choices=positions.filter(p=>p.id!==author);
      area.append(el('strong',{text:'Кто отдал передачу?'}),p('Автор завершения: '+name(d,winner,author)+'. Ассист даёт личный балл без изменения счёта.'),positionPicker(d,winner,choices,{attribute:'data-assist-player',selected:pointDraft.assist,lineups:courtState,order,choose:p=>{pointDraft={...pointDraft,assistEntry:false,assist:p.id};finishAuthor(kind,author);}}),btn('Без ассиста',()=>{pointDraft={...pointDraft,assistEntry:false,assist:null};finishAuthor(kind,author);},'wide'),btn('Назад к игрокам',()=>{pointDraft={...pointDraft,assistEntry:false,author:null};draw();},'wide'));
    }else if(pointDraft.touchEntry){
      const draft={...pointDraft};area.append(touchEditor(d,{side:winner,before:{lineups:courtState,serve},touches:draft.touches||[],captureComplete:false},(items,complete)=>submit(kind,draft.author,{...draft.rallyExtra,touches:items,captureComplete:complete})),btn('Сохранить только причину и автора',()=>submit(kind,draft.author,draft.rallyExtra||{}),'wide'),btn('Назад к игрокам',()=>{pointDraft={side:winner,editing,kind,before};draw();},'wide'));
    }else if(pointDraft.extra){
      const losing=winner==='ours'?'theirs':'ours',secondary=V.secondaryKind(kind),defenders=positionedPlayers(d,courtState,losing);
      const patch=x=>{pointDraft={...pointDraft,...x};draw();};
      const finish=()=>{const extra={...(pointDraft.ending?{ending:pointDraft.ending}:{}),...(pointDraft.zone?{placement:pointDraft.zone}:{}),...(secondary&&pointDraft.ending==='error'&&pointDraft.defender?{secondary:{kind:secondary,player:pointDraft.defender}}:{})};if(rallyMode==='pro'){pointDraft={...pointDraft,extra:false,touchEntry:true,rallyExtra:extra};draw();}else submit(kind,pointDraft.author,extra);};
      if(pointDraft.author)area.append(el('div',{class:'vp-rally-author',text:V.reasons[kind]+' · '+name(d,winner,pointDraft.author)}));
      if(secondary){
       area.append(el('strong',{text:'Как завершился розыгрыш?'}),el('div',{class:'vp-ending-options'},Object.entries(V.rallyEndings).map(([id,label])=>el('button',{type:'button',class:'btn'+(pointDraft.ending===id?' primary':''),'data-ending':id,'aria-pressed':String(pointDraft.ending===id),text:id==='error'?V.reasons[secondary]:label,onclick:()=>patch({ending:id,defender:null})}))));
       if(pointDraft.ending==='error'){
        area.append(el('strong',{text:'Кто ошибся · '+sideName(d,losing)}));
        if(defenders.length)area.append(positionPicker(d,losing,defenders,{attribute:'data-defender',selected:pointDraft.defender,lineups:courtState,order,choose:p=>patch({defender:pointDraft.defender===p.id?null:p.id})}));
        area.append(p(pointDraft.defender?'Ошибка будет записана выбранному игроку.':defenders.length?'Выберите позицию игрока, если видели, кто ошибся.':'Состав на площадке не указан. Ошибка сохранится без игрока.'));
       }
      }
      if(scoutEntry)area.append(el('strong',{text:'Зона завершения'}),el('div',{class:'vp-heat-net',text:'СЕТКА'}),el('div',{class:'vp-heat-grid'},[4,3,2,5,6,1].map(z=>el('button',{type:'button',class:'btn vp-heat-entry'+(pointDraft.zone===z?' primary':''),'data-scout-zone':z,'aria-pressed':String(pointDraft.zone===z),text:'P'+z,onclick:()=>patch({zone:pointDraft.zone===z?null:z})}))));
      const confirm=btn(rallyMode==='pro'?'К записи касаний':'Начислить очко',finish,'primary wide');confirm.disabled=!!secondary&&!pointDraft.ending;
      area.append(confirm,btn('Назад к причинам',()=>{pointDraft={side:winner,editing,kind:null,before};draw();},'wide'));
    }else if(!kind){
      for(const [title,group] of [['Результативное действие',options.filter(k=>!V.isError(k))],['Ошибка соперника',options.filter(V.isError)]]){
        if(group.length)area.append(el('strong',{class:'vp-rally-label',text:title}),el('div',{class:'vp-actions vp-reason-grid'},group.map(k=>el('button',{type:'button',class:'btn','data-reason':k,text:V.reasons[k],onclick:()=>{pointDraft={...pointDraft,kind:k,assist:editing&&last?.kind===k?last.assist||null:null};if(!editing&&['ace','serveError'].includes(k)){const player=V.rallyCandidates(d,courtState,serve,winner,k)[0];afterAuthor(k,player?.id||null);}else draw();}}))));
      }
      area.append(btn('Без детализации',()=>submit('point'),'wide'));
    }else{
      const actor=V.rallyActor(winner,kind),players=V.rallyCandidates(d,courtState,serve,winner,kind);
      if(V.canAssist(kind)&&rallyMode!=='standard'){
       const choices=positionedPlayers(d,courtState,winner);
       const assist=select([['','Без отметки'],...choices.map(p=>[p.id,positionLabel(p)])],pointDraft.assist||'');
       assist.setAttribute('aria-label','Автор результативной передачи');assist.onchange=()=>{pointDraft.assist=assist.value||null;};
       area.append(field('Ассист · автор передачи (необязательно)',assist),p('Если известна передача, выберите её автора перед атакующей. Счёт команды увеличится только на 1.'));
      }
      area.append(el('strong',{text:V.reasons[kind]+' · '+sideName(d,actor)}),
        p(players.length?'Выберите игрока по позиции на момент розыгрыша.':'Нет доступных игроков. Можно сохранить причину без автора.'),
        players.length?positionPicker(d,actor,players,{attribute:'data-player',lineups:courtState,order,choose:player=>afterAuthor(kind,player.id)}):null,
        btn('Сохранить без автора',()=>afterAuthor(kind),'wide'),btn('Назад к причинам',()=>{pointDraft={...pointDraft,kind:null};draw();},'wide'));
    }
    area.append(btn('Отмена',cancel,'wide'));showOverlay(area);
   }else if(s.finished){
    if(mvpDraft.revision!==d.revision)mvpDraft={revision:d.revision};
    const review=matchMvpReview(d,s,mvpDraft,async selection=>{
     if(busy||blocked||stopped||drawEpoch!==renderEpoch)return;
     busy=true;
     try{
      const m=await (rehearsal?rehearsal.finish(d.id,d.revision,selection):C.finishLiveMatch(d.id,d.revision,selection));
      publish({finish:true});stop();ui.closeCoachWorkspace({restore:false});await refresh();openMatchReport(m,back,!!rehearsal);
     }catch(e){toast(e.message);}finally{busy=false;}
    });
    if(rehearsal)review.append(p('Тестовый протокол не попадёт в историю реальных матчей.'));
    const result=el('div',{class:'cs-result-pane'},[
     matchResultHero(d,s,{rehearsal:Boolean(rehearsal)}),review,
     el('div',{class:'cs-result-shortcuts'},[
      btn('Статистика матча',()=>navigateSection('stats'),'wide'),
      btn('Ход матча',()=>navigateSection('events'),'wide'),
      btn('Статус эфира',()=>navigateSection('broadcast'),'wide')
     ])
    ]);
    body.prepend(result);if(newSetEnd)animateOnce(result.querySelector('.cs-result-hero'),'enter',{duration:300});
   }else if(s.setEnded){
    const ended=s.sets.at(-1),winner=ended.ours>ended.theirs?'ours':'theirs';
    body.append(btn('◎ Тактическая разведка',()=>{scoutOpen=true;draw();scrollToCourtTop();},'wide vp-scout-open'));
    if(reviewThreshold&&!judgeMode){
     const a=teachLiveTactics(s.timeline,{set}),phase=V.rallySummary(s.timeline,set).ours;
     if(phase.serve+phase.receive)body.append(el('details',{class:'vp-match-more'},[el('summary',{text:'TeachAI Live · итоги партии'}),
      p('На подаче: '+phase.onServe+'/'+phase.serve+' · на приёме: '+phase.receiveWon+'/'+phase.receive+' выигранных мячей.'),
      ...a.recommendations.map(x=>p(x.text+' '+x.evidence+'.')),
      a.pair?p('Записанная связка: '+name(d,'ours',a.pair.setter)+' → '+name(d,'ours',a.pair.attacker)+' · '+a.pair.points+'/'+a.pair.attempts+' очковых атак.'):null,
      a.lineup?p('У одной записанной шестёрки '+a.lineup.won+' победных и '+a.lineup.lost+' проигранных мячей. Перед выбором следующего старта проверьте контекст и соперника.'):null,
      p('Это наблюдения, а не причины результата. Стартовый состав изменяется только вручную.')
     ]));
    }
    if(!nextDraft||nextDraft.revision!==d.revision){
     const prev=s.setDetails.at(-1).lineups;
     breakLineupOpen=false;
     const notifyLineup=()=>nextDraft?.updateLineup?.();
     nextDraft={revision:d.revision,
      own:six(d.ourPlayers.filter(p=>!V.liberoIds(d).includes(p.id)),prev.ours,{previous:prev.ours,final:s.lineup,onChange:notifyLineup}),
      away:six(d.awayPlayers,prev.theirs,{previous:prev.theirs,final:s.awayLineup,side:'theirs',onChange:notifyLineup}),
      first:select(sides.map(side=>[side,sideName(d,side)]),s.sets.length%2?d.firstServe==='ours'?'theirs':'ours':d.firstServe)};
    }
    const {own,away,first}=nextDraft;
    if(!nextDraft.side)nextDraft.side=select([['left','Слева'],['right','Справа']],(s.endsAtBreak?order[0]==='ours':order[0]!=='ours')?'left':'right');
    if(!nextDraft.template){const pick=select([['','Выберите шаблон']],'');nextDraft.template=pick;nextDraft.fillTemplates=()=>{const purpose=first.value==='ours'?'serve':'receive';pick.replaceChildren(el('option',{value:'',text:'Выберите шаблон'}),...matchTemplates.filter(t=>(!t.purpose||t.purpose==='any'||t.purpose===purpose)&&t.lineup.every(id=>d.roster.includes(id)&&!V.liberoIds(d).includes(id))).map(t=>el('option',{value:t.id,text:t.name})));};first.onchange=nextDraft.fillTemplates;nextDraft.fillTemplates();}
    const pick=nextDraft.template;
    const lineupSummary=el('span',{class:'cs-break-lineup-summary'});
    const updateLineup=()=>{
     const filled=(picker)=>picker.get().filter(Boolean).length;
     lineupSummary.textContent=d.teamName+' '+filled(own)+'/6'+(d.awayPlayers.length?' · '+d.opponent+' '+filled(away)+'/6':'');
    };
    const lineup=el('details',{class:'vp-match-more cs-break-lineup',open:breakLineupOpen},[
      el('summary',{},['Стартовые составы',lineupSummary]),
      p('Стартовые составы предыдущей партии скопированы. Проверьте зоны или выберите шаблон.'),
      field('Шаблон для выбранной подачи',pick),
      btn('Применить шаблон следующей партии',()=>{const t=matchTemplates.find(t=>t.id===pick.value);if(t){own.set(t.lineup);updateLineup();}else toast('Выберите доступный шаблон');},'wide'),
      el('div',{class:'cs-break-lineups'},[
       el('section',{},[el('h3',{text:d.teamName}),own.node]),
       d.awayPlayers.length?el('section',{},[el('h3',{text:d.opponent}),away.node]):null
      ])
    ]);
    nextDraft.updateLineup=updateLineup;
    lineup.ontoggle=()=>{if(lineup.isConnected)breakLineupOpen=lineup.open;};updateLineup();
    const breakCard=el('section',{class:'cs-set-break cs-next-set','aria-label':'Итоги партии и следующий старт'},[
     el('div',{class:'cs-break-results'},[
      el('div',{},[el('small',{text:'ПАРТИЯ '+set+' ЗАВЕРШЕНА'}),el('h2',{text:sideName(d,winner)+' · победитель партии'})]),
      el('strong',{text:score(ended)}),el('small',{text:'По партиям '+won+' : '+(s.sets.length-won)})
     ]),
     el('div',{class:'cs-break-plan'},[
      el('h3',{text:'Партия '+(set+1)+' · подготовка'}),
      el('div',{class:'cs-break-fields'},[field('Первая подача',first),field('Наша сторона в следующей партии',nextDraft.side)]),
      p(s.endsAtBreak?'Смена сторон уже записана. Проверьте сторону и подачу.':'Сторона указана для следующей партии. Подтвердите её по факту.'),
      lineup,btn('Начать партию',()=>perform({type:'next',lineup:own.get(),awayLineup:d.awayPlayers.length?away.get():[],serve:first.value,ourSide:nextDraft.side.value},()=>{selected=null;nextDraft=null;requestAnimationFrame(()=>{if(body.isConnected)scrollToCourtTop();});}),'primary wide')
     ])
    ]);
    body.prepend(breakCard);if(newSetEnd){animateOnce(breakCard,'enter',{duration:260});requestAnimationFrame(()=>{if(body.isConnected)scrollToCourtTop();});}
    if(clockPanel)body.append(clockPanel);
   }else{
    const add=side=>{if(busy||stopped||blocked||s.activeTimeout||drawEpoch!==renderEpoch)return;detailOpen=false;observationOpen=false;if(!quick&&!judgeMode)return begin(side);const now=performance.now();if(now-lastQuickAt<350)return;lastQuickAt=now;return perform({type:'rally',side,kind:'point',player:null,captureMode:'quick'},()=>{selected=null;});};
    const pointButton=(side,index)=>el('button',{type:'button','data-live-score-key':side,'data-court-action-side':index===0?'left':'right',disabled:!!s.activeTimeout||blocked,class:'btn cs-point-button '+(side==='ours'?'vp-ours':'vp-theirs'),onclick:()=>add(side),'aria-label':'Очко '+sideName(d,side)},[
     el('strong',{text:'+1'}),el('span',{class:'cs-point-team',text:sideName(d,side),title:sideName(d,side)}),
     el('span',{class:'cs-point-team-short','aria-hidden':'true',text:side==='ours'?'Наши':'Соперник'})
    ]);
    const undo=el('button',{type:'button',class:'btn vp-undo','data-live-undo-key':'',text:'↶','aria-label':'Отменить последнее событие',disabled:!d.events.length,onclick:()=>perform(null,()=>{selected=null;pointDraft=null;})});
    undo.title='Отменить последнее событие';
    const points=el('div',{class:'vp-actions vp-points vp-board-points'},[pointButton(order[0],0),undo,pointButton(order[1],1)]);
    const sanctions=()=>{const panel=el('details',{class:'vp-match-more'},[el('summary',{text:'Судейские санкции'})]);const sanctionSide=select(sides.map(x=>[x,sideName(d,x)]),'ours'),sanctionPlayer=select([],''),sanctionType=select(Object.entries(V.sanctionTypes),'warning'),sanctionNote=el('input',{maxlength:500,placeholder:'Причина / решение судьи'});const fillSanctions=()=>sanctionPlayer.replaceChildren(el('option',{value:'',text:'Команда / без указания игрока'}),...roster(d,sanctionSide.value).map(p=>el('option',{value:p.id,text:playerLabel(p)})));sanctionSide.onchange=fillSanctions;fillSanctions();panel.append(field('Команда',sanctionSide),field('Игрок',sanctionPlayer),field('Санкция',sanctionType),field('Примечание',sanctionNote),p('Запись не начисляет очко, не меняет расстановку и не определяет последствия санкции. Внесите фактическое изменение счёта или состава отдельно согласно решению судьи.'),btn('Записать санкцию',()=>perform({type:'sanction',side:sanctionSide.value,category:sanctionType.value,player:sanctionPlayer.value||null,note:sanctionNote.value.trim()},()=>selected=null),'wide'));return panel;};
    const openBench=()=>{
     if(busy||blocked||stopped||s.activeTimeout||drawEpoch!==renderEpoch)return;
     benchOpen=true;selected=null;draw();scrollToCourtTop();
    };
    const landscapeBench=btn('Замены / либеро',openBench,'wide cs-landscape-bench');
    landscapeBench.disabled=!!s.activeTimeout;
    const rail=el('div',{class:'cs-court-controls'},[points,landscapeBench]);
    for(const [side,kind] of Object.entries(changes))if(kind==='score')animateOnce(points.querySelector('[data-live-score-key="'+side+'"]'),'pulse',{duration:210});
    arena.insertBefore(rail,arena.querySelector('.cs-live-utilities'));
    if(!quick&&!judgeMode){
     const shortcut=el('details',{class:'vp-match-more vp-reason-shortcuts'},[el('summary',{text:'Быстрые причины очка'}),
      el('div',{class:'vp-shortcut-sides'},order.map(side=>{
       const allowed=V.rallyReasonOptions(side,s.serve);
       return el('div',{class:'vp-shortcut-side '+side,role:'group','aria-label':'Быстрые причины: '+sideName(d,side)},[
        el('span',{class:'vp-shortcut-team',text:sideName(d,side)}),
        ...['kill','block','ace','serveError','receiveError'].filter(k=>allowed.includes(k)).map(k=>
         el('button',{type:'button',class:'btn','data-quick-reason':k,disabled:!!s.activeTimeout,
          'aria-label':V.reasons[k]+' · очко '+sideName(d,side),text:V.reasons[k],onclick:()=>begin(side,false,k)}))
       ]);
      }))]);
     shortcut.open=showReasonShortcuts;
     shortcut.ontoggle=()=>{
      if(!shortcut.isConnected||shortcut.open===showReasonShortcuts)return;
      showReasonShortcuts=shortcut.open;
      try{localStorage.setItem(shortcutPref,showReasonShortcuts?'shown':'hidden');}catch{}
     };
     body.insertBefore(shortcut,body.querySelector('.vp-tabs'));
    }
    const legalCourtSides=order.filter(side=>V.visibleCourtLineup(s,side).length===6);
    const openCourtFix=btn('Исправить расстановку',()=>{
     if(busy||blocked||stopped||s.activeTimeout||!legalCourtSides.length||drawEpoch!==renderEpoch)return;
     const side=legalCourtSides[0];courtFix={side,lineup:[...(side==='ours'?s.lineup:s.awayLineup)]};draw();
    },'wide vp-court-fix-open');
    openCourtFix.disabled=!legalCourtSides.length||!!s.activeTimeout;
    const tools=el('div',{class:'coach-live-quick-tools'},judgeMode?[]:[el('button',{type:'button',class:'btn wide vp-scout-open',onclick:()=>{if(busy)return;selected=null;scoutOpen=true;draw();scrollToCourtTop();},text:'◎ Тактическая разведка'})]);
    if(!judgeMode)body.append(tools);
    if(!judgeMode)tools.append(openCourtFix);
    if(judgeMode){
     const extra=el('details',{class:'vp-match-more vp-judge-more'},[
      el('summary',{text:'Дополнительные действия'}),...(judgeToolsOpen?[
      el('p',{class:'vp-judge-hint',text:'Кнопки +1 сразу записывают очко. Здесь можно указать причину, проверить запись или управлять эфиром.'}),
      el('div',{class:'vp-judge-sides'},order.map(side=>el('button',{type:'button',class:'btn vp-'+side,disabled:!!s.activeTimeout,
       'aria-label':'Очко с причиной: '+sideName(d,side),text:'Очко с причиной · '+sideName(d,side),onclick:()=>begin(side)}))),openCourtFix,sanctions(),clockPanel,el('div',{class:'cs-judge-links'},[btn('Статистика',()=>navigateSection('stats')),btn('События',()=>navigateSection('events')),btn('Эфир',()=>navigateSection('broadcast'))])]:[])]);
     extra.open=judgeToolsOpen;
     extra.ontoggle=()=>{
      if(!extra.isConnected||extra.open===judgeToolsOpen||busy||stopped)return;
      judgeToolsOpen=extra.open;draw();body.querySelector('.vp-judge-more>summary')?.focus({preventScroll:true});
     };
     judgeExtra=extra;body.append(extra);
     if(judgeToolsOpen){
      extra.append(controls);if(rehearsalControls)extra.append(rehearsalControls);
      extra.append(el('details',{class:'vp-match-more cs-judge-record'},[el('summary',{text:'Локальная запись и эфир'}),
       el('small',{'data-live-record-copy':''})]));updateBroadcast();
      if(last)extra.append(el('div',{class:'vp-last-event',text:'Последнее: '+eventText(d,last)}));
     }
    }else body.append(sanctions());
    if(last&&!judgeMode){
     const rows=liveHistoryEntries(d.events,s.timeline).slice(-3).reverse();
     const openHistory=btn('Вся история',()=>navigateSection('events'),'wide');
     (neutralInfo||body).append(el('section',{class:'card-block vp-stack vp-recent-history','aria-label':'Последние события'},[
      el('h3',{text:'Последние события'}),el('ol',{},rows.map(({x,index})=>el('li',{},[
       el('span',{class:'vp-recent-event-score',text:x.score}),el('span',{class:'vp-recent-event-text',text:eventText(d,x)}),
       Number.isInteger(index)?el('button',{type:'button',class:'btn vp-recent-edit','aria-label':'Уточнить розыгрыш при счёте '+x.score,text:'Уточнить',onclick:()=>navigateSection('events',index)}):null
      ]))),openHistory]));
    }
    const libre=V.legalLiberoActions(d,s);
    if(judgeMode)landscapeBench.classList.add('cs-judge-bench');
    else landscapeBench.classList.add('vp-bench-open');
    if(courtFix){
     const current=courtFix;
     showOverlay(courtCorrectionPanel(d,s,current,legalCourtSides,side=>{
      courtFix={side,lineup:[...(side==='ours'?s.lineup:s.awayLineup)]};draw();
     },lineup=>{
      if(drawEpoch===renderEpoch&&courtFix===current)perform({type:'courtFix',side:current.side,lineup},()=>{courtFix=null;});
     },cancel));
     return;
    }
    if(benchOpen){
     const area=el('section',{class:'vp-attribution vp-player-overlay','aria-label':'Замены и либеро'},[el('h3',{text:'Замены и либеро'}),p('Выберите уходящего игрока, затем допустимого запасного. Счёт не меняется.')]);
     for(const side of sides){const line=side==='ours'?s.lineup:s.awayLineup;const choices=line.map((id,i)=>({id,zone:i+1,n:V.legalSubstitutions(d,s,side,id).length})).filter(x=>x.n);area.append(el('strong',{text:sideName(d,side)+' · '+s.subCounts[side]+'/'+V.matchLimits(d).substitutions}),choices.length?el('div',{class:'vp-actions vp-author-grid'},choices.map(x=>el('button',{type:'button',class:'btn','data-sub-out':x.id,onclick:()=>choose(side,x.id)},[el('strong',{text:name(d,side,x.id)}),el('small',{text:'P'+x.zone+' · '+x.n+' вариант(а)'})]))):p('Допустимых обычных замен нет.'));}
     if(V.liberoIds(d).length){area.append(el('strong',{text:s.liberoId?'На площадке: '+name(d,'ours',s.liberoId)+' вместо '+name(d,'ours',s.liberoFor):'Либеро вне площадки'}));if(V.liberoIntervalPending(d,s))area.append(p('До следующего розыгрыша требуется судейское исключение.'));for(const action of libre)area.append(liberoActionButton(d,s,action,liberoChange));}
     area.append(btn('Отмена',cancel,'wide'));showOverlay(area);return;
    }
    if(reviewThreshold&&!judgeMode&&!s.activeTimeout){
     const review=teachLiveReview(s.timeline,{set,threshold:reviewThreshold});
     if(review.runKey){
      const first=!seenLiveReviews.has(review.runKey);
      if(first){seenLiveReviews.add(review.runKey);if(seenLiveReviews.size>50)seenLiveReviews.delete(seenLiveReviews.values().next().value);}
      const reasons=Object.entries(review.counts).filter(([,n])=>n>0).map(([k,n])=>liveLossLabels[k]+': '+n);
      body.append(el('section',{class:'vp-run-note','aria-label':'TeachAI Live',...(first?{role:'status'}:{})},[
       el('strong',{text:'TeachAI Live · '+review.streak+' проигранных подряд'}),
       p('Последние '+review.sample+' розыгрышей · '+reasons.join(' · ')),
       p(review.advice?review.advice.text+' Основание: '+review.advice.count+' из '+review.advice.lost+' потерь.':'Нет одной подтверждённой повторяющейся причины.'),
       p(s.timeouts.ours<V.matchLimits(d).timeouts?'Тайм-аут доступен. Решение за тренером.':'Лимит тайм-аутов исчерпан.')
      ]));
     }
    }
    if(selected){
     const {side,id:out}=selected,zone=courtState[side].indexOf(out)+1;
     const candidates=V.legalSubstitutions(d,s,side,out),reserve=candidates.find(p=>p.id===selected.reserve);
     const pair=d.substitutionMode==='paired'?s.substitutionState[side].pairs.find(p=>p.reserve===out&&!p.returned):null;
     const playerStats=s.sides[side].stats[out]||{},limit=V.matchLimits(d).substitutions;
     const reason=s.subCounts[side]>=limit?'Лимит обычных замен исчерпан.':V.liberoIds(d).includes(out)?'Замену либеро оформите отдельно по регламенту.':'По текущему составу и регламенту подходящих запасных нет.';
     const area=el('section',{class:'vp-attribution vp-player-overlay','aria-label':'Действия игрока'},[
      el('h3',{text:name(d,side,out)}),
      zone?p(sideName(d,side)+' · Зона P'+zone):null,
      p('Обычные замены: '+s.subCounts[side]+'/'+limit),
      candidates.length?el('div',{class:'vp-actions vp-author-grid vp-sub-grid'},candidates.map(p=>el('button',{type:'button',class:'btn'+(reserve?.id===p.id?' primary':''),'data-sub-in':p.id,'aria-pressed':String(reserve?.id===p.id),onclick:()=>{
       if(busy||blocked||drawEpoch!==renderEpoch)return;
       selected={side,id:out,reserve:p.id};draw();
      }},[el('strong',{text:p.number==null?'—':'№'+p.number}),el('span',{text:p.name}),el('small',{text:pair?'Вернуть стартового':'Выпустить'})]))):p(reason),
      reserve?el('div',{class:'vp-stack'},[p(name(d,side,out)+' → '+playerLabel(reserve)+(zone?' · P'+zone:'')),btn('Подтвердить замену',()=>{if(drawEpoch===renderEpoch)perform({type:'sub',side,out,in:reserve.id},()=>{selected=null;benchOpen=false;});},'primary wide')]):null,
      el('details',{class:'vp-match-more'},[el('summary',{text:'Статистика игрока'}),p('Очки: '+(playerStats.points||0)+' · Ассисты: '+(playerStats.assists??'—')+' · Баллы: '+((playerStats.points||0)+(playerStats.assists||0))+' · Ошибки: '+(playerStats.errors||0)),el('p',{},['На площадке: ',el('strong',{'data-court-time':out,'data-court-side':side,text:courtTimeLabel(V.courtTime(s,Date.now()).measured?V.courtTime(s,Date.now()).players[side][out]||0:null)})]),p('Атаки: '+(playerStats.attackKills||0)+' · Скидки: '+(playerStats.tipKills||0)+' · Блоки: '+(playerStats.blocks||0)+' · Эйсы: '+(playerStats.aces||0))])]);
     if(side==='ours'&&V.liberoIds(d).length){
      const actions=libre.filter(a=>selected.id===s.liberoId||a.event.for===selected.id&&s.liberoFor===null);
      if(actions.length&&V.liberoIntervalPending(d,s))area.append(p('До следующего розыгрыша требуется судейское исключение.'));
      for(const action of actions)area.append(liberoActionButton(d,s,action,liberoChange));
     }
     area.append(btn('Отмена',()=>{selected=null;draw();},'wide'));showOverlay(area);return;
    }
   }
   if(!judgeMode&&!pointDraft&&d.events.at(-1)?.type==='rally'){
    const details=el('details',{class:'vp-match-more'},[el('summary',{text:'Детали последнего очка'}),btn('Уточнить последнее очко',()=>begin(last.side,true),'wide')]);body.append(details);details.open=detailOpen;details.ontoggle=()=>{detailOpen=details.open;};
    if(last?.type==='rally'){const editor=observationEditor(d,last,items=>perform({type:'observations',observations:items},()=>{detailOpen=true;observationOpen=true;}));editor.open=observationOpen;editor.ontoggle=()=>{observationOpen=editor.open;};details.append(editor);}
    if(last&&V.canAssist(last.kind)&&last.player){
     const assistant=select([['','Без отметки'],...positionedPlayers(d,last.before.lineups,last.side).filter(p=>p.id!==last.player).map(p=>[p.id,positionLabel(p)])],last.assist||'');
     details.append(field('Ассист · автор передачи',assistant),btn('Сохранить ассист',()=>perform({type:'editRally',index:d.events.length-1,patch:{assist:assistant.value||null}},()=>{detailOpen=true;}),'wide'));
    }
    if(last&&V.secondaryKind(last.kind)){
     const losing=last.side==='ours'?'theirs':'ours',kind=V.secondaryKind(last.kind),players=positionedPlayers(d,last.before.lineups,losing);
     const extra=select([['','Не указана'],...players.map(p=>[p.id,positionLabel(p)])],last.secondary?.player||'');
     details.append(field(V.reasons[kind]+' · '+sideName(d,losing),extra),btn('Сохранить дополнительную ошибку',()=>perform({type:'secondary',player:extra.value||null}),'wide'),p('Не меняет счёт и не дублирует причину очка. Указывайте только явно замеченную ошибку.'));
    }
    if(last&&V.canPlace(last.kind)){
      details.append(p('Зона завершения на площадке принимающей команды'),el('div',{class:'vp-heat-net',text:'СЕТКА'}),el('div',{class:'vp-heat-grid'},[4,3,2,5,6,1].map(z=>el('button',{type:'button',class:'btn vp-heat-entry'+(last.placement===z?' primary':''),'aria-pressed':String(last.placement===z),'data-zone':z,text:'P'+z,onclick:()=>perform({type:'placement',zone:z})}))),btn('Убрать зону',()=>perform({type:'placement',zone:null}),'wide'));
    }
   }
  }
  if(pointDraft||active&&judgeMode&&!judgeToolsOpen)return;
  if(!judgeMode&&section==='match'&&!s.activeTimeout&&!s.finished&&!s.setEnded){
   const cadence=select([[0,'Отключены'],[4,'После 4 потерь'],[6,'После 6 потерь'],[8,'После 8 потерь']],reviewThreshold);
   cadence.setAttribute('aria-label','Частота подсказок TeachAI');
   cadence.onchange=()=>{reviewThreshold=Number(cadence.value);reviewSettingsOpen=true;try{localStorage.setItem(reviewKey,String(reviewThreshold));}catch{}draw();body.querySelector('[aria-label="Частота подсказок TeachAI"]')?.focus();};
   const comparison=reviewThreshold?teachTimeoutComparison(s.timeline,{set}):null;
   const summary=comparison?el('section',{class:'vp-stack','aria-label':'До и после тайм-аута'},[
    p('До и после последнего нашего тайм-аута · окно '+comparison.window+' мячей'),
    p('До: '+comparison.before.won+' из '+comparison.before.played+' · после: '+comparison.after.won+' из '+comparison.after.played),
    p(comparison.delta===null?'Неполное окно: сравнение не рассчитано.':'Изменение выигранных мячей: '+(comparison.delta>0?'+':'')+comparison.delta+'. Это не доказательство эффекта тайм-аута.')
   ]):null;
   const settings=el('details',{class:'vp-match-more'},[el('summary',{text:'Настройки TeachAI Live'}),field('Частота подсказок',cadence),p('Настройка влияет только на локальные подсказки, не на счёт, запись розыгрышей или таймер.'),summary]);
   settings.open=reviewSettingsOpen;settings.ontoggle=()=>{reviewSettingsOpen=settings.open;};body.append(settings);
  }
  if(section==='match'&&!s.activeTimeout&&!s.finished){
   const consent=el('input',{type:'checkbox'});consent.checked=keyboard.enabled;
   const opts=[...Array.from({length:26},(_,i)=>'Key'+String.fromCharCode(65+i)),...Array.from({length:10},(_,i)=>'Digit'+i)];
   const error=el('p',{role:'status'});
   const controls=Object.entries(liveShortcutLabels).map(([action,label])=>{
    const pick=select(opts.map(code=>[code,liveShortcutLabel(code)]),keyboard.bindings[action]);pick.setAttribute('aria-label','Клавиша: '+label);
    pick.onchange=()=>{
     if(Object.entries(keyboard.bindings).some(([k,code])=>k!==action&&code===pick.value)){
      error.textContent='Клавиша '+liveShortcutLabel(pick.value)+' уже занята. Выберите другую.';pick.value=keyboard.bindings[action];return;
     }
     saveKeyboard({enabled:keyboard.enabled,bindings:{...keyboard.bindings,[action]:pick.value}});error.textContent='';
    };
    return field(label,pick);
   });
   consent.onchange=()=>{saveKeyboard({enabled:consent.checked,bindings:keyboard.bindings});error.textContent='';};
   const settings=el('details',{class:'vp-match-more'},[el('summary',{text:'Горячие клавиши LIVE'}),el('label',{class:'field cs-live-keyboard-toggle'},[consent,el('span',{text:'Включить горячие клавиши матча'})]),
    p('Клавиши привязаны к физическим буквам, независимо от раскладки. Очко следует за показанной стороной. При открытом диалоге, в текстовом поле или при удержании клавиши повторного действия нет.'),
    ...controls,error,btn('Вернуть стандартные клавиши',()=>{saveKeyboard({enabled:keyboard.enabled,bindings:{...defaultLiveShortcuts}});keyboardOpen=true;draw();body.querySelector('[aria-label="Клавиша: Очко слева"]')?.focus();},'wide')]);
   settings.open=keyboardOpen;settings.ontoggle=()=>{if(settings.isConnected)keyboardOpen=settings.open;};(judgeExtra||body).append(settings);
  }
  const undo=btn('Отменить последнее событие',()=>{if(d.events.length)perform(null,()=>{selected=null;pointDraft=null;});},'wide');undo.disabled=!d.events.length;undo.setAttribute('data-live-undo-key','');
  if(!active){if(section==='match')(body.querySelector('.cs-break-results')||body.querySelector('.vp-match-head')).append(undo);else if(section!=='broadcast')body.append(undo);}
  const liveColors=colorFields(palette,d.boardLogos);
  const saveColors=btn('Сохранить оформление',async()=>{if(busy||blocked||stopped)return;busy=true;saveColors.disabled=true;try{d=await (rehearsal?rehearsal.colors(d.id,d.revision,liveColors.get(),liveColors.getLogos()):C.changeLiveColors(d.id,d.revision,liveColors.get(),liveColors.getLogos()));publish();draw();}catch(e){toast(e.message);}finally{busy=false;saveColors.disabled=false;}},'wide');
  const wakeBtn=btn(wake.enabled?'Экран: не выключать':'Экран: обычный режим',async()=>{if(busy)return;wakeBtn.disabled=true;const requested=!wake.enabled;const enabled=await wake.toggle();wakeBtn.textContent=enabled?'Экран: не выключать':'Экран: обычный режим';wakeBtn.setAttribute('aria-pressed',String(enabled));wakeBtn.disabled=false;if(requested&&!enabled)toast('Не удалось удерживать экран. Проверьте настройки браузера или энергосбережение.');},'wide');wakeBtn.setAttribute('aria-pressed',String(wake.enabled));
  const publicInfo=rehearsal?{data:{enabled:false}}:Portal.portalInfo(d.teamId),paused=publicInfo.data.publisherPaused||publicInfo.conflict,publicActive=!paused&&publicInfo.data.activeId===d.id;
  const serverCheck=el('div',{class:'vp-stack','aria-live':'polite'}),verify=btn('Сверить счёт с сайтом',async()=>{if(busy||stopped)return;verify.disabled=true;try{const info=await Portal.inspectPortal(d.teamId,d);serverCheck.replaceChildren(p(info.match?'Сайт: партия '+info.match.set+' · '+info.match.score.ours+':'+info.match.score.theirs+' · '+info.match.opponent:'На сайте нет матча'),p(info.matches===true?'Публичный счёт и доступные события совпадают.':info.matches===false?'Опубликованный счёт или доступные события отличаются.':'Сравнение активного матча недоступно.'),p('Обновлено: '+(info.updatedAt==null?'—':new Date(info.updatedAt).toLocaleTimeString('ru-RU'))+' · '+(info.pending?'есть ожидающая отправка':'нет ожидающих изменений')));}catch(e){serverCheck.replaceChildren(p(e.message));}finally{verify.disabled=false;}},'wide');
  const menu=el('details',{class:'vp-match-more'},[el('summary',{text:'Управление матчем · черновик сохранён'}),
   publicInfo.data.enabled?el('div',{class:'vb-stack'},[p(paused?'Отправка счёта остановлена или конфликтует':publicActive?'Трансляция этого матча включена':'Этот матч не опубликован'),el('p',{class:'vp-portal-live-status',role:'status',text:publicInfo.status}),publicInfo.connected?verify:null,serverCheck,publicInfo.connected&&!paused?btn('Повторить ожидающую отправку',()=>{if(busy||blocked||stopped)return;try{if(!Portal.retryPortal(d.teamId))toast('Нет ожидающей отправки или обмен уже выполняется');}catch(e){toast(e.message);}},'wide'):null,paused?btn('Принять управление LIVE',async()=>{if(busy||blocked||stopped)return;busy=true;try{const current=await readCurrent();if(!current||current.revision!==d.revision)throw Error('Черновик изменился. Восстановите матч.');const preview=await Portal.previewPortalHandoff(d.teamId,d);if(!await ui.confirmDialog({title:'Продолжить LIVE на этом устройстве?',text:preview.opponent+' · партия '+preview.set+' · '+preview.score.ours+':'+preview.score.theirs+'. Совпадает публичный счёт и доступные '+preview.events+' розыгрышей. Убедитесь, что предыдущее устройство остановило отправку, другие вкладки закрыты и у вас полный локальный черновик. Это не блокировка другого устройства.',ok:'Принять'}))return;const latest=await readCurrent();if(stopped||!latest||latest.revision!==d.revision)throw Error('Черновик изменился. Повторите передачу управления.');await Portal.continuePortalHandoff(d.teamId,d,preview.etag,{confirmed:true});draw();}catch(e){toast(e.message);}finally{busy=false;}},'primary wide'):btn(publicActive?'Остановить публичную трансляцию':'Начать публичную трансляцию',async()=>{if(busy)return;if(!await ui.confirmDialog({title:publicActive?'Остановить трансляцию?':'Начать публичную трансляцию?',text:publicActive?'Счёт останется в локальном журнале.':'Публичная страница покажет счёт и разрешённые события этого матча.',ok:publicActive?'Остановить':'Начать'}))return;try{if(publicActive)Portal.stopPortalMatch(d.teamId);else publish({start:true});draw();}catch(e){toast(e.message);}},'wide'),publicActive?btn('Передать управление · остановить отправку',async()=>{if(busy)return;if(!await ui.confirmDialog({title:'Приостановить отправку счёта?',text:'Последний счёт останется на сайте. На этом устройстве все публичные записи будут заблокированы до явного возобновления. Локальный матч сохранится. Закройте другие вкладки TeachApp на этом устройстве. На другом устройстве требуется тот же полный черновик.',ok:'Остановить отправку'}))return;try{Portal.pausePortalPublisher(d.teamId);draw();}catch(e){toast(e.message);}},'wide'):null]):p(rehearsal?'ТЕСТ: отдельная тестовая ссылка не влияет на реальную трансляцию. Отдельное локальное табло доступно.':'Публичная страница выключена. Настройте её в центре матчей.'),
   !rehearsal&&!s.finished?btn('Экспорт защищённого черновика',async()=>{
    if(busy||blocked||stopped)return;busy=true;
    try{
     const revision=d.revision;
     const info=Portal.portalInfo(d.teamId);
     if((info.data.activeId===d.id||info.data.activeId==='match_'+Date.parse(d.startedAt))&&!info.data.publisherPaused)throw Error('Сначала приостановите отправку на этом устройстве');
     if(!await ui.confirmDialog({title:'Передать защищённый черновик?',text:'Остановите запись матча на исходном устройстве. На новом устройстве должны совпадать команда и игроки. Передайте пароль отдельно от файла.',ok:'Продолжить'}))return;
     const password=await ui.promptDialog({title:'Пароль черновика',text:'Не менее 12 символов.',password:true,ok:'Далее'});if(password===null)return;
     const again=await ui.promptDialog({title:'Повторите пароль',password:true,ok:'Экспортировать'});if(again===null)return;if(password!==again||password.length<12)throw Error('Пароли не совпадают или слишком короткие');
     if(stopped||d.revision!==revision)throw Error('Черновик изменился');
     const value=await makeDraftTransfer(d.id,revision,password);
     const current=await readCurrent();if(stopped||!current||current.revision!==revision)throw Error('Черновик изменился. Повторите экспорт');
     ui.downloadBlob(new Blob([value],{type:'application/json'}),'teachapp-live-draft.json');toast('Черновик подготовлен. Импортируйте его в центре матчей на другом устройстве.');
    }catch(e){toast(e.message);}finally{busy=false;}
   },'wide'):null,
   wake.supported?wakeBtn:p('Удержание экрана недоступно в этом браузере.'),btn('Зрительское табло · отдельное окно',spectatorOpen,'wide'),p('Только счёт и команды. При выходе показывается последний счёт.'),liveColors.node,saveColors,
   p('Замены: '+(d.substitutionMode==='paired'?'парные':'упрощённые')+' · Событий: '+d.events.length),
   btn('Выйти · черновик сохранён',leaveMatch,'wide'),
   btn('Удалить черновик',async()=>{if(busy||blocked||stopped||!await ui.confirmDialog({title:'Удалить черновик?',text:'Вся история этого матча будет удалена.',ok:'Удалить',danger:true}))return;if(busy||blocked||stopped)return;busy=true;try{if(rehearsal)await clearTest();await (rehearsal?rehearsal.discard(d.id,d.revision):C.discardLiveMatch(d.id,d.revision));publish({discard:true});stop();ui.closeCoachWorkspace({restore:false});back();}catch(e){toast(e.message);}finally{busy=false;}},'wide')]);
  if(section==='broadcast')menu.open=true;
  if(section==='match'||section==='broadcast')(judgeExtra||body).append(menu);
 }
 async function leaveMatch(){
  if(busy||stopped)return;
  if(rehearsal&&V.replayDetailed(d).courtClock.running){await perform({type:'clock',running:false});if(V.replayDetailed(d).courtClock.running)return;}
  if(V.replayDetailed(d).courtClock.running&&!await ui.confirmDialog({
   title:'Учёт времени продолжается',
   text:'Время продолжит начисляться текущему составу и после выхода. Чтобы остановить его, вернитесь и нажмите «Пауза времени».',
   ok:'Выйти'
  }))return;
  if(busy||stopped)return;
  stop();ui.closeCoachWorkspace({restore:false});back();
 }
 draw();const sheet=ui.openCoachWorkspace('live',body,{fullHeight:true,match:true,onBack:leaveMatch,onClose:()=>stop(),canNavigate:()=>!busy&&!clockState.activeTimeout});
 if(!sheet){stop();return;}
 updateWorkspaceScore(clockState);
 window.addEventListener('keydown',onLiveKey);syncTimeoutView(clockState,clockState.setEnded?clockState.sets.length:clockState.sets.length+1);marker=rememberLive(d,!!rehearsal);
 if(!rehearsal)void C.listLineups(d.teamId).then(rows=>{if(!stopped){matchTemplates=rows;nextDraft?.fillTemplates?.();}}).catch(e=>{if(!stopped)toast('Шаблоны: '+e.message);});
 if(typeof MutationObserver==='function'){observer=new MutationObserver(()=>{if(!body.isConnected||!sheet.classList.contains('show'))stop();});observer.observe(sheet,{childList:true,attributes:true,attributeFilter:['class']});}
}
function liberoActionButton(d,s,action,change){
 const e=action.event,label=e.for===null?'Вернуть основного · '+name(d,'ours',s.liberoFor):s.liberoFor!==null?'Сменить либеро · '+name(d,'ours',e.player):'P'+action.zone+' · '+name(d,'ours',e.player)+' вместо '+name(d,'ours',e.for);
 return el('button',{type:'button',class:'btn wide','data-libero-action':e.for===null?'return':e.player,'data-libero-for':e.for||'',text:label+(action.exception?' · исключение':''),onclick:()=>change(e)});
}
function table(headers,rows){
 return el('div',{class:'vp-table'},[el('table',{},[el('thead',{},[el('tr',{},headers.map(t=>el('th',{text:String(t)})))]),el('tbody',{},rows.map(row=>el('tr',{},row.map(t=>el('td',{text:String(t??'—')})))))])]);
}
function section(title,...children){return el('section',{class:'vp-report-section'},[el('h3',{text:title}),...children]);}
// Timeline contains derived events too. Match a rally to its persisted
// index; a substitution, side switch, or undo must not shift the edit target.
export function liveHistoryEntries(events,timeline){
 const rallyIndexes=events.flatMap((event,index)=>event.type==='rally'?[index]:[]);
 let rally=0;
 return timeline.map(x=>({x,index:x.type==='rally'?rallyIndexes[rally++]??null:null}));
}
function courtCorrectionPanel(d,s,draft,allowed,changeSide,save,close){
 const {side}=draft,fixed=side==='ours'&&s.liberoFor!==null?s.lineup.indexOf(s.liberoFor):-1;
 const options=draft.lineup.map(id=>[id,name(d,side,id)]);
 const sidePick=select(allowed.map(k=>[k,sideName(d,k)]),side);sidePick.setAttribute('aria-label','Команда для исправления');
 sidePick.onchange=()=>changeSide(sidePick.value);
 const report=el('div',{class:'vp-stack','data-court-fix-preview':'',role:'status'});
 const ok=btn('Подтвердить расстановку',()=>{if(!ok.disabled)save([...draft.lineup]);},'primary wide');
 const cells=draft.lineup.map((id,index)=>{
  const pick=select(options.filter(([key])=>fixed===index||fixed<0||key!==s.liberoFor),id);pick.disabled=fixed===index;
  pick.setAttribute('aria-label','Исправление P'+(index+1));
  pick.onchange=()=>{
   const other=draft.lineup.indexOf(pick.value);
   if(other>=0&&other!==fixed&&index!==fixed)[draft.lineup[index],draft.lineup[other]]=[draft.lineup[other],draft.lineup[index]];
   fill();
  };
  return pick;
 });
 function fill(){
  cells.forEach((pick,index)=>{pick.value=draft.lineup[index];});
  try{
   const {moved}=V.courtCorrectionPlan(s,side,draft.lineup);ok.disabled=!moved.length;
   report.replaceChildren(...(moved.length?moved.map(({zone,from,to})=>p('P'+zone+': '+name(d,side,from)+' → '+name(d,side,to))):[p('Расстановка пока не менялась.')]));
  }catch(error){ok.disabled=true;report.replaceChildren(p(error.message));}
 }
 fill();
 return el('section',{class:'vp-attribution vp-court-fix','aria-label':'Исправление расстановки'},[
  el('h3',{text:'Исправить расстановку'}),p('Переставьте игроков, которые уже на площадке. Выбор занятого места меняет двух игроков местами. Счёт, подача и лимит замен не меняются.'),
  field('Команда',sidePick),fixed>=0?p('Игрок в зоне P'+(fixed+1)+' сейчас заменён либеро; эту зону нельзя переставить.'):null,
  el('div',{class:'vp-court-fix-zones'},cells.map((pick,i)=>field('P'+(i+1),pick))),report,ok,btn('Отмена',close,'wide')]);
}
function eventText(d,x){
 if(x.type==='clock')return x.running?'Запуск / возобновление времени':'Пауза игрового времени';
 if(x.type==='rally')return sideName(d,x.side)+' · '+V.reasons[x.kind]+' · '+name(d,x.actor,x.player)+(x.assist?' · ассист: '+name(d,x.side,x.assist):'')+(x.placement?' · зона '+x.placement:'')+(x.ending==='clean'?' · в чистое поле':x.ending==='error'&&!x.secondary?' · '+V.reasons[V.secondaryKind(x.kind)]+' (игрок неизвестен)':'')+(x.secondary?' · '+V.reasons[x.secondary.kind]+': '+name(d,x.side==='ours'?'theirs':'ours',x.secondary.player):'')+(x.observations?.length?' · успешных действий: '+x.observations.length:'');
 if(x.type==='sub')return sideName(d,x.side)+' · замена '+name(d,x.side,x.out)+' → '+name(d,x.side,x.in)+' · P'+x.zone;
 if(x.type==='timeout')return sideName(d,x.side)+' · тайм-аут '+x.number;
 if(x.type==='timeoutEnd')return sideName(d,x.side)+' · тайм-аут завершён';
 if(x.type==='libero')return d.teamName+' · '+(x.for?'Либеро '+name(d,'ours',x.player||d.libero)+' вместо '+name(d,'ours',x.for):'Возвращение основного игрока')+(x.exception?' · исключение: '+x.exception:'');
 if(x.type==='changeEnds')return 'Фактическая смена сторон';
 if(x.type==='courtFix')return sideName(d,x.side)+' · исправление расстановки · '+x.moved.map(({zone,from,to})=>'P'+zone+': '+name(d,x.side,from)+' → '+name(d,x.side,to)).join('; ');
 if(x.type==='sanction')return sideName(d,x.side)+' · '+V.sanctionTypes[x.category]+(x.player?' · '+name(d,x.side,x.player):'')+(x.note?' · '+x.note:'');
 return x.type;
}
function placementBlock(d,s,side,kind){
 const a=V.placementSummary(s.timeline,side,kind),max=Math.max(1,...a.zones);
 return section(sideName(d,side)+' · '+(kind==='ace'?'Направления эйсов':'Направления результативных атак'),
   p('Зона на стороне принимающей команды. Указано '+a.known+' из '+a.total+' · без зоны '+a.unknown+'. Не включает подачи или атаки, продолжившие розыгрыш.'),
   el('div',{class:'tactical-grid'},[4,3,2,5,6,1].map(z=>el('div',{class:'tactical-cell'},[el('small',{text:'Зона '+z}),el('strong',{text:a.zones[z-1]}),el('progress',{max,value:a.zones[z-1],'aria-label':'Зона '+z+' · '+a.zones[z-1]})]))));
}
function historyRallyEditor(d,event,index,save,close,correct){
 const kinds=V.rallyReasonOptions(event.side,event.before.serve);
 if(!kinds.includes(event.kind))kinds.push(event.kind);
 const reason=select(kinds.map(k=>[k,V.reasons[k]]),event.kind),player=select([],''),zone=select([['','Не указана'],...Array.from({length:6},(_,i)=>[i+1,'P'+(i+1)])],event.placement??''),defender=select([],''),assist=select([],''),ending=select(Object.entries(V.rallyEndings),'unknown');
 reason.setAttribute('aria-label','Причина розыгрыша');
 const losing=event.side==='ours'?'theirs':'ours';
 function fill(){
  const k=reason.value,changed=k!==event.kind;
  player.replaceChildren(el('option',{value:'',text:'Без автора'}),...V.rallyCandidates(d,event.before.lineups,event.before.serve,event.side,k).map(p=>el('option',{value:p.id,text:positionLabel(p)})));
  if(!changed&&event.player&&[...player.options].some(o=>o.value===event.player))player.value=event.player;
  zone.disabled=!V.canPlace(k);zone.value=changed?'':String(event.placement??'');
  defender.replaceChildren(el('option',{value:'',text:'Не указана'}),...positionedPlayers(d,event.before.lineups,losing).map(p=>el('option',{value:p.id,text:positionLabel(p)})));
  ending.disabled=!V.secondaryKind(k);ending.value=changed?'unknown':event.ending||(event.secondary?'error':'unknown');defender.disabled=ending.disabled||ending.value!=='error';defender.value=changed?'':event.secondary?.player||'';
  fillAssist(changed?'':event.assist||'');
 }
 function fillAssist(value=''){const old=value;assist.replaceChildren(el('option',{value:'',text:'Без отметки'}),...positionedPlayers(d,event.before.lineups,event.side).filter(p=>p.id!==player.value).map(p=>el('option',{value:p.id,text:positionLabel(p)})));assist.disabled=!V.canAssist(reason.value)||!player.value;assist.value=!assist.disabled&&[...assist.options].some(o=>o.value===old)?old:'';}
 player.onchange=()=>fillAssist(assist.value);reason.onchange=fill;ending.onchange=()=>{defender.disabled=ending.value!=='error';if(defender.disabled)defender.value='';};fill();
 const correction=el('details',{class:'vp-match-more'},[el('summary',{text:'Исправить команду, получившую очко'}),p('Меняет счёт и переходы. Детали только выбранного розыгрыша будут сброшены до очка без автора. Остальные события не переписываются.')]);
 const preview=el('div',{class:'vp-stack','data-rally-correction':'',role:'status'}),winner=event.side==='ours'?'theirs':'ours';
 correction.append(btn('Предпросмотр: очко '+sideName(d,winner),()=>{preview.replaceChildren();try{const {before,after}=V.previewRallyCorrection(d,index,winner);const fmt=x=>x.sets.map(score).join(', ')||'—';preview.append(p('Текущий счёт: '+score(before.score)+' → '+score(after.score)+' · завершённые партии: '+fmt(before)+' → '+fmt(after)),p('Подача: '+sideName(d,before.serve)+' → '+sideName(d,after.serve)+'. Проверьте фактические переходы и составы.'),...sides.map(side=>p(sideName(d,side)+': '+shown(d,after)[side].map((id,i)=>'P'+(i+1)+' '+name(d,side,id)).join(' · '))),btn('Подтвердить исправление счёта',()=>correct(winner),'primary wide'));}catch(e){preview.append(p(e.message));}},'wide'),preview);
 const patch=()=>({kind:reason.value,player:player.value||null,assist:!assist.disabled&&assist.value?assist.value:null,
  placement:!zone.disabled&&zone.value?Number(zone.value):null,ending:ending.disabled?null:ending.value,
  secondary:!defender.disabled&&defender.value?{kind:V.secondaryKind(reason.value),player:defender.value}:null});
 const attribution=el('div',{class:'vp-stack','data-rally-attribution-preview':'',role:'status'});
 const apply=btn('Сохранить уточнение',()=>{if(!apply.disabled)save(patch());},'primary wide');
 const explain=()=>{
  try{
   const r=V.previewRallyAttribution(d,index,patch());
   const counts=x=>x.points+' оч. / '+x.assists+' асс. / '+x.errors+' ош.';
   const effectiveEnding=x=>x.ending??(x.secondary?'error':'unknown');
   const changed=r.before.kind!==r.after.kind||(r.before.player??null)!==(r.after.player??null)||(r.before.assist??null)!==(r.after.assist??null)||
    (r.before.placement??null)!==(r.after.placement??null)||effectiveEnding(r.before)!==effectiveEnding(r.after)||r.before.secondary?.player!==r.after.secondary?.player;
   apply.disabled=!changed;
   attribution.replaceChildren(p(changed?'Предпросмотр: '+V.reasons[r.before.kind]+' → '+V.reasons[r.after.kind]+'. Счёт '+score(r.score)+' и подача не меняются.':'Пока без изменений.'),
    ...r.changes.map(x=>p(name(d,x.side,x.id)+': '+counts(x.from)+' → '+counts(x.to))));
  }catch(e){apply.disabled=true;attribution.replaceChildren(p('Уточнение не сохранено: '+e.message));}
 };
 for(const control of [reason,player,zone,defender,assist,ending])control.addEventListener('change',explain);
 explain();
 const node=section('Редактирование · сет '+event.set+' · '+event.score,p('Команда, получившая очко: '+sideName(d,event.side)+'. Позиции показаны по расстановке на момент этого розыгрыша. Уточнение не меняет счёт.'),
  field('Причина',reason),field('Автор',player),field('Ассист · автор передачи',assist),field('Зона завершения',zone),field('Завершение розыгрыша',ending),field('Дополнительная ошибка соперника',defender),attribution,apply,
 correction,observationEditor(d,event,items=>save({observations:items})),touchEditor(d,event,(touches,captureComplete)=>save({touches,captureComplete})),btn('Отмена',close,'wide'));
 return node;
}
function touchEditor(d,event,save){
 const items=structuredClone(event.touches||[]),side=select(sides.map(x=>[x,sideName(d,x)]),event.before.serve),player=select([],''),action=select(Object.entries(touchActions),'serve'),quality=select(Object.entries(touchQuality),'unknown'),result=select(Object.entries(touchResults),'continue'),zone=select([['','Не указана'],...Array.from({length:6},(_,i)=>[i+1,'P'+(i+1)])],'');
 const direction=select([['','Не указано'],...Object.entries(attackDirections)],''),originZone=select([['','Не указана'],...Array.from({length:6},(_,i)=>[i+1,'P'+(i+1)])],'');
 const directionField=field('Тип направления атаки',direction),originField=field('Исходная зона атаки',originZone);
 action.onchange=()=>{directionField.hidden=originField.hidden=action.value!=='attack';};
 action.onchange();
 const complete=el('input',{type:'checkbox'});complete.checked=event.captureComplete===true;
 const rows=el('div',{class:'vp-stack'});const draw=()=>rows.replaceChildren(...items.map((t,i)=>el('div',{class:'vp-observed-row'},[p((i+1)+'. '+name(d,t.side,t.player)+' · '+touchActions[t.action]+' · '+touchQuality[t.quality]+' · '+touchResults[t.result]+(t.originZone?' · старт P'+t.originZone:'')+(t.zone?' · цель P'+t.zone:'')+(t.direction?' · '+attackDirections[t.direction]:'')),btn('Удалить',()=>{items.splice(i,1);complete.checked=false;draw();})])));
 const fill=()=>player.replaceChildren(el('option',{value:'',text:'Выберите игрока'}),...positionedPlayers(d,event.before.lineups,side.value).map(p=>el('option',{value:p.id,text:positionLabel(p)})));side.onchange=fill;fill();draw();
 return section('Последовательность касаний',p('Только фактически наблюдаемые действия. Полную запись отметьте, если записаны все действия от подачи до окончания розыгрыша. Незавершённая запись не участвует в процентах эффективности.'),field('Команда',side),field('Игрок',player),field('Элемент',action),field('Качество',quality),field('Результат',result),field('Зона направления (сторона получателя)',zone),directionField,originField,btn('+ Добавить действие',()=>{if(!player.value||items.length>=60)return toast('Выберите игрока; максимум 60 действий');items.push({side:side.value,player:player.value,action:action.value,quality:quality.value,result:result.value,zone:zone.value?Number(zone.value):null,...(action.value==='attack'&&direction.value?{direction:direction.value}:{}),...(action.value==='attack'&&originZone.value?{originZone:Number(originZone.value)}:{})});direction.value=originZone.value='';complete.checked=false;draw();},'wide'),rows,el('label',{class:'field'},[complete,el('span',{text:'Все действия записаны полностью'})]),btn('Сохранить последовательность',()=>save(structuredClone(items),complete.checked),'primary wide'));
}
function captureBlock(d,s){
 const side=select(sides.map(x=>[x,sideName(d,x)]),'ours'),set=select([[0,'Весь матч'],...Array.from({length:d.bestOf},(_,i)=>[i+1,'Партия '+(i+1)])],0),action=select(Object.entries(touchActions),'serve'),player=select([['','Все игроки']],'');
 const rotation=select([['','Все переходы'],...Array.from({length:6},(_,i)=>[i,'P'+(i+1)])],'');const out=el('div',{class:'vp-stack'});
 const fill=()=>player.replaceChildren(el('option',{value:'',text:'Все игроки'}),...roster(d,side.value).map(p=>el('option',{value:p.id,text:playerLabel(p)})));
 const fmt=m=>m.value==null?'— ('+m.total+' действий)':m.value.toFixed(1)+'% · '+m.n+'/'+m.total;
 function draw(){const options={set:Number(set.value),side:side.value,player:player.value||null},a=captureSummary(s.timeline,options),z=captureZoneSummary(s.timeline,{...options,action:action.value,rotation:rotation.value===''?null:Number(rotation.value)}),max=Math.max(1,...z.zones.map(x=>x.count));
 out.replaceChildren(p('Розыгрыши: '+a.rallies+' · с причиной '+a.reasons+' · с автором '+a.authors+' · с касаниями '+a.touchRallies+' · проверенная полная запись '+a.complete+' · конфликтных '+a.conflicting),table(['Режим','Розыгрыши'],Object.entries(a.modes).map(([k,v])=>[captureModes[k]||'Старые записи',v])),table(['Показатель','По полной выборке'],[['Эффективность атаки (очки − ошибки)',fmt(a.attackEfficiency)],['Эффективность подачи (очки − ошибки)',fmt(a.serveEfficiency)],['Положительный приём',fmt(a.positiveReceive)],['Идеальный приём',fmt(a.perfectReceive)],['Конверсия защиты',fmt(a.defenseConversion)]]),p('Проценты относятся только к непротиворечивым розыгрышам, явно отмеченным как полные. При неизвестном знаменателе или качестве — прочерк. Это не оценка всего матча.'),p('Карта записанных действий: зона известна в '+z.known+' из '+z.total+'; учитываются также частичные записи.'),el('div',{class:'vp-heat-grid'},[4,3,2,5,6,1].map(n=>{const x=z.zones[n-1];return el('div',{class:'vp-heat-cell',style:'--heat:'+(x.count/max)},[el('small',{text:'P'+n}),el('strong',{text:x.count}),el('small',{text:'Очки '+x.point+' · ошибки '+x.error})]);})));
 }side.onchange=()=>{fill();draw()};for(const x of [set,action,player,rotation])x.onchange=draw;fill();draw();return section('Полнота регистрации и расширенная статистика',field('Партия',set),field('Команда',side),field('Игрок',player),field('Действие для карты',action),field('Переход для карты',rotation),out);
}
function observationEditor(d,event,save){
 const items=[...(event.observations||[])],side=select(sides.map(x=>[x,sideName(d,x)]),event.before.serve==='ours'?'theirs':'ours'),kind=select([['serve','Приём подачи · мяч остался в игре'],['attack','Защита от атаки'],['tip','Защита от скидки'],['defense','Защита без уточнения']],'serve'),person=select([],'');
 function fill(){person.replaceChildren(el('option',{value:'',text:'Выберите игрока'}),...positionedPlayers(d,event.before.lineups,side.value).map(p=>el('option',{value:p.id,text:positionLabel(p)})));}
 side.onchange=fill;fill();
 const node=el('details',{class:'vp-match-more'},[el('summary',{text:'Успешные приёмы и защита · '+items.length}),p('Запишите только наблюдавшиеся мячи, которые остались в игре. Игроки — до перехода. Можно отметить несколько защитных действий.'),
 field('Команда',side),field('Действие',kind),field('Игрок',person),btn('Добавить успешное действие',()=>{if(!person.value)return toast('Выберите игрока');save([...items,{side:side.value,kind:kind.value,player:person.value}]);},'wide'),
 ...items.map((x,i)=>el('div',{class:'vp-observed-row'},[p(sideName(d,x.side)+' · '+name(d,x.side,x.player)+' · '+V.scoutTypes[x.kind]),btn('Удалить',()=>save(items.filter((_,j)=>i!==j)))]))]);
 return node;
}
export function tacticalDirectionPanel(timelines,side='theirs',set=0){
 const originSide=select([['ours','Наша команда'],['theirs','Соперник']],side==='theirs'?'ours':'theirs');
 const kind=select([['serve','Подача'],['attack','Атака']],'serve'),min=select([[5,'5 попыток'],[10,'10 попыток'],[20,'20 попыток']],5),out=el('div',{class:'vp-stack'});
 originSide.setAttribute('aria-label','Подаёт или атакует');kind.setAttribute('aria-label','Элемент');
 const draw=()=>{
  const a=tacticalIntelligence(timelines,{side:originSide.value==='ours'?'theirs':'ours',set,kind:kind.value,min:Number(min.value)});
  const max=Math.max(1,...a.rows.map(z=>z.terminal));
  out.replaceChildren(p('Полных записей: '+a.complete+'/'+a.rallies+' · противоречивых: '+a.conflicting),p('Направление отмечено: '+(a.attempts-a.unknown)+'/'+a.attempts+' попыток. Завершений с зоной: '+(a.terminal-a.terminalUnknown)+'/'+a.terminal),
   el('div',{class:'vp-heat-net',text:'СЕТКА'}),el('div',{class:'vp-heat-grid ti-zone-grid'},[4,3,2,5,6,1].map(n=>{const z=a.rows[n-1];return el('div',{class:'vp-heat-cell',style:'--heat:'+(z.terminal/max),'aria-label':'Зона '+n},[el('small',{text:'P'+n}),el('strong',{text:z.rate===null?'—':Math.round(z.rate)+'%'}),el('small',{text:z.points+' оч. / '+z.errors+' ош. / '+z.attempts+' поп.'}),el('small',{text:'Завершений: '+z.terminal})]);})),
   ...(a.directions?[
    p('Тип направления: известно '+(a.attempts-a.unknownDirection)+' из '+a.attempts+'. Исходная зона: известно '+(a.attempts-a.unknownOrigin)+' из '+a.attempts+'.'),
    table(['Записанное направление','Попытки','Очки','Ошибки','Эффективность'],a.directions.map(r=>[attackDirections[r.key],r.attempts,r.points,r.errors,r.rate===null?'—':Math.round(r.rate)+'%'])),
    a.origins.some(r=>r.attempts)?table(['Исходная зона атаки','Попытки','Очки','Ошибки','Эффективность'],a.origins.filter(r=>r.attempts).map(r=>['P'+r.zone,r.attempts,r.points,r.errors,r.rate===null?'—':Math.round(r.rate)+'%'])):null,
    p('Исходная и конечная зоны независимы. Тип направления не выводится из зоны или расстановки.')
   ]:[]),
   ...a.suggestions.map(x=>el('div',{class:'vp-scout-tip'},x.type==='directionDefense'?
    [el('strong',{text:'Защита · '+attackDirections[x.direction]}),p(x.attempts+' из '+x.total+' полных атак соперника в этой выборке.'),p(x.text)]:
    [el('strong',{text:x.zones.map(z=>'P'+z).join(', ')}),p(x.text),p(a.rows.filter(r=>x.zones.includes(r.zone)).map(r=>'P'+r.zone+': '+(x.type==='observed'?r.terminal+' завершений':r.points+' оч. / '+r.errors+' ош. / '+r.attempts+' попыток')).join(' · '))])),
   !a.suggestions.length?p('Недостаточно оснований для рекомендации. Продолжайте запись попыток.'):null,
   p('Эффективность = (очки − ошибки) / попытки. Только полные непротиворечивые записи; цвет показывает количество завершений, не вероятность успеха. Зоны — направления на стороне получателя.'));
 };
 originSide.onchange=kind.onchange=min.onchange=draw;draw();
 return el('section',{class:'vp-stack ti-direction-panel','aria-label':'Тактические направления'},[el('h3',{text:'Тактические направления'}),field('Подаёт или атакует',originSide),field('Элемент',kind),field('Минимум выборки',min),out]);
}
function tacticalVulnerabilityPanel(d,timeline,side,set,active){
 const evidence=tacticalVulnerabilities(timeline,{side,set,active});
 const labels={receive:'Приём',defense:'Защита',attack:'Атака',serve:'Подача'};
 const fraction=r=>!r.attempts?'—':r.errors+'/'+r.attempts+(r.rate===null?' · мало данных':' · '+Math.round(r.rate*100)+'%');
 const counts=Object.entries(evidence.totals);
 return el('details',{class:'vp-stack vp-vulnerability', 'aria-label':'Ошибки и попытки'},[
  el('summary',{text:'Ошибки и попытки · '+evidence.rallies+' розыгрышей'}),
  p('Полных записей: '+evidence.complete+'/'+evidence.rallies+' · спорных: '+evidence.conflicting+'. Доля только по полным записям от '+evidence.min+' попыток. Ошибки без известного знаменателя показаны отдельно.'),
  table(['Действие','Отмечено ошибок','Без автора','Ошибки / полные попытки'],counts.map(([action,r])=>[labels[action],r.observedErrors,r.unattributedErrors,fraction(r)])),
  ...Object.entries(evidence.playersByAction).filter(([,rows])=>rows.length).map(([action,rows])=>el('div',{class:'vp-stack'},[
   el('strong',{text:labels[action]}),
   table(['Игрок','Сейчас','Отмечено ошибок','Ошибки / полные попытки'],rows.map(r=>[name(d,side,r.id),r.zone?'P'+r.zone:'Вне площадки',r.observedErrors,fraction(r)]))
  ]))
 ]);
}
function scoutPanel(d,s,options,change,close){
 const side=options.side,kind=options.kind,active=shown(d,s)[side],current=s.setEnded?s.sets.length:s.sets.length+1;
 const a=V.scoutSummary(s.timeline,side,{kind,set:options.set,active});
 const types=select(Object.entries(V.scoutTypes),kind),period=select([[0,'Весь матч'],...Array.from({length:current},(_,i)=>[i+1,'Партия '+(i+1)])],options.set);
 types.onchange=()=>change({kind:types.value});period.onchange=()=>change({set:Number(period.value)});
 const top=a.ranked[0],zone=a.topZones[0],hint=side==='theirs'?'Проверить игрока соперника':'Обратить внимание на нашу защиту';
 const observed=[...a.rows].filter(r=>r.attempts>=5&&r.success>0&&r.misses>0).sort((x,y)=>y.errorRate-x.errorRate||y.attempts-x.attempts)[0];
 const ranked=top&&top.misses>=2?el('div',{class:'vp-scout-tip'},[el('strong',{text:hint+': '+name(d,side,top.id)+' · сейчас P'+top.zone}),p('Отмечено '+top.misses+' ошибок выбранного типа за период. Это наблюдение, не вероятность ошибки. '+(a.ranked.filter(x=>x.misses===top.misses).length>1?'Есть другие игроки с таким же количеством.':''))]):p('Пока нет повторяющихся персональных ошибок выбранного типа.');
 const zoneTip=zone&&zone.count>=2?el('div',{class:'vp-scout-tip'},[el('strong',{text:(side==='theirs'?'Проверить зону соперника P':'Прикрыть нашу зону P')+zone.zone}),p('Зафиксировано завершений: '+zone.count+'. '+(a.topZones.filter(x=>x.count===zone.count).length>1?'Есть зоны с таким же количеством.':''))]):p('Пока нет повторяющихся завершений в известной зоне.');
 const byZone=new Map(a.rows.map(x=>[x.zone,x])),maxPlayer=Math.max(1,...a.rows.map(x=>x.misses)),maxZone=Math.max(1,...a.zones);
 const detail=el('p',{class:'vp-zone-detail','aria-live':'polite',text:'Нажмите на зону, чтобы увидеть её показатели.'});
 const grid=(isPlayer)=>el('div',{class:'vp-heat-grid vp-radar-grid'},[4,3,2,5,6,1].map(z=>{
  const r=byZone.get(z),pl=roster(d,side).find(p=>p.id===r?.id),count=isPlayer?r?.misses||0:a.zones[z-1];
  return el('button',{type:'button',class:'vp-heat-cell vp-scout-cell',style:'--heat:'+count/(isPlayer?maxPlayer:maxZone),'aria-pressed':'false',onclick:e=>{const n=e.currentTarget;for(const x of n.closest('.vp-scout-panel').querySelectorAll('.vp-scout-cell'))x.setAttribute('aria-pressed','false');n.setAttribute('aria-pressed','true');detail.textContent=isPlayer?'P'+z+' · '+(pl?pl.name+' · '+count+' отмеченных ошибок · '+(r?.onCourt||0)+' розыгрышей на площадке':'нет игрока'):'P'+z+' · '+count+' завершений · зон известно '+a.knownZones+' из '+a.total;animateOnce(n,'pulse',{duration:180});}},[el('small',{text:'P'+z}),el('strong',{text:isPlayer?(pl?.number!=null?'№'+pl.number:pl?'•':'—'):String(count)}),el('small',{text:isPlayer?(pl?pl.name+' · '+count+' ошибок':'Нет состава'):'завершений'})]);
 }));
 return el('section',{class:'vp-attribution vp-scout-panel','aria-label':'Тактическая разведка'},[
  el('h3',{text:'Тактическая разведка'}),el('div',{class:'vp-tabs'},[['theirs','Соперник'],['ours','Наша команда']].map(([id,label])=>btn(label,()=>change({side:id}),side===id?'primary':''))),field('Период',period),field('Тип действия',types),
  p('Розыгрышей: '+a.rallies+' · пропущенных завершений выбранного типа: '+a.total),p('С автором ошибки: '+a.knownPlayers+' из '+a.total+' · с зоной: '+a.knownZones+' из '+a.total),
  tacticalDirectionPanel([s.timeline],side,options.set),tacticalVulnerabilityPanel(d,s.timeline,side,options.set,active),ranked,observed?el('div',{class:'vp-scout-tip'},[el('strong',{text:'По записанным попыткам: '+name(d,side,observed.id)}),p(Math.round(observed.errorRate*100)+'% ошибок · '+observed.misses+' из '+observed.attempts+' отмеченных действий. Выборка может быть неполной.')]):null,zoneTip,el('strong',{text:'Игроки в текущей расстановке'}),el('div',{class:'vp-heat-net',text:'СЕТКА'}),grid(true),p('P1–P6 — текущие позиции по расстановке, не фактическое место игрока в розыгрыше. Цвет показывает число отмеченных ошибок, а не качество игры.'),
  el('strong',{text:'Карта пропущенных завершений'}),el('div',{class:'vp-heat-net',text:'СЕТКА'}),grid(false),detail,
  table(['Игрок на площадке','Розыгрыши¹','Ошибки','Успешно','Попытки','Доля²','Приём','Атака','Скидка'],[...a.rows].sort((x,y)=>y.misses-x.misses||x.zone-y.zone).map(r=>[name(d,side,r.id),r.onCourt,r.misses,r.success,r.attempts,r.attempts>=5&&r.success>0?Math.round(r.errorRate*100)+'%':'—',r.serve,r.attack,r.tip])),
  a.former.length?el('details',{},[el('summary',{text:'Игроки вне площадки · '+a.former.length}),...a.former.map(r=>p(name(d,side,r.id)+' · '+r.misses+' отмеченных ошибок'))]):null,
  p('¹ Розыгрыши с игроком на площадке. ² Доля ошибок среди записанных попыток (не менее пяти и хотя бы одно успешное действие). Не все мячи обязательно отмечены. Ноль ошибок не доказывает безошибочную игру.'),
  el('button',{type:'button',class:'btn wide'+(options.entry?' primary':''),'aria-pressed':String(options.entry),'data-scout-entry':'true',text:options.entry?'Уточнение очка: включено':'Уточнение очка: выключено',onclick:()=>change({entry:!options.entry})}),
  p('При включении после выбора автора атаки, скидки, эйса или ошибки приёма/защиты появится необязательный шаг для отметки зоны и ошибки соперника.'),
  btn('Вернуться к матчу',close,'primary wide')]);
}
function liveOverviewPanel(d,s){
 const overview=V.liveMatchOverview(s);
 const story=setStory(s.timeline,{set:overview.set,target:targetForSet(d,overview.set-1)});
 const metric=x=>x.won+'/'+x.total+(x.percent===null?'':' · '+x.percent+'%');
 return el('section',{class:'vp-live-overview card-block vp-stack','aria-label':'Сводка партии'},[
  el('div',{class:'vp-overview-heading'},[el('h3',{text:'Партия '+overview.set+' · сводка'}),el('small',{text:'Детализация '+overview.detailed+'/'+overview.rallies})]),
  el('div',{class:'vp-overview-grid'},V.courtOrder(d,s).map(side=>{
   const t=overview.teams[side];return el('article',{class:'vp-overview-team '+side},[el('strong',{text:sideName(d,side)}),...[
    ['На подаче',metric(t.serve)],['На приёме',metric(t.receive)],['Последние '+overview.window,metric(t.recent)],['Лучшая серия',String(t.maxRun)]
   ].map(([label,value])=>el('div',{class:'vp-overview-metric'},[el('small',{text:label}),el('strong',{text:value})])),
    ...(story?[[story.maxLead[side],'Максимальный отрыв'],[story.recovered[side],'Отыграно до выхода вперёд']].filter(([n])=>n>0).map(([n,label])=>
     el('div',{class:'vp-overview-metric'},[el('small',{text:label}),el('strong',{text:n})])):[]),
    el('small',{text:'Лидеры по отмеченным очкам / ассистам'}),...t.leaders.map(x=>el('div',{class:'vp-overview-metric'},[el('span',{text:name(d,side,x.id)}),el('strong',{text:x.points+' / '+x.assists})]))]);
  })),
  p('Проценты — от 5 записанных розыгрышей в фазе. Неотмеченные действия не считаются ошибками. Ассисты не добавляют очков команде.')
 ]);
}
function influencePanel(d,s,side,set,min){
 const evidence=playerInfluenceEvidence(d,s.timeline,{side,set,min});
 const output=el('div',{class:'vp-stack'}),filter=select(Object.entries(influenceActions),'serve');
 filter.setAttribute('aria-label','Действие для разбора вклада');
 const gain={serve:'Эйсы',receive:'—',set:'Ассисты',attack:'Результативные атаки',block:'Результативные блоки',defense:'—'};
 const draw=()=>{
  const action=filter.value;
  const show=n=>n===null?'—':n;
  output.replaceChildren(p('Полных записей в периоде: '+evidence.complete+'/'+evidence.rallies+'. Доля ошибок только от '+evidence.min+' полных попыток игрока.'),
   table(['Игрок','Амплуа известно','На площадке',gain[action]==='—'?'Отмеченные очки/ассисты':gain[action],'Отмеченные ошибки','Полные попытки','Ошибки в полных попытках'],
    evidence.rows.map(r=>{
     const x=r.actions[action];
     return [name(d,side,r.id),r.role==='libero'?'Либеро':'—',r.played,show(x.namedGain),show(x.namedErrors),x.attempts||'—',
      x.attempts?(x.errors+'/'+x.attempts+(x.errorRate===null?' · мало данных':' · '+Math.round(x.errorRate*100)+'%')):'—'];
    })),
   !evidence.rows.length?p('Нет данных о выходе игроков в этом периоде.'):null,
   p('Терминальные отметки и полные попытки не складываются. Ассист не добавляет очко команде. Амплуа не угадывается по зоне, игроки не ранжируются.'));
 };
 filter.onchange=draw;draw();
 return el('details',{class:'vp-match-more'},[el('summary',{text:'Вклад по действиям · '+sideName(d,side)}),field('Действие',filter),output]);
}
function liveAnalysis(d,s){
 const current=s.setEnded?s.sets.length:s.sets.length+1;
 const period=select([[0,'Весь матч'],...Array.from({length:current},(_,i)=>[i+1,'Партия '+(i+1)])],0);
 const mode=select([['kill','Все результативные атаки'],['power','Атаки без скидок'],['tip','Скидки'],['ace','Эйсы']],'kill');
 const sidePicker=select(sides.map(x=>[x,sideName(d,x)]),'ours');
 const player=select([['','Все игроки']],'');
 const sample=select([[10,'10 розыгрышей'],[20,'20 розыгрышей'],[30,'30 розыгрышей']],10);
 const output=el('div',{class:'vp-stack'});
 function playerOptions(){const old=player.value;player.replaceChildren(el('option',{value:'',text:'Все игроки'}),...roster(d,sidePicker.value).map(p=>el('option',{value:p.id,text:playerLabel(p)})));if([...player.options].some(o=>o.value===old))player.value=old;}
 function draw(){
  const set=Number(period.value),data=V.rallySummary(s.timeline,set),side=sidePicker.value,kind=mode.value==='power'?'kill':mode.value;
  const a=V.placementSummary(s.timeline,side,kind,{set,player:player.value||null,includeTips:mode.value!=='power'});
  const max=Math.max(1,...a.zones),pct=(n,total)=>total?Math.round(n*100/total)+'%':'—';
  const heat=section('Карта завершений',p('Зоны на стороне принимающей команды. Указано '+a.known+' из '+a.total+' · неизвестно '+a.unknown+'.'),el('div',{class:'vp-heat-net',text:'СЕТКА'}),el('div',{class:'vp-heat-grid'},[4,3,2,5,6,1].map(z=>{
   const n=a.zones[z-1],intensity=n/max;
   return el('div',{class:'vp-heat-cell',style:'--heat:'+intensity,'aria-label':'Зона '+z+': '+n},[el('small',{text:'P'+z}),el('strong',{text:String(n)}),el('small',{text:pct(n,a.known)})]);
  })),p('Доли рассчитаны среди завершений с известной зоной, а не среди всех атак. Без отмеченной зоны точка не предполагается.'));
  const rows=sides.flatMap(side=>{
   const r=data[side];return [section(sideName(d,side)+' · '+r.points+' очков',p('На подаче: '+r.onServe+'/'+r.serve+' ('+pct(r.onServe,r.serve)+') · на приёме: '+r.receiveWon+'/'+r.receive+' ('+pct(r.receiveWon,r.receive)+')'),
    table(['Игрок','Атаки*','Скидки','Блок','Эйс','Ошибки','Очки','Ассисты','Баллы'],roster(d,side).map(p=>{const x=r.stats[p.id]||{};return [playerLabel(p),x.attackKills??'—',x.tipKills??'—',x.blocks??'—',x.aces??'—',x.errors??'—',x.points??'—',x.assists??'—',x.points!=null||x.assists!=null?(x.points||0)+(x.assists||0):'—'];})),
    p('* Результативные атаки включают скидки. Процент успешности всех атак не рассчитывается без записи всех попыток.'),
    table(['Причина очка','Количество'],Object.entries(V.reasons).map(([k,t])=>[t,r.reasons[k]||0])))];
  });
  const tactical=matchTactics(d,5,{set,min:Number(sample.value)});
  const combo=(title,items)=>section(title,p('Выигранные розыгрыши в присутствии игроков. Сочетание не доказывает индивидуальный вклад.'),table(['Игроки','Розыгрыши','Победы','+/−','Доля'],items.slice(0,20).map(x=>[x.players.map(id=>name(d,'ours',id)).join(' · '),x.rallies,x.won,x.plusMinus,x.eligible?pct(x.won,x.rallies):'Мало данных'])),!items.length?p('Нет записанных сочетаний.'):null);
  const rotationData=rotationPerformance(s.timeline,{set,min:Number(sample.value)});
  const phaseRate=(won,n,eligible)=>won+'/'+n+' · '+(eligible?pct(won,n):'мало данных');
  const rotationRows=sides.flatMap(side=>{
   const {rows:r,comparisons}=rotationData[side];
   const runs=[...s.sides[side].runs,...(s.sides[side].activeRun?[s.sides[side].activeRun]:[])].filter(x=>!set||x.set===set);
   return [section('Переходы · '+sideName(d,side),p('P1–P6 — циклы относительно стартового состава партии. Съём — выигранный розыгрыш на приёме, break-point — на своей подаче. Минимум применяется к каждой фазе отдельно.'),table(['Цикл','Розыгрыши','+/−','На подаче','На приёме'],r.map(x=>['P'+x.position,x.rallies,x.plusMinus,phaseRate(x.serveWon,x.serve,x.serveEligible),phaseRate(x.receiveWon,x.receive,x.receiveEligible)])),
    ...comparisons.map(x=>p('Проверить '+(x.phase==='serve'?'подачу':'приём')+' в циклах '+x.low.map(n=>'P'+n).join(', ')+' относительно '+x.high.map(n=>'P'+n).join(', ')+' · разница '+Math.round(x.gap)+' п.п. Не индивидуальная оценка.'))),
    section('Серии подач · '+sideName(d,side),table(['Сет','Подающая','Очки','Эйсы','Ошибки'],runs.map(x=>[x.set,name(d,side,x.player),x.won,x.aces,x.errors])))];
  });
  const links=recordedConnections([s.timeline],{side,set,min:Number(sample.value)}),subs=substitutionWindows(s.timeline,{set,window:5});
  const connectionCard=section('Связка передачи и атаки · '+sideName(d,side),p('Полностью зарегистрировано '+links.complete+'/'+links.rallies+' розыгрышей; связки найдены в '+links.linkedRallies+'. Только соседние записанные действия передачи и атаки разных игроков одной команды; не предполагаемые ассисты.'),
    table(['Передающая','Атакующая','Попытки','Очки','Ошибки','Эфф.'],links.rows.slice(0,30).map(x=>[name(d,side,x.setter),name(d,side,x.attacker),x.attempts,x.points,x.errors,x.eligible?Math.round(x.efficiency)+'%':'Мало данных'])),!links.rows.length?p('Нет подходящих полных записей действий.'):null);
  const subCard=section('До и после замен',p('Соперник: '+d.opponent+'. До 5 розыгрышей с обеих сторон замены, только в той же партии. Счёт, фазу и состав учитывайте вместе: разница не доказывает вклад заменённого игрока.'),
    table(['Сет · счёт','Команда','Ушла / вышла','До','После','Разница'],subs.map(x=>[x.set+' · '+x.score,sideName(d,x.side),name(d,x.side,x.out)+' / '+name(d,x.side,x.in),x.before.won+'/'+x.before.total,x.after.won+'/'+x.after.total,x.delta===null?'Неполное окно':Math.round(x.delta)+' п.п.'])),
    ...subs.map(x=>{
     const c=x.context,fmt=v=>v.won+'/'+v.total;
     const lineup=list=>list?.map((id,i)=>'P'+(i+1)+' '+name(d,x.side,id)).join(' · ')||'Не записано';
     const phase=(label,key)=>p(label+': '+fmt(c.phases.before[key])+' до → '+fmt(c.phases.after[key])+' после.');
     return el('details',{class:'vp-match-more'},[el('summary',{text:'Контекст · партия '+x.set+' · '+x.score+' · '+name(d,x.side,x.in)}),
      p('Первый мяч выборки '+(c.scoreBefore||'—')+' · замена '+c.scoreAt+' · последний мяч '+(c.scoreAfter||'—')),
      phase('На своей подаче','serve'),phase('На приёме','receive'),
      c.phases.before.unknown.total||c.phases.after.unknown.total?phase('Подача не указана','unknown'):null,
      p('До замены: '+lineup(c.fromLineup)),p('После замены: '+lineup(c.toLineup)),
      c.overlap?p('В окне других изменений, остановок или смен сторон: '+c.overlap+'. Не приписывайте разницу одной замене.'):null]);
    }),!subs.length?p('Замен в выбранном периоде нет.'):null);
  const passing=setterAnalysis([s.timeline],{side,set,min:Number(sample.value)}),lineups=orderedLineups([s.timeline],{side,set,min:Number(sample.value)}),min=Number(sample.value);
  const rate=(x,eligible)=>x==null?'—':eligible?Math.round(x*10)/10+'%':'Мало данных';
  const setterCard=section('Связующие · '+sideName(d,side),p('Отмеченные ассисты: '+passing.assists+' из '+passing.kills+' результативных атак и скидок; с автором атаки '+passing.attributed+'. Это полнота регистрации, не эффективность передачи.'),p('Попытки и проценты — только из полных непротиворечивых записей PRO ('+passing.complete+'/'+passing.rallies+' розыгрышей). Прочерк — нет данных.'),
   table(['Игрок','Ассисты','Передачи PRO','Ошибки PRO','Положительные PRO'],passing.rows.map(x=>[name(d,side,x.id),x.assists||'—',x.attempts||'—',rate(x.errorRate,x.eligible),rate(x.positiveRate,x.positiveEligible)])),!passing.rows.length?p('Нет зарегистрированных передач.'):null,
   section('Результативные связки (ассисты)',table(['Связующая','Нападающая','Ассисты'],passing.pairs.slice(0,30).map(x=>[name(d,side,x.setter),name(d,side,x.attacker),x.assists])),!passing.pairs.length?p('Укажите автора передачи в обычном LIVE, чтобы появилась связка.'):null));
  const orderedTotal=lineups.reduce((n,r)=>n+r.rallies,0),selectedRallies=s.timeline.filter(e=>e.type==='rally'&&(!set||e.set===set)).length;
  const ordered=section('Фактический порядок P1–P6 · '+sideName(d,side),p('Полных шестёрок до розыгрыша: '+orderedTotal+'/'+selectedRallies+'. Учитывается либеро; неполные записи показаны только в знаменателе покрытия. Доля выводится от '+min+' наблюдений в каждой фазе.'),
   table(['P1–P6','В–П','Победы','Подача','Съём','Отмеченные результативные атакующие'],
    lineups.slice(0,20).map(x=>[x.players.map((id,i)=>'P'+(i+1)+' '+name(d,side,id)).join(' · '),x.won+'–'+x.lost,phaseRate(x.won,x.rallies,x.eligible),phaseRate(x.serveWon,x.serve,x.serveEligible),phaseRate(x.receiveWon,x.receive,x.receiveEligible),
     x.attackWins?(x.attackers.map(row=>name(d,side,row.id)+' · '+row.points).join('; ')||'Авторы не указаны')+' · с автором '+x.attackers.reduce((n,row)=>n+row.points,0)+'/'+x.attackWins:'—'])),
   lineups.length>20?p('Показаны 20 расстановок; покрытие рассчитано по всем.'):null,!lineups.length?p('Нет записанных полных составов.'):null);
  output.replaceChildren(...rows,setterCard,influencePanel(d,s,side,set,min),heat,...rotationRows,ordered,connectionCard,subCard,combo('Сочетания двух игроков',tactical.pairs),combo('Фактические шестёрки',tactical.six));
 }
 playerOptions();sidePicker.addEventListener('change',()=>{playerOptions();draw();});for(const control of [period,mode,player,sample])control.addEventListener('change',draw);draw();
 return section('Аналитика розыгрышей',field('Период',period),field('Команда для карты',sidePicker),field('Вид завершения',mode),field('Игрок для карты',player),field('Минимум выборки для сравнения',sample),output);
}
function momentumBlock(d,s){
 const current=s.setEnded?s.sets.length:s.sets.length+1;
 const picker=select(Array.from({length:current},(_,i)=>[i+1,'Партия '+(i+1)]),current);
 const chart=el('div',{class:'vp-momentum-content'});
 function draw(){
  const a=V.setMomentum(s.timeline,Number(picker.value)),max=Math.max(1,...a.points.map(x=>Math.max(x.ours,x.theirs)));
  const svg=(tag,attrs)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
  const plot=svg('svg',{viewBox:'0 0 320 150',role:'img','aria-label':'График набранных очков по розыгрышам',class:'vp-momentum-chart'});
  for(let i=0;i<=4;i++){const y=10+i*30;plot.append(svg('line',{x1:22,y1:y,x2:308,y2:y,stroke:'currentColor','stroke-opacity':.15}));}
  for(const side of sides){const coords=a.points.map((x,i)=>(22+286*i/Math.max(1,a.points.length-1))+','+(130-120*x[side]/max)).join(' ');plot.append(svg('polyline',{points:coords,fill:'none',stroke:V.boardPalette[(d.boardColors||V.defaultBoardColors)[side]].start,'stroke-width':3,'stroke-linejoin':'round','stroke-linecap':'round'}));}
  const end=a.points.at(-1),runs=rallyStreaks(s.timeline,{set:Number(picker.value)}),maxRun=Math.max(1,runs.summary.ours.max,runs.summary.theirs.max);
  chart.replaceChildren(el('div',{class:'vp-momentum-legend'},[el('span',{class:'ours',style:'color:'+V.boardPalette[(d.boardColors||V.defaultBoardColors).ours].start,text:d.teamName+' · '+end.ours}),el('span',{class:'theirs',style:'color:'+V.boardPalette[(d.boardColors||V.defaultBoardColors).theirs].start,text:d.opponent+' · '+end.theirs})]),plot,
   p('Розыгрышей: '+(a.points.length-1)+' · смен лидера: '+a.changes+' · равный счёт: '+a.ties),
   table(['Показатель',d.teamName,d.opponent],[['Макс. серия',a.maxRun.ours,a.maxRun.theirs],['Серии от 3 очков',runs.summary.ours.long,runs.summary.theirs.long],['Макс. преимущество',a.maxLead.ours,a.maxLead.theirs]]),section('Серии набранных и потерянных очков',p('От начала к концу партии. Серия не переносится в следующую партию.'),el('div',{class:'vp-streak-bars'},runs.rows.slice(-40).map(r=>el('div',{class:'vp-streak-row'},[el('span',{text:r.start+' → '+r.end}),el('div',{class:'vp-streak-track'},[el('span',{class:r.side,style:'width:'+100*r.length/maxRun+'%'})]),el('strong',{text:r.length+' · '+sideName(d,r.side)})]))),runs.rows.length>40?p('Последние 40 серий; сводка учитывает всю партию.'):null,!runs.rows.length?p('Розыгрышей пока нет.'):null));
 }
 picker.addEventListener('change',draw);draw();return section('Ход партии',field('Партия',picker),chart);
}
function summaryBlocks(d,s){
 return sides.flatMap(side=>{
  const a=s.sides[side],op=sideName(d,side);
  return [section(op+' · '+a.points+' очков',p('На подаче: '+a.onServe+' · на ошибках соперника: '+a.opponentErrors+' · макс. серия: '+a.maxRun+' · без детализации: '+a.unknown),
    table(['Игрок','Атака (вкл. скидки)','Скидки','Блок','Эйс','Ошибки','Защита: ошибки','Очки','Ассисты','Баллы'],roster(d,side).map(r=>{const st=a.stats[r.id]||{};return [playerLabel(r),st.attackKills??'—',st.tipKills??'—',st.blocks??'—',st.aces??'—',st.errors??'—',st.defenseErrors??'—',st.points??'—',st.assists??'—',st.points!=null||st.assists!=null?(st.points||0)+(st.assists||0):'—'];})),
    table(['Причина очка','Количество'],Object.entries(V.reasons).map(([k,t])=>[t,s.timeline.filter(x=>x.type==='rally'&&x.side===side&&x.kind===k).length]))),
    section('Эффективность переходов · '+op,p('P1–P6 — шесть циклов относительно стартовой расстановки партии; первый цикл P1.'),
      table(['Цикл','Розыгрыши','Выиграно','Проиграно','+/−'],a.rotations.map(r=>['P'+r.position,r.rallies,r.won,r.lost,r.won-r.lost]))),
    section('Серии подач · '+op,table(['Сет','Подающая','Очки','Эйсы','Ошибки'],[...a.runs,...(a.activeRun?[a.activeRun]:[])].map(r=>[r.set,name(d,side,r.player),r.won,r.aces,r.errors]))),placementBlock(d,s,side,'ace'),placementBlock(d,s,side,'kill')];
 });
}
function courtTimeBlock(d,s,live=false){
 const t=V.courtTime(s,live?Date.now():undefined);
 if(!t.measured)return section('Игровое время',p('Нет измерений. Старые матчи без запуска учёта не считаются нулевым временем.'));
 const rows=d.ourPlayers.map(player=>[playerLabel(player),courtTimeLabel(t.players.ours[player.id]||0),...t.sets.map(set=>set.started?courtTimeLabel(set.players.ours[player.id]||0):'—')]);
 return section('Игровое время',p('Измерено '+courtTimeLabel(t.elapsedMs)+(t.partial?' · частичный замер: '+t.untrackedRallies+' розыгрышей вне учёта':'')+'. Состав на площадке в измеренных интервалах, включая паузы между розыгрышами; без тайм-аутов и перерывов. '+(live?'Таблица обновляется при следующем действии.':'')),table(['Игрок','Всего',...t.sets.map((_,i)=>'П'+(i+1))],rows),p('Прочерк — нет измерения партии; ноль — игрок не находился на площадке в измеренных интервалах.'));
}
export function buildMatchReport(m){
 const d=m.detail,{state:s,sets,duration}=V.reportData(d),wins=s.sets.filter(x=>x.ours>x.theirs).length;
 const debrief=matchDebrief(d),stories=sets.map(x=>{
  const a=setStory(s.timeline,{set:x.set,target:targetForSet(d,x.set-1)});
  if(!a)return null;
  const line=side=>sideName(d,side)+': серия '+a.maxRun[side]+', максимальный отрыв '+a.maxLead[side]+(a.recovered[side]?' · отыграли '+a.recovered[side]+' до лидерства':'');
  return p('Партия '+x.set+' · '+line('ours')+'; '+line('theirs')+'.');
 }).filter(Boolean);
 return el('article',{class:'vp-report'},[el('div',{class:'vp-report-brand'},[el('strong',{text:'TeachApp'}),el('span',{text:'Тренерский протокол'})]),
  el('h1',{text:'Протокол матча'}),el('div',{class:'vp-report-score'},[el('div',{},[teamEmblem(d,'ours'),p(d.teamName)]),el('strong',{text:wins+' : '+(s.sets.length-wins)}),el('div',{},[teamEmblem(d,'theirs'),p(d.opponent)])]),
  p('Волейбол · '+regulationOf(d).name+' · до '+d.bestOf+' партий · '+d.date+' · '+(d.competition||'Без турнира')+' · '+(d.venue||'Место не указано')+' · '+seconds(duration)),
  p('Журнал событий: '+d.events.length+' · результат восстановлен из истории. Не официальный судейский бланк. Неуказанная статистика обозначена прочерком. Баллы = зафиксированные личные очки + ассисты; не командный счёт.'),
  d.mvp?section('MVP обеих команд',...sides.map(side=>{
   const pick=d.mvp[side],player=pick?.playerId?roster(d,side).find(p=>p.id===pick.playerId):null;
   const label=player?playerLabel(player)+' · '+(s.sides[side].stats[player.id]?.points||0)+' очк.':pick?('№'+pick.number+' · выбор тренера, без статистики'):'Не выбран';
   return p(sideName(d,side)+': '+label);
  })):null,
  section('Результаты партий',table(['Сет',d.teamName,d.opponent,'Длительность'],sets.map(x=>[x.set,x.ours,x.theirs,seconds(x.seconds)]))),
  stories.length?section('Ключевые отрезки партий',...stories):null,
  section('Что видно из протокола',p('Детализировано '+debrief.detailed+' из '+debrief.rallies+' розыгрышей. Это наблюдения по записанным событиям.'),
   ...(debrief.notes.length?debrief.notes.map(x=>el('div',{class:'vp-stack'},[el('strong',{text:x.title}),p(x.text)])):[p('Выраженных закономерностей на этой выборке не подтверждено.')])),
  section('Стартовые расстановки',...sets.map(x=>section('Сет '+x.set,table(['Команда','P1','P2','P3','P4','P5','P6'],sides.map(side=>[sideName(d,side),...Array.from({length:6},(_,i)=>x.lineups[side][i]?name(d,side,x.lineups[side][i]):'—')]))))),
  section('Замены и либеро',table(['Сет','Счёт','Действие'],s.timeline.filter(x=>x.type==='sub'||x.type==='libero').map(x=>[x.set,x.score,eventText(d,x)]))),
  section('Смена сторон',table(['Сет','Счёт','Действие'],s.timeline.filter(x=>x.type==='changeEnds').map(x=>[x.set,x.score,eventText(d,x)]))),
  s.timeline.some(x=>x.type==='courtFix')?section('Уточнения расстановки',table(['Сет','Счёт','До и после'],s.timeline.filter(x=>x.type==='courtFix').map(x=>[x.set,x.score,eventText(d,x)]))):null,
  section('Судейские санкции (записанные решения)',table(['Сет','Счёт','Санкция'],s.timeline.filter(x=>x.type==='sanction').map(x=>[x.set,x.score,eventText(d,x)]))),
  section('Тайм-ауты',table(['Сет','Счёт','Команда','№'],s.timeline.filter(x=>x.type==='timeout').map(x=>[x.set,x.score,sideName(d,x.side),x.number]))),
  courtTimeBlock(d,s),...summaryBlocks(d,s),...sides.map(side=>influencePanel(d,s,side,0,5)),...sides.map(side=>{const a=setterAnalysis([s.timeline],{side});return section('Результативные связки (ассисты) · '+sideName(d,side),p('Отмечено '+a.assists+' из '+a.kills+' результативных атак и скидок. Не процент эффективности.'),table(['Связующая','Нападающая','Ассисты'],a.pairs.map(x=>[name(d,side,x.setter),name(d,side,x.attacker),x.assists])));}),captureBlock(d,s),
  section('Детали очка',table(['Сет','Счёт','Команда','Причина','Автор','Ассист','Зона','Доп. ошибка'],s.timeline.filter(x=>x.type==='rally').map(x=>[x.set,x.score,sideName(d,x.side),V.reasons[x.kind],name(d,x.actor,x.player),x.assist?name(d,x.side,x.assist):'—',x.placement??'—',x.secondary?V.reasons[x.secondary.kind]+' · '+name(d,x.side==='ours'?'theirs':'ours',x.secondary.player):'—']))),
  section('Подписи',p('Первый судья __________________________'),p('Капитан '+d.teamName+' __________________________'),p('Капитан '+d.opponent+' __________________________'))]);
}
const reviewCoverage='Атаки в протоколе — результативные атаки (включая скидки) и ошибки атаки с указанным автором. Атаки, после которых мяч остался в игре, учитываются отдельно только в полных PRO-записях. Ноль означает, что действие не отмечено, а не что его не было.';

function playerReviewDocument(review,player){
 const match=review.team+' · '+review.opponent+' | '+review.score;
 const summary=who=>[playerLabel(who),who.played?'Да':'Не отмечено',who.points,who.attackEnds,who.attackKills,who.aces,who.blocks,who.assists,who.errorCount];
 const playerStats=who=>table(['Действие','Записано'],[
  ['Личные очки',who.points],['Завершения атак в протоколе',who.attackEnds],['Результативные атаки (из них скидок)',who.attackKills+' ('+who.tipKills+')'],
  ['Все попытки атаки в полных PRO-розыгрышах',who.proRallies?who.proAttacks+' · по '+who.proRallies+' розыгрышам':'Нет данных'],
  ['Эйсы',who.aces],['Блоки, принёсшие очко',who.blocks],['Ассисты',who.assists],['Ошибки с указанным автором',who.errorCount]
 ]);
 return el('article',{class:'vp-report player-match-review'},[
  el('div',{class:'vp-report-brand'},[el('strong',{text:'TeachApp'}),el('span',{text:'Только для внутреннего разбора'})]),
  el('h1',{text:player?'Мой разбор матча':'Разбор матча · команда'}),
  player?el('h2',{text:playerLabel(player)}):null,p(match),
  p([review.date,'По партиям: '+review.sets.join(' / ')].filter(Boolean).join(' · ')),
  p('Записано розыгрышей: '+review.rallies+' · с указанной причиной очка: '+review.detailed+'.'),
  player?section('Что получилось',!player.played?p('Выход на площадку не отмечен в журнале.'):null,playerStats(player))
   :section('Действия по игрокам',table(['Игрок','На площадке','Очки','Атаки¹','В очко','Эйсы','Блоки','Ассисты','Ошибки'],review.players.map(summary))),
  player?section('Ошибки по протоколу',player.errors.length?table(['Что отмечено','Сколько','Партия, счёт после розыгрыша'],
   player.errors.map(e=>[e.label,e.count,e.examples.slice(0,4).map(x=>'П'+x.set+' · '+x.score).join('; ')+(e.count>4?' и ещё '+(e.count-4):'')])):p('Ошибки на твоё имя не записаны. Это не означает, что в игре их не было.'))
   :section('Ошибки по игрокам',...review.players.filter(x=>x.errors.length).map(x=>p(playerLabel(x)+': '+x.errors.map(e=>e.label+' · '+e.count).join('; '))),
    review.unknownErrors.length?p('Отдельно, без указанного игрока: '+review.unknownErrors.map(e=>e.label+' · '+e.count).join('; ')+'.'):null,
    !review.unknownErrors.length&&!review.players.some(x=>x.errors.length)?p('Ошибки нашей команды не уточнены в протоколе.'):null),
  player?section('Что попробовать на тренировке',
   ...(player.focus.length?player.focus.map(x=>el('div',{class:'player-review-focus'},[el('strong',{text:x.label}),p(x.exercise)]))
    :[p('Нет записанных ошибок, чтобы выбрать упражнение автоматически. Выбери один эпизод с тренером и поставь цель на следующую тренировку.')]))
   :section('Что отработать',...review.players.filter(x=>x.focus.length).map(x=>p(playerLabel(x)+': '+x.focus[0].exercise)),
    !review.players.some(x=>x.focus.length)?p('Нет ошибок с указанным автором для персональных рекомендаций.'):null),
  player?section('Самоанализ',p('Что получилось лучше всего? __________________________________________'),
   p('Что попробую сделать иначе в следующем матче? _________________________')):null,
  p((player?'':'¹ ')+reviewCoverage+' Отчёт не определяет техническую причину ошибки.')
 ]);
}

export function openPlayerMatchReview(match,back=ui.closeSheet){
 try{
  const review=buildPlayerMatchReview(match.detail);
  if(!review)return toast('Разбор доступен после завершения матча');
  const picker=select([['','Вся команда · для тренера'],...review.players.map((player,i)=>[String(i),playerLabel(player)])],'0');
  if(!review.players.length)picker.value='';
  const body=el('div',{class:'player-review-body'}),chosen=()=>picker.value===''?null:review.players[Number(picker.value)];
  const draw=()=>body.replaceChildren(playerReviewDocument(review,chosen()));
  picker.onchange=draw;draw();
  const print=()=>{
   if(document.body.classList.contains('privacy-covered'))return;
   document.getElementById('teachapp-print-report')?.remove();
   const node=el('div',{id:'teachapp-print-report'},[playerReviewDocument(review,chosen())]);
   const cleanup=()=>{node.remove();document.documentElement.classList.remove('printing-player-review');window.removeEventListener('afterprint',cleanup);};
   document.documentElement.classList.add('printing-player-review');
   document.body.append(node);
   window.addEventListener('afterprint',cleanup,{once:true});
   try{window.print();}catch{cleanup();toast('Печать недоступна на этом устройстве');}
  };
  openSheet(el('div',{class:'vp-stack cs-result-document'},[
   el('h2',{text:'Разбор матча · PDF'}),field('Для кого',picker),
   p('Для отправки спортсменке выберите её персональный отчёт. В окне печати выберите «Сохранить как PDF». Файл содержит имена и никуда не отправляется автоматически.'),
   btn('Печать / сохранить PDF',print,'primary wide'),body,btn('Назад',back,'wide')
  ]),{fullHeight:true});
 }catch(e){toast(e.message);}
}
import {openMatchTactics} from './match-tactics.js';
export function openMatchReport(m,back,rehearsal=false){
 try{
  const d=m.detail,{state:game}=V.reportData(d);
  const source=rehearsal ? null : Portal.portalInfo(m.teamId).data;
  const team={id:m.teamId,name:source?.team || m.detail?.teamName || 'Наша команда'};
  const items=source ? postMatchMaterials(m,team.name,source.schedule,Date.now(),{publishNumbers:source.settings.numbers && source.settings.stats}) : [];
  const client=coachAudience(source),id=audienceMatchId(m.detail);
  const audience=client&&id?el('p',{text:'Загружаем статистику эфира…',role:'status'}):null;
  async function loadAudience(){
   try{
    const row=await client.get(id);if(!audience?.isConnected)return;
    const n=x=>Number(x).toLocaleString('ru-RU',{maximumFractionDigits:1});
    audience.textContent=row?.phase==='finished'
     ?'Среднее число зрителей: '+n(row.average)+' · максимум: '+n(row.peak)+' · учтено '+n(row.observedMs/60000)+' мин эфира.'
     :row?'Итоги эфира ещё не подтверждены.':'Нет подтверждённых данных для этого матча.';
   }catch{if(audience?.isConnected)audience.textContent='Статистика эфира пока недоступна.';}
  }
  if(audience)queueMicrotask(()=>void loadAudience());
  const printReport=()=>{
   document.getElementById('teachapp-print-report')?.remove();
   const node=el('div',{id:'teachapp-print-report'},[buildMatchReport(m)]);document.body.append(node);
   const cleanup=()=>node.remove();window.addEventListener('afterprint',cleanup,{once:true});
   try{window.print();}catch{cleanup();toast('Печать недоступна');}
  };
  const showProtocol=()=>openSheet(el('div',{class:'vp-stack cs-result-document'},[
   el('div',{class:'cs-result-shortcuts'},[
    btn('К итогам матча',()=>openMatchReport(m,back,rehearsal),'wide'),
    btn('Печать / сохранить PDF',printReport,'primary wide')
   ]),buildMatchReport(m)
  ]));
  const statsBody=el('div',{class:'vp-stack'});
  const stats=el('details',{class:'cs-result-expand'},[el('summary',{text:'Сводная статистика'}),statsBody]);
  const rallies=game.timeline.filter(event=>event.type==='rally').length;
  stats.ontoggle=()=>{
   if(!stats.open||statsBody.childElementCount)return;
   try{statsBody.append(...summaryBlocks(d,game));}catch(e){statsBody.append(p('Статистика недоступна: '+e.message));}
  };
  const mvp=el('section',{class:'cs-result-block cs-result-mvp-panel','aria-label':'MVP матча'},[
   el('h3',{text:'MVP обеих команд'}),
   el('div',{class:'cs-mvp-selection-grid'},sides.map(side=>{
    const pick=d.mvp?.[side],player=pick?.playerId?roster(d,side).find(p=>p.id===pick.playerId):null;
    const jersey=player?.number??pick?.number;
    const label=player?player.name:jersey!=null?'Игрок №'+jersey:'Не выбран';
    return el('div',{class:'cs-result-mvp','data-side':side,'data-picked':String(Boolean(pick))},[
     el('strong',{class:'cs-mvp-jersey',text:jersey!=null?'№'+jersey:'—'}),
     el('div',{},[el('small',{text:sideName(d,side)}),el('b',{text:label}),
      player?el('small',{text:(game.sides[side].stats[player.id]?.points||0)+' личных очков в протоколе'}):null])]);
   }))
  ]);
  const materials=items.length?btn('Материалы матча · '+items.length,()=>openMediaCenter(team,()=>openMatchReport(m,back),{match:m,items}),'wide'):null;
  const leave=()=>{if(ui.coachWorkspaceId()==='match-result')ui.closeCoachWorkspace();else ui.closeSheet();if(back&&back!==ui.closeSheet)back();};
  const page=el('div',{class:'vp-stack cs-result-pane cs-result-saved'},[
   matchResultHero(d,game,{saved:true,rehearsal}),mvp,
   el('section',{class:'cs-result-block cs-result-stats','aria-label':'Статистика и тактика'},[
    el('h3',{text:'Статистика'}),p(rallies+' розыгрышей · '+game.sets.length+' партий в протоколе'),stats,
    !rehearsal?btn('Тактический разбор',()=>openMatchTactics(m,()=>openMatchReport(m,back)),'wide'):null
   ]),
   el('div',{class:'cs-result-operations'},[
    el('section',{class:'cs-result-block','aria-label':'Сохранение результата'},[
     el('h3',{text:'Сохранение'}),p(rehearsal?'Тестовый результат не попадает в историю команды.':'Матч сохранён на устройстве.')]),
    el('section',{class:'cs-result-block','aria-label':'Публикация результата'},[
     el('h3',{text:'Публикация'}),p(rehearsal?'Тест не публикуется как результат команды.':materials?'Откройте медиацентр для проверки и публикации материалов.':'Материалы для публикации недоступны.'),materials,
     audience?el('details',{class:'cs-result-expand'},[el('summary',{text:'Зрители трансляции'}),audience,btn('Обновить',()=>void loadAudience(),'wide')]):null
    ])
   ]),
   el('section',{class:'cs-result-block','aria-label':'Документ протокола'},[
    el('h3',{text:'Протокол'}),p('Журнал событий, расстановки, статистика и печать.'),el('div',{class:'cs-result-shortcuts'},[
     btn('Просмотреть протокол',showProtocol,'wide'),btn('Печать / сохранить PDF',printReport,'wide'),
     game.finished&&!rehearsal?btn('Разбор для игроков · PDF',()=>openPlayerMatchReview(m,()=>ui.coachWorkspaceId()==='match-result'?ui.closeSheet():openMatchReport(m,back,rehearsal)),'primary wide'):null
    ])
   ]),
   btn('Назад',leave,'wide')
  ]);
  ui.openCoachWorkspace('match-result',page,{onBack:leave,fullHeight:true});
 }catch(e){toast(e.message);}
}
