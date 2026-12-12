/* Public portal: explicit, bounded projection. Never serialize private match objects. */
import {replayDetailed,confirmedMatchMvp,matchPressure,setStory,reasons,defaultBoardColors,validBoardColors,validBoardLogos,matchLimits,timeoutDurationMs,rehearsalStorageKey} from './match-protocol.js';
import {COURT_CANDIDATE,COURT_MOTION,COURT_PUBLIC,projectPublicCourt,readPublicCourt,projectPublicCourtMotion,readPublicCourtMotion} from './public-court-data.js';
export const PORTAL_SCHEMA=1;
export const primaryPortal=Object.freeze({
 origin:'https://teachapp-96626-default-rtdb.europe-west1.firebasedatabase.app',
 apiKey:'AIzaSyCcATw9MlETq3SUM9idORH4Us4zMyqkyTs',
 owner:'nVMf7mGnsQgdjjAEjnuoJlbXhOY2',
 slug:'b7d0cf3a3e88b316d6766f5929f5696e'
});
export const MAX_SCHEDULE=20,MAX_ARCHIVE=20,MAX_EVENTS=30;
// Write only when the exact optional RTDB schema was explicitly enabled.
export const PREMATCH_CANDIDATE=Object.freeze({});
export const preMatchTtl=2*60*60*1000;
const sides=['ours','theirs'];
const clean=(v,max=100)=>typeof v==='string'?v.trim().slice(0,max):'';
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const int=(v,max=9999)=>Number.isInteger(v)&&v>=0&&v<=max;
const dateMs=v=>Number.isFinite(v)&&v>=0&&v<=8640000000000000;
const list=v=>Array.isArray(v)?v:v&&typeof v==='object'?Object.keys(v).filter(k=>/^(0|[1-9][0-9]?)$/.test(k)).sort((a,b)=>Number(a)-Number(b)).map(k=>v[k]):[];
const score=v=>v&&int(v.ours)&&int(v.theirs)?{ours:v.ours,theirs:v.theirs}:null;
const norm=v=>clean(v).replace(/\s+/g,' ').toLocaleLowerCase('ru');
export function firebaseOrigin(input){
 const u=new URL(String(input).trim());
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash||!/^([a-z0-9-]+\.)+(firebaseio\.com|firebasedatabase\.app)$/.test(u.hostname))throw Error('Укажите точный HTTPS-адрес Firebase Realtime Database');
 return u.origin;
}
export function portalAddress(origin,owner,slug){
 if(!validId(owner)||!validId(slug))throw Error('Некорректный адрес страницы');
 return firebaseOrigin(origin)+'/publicTeams/'+owner+'/'+slug+'.json';
}
export function isPrimaryPortal(origin,owner,slug){return firebaseOrigin(origin)===primaryPortal.origin&&owner===primaryPortal.owner&&slug===primaryPortal.slug;}
// This editor manages exactly one site. Never redirect an unrelated team or
// a similarly named Firebase deployment to the owner's editor.
export function siteEditorLink({origin,owner,slug}={}){
 try{return isPrimaryPortal(origin,owner,slug)?'https://live.myteachapp.ru/admin/':null;}
 catch{return null;}
}

