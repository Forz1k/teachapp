import {camera,clamp,flight,mix,positions,zonePoint,motionPose,release,arrival} from './arena-model.js';
const kits={ours:[.84,.12,.33],theirs:[.12,.47,.86]};
const white=[1,.97,.94],gold=[1,.79,.24],dark=[.09,.075,.15],skin=[.88,.62,.47];
const shade=(color,k)=>color.map(v=>v*k);
const offset=([x,y,z],a,b,c)=>[x+a,y+b,z+c];
const unit=([a,b,c])=>{const n=Math.hypot(a,b,c)||1;return [a/n,b/n,c/n];};
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];

// One dynamic triangle batch. CPU projection is shared by meshes and labels.
export function renderer(canvas){
 const gl=canvas.getContext('webgl',{alpha:true,antialias:true});
 if(!gl)throw Error('WebGL unavailable');
 const program=gl.createProgram();
 function shader(type,src){
  const s=gl.createShader(type);
  gl.shaderSource(s,src);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
  gl.attachShader(program,s);gl.deleteShader(s);
 }
 shader(gl.VERTEX_SHADER,'attribute vec3 pos,rgb; varying lowp vec3 color; void main(){gl_Position=vec4(pos,1.);color=rgb;}');
 shader(gl.FRAGMENT_SHADER,'varying lowp vec3 color; void main(){gl_FragColor=vec4(color,1.);}');
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Arena shaders');
 gl.useProgram(program);
 const buffer=gl.createBuffer();
 gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
 for(const [i,key] of ['pos','rgb'].entries()){
  const a=gl.getAttribLocation(program,key);
  gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,3,gl.FLOAT,false,24,i*12);
 }
 gl.enable(gl.DEPTH_TEST);
 let data=new Float32Array(196608),count=0,project,level;
 function vertex(p,color){
  if(count+6>data.length){const next=new Float32Array(data.length*2);next.set(data);data=next;}
  data.set(project(p),count);data.set(color,count+3);count+=6;
 }
 function quad(a,b,c,d,k){
  vertex(a,k);vertex(b,k);vertex(c,k);vertex(a,k);vertex(c,k);vertex(d,k);
 }
 function floor(x,z,w,d,y,k){
  const l=x-w/2,r=x+w/2,t=z-d/2,b=z+d/2;
  quad([l,y,t],[r,y,t],[r,y,b],[l,y,b],k);
 }
 function rod(a,b,r,k,end=r,n=4+level*2){
  const axis=unit(b.map((v,i)=>v-a[i]));
  const u=unit(cross(axis,Math.abs(axis[1])>.95?[1,0,0]:[0,1,0])),v=cross(axis,u);
  let prevA,prevB;
  for(let i=0;i<=n;i++){
   const angle=i*2*Math.PI/n;
   const normal=u.map((x,j)=>x*Math.cos(angle)+v[j]*Math.sin(angle));
   const pa=a.map((x,j)=>x+r*normal[j]),pb=b.map((x,j)=>x+end*normal[j]);
   if(i){
    quad(prevA,prevB,pb,pa,shade(k,.8+.22*normal[1]+.12*normal[2]-.1*normal[0]));
    vertex(prevA,k);vertex(pa,k);vertex(a,k);
    vertex(prevB,k);vertex(pb,k);vertex(b,k);
   }
   prevA=pa;prevB=pb;
  }
 }
 // Rings in local horizontal planes give the jersey, head and ball rounded profiles.
 function profile(rings,color,n=6+level*2){
  let previous;
  for(const [x,y,z,rx,rz] of rings){
   const ring=[];
   for(let i=0;i<n;i++){
    const a=2*Math.PI*i/n;
    ring.push([x+rx*Math.cos(a),y,z+rz*Math.sin(a)]);
   }
   if(previous)for(let i=0;i<n;i++){
    const j=(i+1)%n;
    quad(previous[i],previous[j],ring[j],ring[i],shade(color,.86+.18*Math.sin(2*Math.PI*(i+.5)/n)));
   }
   previous=ring;
  }
 }
 function ball([x,y,z],r,k){
  profile([-1,-.55,.25,.8,1].map(f=>{
   const radius=r*Math.sqrt(1-f*f);
   return [x,y+r*f,z,radius,radius];
  }),k);
 }
 function ring([x,y,z],r,width,k){
  let a,b;
  for(let i=0;i<=28;i++){
   const angle=i*Math.PI/14,c=Math.cos(angle),s=Math.sin(angle);
   const p=[x+r*c,y,z+r*s],q=[x+(r+width)*c,y,z+(r+width)*s];
   if(i)quad(a,b,q,p,k);
   a=p;b=q;
  }
 }
 function court(net){
  floor(0,0,24,15,-.04,[.11,.29,.34]);
  const planks=level?36:1;
  for(let i=0;i<planks;i++)floor(0,-4.5+(i+.5)*9/planks,18,9/planks,0,shade([.79,.45,.31],.95+.045*Math.sin(i*12)));
  for(const x of [-8.97,-3,0,3,8.97])floor(x,0,.066,9,.012,white);
  for(const z of [-4.47,4.47]){
   floor(0,z,18,.065,.012,white);
   for(const x of [-9.36,9.36])floor(x,z,.2,.06,.012,white);
  }
  for(const sign of [-1,1]){
   const z=5.1*sign;
   rod([0,0,z],[0,net+.25,z],.085,white);
   rod([0,0,z],[0,1.95,z],.145,[.24,.19,.33]);
   for(let i=0;i<8;i++)rod([0,net+i*.1,sign*4.5],[0,net+(i+1)*.1,sign*4.5],.024,i%2?white:kits.ours,.024,3);
  }
  for(let i=0;i<=5;i++){
   const y=net-i*.2;
   quad([0,y,-5.1],[0,y,5.1],[0,y-(i? .016:.068),5.1],[0,y-(i? .016:.068),-5.1],i?dark:white);
  }
  for(let i=-22;i<=22;i++){
   const z=i*.2;
   quad([0,net,z],[0,net-1,z],[0,net-1,z+.016],[0,net,z+.016],dark);
  }
 }
 function athlete(player,pose,server){
  const {side}=player,kit=kits[side];
  const {active,dir,x,z,jump,bend,lean,wind,reach,stride,block,dig,service,tip}=pose;
  const at=(a,b,c)=>[x+a*dir,b+jump,z+c];
  const hip=.89-bend,chest=hip+.52,head=chest+.225;
  const hair=side==='ours'?[.18,.075,.075]:[.16,.11,.09];
  const shadow=.38-jump*.08;
  rod([x,.03,z],[x,.034,z],shadow,[.51,.29,.21],shadow,12);
  if(active||server)ring([x,.042,z],.42,.065,gold);
  const band=(height,depth,width,forward=0)=>[...at(forward,height,0),depth,width];
  profile([band(hip-.12,.13,.19),band(hip+.04,.145,.2)],dark);
  profile([band(hip,.15,.205),band(hip+.14,.12,.17,lean*.25),band(chest-.09,.147,.23,lean),
   band(chest,.119,.205,lean),band(chest+.055,.087,.09,lean)],kit);
  profile([band(hip+.035,.149,.206),band(hip+.072,.144,.2,lean*.1)],white);
  rod(at(lean,chest,0),at(lean+.04,chest+.145,0),.078,skin);
  profile([band(head-.145,.064,.07,lean+.08),band(head-.04,.133,.121,lean+.06),
   band(head+.09,.123,.119,lean+.04)],skin);
  profile([band(head-.088,.073,.102,lean-.032),band(head+.044,.144,.142,lean+.026),
   band(head+.125,.112,.118,lean+.025),band(head+.16,0,0,lean+.025)],hair);
  if(level){
   const tie=at(lean-.11,head+.06,0);
   rod(tie,at(lean-.255,head-.11+jump*.18,0),.06,hair,.036,5);
   ball(tie,.055,kit);
  }
  for(const sign of [-1,1]){
   const step=sign*stride,shoe=at(-.04+sign*.095+step*.29,.09+Math.max(0,step)*.19,sign*.205);
   const knee=at(.135+bend*.66+step*.16,.49-bend*.38,sign*.17);
   const thigh=at(.04,hip-.104,sign*.116);
   rod(at(0,hip,sign*.1),thigh,.106,dark,.097);
   rod(thigh,knee,.093,skin,.074);
   rod(knee,shoe,.077,white,.05);
   rod(offset(knee,0,-.074,0),offset(knee,0,.055,0),.086,dark);
   rod(shoe,offset(shoe,.191*dir,-.012,0),.078,white,.061);
   if(level)rod(offset(shoe,0,-.055,0),offset(shoe,.191*dir,-.059,0),.037,kit);
   const lift=block||sign===1?reach:0;
   const pull=sign===1?wind:0;
   const digReach=dig?reach:0;
   const shoulder=at(lean,chest-.033,sign*.201);
   const elbow=at(lean+.106-.32*pull-.11*step,chest-.295+(dig?0:.575*lift)+.23*pull,sign*(.259+.08*pull));
   const hand=at(lean+.37+.16*digReach-.14*step-.53*pull-(dig?0:.13*lift),
    chest-.397+pull*.76+(dig? .16*reach:lift*(service?1.16:tip?1:1.04)),sign*(.204-.16*digReach));
   const sleeve=shoulder.map((v,i)=>mix(v,elbow[i],.53));
   rod(shoulder,sleeve,.086,kit,.078);
   rod(sleeve,elbow,.067,skin,.057);
   rod(elbow,hand,.058,skin,.039);
   rod(hand,offset(hand,.045*dir,lift&&!dig? .071*lift:-.04,0),.051,skin,.039);
  }
  return at(lean,Math.max(head+.32,active?chest+.86:0),0);
 }
 // Keep stationary geometry at the front of the GPU buffer. Rebuild only on
 // a camera/roster change or while the formation itself is in motion.
 let cachedKey=null,staticCount=0,capacity=0;
 const cachedLabels=[];
 function draw({view,prior,progress,m,t,net,angles,quality,serve,width,height,dpr}){
  const w=Math.round(width*dpr),h=Math.round(height*dpr);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  gl.viewport(0,0,w,h);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  level=quality;
  project=camera(...angles,width/height);
  const route=flight(m,net),u=clamp((t-release)/(arrival-release));
  const players=positions(view,prior,progress);
  const key=progress<1?null:JSON.stringify([view,m?.author,m?null:serve,angles,net,quality,width,height]);
  const rebuild=key===null||key!==cachedKey;
  function figure(player){
   const pose=motionPose(player,m,t,route,progress);
   const head=athlete(player,pose,!m&&serve===player.side&&player.zone===1);
   const [x,y]=project(head);
   return {...player,x:(1+x)*width/2,y:(1-y)*height/2,active:pose.active};
  }
  const moving=players.findIndex(p=>p.side===m?.author?.side&&p.zone===m.author.zone);
  if(rebuild){
   count=0;court(net);
   cachedLabels.length=players.length;
   players.forEach((p,i)=>{if(i!==moving)cachedLabels[i]=figure(p);});
   staticCount=count;cachedKey=key;
  }
  count=staticCount;
  const labels=cachedLabels.slice();
  if(moving>=0)labels[moving]=figure(players[moving]);
  if(route){
   if(t>arrival-.07){
    const [x,,z]=zonePoint(view.left,m.to.side,m.to.zone);
    const strength=clamp((t-arrival+.07)/.09)*(1-clamp((t-.9)/.1));
    floor(x,z,Math.abs(x)>3?5.84:2.84,2.83,.022,[.78+.22*strength,.44+.29*strength,.3-.12*strength]);
   }
   const k=m.kind==='ace'?gold:m.kind==='block'?white:[.45,1,.95];
   if(u){
    for(let i=1;i<=28;i++){
     const a=route.at(u*(i-1)/28),b=route.at(u*i/28);
     rod(a,b,.012+i*.0016,shade(k,.43+i*.022),.013+i*.0016,3);
    }
    if(u>=route.cross)ball(route.at(route.cross),.073,white);
    ball(route.at(0),.08,k);
   }
   if(t>=release){
    const p=route.at(u);
    ball(p,.185,gold);
    rod(offset(p,0,-.026,0),offset(p,0,.026,0),.187,white,.187,10);
    if(t>=arrival&&t<.96){
     const f=(t-arrival)/.2;
     ring([p[0],.04,p[2]],.2+f*.79,.085*(1-f),white);
    }
   }
  }
  const resize=capacity<data.byteLength;
  if(resize){capacity=data.byteLength;gl.bufferData(gl.ARRAY_BUFFER,capacity,gl.DYNAMIC_DRAW);}
  const start=rebuild||resize?0:staticCount;
  if(count>start)gl.bufferSubData(gl.ARRAY_BUFFER,start*4,data.subarray(start,count));
  gl.drawArrays(gl.TRIANGLES,0,count/6);
  return labels;
 }
 return {draw,dispose(){
  gl.deleteBuffer(buffer);gl.deleteProgram(program);
  // Release the backing GPU allocation, not just its individual buffers.
  if(!gl.isContextLost())gl.getExtension('WEBGL_lose_context')?.loseContext();
 }};

}
