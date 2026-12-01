/* Candidate-only request cap, shared across every edge location.
 * Persist a single UTC day/month counter. Never store match data, tokens, or prompts. */
export const budgetLimits=Object.freeze({day:20,month:200});
const count=n=>Number.isSafeInteger(n)&&n>=0;
export function reserveModelCall(storage,now=new Date()){
 const day=now.toISOString().slice(0,10),month=day.slice(0,7);
 return storage.transactionSync(()=>{
  const previous=storage.kv.get('budget');
  if(previous!==undefined&&(!previous||typeof previous.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(previous.day)||previous.month!==previous.day.slice(0,7)||!count(previous.dayCount)||!count(previous.monthCount)||previous.dayCount>previous.monthCount||previous.day>day))throw Error('invalid budget state');
  const dayCount=previous?.day===day?previous.dayCount:0,monthCount=previous?.month===month?previous.monthCount:0;
  if(dayCount>=budgetLimits.day||monthCount>=budgetLimits.month)return false;
  storage.kv.put('budget',{day,month,dayCount:dayCount+1,monthCount:monthCount+1});
  return true;
 });
}
export class TeachAiBudget{
 constructor(ctx){this.storage=ctx.storage;}
 async fetch(request){
  const u=new URL(request.url);
  if(u.pathname!=='/reserve'||u.search||request.method!=='POST')return new Response(null,{status:404});
  try{return new Response(null,{status:reserveModelCall(this.storage)?204:429});}catch{return new Response(null,{status:503});}
 }
}