// A rehearsal has its own public child key, never the main team key.
const rehearsalPrefix=primaryPortal.slug+'-rehearsal-';
const validRehearsalId=id=>typeof id==='string'&&/^test-[A-Za-z0-9_-]{1,48}$/.test(id);
export function rehearsalSlug(id){if(!validRehearsalId(id))throw Error('Некорректный тестовый матч');return rehearsalPrefix+id;}
export function rehearsalLink(base,id){return shareUrl(base,primaryPortal.origin,primaryPortal.owner,rehearsalSlug(id));}
export function localRehearsalLink(base,id){const u=new URL(rehearsalLink(base,id));u.searchParams.set('device-test','1');return u.href;}
// An explicitly opened same-origin view can read only the matching synthetic draft.
export function localRehearsalSnapshot(storage,id,now=Date.now()){
 if(!validRehearsalId(id))return null;
 try{
  const raw=storage?.getItem(rehearsalStorageKey);
  if(typeof raw!=='string'||raw.length>4_000_000)return null;
  const match=JSON.parse(raw);
  if(match?.id!==id||!Number.isSafeInteger(match.revision)||match.revision<0)return null;
  return rehearsalProjection({...match,ourSide:match.ourSide??'left'},now,{courtCapability:COURT_CANDIDATE,motionCapability:COURT_MOTION});
 }catch{return null;}
}
export function rehearsalProjection(match,now=Date.now(),{courtCapability,motionCapability}={}){
 if(match?.teamId!=='test-rehearsal'||!validRehearsalId(match.id)||match.mode!=='dual')throw Error('Нужен встроенный тестовый матч');
 // Never export uploaded logos, user-entered names or any private fields.
 const {logos,...projected}=projectMatch(match,{events:true,numbers:true,stats:true,courtCapability,matchdayCapability:motionCapability===COURT_MOTION?MATCHDAY_CANDIDATE:undefined});
 const motion=projectPublicCourtMotion(match,projected,motionCapability);
 return buildPortal('ТЕСТ · Синие',[],{...projected,...(motion?{courtMotion:motion}:{}),id:match.id,opponent:'ТЕСТ · Красные'},[],now,{courtCapability,motionCapability,matchdayCapability:motionCapability===COURT_MOTION?MATCHDAY_CANDIDATE:undefined});
}
export function readRehearsalPortal(raw,id){
 if(!validRehearsalId(id)||raw?.team!=='ТЕСТ · Синие'||raw?.match?.id!==id||raw.match.opponent!=='ТЕСТ · Красные'||raw.logos||raw.match.scheduledId||list(raw.archive).length||list(raw.schedule).length)return null;
 const data=readPortal(raw);return data?.match?data:null;
}
// Viewer-only examples. They never enter rehearsalProjection or a Firebase write.
export function rehearsalExamples(id,startedAt){
 if(!validRehearsalId(id)||!dateMs(startedAt))throw Error('Неизвестный тестовый матч');
 const day=86400000,t=Math.max(2*day,Math.min(startedAt,253402128000000));
 const next={id:id+'-demo-fixture',opponent:'ТЕСТ · Зелёные',startAt:t+day,competition:'ТЕСТ · Кубок'};
 const archive=[{id:id+'-demo-result',opponent:'ТЕСТ · Красные',startedAt:t-day,setsWon:{ours:2,theirs:0},
  sets:[{ours:25,theirs:20},{ours:25,theirs:23}]}];
 const extended={id:id+'-demo-older',opponent:'ТЕСТ · Зелёные',startedAt:t-2*day,setsWon:{ours:0,theirs:2},
  sets:[{ours:21,theirs:25},{ours:23,theirs:25}]};
 return {next,archive,extended};
}
export function viewerTarget(input){
 const u=new URL(input),q=u.searchParams,keys=['db','owner','team'],explicit=keys.some(k=>q.has(k));
 const origin=explicit?q.get('db'):primaryPortal.origin,owner=explicit?q.get('owner'):primaryPortal.owner,slug=explicit?q.get('team'):primaryPortal.slug;
 const address=portalAddress(origin,owner,slug),primary=isPrimaryPortal(origin,owner,slug);
 const testId=firebaseOrigin(origin)===primaryPortal.origin&&owner===primaryPortal.owner&&slug.startsWith(rehearsalPrefix)?slug.slice(rehearsalPrefix.length):null;
 if(testId!==null&&!validRehearsalId(testId))throw Error('Некорректная тестовая ссылка');
 const match=q.get('match'),archive=q.get('archive'),fixture=q.get('fixture'),deviceTest=testId!==null&&q.get('device-test')==='1';
 u.search='';u.hash='';u.username='';u.password='';
 if(!primary){u.searchParams.set('db',firebaseOrigin(origin));u.searchParams.set('owner',owner);u.searchParams.set('team',slug);}
 // A share link contains exactly one public target, never arbitrary query data.
 if(testId!==null){
  if(match===testId||match===testId+'-demo-result'||match===testId+'-demo-older')u.searchParams.set('match',match);
  else if(fixture===testId+'-demo-fixture')u.searchParams.set('fixture',fixture);
  if(deviceTest)u.searchParams.set('device-test','1');
 }else if(archive&&/^\d{16}_[A-Za-z0-9_-]{1,100}$/.test(archive))u.searchParams.set('archive',archive);
 else if(validId(match))u.searchParams.set('match',match);
 else if(validId(fixture))u.searchParams.set('fixture',fixture);
 if(u.pathname.endsWith('/index.html'))u.pathname=u.pathname.slice(0,-'index.html'.length);
 return {address,primary,share:u.href,...(testId!==null?{testId,...(deviceTest?{deviceTest:true}:{})}:{})};
}
export function shareUrl(base,origin,owner,slug){
 portalAddress(origin,owner,slug);
 const u=new URL('live/',base);if(isPrimaryPortal(origin,owner,slug))return u.href;u.searchParams.set('db',firebaseOrigin(origin));u.searchParams.set('owner',owner);u.searchParams.set('team',slug);return u.href;
}
export function viewerPageLink(href){
 const u=new URL(viewerTarget(href).share);for(const k of ['match','archive','fixture'])u.searchParams.delete(k);return u.href;
}
export function fixtureLink(href,id){
 if(!validId(id))throw Error('Некорректная ссылка на встречу');
 const u=new URL(viewerPageLink(href));u.searchParams.set('fixture',id);return u.href;
}
// Strict allowlist: this is a public announcement, never a setup draft.
export function readPreMatch(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||!['toss','ready'].includes(value.state)||
    typeof value.opponent!=='string'||value.opponent.length>100||value.opponent.trim()!==value.opponent||!value.opponent||
    !Number.isSafeInteger(value.expiresAt)||!dateMs(value.expiresAt)||value.expiresAt===0||
    !['state','opponent','expiresAt'].every(k=>Object.hasOwn(value,k))||
    Object.keys(value).some(k=>!['state','opponent','expiresAt','scheduledId'].includes(k))||
    Object.hasOwn(value,'scheduledId')&&!validId(value.scheduledId))return null;
 return {state:value.state,opponent:value.opponent,expiresAt:value.expiresAt,...(value.scheduledId?{scheduledId:value.scheduledId}:{})};
}
export function samePreMatch(left,right){
 return !!left&&!!right&&!!norm(left.opponent)&&norm(left.opponent)===norm(right.opponent)&&(left.scheduledId??null)===(right.scheduledId??null);
}
function availablePreMatch(data,now){
 const p=readPreMatch(data?.preMatch);
 if(!p||p.expiresAt<=now||p.expiresAt>now+preMatchTtl||['live','break'].includes(data?.match?.status))return null;
 if(p.scheduledId&&!data.schedule.some(x=>x.id===p.scheduledId&&norm(x.opponent)===norm(p.opponent)))return null;
 return p;
}
// Schedule is context only: the published preparation never implies LIVE.
export function preparationTiming(data,preMatch,now=Date.now()){
 const stage=readPreMatch(preMatch);
 if(!stage?.scheduledId||stage.expiresAt<=now||stage.expiresAt>now+preMatchTtl)return null;
 const fixture=data?.schedule?.find(x=>x.id===stage.scheduledId&&norm(x.opponent)===norm(stage.opponent));
 if(!fixture||!dateMs(fixture.startAt)||fixture.startAt===0)return null;
 return {fixture,remaining:Math.max(0,fixture.startAt-now)};
}
/** Exact public scheduledId only. Never guess a match from names or dates. */
export function fixtureState(data,id,now=Date.now(),{allowPreMatch=true}={}){
 if(!data)return {mode:'empty'};
 if(!validId(id))return {mode:'unavailable'};
 if(data.match?.scheduledId===id)return {mode:data.match.status,match:data.match};
 const next=data.schedule.find(x=>x.id===id),preMatch=allowPreMatch?availablePreMatch(data,now):null;
 if(preMatch?.scheduledId===id)return {mode:preMatch.state,preMatch};
 return next?{mode:next.startAt>now?'upcoming':'waiting',next,remaining:Math.max(0,next.startAt-now)}:{mode:'unavailable'};
}
export function scheduleSections(data,now=Date.now()){
 const items=(data?.schedule||[]).filter(x=>x.id!==data?.match?.scheduledId).slice().sort((a,b)=>a.startAt-b.startAt||a.id.localeCompare(b.id));
 const today=localDay(now);
 return {today:items.filter(x=>localDay(x.startAt)===today),future:items.filter(x=>localDay(x.startAt)!==today&&x.startAt>now),past:items.filter(x=>localDay(x.startAt)!==today&&x.startAt<=now).reverse()};
}
export function publicCompetitionName(value){
 if(typeof value!=='string')return '';
 const name=value.trim();
 return name.length<=100&&!/[\u0000-\u001f\u007f-\u009f]/.test(name)?name:'';
}
export function scheduleItem(x){
 if(!x||!validId(x.id)||!clean(x.opponent)||!dateMs(x.startAt)||x.startAt===0)throw Error('Проверьте соперника и дату матча');
 const logos={ours:x.logos?.ours??null,theirs:x.logos?.theirs??null},competition=publicCompetitionName(x.competition);
 return {id:x.id,opponent:clean(x.opponent),startAt:x.startAt,...((logos.ours||logos.theirs)&&validBoardLogos(logos)?{logos}:{}),...(competition?{competition}:{})};
}
export function sortedSchedule(items){return items.map(scheduleItem).sort((a,b)=>a.startAt-b.startAt||a.id.localeCompare(b.id)).slice(0,MAX_SCHEDULE);}
export function localDay(t){const d=new Date(t);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
export function matchingSchedule(schedule,d){const candidates=schedule.filter(x=>norm(x.opponent)===norm(d.opponent)&&localDay(x.startAt)===d.date);return candidates.length===1?candidates[0]:null;}
// Only timing and counts leave the coach's device. Never send local clock or player state.
function publicTimeoutOf(s,d){
 const t=s.activeTimeout;if(!t||s.finished||s.setEnded)return null;
 const startedAt=Date.parse(t.startedAt),set=s.sets.length+1;
 let ownStreak=0;
 for(let i=s.timeline.length-1;i>=0;i--){
  const e=s.timeline[i];if(e.set!==set)break;if(e.type!=='rally')continue;
  if(e.side!=='ours')break;if(++ownStreak===99)break;
 }
 return {side:t.side,startedAt,deadline:t.deadline,remaining:matchLimits(d).timeouts-s.timeouts[t.side],ownStreak};
}
function readPublicTimeout(t,m,updatedAt){
 if(m.status!=='live'||!t||!sides.includes(t.side)||!Number.isSafeInteger(t.startedAt)||!dateMs(t.startedAt)||t.startedAt<m.startedAt||t.startedAt>updatedAt+60000||
  !dateMs(t.deadline)||t.deadline!==t.startedAt+timeoutDurationMs||!int(t.remaining,4)||!int(t.ownStreak,99)||t.ownStreak>m.score.ours)return null;
 const {side,startedAt,deadline,remaining,ownStreak}=t;return {side,startedAt,deadline,remaining,ownStreak};
}
export function publicTimeoutRemaining(match,now=Date.now()){
 const t=match?.timeout;if(match?.status!=='live'||!t||t.deadline<=now)return null;
 return Math.min(timeoutDurationMs/1000,Math.ceil((t.deadline-now)/1000));
}
// Separate opt-in until the public projection has passed its own publisher/rules acceptance.
export const MATCHDAY_CANDIDATE=Object.freeze({});
function projectSpotlight(d,s,numbers,events){
 if(s.finished){
  if(!numbers||!d.mvp)return null;
  const selection=confirmedMatchMvp(d,s,d.mvp),awards={};
  for(const [side,roster] of [['ours',d.ourPlayers],['theirs',d.awayPlayers]]){
   const pick=selection[side],number=pick?.number??roster.find(p=>p.id===pick?.playerId)?.number;
   if(int(number,99))awards[side]=number;
  }
  return Object.keys(awards).length?{kind:'mvp',...awards}:null;
 }
 const pressure=matchPressure(d,s);
 if(!pressure)return null;
 const mark={set:s.sets.length+1,at:s.score.ours+':'+s.score.theirs};
 if(pressure.matchPoint.length)return {kind:'point',...mark,...Object.fromEntries(pressure.matchPoint.map(side=>[side,true]))};
 if(pressure.setPoint.length)return {kind:'setPoint',...mark,...Object.fromEntries(pressure.setPoint.map(side=>[side,true]))};
 const comeback=events?setStory(s.timeline,{set:mark.set,target:pressure.target})?.comeback:null;
 if(comeback)return {kind:'comeback',...mark,side:comeback.side,phase:comeback.phase,deficit:comeback.deficit,from:comeback.from};
 if(pressure.closeFinish)return {kind:'tight',...mark};
 return pressure.decider?{kind:'decider',...mark,target:pressure.target}:null;
}

function readSpotlight(m){
 const v=m.spotlight;
 if(!v||typeof v!=='object'||Array.isArray(v))return null;
 const hasSides=v.kind==='point'||v.kind==='setPoint';
 const allowed=v.kind==='mvp'?['kind','ours','theirs']:['kind','set','at',...(hasSides?sides:v.kind==='comeback'?['side','phase','deficit','from']:v.kind==='decider'?['target']:[])];
 if(Object.keys(v).some(k=>!allowed.includes(k)))return null;
 const present=sides.filter(side=>Object.hasOwn(v,side));
 if(v.kind==='mvp')return m.status==='finished'&&present.length&&present.every(side=>int(v[side],99))?{...v}:null;
 if(m.status!=='live'||v.set!==m.set||!score(m.score)||v.at!==m.score.ours+':'+m.score.theirs)return null;
 if(v.kind==='decider'&&(!Object.hasOwn(v,'target')||int(v.target,99)&&v.target>0))return {...v};
 if(v.kind==='tight'&&Math.abs(m.score.ours-m.score.theirs)<=2&&m.score.ours+m.score.theirs>0)return {...v};
 if(v.kind==='comeback'&&sides.includes(v.side)&&int(v.deficit,99)&&v.deficit>=3&&int(v.from,19998)){
  const other=v.side==='ours'?'theirs':'ours',margin=m.score[v.side]-m.score[other];
  const phaseOk=v.phase==='ahead'?margin>0:v.phase==='level'?margin===0:v.phase==='closing'&&margin<0&&v.deficit+margin>=2;
  if(phaseOk&&v.from>=v.deficit&&v.from<m.score.ours+m.score.theirs&&m.score[other]>=v.deficit)return {...v};
 }
 return hasSides&&present.length&&present.every(side=>v[side]===true)?{...v}:null;
}

// Feedback identity excludes the score when a single phase persists over several points.
export function liveDrama(match,team){
 if(match?.status!=='live'||match?.timeout)return null;
 const v=readSpotlight(match),base=match.id+'/'+match.set;
 const names={ours:team,theirs:match.opponent};
 if(v?.kind==='point'||v?.kind==='setPoint'){
  const teams=sides.filter(side=>v[side]);
  return {key:[base,v.kind,...teams].join('/'),kind:v.kind==='point'?'matchPoint':'setPoint',
   title:v.kind==='point'?'Матчбол':'Сетбол',detail:teams.map(side=>names[side]).join(' / ')};
 }
 if(v?.kind==='comeback')return {key:[base,v.kind,v.side,v.from,v.phase].join('/'),kind:'comeback',side:v.side,phase:v.phase,
  title:{ahead:'Камбэк',level:'Сравняли счёт',closing:'Сокращают отставание'}[v.phase],detail:names[v.side]+' · отставание было '+v.deficit};
 if(v?.kind==='tight')return {key:base+'/tight',kind:'tight',title:'Напряжённая концовка',detail:'Партия '+match.set};
 return null;
}

export function projectMatch(d,{events=true,numbers=false,stats=true,scheduledId=null,courtCapability,matchdayCapability}={}){
 const s=replayDetailed(d),wins=s.sets.filter(x=>x.ours>x.theirs).length;
 const spotlight=matchdayCapability===MATCHDAY_CANDIDATE?projectSpotlight(d,s,numbers,events):null;
 const players={ours:d.ourPlayers,theirs:d.awayPlayers};
 const recent=events?s.timeline.filter(x=>x.type==='rally').slice(-MAX_EVENTS).map(x=>{
  const p=players[x.actor].find(p=>p.id===x.player);
  return {set:x.set,score:clean(x.score,20),side:x.side,kind:x.kind,...(x.kind==='kill'&&x.ending==='clean'?{cleanAttack:true}:{}),actor:x.actor,...(numbers&&p&&int(p.number,99)?{number:p.number}:{})};
 }):[];
 // Publish positive contributions only. Never expose a player's defensive scouting or health data.
 const rows=stats&&numbers?sides.flatMap(side=>players[side].filter(p=>int(p.number,99)).map(p=>{
  const a=s.sides[side].stats[p.id]||{};return {side,number:p.number,points:a.points||0,attack:a.attackKills||0,tip:a.tipKills||0,ace:a.aces||0,block:a.blocks||0};
 }).filter(p=>p.points>0)).slice(0,100):[];
 const logos=validBoardLogos(d.boardLogos)?d.boardLogos:null,timeout=publicTimeoutOf(s,d);
 const court=projectPublicCourt(d,s,{capability:courtCapability,numbers});
 const match={...(spotlight?{spotlight}:{}),...(logos?{logos}:{}),...(court?{court}:{}),id:'match_'+Date.parse(d.startedAt),opponent:clean(d.opponent),startedAt:Date.parse(d.startedAt),status:s.finished?'finished':s.setEnded?'break':'live',set:s.setEnded?s.sets.length:s.sets.length+1,score:{...s.score},setsWon:{ours:wins,theirs:s.sets.length-wins},sets:s.sets.map(x=>({...x})),serve:s.serve,colors:{...(d.boardColors||defaultBoardColors)},events:recent,stats:rows,...(timeout?{timeout}:{}),...(scheduledId&&validId(scheduledId)?{scheduledId}:{})};
 const motion=events&&courtCapability===COURT_PUBLIC?projectPublicCourtMotion(d,match,COURT_PUBLIC,{numbers,state:s}):null;
 if(motion)match.courtMotion=motion;
 return match;
}
export function archiveMatch(m){return {id:m.id,opponent:m.opponent,startedAt:m.startedAt,setsWon:{...m.setsWon},sets:m.sets.map(x=>({...x}))};}
export async function savedResult(m){
 if(!m||!validId(m.id)||!clean(m.opponent)||!/^\d{4}-\d{2}-\d{2}$/.test(m.date)||!Array.isArray(m.sets)||!m.sets.length||m.sets.length>5||m.sets.some(x=>!score(x)||x.ours===x.theirs))throw Error('Проверьте дату, соперника и счёт партий');
 const day=Date.parse(m.date+'T12:00:00Z');
 if(!dateMs(day)||new Date(day).toISOString().slice(0,10)!==m.date||m.date>localDay(Date.now()))throw Error('Дата результата некорректна');
 if(m.detail){const d=projectMatch(m.detail,{events:false,numbers:false,stats:false});if(d.status!=='finished')throw Error('Матч ещё не завершён');return archiveMatch(d);}
 // Stable opaque public ID; no internal record ID or player information is published.
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('teachapp-public-result:'+m.id));
 const id='result_'+Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
 const sets=m.sets.map(score),ours=sets.filter(x=>x.ours>x.theirs).length;
 return {id,opponent:clean(m.opponent),startedAt:day,setsWon:{ours,theirs:sets.length-ours},sets};
}
export function sortedArchive(rows){return rows.slice().sort((a,b)=>b.startedAt-a.startedAt||a.id.localeCompare(b.id)).slice(0,MAX_ARCHIVE);}
export function resultFixtures(schedule,m,activeId){return schedule.filter(x=>x.id!==activeId&&norm(x.opponent)===norm(m.opponent)&&localDay(x.startAt)===m.date);}
export function buildPortal(team,schedule,match,archive,now=Date.now(),{courtCapability,motionCapability,preMatch,preMatchCapability,matchdayCapability}={}){
 const {logos,court,courtMotion,spotlight,...scoreboard}=match||{};
 const confirmed=spotlight&&matchdayCapability===MATCHDAY_CANDIDATE?readSpotlight(match):null;
 if(confirmed)scoreboard.spotlight=confirmed;
 const publicCourt=courtCapability===COURT_PUBLIC;
 const candidateCourt=(courtCapability===COURT_CANDIDATE||publicCourt)&&scoreboard.status==='live'?readPublicCourt(court):null;
 if(candidateCourt)scoreboard.court=candidateCourt;
 const eligibleMotion=(publicCourt&&['live','break'].includes(scoreboard.status)||motionCapability===COURT_MOTION)&&readPublicCourtMotion(courtMotion,scoreboard);
 if(eligibleMotion)scoreboard.courtMotion=eligibleMotion;
 const publicSchedule=sortedSchedule(schedule);
 const prep=preMatchCapability===PREMATCH_CANDIDATE?availablePreMatch({preMatch,schedule:publicSchedule,match},now):null;
 return {...(logos?{logos}:{}),schema:PORTAL_SCHEMA,team:clean(team)||'Команда',updatedAt:now,schedule:publicSchedule,...(prep?{preMatch:prep}:{}),...(match?{match:scoreboard}:{}),archive:sortedArchive(archive)};
}
export function portalState(data,now=Date.now(),{allowPreMatch=true}={}){
 if(!data)return {mode:'empty'};
 const m=data.match;
 if(m&&['live','break'].includes(m.status))return {mode:m.status,match:m};
 const preMatch=allowPreMatch?availablePreMatch(data,now):null;if(preMatch)return {mode:preMatch.state,preMatch};
 // A published result today wins over an obsolete waiting fixture. Manual
 // results encode a calendar date at UTC noon; detailed matches use local time.
 const today=localDay(now),results=fanResults(data);
 const result=results.find(x=>(x.id.startsWith('result_')?new Date(x.startedAt).toISOString().slice(0,10):localDay(x.startedAt))===today);
 if(result)return m?.status==='finished'&&m.id===result.id?{mode:'finished',match:m}:{mode:'finished',result};
 const groups=scheduleSections(data,now);
 const next=groups.today.find(x=>x.startAt>now)||groups.future[0]||groups.today.at(-1);
 if(next)return {mode:next.startAt>now?'upcoming':'waiting',next,remaining:Math.max(0,next.startAt-now),last:m?.status==='finished'?m:null};
 const last=results[0];
 if(last)return m?.status==='finished'&&m.id===last.id?{mode:'finished',match:m}:{mode:'finished',result:last};
 return {mode:'empty'};
}
export function countdown(ms){const s=Math.max(0,Math.ceil(ms/1000));return [Math.floor(s/86400),Math.floor(s/3600)%24,Math.floor(s/60)%60,s%60];}
/** Reader validates untrusted Firebase data; no arbitrary HTML, images or URLs. Empty arrays are omitted by RTDB. */
export function readPortal(raw){
 if(!raw||raw.schema!==PORTAL_SCHEMA||!clean(raw.team)||!dateMs(raw.updatedAt))return null;
 const validSets=v=>list(v).map(score).filter(Boolean).slice(0,5);
 const archived=v=>v&&validId(v.id)&&clean(v.opponent)&&dateMs(v.startedAt)&&score(v.setsWon)?{id:v.id,opponent:clean(v.opponent),startedAt:v.startedAt,setsWon:score(v.setsWon),sets:validSets(v.sets)}:null;
 let match=null;
 const m=raw.match,common=archived(m);
 if(common&&['live','break','finished'].includes(m.status)&&int(m.set,5)&&m.set>0&&score(m.score)&&sides.includes(m.serve)){
  const logos={ours:raw.logos?.ours??null,theirs:raw.logos?.theirs??null};
  const timeout=readPublicTimeout(m.timeout,m,raw.updatedAt);
  const court=m.status==='live'?readPublicCourt(m.court):null;
  const spotlight=readSpotlight(m);
  match={...common,...(spotlight?{spotlight}:{}),...(court?{court}:{}),...(timeout?{timeout}:{}),...(validBoardLogos(logos)?{logos}:{}),status:m.status,set:m.set,score:score(m.score),serve:m.serve,colors:validBoardColors(m.colors)?m.colors:defaultBoardColors,
   ...(validId(m.scheduledId)?{scheduledId:m.scheduledId}:{}),
   events:list(m.events).filter(x=>x&&int(x.set,5)&&typeof x.score==='string'&&/^\d{1,4}:\d{1,4}$/.test(x.score)&&sides.includes(x.side)&&sides.includes(x.actor)&&Object.hasOwn(reasons,x.kind)).slice(-MAX_EVENTS).map(x=>({set:x.set,score:x.score,side:x.side,actor:x.actor,kind:x.kind,...(x.kind==='kill'&&x.cleanAttack===true?{cleanAttack:true}:{}),...(int(x.number,99)?{number:x.number}:{})})),
   stats:list(m.stats).filter(x=>x&&sides.includes(x.side)&&int(x.number,99)&&['points','attack','tip','ace','block'].every(k=>int(x[k]))).slice(0,100).map(x=>({side:x.side,number:x.number,points:x.points,attack:x.attack,tip:x.tip,ace:x.ace,block:x.block}))};
 }
 const schedule=[];for(const x of list(raw.schedule).slice(0,MAX_SCHEDULE)){try{schedule.push(scheduleItem(x));}catch{}}
 if(match){const motion=readPublicCourtMotion(m.courtMotion,match);if(motion)match.courtMotion=motion;}
 // Validate structure now; expiration is evaluated against the current clock
 // by state selectors, not by CAS comparison of immutable stored bytes.
 const preMatch=readPreMatch(raw.preMatch);
 return {schema:PORTAL_SCHEMA,team:clean(raw.team),updatedAt:raw.updatedAt,schedule:sortedSchedule(schedule),match,archive:list(raw.archive).map(archived).filter(Boolean).slice(0,MAX_ARCHIVE),...(preMatch?{preMatch}:{})};
}

