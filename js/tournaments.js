import * as db from './db.js';
import {uid} from './model.js';
import {validPeriod} from './health.js';
import {only,txt,opt,require} from './workbench.js';
export const systems={league:'Круговой турнир',knockout:'На выбывание',groups:'Две группы + плей-офф'};
export const formats={volleyball:'Волейбол (по партиям)',score:'Игровой счёт'};
const integer=(n,max=999)=>Number.isInteger(n)&&n>=0&&n<=max;
const timeOK=t=>t===''||typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
function pairList(teams,system){
 if(system==='league'){
  const ring=teams.map(t=>t.id);if(ring.length%2)ring.push(null);
  const list=[];
  for(let r=1;r<ring.length;r++){
   for(let i=0;i<ring.length/2;i++){const a=ring[i],b=ring[ring.length-1-i];if(a&&b)list.push({id:'r'+r+'m'+(i+1),round:r,a,b});}
   ring.splice(1,0,ring.pop());
  }return list;
 }
 let size=2;while(size<teams.length)size*=2;
 let seed=[1,2];while(seed.length<size){const n=seed.length*2+1;seed=seed.flatMap(x=>[x,n-x]);}
 const slots=seed.map(n=>teams[n-1]?.id??null),list=[];let previous=[];
 for(let r=1,n=size/2;n>=1;r++,n/=2){
  const current=[];
  for(let i=0;i<n;i++){const id='r'+r+'m'+(i+1);current.push(id);list.push(r===1?{id,round:r,a:slots[i*2],b:slots[i*2+1]}:{id,round:r,fromA:previous[i*2],fromB:previous[i*2+1]});}
  previous=current;
 }return list;
}
const groupTeams=(t,n)=>t.teams.filter((team,i)=>t.manual?team.group===n+1:i%2===n);
export const qualificationCount=t=>t.qualifiers??2;
export const tieBreakModes=Object.freeze({standard:'Победы, разница партий, разница мячей',sets:'Победы, разница партий',manual:'Только очки; равенство мест решает организатор'});
const tieValues=(t,r)=>[r.points,...((t.tieBreak??'standard')==='manual'?[]:[r.won,r.for-r.against,...((t.tieBreak??'standard')==='standard'?[r.rallyFor-r.rallyAgainst]:[])])];
function groupFixtures(t,n){return pairList(groupTeams(t,n),'league').map(g=>({...g,id:'g'+(n+1)+'-'+g.id,group:n+1}));}
function fixtures(t){
 if(t.manual)return [];
 if(t.system!=='groups')return pairList(t.teams,t.system);
 const groups=[...groupFixtures(t,0),...groupFixtures(t,1)],round=Math.max(...groups.map(g=>g.round));
 if(qualificationCount(t)===4)return [...groups,{id:'quarter1',round:round+1,playoff:true,seedA:[0,0],seedB:[1,3]},{id:'quarter2',round:round+1,playoff:true,seedA:[1,1],seedB:[0,2]},{id:'quarter3',round:round+1,playoff:true,seedA:[1,0],seedB:[0,3]},{id:'quarter4',round:round+1,playoff:true,seedA:[0,1],seedB:[1,2]},{id:'semi1',round:round+2,playoff:true,fromA:'quarter1',fromB:'quarter2'},{id:'semi2',round:round+2,playoff:true,fromA:'quarter3',fromB:'quarter4'},{id:'final',round:round+3,playoff:true,fromA:'semi1',fromB:'semi2'}];
 return [...groups,{id:'semi1',round:round+1,playoff:true,seedA:[0,0],seedB:[1,1]},{id:'semi2',round:round+1,playoff:true,seedA:[1,0],seedB:[0,1]},{id:'final',round:round+2,playoff:true,fromA:'semi1',fromB:'semi2'}];
}
export function validateResult(t,a,b,r){
 require(only(r,['aId','bId','a','b','sets'])&&r.aId===a&&r.bId===b&&integer(r.a)&&integer(r.b)&&Array.isArray(r.sets),'Результат не соответствует участникам');
 if(t.format==='score'){require(!r.sets.length&&(t.system==='league'||r.a!==r.b),'Ничья в матче на выбывание недопустима');return r;}
 const needed=(t.bestOf+1)/2;let x=0,y=0;
 require(r.sets.length>=needed&&r.sets.length<=t.bestOf,'Проверьте количество партий');
 for(const [i,s] of r.sets.entries()){
  const target=i===t.bestOf-1&&t.bestOf>1?t.decider:t.target;
  require(only(s,['a','b'])&&integer(s.a)&&integer(s.b)&&Math.max(s.a,s.b)>=target&&Math.abs(s.a-s.b)>=2&&Math.max(s.a,s.b)===Math.max(target,Math.min(s.a,s.b)+2)&&x<needed&&y<needed,'Некорректный счёт партии или матч уже завершён');
  x+=Number(s.a>s.b);y+=Number(s.b>s.a);
 }
 require((x===needed||y===needed)&&r.a===x&&r.b===y,'Матч не завершён или итог не совпадает с партиями');return r;
}
export function gamesOf(t){
 if(t.manual)return [];
 if(t.system==='groups')return groupedGames(t);
 const list=pairList(t.teams,t.system),winners=new Map(),result=[];
 for(const f of list){
  const prevA=f.fromA?winners.get(f.fromA):null,prevB=f.fromB?winners.get(f.fromB):null;
  const ready=!f.fromA||!!prevA?.ready&&!!prevB?.ready,a=f.fromA?prevA?.id??null:f.a,b=f.fromB?prevB?.id??null:f.b;
  const g=t.games[f.id]||{},bye=ready&&(!a||!b);
  let winner={ready:false,id:null};
  if(bye)winner={ready:true,id:a||b};
  if(g.result){require(ready&&!bye,'Матч ещё не имеет двух участников');validateResult(t,a,b,g.result);if(g.result.a!==g.result.b)winner={ready:true,id:g.result.a>g.result.b?a:b};}
  winners.set(f.id,winner);
  result.push({...f,a,b,ready,bye,winner:winner.id,date:g.date||'',time:g.time||'',venue:g.venue||'',referee:g.referee||'',result:g.result||null});
 }return result;
}
export function validateTournament(t){
 require(only(t,['id','kind','name','system','format','bestOf','target','decider','teams','games','revision','groupSeeds','qualifiers','tieBreak','manual','manualResults'])&&txt(t.id)&&t.kind==='tournament'&&txt(t.name)&&Object.hasOwn(systems,t.system)&&Object.hasOwn(formats,t.format)&&[1,3,5].includes(t.bestOf)&&Number.isInteger(t.target)&&t.target>=2&&t.target<=99&&Number.isInteger(t.decider)&&t.decider>=2&&t.decider<=99&&integer(t.revision,1000000)&&Array.isArray(t.teams)&&t.teams.length>=2&&t.teams.length<=32,'Проверьте параметры турнира');
 require(t.teams.every(x=>only(x,t.manual?['id','name','group','points','own','exhibition']:['id','name','own','exhibition'])&&[x.own,x.exhibition].every(v=>v===undefined||v===true)&&txt(x.id)&&txt(x.name))&&t.teams.filter(x=>x.own).length<=1&&new Set(t.teams.map(x=>x.id)).size===t.teams.length&&new Set(t.teams.map(x=>x.name.toLowerCase())).size===t.teams.length,'Названия участников должны быть уникальны');
 require(!Object.hasOwn(t,'manual')||t.manual===true&&t.system==='groups'&&t.tieBreak==='manual'&&!Object.hasOwn(t,'groupSeeds')&&!Object.hasOwn(t,'qualifiers')&&t.teams.every(x=>[1,2].includes(x.group)&&integer(x.points,1000))&&[1,2].every(n=>t.teams.some(x=>x.group===n)),'Проверьте группы и очки (0–1000)');
 require(t.system!=='knockout'||!t.teams.some(x=>x.exhibition),'В сетке на выбывание нет участия вне зачёта');
 require(!Object.hasOwn(t,'tieBreak')||Object.hasOwn(tieBreakModes,t.tieBreak),'Неизвестный порядок определения мест');
 require(t.manual?true:t.system==='groups'?[2,4].includes(qualificationCount(t))&&t.teams.length>=2*qualificationCount(t):!Object.hasOwn(t,'groupSeeds')&&!Object.hasOwn(t,'qualifiers'),'Для группового этапа нужно не меньше двух групп выбранного размера');
 if(t.groupSeeds!==undefined){require(t.system==='groups'&&only(t.groupSeeds,['1','2'])&&Object.values(t.groupSeeds).every(ids=>Array.isArray(ids)&&ids.length===qualificationCount(t)&&new Set(ids).size===qualificationCount(t)&&ids.every(id=>t.teams.some(x=>x.id===id))),'Проверьте подтверждённые места групп');}
 if(Object.hasOwn(t,'manualResults')){
  const groups=new Map(t.teams.map(x=>[x.id,x.group])),pairs=new Set();
  require(t.manual===true&&Array.isArray(t.manualResults)&&t.manualResults.length<=465,'Некорректный список результатов');
  for(const r of t.manualResults){
   require(only(r,['aId','bId','a','b'])&&groups.has(r.aId)&&groups.has(r.bId)&&r.aId<r.bId&&groups.get(r.aId)===groups.get(r.bId)&&validManualScore(r.a,r.b),'Нужен итог 3:0, 3:1 или 3:2 для двух команд одной группы');
   const key=JSON.stringify([r.aId,r.bId]);require(!pairs.has(key),'Повтор результата');pairs.add(key);
  }
 }
 const ids=fixtures(t).map(f=>f.id);
 require(only(t.games,ids)&&Object.keys(t.games).length===ids.length,'Повреждена сетка турнира');
 for(const g of Object.values(t.games))require(only(g,['date','time','venue','referee','result'])&&typeof g.date==='string'&&(!g.date||validPeriod(g.date,null))&&timeOK(g.time)&&(!g.time||g.date)&&opt(g.venue,200)&&(!Object.hasOwn(g,'referee')||opt(g.referee,200))&&Object.hasOwn(g,'result')&&(g.result===null||typeof g.result==='object'),'Проверьте расписание игр');
 gamesOf(t);return t;
}
export function makeTournament(input){
 if(input.manual===true){require(Array.isArray(input.entries),'Добавьте команды обеих групп');const t={id:uid('tournament'),kind:'tournament',name:String(input.name||'').trim(),system:'groups',format:'volleyball',bestOf:5,target:25,decider:15,manual:true,tieBreak:'manual',teams:input.entries.map(e=>({id:uid('entry'),name:String(e.name??'').trim(),group:e.group,points:e.points})),games:{},revision:0};return validateTournament(t);}
 require(Array.isArray(input.names)&&input.names.length>=2&&input.names.length<=32&&Object.hasOwn(systems,input.system),'Добавьте от 2 до 32 участников');
 const t={id:uid('tournament'),kind:'tournament',name:String(input.name||'').trim(),system:input.system,format:input.format,bestOf:input.bestOf,target:input.target,decider:input.decider,teams:input.names.map(name=>({id:uid('entry'),name:String(name).trim()})),games:{},revision:0,...(input.system==='groups'&&input.qualifiers!==undefined?{qualifiers:input.qualifiers}:{}),...(input.tieBreak!==undefined?{tieBreak:input.tieBreak}:{})};
 for(const f of fixtures(t))t.games[f.id]={date:'',time:'',venue:'',result:null};
 return validateTournament(t);
}
export async function createTournament(input){return writeTournament(db,input);}
export async function writeTournament(access,input){const t=makeTournament(input);await access.transaction(['workRecords'],'readwrite',s=>s.workRecords.add(t));return t;}
export function applyGame(t,id,patch){
 const next=structuredClone(t),g=gamesOf(next).find(g=>g.id===id);
 require(g&&Object.hasOwn(next.games,id)&&!g.bye,'Игра недоступна');
 const original=next.games[id],result=Object.hasOwn(patch,'result')?patch.result:original.result;
 if(result&&Object.hasOwn(patch,'result'))require(g.ready&&g.a&&g.b&&result.aId===g.a&&result.bId===g.b,'Участники игры изменились');
 next.games[id]={date:patch.date??original.date,time:patch.time??original.time,venue:patch.venue??original.venue,referee:patch.referee??original.referee??'',result};
 if(next.system==='groups'&&g.group&&Object.hasOwn(patch,'result')&&JSON.stringify(result)!==JSON.stringify(original.result)&&next.groupSeeds)delete next.groupSeeds[g.group];
 next.revision++;return validateTournament(next);
}
export async function saveGame(tournamentId,revision,gameId,patch){return writeTournamentGame(db,tournamentId,revision,gameId,patch);}
export async function writeTournamentGame(access,tournamentId,revision,gameId,patch){
 return access.transaction(['workRecords'],'readwrite',async s=>{
  const t=await s.workRecords.get(tournamentId);require(t?.kind==='tournament'&&t.revision===revision,'Турнир изменился. Откройте его заново');
  const next=applyGame(t,gameId,patch);await s.workRecords.put(next);return next;
 });
}
export function resultOf(t,g,values){
 require(g.ready&&!g.bye,'Участники ещё не определены');
 if(t.format==='score')return validateResult(g.group?{...t,system:'league'}:t,g.a,g.b,{aId:g.a,bId:g.b,a:values.a,b:values.b,sets:[]});
 const sets=values.sets.map(s=>({a:s.a,b:s.b}));
 return validateResult(t,g.a,g.b,{aId:g.a,bId:g.b,a:sets.filter(s=>s.a>s.b).length,b:sets.filter(s=>s.b>s.a).length,sets});
}
function rankRows(t,teams,games){
 const rows=new Map(teams.map(p=>[p.id,{...p,played:0,won:0,lost:0,draw:0,points:t.manual?p.points:0,for:0,against:0,rallyFor:0,rallyAgainst:0}]));
 for(const g of games){if(!g.result)continue;const a=rows.get(g.a),b=rows.get(g.b),r=g.result;a.played++;b.played++;
  a.for+=r.a;a.against+=r.b;b.for+=r.b;b.against+=r.a;
  for(const s of r.sets){a.rallyFor+=s.a;a.rallyAgainst+=s.b;b.rallyFor+=s.b;b.rallyAgainst+=s.a;}
  if(r.a===r.b){a.draw++;b.draw++;a.points++;b.points++;continue;}
  const w=r.a>r.b?a:b,l=r.a>r.b?b:a;w.won++;l.lost++;
  if(t.format==='volleyball'&&t.bestOf>1&&Math.min(r.a,r.b)===(t.bestOf-1)/2){w.points+=2;l.points++;}
  else w.points+=3;
 }
 const sorted=[...rows.values()].sort((a,b)=>{if(!!a.exhibition!==!!b.exhibition)return a.exhibition?1:-1;const av=tieValues(t,a),bv=tieValues(t,b);for(let i=0;i<av.length;i++)if(av[i]!==bv[i])return bv[i]-av[i];return a.name.localeCompare(b.name,'ru');});
 const key=r=>tieValues(t,r).join('/');
 let previous='',place=0;return sorted.map((r,i)=>{if(r.exhibition)return {...r,place:0};if(key(r)!==previous){place=i+1;previous=key(r);}return {...r,place};});
}
function groupGames(t,n){
 const list=groupFixtures(t,n),v={...t,system:'league'};
 return list.map(g=>{const saved=t.games[g.id]||{};if(saved.result)validateResult(v,g.a,g.b,saved.result);return {...g,ready:true,bye:false,winner:saved.result?(saved.result.a>saved.result.b?g.a:saved.result.a<saved.result.b?g.b:null):null,date:saved.date||'',time:saved.time||'',venue:saved.venue||'',referee:saved.referee||'',result:saved.result||null};});
}
export function groupStandings(t){
 if(t.system!=='groups')return [];
 if(t.manual)return [0,1].map(n=>({group:n+1,games:[],rows:rankRows(t,groupTeams(t,n),[]),complete:false,tied:false,seeds:null}));
 return [0,1].map(n=>{const games=groupGames(t,n),rows=rankRows(t,groupTeams(t,n),games),complete=games.every(g=>g.result!==null);
 const count=qualificationCount(t),eligible=rows.filter(r=>!r.exhibition),tied=eligible.length>=count&&eligible.some((r,i)=>i<count&&eligible[i+1]?.place===r.place);
 const selected=t.groupSeeds?.[n+1];
 let seeds=null;
 if(complete&&selected){require(selected.every(id=>eligible.some(r=>r.id===id))&&selected.every((id,i)=>rows.find(x=>x.id===id)?.place===rows[i].place),'Подтверждённые места не соответствуют результатам группы');seeds=selected;}
 else if(complete&&!tied&&eligible.length>=count)seeds=rows.slice(0,count).map(x=>x.id);
 return {group:n+1,games,rows,complete,tied,seeds};
 });
}
function groupedGames(t){
 const groups=groupStandings(t),result=groups.flatMap(g=>g.games),list=fixtures(t).filter(g=>g.playoff),winners=new Map();
 result.sort((x,y)=>x.round-y.round||x.group-y.group||x.id.localeCompare(y.id));
 const pick=(seed,from)=>seed?groups[seed[0]].seeds?.[seed[1]]??null:winners.get(from)??null;
 for(const f of list){
  const a=pick(f.seedA,f.fromA),b=pick(f.seedB,f.fromB),saved=t.games[f.id]||{},ready=!!a&&!!b;
  if(saved.result){require(ready,'Сначала определите участников плей-офф');validateResult(t,a,b,saved.result);}
  const winner=saved.result?(saved.result.a>saved.result.b?a:b):null;
  winners.set(f.id,winner);result.push({...f,a,b,ready,bye:false,winner,date:saved.date||'',time:saved.time||'',venue:saved.venue||'',referee:saved.referee||'',result:saved.result||null});
 }
 return result;
}
export function standings(t){return t.system==='groups'?groupStandings(t).flatMap(g=>g.rows.map(r=>({...r,group:g.group}))):rankRows(t,t.teams,gamesOf(t));}
export function applyGroupSeeds(t,group,ids){
 require(t.system==='groups'&&[1,2].includes(group)&&Array.isArray(ids)&&ids.length===qualificationCount(t)&&new Set(ids).size===qualificationCount(t),'Выберите участников группы');
 const g=groupStandings(t).find(x=>x.group===group);require(g.complete,'Сначала завершите игры группы');
 const next=structuredClone(t);next.groupSeeds={...next.groupSeeds,[group]:ids};next.revision++;return validateTournament(next);
}
export async function saveGroupSeeds(id,revision,group,ids){return writeGroupSeeds(db,id,revision,group,ids);}
export async function writeGroupSeeds(access,id,revision,group,ids){return access.transaction(['workRecords'],'readwrite',async s=>{const t=await s.workRecords.get(id);require(t?.kind==='tournament'&&t.revision===revision,'Турнир изменился. Откройте его заново');const next=applyGroupSeeds(t,group,ids);await s.workRecords.put(next);return next;});}
export function tournamentChampion(t){if(!['knockout','groups'].includes(t.system))return null;const final=gamesOf(t).at(-1);return final?.winner?t.teams.find(p=>p.id===final.winner)||null:null;}
function csv(value){let s=String(value??'');if(/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
export function tournamentCsv(t,type='games'){
 if(t.manual&&type==='standings')return '\uFEFF'+[['Группа','Место','Команда','Очки'],...standings(t).map(r=>[r.group===1?'А':'Б',r.place||'Вне зачёта',r.name,r.points])].map(r=>r.map(csv).join(';')).join('\r\n');
 const name=id=>t.teams.find(p=>p.id===id)?.name||'';
 const rows=type==='entries'?[['Группа','Команда'],...t.teams.map((team,i)=>[t.system==='groups'?(t.manual?team.group:i%2+1):'',team.name])]:type==='standings'?[['Группа','Место','Команда','Игры','Победы','Ничьи','Поражения','Очки','За','Против'],...standings(t).map(r=>[r.group||'',r.place,r.name,r.played,r.won,r.draw,r.lost,r.points,r.for,r.against])]:[['Раунд','Дата','Время','Место','Судья','Команда А','Команда Б','Счёт А','Счёт Б','Партии'],...gamesOf(t).filter(g=>!g.bye).map(g=>[g.round,g.date,g.time,g.venue,g.referee,name(g.a),name(g.b),g.result?.a,g.result?.b,g.result?.sets.map(s=>s.a+':'+s.b).join(' / ')])];
 return '\uFEFF'+rows.map(r=>r.map(csv).join(';')).join('\r\n');
}
export function tournamentCalendar(tournaments,from,to){
 return tournaments.flatMap(t=>gamesOf(t).filter(g=>!g.bye&&g.date&&g.date>=from&&g.date<=to).map(g=>{
  const name=id=>t.teams.find(p=>p.id===id)?.name||'Участник определится';
  return {id:t.id+'-'+g.id,source:'tournament',date:g.date,time:g.time,minutes:0,title:t.name+' · '+name(g.a)+' — '+name(g.b)+(g.venue?' · '+g.venue:''),exportTitle:'Турнирная игра',done:!!g.result,remind:30};
 }));
}

/** Shuffle only before creating a tournament. Rejection sampling avoids modulo bias. */
export function drawTournamentNames(names,random=()=>crypto.getRandomValues(new Uint32Array(1))[0]){
 require(Array.isArray(names)&&names.length>=2&&names.length<=32,'Добавьте от 2 до 32 участников');const a=[...names];
 for(let i=a.length-1;i>0;i--){const n=i+1,limit=Math.floor(2**32/n)*n;let r,tries=0;do{r=random();require(Number.isInteger(r)&&r>=0&&r<2**32&&++tries<=100,'Ошибка случайной жеребьёвки');}while(r>=limit);const j=r%n;[a[i],a[j]]=[a[j],a[i]];}
 return a;
}
/** Only equal start times can be checked, because fixture duration is not stored. */
export function tournamentScheduleConflicts(t){const rows=gamesOf(t).filter(g=>!g.bye&&g.date&&g.time),result=[];const normalize=s=>String(s||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){const a=rows[i],b=rows[j];if(a.date!==b.date||a.time!==b.time)continue;const reasons=[];if(normalize(a.venue)&&normalize(a.venue)===normalize(b.venue))reasons.push('Площадка');if(normalize(a.referee)&&normalize(a.referee)===normalize(b.referee))reasons.push('Судья');if([a.a,a.b].filter(Boolean).some(x=>[b.a,b.b].includes(x)))reasons.push('Команда');if(reasons.length)result.push({a:a.id,b:b.id,date:a.date,time:a.time,reasons});}return result;}

/** A format preset, not a league or an assertion of official tie-break rules. */
export const schoolVolleyballPreset=Object.freeze({format:'volleyball',bestOf:5,target:25,decider:15});
export function editTournamentNames(t,{name,names}){
 require(Array.isArray(names)&&names.length===t.teams.length,'Состав нельзя изменять после создания; можно переименовать участников');
 const next=structuredClone(t);next.name=String(name??'').trim();next.teams=next.teams.map((team,i)=>({...team,name:String(names[i]??'').trim()}));next.revision++;return validateTournament(next);
}
export async function saveTournamentNames(id,revision,input){return db.transaction(['workRecords'],'readwrite',async s=>{const t=await s.workRecords.get(id);require(t?.kind==='tournament'&&t.revision===revision,'Турнир изменился. Откройте его заново');const next=editTournamentNames(t,input);await s.workRecords.put(next);return next;});}
const sameName=(a,b)=>String(a??'').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru')===String(b??'').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
/** Explicit import of a saved completed match; no guessed aliases, side or score. */
export function tournamentResultFromMatch(t,g,match,teamName){
 require(t.format==='volleyball'&&g.ready&&!g.bye&&match&&Array.isArray(match.sets),'Нет совместимого завершённого матча');
 const a=t.teams.find(x=>x.id===g.a)?.name,b=t.teams.find(x=>x.id===g.b)?.name;
 const ownA=sameName(a,teamName)&&sameName(b,match.opponent),ownB=sameName(b,teamName)&&sameName(a,match.opponent);
 require(ownA!==ownB&&(!g.date||g.date===match.date),'Команды или дата не совпадают');
 return resultOf(t,g,{sets:match.sets.map(s=>ownA?{a:s.ours,b:s.theirs}:{a:s.theirs,b:s.ours})});
}

export function applyManualPoints(t,id,points){require(t.manual===true&&integer(points,1000)&&t.teams.some(x=>x.id===id),'Введите целое число очков от 0 до 1000');const next=structuredClone(t);next.teams.find(x=>x.id===id).points=points;next.revision++;return validateTournament(next);}
export async function saveManualPoints(id,revision,teamId,points){return db.transaction(['workRecords'],'readwrite',async s=>{const t=await s.workRecords.get(id);require(t?.kind==='tournament'&&t.revision===revision,'Турнир изменился. Откройте его заново');const next=applyManualPoints(t,teamId,points);await s.workRecords.put(next);return next;});}

export function applyManualGroups(t,groups){
 require(t.manual===true&&Array.isArray(groups)&&groups.length===t.teams.length&&groups.every(n=>[1,2].includes(n)),'Проверьте группы участников ручного турнира');
 const next=structuredClone(t);next.teams=next.teams.map((team,i)=>({...team,group:groups[i]}));next.revision++;
 if(next.manualResults?.length){
  const mapped=new Map(next.teams.map(x=>[x.id,x.group]));
  require(next.manualResults.every(r=>mapped.get(r.aId)===mapped.get(r.bId)),'Сначала уберите результаты между командами, которые окажутся в разных группах');
 }
 return validateTournament(next);
}
export async function saveManualGroups(id,revision,groups){
 return db.transaction(['workRecords'],'readwrite',async s=>{const t=await s.workRecords.get(id);
  require(t?.kind==='tournament'&&t.revision===revision,'Турнир изменился. Откройте его заново');
  const next=applyManualGroups(t,groups);await s.workRecords.put(next);return next;
 });
}
export async function saveTeamRoles(id,revision,own,excluded){
 return db.transaction(['workRecords'],'readwrite',async s=>{
  const t=await s.workRecords.get(id);
  require(t?.kind==='tournament'&&t.revision===revision,'Турнир изменился. Откройте его заново');
  require(typeof own==='string'&&(!own||t.teams.some(x=>x.id===own))&&Array.isArray(excluded)&&new Set(excluded).size===excluded.length&&excluded.every(id=>t.teams.some(x=>x.id===id))&&(t.system!=='knockout'||excluded.length===0),'Проверьте участников турнира');
  const changed=t.teams.some(team=>!!team.exhibition!==excluded.includes(team.id));
  if(changed){
   require(!gamesOf(t).some(g=>g.playoff&&g.result),'Уже записан результат плей-офф');
   delete t.groupSeeds;
  }
  for(const team of t.teams){
   delete team.own;delete team.exhibition;
   if(team.id===own)team.own=true;
   if(excluded.includes(team.id))team.exhibition=true;
  }
  t.revision++;validateTournament(t);await s.workRecords.put(t);return t;
 });
}

const validManualScore=(a,b)=>integer(a,3)&&integer(b,3)&&Math.max(a,b)===3&&a!==b;
export function applyManualResult(t,aId,bId,result){
 const a=t.teams.find(x=>x.id===aId),b=t.teams.find(x=>x.id===bId);
 require(t.manual===true&&a&&b&&a!==b&&a.group===b.group,'Выберите две разные команды одной группы');
 const forward=aId<bId,first=forward?aId:bId,second=forward?bId:aId;
 const next=structuredClone(t),rows=(next.manualResults??[]).filter(r=>r.aId!==first||r.bId!==second);
 if(result!==null){
  require(validManualScore(result?.a,result?.b),'Введите итог по партиям: 3:0, 3:1 или 3:2');
  rows.push({aId:first,bId:second,a:forward?result.a:result.b,b:forward?result.b:result.a});
 }
 if(rows.length)next.manualResults=rows.sort((x,y)=>x.aId.localeCompare(y.aId)||x.bId.localeCompare(y.bId));else delete next.manualResults;
 next.revision++;
 return validateTournament(next);
}
export async function saveManualResult(id,revision,a,b,result){
 return db.transaction(['workRecords'],'readwrite',async s=>{
  const t=await s.workRecords.get(id);
  require(t?.kind==='tournament'&&t.revision===revision,'Турнир изменился. Откройте его заново');
  const next=applyManualResult(t,a,b,result);await s.workRecords.put(next);return next;
 });
}
