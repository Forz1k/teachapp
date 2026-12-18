import {readFile,mkdir,mkdtemp} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {chromium} from 'playwright';
import {dispatchWorkspace} from '../server/platform-api.mjs';
const root=resolve(import.meta.dirname,'..');
const out=process.env.TID_SMOKE_OUTPUT?resolve(process.env.TID_SMOKE_OUTPUT):await mkdtemp(resolve(tmpdir(),'tid-smoke-'));
const UI='https://platform-ui.example.invalid',API='https://platform-api.example.invalid',member='a'.repeat(64),epoch='b'.repeat(64),rootHash='c'.repeat(64),recoveryHash='d'.repeat(64),pc='e'.repeat(64),phone='f'.repeat(64),now=Date.now();
let state={id:'synthetic',name:'Synthetic workspace',members:[{id:'owner',role:'owner',teamId:null,athleteId:null,teamIds:[],matchIds:[],tokenHash:member,identityHash:member,revokedAt:null,expiresAt:now+86400000,deviceSessions:[]}],teams:[],athletes:[],matches:[],audit:[],invites:[],recoveryHash},issued=0,revocations=0,compat=false;
const call=(path,auth,method,body,issue={})=>{
 const r=dispatchWorkspace(state,{workspaceId:'synthetic',method,path,auth,rootHash,body,issued:issue,now,candidate:true,identityHash:member,identityExpiresAt:now+3600000,epoch,identityProvider:'firebase',operatorIdentity:member});if(r.changed)state=r.state;return r;
};
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,headless:true,args:['--disable-background-networking']});
try {
 const contexts=await Promise.all([browser.newContext({viewport:{width:1250,height:850},serviceWorkers:'block'}),browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'})]);
 const errors=[];
 function route(r){
  const u=new URL(r.request().url()),json=(status,value)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(value),headers:{'Access-Control-Allow-Origin':UI,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}});
  if(r.request().method()==='OPTIONS')return json(204,null);
  if(u.origin==='https://identitytoolkit.googleapis.com')return json(200,{localId:'synthetic-owner',idToken:'test.head.signature',refreshToken:'test-refresh',expiresIn:'3600'});
  if(u.origin===API){
   const path=u.pathname.split('/').slice(4).join('/'),method=r.request().method();
   const body=r.request().postDataJSON()??{};
   if(path==='identity/device'){const d=issued++===0?{id:'pc',hash:pc,secret:pc}:{id:'phone',hash:phone,secret:phone};const res=call('session/device-issue',member,method,body,d);return json(res.status,res.body);}
   const res=call(path,r.request().headers().authorization?.slice(7),method,body);
   if(path==='devices/revoke-all')revocations++;
   if(compat&&path==='devices'&&res.status===200)delete res.body.canRevokeAll;
   return json(res.status,res.body);
  }
  if(u.origin!==UI||!u.pathname.startsWith('/teachapp/'))return r.abort();
  const name=u.pathname.slice(10)||'index.html',p=resolve(root,name);
  if(!p.startsWith(root+'/'))return r.abort();
  if(name==='js/teachapp-id-config.js')return r.fulfill({contentType:'text/javascript',body:'export const teachappIdConfig='+JSON.stringify({origin:UI,apiOrigin:API,appPath:'/teachapp/',workspace:'synthetic',firebase:{projectId:'teachapp-synthetic',apiKey:'synthetic_public_key'}})});
  return readFile(p).then(body=>r.fulfill({contentType:types[extname(p)]||'application/octet-stream',body}),()=>r.fulfill({status:404}));
 }
 const pages=[];
 for(const [i,c] of contexts.entries()){
  await c.route('**/*',route);
  const p=await c.newPage();p.setDefaultTimeout(7500);pages.push(p);p.on('pageerror',e=>errors.push(e.message));
  await p.goto(UI+'/teachapp/');
  await p.evaluate(async()=>{ await import('./js/screens/teachapp-id.js').then(m=>m.openTeachAppId()); });
  await p.getByRole('textbox',{name:'Почта TeachApp ID',exact:true}).fill('synthetic@example.invalid');
  await p.getByLabel('Пароль TeachApp ID',{exact:true}).fill('synthetic-only');
  await p.getByRole('textbox',{name:'Название устройства',exact:true}).fill(i?'Phone':'Desktop');
  await p.getByRole('button',{name:'Войти',exact:true}).click();
  await p.getByRole('button',{name:'Выйти на всех устройствах TeachID',exact:true}).waitFor();
 }
 const [a,b]=pages;
 const action=a.getByRole('button',{name:'Выйти на всех устройствах TeachID',exact:true}),dialog=a.getByRole('alertdialog');
 compat=true;await a.getByRole('button',{name:'Обновить устройства',exact:true}).click();await action.waitFor({state:'hidden'});
 compat=false;await a.getByRole('button',{name:'Обновить устройства',exact:true}).click();await action.waitFor();
 await action.screenshot({path:out+'/01-before.png'});await action.hover();await action.screenshot({path:out+'/02-hover.png'});
 await action.click();await dialog.waitFor();await a.waitForFunction(()=>getComputedStyle(document.querySelector('.dialog-backdrop')).opacity==='1');await dialog.screenshot({path:out+'/03-confirm.png',animations:'disabled'});
 await dialog.getByRole('button',{name:'Отмена',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal(revocations,0);
 await action.click();await dialog.getByRole('button',{name:'Выйти на всех устройствах',exact:true}).click();
 await a.getByText('Все сессии TeachID этого пространства отозваны.',{exact:true}).waitFor();await a.screenshot({path:out+'/04-desktop-signed-out.png'});
 await b.getByRole('button',{name:'Обновить устройства',exact:true}).click();
 await b.getByText('Сервер отклонил сессию.',{exact:false}).waitFor();await b.screenshot({path:out+'/05-mobile-peer-signed-out.png'});
 assert.equal(revocations,1);assert.deepEqual(errors,[]);
 console.log('PASS: two isolated Chromium contexts, old backend no button, cancel makes no request, confirm revokes both sessions, captured five synthetic screenshots');
}finally{await browser.close();}