/** Results are derived solely from the published archive and completed current match. */
export function fanResults(data){
 const rows=new Map((data?.archive||[]).map(x=>[x.id,x]));
 if(data?.match?.status==='finished')rows.set(data.match.id,archiveMatch(data.match));
 return [...rows.values()].sort((a,b)=>b.startedAt-a.startedAt||a.id.localeCompare(b.id));
}
export function resultOutcome(x){return x.setsWon.ours>x.setsWon.theirs?'win':x.setsWon.ours<x.setsWon.theirs?'loss':'draw';}
export function resultSummary(rows){
 const counts={win:0,loss:0,draw:0};for(const x of rows)counts[resultOutcome(x)]++;
 let streak=0;
 // Manual results only have a date. On a mixed-outcome day with unknown order,
 // do not invent a streak; exact live timestamps can be ordered.
 const day=x=>x.id.startsWith('result_')?new Date(x.startedAt).toISOString().slice(0,10):localDay(x.startedAt);
 const groups=new Map();for(const x of rows){const k=day(x);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x);}
 outer:for(const k of [...groups.keys()].sort().reverse()){
  const group=groups.get(k).slice().sort((a,b)=>b.startedAt-a.startedAt);
  if(group.some(x=>x.id.startsWith('result_'))&&group.some(x=>resultOutcome(x)!=='win'))break;
  for(const x of group){if(resultOutcome(x)!=='win')break outer;streak++;}
 }
 return {...counts,total:rows.length,streak};
}

