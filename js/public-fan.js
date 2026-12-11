/* Read-only spectator helpers. Local choices never leave this browser.
 * No accounts, identities, fabricated totals or private roster fields. */
const name=v=>String(v??'').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
export function tournamentView(t,{status='all',team='',group='all'}={}){
 const chosen=g=> (status==='all'||g.status===status)&&(group==='all'||String(g.group)===group)&&(!team||[g.a,g.b].some(n=>name(n)===name(team)));
 const groups=[...new Set(t.rows.map(r=>r.group))].sort((a,b)=>a-b).map(group=>({group,rows:t.rows.filter(r=>r.group===group).slice().sort((a,b)=>(a.place||Infinity)-(b.place||Infinity))}));
 const games=t.games.filter(chosen).slice().sort((a,b)=>Number(a.status==='finished')-Number(b.status==='finished')||(a.date||'9999-12-31').localeCompare(b.date||'9999-12-31')||(a.time||'99:99').localeCompare(b.time||'99:99')||a.round-b.round);
 return {groups,games,teams:[...new Set(t.rows.map(r=>r.name))].sort((a,b)=>a.localeCompare(b,'ru')),finished:t.games.filter(g=>g.status==='finished').length,total:t.games.length};
}
// Keep the club's group first without changing standings or the other groups' order.
export function clubTournamentGroups(t,clubName){
 const groups=tournamentView(t).groups;
 const marked=t.rows.filter(r=>r.own===true);
 const matches=marked.length?marked:t.rows.filter(r=>name(clubName)&&name(r.name)===name(clubName));
 const own=matches.length===1?matches[0]:null;
 return groups.map(g=>({...g,own:own?.group===g.group,ownName:own?.name}))
  .sort((a,b)=>Number(b.own)-Number(a.own));
}
export function tournamentCrossTable(t,group){
 const rows=group.rows;
 const byName=new Map();
 for(const [i,r] of rows.entries()){const key=name(r.name);byName.set(key,byName.has(key)?null:i);}
 const matches=new Map();
 for(const g of t.games){
  if(g.group!==group.group||g.status!=='finished'||!/^\d{1,3}:\d{1,3}$/.test(g.score))continue;
  const a=byName.get(name(g.a)),b=byName.get(name(g.b));
  if(!Number.isInteger(a)||!Number.isInteger(b)||a===b)continue;
  const key=Math.min(a,b)+':'+Math.max(a,b);
  const score=g.score.split(':').map(Number),pair=a<b?score:score.reverse();
  if(!matches.has(key))matches.set(key,pair);
  else if(matches.get(key)?.join(':')!==pair.join(':'))matches.set(key,null);
 }
 return {played:[...matches.values()].some(Boolean),rows:rows.map((r,i)=>({
  name:r.name,own:r.name===group.ownName,
  cells:rows.map((_,j)=>{
   if(i===j)return {kind:'self'};
   const pair=matches.get(Math.min(i,j)+':'+Math.max(i,j));
   if(!pair)return {kind:'missing'};
   const [a,b]=i<j?pair:[pair[1],pair[0]];
   return {kind:a===b?'draw':a>b?'win':'loss',score:a+':'+b,difference:a-b};
  })
 }))};
}
export function filterNews(news,type='all',query=''){const q=name(query);return news.filter(n=>(type==='all'||n.type===type)&&(!q||name(n.title+' '+n.body).includes(q)));}
export function publishedMvpCandidates(match){return match?.status==='finished'?[...new Set((match.stats||[]).filter(r=>r.side==='ours'&&Number.isInteger(r.number)&&r.number>=0&&r.number<=99&&r.points>0).map(r=>r.number))].sort((a,b)=>a-b):[];}
export const fanReactions=Object.freeze({cheer:'👏 Вперёд!',fire:'🔥 Горячий матч',heart:'❤️ Верю в команду'});
export function isSweepWin(row){return row?.setsWon?.ours===3&&row.setsWon.theirs===0;}
export function reactionMatch(match){return safeId(match?.id)&&['live','break'].includes(match.status);}
export function validFanChoice(kind,value){
 if(kind==='reaction')return typeof value==='string'&&Object.hasOwn(fanReactions,value);
 return kind==='prediction'?['ours','theirs'].includes(value):kind==='mvp'&&Number.isInteger(value)&&value>=0&&value<=99;
}
const storageKey='teachapp:viewer-choices:v1';
function readRows(storage){try{const rows=JSON.parse(storage.getItem(storageKey)||'[]');return Array.isArray(rows)?rows.filter(r=>typeof r?.scope==='string'&&safeId(r.id)&&validFanChoice(r.kind,r.value)).slice(0,60):[];}catch{return [];}}
export function readFanChoice(scope,id,kind,storage){return readRows(storage).find(r=>r.scope===scope&&r.id===id&&r.kind===kind)?.value??null;}
export function saveFanChoice(scope,id,kind,value,storage){
 if(typeof scope!=='string'||scope.length>1000||!safeId(id)||!validFanChoice(kind,value))throw Error('Некорректный выбор');
 const rows=readRows(storage).filter(r=>!(r.scope===scope&&r.id===id&&r.kind===kind));const row={scope,id,kind,value};
 const encoded=JSON.stringify([row,...rows].slice(0,60));storage.setItem(storageKey,encoded);if(storage.getItem(storageKey)!==encoded)throw Error('Не удалось сохранить выбор');return value;
}
export function fixturePoster(team,fixture){
 if(!safeId(fixture?.id)||!Number.isFinite(fixture.startAt)||typeof fixture.opponent!=='string')throw Error('Некорректная встреча');
 return {template:'matchday',format:'square',title:'Следующий матч',team:String(team).slice(0,100),opponent:fixture.opponent.slice(0,100),details:new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeStyle:'short'}).format(fixture.startAt)+' · Местное время',footer:'TeachApp · Расписание'};
}

