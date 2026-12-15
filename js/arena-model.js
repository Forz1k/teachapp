import {courtDisplayZones} from './match-protocol.js';

export const clamp=(n,min=0,max=1)=>Math.max(min,Math.min(max,n));
export const mix=(a,b,t)=>a+(b-a)*t;
const sides=['ours','theirs'];
// Metres. X across the net, Y up, Z towards the main camera.
export function zonePoint(left,side,zone){
 if(!sides.includes(left)||!sides.includes(side))return null;
 const half=side===left?0:1,i=courtDisplayZones(half).indexOf(zone);
 return i<0?null:[(half?[1.5,6]:[-6,-1.5])[i%2],0,3*(Math.floor(i/2)-1)];
}
export function flight(m,net=2.24){
 if(!m?.from||!m.to||m.from.side===m.to.side)return null;
 if(!['ace','kill','tip','receiveError','block'].includes(m.kind))return null;
 const point=p=>zonePoint(m.history.left,p.side,p.zone);
 const a=point(m.from),b=point(m.to);
 if(!a||!b)return null;
 const serve=['ace','receiveError'].includes(m.kind);
 a[0]=Math.sign(a[0])*(serve?9.5:Math.abs(a[0])===6?3.4:1);
 a[1]=net+(serve? .1:.48);
 // v1 destinations may be rotation slots. Do not invent a floor impact or rebound.
 b[1]=m.kind==='receiveError'?1:.45;
 if(m.kind==='block'){b[0]=Math.sign(b[0])*.18;b[1]=net+.34;}
 const cross=a[0]/(a[0]-b[0]);
 const clearance=net+.16-mix(a[1],b[1],cross);
 const duration=Math.max(Math.hypot(a[0]-b[0],a[2]-b[2])/(serve?16:m.kind==='tip'?7:20),
  Math.sqrt(Math.max(0,clearance)/(4.905*cross*(1-cross))),m.kind==='tip'? .73:.32);
 return {cross,duration,at(t){
  t=clamp(t);
  return [mix(a[0],b[0],t),mix(a[1],b[1],t)+4.905*duration*duration*t*(1-t),mix(a[2],b[2],t)];
 }};
}
export function positions(view,prior,progress=1){
 const players=[];
 for(const side of sides){
  const line=view[side]??[],old=prior?.left===view.left?prior[side]:null;
  line.forEach((number,i)=>{
   const p=zonePoint(view.left,side,i+1);
   if(!p)return;
   const unique=number>=0&&line.indexOf(number)===line.lastIndexOf(number);
   const j=unique&&old&&old.indexOf(number)===old.lastIndexOf(number)?old.indexOf(number):-1;
   const start=j>=0?zonePoint(view.left,side,j+1):p;
   const t=progress*progress*(3-2*progress);
   players.push({side,zone:i+1,number,unique,travel:Math.hypot(start[0]-p[0],start[2]-p[2]),p:p.map((v,k)=>mix(start[k],v,t))});
  });
 }
 return players;
}
export function camera(yaw,pitch,zoom,aspect,focus=null){
 const c=Math.cos(yaw),s=Math.sin(yaw),h=Math.cos(pitch),v=Math.sin(pitch);
 const project=([x,y,z])=>{
  const across=x*s+z*c,depth=34-across*h-(y-1)*v;
  return [(x*c-z*s)/depth,((y-1)*h-across*v)/depth,depth];
 };
 let bound=0;
 for(const x of [-10,10])for(const y of [0,3.2])for(const z of [-5.4,5.4]){
  const [u,w]=project([x,y,z]);
  bound=Math.max(bound,Math.abs(u)/aspect,Math.abs(w));
 }
 const scale=.94*zoom/bound,scaleX=scale/aspect;
 const aim=focus?.point?project(focus.point):[0,0];
 const weight=clamp(focus?.weight??0);
 const fx=clamp(aim[0]*scaleX,-.72,.72)*weight,fy=clamp(aim[1]*scale,-.3,.3)*weight;
 const result=p=>{const [x,y,d]=project(p);return [x*scaleX-fx,y*scale-fy,(1-34/d)*1.3];};
 // GPU projection and HTML label placement use exactly the same camera.
 result.basis=[c,s,h,v];result.lens=[scaleX,scale,fx,fy];
 return result;
}
const cameraProfiles={
 ace:{label:'Подача · камера за игроком',yaw:.46,pitch:.16,zoom:.28,weight:.47,setup:.27},
 kill:{label:'Атака · камера у сетки',yaw:-.34,pitch:.29,zoom:.35,weight:.53,setup:.30},
 tip:{label:'Скидка · высокая камера',yaw:-.18,pitch:-.20,zoom:.21,weight:.45,setup:.32},
 block:{label:'Блок · камера вдоль сетки',yaw:.52,pitch:.21,zoom:.37,weight:.52,setup:.64},
};
export function replayCamera(view,base,m,t){
 const point=m?.author&&zonePoint(view.left,m.author.side,m.author.zone);
 const style=cameraProfiles[m?.kind];
 if(!point||!style)return {angles:base,focus:null,label:null};
 const home=Math.sign(point[0]),route=flight(m);
 const strength=ease(0,style.setup,t)*(1-ease(.78,1,t));
 const follow=m.kind==='block'?0:route?ease(release,arrival,t):0;
 const landing=route?.at(follow);
 const focus=[point[0],m.kind==='ace'?1.25:1.75,point[2]];
 if(m.kind==='ace')focus[0]=home*8.15;
 if(m.kind==='block')focus[0]=home*.3;
 if(landing)for(let k=0;k<3;k++)focus[k]=mix(focus[k],landing[k],follow*.7);
 return {
  angles:[base[0]+home*style.yaw*strength,clamp(base[1]-style.pitch*strength,.17,1.42),base[2]+style.zoom*strength],
  focus:strength?{point:focus,weight:style.weight*strength}:null,
  label:style.label,
 };
}
export function qualityAfter(level,averageMs){
 return averageMs>38?Math.max(0,level-1):level;
}

