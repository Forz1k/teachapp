/* Edits a published manual group tournament. Existing league totals can include
 * earlier matches; do not zero them or count a transcribed result twice. */
import {readPublicTournament} from './public-media.js?editor=12.9.2-1';

export function leagueMatchPoints(a,b){
 if(![a,b].every(n=>Number.isInteger(n)&&n>=0&&n<=3)||Math.max(a,b)!==3||a===b)throw Error('Нужен итог по партиям: 3:0, 3:1 или 3:2.');
 if(a===3)return b===2?[2,1]:[3,0];
 return a===2?[1,2]:[0,3];
}
export function editPublishedGroupScore(raw,{group,home,away,score,included=false}){
 const t=readPublicTournament(raw);
 if(!t.manual||t.format!=='volleyball'||![1,2].includes(group)||home===away)throw Error('Редактируется только ручная волейбольная группа.');
 const pair=t.rows.filter(r=>r.group===group&&(r.name===home||r.name===away));
 if(pair.length!==2||!pair.some(r=>r.name===home)||!pair.some(r=>r.name===away))throw Error('Участники изменились. Обнови турнир.');
 const a=pair.find(r=>r.name===home),b=pair.find(r=>r.name===away);
 const before=t.games.find(g=>g.group===group&&(g.a===home&&g.b===away||g.a===away&&g.b===home));
 const old=before?before.score.split(':').map(Number):null;
 if(before&&before.a!==home)old.reverse();
 const next=leagueMatchPoints(score?.a,score?.b);
 if(old&&old[0]===score.a&&old[1]===score.b)return t;
 const previous=old?leagueMatchPoints(...old):[0,0];
 if(!included||old){
  for(const [i,row] of [a,b].entries()){
   const delta=next[i]-previous[i];row.points+=delta;
   if(row.points<0||row.points>1000)throw Error('Очки не сходятся с предыдущим счётом. Проверь опубликованную таблицу прежде, чем менять результат.');
  }
 }
 const eligible=t.rows.filter(r=>r.group===group&&r.place!==0).sort((a,b)=>b.points-a.points||a.place-b.place);
 for(const [i,r] of eligible.entries())r.place=i&&eligible[i-1].points===r.points?eligible[i-1].place:i+1;
 const game={round:0,group,a:home,b:away,date:'',time:'',venue:'',status:'finished',score:score.a+':'+score.b};
 t.games=before?t.games.map(g=>g===before?game:g):[...t.games,game];
 return readPublicTournament(t);
}

// Full photographed standings are an explicit baseline, not a series of
// edits to totals which may already include some of the same games.
export function planPublishedGroupImport(raw,input){
 const t=readPublicTournament(raw);
 if(!t.manual||t.format!=='volleyball')throw Error('Импорт доступен только для ручной волейбольной таблицы.');
 if(input?.schema!==1||input.tournament!==t.name||!Array.isArray(input.rows)||!Array.isArray(input.games)||
    input.rows.length!==t.rows.length||!input.games.length||input.games.length>496)throw Error('Файл не совпадает с текущим турниром или имеет неверный формат.');
 const teamKey=(group,name)=>JSON.stringify([group,name]);
 const gameKey=(group,a,b)=>JSON.stringify([group,...[a,b].sort()]);
 const rows=new Map(t.rows.map(r=>[teamKey(r.group,r.name),r]));
 if(rows.size!==t.rows.length)throw Error('В таблице есть команды с одинаковым названием.');
 const expected=new Map();
 for(const r of input.rows){
  const key=teamKey(r?.group,r?.name);
  if(!rows.has(key)||expected.has(key)||!Number.isInteger(r.points)||r.points<0||r.points>1000)throw Error('Строки команд или очки в файле не совпадают с таблицей.');
  expected.set(key,r.points);
 }
 const stats=new Map([...rows].map(([key])=>[key,{played:0,won:0,draw:0,lost:0,points:0}]));
 const matches=new Map();
 for(const g of input.games){
  const {group,a,b,score}=g??{},x=stats.get(teamKey(group,a)),y=stats.get(teamKey(group,b));
  const key=gameKey(group,a,b);
  if(!x||!y||a===b||matches.has(key)||typeof score!=='string'||!/^(3:[012]|[012]:3)$/.test(score))throw Error('В файле есть неизвестная команда, повтор или неверный счёт.');
  const [lhs,rhs]=score.split(':').map(Number),[ap,bp]=leagueMatchPoints(lhs,rhs);
  x.points+=ap;y.points+=bp;x.played++;y.played++;if(lhs>rhs){x.won++;y.lost++;}else{y.won++;x.lost++;}
  matches.set(key,{group,a,b,score,round:0,date:'',time:'',venue:'',status:'finished'});
 }
 for(const old of t.games){
  const next=matches.get(gameKey(old.group,old.a,old.b));
  if(!next||(next.a===old.a?next.score:next.score.split(':').reverse().join(':'))!==old.score)
   throw Error('В файле отсутствует или изменён уже опубликованный результат: '+old.a+' — '+old.b+'.');
 }
 const changes=[];
 for(const r of t.rows){
  const key=teamKey(r.group,r.name),value=stats.get(key);
  if(value.points!==expected.get(key))throw Error('Очки не сходятся со счётом: '+r.name+'.');
  if(r.points!==value.points)changes.push({group:r.group,name:r.name,before:r.points,after:value.points});
  Object.assign(r,value);
 }
 for(const group of [1,2]){
  const eligible=t.rows.filter(r=>r.group===group&&r.place!==0).sort((a,b)=>b.points-a.points||a.place-b.place);
  for(const [i,r] of eligible.entries())r.place=i&&eligible[i-1].points===r.points?eligible[i-1].place:i+1;
 }
 t.games=[...matches.values()];
 return {tournament:readPublicTournament(t),changes,newGames:matches.size-(raw.games?Object.keys(raw.games).length:0)};
}
