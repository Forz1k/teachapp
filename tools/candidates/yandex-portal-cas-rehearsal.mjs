/* Isolated in-memory contract, not production authentication or storage. */
import {archiveProjection,archiveKey} from '../../js/public-archive.js';

const synthetic=/^synthetic_[A-Za-z0-9_-]{1,60}$/;
export function syntheticPortalApi({route,initial,owner,ownerFixtureToken}={}){
 if(!synthetic.test(owner??'')||!/^fixture:[A-Za-z0-9_-]{16,80}$/.test(ownerFixtureToken??''))
  throw Error('Только синтетическая учётная запись');
 const {address}=route.read();
 if(!address.startsWith('https://demo-teachapp-migration.firebaseio.com/publicTeams/'+owner+'/synthetic_'))
  throw Error('Другая публичная страница');
 function score(row){
  const value=archiveProjection(row);
  if(!synthetic.test(value.id)||!value.opponent.startsWith('Synthetic '))throw Error('Только синтетический счёт');
  return value;
 }
 const source=Object.freeze(score(initial));
 const stages=new Map(['firebase','yandex-candidate'].map(name=>[name,{revision:0,visible:true,result:structuredClone(source)}]));
 const tag=(state,phase)=>'"'+phase.revision+':'+state.revision+'"';
 const response=(status,body=null,headers={})=>new Response(body===null?null:JSON.stringify(body),{status,headers:{'Cache-Control':'no-store',...headers}});
 function execute(href,{method='GET',token,ifMatch,body}={}){
  let selected;try{selected=route.resolve(href);}catch{return response(404);}
  const state=stages.get(selected.backend),etag=tag(state,selected);
  if(method==='GET'){
   if(!state.visible||selected.kind==='match'&&selected.key!==state.result.id||
    selected.kind==='archive'&&selected.key!==archiveKey(state.result)||
    selected.kind==='fixture')return response(404);
   return response(200,structuredClone(state.result),{'ETag':etag});
  }
  if(!['PUT','DELETE'].includes(method))return response(405);
  if(token!==ownerFixtureToken)return response(403);
  if(selected.kind!=='home')return response(404);
  if(ifMatch!==etag)return response(412);
  if(method==='PUT'){
   let value;try{value=score(body);}catch{return response(400);}
   if(value.id!==state.result.id)return response(409);
   state.result=value;state.visible=true;
  }else state.visible=false;
  state.revision++;
  return response(204,null,{'ETag':tag(state,selected)});
 }
 function moveBackend(next,expect){
  const current=stages.get(route.read().backend),target=stages.get(next);
  if(!target||target.visible!==current.visible||JSON.stringify(target.result)!==JSON.stringify(current.result))
   throw Error('Копии разошлись; перенос и откат остановлены до сверки');
  return route.switchTo(next,expect);
 }
 function captureRollback(){
  const phase=route.read(),state=stages.get(phase.backend);
  if(phase.backend!=='yandex-candidate')throw Error('Нет активного тестового кандидата');
  return JSON.stringify({format:'synthetic-rollback-v1',address:phase.address,routeRevision:phase.revision,
   sourceRevision:state.revision,destinationRevision:stages.get('firebase').revision,visible:state.visible,result:state.result});
 }
 function restoreRollback(saved,{confirmed=false}={}){
  if(confirmed!==true||typeof saved!=='string'||saved.length>8192||saved!==captureRollback())
   throw Error('Копия устарела, изменена или не подтверждена');
  const checkpoint=JSON.parse(saved),target=stages.get('firebase');
  if(target.visible===checkpoint.visible&&JSON.stringify(target.result)===JSON.stringify(checkpoint.result))return false;
  target.result=score(checkpoint.result);target.visible=checkpoint.visible;target.revision++;
  return true;
 }
 return Object.freeze({execute,moveBackend,captureRollback,restoreRollback});
}
