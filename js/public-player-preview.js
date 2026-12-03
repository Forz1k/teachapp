/* Coach-only preview. Never wired into a publisher, a share link or spectator storage. */
export const profileMetrics = Object.freeze({points:'Очки',attackKills:'Результативные атаки',aces:'Эйсы',blocks:'Блоки'});
const eligibleNumber=n=>Number.isInteger(n)&&n>=0&&n<=99;
const count=n=>Number.isInteger(n)&&n>=0&&n<=9999;
function seasonOf(date){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
 const parsed=new Date(date);
 if(!Number.isFinite(+parsed)||parsed.toISOString().slice(0,10)!==date)return null;
 return Number(date.slice(0,4))-Number(Number(date.slice(5,7))<9);
}
function profileRows(team,player,matches){
 if(!team?.id||team.id==='test-rehearsal'||team.archived!==false||!player?.id||player.teamId!==team.id||player.archived!==false)return [];
 const seen=new Set(),rows=[];
 for(const m of matches){
  if(!m?.id||seen.has(m.id)||m.teamId!==team.id||m.detail?.teamId!==team.id||m.detail?.mode!=='dual'||m.imported||
     m.test===true||m.detail.test===true||m.detail.rehearsal===true||(!Array.isArray(m.roster)||!m.roster.includes(player.id))||!Object.hasOwn(m.stats??{},player.id))continue;
  const season=seasonOf(m.date),stats=m.stats[player.id];
  if(season===null||!stats||!Object.keys(profileMetrics).some(k=>Object.hasOwn(stats,k)&&count(stats[k])))continue;
  seen.add(m.id);rows.push({season,stats});
 }
 return rows;
}
export function playerPreviewSeasons(team,player,matches=[]){
 return [...new Set(profileRows(team,player,matches).map(r=>r.season))].sort((a,b)=>b-a);
}
export function playerProfilePreview({team,player,roster=[],matches=[],visibility='hidden',confirmed=false,season=null}={}){
 if(confirmed!==true||!['number','stats'].includes(visibility)||!team?.id||team.id==='test-rehearsal'||
  team.archived!==false||!player?.id||player.teamId!==team.id||player.archived!==false||!eligibleNumber(player.number))return null;
 const sameNumber=roster.filter(p=>p?.teamId===team.id&&p.archived===false&&p.number===player.number);
 if(sameNumber.length!==1||sameNumber[0].id!==player.id)return null;
 const out={number:player.number};
 if(visibility!=='stats')return out;
 const rows=profileRows(team,player,matches),selected=season??rows.reduce((max,r)=>Math.max(max,r.season),-Infinity);
 const chosen=rows.filter(r=>r.season===selected);
 if(!chosen.length)return out;
 out.season=selected;
 out.matches=chosen.length;
 out.metrics=Object.fromEntries(Object.keys(profileMetrics).flatMap(k=>{
  const values=chosen.filter(r=>Object.hasOwn(r.stats,k)&&count(r.stats[k])).map(r=>r.stats[k]);
  return values.length?[[k,{total:values.reduce((sum,n)=>sum+n,0),matches:values.length}]]:[];
 }));
 const points=chosen.filter(r=>Object.hasOwn(r.stats,'points')&&count(r.stats.points)).map(r=>r.stats.points);
 const best=points.reduce((max,n)=>Math.max(max,n),0);
 if(best>0)out.bestMatchPoints=best;
 return out;
}