/** Describe only the published, consecutive suffix of rallies. No rules or
 * complete-history assumptions; scores are checked against each point. */
export function publicMatchMoments(match){
 const result=[];let prev=null,run=0,runSide=null,leader=null;
 for(const e of match.events||[]){
  if(!/^\d{1,4}:\d{1,4}$/.test(e.score)||!sides.includes(e.side)||!Number.isInteger(e.set))continue;
  const [ours,theirs]=e.score.split(':').map(Number);
  const consecutive=prev&&prev.set===e.set&&ours-prev.ours===(e.side==='ours'?1:0)&&theirs-prev.theirs===(e.side==='theirs'?1:0);
  if(!consecutive){run=0;runSide=null;leader=null;}
  const notes=[];
  if(consecutive&&ours===theirs)notes.push('Счёт сравнялся');
  const ahead=ours===theirs?null:ours>theirs?'ours':'theirs';
  if(ahead&&leader&&ahead!==leader)notes.push('Смена лидера');
  if(ahead)leader=ahead;
  run=runSide===e.side?run+1:1;runSide=e.side;
  if(run>=3)notes.push('Серия: '+run+' подряд (видимая история)');
  const final=match.sets?.[e.set-1];
  if(final&&final.ours===ours&&final.theirs===theirs)notes.push('Партия завершена');
  result.push({...e,notes});
  prev={set:e.set,ours,theirs};
 }
 return result;
}

