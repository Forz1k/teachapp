import {CATALOG, LEVELS} from './catalog.js'
import {overlay} from './classic.js'
const C=x=>Math.min(1,Math.max(0,x)),S=x=>C(x)**2*(3-2*C(x))
const wine='#7f102f',gold='#ffd48b',paper='#fff6ed'
export const idOf=e=>e.type==='streak'?'streak'+(e.streak||3):e.type
export function captions(c,{event:e,extras=[],people=new Map(),mode,time:t,logo},A){
 let k=e.type,n=e.streak||3,d=CATALOG[k],compact=mode==='Broadcast'||mode==='Lite',run=k==='streak'
 let title=run?LEVELS[n]:d.title,emblem=logo||A.owl
 let score=e.score?.join(' : ')||'',sets=e.sets?.join(' : ')||''
 const info=p=>people.get(p.profile||'#'+p.number)||{number:p.number,name:'Игрок №'+p.number}
 const names=ps=>ps.map(p=>info(p).name).join('  /  ')
 const chips=extras.map(o=>o.type==='assist'?'+1 АССИСТ    '+names(o.players):o.type==='streak'?LEVELS[o.streak]+'   ×'+o.streak:CATALOG[o.type].title+'   '+names(o.players)).join('     /     ')
 let detail=d.metric==='point'?'+1 ОЧКО':d.metric==='assist'?'+1 АССИСТ':run?n+(n===3?' ОЧКА ПОДРЯД':' ОЧКОВ ПОДРЯД'):k==='save'?'ЗАЩИТА':k==='matchWin'?sets:k==='owlMode'?'БОЛЕЙ ЗА СВОИХ':k==='mvp'?e.stats?.[0]!=null?e.stats[0]+' ОЧК.':'':score
 function grad(y,Y,...colors){let g=c.createLinearGradient(0,y,0,Y);colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g}
 function text(s,x,y,size,w,col=paper,align='left',font='Volley',slant=0){
 c.save();c.translate(x,y);c.transform(1,0,-slant,1,0,0);c.font='bold '+size+'px '+font+', Arial';c.fillStyle=col;c.textAlign=align;c.fillText(s,0,0,w);c.restore()}
 function head(s,x,y,h,w,align='left',warm=false){
 for(let j=6;j>=0;j-=2)text(s,x-.4*j,y+j,h,w,j?j===6?'#5c2331':'#241c25':warm?grad(-h,0,'#eaa950','#fff4d2','#ffda7c'):grad(-h,0,'#dddde3','#ffffff','#eeeaf2'),align,'Oswald',.107)}
 function plate(x,y,w,h){
 c.save();c.translate(x,y);c.transform(1,0,-.074,1,0,0)
 c.beginPath();c.roundRect(0,0,w,h,22);c.fillStyle=grad(0,h,'#501025','#200d1b','#0a0a13');c.fill();c.strokeStyle='#e2bfc382';c.lineWidth=2;c.stroke()
 c.fillStyle='#cb2c4c';c.fillRect(25,1,w*.26,5);c.restore()}
 function logoAt(x,y,w){if(!emblem)return;const s=w/Math.max(emblem.width,emblem.height);c.drawImage(emblem,x-emblem.width*s/2,y-emblem.height*s/2,emblem.width*s,emblem.height*s)}
 function portrait(p,x,top,bottom,width){
 const r=info(p),pic=r.photo||A.kit,w=r.photo?width:Math.min(width*.7,(bottom-top)*.87)
 const h=w*pic.height/pic.width,y=r.photo?top+(p.number===6?-34:0):bottom-h-2
 c.save();c.beginPath();c.moveTo(0,0);c.lineTo(1920,0);c.lineTo(1920,bottom-20);c.lineTo(0,bottom+20);c.clip();c.drawImage(pic,x-w*.5,y,w,h)
 if(!r.photo)text(r.number,x,y+h*.63,h*.22,w*.47,'#fff','center','Oswald');c.restore()}
 function subline(){
 if(!chips)return
 plate(346,906,1228,89);text(chips,954,965,39,1139,paper,'center')}
 if(compact){
 const lite=mode==='Lite',y=(lite?425:833)+133*(1-S(t/.22)),x=lite?390:75
 if(lite){c.fillStyle=grad(0,1080,'#13131a','#290d1c','#090910');c.fillRect(0,0,1920,1080)}
 plate(x,y,1150,177);logoAt(x+91,y+88,133)
 text(title,x+185,y+65,55,651,'#fff','left','Oswald',.09);text(detail,x+1100,y+66,39,281,gold,'right','Oswald')
 text(names(e.players)||e.team,x+185,y+(chips?115:132),40,915)
 if(chips)text(chips,x+184,y+154,31,907,'#f9d5d9');return}
 if(['ace','attack','block'].includes(k)||run&&n===3){
 const i=run?3:['ace','attack','block'].indexOf(k),p=e.players[0],r=p&&info(p)
 overlay(c,{kit:A.kit,[p?.number]:r?.photo},i,t,{number:p?.number,person:r,team:e.team,streak:n})
 if(t>2.32)subline()
 return}
 c.save()
 if(d.kind==='individual'){
 let duo=['assist','doubleBlock'].includes(k),enter=S((t-(k==='doubleBlock'?1.5:k==='tip'?2.08:1.98))/.52)
 if(!enter){c.restore();return}
 c.globalAlpha=enter;c.translate(960,540);c.rotate(-.021);c.translate(-960,-540+48*(1-enter))
 if(duo){
 e.players.forEach((p,j)=>{
 let x=126+j*911,r=info(p)
 portrait(p,x+164,252,775,397)
 text(k==='assist'?(j?'ЗАВЕРШЕНИЕ':'ПЕРЕДАЧА'):'БЛОК   /   0'+(j+1),x+360,395,32,331,'#f6c6d1')
 let words=r.name.split(' ');text(words[0],x+360,502,60,359);text(words.slice(1).join(' '),x+360,576,54,373)
 text('№'+p.number,x+360,681,54,272,gold,'left','Oswald')
 })
 head(title,960,213,122,1346,'center');logoAt(960,529,158)
 text(detail,960,870,54,690,paper,'center','Oswald')
 }else{
 const p=e.players[0],r=info(p);portrait(p,443,153,789,614)
 text(e.team.toUpperCase(),780,376,35,670,'#e5c7d1');logoAt(1644,377,116)
 head(title,764,526,137,837)
 text(r.name,774,624,60,899)
 text('№'+p.number+(r.role?'   /   '+r.role:''),776,712,35,530,'#ecc6d0')
 text(detail,1640,713,49,287,paper,'right','Oswald')
 }
 c.restore();subline();return
 }
 const start=k==='matchWin'?1.87:k==='owlMode'?2.2:run&&n===10?1.54:k==='comeback'?.05:.62
 const anim=S((t-start)/.57);c.globalAlpha=anim;c.translate(0,54*(1-anim))
 if(run){
 const x=n===10?960:n===7?533:1279,y=n===10?833:573
 head(title,x,y,n===10?127:137,n===10?1140:803,'center',n===10)
 text(detail,x,y+(n===10?85:106),n===10?47:54,710,gold,'center')
 }else if(k==='setPoint'){
 head(title,960,325,102,800,'center')
 for(let j=0;j<2;j++)text(e.score?.[j]??'–',611+j*640,683,287,389,'#fff','center','Oswald')
 text(e.team.toUpperCase(),960,886,48,1200,paper,'center')
 }else if(k==='matchPoint'){
 text(e.team.toUpperCase(),1294,326,46,810,paper,'center');head(title,1291,507,166,871,'center',true)
 text(score,1300,783,184,758,'#fff','center','Oswald')
 }else if(k==='setWin'){
 head(title,1123,505,121,814,'center')
 text(score,1126,686,149,710,gold,'center','Oswald')
 }else if(k==='matchWin'){
 text(e.team.toUpperCase(),1300,303,46,890,paper,'center')
 head(title,1295,513,198,879,'center',true)
 text(sets,1294,721,172,799,'white','center','Oswald')
 text(e.setScores.map(a=>a.join(':')).join('    /    '),1290,845,48,865,paper,'center')
 }else if(k==='owlMode'){
 head('БОЛЕЙ ЗА СВОИХ',960,929,127,1325,'center')
 }else if(k==='comeback'){
 const history=e.progress||[],count=history.length,shown=count?Math.floor((count-1)*S((t-.3)/1.9)):0
 if(count>1){
 const gaps=history.map(a=>a[0]-a[1]),min=Math.min(...gaps),max=Math.max(...gaps)
 const y=g=>720-202*(g-min)/Math.max(1,max-min),x=j=>661+j*1026/(count-1)
 c.fillStyle='#d5ccce51';c.fillRect(640,y(0),1078,2)
 for(let j=1;j<=shown;j++){c.beginPath();c.moveTo(x(j-1),y(gaps[j-1]));c.lineTo(x(j),y(gaps[j]));c.strokeStyle=gaps[j]>0?'#ff3e68':'#b4cde8';c.lineWidth=10;c.stroke()}
 c.beginPath();c.arc(x(shown),y(gaps[shown]),14,0,6.284);c.fillStyle=paper;c.fill()
 }
 text(history[shown]?.join(' : ')||score,1168,426,202,909,paper,'center','Oswald')
 if(t>2.17)head(title,1168,934,112,1073,'center')
 }
 c.restore();if(anim>.6)subline()
}
