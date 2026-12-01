/* Read-only spectator helpers. Local choices never leave this browser.
 * No accounts, identities, fabricated totals or private roster fields. */
const name=v=>String(v??'').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
export function tournamentView(t,{status='all',team='',group='all'}={}){
 const chosen=g=> (status==='all'||g.status===status)&&(group==='all'||String(g.group)===group)&&(!team||[g.a,g.b].some(n=>name(n)===name(team)));
 const groups=[...new Set(t.rows.map(r=>r.group))].sort((a,b)=>a-b).map(group=>({group,rows:t.rows.filter(r=>r.group===group).slice().sort((a,b)=>a.place-b.place)}));
 const games=t.games.filter(chosen).slice().sort((a,b)=>Number(a.status==='finished')-Number(b.status==='finished')||(a.date||'9999-12-31').localeCompare(b.date||'9999-12-31')||(a.time||'99:99').localeCompare(b.time||'99:99')||a.round-b.round);
 return {groups,games,teams:[...new Set(t.rows.map(r=>r.name))].sort((a,b)=>a.localeCompare(b,'ru')),finished:t.games.filter(g=>g.status==='finished').length,total:t.games.length};
}
export function filterNews(news,type='all',query=''){const q=name(query);return news.filter(n=>(type==='all'||n.type===type)&&(!q||name(n.title+' '+n.body).includes(q)));}
export function publishedMvpCandidates(match){return match?.status==='finished'?[...new Set((match.stats||[]).filter(r=>r.side==='ours'&&Number.isInteger(r.number)&&r.number>=0&&r.number<=99&&r.points>0).map(r=>r.number))].sort((a,b)=>a-b):[];}
const storageKey='teachapp:viewer-choices:v1';
function readRows(storage){try{const rows=JSON.parse(storage.getItem(storageKey)||'[]');return Array.isArray(rows)?rows.filter(r=>typeof r?.scope==='string'&&safeId(r.id)&&['prediction','mvp'].includes(r.kind)&&validChoice(r.kind,r.value)).slice(0,60):[];}catch{return [];}}
function validChoice(kind,value){return kind==='prediction'?['ours','theirs'].includes(value):kind==='mvp'&&Number.isInteger(value)&&value>=0&&value<=99;}
export function readFanChoice(scope,id,kind,storage){return readRows(storage).find(r=>r.scope===scope&&r.id===id&&r.kind===kind)?.value??null;}
export function saveFanChoice(scope,id,kind,value,storage){
 if(typeof scope!=='string'||scope.length>1000||!safeId(id)||!validChoice(kind,value))throw Error('Некорректный выбор');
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
 if(!value||Object.keys(value).sort().join('|')!=='closesAt|counts|open|options|total'||!Array.isArray(value.options)||!Array.isArray(value.counts)||value.options.length!==options.length||value.counts.length!==options.length||new Set(value.options).size!==options.length||!value.options.every(v=>validChoice(kind,v)&&options.includes(v))||!value.counts.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=500)||value.total!==value.counts.reduce((a,b)=>a+b,0)||value.total>500||!Number.isSafeInteger(value.closesAt)||typeof value.open!=='boolean')throw Error('Несовместимое голосование');
 return value;
}
export async function requestFanPoll(kind,id,options,{origin,code,value,fetcher=fetch}={}){
 const u=new URL(origin);if(u.origin!==origin||u.protocol!=='https:'||u.port||!safeId(id)||!['prediction','mvp'].includes(kind))throw Error('Некорректный адрес голосования');
 const voting=code!==undefined;if(voting&&(!/^[a-f0-9]{64}$/.test(code)||!options.includes(value)))throw Error('Проверьте код и вариант');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  const response=await fetcher(origin+'/v1/polls/'+kind+'/'+id+(voting?'/vote':''),{method:voting?'POST':'GET',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,...(voting?{headers:{'Content-Type':'application/json'},body:JSON.stringify({code,choice:value})}:{})});
  if(!response.ok){if(response.status===404)throw Error('Голосование не открыто');if(response.status===409)throw Error('Голосование закрыто или код уже использован');if(response.status===429)throw Error('Слишком много запросов');throw Error('Голосование недоступно');}
  const text=await response.text();if(text.length>4096)throw Error('Ответ превышает лимит');return checkedPoll(JSON.parse(text),kind,options);
 }finally{clearTimeout(timer);}
}
