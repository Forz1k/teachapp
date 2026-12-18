import './firebase-portal-emulator.mjs';
import {sampleCoachPhoto} from '../tests/coach-photo-fixture.mjs';
import assert from 'node:assert/strict';
import {readMediaVersion,writePublicMedia,removePublicMedia,fetchPublicMedia} from '../js/public-media.js';
const user=async()=>{const r=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:crypto.randomUUID()+'@example.test',password:crypto.randomUUID(),returnSecureToken:true})});assert.equal(r.status,200);return r.json();};
const owner=await user(),other=await user(),page='publicTeams/'+owner.localId+'/team',archive='publicMatchArchive/'+owner.localId+'/team';
async function call(method,path,value,token,expected,params={},headers={}){const u=new URL('http://127.0.0.1:9000/'+(path?path+'.json':'.json'));u.searchParams.set('ns','demo-teachapp-default-rtdb');for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);if(token&&token!=='owner')u.searchParams.set('auth',token);const r=await fetch(u,{method,headers:{...headers,...(token==='owner'?{Authorization:'Bearer owner'}:{})},...(value===undefined?{}:{body:JSON.stringify(value)})});const data=await r.json();assert.equal(r.status,expected,method+' '+path+' '+JSON.stringify(data).slice(0,200));return {data,etag:r.headers.get('ETag')};}
await call('PUT','publishers/'+owner.localId,true,'owner',200);await call('PUT',page,{schema:1,team:'Synthetic',updatedAt:1},owner.idToken,200);
assert.equal((await call('GET','publishers/'+owner.localId,undefined,owner.idToken,200)).data,true);
assert.equal((await call('GET','publishers/'+other.localId,undefined,other.idToken,200)).data,null);
await call('GET','publishers',undefined,owner.idToken,401);
await call('GET','publishers/'+owner.localId,undefined,other.idToken,401);
await call('PUT','publishers/'+other.localId,true,other.idToken,401);
const media='publicMedia/'+owner.localId+'/team',news={publicId:'news1',type:'announcement',title:'Synthetic announcement',body:'Synthetic text',date:'2026-11-25'},publicData={schema:1,news:[news],tournament:{name:'Synthetic tournament',system:'league',format:'score',rows:[{name:'Team A',place:1,group:0,played:1,won:1,draw:0,lost:0,points:3}],games:[{round:1,group:0,a:'Team A',b:'Team B',date:'2026-11-25',time:'10:00',venue:'Hall',status:'finished',score:'2:0'}]}};
const mv=await call('GET',media,undefined,null,200,{}, {'X-Firebase-ETag':'true'});await call('PUT',media,publicData,owner.idToken,200,{}, {'If-Match':mv.etag});await call('GET',media,undefined,null,200);await call('PUT',media,publicData,other.idToken,401);await call('PUT',media,{...publicData,news:[{...news,privateNote:'secret'}]},owner.idToken,401);await call('PUT',media,{...publicData,news:Array(21).fill(news)},owner.idToken,401);await call('PUT',media,{...publicData,tournament:{...publicData.tournament,games:[{...publicData.tournament.games[0],studentId:'secret'}]}},owner.idToken,401);await call('PUT',media,publicData,owner.idToken,412,{}, {'If-Match':mv.etag});const {games,...table}=publicData.tournament;const manual={...publicData,tournament:{...table,system:'groups',manual:true}};await call('PUT',media,manual,owner.idToken,200);await call('GET',media,undefined,null,200);await call('PUT',media,{...manual,tournament:{...manual.tournament,games}},owner.idToken,401);await call('PUT',media,publicData,owner.idToken,200);
const mediaUrl='https://demo-teachapp-default-rtdb.firebaseio.com/'+media+'.json';
const mediaAdapter=(url,opts)=>{const u=new URL(url),local=new URL('http://127.0.0.1:9000'+u.pathname+u.search);local.searchParams.set('ns','demo-teachapp-default-rtdb');return fetch(local,opts);};
const recorded={...manual,tournament:{...manual.tournament,format:'volleyball',rows:[{...manual.tournament.rows[0],group:2,own:true},{...manual.tournament.rows[0],group:2,place:2,name:'Team B'}],games:[{round:0,group:2,a:'Team A',b:'Team B',date:'',time:'',venue:'',status:'finished',score:'3:1'}]}};
await call('PUT',media,recorded,owner.idToken,200);
assert.deepEqual((await fetchPublicMedia(mediaUrl,mediaAdapter)).tournament.games,recorded.tournament.games);
await call('PUT',media,recorded,other.idToken,401);
const [recordedGame]=recorded.tournament.games;
for(const game of [{...recordedGame,group:0},{...recordedGame,score:'2:1'},{...recordedGame,b:'Team A'},{...recordedGame,date:'2026-12-12'},{...recordedGame,round:1}]){
 await call('PUT',media,{...recorded,tournament:{...recorded.tournament,games:[game]}},owner.idToken,401);
}
await call('PUT',media,publicData,owner.idToken,200);
const mediaBefore=await readMediaVersion(mediaUrl,mediaAdapter,owner.idToken);assert.equal(mediaBefore.exists,true);
const mediaNext=await writePublicMedia(mediaUrl,{...publicData,news:[{...news,title:'Verified update'}]},owner.idToken,mediaBefore.etag,mediaAdapter);
assert.equal(mediaNext.value.news[0].title,'Verified update');
const manualNext=await writePublicMedia(mediaUrl,{schema:1,news:[],tournament:{...manual.tournament,rows:[{...manual.tournament.rows[0],group:1,own:true}]}},owner.idToken,mediaNext.etag,mediaAdapter);assert.equal(manualNext.value.tournament.rows[0].own,true);assert.deepEqual(manualNext.value.tournament.games,[]);assert.deepEqual(manualNext.value.news,[]);await writePublicMedia(mediaUrl,{...publicData,news:[{...news,title:'Verified update'}]},owner.idToken,manualNext.etag,mediaAdapter);
await assert.rejects(removePublicMedia(mediaUrl,owner.idToken,mediaBefore.etag,mediaAdapter),e=>e.status===412);
const staff='publicCoachingStaff/'+owner.localId+'/team';
const coach={publicId:'coach_12345678-1234-1234-1234-123456789abc',name:'Synthetic coach',role:'Synthetic staff',publishedOn:'2026-12-01',consentConfirmed:true};
const staffProjection={schema:1,coaches:[coach]};
const staffVersion=await call('GET',staff,undefined,null,200,{}, {'X-Firebase-ETag':'true'});
await call('PUT',staff,staffProjection,null,401);
await call('PUT',staff,staffProjection,other.idToken,401);
for(const value of [
 {schema:1,coaches:[{...coach,consentConfirmed:false}]},
 {schema:1,coaches:[{...coach,name:'Synthetic\nSmith'}]},
 {schema:1,coaches:[{...coach,internalContact:'forbidden'}]},
 {schema:1,coaches:Array.from({length:9},()=>coach)},
])await call('PUT',staff,value,owner.idToken,401);
await call('PUT',staff,staffProjection,owner.idToken,200,{}, {'If-Match':staffVersion.etag});
assert.deepEqual((await call('GET',staff,undefined,null,200)).data,staffProjection);
assert.ok(!(await call('GET',media,undefined,null,200)).data.news.some(row=>row.publicId===coach.publicId));
const consentPhoto={consentConfirmed:true,webp:sampleCoachPhoto};
const withPhoto={schema:1,coaches:[{...coach,photo:consentPhoto}]};
for(const photo of [
 {...consentPhoto,consentConfirmed:false}, {...consentPhoto,url:'https://example.invalid/original.png'},
 {...consentPhoto,webp:'https://example.invalid/original.png'}, {...consentPhoto,webp:'UklGR'+'A'.repeat(32768)},
])await call('PUT',staff,{schema:1,coaches:[{...coach,photo}]},owner.idToken,401);
const priorPhoto=await call('GET',staff,undefined,null,200,{}, {'X-Firebase-ETag':'true'});
await call('PUT',staff,withPhoto,owner.idToken,200,{}, {'If-Match':priorPhoto.etag});
assert.deepEqual((await call('GET',staff,undefined,null,200)).data,withPhoto);
const publishedPhoto=await call('GET',staff,undefined,null,200,{}, {'X-Firebase-ETag':'true'});
await call('PUT',staff,staffProjection,owner.idToken,200,{}, {'If-Match':publishedPhoto.etag});
assert.deepEqual((await call('GET',staff,undefined,null,200)).data,staffProjection);
await call('PUT',staff,withPhoto,owner.idToken,412,{}, {'If-Match':publishedPhoto.etag});
await call('PUT',staff,{schema:1},owner.idToken,412,{}, {'If-Match':staffVersion.etag});
const nextStaff=await call('GET',staff,undefined,null,200,{}, {'X-Firebase-ETag':'true'});
await call('PUT',staff,{schema:1},owner.idToken,200,{}, {'If-Match':nextStaff.etag});
assert.deepEqual((await call('GET',staff,undefined,null,200)).data,{schema:1});
await call('PUT',staff,staffProjection,owner.idToken,200);
await call('PATCH','',{[page]:null,[staff]:staffProjection},owner.idToken,401);
await call('PATCH','',{[page]:null,[media]:publicData},owner.idToken,401);
await call('DELETE',page,undefined,owner.idToken,200);await call('GET',media,undefined,null,401);
await call('GET',staff,undefined,null,401);await call('PUT',staff,staffProjection,owner.idToken,401);
await call('DELETE',staff,undefined,owner.idToken,200);
await call('GET',media,undefined,other.idToken,401);await call('DELETE',media,undefined,other.idToken,401);
await call('PUT',media,publicData,owner.idToken,401);
const hidden=await readMediaVersion(mediaUrl,mediaAdapter,owner.idToken);assert.equal(hidden.exists,true);assert.equal(hidden.value.news[0].title,'Verified update');
const purged=await removePublicMedia(mediaUrl,owner.idToken,hidden.etag,mediaAdapter);assert.equal(purged.exists,false);
await call('PUT',page,{schema:1,team:'Synthetic',updatedAt:1},owner.idToken,200);
assert.deepEqual(await fetchPublicMedia(mediaUrl,mediaAdapter),{schema:1,news:[]});
await call('DELETE',page,undefined,owner.idToken,200);
console.log('PASS: media publication under default Firebase rules');
