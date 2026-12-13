import {camera,clamp,flight,mix,positions,zonePoint} from './arena-model.js';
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
 function ball(p,r,k){
  rod(offset(p,0,-r,0),p,.015,k,r);
  rod(p,offset(p,0,r,0),r,k,.015);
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
 function athlete(player,focus,action,t,route,server){
  const {side,p}=player,dir=-Math.sign(p[0]),kit=kits[side];
  const strike=focus&&['kill','tip','block','ace','serveError'].includes(action);
  const reach=focus?Math.max(0,1-Math.abs(t-.34)*4):0;
  const jump=strike&&['kill','tip','block'].includes(action)? .64*Math.sin(Math.PI*reach/2):0;
  const target=action==='block'?route?.at(1):route?.at(0);
  const move=strike&&target?clamp(t/.23):0;
  const x=move?mix(p[0],target[0]-dir*(action==='block'? .14:.32),move):p[0];
  const z=move?mix(p[2],target[2],move):p[2];
  const at=(a,b,c)=>[x+a*dir,b+jump,z+c];
  const r=focus||server? .56:.35;
  rod([x,.032,z],[x,.036,z],r,focus||server?gold:[.45,.25,.23],r,12);
  rod(at(0,.84,0),at(.09,1.39,0),.17,kit,.235);
  rod(at(0,.78,0),at(.02,.95,0),.19,dark);
  ball(at(.11,1.59,0),.173,skin);
  rod(at(.08,1.63,0),at(.05,1.76,0),.18,dark,.09);
  for(const sign of [-1,1]){
   const knee=at(.13,.49,sign*.14),foot=at(-.09+sign*.09,.13,sign*.22);
   rod(at(0,.85,sign*.1),knee,.103,skin,.08);
   rod(knee,foot,.078,white,.05);
   rod(foot,offset(foot,.21*dir,-.015,0),.075,dark);
   const lift=strike&&(sign===1||action==='block')?reach:0;
   const dig=focus&&['receiveError','defenseError'].includes(action)?reach:0;
   const elbow=at(.24,1.1+.56*lift,sign*.26),hand=at(.52-.28*lift+.23*dig,1.14+.92*lift-.33*dig,sign*.14*(1.55-dig));
   rod(at(.08,1.37,sign*.19),elbow,.076,kit,.063);
   rod(elbow,hand,.061,skin,.048);ball(hand,.065,skin);
  }
  return at(.08,2.18,0);
 }
 function draw(input){
  const {width,height,dpr,split}=input;
  const w=Math.round(width*dpr),h=Math.round(height*dpr);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  const main=split?Math.floor(w*.68):w;
  function pane(x,y,pw,ph,angles,quality){
   gl.viewport(x,y,pw,ph);
   return drawPane({...input,width:pw/dpr,height:ph/dpr,angles,quality});
  }
  if(split){
   const half=Math.floor(h/2);
   pane(main,half,w-main,h-half,[0,Math.PI/2,1],0);
   pane(main,0,w-main,half,[0,.16,1],0);
  }
  return pane(0,0,main,h,input.angles,input.quality);
 }
 function drawPane({view,prior,progress,m,t,net,angles,quality,trail,heat,routes,serve,width,height}){
  level=quality;count=0;

  project=camera(...angles,width/height);
  court(net);
  const labels=[],route=flight(m,net),u=clamp((t-.34)/.52);
  function highlight(point,strength){
   const [x,,z]=zonePoint(view.left,point.side,point.zone);
   floor(x,z,Math.abs(x)>3?5.84:2.84,2.83,.022,shade(gold,.64+.36*strength));
  }
  if(heat)for(const item of heat)highlight(item,item.count/Math.max(...heat.map(x=>x.count)));
  else if(route&&t>.73)highlight(m.to,u);
  for(const player of positions(view,prior,progress)){
   const active=m?.author?.side===player.side&&m.author.zone===player.zone;
   const phase=m?.kind==='block'||m?.kind==='receiveError'?t-.52:t;
   const head=athlete(player,active,m?.kind,phase,route,!m&&serve===player.side&&player.zone===1);
   const [x,y]=project(head);
   labels.push({...player,x:(1+x)*width/2,y:(1-y)*height/2,active});
  }
  if(routes&&trail)for(const item of routes){
   if(item.kind!=='kill')continue;
   const path=flight({...item,history:view},net);
   if(!path)continue;
   for(let i=1;i<=16;i++)rod(path.at((i-1)/16),path.at(i/16),.035,kits[item.actor],.035,3);
   ball(path.at(1),.115,white);
  }
  if(route){
   const k=m.kind==='ace'?gold:m.kind==='block'?white:[.45,1,.95];
   if(trail&&u){
    for(let i=1;i<=28;i++){
     const a=route.at(u*(i-1)/28),b=route.at(u*i/28);
     rod(a,b,.012+i*.0016,shade(k,.43+i*.022),.013+i*.0016,3);
    }
    if(u>=route.cross)ball(route.at(route.cross),.073,white);
    ball(route.at(0),.08,k);
   }
   if(t>=.34)ball(route.at(u),.155,gold);
  }
  gl.bufferData(gl.ARRAY_BUFFER,data.subarray(0,count),gl.DYNAMIC_DRAW);
  gl.drawArrays(gl.TRIANGLES,0,count/6);
  return labels;
 }
 return {draw,dispose(){gl.deleteBuffer(buffer);gl.deleteProgram(program);}};
}