/* Preview-only configuration. Production remains local; never send the viewer link
 * or archive credentials to the voting service. */
export const fanPollConfig=null;
export function checkedPoll(value,kind,options){
 if(!value||Object.keys(value).sort().join('|')!=='closesAt|counts|open|options|total'||!Array.isArray(value.options)||!Array.isArray(value.counts)||value.options.length!==options.length||value.counts.length!==options.length||new Set(value.options).size!==options.length||!value.options.every(v=>validFanChoice(kind,v)&&options.includes(v))||!value.counts.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=500)||value.total!==value.counts.reduce((a,b)=>a+b,0)||value.total>500||!Number.isSafeInteger(value.closesAt)||typeof value.open!=='boolean')throw Error('Несовместимое голосование');
 return value;
}
export async function requestFanPoll(kind,id,options,{origin,code,value,fetcher=fetch}={}){
 const u=new URL(origin);if(u.origin!==origin||u.protocol!=='https:'||u.port||!safeId(id)||!['prediction','mvp','reaction'].includes(kind))throw Error('Некорректный адрес голосования');
 const voting=code!==undefined;if(voting&&(!/^[a-f0-9]{64}$/.test(code)||!options.includes(value)))throw Error('Проверьте код и вариант');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  const response=await fetcher(origin+'/v1/polls/'+kind+'/'+id+(voting?'/vote':''),{method:voting?'POST':'GET',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,...(voting?{headers:{'Content-Type':'application/json'},body:JSON.stringify({code,choice:value})}:{})});
  if(!response.ok){if(response.status===404)throw Error('Голосование не открыто');if(response.status===409)throw Error('Голосование закрыто или код уже использован');if(response.status===429)throw Error('Слишком много запросов');throw Error('Голосование недоступно');}
  const text=await response.text();if(text.length>4096)throw Error('Ответ превышает лимит');return checkedPoll(JSON.parse(text),kind,options);
 }finally{clearTimeout(timer);}
}

/** Viewer-only signals from consecutive verified public snapshots. Never infer
 * a game started just because its scheduled time passed. */