/** Commentary is deterministic, based exclusively on the public event suffix.
 * No assumed set target: custom regulations are not part of this projection. */
export function liveCommentary(match,team,{includeDrama=true}={}){
 const rows=publicMatchMoments(match),e=rows.at(-1);
 if(!e||!match.score||e.set!==match.set||e.score!==match.score.ours+':'+match.score.theirs)return null;
 const names={ours:team,theirs:match.opponent},winner=names[e.side],actor=names[e.actor];
 const action={ace:'Эйс',kill:'Результативная атака',tip:'Результативная скидка',block:'Результативный блок'}[e.kind];
 const detail=action?action+' · '+actor+(e.number!=null?' · №'+e.number:''):e.kind==='point'?'Очко без детализации':(reasons[e.kind]||'Розыгрыш')+' · '+actor;
 const notes=e.notes;
 const drama=includeDrama?liveDrama(match,team):null;
 let headline=winner+' получает очко';
 let kind=action?e.kind:'point';
 if(match.status==='finished'&&notes.includes('Партия завершена')&&match.setsWon.ours!==match.setsWon.theirs){headline=names[match.setsWon.ours>match.setsWon.theirs?'ours':'theirs']+' выигрывает матч';kind='match';}
 else if(notes.includes('Партия завершена')){headline=winner+' выигрывает партию';kind='set';}
 else if(drama&&['matchPoint','setPoint','comeback'].includes(drama.kind)){headline=drama.title+' · '+drama.detail;kind=drama.kind;}
 else if(notes.includes('Смена лидера'))headline=winner+' выходит вперёд';
 else if(notes.includes('Счёт сравнялся'))headline='Счёт сравнялся';
 else if(notes.some(n=>n.startsWith('Серия:')))headline=winner+' продолжает серию очков';
 // Only the contiguous, same-set suffix of at most eight rallies.
 const recent=[e];for(let i=rows.length-2;i>=0&&recent.length<8;i--){
  const prior=rows[i],next=recent[0];if(prior.set!==next.set)break;
  const [a,b]=prior.score.split(':').map(Number),[c,d]=next.score.split(':').map(Number);
  if(c-a!==(next.side==='ours'?1:0)||d-b!==(next.side==='theirs'?1:0))break;
  recent.unshift(prior);
 }
 const ours=recent.filter(r=>r.side==='ours').length;
 return {headline,detail,kind,side:drama?.side&&kind==='comeback'?drama.side:e.side,rallySide:e.side,score:e.score,set:e.set,notes,initiative:{ours,theirs:recent.length-ours,total:recent.length}};
}
/** Feedback only for a newly confirmed single rally, never snapshot, correction,
 * missed sequence, heartbeat, or unrelated match. */
