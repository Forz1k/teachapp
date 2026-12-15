/* Synthetic programs for the loopback runner; never included in the release graph. */
export function makeRehearsal({short=false,now=new Date(),id=globalThis.crypto.randomUUID(),liveTiming=false,ourSide,firstServe='ours',winBy=2,bestOf=3}={}){
 const players=(side,label)=>Array.from({length:10},(_,i)=>({id:'test-'+side+'-'+(i+1),name:label+' '+(i+1),number:i+1}));
 const ourPlayers=players('a','Игрок А'),awayPlayers=players('b','Игрок Б');
 const d={id:'test-'+id,teamId:'test-rehearsal',mode:'dual',teamName:'ТЕСТ · Синие',opponent:'ТЕСТ · Красные',competition:'Учебный матч — неофициальный',venue:'Тестовая площадка',
 date:[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-'),startedAt:now.toISOString(),ourPlayers,awayPlayers,roster:ourPlayers.map(p=>p.id),lineup:ourPlayers.slice(0,6).map(p=>p.id),awayLineup:awayPlayers.slice(0,6).map(p=>p.id),libero:ourPlayers[8].id,libero2:ourPlayers[9].id,scheme:'5-1',substitutionMode:'paired',bestOf,target:short?5:25,decider:short?5:15,firstServe,...(liveTiming?{liveTiming:true}:{}),...(ourSide!==undefined?{ourSide}:{}),events:[],revision:0,
 regulation:{name:short?'Ускоренный тест':'Тестовый регламент',winBy,pointCap:null,liberoInterval:'oneRally',ends:'manual',deciderSwitchAt:short?3:8},boardColors:{ours:'blue',theirs:'red'}};
 return d;
}
// Viewer-only examples. They never enter rehearsalProjection or a Firebase write.
export function rehearsalExamples(id,startedAt){
 if(typeof id!=='string'||!/^test-[A-Za-z0-9_-]{1,48}$/.test(id)||!Number.isSafeInteger(startedAt)||startedAt<=0||startedAt>253402128000000)throw Error('Неизвестный тестовый матч');
 const day=86400000,t=Math.max(2*day,Math.min(startedAt,253402128000000));
 const next={id:id+'-demo-fixture',opponent:'ТЕСТ · Зелёные',startAt:t+day,competition:'ТЕСТ · Кубок'};
 const archive=[{id:id+'-demo-result',opponent:'ТЕСТ · Красные',startedAt:t-day,setsWon:{ours:2,theirs:0},
  sets:[{ours:25,theirs:20},{ours:25,theirs:23}]}];
 const extended={id:id+'-demo-older',opponent:'ТЕСТ · Зелёные',startedAt:t-2*day,setsWon:{ours:0,theirs:2},
  sets:[{ours:21,theirs:25},{ours:23,theirs:25}]};
 return {next,archive,extended};
}
export function rehearsalMedia(testId,ours,match){
 const {next}=rehearsalExamples(testId,match.startedAt);
 const date=new Date(next.startAt).toISOString().slice(0,10),theirs=match.opponent;
 return {news:[{publicId:testId+'-demo-news',type:'announcement',title:'ТЕСТ · Анонс кубка',body:'Вымышленная публикация для проверки медиацентра.',date}],
  tournament:{name:'ТЕСТ · Кубок',format:'volleyball',system:'groups',
   rows:[{name:'ТЕСТ · Другая группа',place:1,group:1,played:0,won:0,draw:0,lost:0,points:0},{name:ours,own:true,place:1,group:2,played:1,won:1,draw:0,lost:0,points:3},{name:theirs,place:2,group:2,played:1,won:0,draw:0,lost:1,points:0},{name:next.opponent,place:3,group:2,played:0,won:0,draw:0,lost:0,points:0}],
   games:[{a:ours,b:theirs,round:1,group:2,status:'finished',score:'2:0',date:'',time:'',venue:''},{a:ours,b:next.opponent,round:2,group:2,status:'scheduled',date,time:'13:00',venue:'ТЕСТ · Зал'}]}};
}
export function exampleCourt(match){return {id:match.id+'-example-court',status:'live',serve:'ours',
 court:{version:1,left:'ours',ours:[1,2,3,4,5,6],theirs:[7,8,9,10,11,12]}};}
export function installRehearsal(){
 if(!['127.0.0.1','localhost','[::1]'].includes(location.hostname))return;
 globalThis.__teachappRehearsal=Object.freeze({makeRehearsal,examples:rehearsalExamples,media:rehearsalMedia,exampleCourt});
}
export const bootstrap=[makeRehearsal,rehearsalExamples,rehearsalMedia,exampleCourt,installRehearsal]
 .map(fn=>fn.toString()).join('\n')+'\ninstallRehearsal();';
