/* Russia, RUB with VAT, checked 2026-12-10. This calculator never makes network calls. */
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

export const rates=Object.freeze({
 gateway:142.30,functions:18.97,memoryHour:6.48,ydb:24.64,
});
const M=1e6;
const defaultFree=Object.freeze({gateway:100000,functions:M,memoryHour:10,ydb:M});
const inputs=(matches,viewers,minutes,pollSeconds,extraReads,writes,meanBilledMs)=>
 Object.freeze({matches,viewers,minutes,pollSeconds,extraReads,writes,meanBilledMs,memoryMiB:256,
  readRu:4,writeRu:8,additionalRu:0,responseBytes:4096});
export const scenarios=Object.freeze({
 pilot:inputs(8,5,75,10,2000,500,200),
 regular:inputs(20,10,90,5,8000,2000,300),
 stress:inputs(20,100,90,5,16000,4000,600),
});
export function forecast(workload,{free=defaultFree}={}){
 const keys=Object.keys(scenarios.regular);
 if(!workload||keys.some(k=>!Number.isSafeInteger(workload[k])||workload[k]<0)||
    workload.pollSeconds===0||workload.memoryMiB===0||workload.meanBilledMs<100||
    Object.keys(defaultFree).some(k=>!Number.isFinite(free[k])||free[k]<0||free[k]>defaultFree[k]))
  throw Error('Некорректные параметры расчёта');
 const {matches,viewers,minutes,pollSeconds,extraReads,writes,meanBilledMs,memoryMiB,readRu,writeRu,additionalRu,responseBytes}=workload;
 const polls=matches*viewers*Math.ceil(minutes*60/pollSeconds),reads=polls+extraReads;
 const requests=reads+writes,ydbRU=reads*readRu+writes*writeRu+additionalRu;
 if(!Number.isSafeInteger(requests)||!Number.isSafeInteger(ydbRU))throw Error('Нагрузка превышает границы модели');
 // Average duration after rounding each call up to 100 ms, not an observed latency.
 const memoryHours=requests*memoryMiB/1024*meanBilledMs/3600000;
 const egressGiB=requests*responseBytes/2**30;
 const over=(count,quota)=>Math.max(0,count-quota);
 const gateway=over(requests,free.gateway)*rates.gateway/M;
 const functions=over(requests,free.functions)*rates.functions/M+over(memoryHours,free.memoryHour)*rates.memoryHour;
 const ydb=over(ydbRU,free.ydb)*rates.ydb/M;
 return {polls,requests,ydbRU,memoryHours,egressGiB,gateway,functions,ydb,total:gateway+functions+ydb};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 for(const [name,input] of Object.entries(scenarios)){
  const estimate=forecast(input);
  const noFree=forecast(input,{free:{gateway:0,functions:0,memoryHour:0,ydb:0}});
  console.log(name,estimate.requests+' requests',estimate.ydbRU+' RU',
   estimate.total.toFixed(2)+' RUB',noFree.total.toFixed(2)+' RUB without remaining free request allowance');
 }
}
