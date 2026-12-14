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
