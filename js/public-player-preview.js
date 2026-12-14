/* Coach-only preview. Never wired into a publisher, a share link or spectator storage. */
export const profileMetrics = Object.freeze({points:'Очки',attackKills:'Результативные атаки',aces:'Эйсы',blocks:'Блоки'});
const positions=new Set(['setter','outside','opposite','middle','libero','universal']);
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
 if(confirmed!==true||!['number','stats','profile'].includes(visibility)||!team?.id||team.id==='test-rehearsal'||
  team.archived!==false||!player?.id||player.teamId!==team.id||player.archived!==false||!eligibleNumber(player.number))return null;
 const sameNumber=roster.filter(p=>p?.teamId===team.id&&p.archived===false&&p.number===player.number);
 if(sameNumber.length!==1||sameNumber[0].id!==player.id)return null;
 const out={number:player.number};
 if(visibility==='profile'&&positions.has(player.position))out.position=player.position;
 if(visibility==='number')return out;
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

// A device-side permission record is not a public field or proof of consent.
// Number changes require review; all permissions expire instead of renewing.
const decisionLifetime=180*86400000;
export const profileVisibility=Object.freeze({hidden:'Скрыт',number:'Только игровой номер',stats:'Номер и спортивная статистика',profile:'Номер, амплуа и спортивная статистика'});
const recordId=(team,player)=>'player-preview-consent:'+JSON.stringify([team.id,player.id]);
function activePlayer(team,player){
 return Boolean(team?.id&&team.id!=='test-rehearsal'&&team.archived===false&&player?.id&&player.teamId===team.id&&player.archived===false&&eligibleNumber(player.number));
}
export function reviewPlayerPreview(record,team,player,now=Date.now()){
 if(!activePlayer(team,player)||!record||record.id!==recordId(team,player)||record.number!==player.number||
  !['number','stats','profile'].includes(record.visibility)||!Number.isSafeInteger(record.reviewedAt)||
  record.reviewedAt<=0||record.reviewedAt>now||record.expiresAt!==record.reviewedAt+decisionLifetime||record.expiresAt<=now)return null;
 return {visibility:record.visibility,expiresAt:record.expiresAt};
}
export function playerPreviewPreferences(store){
 return {
  async read(team,player,now=Date.now()){
   return activePlayer(team,player)?reviewPlayerPreview(await store.get('meta',recordId(team,player)),team,player,now):null;
  },
  async save(team,player,visibility,confirmed,now=Date.now()){
   if(!activePlayer(team,player)||!['number','stats','profile'].includes(visibility)||confirmed!==true||!Number.isSafeInteger(now)||now<=0)throw Error('Подтвердите выбранные поля и проверьте номер игрока.');
   const record={id:recordId(team,player),number:player.number,visibility,reviewedAt:now,expiresAt:now+decisionLifetime};
   await store.put('meta',record);
   return reviewPlayerPreview(record,team,player,now);
  },
  async revoke(team,player){
   if(!team?.id||!player?.id||player.teamId!==team.id)throw Error('Не удалось определить игрока.');
   await store.del('meta',recordId(team,player));
  }
 };
}

// A trainer's local confirmation is a draft, never an authorization token.
// Keep it out of portable copies so restoring a device cannot revive it.
export const publicationPermissionDraftPrefix='player-publication-draft:';
export function playerPublicationPermissionDrafts(db){
 const transact=(mode,job)=>{
  if(db.isEncryptedStorage?.())throw Error('Отметка недоступна в защищённом режиме.');
  return db.transaction(['meta','coachTeams','coachPlayers'],mode,job);
 };
 function target(teamId,playerId){
  if(typeof teamId!=='string'||!teamId||teamId==='test-rehearsal'||typeof playerId!=='string'||!playerId)throw Error('Не удалось определить спортсменку.');
  return publicationPermissionDraftPrefix+JSON.stringify([teamId,playerId]);
 }
 return {
  async read(teamId,playerId){
   const id=target(teamId,playerId);
   return transact('readonly',async stores=>{
    const [team,player,draft]=await Promise.all([stores.coachTeams.get(teamId),stores.coachPlayers.get(playerId),stores.meta.get(id)]);
    return Boolean(activePlayer(team,player)&&draft?.allowed===true&&draft.number===player.number&&Number.isSafeInteger(draft.reviewedAt)&&draft.reviewedAt>0);
   });
  },
  async set(teamId,playerId,allowed,confirmed=false){
   const id=target(teamId,playerId);
   if(typeof allowed!=='boolean'||allowed&&confirmed!==true)throw Error('Подтвердите, что разрешение получено.');
   return transact('readwrite',async stores=>{
    if(!allowed){await stores.meta.delete(id);return false;}
    const [team,player]=await Promise.all([stores.coachTeams.get(teamId),stores.coachPlayers.get(playerId)]);
    if(!activePlayer(team,player))throw Error('Нужны действующая спортсменка и игровой номер.');
    await stores.meta.put({id,allowed:true,number:player.number,reviewedAt:Date.now()});
    return true;
   });
  }
 };
}
