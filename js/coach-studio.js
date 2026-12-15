import {matchScore} from './coach-analytics.js';

export function filterPlayers(players,query,role,order){
  const q=query.trim().toLocaleLowerCase('ru');
  const rows=players.filter(p=>(!role||p.position===role)&&
    (p.name+' '+(p.number??'')).toLocaleLowerCase('ru').includes(q));
  if(order==='name')rows.sort((a,b)=>a.name.localeCompare(b.name,'ru'));
  if(order==='number')rows.sort((a,b)=>(a.number??Infinity)-(b.number??Infinity));
  return rows;
}

export function timeline(exercises){
  let total=0;
  const blocks=exercises.map(({minutes})=>{
    const start=total;
    total=start!==null&&Number.isFinite(minutes)&&minutes>0?start+minutes:null;
    return {start,end:total};
  });
  return {blocks,total};
}

export function season(date){
  const first=Number(date.slice(0,4))-(date.slice(5,7)<'09'?1:0);
  return first+'/'+(first+1);
}

export function moveExercise(items,i,step){
  const target=i+step;
  if(!Number.isInteger(i)||Math.abs(step)!==1||i<0||target<0||i>=items.length||target>=items.length)return false;
  [items[i],items[target]]=[items[target],items[i]];
  return true;
}

// Team attendance uses recorded marks only; upcoming or unmarked sessions are not absences.
export function studioSeasonSummary(view,today,{details=false}={}){
  const current=season(today),within=row=>row.date<=today&&season(row.date)===current;
  const matches=view.matches.filter(within).map(match=>({match,...matchScore(match)})).filter(({ours,theirs})=>ours+theirs>0);
  let present=0,marked=0;
  for(const session of view.trainings){
    if(!session.held||!within(session))continue;
    for(const id of new Set(session.roster)){
      const mark=session.attendance[id];
      if(!['present','limited','absent'].includes(mark))continue;
      marked++;
      if(mark!=='absent')present++;
    }
  }
  return {current,matches:matches.length,wins:matches.filter(({ours,theirs})=>ours>theirs).length,
    attendance:marked?Math.round(present/marked*100):null,marked,
    trend:matches.slice().sort((a,b)=>a.match.date.localeCompare(b.match.date)).slice(-8).map(({match,ours,theirs})=>({
      date:match.date.slice(5).split('-').reverse().join('.'),value:Math.round(ours/(ours+theirs)*100),...(details?{opponent:match.opponent,result:ours+' : '+theirs}:{})
    }))};
}