function ease(a,b,t){
 const x=clamp((t-a)/(b-a));
 return x*x*(3-2*x);
}

// Model time, not match time. Keep contact and pose on the same clock when seeking.
export const release=.36,arrival=.76;
/** Two-bone leg rig with planted foot target. Neutralized at small fidelity
 * levels by the renderer; the math never depends on screen or camera. */
export function volleyLeg(hip,ankle,dir,upper=.435,lower=.445){
 const ax=ankle[0]-hip[0],ay=ankle[1]-hip[1],az=ankle[2]-hip[2];
 const distance=Math.hypot(ax,ay,az);
 if(distance<.001)return {knee:[hip[0]+dir*upper,hip[1],hip[2]],ankle:[...ankle]};
 const length=clamp(distance,.045,upper+lower-.002),u=[ax/distance,ay/distance,az/distance];
 const along=(upper*upper-lower*lower+length*length)/(2*length);
 const out=Math.sqrt(Math.max(0,upper*upper-along*along));
 const facing=u[0]*dir,v=[dir-u[0]*facing,-u[1]*facing,-u[2]*facing];
 const side=Math.hypot(...v)||1;
 return {knee:hip.map((n,i)=>n+u[i]*along+v[i]*out/side),
  ankle:length===distance?[...ankle]:hip.map((n,i)=>n+u[i]*length)};
}
export function motionPose(player,m,t,route,progress=1){
 const {side,zone,p}=player,dir=-Math.sign(p[0]);
 const active=m?.author?.side===side&&m.author.zone===zone;
 const kind=active?m.kind:null;
 const block=kind==='block',dig=kind==='receiveError'||kind==='defenseError';
 const attack=kind==='kill'||kind==='tip'||kind==='attackError';
 const service=kind==='ace'||kind==='serveError';
 const jumping=attack||block;
 const hit=block||dig?arrival:release;
 const phase=t-hit;
 const target=route&&(block||dig?route.at(1):route.at(0));
 const move=target&&(jumping||service||dig)?ease(-.35,-.12,phase)*(1-ease(.13,block||dig? .24:.36,phase)):0;
 const x=move?mix(p[0],target[0]-dir*(block? .21:dig? .59:.34),move):p[0];
 const z=move?mix(p[2],target[2],move):p[2];
 const lift=jumping?Math.max(0,1-(phase/.125)**2):0;
 const load=jumping?ease(-.22,-.145,phase)*(1-ease(-.145,-.12,phase))+
  ease(.11,.145,phase)*(1-ease(.145,.235,phase)):0;
 const reach=(jumping||service||dig)?ease(-.095,0,phase)*(1-ease(.02,.135,phase)):0;
 const wind=(attack||service)?ease(-.205,-.105,phase)*(1-ease(-.09,-.01,phase)):0;
 const walking=player.travel>0&&progress<1;
 const run=target&&(jumping||service)?ease(-.39,-.13,phase):0;
 const stride=walking?Math.sin(progress*Math.PI*4)*Math.sin(progress*Math.PI):
  Math.sin(run*Math.PI*4)*Math.sin(run*Math.PI);
 const stepHeight=(walking?.12:jumping?.15:.07)*Math.abs(stride);
 const jump=lift*(block? .55:.66);
 const bend=load*.19+(dig?reach*.22:0)+Math.abs(stride)*.04;
 const lean=.115+bend*.55-.105*reach*(dig?0:1)-wind*.13;
 return {active,dir,x,z,jump,bend,lean,wind,reach,stride,stepHeight,block,dig,service,tip:kind==='tip'};
}