export function liveFeedback(before,after,team){
 if(!before||!after||before.id!==after.id||before.status!=='live'||before.set!==after.set)return null;
 const c=liveCommentary(after,team);if(!c)return null;
 const other=c.rallySide==='ours'?'theirs':'ours';
 if(after.score[c.rallySide]!==before.score[c.rallySide]+1||after.score[other]!==before.score[other])return null;
 const drama=liveDrama(after,team);
 return {...c,...(drama?.kind===c.kind&&!['set','match'].includes(c.kind)?{drama}:{}),
  key:[after.id,c.set,c.score].join('/')};
}

// Observe every accepted snapshot (including silent baselines). A score
// correction may change the display but must not reissue an effect or speech.
export function createLiveFeedbackGate(){
 const high=new Map();
 return match=>{
  if(!match||!int(match.set,5)||!score(match.score))return false;
  const total=match.score.ours+match.score.theirs,old=high.get(match.id);
  if(old&&(match.set<old.set||match.set===old.set&&total<=old.total))return false;
  high.delete(match.id);high.set(match.id,{set:match.set,total});
  if(high.size>24)high.delete(high.keys().next().value);
  return true;
 };
}

/** Only the public scoreboard and published suffix can be compared. This is
 * not proof of identical private drafts. No unpublished data is returned. */
