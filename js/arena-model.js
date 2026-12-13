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
   players.push({side,zone:i+1,number,unique,p:p.map((v,k)=>mix(start[k],v,t))});
  });
 }
 return players;
}
export function camera(yaw,pitch,zoom,aspect){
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
 const scale=.94*zoom/bound;
 return p=>{const [x,y,d]=project(p);return [x*scale/aspect,y*scale,(1-34/d)*1.3];};
}
export function qualityAfter(level,averageMs){
 return averageMs>38?Math.max(0,level-1):level;
}
