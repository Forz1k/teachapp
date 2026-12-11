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
