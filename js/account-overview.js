/* Read-only projection for the common account screen. No secrets or endpoints
 * are returned. Local checkpoints are not evidence of current server access. */
const areas=['school','coach'];
export function accountOverview({identity='none',identityEndpoint=null,scopes=[],checkpoints={},bindings={},online=true,encrypted=false,portals=[]}={}){
 const kind=['personal','device','invalid'].includes(identity)?identity:'none';
 const rows=areas.map(area=>{
  const checkpoint=checkpoints[area],revision=Number.isSafeInteger(checkpoint?.revision)&&checkpoint.revision>=0?checkpoint.revision:null;
  const bound=kind!=='none'&&kind!=='invalid'&&scopes.includes(area);
  const state=bindings[area]&&bindings[area]!=='none'?'blocked':kind==='invalid'?'invalid':!bound?(revision!==null?'disconnected':'unconfigured'):revision===null?'setup':!identityEndpoint||checkpoint.endpoint!==identityEndpoint?'mismatch':!online?'offline':'configured';
  return {area,state,revision};
 });
 return {identity:kind,online:online!==false,encrypted:encrypted===true,areas:rows,portals:portals.map(({id,name,info})=>{
  const d=info?.data||{};
  const state=!d.owner||!d.slug?'unconfigured':info.conflict||d.publisherPaused?'blocked':!d.enabled?'disabled':!info.connected?(d.rememberLogin?'remembered':'signin'):!online?'offline':info.running||info.dirty||d.pendingWrite?'pending':'connected';
  return {id,name,state};
 })};
}
