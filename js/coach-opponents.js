// Private team-scoped scouting; only recorded outcomes, no estimated ratings.
import {matchScore,playerAttendance,playerTrainingLoad} from './coach.js';
import {todayIso,addDays,uid} from './model.js';
import {transaction} from './db.js';
import {validPeriod,active} from './health.js';
import {replayDetailed,scoutSummary,rallySummary} from './match-protocol.js';
import {goalProgress} from './coach-goals.js';
export const opponentKey=s=>String(s??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
const cardError=()=>Error('Проверьте карточку соперника');
const rosterError=()=>Error('Проверьте состав: до 30 игроков, номера от 0 до 99 без повторов, имя до 100 символов');
const rosterName=n=>typeof n==='string'&&n===n.trim()&&n.length<=100&&!/[\u0000-\u001f\u007f]/.test(n);
export function validateOpponentRoster(rows){
 if(!Array.isArray(rows)||rows.length>30||rows.some(r=>!r||Object.keys(r).length!==2||!Object.hasOwn(r,'number')||!Object.hasOwn(r,'name')||!Number.isInteger(r.number)||r.number<0||r.number>99||!rosterName(r.name))||new Set(rows.map(r=>r.number)).size!==rows.length)throw rosterError();
 return rows;
}
export function parseOpponentRoster(text){
 if(typeof text!=='string'||text.length>5000)throw rosterError();
 const rows=text.split(/\r?\n/).flatMap(line=>{
  if(!line.trim())return [];
  const m=/^#?(\d{1,2})(?:[ \t]*[;,][ \t]*|[ \t]+)?(.*)$/.exec(line.trim());
  // A jersey number must end or be separated from its optional name.
  if(!m||!/^#?\d{1,2}(?:$|[ \t;,])/.test(line.trim()))throw rosterError();
  return [{number:Number(m[1]),name:m[2].trim()}];
 });
 return validateOpponentRoster(rows);
}
const validMatchId=id=>typeof id==='string'&&id.trim()===id&&id.length>0&&id.length<=200;
function validateHistoryLinks(links){
 if(!Array.isArray(links)||links.length>200||links.some(r=>!r||Object.keys(r).length!==2||!validMatchId(r.matchId)||typeof r.include!=='boolean')||
  new Set(links.map(r=>r.matchId)).size!==links.length)throw cardError();
}
function validatePlayerIdentities(identities){
 if(!Array.isArray(identities)||identities.length>50)throw cardError();
 const players=new Set(),ids=new Set();let total=0;
 for(const identity of identities){
  if(!identity||Object.keys(identity).length!==3||!validMatchId(identity.id)||ids.has(identity.id)||!rosterName(identity.label)||!identity.label||
   !Array.isArray(identity.refs)||!identity.refs.length)throw cardError();
  ids.add(identity.id);
  const meetings=new Set();
  for(const ref of identity.refs){
   if(!ref||Object.keys(ref).length!==2||!validMatchId(ref.matchId)||!validMatchId(ref.playerId)||meetings.has(ref.matchId))throw cardError();
   const key=JSON.stringify([ref.matchId,ref.playerId]);
   if(players.has(key)||++total>300)throw cardError();
   meetings.add(ref.matchId);players.add(key);
  }
 }
}
export function validateOpponentNote(r){
 if(!r||Object.keys(r).some(k=>!['id','kind','teamId','opponent','notes','updatedAt','roster','historyLinks','playerIdentities'].includes(k))||r.kind!=='opponentNote'||!['id','teamId','opponent'].every(k=>typeof r[k]==='string'&&r[k].trim()&&r[k].length<=200)||typeof r.notes!=='string'||r.notes.length>8000||typeof r.updatedAt!=='string'||!Number.isFinite(Date.parse(r.updatedAt)))throw cardError();
 if(r.roster!==undefined)validateOpponentRoster(r.roster);
 if(r.historyLinks!==undefined)validateHistoryLinks(r.historyLinks);
 if(r.playerIdentities!==undefined)validatePlayerIdentities(r.playerIdentities);
}
const isMoreRecent=(a,b)=>!b||Date.parse(a.updatedAt)>Date.parse(b.updatedAt)||Date.parse(a.updatedAt)===Date.parse(b.updatedAt)&&String(a.id)>String(b.id);
function notesByOpponent(teamId,notes){
 const grouped=new Map();
 for(const n of notes)if(n.teamId===teamId){const key=opponentKey(n.opponent);if(key&&isMoreRecent(n,grouped.get(key)))grouped.set(key,n);}
 return grouped;
}
export function savedOpponentRoster(teamId,name,notes){
 const roster=notesByOpponent(teamId,notes).get(opponentKey(name))?.roster;
 return roster===undefined?null:structuredClone(validateOpponentRoster(roster));
}
export async function loadSavedOpponentRoster(teamId,name){
 if(!teamId||!opponentKey(name))return null;
 return transaction(['workRecords'],'readonly',async s=>savedOpponentRoster(teamId,name,await s.workRecords.index('kind').getAll('opponentNote')));
}
export async function loadSavedOpponentRosters(teamId){
 if(!teamId)return [];
 return transaction(['workRecords'],'readonly',async s=>[...notesByOpponent(teamId,await s.workRecords.index('kind').getAll('opponentNote')).values()]
  .filter(n=>n.roster?.length).map(n=>({name:n.opponent,roster:structuredClone(validateOpponentRoster(n.roster))})).sort((a,b)=>a.name.localeCompare(b.name,'ru')));
}
// Merge only the field this editor owns. A note edit cannot discard a roster
// saved in a second tab while the prompt was open (and vice versa).
export async function saveOpponentProfile(teamId,name,patch){
 if(!patch||Object.keys(patch).length!==1||!Object.hasOwn(patch,'notes')&&!Object.hasOwn(patch,'roster'))throw cardError();
 const opponent=String(name??'').trim();if(!opponentKey(opponent)||opponent.length>200||typeof teamId!=='string'||!teamId)throw cardError();
 if(Object.hasOwn(patch,'roster'))validateOpponentRoster(patch.roster);
 if(Object.hasOwn(patch,'notes')&&(typeof patch.notes!=='string'||patch.notes.length>8000))throw cardError();
 return transaction(['coachTeams','workRecords'],'readwrite',async s=>{
  const team=await s.coachTeams.get(teamId);if(!team||team.archived)throw Error('Команда недоступна для редактирования');
  const old=notesByOpponent(teamId,await s.workRecords.index('kind').getAll('opponentNote')).get(opponentKey(opponent));
  const next={...(old||{id:uid('opponentNote'),kind:'opponentNote',teamId,opponent,notes:''}),...structuredClone(patch),updatedAt:new Date(Math.max(Date.now(),old?Date.parse(old.updatedAt)+1:0)).toISOString()};
  validateOpponentNote(next);await s.workRecords.put(next);return next;
 });
}
// A whole saved match, never a jersey number, is the unit of manual linking.
export async function saveOpponentHistoryLink(teamId,name,matchId,include){
 const opponent=String(name??'').trim();
 if(!teamId||!opponentKey(opponent)||opponent.length>200||!validMatchId(matchId)||
  include!==null&&typeof include!=='boolean')throw cardError();
 return transaction(['coachTeams','coachMatches','workRecords'],'readwrite',async s=>{
  const team=await s.coachTeams.get(teamId);if(!team||team.archived)throw Error('Команда недоступна для редактирования');
  const match=await s.coachMatches.get(matchId);
  if(include!==null&&(!match||match.teamId!==teamId))throw Error('Эта встреча не относится к архиву команды');
  const notes=notesByOpponent(teamId,await s.workRecords.index('kind').getAll('opponentNote')),key=opponentKey(opponent),old=notes.get(key);
  if(include===true&&[...notes].some(([other,r])=>other!==key&&r.historyLinks?.some(x=>x.matchId===matchId&&x.include)))throw Error('Встреча уже явно связана с другим соперником. Сначала отмените ту связь.');
  const historyLinks=(old?.historyLinks||[]).filter(x=>x.matchId!==matchId);
  if(include!==null)historyLinks.push({matchId,include});
  const next={...(old||{id:uid('opponentNote'),kind:'opponentNote',teamId,opponent,notes:''}),historyLinks,
   updatedAt:new Date(Math.max(Date.now(),old?Date.parse(old.updatedAt)+1:0)).toISOString()};
  validateOpponentNote(next);await s.workRecords.put(next);return next;
 });
}
function manualMatchIndex(notes){
 const index=new Map();
 for(const [key,n] of notes)for(const link of n.historyLinks||[]){
  if(!index.has(link.matchId))index.set(link.matchId,new Map());
  index.get(link.matchId).set(key,link.include);
 }
 return index;
}
function matchOpponent(m,notes,index){
 const key=opponentKey(m.opponent),manual=index.get(m.id);
 if(!manual)return key?{key,name:m.opponent}:null;
 const chosen=[...manual].filter(([,include])=>include).map(([k])=>k);
 // Conflicting links can arrive via account sync; do not silently double count.
 if(chosen.length>1)return null;
 if(chosen.length===1)return {key:chosen[0],name:notes.get(chosen[0]).opponent};
 if(manual.get(key)===false)return null;
 return key?{key,name:m.opponent}:null;
}
export async function saveOpponentPlayerLink(teamId,name,{matchId,playerId,identityId=null,label='',remove=false}={}){
 const opponent=String(name??'').trim();
 if(!teamId||!opponentKey(opponent)||opponent.length>200||!validMatchId(matchId)||!validMatchId(playerId)||
  identityId!==null&&!validMatchId(identityId)||typeof remove!=='boolean')throw cardError();
 return transaction(['coachTeams','coachMatches','workRecords'],'readwrite',async s=>{
  const team=await s.coachTeams.get(teamId);if(!team||team.archived)throw Error('Команда недоступна для редактирования');
  const notes=notesByOpponent(teamId,await s.workRecords.index('kind').getAll('opponentNote')),key=opponentKey(opponent),old=notes.get(key);
  const identities=structuredClone(old?.playerIdentities||[]),isRef=r=>r.matchId===matchId&&r.playerId===playerId;
  const existing=identities.find(row=>row.refs.some(isRef));
  if(remove){
   if(!existing)return old||null;
   existing.refs=existing.refs.filter(r=>!isRef(r));
  }else{
   const match=await s.coachMatches.get(matchId);
   if(!match||match.teamId!==teamId||matchOpponent(match,notes,manualMatchIndex(notes))?.key!==key||
    !match.detail?.awayPlayers?.some(x=>x.id===playerId))throw Error('Выберите игрока из связанной архивной встречи');
   const target=identities.find(r=>r.id===identityId);
   if(identityId!==null&&!target)throw Error('Игрок досье не найден');
   if(existing&&existing!==target)throw Error('Запись уже связана: сначала отмените её сопоставление');
   if(target){
    if(target.refs.some(x=>x.matchId===matchId&&x.playerId!==playerId))throw Error('Нельзя объединить двух разных игроков из одной встречи');
    if(!existing)target.refs.push({matchId,playerId});
   }else{
    if(!rosterName(label)||!label)throw Error('Задайте понятную подпись для игрока досье');
    if(identities.some(r=>opponentKey(r.label)===opponentKey(label)))throw Error('Подпись уже занята: выберите существующего игрока или задайте другую');
    identities.push({id:uid('opponentPlayer'),label,refs:[{matchId,playerId}]});
   }
  }
  const next={...(old||{id:uid('opponentNote'),kind:'opponentNote',teamId,opponent,notes:''}),
   playerIdentities:identities.filter(r=>r.refs.length),updatedAt:new Date(Math.max(Date.now(),old?Date.parse(old.updatedAt)+1:0)).toISOString()};
  validateOpponentNote(next);await s.workRecords.put(next);return next;
 });
}
export function opponentProfiles(teamId,matches,notes=[]){
 const groups=new Map(),index=notesByOpponent(teamId,notes),historyLinks=manualMatchIndex(index);
 const get=name=>{const key=opponentKey(name);if(!key)return null;if(!groups.has(key))groups.set(key,{key,name,matches:[],note:null,wins:0,losses:0,draws:0,setsFor:0,setsAgainst:0});return groups.get(key);};
 for(const m of matches.filter(m=>m.teamId===teamId).sort((a,b)=>b.date.localeCompare(a.date))){
  const side=matchOpponent(m,index,historyLinks);if(!side)continue;
  const g=get(side.name);if(!g)continue;const s=matchScore(m);g.matches.push(m);g.setsFor+=s.ours;g.setsAgainst+=s.theirs;
  if(s.ours>s.theirs)g.wins++;else if(s.ours<s.theirs)g.losses++;else g.draws++;
 }
 for(const n of index.values()){const g=get(n.opponent);if(g)g.note=n;}
 return [...groups.values()].sort((a,b)=>(b.matches[0]?.date||'').localeCompare(a.matches[0]?.date||'')||a.name.localeCompare(b.name,'ru'));
}
export function trainingOverview(view,{from='',to='',today}={}){
 const chosen=view.trainings.filter(t=>(!from||t.date>=from)&&(!to||t.date<=to));
 return {count:chosen.length,held:chosen.filter(t=>t.held&&(!today||t.date<=today)).length,players:view.players.map(p=>({player:p,attendance:playerAttendance(p.id,chosen,today),load:playerTrainingLoad(p.id,chosen,{from,to,today})}))};
}

/** Private pre-match evidence. Restrict by exact opponent and team, and never
 * combine match-local opponent player IDs across matches. All counts are observed. */
export function preMatchDossier(teamId,view,{opponent,date=todayIso(),today=todayIso(),limit=5,notes=[],goals=[]}={}){
 if(!teamId||!opponentKey(opponent)||!validPeriod(date,null)||!validPeriod(today,null)||limit!=='all'&&(!Number.isInteger(limit)||limit<1||limit>10))throw Error('Выберите соперника, дату и число матчей');
 const asOf=date<=today?addDays(date,-1):today,from=addDays(asOf,-13),key=opponentKey(opponent);
 const noteIndex=notesByOpponent(teamId,notes),links=manualMatchIndex(noteIndex);
 const eligible=view.matches.filter(m=>m.teamId===teamId&&m.date<=asOf);
 const available=eligible.filter(m=>matchOpponent(m,noteIndex,links)?.key===key).sort((a,b)=>b.date.localeCompare(a.date)||String(b.id||'').localeCompare(String(a.id||'')));
 const history=limit==='all'?available:available.slice(0,limit),timelines=[];
 const totals={wins:0,losses:0,draws:0,setsFor:0,setsAgainst:0,detailed:0,rallies:0,serve:0,serveWon:0,receive:0,receiveWon:0,knownZones:0,zoneTotal:0,zones:Array(6).fill(0)};
 for(const m of history){
  const score=matchScore(m);totals.wins+=Number(score.ours>score.theirs);totals.losses+=Number(score.ours<score.theirs);totals.draws+=Number(score.ours===score.theirs);totals.setsFor+=score.ours;totals.setsAgainst+=score.theirs;
  if(!m.detail)continue;
  const t=replayDetailed(m.detail).timeline,r=rallySummary(t).ours,z=scoutSummary(t,'theirs');
  timelines.push(t);
  totals.detailed++;totals.rallies+=r.serve+r.receive;totals.serve+=r.serve;totals.serveWon+=r.onServe;totals.receive+=r.receive;totals.receiveWon+=r.receiveWon;totals.knownZones+=z.knownZones;totals.zoneTotal+=z.total;z.zones.forEach((n,i)=>totals.zones[i]+=n);
 }
 const players=view.players.filter(p=>p.teamId===teamId&&!p.archived),trainings=view.trainings.filter(t=>t.teamId===teamId&&t.date>=from&&t.date<=asOf&&t.held),tests=(view.tests||[]).filter(t=>t.teamId===teamId);
 const roster=players.map(player=>({player,restrictions:(player.restrictions||[]).filter(r=>active(r,date)),attendance:playerAttendance(player.id,trainings,asOf),load:playerTrainingLoad(player.id,trainings,{from,to:asOf,today:asOf}),
  goals:goals.filter(g=>g.teamId===teamId&&g.playerId===player.id&&g.status==='active'&&g.from<=date).map(goal=>({goal,progress:goalProgress(goal,tests,asOf)}))}));
 const note=noteIndex.get(key)||null;
 const selected=new Map(history.map(m=>[m.id,m]));
 const confirmedPlayers=(note?.playerIdentities||[]).map(identity=>({id:identity.id,label:identity.label,sourceMatches:identity.refs.length,
  refs:identity.refs.flatMap(ref=>{
   const match=selected.get(ref.matchId),player=match?.detail?.awayPlayers?.find(p=>p.id===ref.playerId);
   return player?[{...ref,date:match.date,number:player.number,name:player.name}]:[];
  })}));
 return {date,asOf,from,history,eligible,timelines,available:available.length,totals,roster,note,confirmedPlayers,latestRoster:history.find(m=>m.detail?.awayPlayers?.length)?.detail.awayPlayers||[]};
}