export function fanNoticeEvents(previous,next,now=Date.now()){
 if(!previous||!next||!Number.isFinite(next.updatedAt)||next.updatedAt>now+60000||next.updatedAt<previous.updatedAt)return [];
 const events=[],before=previous.match,after=next.match,active=m=>m&&['live','break'].includes(m.status);
 if(active(after)&&(!before||before.id!==after.id||!active(before)&&before.status!=='finished'))events.push({key:'start:'+after.id,text:'Матч начался · '+after.opponent});
 if(before&&active(before)&&after?.id===before.id&&after.status==='finished')events.push({key:'result:'+after.id,text:'Матч завершён · '+after.opponent+' · '+after.setsWon.ours+':'+after.setsWon.theirs});
 if(active(before)&&after?.id===before.id&&after.setsWon&&before.setsWon){
  const a=after.setsWon,b=before.setsWon;
  const delta=a.ours+a.theirs-b.ours-b.theirs;
  if(delta===1&&a.ours>=b.ours&&a.theirs>=b.theirs)
   events.push({key:'set:'+after.id+':'+(a.ours+a.theirs),text:'Партия '+(a.ours+a.theirs)+' завершена · по партиям '+a.ours+':'+a.theirs});
 }
 const old=new Map((previous.schedule||[]).map(x=>[x.id,x])),current=new Map((next.schedule||[]).map(x=>[x.id,x]));
 for(const [id,x] of current){const prior=old.get(id);if(!prior&&x.startAt>now&&after?.scheduledId!==id)events.push({key:'scheduled:'+id+':'+x.startAt,text:'Новая встреча в расписании · '+x.opponent});else if(prior&&prior.startAt!==x.startAt&&x.startAt>now)events.push({key:'reschedule:'+id+':'+x.startAt,text:'Изменилось время встречи · '+x.opponent});}
 for(const [id,x] of old)if(x.startAt>now&&!current.has(id)&&after?.scheduledId!==id)events.push({key:'removed:'+id+':'+x.startAt,text:'Встреча снята с опубликованного расписания · '+x.opponent});
 return events;
}
/** Only newly published IDs between two reads, not edits or initial history. */
export function fanNewsNotices(previous,next,seen=new Set()){
 if(!Array.isArray(next?.news))return [];
 const events=[],hasBaseline=Array.isArray(previous?.news);
 for(const item of hasBaseline?previous.news:[])if(safeId(item.publicId))rememberFanNotice(seen,{key:'news:'+item.publicId});
 for(const item of next.news)if(safeId(item.publicId)){
  const event={key:'news:'+item.publicId,text:'Новая публикация · '+item.title};
  if(rememberFanNotice(seen,event)&&hasBaseline)events.push(event);
 }
 return events;
}
export function fanNoticeReminder(data,now=Date.now()){
 const upcoming=(data?.schedule||[]).filter(x=>x.id!==data?.match?.scheduledId&&x.startAt>now&&x.startAt-now<=30*60000).slice().sort((a,b)=>a.startAt-b.startAt||a.id.localeCompare(b.id))[0];
 return upcoming?{key:'reminder:'+upcoming.id+':'+upcoming.startAt,text:'До встречи с '+upcoming.opponent+' осталось '+Math.ceil((upcoming.startAt-now)/60000)+' мин. по расписанию'}:null;
}
export function rememberFanNotice(seen,event){
 if(!event||seen.has(event.key))return false;
 seen.add(event.key);if(seen.size>100)seen.delete(seen.values().next().value);return true;
}

