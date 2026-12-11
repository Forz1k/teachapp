/* HTTP loopback adapter for the synthetic 13.0 fixture only. */
import {createServer} from 'node:http';

const bodyLimit=8192;
const fixtureOrigin=new Map([['/viewer','https://live.synthetic.test/'],['/pages','https://pages.synthetic.test/teachapp/live/']]);
export async function startSyntheticPortalHttp(api){
 const server=createServer(async(req,res)=>{
  const finish=(status)=>{res.writeHead(status,{'Cache-Control':'no-store','Content-Length':'0'});res.end();};
  try{
   const expected='127.0.0.1:'+server.address().port;
   if(req.headers.host!==expected||req.headers.origin&&req.headers.origin!=='http://'+expected){finish(403);return;}
   if(!req.url?.startsWith('/')||req.url.startsWith('//')){finish(404);return;}
   const url=new URL(req.url,'http://'+expected),target=fixtureOrigin.get(url.pathname);
   if(!target){finish(404);return;}
   const method=req.method;
   if(!['GET','PUT','DELETE'].includes(method)){finish(405);return;}
   let body;
   if(method==='PUT'){
    if(req.headers['content-type']?.split(';')[0]!=='application/json'){req.resume();finish(415);return;}
    const size=Number(req.headers['content-length']||0);
    if(!Number.isSafeInteger(size)||size>bodyLimit){req.resume();finish(413);return;}
    const chunks=[];let total=0;
    for await(const chunk of req.iterator({destroyOnReturn:false})){
     total+=chunk.length;
     if(total>bodyLimit){req.resume();finish(413);return;}
     chunks.push(chunk);
    }
    try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{finish(400);return;}
   }
   const authorization=req.headers.authorization;
   const token=authorization?.startsWith('Bearer ')?authorization.slice(7):undefined;
   const value=api.execute(target+url.search,{method,token,ifMatch:req.headers['if-match'],body});
   const headers=Object.fromEntries(value.headers);
   if(value.status===200&&method==='GET'&&headers.etag===req.headers['if-none-match']){
    res.writeHead(304,{'ETag':headers.etag,'Cache-Control':'no-store'});res.end();return;
   }
   if(value.status===200)headers['Content-Type']='application/json; charset=utf-8';
   headers['X-Content-Type-Options']='nosniff';
   res.writeHead(value.status,headers);res.end(value.body?Buffer.from(await value.arrayBuffer()):undefined);
  }catch{if(!res.headersSent)finish(500);else res.end();}
 });
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
 const origin='http://127.0.0.1:'+server.address().port;
 return Object.freeze({origin,close:()=>new Promise((ok,fail)=>{server.close(e=>e?fail(e):ok());server.closeAllConnections();})});
}
