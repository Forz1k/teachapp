/* Minimal numeric contract shared with the isolated model worker.
 * No names, identifiers, dates, free-form questions, match objects or health. */
export const cloudTopics=Object.freeze(['summary','strengths','weaknesses','turning','substitutions','training','phases','coverage']);
export const modelId='@cf/openai/gpt-oss-20b';
export const cloudFocus=topic=>cloudTopics.includes(topic)?topic:'summary';
const kinds=['kill','tip','block','ace','serveError','attackError','receiveError','defenseError','setError','netError','otherError'];
const integer=(n,max=100000)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
const countMap=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>kinds.includes(k)&&integer(v[k]))&&Object.values(v).reduce((a,b)=>a+b,0)<=100000;
const countPair=v=>exact(v,['won','total'])&&integer(v.won)&&integer(v.total)&&v.won<=v.total;
const tally=rows=>Object.fromEntries(rows.map(r=>[r.kind,r.count]));
export function cloudPacket(report,focus='summary'){
 const packet={schema:1,focus,source:report.source,sets:report.sets.map(s=>({ours:s.ours,theirs:s.theirs})),recorded:report.coverage.recorded,known:report.coverage.known,ownErrors:tally(report.ownErrors),ownPositive:tally(report.ownPositive),opponentPoints:tally(report.opponentPoints),serve:report.phase?{won:report.phase.serve.won,total:report.phase.serve.total}:null,receive:report.phase?{won:report.phase.receive.won,total:report.phase.receive.total}:null,runs:{ours:report.turning.find(r=>r.side==='ours')?.count??0,theirs:report.turning.find(r=>r.side==='theirs')?.count??0},close:report.close?{won:report.close.won,total:report.close.total}:null,substitutions:report.subs.length,complete:report.coverage.complete,training:report.recommendations.filter(r=>r.kind!=='data').length};
 if(!validCloudPacket(packet))throw Error('Неподдерживаемая сводка модели');return packet;
}
export function validCloudPacket(p){
 if(!exact(p,['schema','focus','source','sets','recorded','known','ownErrors','ownPositive','opponentPoints','serve','receive','runs','close','substitutions','complete','training'])||p.schema!==1||!cloudTopics.includes(p.focus)||!['live','volleypoint','manual','public'].includes(p.source)||!Array.isArray(p.sets)||p.sets.length<1||p.sets.length>5||!p.sets.every(s=>exact(s,['ours','theirs'])&&integer(s.ours,9999)&&integer(s.theirs,9999)&&s.ours!==s.theirs))return false;
 const ours=p.sets.reduce((n,s)=>n+s.ours,0),theirs=p.sets.reduce((n,s)=>n+s.theirs,0),total=ours+theirs,sum=v=>Object.values(v).reduce((a,b)=>a+b,0);
 if(!integer(p.recorded,total)||!integer(p.known,p.recorded)||!countMap(p.ownErrors)||!countMap(p.ownPositive)||!countMap(p.opponentPoints)||Object.keys(p.ownErrors).some(k=>!k.endsWith('Error'))||[p.ownPositive,p.opponentPoints].some(x=>Object.keys(x).some(k=>k.endsWith('Error')))||sum(p.ownErrors)+sum(p.opponentPoints)>theirs||sum(p.ownPositive)>ours||sum(p.ownErrors)+sum(p.ownPositive)+sum(p.opponentPoints)>p.known||!exact(p.runs,['ours','theirs'])||!integer(p.runs.ours,ours)||!integer(p.runs.theirs,theirs)||!integer(p.substitutions,5000)||!integer(p.training,5))return false;
 if(p.source==='manual'||p.source==='public')return p.recorded===0&&p.known===0&&p.serve===null&&p.receive===null&&p.close===null&&p.complete===null&&p.substitutions===0&&p.runs.ours===0&&p.runs.theirs===0&&p.training===0;
 if(p.recorded!==total)return false;
 if(p.source==='volleypoint')return p.serve===null&&p.receive===null&&p.close===null&&p.complete===null&&p.substitutions===0;
 return countPair(p.serve)&&countPair(p.receive)&&p.serve.total+p.receive.total===total&&p.serve.won+p.receive.won===ours&&countPair(p.close)&&p.close.total<=total&&integer(p.complete,total);
}
export function allowedCloudTopics(p){
 if(!validCloudPacket(p))throw Error('Неверная сводка модели');
 const list=['summary','coverage'];if(Object.values(p.ownPositive).some(n=>n>0))list.push('strengths');if(Object.values(p.ownErrors).some(n=>n>0)||p.serve?.total&&p.receive?.total)list.push('weaknesses');if(p.runs.ours||p.runs.theirs||p.close?.total)list.push('turning');if(p.substitutions)list.push('substitutions');if(p.training)list.push('training');if(p.serve?.total||p.receive?.total)list.push('phases');return list;
}
export function checkedModelSelection(value,packet){
 if(!exact(value,['topics'])||!Array.isArray(value.topics)||value.topics.length<1||value.topics.length>3||new Set(value.topics).size!==value.topics.length||!value.topics.every(t=>allowedCloudTopics(packet).includes(t)))throw Error('Модель выбрала неподтверждённый раздел');
 return {topics:value.topics.slice()};
}
export async function fetchCloudSelection(packet,{origin,token,confirmed=false,fetcher=fetch}={}){
 if(!confirmed||!validCloudPacket(packet)||typeof token!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(token))throw Error('Требуется явное подтверждение и ключ тестового контура');
 const u=new URL(origin);if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password||u.port)throw Error('Некорректный адрес тестового контура');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{const response=await fetcher(u.origin+'/v1/review',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(packet),signal:controller.signal,credentials:'omit',cache:'no-store',redirect:'error'});if(response.status===429)throw Error('Лимит запросов модели исчерпан');if(!response.ok)throw Error('Модель недоступна');const reader=response.body?.getReader();if(!reader)throw Error('Нет ответа модели');let text='',bytes=0;const decoder=new TextDecoder('utf-8',{fatal:true});try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1000){await reader.cancel();throw Error('Ответ превышает лимит');}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}return checkedModelSelection(JSON.parse(text),packet);}finally{clearTimeout(timer);}
}
