/* A voluntary, device-only fan card. No network, identities or server tally. */
const keyPrefix='teachapp:viewer-fan-card:v1:';
const maxEntries=60;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0&&x<=8640000000000000;
const label=x=>typeof x==='string'&&x.trim().length>0&&x.length<=100;
const side=x=>x==='ours'||x==='theirs';
const normalize=x=>x.trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
const intSet=x=>Number.isInteger(x)&&x>=0&&x<=3;
const setScore=x=>intSet(x?.ours)&&intSet(x?.theirs)&&x.ours!==x.theirs;
const states=['live','break','finished'];
const fixtureShape=x=>id(x?.id)&&time(x.startAt)&&label(x.opponent);
const entryShape=x=>fixtureShape(x)&&time(x.savedAt)&&x.savedAt<x.startAt&&side(x.winner)&&
 (x.score===null||setScore(x.score)&&(x.score.ours>x.score.theirs)===(x.winner==='ours'))&&
 (x.final===null||(id(x.final?.id)&&time(x.final.startedAt)&&x.savedAt<x.final.startedAt&&setScore(x.final.score)));
const projectScore=x=>({ours:x.ours,theirs:x.theirs});
const statusText={pending:'Итог не подтверждён',wrong:'Прогноз не совпал',correct:'Угадан победитель',exact:'Угадан точный счёт'};
function localKey(scope){
 if(typeof scope!=='string'||scope.length===0||scope.length>512||/[\u0000-\u0020]/u.test(scope))throw Error('Не удалось определить команду');
 return keyPrefix+scope;
}
function readLocal(storage,key){
 try{
  const raw=storage.getItem(key);
  if(!raw||raw.length>50000)return null;
  const data=JSON.parse(raw);
  if(data?.schema!==1||!Array.isArray(data.entries)||data.entries.length>maxEntries)return null;
  const seen=new Set(),entries=[];
  for(const entry of data.entries){
   if(!entryShape(entry)||seen.has(entry.id))return null;
   seen.add(entry.id);
   const {id,opponent,startAt,savedAt,winner,score,final}=entry;
   entries.push({id,opponent,startAt,savedAt,winner,score:score?projectScore(score):null,final:final?{id:final.id,startedAt:final.startedAt,score:projectScore(final.score)}:null});
  }
  return {schema:1,entries};
 }catch{return null;}
}
function writeLocal(storage,key,data){
 const raw=JSON.stringify(data);
 storage.setItem(key,raw);
 if(storage.getItem(key)!==raw)throw Error('Не удалось сохранить карточку в этом браузере');
}
function trustedFixture(snapshot,fixtureId){
 const matches=Array.isArray(snapshot?.schedule)?snapshot.schedule.filter(x=>x?.id===fixtureId):[];
 return matches.length===1&&fixtureShape(matches[0])?matches[0]:null;
}
function currentFixture(match,entry){
 return match?.scheduledId===entry.id&&id(match.id)&&label(match.opponent)&&normalize(match.opponent)===normalize(entry.opponent);
}
// A repeated scheduled id with a changed time or team must not settle an old prediction.
function sameFixture(a,b){return a.startAt===b.startAt&&normalize(a.opponent)===normalize(b.opponent);}
export function createLocalFanCard({storage,scope,clock=Date.now}={}){
 const key=localKey(scope);
 const current=()=>readLocal(storage,key);
 const open=(snapshot,fixtureId)=>{
  const now=clock(),fixture=trustedFixture(snapshot,fixtureId),match=snapshot?.match;
  return time(now)&&fixture&&fixture.startAt>now&&!(match?.scheduledId===fixtureId&&states.includes(match.status))?fixture:null;
 };

 return {
  enabled:()=>current()!==null,
  canPredict(snapshot,fixtureId){return !!open(snapshot,fixtureId);},
  enable(){if(!current())writeLocal(storage,key,{schema:1,entries:[]});},
  remove(){storage.removeItem(key);if(storage.getItem(key)!==null)throw Error('Не удалось удалить карточку');},
  predict(snapshot,fixtureId,choice,{confirmed=false,rehearsal=false}={}){
   const data=current(),now=clock();
   if(!data)throw Error('Сначала включите карточку болельщика');
   if(!confirmed||rehearsal||!time(now)||!id(fixtureId))throw Error('Нужны свежие опубликованные данные обычного матча');
   const fixture=open(snapshot,fixtureId);
   if(!fixture)throw Error('Приём прогнозов закрыт');
   if(!side(choice?.winner)||(choice.score!=null&&(!setScore(choice.score)||(choice.score.ours>choice.score.theirs)!==(choice.winner==='ours'))))throw Error('Проверьте победителя и счёт по партиям');
   const prior=data.entries.find(x=>x.id===fixtureId);
   if(prior?.final)throw Error('По этой встрече уже есть итог');
   data.entries=[{id:fixture.id,startAt:fixture.startAt,opponent:fixture.opponent,savedAt:now,winner:choice.winner,score:choice.score?projectScore(choice.score):null,final:null},...data.entries.filter(x=>x.id!==fixture.id)].slice(0,maxEntries);
   writeLocal(storage,key,data);
  },
  observe(snapshot,{confirmed=false,rehearsal=false}={}){
   const data=current(),now=clock();
   if(!confirmed||rehearsal||!data||!time(now))return false;
   if(snapshot===null){
    if(!data.entries.length)return false;
    writeLocal(storage,key,{schema:1,entries:[]});return true;
   }
   if(!snapshot)return false;
   let changed=false;
   const match=snapshot.match;
   for(const entry of data.entries){
    const fixture=trustedFixture(snapshot,entry.id);
    // Persist a tombstone by removing the outdated prediction, even when the
    // old forecast was previously scored. Never match by opponent name alone.
    if(fixture&&!sameFixture(entry,fixture)){entry.discarded=true;changed=true;continue;}
    if(!fixture&&entry.startAt>now&&!currentFixture(match,entry)){entry.discarded=true;changed=true;continue;}
    if(!currentFixture(match,entry)){
     if(entry.final&&entry.final.id===match?.id){entry.final=null;changed=true;}
     continue;
    }
    const final=match.status==='finished'&&time(match.startedAt)&&entry.savedAt<match.startedAt&&match.startedAt<=now&&setScore(match.setsWon)?
     {id:match.id,startedAt:match.startedAt,score:projectScore(match.setsWon)}:null;
    if(JSON.stringify(entry.final)!==JSON.stringify(final)){entry.final=final;changed=true;}
   }
   if(changed){data.entries=data.entries.filter(x=>!x.discarded);writeLocal(storage,key,data);}
   return changed;
  },
  summary(){
   const data=current();
   const entries=(data?.entries||[]).map(entry=>{
    const f=entry.final?.score,hit=f&&(entry.winner===(f.ours>f.theirs?'ours':'theirs'));
    const exact=hit&&entry.score&&f.ours===entry.score.ours&&f.theirs===entry.score.theirs;
    const status=!f?'pending':exact?'exact':hit?'correct':'wrong';
    return {...entry,status,points:exact?3:hit?1:0};
   });
   const points=entries.reduce((n,x)=>n+x.points,0);
   const settled=entries.filter(x=>x.status!=='pending').sort((a,b)=>a.final.startedAt-b.final.startedAt||a.final.id.localeCompare(b.final.id));
   let run=0,best=0;
   // An unpublished/unsettled prediction interrupts the reported streak.
   const uncertain=entries.filter(x=>x.status==='pending').map(x=>x.startAt);
   for(let i=0;i<settled.length;i++){
    const row=settled[i],t=row.final.startedAt,prior=settled[i-1]?.final.startedAt;
    if(prior===t||settled[i+1]?.final.startedAt===t||uncertain.some(v=>v>= (prior??t)&&v<=t)){run=0;continue;}
    run=row.points?run+1:0;best=Math.max(run,best);
   }
   const badges=[entries.length?'Первый прогноз':null,entries.some(x=>x.status==='exact')?'Точный счёт':null,best>=3?'Три верных прогноза подряд':null].filter(Boolean);
   return {enabled:!!data,points,badges,settled:settled.length,entries};
  }
 };
}
export function localFanCardPanel(document,card,{snapshot,fixtureId,team,confirmed=false,rehearsal=false,onChange}={}){
 if(rehearsal)return null;
 const make=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
 const root=make('section');root.className='card fan-local-card';
 const body=make('div'),status=make('p');status.setAttribute('role','status');
 root.append(make('h2','Карточка болельщика'),make('p','Только в этом браузере. Без регистрации и общего рейтинга. Виртуальные очки не имеют денежной стоимости.'),body,status);
 const button=(text,action)=>{
  const b=make('button',text);b.type='button';b.className='archive-link';b.onclick=()=>{
   try{action();status.textContent='';render();onChange?.();}
   catch(e){status.textContent=e.message;}
  };return b;
 };
 const field=(title,node)=>{const n=make('label',title+' ');n.append(node);return n;};
 function render(){
  const local=card.summary();body.replaceChildren();
  if(!local.enabled){body.append(button('Включить локальную карточку',()=>card.enable()));return;}
  body.append(make('p','Очки: '+local.points+' · Подтверждённых итогов: '+local.settled),make('p','Начисление: 1 за победителя или 3 за точный счёт по партиям.'));
  if(local.badges.length)body.append(make('p','Достижения: '+local.badges.join(' · ')));
  const f=confirmed&&card.canPredict(snapshot,fixtureId)?trustedFixture(snapshot,fixtureId):null;
  if(f){
   const options=make('select'),none=make('option','Только победитель');none.value='';options.append(none);
   for(const winner of ['ours','theirs'])for(let a=1;a<=3;a++)for(let b=0;b<a;b++){
    const score=winner==='ours'?[a,b]:[b,a],op=make('option',score.join(':'));op.value=score.join(':');options.append(op);
   }
   const winners=make('select');
   for(const [value,name] of [['ours',team],['theirs',f.opponent]]){const option=make('option',name);option.value=value;winners.append(option);}
   body.append(field('Победитель',winners),field('Счёт по партиям (необязательно)',options),button('Сохранить прогноз',()=>{
    const [ours,theirs]=options.value.split(':').map(Number);
    card.predict(snapshot,fixtureId,{winner:winners.value,score:options.value?{ours,theirs}:null},{confirmed});
   }));
  }
  if(local.entries.length){
   const list=make('ul');
   for(const entry of local.entries.slice(0,10))list.append(make('li',entry.opponent+' · '+statusText[entry.status]+(entry.points?' · '+entry.points+' очк.':'')));
   body.append(list);
  }
  const wipe=make('details');
  wipe.append(make('summary','Управление карточкой'),make('p','Удаление очистит прогнозы и очки этой команды в браузере.'),button('Удалить локальную карточку',()=>card.remove()));
  body.append(wipe);
 }
 render();return root;
}