export function checkHandoffMatch(local,remote){
 if(!local||local.mode!=='dual'||!remote||!['live','break'].includes(remote.status))throw Error('Нужен локальный черновик текущего подробного матча');
 const numbered=remote.events.some(e=>e.number!=null)||remote.stats.length>0;
 const projected=projectMatch(local,{events:remote.events.length>0,numbers:numbered,stats:remote.stats.length>0,scheduledId:remote.scheduledId});
 const keys=['id','opponent','startedAt','status','set','score','setsWon','sets','serve'];
 const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
 const equal=(a,b)=>canonical(a)===canonical(b);
 if(keys.some(k=>!equal(projected[k],remote[k])))throw Error('Локальный черновик и опубликованный счёт различаются. Передача остановлена.');
 const suffix=projected.events.slice(-remote.events.length);
 if(remote.events.length&&(!equal(suffix.map(e=>{const {number,cleanAttack,...rest}=e;return rest;}),remote.events.map(e=>{const {number,cleanAttack,...rest}=e;return rest;}))||remote.events.some((e,i)=>(e.number!=null&&e.number!==suffix[i]?.number)||(e.cleanAttack===true&&suffix[i]?.cleanAttack!==true))))throw Error('Опубликованная история розыгрышей отличается от локального черновика.');
 if(remote.timeout&&!equal(projected.timeout,remote.timeout))throw Error('Опубликованный тайм-аут отличается от локального черновика.');
 if(remote.stats.length&&!equal(projected.stats,remote.stats))throw Error('Опубликованная статистика отличается от локального черновика.');
 return {id:remote.id,opponent:remote.opponent,set:remote.set,score:{...remote.score},setsWon:{...remote.setsWon},events:remote.events.length,stats:remote.stats.length};
}

