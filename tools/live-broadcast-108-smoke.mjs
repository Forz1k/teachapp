import assert from 'node:assert/strict';

/* Two independent browser contexts on a fixture-only backend. This is the
   actual coach match center/draft and viewer entry point, never a production write. */
export async function checkLiveBroadcast108(coach,viewer,origin){
 const firebase='https://live108-demo.firebaseio.com',owner='live108-owner',slug='fixture',apiKey='synthetic_web_key';
 let remote=null,tag='empty',writes=0,refreshes=0,state='online',pendingReads=[];
 const respond=async route=>{
  const req=route.request(),u=new URL(req.url()),method=req.method();
  const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'GET,POST,PUT,OPTIONS','access-control-allow-headers':'Content-Type,X-Firebase-ETag,If-Match','access-control-expose-headers':'ETag','content-type':'application/json'};
  const reply=(status,data,extra={})=>route.fulfill({status,headers:{...headers,...extra},body:JSON.stringify(data)});
  if(method==='OPTIONS')return route.fulfill({status:204,headers});
  if(u.origin===firebase){
   assert.equal(u.pathname,'/publicTeams/'+owner+'/'+slug+'.json');
   if(state==='read-hold'&&method==='GET'&&req.headers()['x-firebase-etag'])await new Promise(r=>pendingReads.push(r));
   if(state==='offline'&&(method!=='GET'||req.headers()['x-firebase-etag']))return reply(503,{});
   if(method==='GET')return reply(200,remote,{ETag:tag});
   if(method==='PUT'){
    if(req.headers()['if-match']!==tag)return reply(412,{});
    assert.ok(u.searchParams.get('auth')?.startsWith('fixture-access'));
    const next=req.postDataJSON();
    remote={...next,updatedAt:Date.now()};tag='result-'+(++writes);
    return reply(200,remote);
   }
  }
  if(u.hostname==='identitytoolkit.googleapis.com')return reply(200,{localId:owner,idToken:'fixture-access',refreshToken:'fixture-refresh',expiresIn:'3600'});
  if(u.hostname==='securetoken.googleapis.com'){
   refreshes++;if(state==='offline')return reply(503,{});
   return reply(200,{user_id:owner,id_token:'fixture-access-'+refreshes,refresh_token:'fixture-refresh-'+refreshes,expires_in:'3600'});
  }
  return route.abort();
 };
 for(const c of [coach,viewer])for(const host of [firebase,'https://identitytoolkit.googleapis.com','https://securetoken.googleapis.com'])await c.route(host+'/**',respond);

 // Route interception cannot keep a native EventSource response streaming
 // indefinitely. Deliver its equivalent put event to the real viewer renderer
 // from a read-only poll of the same synthetic Firebase endpoint.
 await viewer.addInitScript(()=>{
  window.EventSource=class extends EventTarget{
   constructor(url){super();this.url=url;this.open=false;this.last=null;this.timer=setInterval(()=>void this.poll(),150);void this.poll();}
   async poll(){if(this.closed||this.inFlight)return;this.inFlight=true;
    try{const response=await fetch(this.url);if(!response.ok)throw Error('offline');const data=await response.json();if(this.closed)return;
     if(!this.open){this.open=true;this.onopen?.();this.last=null;}
     const snapshot=JSON.stringify({path:'/',data});
     if(snapshot!==this.last){this.last=snapshot;this.dispatchEvent(new MessageEvent('put',{data:snapshot}));}
    }catch{if(this.open){this.open=false;this.onerror?.();}}finally{this.inFlight=false;}
   }
   close(){this.closed=true;clearInterval(this.timer);}
  };
 });
 const coachEnter=async(page,team)=>{
  await page.evaluate(async t=>(await import('/js/screens/volleyball.js')).openMatchCenter(t,()=>{}),team);
  await page.getByRole('button',{name:'Продолжить матч',exact:true}).click();
 };
 const official=page=>page.locator('[data-live-network]');
 const coachScore=page=>page.locator('.vp-score-side.ours .vp-score-number');
 const expectScore=async(page,score)=>page.waitForFunction(value=>document.querySelector('.vp-score-side.ours .vp-score-number')?.textContent===String(value),score);
 const expectConfirmed=async page=>{
  await official(page).and(page.locator('[data-publication-state="confirmed"]')).waitFor({state:'attached'});
  await page.locator('.match-live-label').filter({hasText:/^● LIVE$/}).waitFor();
 };
 let editor=await coach.newPage();
 await editor.goto(origin+'/');await editor.locator('.workspace-nav').waitFor();
 const team=await editor.evaluate(async ({firebase,apiKey,slug})=>{
  const C=await import('/js/coach.js'),P=await import('/js/public-publisher.js'),M=await import('/js/model.js'),R=await import('/js/match-rules.js');
  const team=await C.saveTeam({name:'Демо команда 108'}),players=[];
  for(let i=1;i<=6;i++)players.push(await C.savePlayer({teamId:team.id,name:'Игрок '+i,number:i,position:'universal'}));
  const roster=players.map(p=>p.id),d=await C.startDetailedMatch({teamId:team.id,teamName:team.name,date:M.todayIso(),opponent:'Демо соперник 108',roster,ourPlayers:players,awayPlayers:[],lineup:roster,awayLineup:[],scheme:'5-1',bestOf:1,target:15,decider:15,firstServe:'ours',regulation:R.legacyRegulation});
  await P.connectPortal(team.id,{origin:firebase,apiKey,slug,email:'owner@fixture.invalid',password:'only-synthetic',team:team.name,remember:true});
  if(!P.portalInfo(team.id).data.rememberLogin)throw Error('Fixture login not remembered');
  P.setPortalEnabled(team.id,true,team.name);
  P.syncPortalMatch(d,{start:true});
  return team;
 },{firebase,apiKey,slug});
 await coachEnter(editor,team);await expectConfirmed(editor);assert.equal(remote.match.score.ours,0);
 const broadcastDetails=editor.locator('.cs-live-information summary').filter({hasText:'Ход матча и состояние записи'});
 await broadcastDetails.click();await official(editor).waitFor();
 assert.match(await official(editor).innerText(),/счёт подтверждён сервером/);
 await broadcastDetails.click();
 const emptyAway=editor.locator('.vp-score-side.theirs .vp-mini-player');
 assert.equal(await emptyAway.count(),6);
 assert.equal(await emptyAway.locator('.vp-mini-name').count(),0);
 assert.deepEqual(await emptyAway.locator('.vp-mini-number').allTextContents(),Array(6).fill('—'));
 const fan=await viewer.newPage(),path=origin+'/live/index.html?'+new URLSearchParams({db:firebase,owner,team:slug});
 const expectFanScore=value=>fan.waitForFunction(score=>document.querySelector('#portal .team.ours .team-score')?.textContent===String(score),value,{timeout:10000});
 await fan.goto(path);await expectFanScore(0);


 state='offline';await coach.setOffline(true);
 await editor.getByRole('button',{name:'Очко '+team.name,exact:true}).click();
 await editor.getByRole('button',{name:'Без детализации',exact:true}).click();
 await expectScore(editor,1);await expectFanScore(0);assert.equal(remote.match.score.ours,0);await official(editor).waitFor();assert.match(await official(editor).innerText(),/Нет сети/);
 assert.equal(await coachScore(editor).innerText(),'1');
 await editor.close();await coach.setOffline(false);
 editor=await coach.newPage();await editor.goto(origin+'/');await editor.locator('.workspace-nav').waitFor();
 await coachEnter(editor,team);await expectScore(editor,1);
 await editor.getByRole('button',{name:'Восстановить вход для эфира',exact:true}).click();
 await editor.getByRole('button',{name:'Подключить Firebase',exact:true}).waitFor();
 await editor.locator(':is(.sheet.show,.cs-workspace-page.show:not(body:has(.sheet.show) *))').getByRole('button',{name:'Назад',exact:true}).click();
 await expectScore(editor,1);assert.equal(remote.match.score.ours,0);assert.ok(refreshes>=1);
 await editor.getByRole('button',{name:'Восстановить вход для эфира',exact:true}).waitFor();
 state='online';await editor.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expectConfirmed(editor);assert.equal(remote.match.score.ours,1);
 await expectFanScore(1);

 // Reopening never trusts a recently saved LIVE label or replaces a divergent remote score.
 const before=writes;
 state='read-hold';await editor.reload();await editor.locator('.vp-board-points').waitFor();
 assert.notEqual(await official(editor).getAttribute('data-publication-state'),'confirmed');assert.equal(await coachScore(editor).innerText(),'1');
 remote.match.score.ours=2;remote.updatedAt=Date.now();tag='other-device';state='online';
 while(pendingReads.length)pendingReads.pop()();
 await official(editor).and(editor.locator('[data-publication-state="blocked"]')).waitFor();
 assert.equal(writes,before);assert.equal(remote.match.score.ours,2);assert.equal(await coachScore(editor).innerText(),'1');
 await editor.close();await fan.close();
 console.log('LIVE 10.8 PASS: coach and anonymous viewer, offline local point, reopened draft, remembered auth, verified catchup, and no overwrite after conflict.');
}
