import {isError, reasons, replayDetailed} from './match-protocol.js';
import {captureSummary} from './match-capture.js';

// Training suggestions, not explanations inferred from the score.
const exercises={
 serveError:'Подай 10 мячей в большую цель с одинаковым подбросом. Отметь, сколько подач вошло в площадку, и сравни следующую серию.',
 attackError:'С тренером пересмотри отмеченный розыгрыш, если есть запись. Затем сделай 10 атак в широкую зону и посчитай, сколько мячей попало в площадку.',
 receiveError:'Сделай с партнёршей 10 приёмов подачи на цель. Перед контактом займи устойчивое положение и отметь, сколько мячей дошло до цели.',
 defenseError:'Отработай с партнёршей 10 мягких атак в разные зоны. Начинай из стойки готовности и считай мячи, поднятые в игровую зону.',
 setError:'Сделай 10 передач на выбранную высоту и в одну зону. Попроси нападающую отметить, сколько передач удобно атаковать.',
 netError:'Потренируй подход к сетке и приземление без касания. Попроси тренера посмотреть разбег и положение стоп.',
 otherError:'Уточни у тренера, что произошло на указанных розыгрышах. Выберите один элемент для следующей тренировки.'
};

export function buildPlayerMatchReview(detail){
 const state=replayDetailed(detail);
 if(!state.finished)return null;
 const rallies=state.timeline.filter(event=>event.type==='rally');
 const seen=new Set(), errorsByPlayer=new Map(), withoutPlayer=new Map();
 function addError(id,kind,event){
  const target=id==null?withoutPlayer:errorsByPlayer.get(id)??new Map();
  if(id!=null)errorsByPlayer.set(id,target);
  const items=target.get(kind)??[];
  items.push({set:event.set,score:event.score});
  target.set(kind,items);
 }
 for(const event of rallies){
  for(const id of event.before.lineups.ours)seen.add(id);
  if(event.actor==='ours'&&isError(event.kind))addError(event.player,event.kind,event);
  if(event.side==='theirs'&&event.secondary)addError(event.secondary.player,event.secondary.kind,event);
 }
 const players=detail.ourPlayers.map(({id,name,number})=>{
  const stats=Object.hasOwn(state.sides.ours.stats,id)?state.sides.ours.stats[id]:{};
  const errors=[...(errorsByPlayer.get(id)??[])].map(([kind,examples])=>({kind,label:reasons[kind],count:examples.length,examples}));
  errors.sort((a,b)=>b.count-a.count);
  const capture=captureSummary(rallies,{player:id});
  return {id,name,number,played:seen.has(id),points:stats.points??0,aces:stats.aces??0,attackKills:stats.attackKills??0,
   attackEnds:stats.attacks??0,tipKills:stats.tipKills??0,blocks:stats.blocks??0,assists:stats.assists??0,
   errorCount:errors.reduce((sum,x)=>sum+x.count,0),errors,focus:errors.slice(0,2).map(x=>({label:x.label,exercise:exercises[x.kind]})),
   proAttacks:capture.counts.attack.total,proRallies:capture.complete};
 });
 const wins=state.sets.filter(set=>set.ours>set.theirs).length;
 return {team:detail.teamName,opponent:detail.opponent,date:detail.date||'',score:wins+':'+(state.sets.length-wins),
  sets:state.sets.map(set=>set.ours+':'+set.theirs),rallies:rallies.length,detailed:rallies.filter(x=>x.kind!=='point').length,players,
  unknownErrors:[...withoutPlayer].map(([kind,items])=>({label:reasons[kind],count:items.length}))};
}
