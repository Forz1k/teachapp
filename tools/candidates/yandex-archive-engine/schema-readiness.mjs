/* SELECT 1 can succeed before the fresh local YDB has tablet storage. */
import {setTimeout as delay} from 'node:timers/promises';

function storageStillStarting(error){
 if(error?.code!==400010||error.issues?.length!==1)return false;
 const [operation]=error.issues;
 if(operation.issueCode!==2017||operation.message!=='Executing ESchemeOpCreateTable'||operation.issues?.length!==1)return false;
 const [detail]=operation.issues;
 return detail.issueCode===2017&&
  detail.message==="database doesn't have storage pools at all to create tablet channels to storage pool binding by profile id"&&
  !detail.issues?.length;
}

export async function initializeFreshSyntheticSchema(execute,ddl,{pause=delay}={}){
 const [first,...rest]=ddl.split(';').map(s=>s.trim()).filter(Boolean);
 if(!first)throw Error('Missing synthetic YDB schema');
 // Only retry the initial CREATE, and only when YDB reported no storage
 // channels were available to execute it. Never replay ambiguous writes.
 let retries=0;
 for(;;){
  try{await execute(first+';');break;}
  catch(error){
   if(!storageStillStarting(error)||retries===10)throw error;
   retries++;
   await pause(1000);
  }
 }
 for(const stmt of rest)await execute(stmt+';');
 return retries;
}