/** Stream transport and score freshness are independent: a connected viewer
 * can still be looking at a stale publisher heartbeat. */
export function viewerFreshness(data,{connected=false,awaitingSnapshot=true,now=Date.now()}={}){
 const live=!!data?.match&&['live','break'].includes(data.match.status),delta=data?now-data.updatedAt:null,age=delta===null?null:Math.max(0,Math.floor(delta/1000));
 const clockMismatch=delta!==null&&delta< -60000,stale=live&&(delta>90000||clockMismatch);
 return {live,age,clockMismatch,stale,fresh:connected&&!awaitingSnapshot&&!stale,transport:connected&&!awaitingSnapshot};
}
export const publicStatMetrics={points:'Очки',attack:'Результативные атаки',tip:'Скидки',ace:'Эйсы',block:'Блоки'};
export function publicStatRows(rows,side,metric='points'){
 if(!sides.includes(side)||!Object.hasOwn(publicStatMetrics,metric))throw Error('Выберите публичный показатель');
 return rows.filter(x=>x.side===side).slice().sort((a,b)=>b[metric]-a[metric]||b.points-a.points||a.number-b.number);
}

export function rallyHighlight(event){
 if(event?.kind==='ace')return 'Эйс!';
 if(event?.kind==='block')return 'Блок!';
 if(event?.kind==='kill'&&event.cleanAttack===true)return 'Атака в чистое поле!';
 return null;
}

// Older RTDB rules may reject optional match fields. Preserve identities, score and CAS.
// First remove only timeout, so a supported clean-attack effect is not lost.
export function withoutCleanAttack(portal){if(!portal?.match?.events?.some(e=>e.cleanAttack===true))return portal;return {...portal,match:{...portal.match,events:portal.match.events.map(({cleanAttack,...event})=>event)}};}
export function withoutPublicTimeout(portal){if(!portal?.match?.timeout)return portal;const {timeout,...match}=portal.match;return {...portal,match};}
export function withoutLiveCourt(portal){
 if(!portal?.match?.court&&!portal?.match?.courtMotion)return portal;
 const {court,courtMotion,...match}=portal.match;
 return {...portal,match};
}
export async function writeLiveCourtCompatible(client,desired,etag,beforeFallback=()=>{},onUnsupported=()=>{}){
 const baseline=withoutLiveCourt(desired);
 if(baseline===desired)return writeHighlightCompatible(client,desired,etag,beforeFallback);
 try{return await client.write(desired,etag);}
 catch(error){
  if(![401,403].includes(error.status))throw error;
  onUnsupported();
  await beforeFallback(baseline);
  return writeHighlightCompatible(client,baseline,etag,beforeFallback);
 }
}
export async function writeHighlightCompatible(client,desired,etag,beforeFallback=()=>{}){
 const noTimeout=withoutPublicTimeout(desired),legacy=withoutCleanAttack(noTimeout);
 const candidates=[...new Set([desired,noTimeout,legacy])];
 for(let i=0;i<candidates.length;i++){
  const data=candidates[i];if(i)await beforeFallback(data);
  try{return await client.write(data,etag);}
  catch(e){if(![401,403].includes(e.status)||i===candidates.length-1)throw e;}
 }
}
