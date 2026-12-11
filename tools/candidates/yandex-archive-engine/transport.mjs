/* A fixed loopback transport for the synthetic engine test, without cloud auth. */
import {Driver} from '@ydbjs/core';
import {query} from '@ydbjs/query';
import {Text,TextType,Uint32,Uint64,Bool} from '@ydbjs/value/primitive';
import {Optional} from '@ydbjs/value/optional';
import {Struct} from '@ydbjs/value/struct';
import {List} from '@ydbjs/value/list';
import {setTimeout as delay} from 'node:timers/promises';

const modes={'serializable-read-write':'serializableReadWrite','snapshot-read-only':'snapshotReadOnly'};
function encode(key,value){
 if(key==='$rows')return new List(...value.map(r=>new Struct({
  owner:new Text(r.owner),slug:new Text(r.slug),revision:new Uint64(BigInt(r.revision)),
  archive_key:new Text(r.archive_key),withdrawn:new Bool(r.withdrawn),
  payload:new Optional(r.payload===null?null:new Text(r.payload),new TextType())
 })));
 if(key==='$revision')return new Uint64(BigInt(value));
 if(key==='$visible_count'||key==='$withdrawn_count')return new Uint32(value);
 return new Text(value);
}
function decode(rows){
 return rows.map(({revision,...row})=>{
  if(typeof revision!=='bigint'&&typeof revision!=='number')throw Error('Missing numeric revision');
  const n=Number(revision);
  if(!Number.isSafeInteger(n)||n<0)throw Error('Unsafe revision');
  return {...row,revision:n};
 });
}
export async function withLocalYdb(work){
 const driver=new Driver('grpc://127.0.0.1:2136/local');
 const sql=query(driver);
 try{
  let ready=false,last;
  for(let i=0;i<20;i++){
   try{await sql('SELECT 1;').timeout(2500);ready=true;break;}
   catch(error){last=error;await delay(1000);}
  }
  if(!ready)throw Error('Local synthetic YDB did not become ready',{cause:last});
  return await work({
   ddl:text=>sql(text).timeout(15000),
   run:(mode,fn)=>sql.begin({isolation:modes[mode]},tx=>fn({query:async(text,params)=>{
    let statement=tx(text);
    for(const [key,value] of Object.entries(params))
     statement=statement.parameter(key.slice(1),encode(key,value));
    const [rows=[]]=await statement.timeout(15000);
    return decode(rows);
   }}))
  });
 }finally{
  driver.close();
 }
}
