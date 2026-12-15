import {camera,clamp,flight,mix,positions,zonePoint,motionPose,release,arrival,volleyLeg} from './arena-model.js';
const kits={ours:[.84,.12,.33],theirs:[.12,.47,.86]};
const white=[1,.97,.94],gold=[1,.79,.24],dark=[.09,.075,.15],skin=[.88,.62,.47];
const shade=(color,k)=>color.map(v=>v*k);
const offset=([x,y,z],a,b,c)=>[x+a,y+b,z+c];
const unit=([a,b,c])=>{const n=Math.hypot(a,b,c)||1;return [a/n,b/n,c/n];};
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];

// One dynamic triangle batch. CPU projection is shared by meshes and labels.
export function renderer(canvas){
 const gl=canvas.getContext('webgl',{alpha:true,antialias:true,powerPreference:'low-power'});
 if(!gl)throw Error('WebGL unavailable');
 const program=gl.createProgram();
 function shader(type,src){
  const s=gl.createShader(type);
  gl.shaderSource(s,src);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
  gl.attachShader(program,s);gl.deleteShader(s);
 }
 shader(gl.VERTEX_SHADER,`
  attribute vec3 pos,rgb;
  uniform vec4 basis,lens;
  varying lowp vec3 color;
  void main(){
   float y=pos.y-1.;float across=pos.x*basis.y+pos.z*basis.x;
   float depth=34.-across*basis.z-y*basis.w;
   gl_Position=vec4((pos.x*basis.x-pos.z*basis.y)*lens.x-lens.z*depth,
    (y*basis.z-across*basis.w)*lens.y-lens.w*depth,(depth-34.)*1.3,depth);
   color=rgb;
  }`
 );
 shader(gl.FRAGMENT_SHADER,'varying lowp vec3 color; void main(){gl_FragColor=vec4(color,1.);}');
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Arena shaders');
 gl.useProgram(program);
 const cameraBasis=gl.getUniformLocation(program,'basis'),cameraLens=gl.getUniformLocation(program,'lens');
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
  data.set(p,count);data.set(color,count+3);count+=6;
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
 function arenaHall(){
  // Baked geometric light and tiers; no textures, particle loops or new requests.
  const rear=-9.2,wall=[.05,.1,.18],band=[.09,.18,.29];
  quad([-16,0,rear],[16,0,rear],[16,5.2,rear],[-16,5.2,rear],wall);
  quad([-16,3.1,rear+.01],[16,3.1,rear+.01],[16,3.54,rear+.01],[-16,3.54,rear+.01],band);
  for(const x of [-12,-6,0,6,12]){
   quad([x-.13,0,rear+.04],[x+.13,0,rear+.04],[x+.13,5.2,rear+.04],[x-.13,5.2,rear+.04],[.15,.22,.33]);
   const l=x-1.42,r=x+1.42,z=rear+.08,y=4.09;
   quad([l,y-.2,z],[r,y-.2,z],[r,y+.12,z],[l,y+.12,z],[.18,.32,.49]);
   quad([l+.25,y,z+.01],[r-.25,y,z+.01],[r-.25,y+.055,z+.01],[l+.25,y+.055,z+.01],[.81,.91,1]);
  }
  for(let tier=0;tier<(level?4:2);tier++){
   const y=.42+tier*.57,z=-6.9-tier*.55;
   floor(0,z,28,.58,y,shade(band,.84+tier*.07));
   quad([-14,y-.42,z+.29],[14,y-.42,z+.29],[14,y,z+.29],[-14,y,z+.29],shade(wall,1.1+tier*.15));
   if(level)for(let i=-16;i<=16;i++){
    const x=i*.8,tone=.15+((Math.abs(i*11+tier*5)%9)*.015);
    quad([x-.24,y+.025,z],[x+.24,y+.025,z],[x+.21,y+.34,z-.17],[x-.21,y+.34,z-.17],[tone*.48,tone*.83,tone*1.3]);
   }
  }
  for(const sign of [-1,1]){
   const x=sign*11.42;
   quad([x-1.23,.03,-5.65],[x+1.23,.03,-5.65],[x+1.12,.71,-5.67],[x-1.12,.71,-5.67],sign<0?[.29,.061,.16]:[.06,.22,.46]);
   quad([x-.8,.46,-5.61],[x+.8,.46,-5.61],[x+.8,.49,-5.61],[x-.8,.49,-5.61],[.64,.72,.84]);
  }
 }
 function court(net){
  arenaHall();
  floor(0,0,25.4,15,-.04,[.074,.243,.352]);
  const planks=[12,30,44][level];
  for(let i=0;i<planks;i++){
   const z=-4.5+(i+.5)*9/planks,tone=.93+.065*Math.sin(i*12);
   floor(0,z,18,9/planks,0,shade([.86,.52,.33],tone));
   if(level){
    const seam=((i*3.22)%13)-6.5;
    floor(seam,z,.015,8.9/planks,.003,[.54,.268,.141]);
    floor(0,z-3.98/planks,18,.012,.002,[.63,.336,.191]);
   }
  }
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
  const {active,dir,x,z,jump,bend,lean,wind,reach,stride,stepHeight,block,dig,service,tip}=pose;
  const at=(a,b,c)=>[x+a*dir,b+jump,z+c];
  const hip=.915-bend,chest=hip+.49,head=chest+.20;
  const hair=side==='ours'?[.18,.075,.075]:[.16,.11,.09];
  const shadow=.38-jump*.08;
  rod([x,.028,z],[x,.03,z],shadow*1.13,[.57,.32,.205],shadow*1.13,12);
  rod([x+.065,.033,z-.028],[x+.065,.035,z-.028],shadow*.82,[.44,.245,.173],shadow*.82,12);
  if(active||server)ring([x,.042,z],.42,.065,gold);
  const band=(height,depth,width,forward=0)=>[...at(forward,height,0),depth,width];
  profile([band(hip-.12,.13,.19),band(hip+.04,.145,.2)],dark);
  profile([band(hip,.15,.205),band(hip+.14,.12,.17,lean*.25),band(chest-.09,.147,.23,lean),
   band(chest,.119,.205,lean),band(chest+.055,.087,.09,lean)],kit);
  profile([band(hip+.035,.149,.206),band(hip+.072,.144,.2,lean*.1)],white);
  if(level){
   profile([band(chest+.033,.111,.16,lean),band(chest+.061,.088,.103,lean)],shade(white,.88));
   for(const flank of [-1,1])quad(at(lean-.085,chest-.112,flank*.226),at(lean+.05,chest-.109,flank*.234),
    at(lean*.22+.067,hip+.135,flank*.193),at(lean*.22+.024,hip+.138,flank*.194),shade(kit,.53));
  }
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
   const step=sign*stride;
   const hipJoint=at(.018,hip-.038,sign*.109);
   const target=at(-.04+sign*.115+step*.255,.083+Math.max(0,step)*stepHeight,sign*.181);
   const planted=volleyLeg(hipJoint,target,dir),knee=planted.knee,shoe=planted.ankle;
   const short=hipJoint.map((v,i)=>mix(v,knee[i],.34));
   rod(hipJoint,short,.105,dark,.093);
   rod(short,knee,.085,skin,.07);
   const shin=knee.map((v,i)=>mix(v,shoe[i],.69));
   rod(knee,shin,.071,skin,.045);
   rod(shin,shoe,.056,white,.049);
   rod(offset(knee,.023*dir,-.07,0),offset(knee,.031*dir,.054,0),.081,dark);
   rod(shoe,offset(shoe,.201*dir,-.012,0),.075,white,.054);
   if(level)rod(offset(shoe,0,-.055,0),offset(shoe,.198*dir,-.056,0),.036,kit);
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
 function draw({view,prior,progress,m,t,net,angles,focus,quality,serve,width,height,dpr}){
  const w=Math.round(width*dpr),h=Math.round(height*dpr);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  gl.viewport(0,0,w,h);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  level=quality;
  project=camera(...angles,width/height,focus);
  gl.uniform4fv(cameraBasis,project.basis);gl.uniform4fv(cameraLens,project.lens);
  const route=flight(m,net),u=clamp((t-release)/(arrival-release));
  const players=positions(view,prior,progress);
  const key=progress<1?null:JSON.stringify([view,m?.author,m?null:serve,net,quality]);
  const rebuild=key===null||key!==cachedKey;
  function figure(player){
   const pose=motionPose(player,m,t,route,progress);
   const head=athlete(player,pose,!m&&serve===player.side&&player.zone===1);
   return {...player,head,active:pose.active};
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
    const segments=[10,19,29][level];
    for(let i=1;i<=segments;i++){
     const a=route.at(u*(i-1)/segments),b=route.at(u*i/segments),phase=i/segments;
     rod(a,b,.017+phase*.044,shade(k,.43+phase*.64),.018+phase*.044,3);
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
  return labels.map(({head,...player})=>{
   const [x,y]=project(head);return {...player,x:(1+x)*width/2,y:(1-y)*height/2};
  });
 }
 return {draw,dispose(){
  gl.deleteBuffer(buffer);gl.deleteProgram(program);
  // Release the backing GPU allocation, not just its individual buffers.
  if(!gl.isContextLost())gl.getExtension('WEBGL_lose_context')?.loseContext();
 }};

}
