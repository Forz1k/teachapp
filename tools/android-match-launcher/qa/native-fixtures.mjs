// Compare the native bounded port against the unchanged canonical JS replay.
import {replayDetailed,detailEvent,rallyReasonOptions} from '../../../js/match-protocol.js';
import assert from 'node:assert/strict';
const roster=[1,2,3,4,5,6,7], players=(p)=>roster.map(n=>({id:p+n,name:'Test '+p+n,number:n}));
const base=(firstServe,bestOf=3,away=true)=>({mode:'dual',teamName:'A',opponent:'B',competition:'',venue:'',startedAt:'2026-01-01T00:00:00Z',
  ourPlayers:players('a'),awayPlayers:away?players('b'):[],roster:players('a').map(p=>p.id),lineup:players('a').slice(0,6).map(p=>p.id),
  awayLineup:away?players('b').slice(0,6).map(p=>p.id):[],libero:null,scheme:'5-1',bestOf,target:25,decider:15,firstServe,liveTiming:true,events:[]});
const sides=['ours','theirs'],reasons=['point','kill','tip','block','ace','serveError','attackError','receiveError','defenseError','setError','netError','otherError'];
const pid=(side,n)=>n<0?null:(side===0?'a':'b')+n;
const lines=s=>[s.lineup,s.awayLineup].map(l=>l.map(id=>id.slice(1)).join(',')).join('/');
const keys=['points','aces','attackKills','blocks','errors'];
const stat=s=>sides.flatMap((side,i)=>roster.map(n=>keys.map(k=>s.sides[side].stats[pid(i,n)]?.[k]||0).join(','))).join('/');
const summary=s=>[s.score.ours,s.score.theirs,s.sets.filter(x=>x.ours>x.theirs).length,s.sets.filter(x=>x.theirs>x.ours).length,sides.indexOf(s.serve),
 s.timeouts.ours,s.timeouts.theirs,s.subCounts.ours,s.subCounts.theirs,s.setEnded?1:0,s.finished?1:0,s.activeTimeout?sides.indexOf(s.activeTimeout.side):-1,lines(s),stat(s)].join('|');
let checked=0;
for(const first of sides)for(const bestOf of [3,5])for(const away of [true,false]){
 let d=base(first,bestOf,away),s=replayDetailed(d),at=Date.parse(d.startedAt);
 console.log('START\t'+sides.indexOf(first)+'\t'+bestOf+'\t'+(away?1:0)+'\t'+summary(s));
 const act=(type,side=0,kind=0,p=-1,incoming=-1)=>{
  const actor=kind>=5?1-side:side;
  const ev=type==='rally'?{type,side:sides[side],kind:reasons[kind],player:pid(actor,p)}:type==='timeout'?{type,side:sides[side]}:type==='timeoutEnd'?{type}:type==='sub'?{type,side:sides[side],out:pid(side,p),in:pid(side,incoming)}:{type:'next',lineup:d.lineup,awayLineup:d.awayLineup,serve:sides[side]};
  at+=1000;d=detailEvent(d,ev,new Date(at).toISOString());s=replayDetailed(d);console.log(['EVENT',type,side,kind,p,incoming,at,summary(s)].join('\t'));checked++;
 };
 const undo=()=>{d=detailEvent(d,null);s=replayDetailed(d);console.log('UNDO\t'+summary(s));checked++;};
 // Exact reason filtering parity for the exposed subset.
 for(const winner of [0,1])for(const serve of [0,1]){
  const opts=rallyReasonOptions(sides[winner],sides[serve]);console.log(['REASONS',winner,serve,reasons.map((r,i)=>opts.includes(r)?i:-1).filter(i=>i>=0).join(',')].join('\t'));
 }
 act('timeout',0);act('timeoutEnd');act('sub',0,0,2,7);undo();act('sub',0,0,2,7);
 // Attributed score, side-out, every allowed reason with unknown player, undo.
 let server=sides.indexOf(s.serve);act('rally',server,4,server===1&&!away?-1:1);
 server=sides.indexOf(s.serve);act('rally',1-server,5,server===1&&!away?-1:Number((server===0?s.lineup:s.awayLineup)[0].slice(1)));
 for(let k=1;k<reasons.length;k++){let serve=sides.indexOf(s.serve),winner=k===5?1-serve:serve;act('rally',winner,k);}
 undo();
 // Full match, alternating set winners to reach the deciding set and deuce.
 let set=0;while(!s.finished){
  const winner=set%2,loser=1-winner,target=set===bestOf-1?15:25;
  while(s.score[sides[loser]]<target-1)act('rally',loser);
  while(s.score[sides[winner]]<target+1)act('rally',winner);
  assert.ok(s.setEnded);
  if(!s.finished){set++;act('next',set%2);}
 }
}
console.error('Canonical match fixture events: '+checked);
