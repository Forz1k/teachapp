/* Private-side projection and draft helpers; never imported by public viewer. */
import {gamesOf,standings,validateTournament} from './tournaments.js';
import {uid,todayIso} from './model.js';
import {newsProjection,readPublicTournament} from './public-media.js';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
export function validateNewsDraft(r){
 if(r.kind!=='publicNewsDraft'||!id(r.id)||!id(r.teamId)||!Object.keys(r).every(k=>['kind','id','teamId','publicId','type','title','body','date'].includes(k)))throw Error('Некорректный черновик');
 newsProjection(r);return r;
}
export function newNewsDraft(teamId,input,old=null){return validateNewsDraft({kind:'publicNewsDraft',id:old?.id||uid('news'),teamId,publicId:old?.publicId||crypto.randomUUID(),type:input.type,title:input.title.trim(),body:input.body.trim(),date:input.date||todayIso()});}
export function tournamentProjection(t){
 validateTournament(t);const label=id=>t.teams.find(x=>x.id===id)?.name||'Участник определится';
 const groups=new Map(t.teams.map(x=>[x.id,x.group]));
 const games=t.manual?(t.manualResults??[]).map(r=>({a:r.aId,b:r.bId,group:groups.get(r.aId),round:0,result:r})):gamesOf(t).filter(g=>!g.bye);if(games.length>500)throw Error('Турнир слишком большой для публикации');
 return readPublicTournament({name:t.name,system:t.system,format:t.format,...(t.manual?{manual:true}:{}),rows:standings(t).map(r=>({name:r.name,...(r.own?{own:true}:{}),place:r.place,group:r.group||0,played:r.played,won:r.won,draw:r.draw,lost:r.lost,points:r.points})),games:games.map(g=>({round:g.round,group:g.group||0,a:label(g.a),b:label(g.b),date:g.date||'',time:g.time||'',venue:g.venue||'',status:g.result?'finished':g.ready?'scheduled':'waiting',...(g.result?{score:g.result.a+':'+g.result.b}:{})}))});
}

/** Build editable copy from the recorded set scores. Never project the private roster. */
export function postMatchMaterials(match, team, fixtures=[], now=Date.now(), {publishNumbers=false}={}){
 if(!match || match.teamId==='test-rehearsal' || !match.opponent || !Array.isArray(match.sets) || !match.sets.length)return [];
 const validPoint=n=>Number.isSafeInteger(n)&&n>=0;
 if(match.sets.some(s=>!s || !validPoint(s.ours) || !validPoint(s.theirs) || s.ours===s.theirs))return [];
 const won=match.sets.filter(s=>s.ours>s.theirs).length, lost=match.sets.length-won;
 if(won===lost)return [];
 const score=won+':'+lost, sets=match.sets.map(s=>s.ours+':'+s.theirs).join(', ');
 const total=match.sets.reduce((sum,s)=>({ours:sum.ours+s.ours,theirs:sum.theirs+s.theirs}),{ours:0,theirs:0});
 const closest=Math.min(...match.sets.map(s=>Math.abs(s.ours-s.theirs)));
 const closeSets=match.sets.flatMap((s,i)=>Math.abs(s.ours-s.theirs)===closest?[i+1]:[]);
 const summary=team+' — '+match.opponent+' · '+score;
 const item=(type,template,title,details)=>({type,template,title,details,team,opponent:match.opponent,score,date:match.date});
 const items=[
  item('result','result',won>lost?'Победа в матче':'Итог встречи',summary+'. Счёт по партиям: '+sets+'.'),
  item('result','result','Итоговый счёт','Партии: '+sets),
  item('news','poster','Матч в цифрах','Очки за матч: '+total.ours+':'+total.theirs+'. Партии: '+sets+'.'),
  item('news','result','Обзор матча',summary+'. Минимальная разница в счёте — '+closest+'. Партии с этой разницей: '+closeSets.join(', ')+'.')
 ];
 if(publishNumbers && match.detail?.mode==='dual'){
  const roster=match.detail.ourPlayers||[];
  const leaders=roster.map(p=>({number:p.number,points:match.stats?.[p.id]?.points})).filter(p=>Number.isSafeInteger(p.points)&&p.points>0).sort((a,b)=>b.points-a.points);
  const saved=match.detail.mvp;
  const chosen=saved?.ours?.playerId;
  const selected=chosen?roster.find(p=>p.id===chosen):null;
  const top=selected?{number:selected.number,points:match.stats?.[chosen]?.points}:saved?null:leaders[0];
  if(top && top.points>0 && (saved||top.points!==(leaders[1]?.points||0)) && Number.isInteger(top.number) && top.number>=0 && top.number<=99)
   items.push(item('achievement','mvp',saved?'MVP по выбору тренера':'Игрок матча по набранным очкам','№ '+top.number+' · '+top.points+' зарегистрированных очков. '+(saved?'Выбор тренера.':'Лидер команды по протоколу.')));
 }
 const next=fixtures.filter(f=>f?.opponent&&Number.isFinite(f.startAt)&&f.startAt>now).sort((a,b)=>a.startAt-b.startAt)[0];
 if(next)items.push({...item('announcement','next','Следующий матч',new Date(next.startAt).toLocaleString('ru-RU',{dateStyle:'long',timeStyle:'short'})),opponent:next.opponent,score:''});
 return items;
}