export function playoffOutlook(t,teamName){
 if(t?.system!=='groups')return '';
 const own=t.rows.find(r=>r.own)||t.rows.find(r=>name(r.name)===name(teamName));
 if(!own)return '';
 if(!own.place)return 'Команда выступает вне зачёта.';
 if(t.manual)return 'Для расчёта выхода из группы нужны оставшиеся встречи и число проходных мест.';
 const knockout=t.games.filter(g=>g.group===0);
 if(knockout.some(g=>[g.a,g.b].includes(own.name)))return 'Команда включена в опубликованную сетку плей-офф.';
 const games=t.games.filter(g=>g.group===own.group&&[g.a,g.b].includes(own.name));
 const left=games.filter(g=>g.status!=='finished').length;
 if(!left||!knockout.length||t.format!=='volleyball')return '';
 return 'До конца группы: '+left+' матчей. При победе за три очка в каждом у команды будет '+(own.points+3*left)+' очк. Итоговое место зависит от остальных встреч.';
}

/** What-if inputs refer only to public rows or unfinished fixtures in one group.
 * Point ranges are conservative and do not resolve ties, prove qualification,
 * or assume that a published calendar is complete. */
export function tournamentScenarioSource(t,group){
 if(t?.system!=='groups'||![1,2].includes(group))return null;
 const rows=t.rows.filter(r=>r.group===group);
 if(!rows.length||new Set(rows.map(r=>name(r.name))).size!==rows.length)return null;
 const members=new Map(rows.map((r,i)=>[name(r.name),i]));
 const fixtures=t.manual?[]:t.games.flatMap((g,index)=>{
  if(g.group!==group||g.status==='finished')return [];
  const a=members.get(name(g.a)),b=members.get(name(g.b));
  return [{index,a,b,game:g,known:g.status==='scheduled'&&a!==undefined&&b!==undefined&&a!==b}];
 });
 return {rows,fixtures,manual:t.manual===true};
}
const pointAwards=Object.freeze({
 volleyball:Object.freeze({'3:0':[3,0],'2:1':[2,1],'1:2':[1,2],'0:3':[0,3]}),
 score:Object.freeze({'3:0':[3,0],'1:1':[1,1],'0:3':[0,3]})
});
export function tournamentPointAwards(format){return Object.keys(pointAwards[format]??{});}
export function tournamentScenario(t,group,{awards=new Map(),additions=new Map(),qualifiers=null}={}){
 const source=tournamentScenarioSource(t,group);
 if(!source)return null;
 const {rows,fixtures,manual}=source,allowed=pointAwards[t.format];
 if(!allowed||qualifiers!==null&&(!Number.isInteger(qualifiers)||qualifiers<1||qualifiers>rows.filter(r=>r.place>0).length))return null;
 const calculate=rows.map(({name,own,place,points})=>({name,own:own===true,eligible:place>0,points,min:points,max:points}));
 let selected=0,unselected=0,unresolved=0;
 if(manual){
  for(const [index,n] of additions){
   const r=calculate[index];
   if(!r?.eligible||!Number.isInteger(n)||n<0||n>1000)return null;
   r.min+=n;r.max+=n;
  }
 }else{
  const open=new Map(fixtures.filter(f=>f.known).map(f=>[f.index,f]));
  for(const [index,award] of awards)if(!open.has(index)||!Object.hasOwn(allowed,award))return null;
  for(const f of fixtures){
   if(!f.known){unresolved++;continue;}
   const a=calculate[f.a],b=calculate[f.b],award=awards.get(f.index);
   if(award!==undefined){
    const [x,y]=allowed[award];a.min+=x;a.max+=x;b.min+=y;b.max+=y;selected++;
   }else{a.max+=3;b.max+=3;unselected++;}
  }
 }
 const active=calculate.filter(r=>r.eligible);
 // Unknown participants could include any team. Don't claim a rank interval in that case.
 const result=calculate.map(r=>{
  if(!r.eligible||unresolved)return {...r,best:null,worst:null,qualification:null};
  const peers=active.filter(other=>other!==r),best=1+peers.filter(other=>other.min>r.max).length,worst=1+peers.filter(other=>other.max>=r.min).length;
  return {...r,best,worst,qualification:qualifiers===null?null:worst<=qualifiers?'inside':best>qualifiers?'outside':'uncertain'};
 });
 return {rows:result,selected,unselected,unresolved};
}
