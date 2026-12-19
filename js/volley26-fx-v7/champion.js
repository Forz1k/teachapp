// Golden Champion. All inputs are supplied by the caller, including the transparent trophy pass.
function champion(c,assets,format,t,person,qa=false){
 const V=format==='vertical',small=format==='compact',W=V?1080:1920,H=V?1920:1080
 const {sin,cos,PI}=Math,cl=x=>Math.min(1,Math.max(0,x)),s=x=>cl(x)**2*(3-2*cl(x)),mix=(a,b,f)=>a+(b-a)*f
 const {name,role,number,team,stats,photo,logo}=person
 c.save();c.scale(c.canvas.width/W,c.canvas.height/H)
 const grad=(x,y,X,Y,...cols)=>{let g=c.createLinearGradient(x,y,X,Y);cols.forEach((v,j)=>g.addColorStop(j/(cols.length-1),v));return g}
 function glow(x,y,w,h,col){
 c.save();c.translate(x,y);c.scale(w,h);let g=c.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore()}
 function text(str,x,y,sz,max,fill,anchor='center',family='Volley'){
 c.save();c.translate(x,y);c.font='bold '+sz+'px '+family;c.textAlign=anchor
 let m=Math.min(1,max/Math.max(1,c.measureText(str).width));c.scale(m,Math.min(1,m*1.1))
 c.fillStyle=fill||grad(0,-sz,0,sz*.1,'#fff6c4','#ffdc90','#fff5d5','#e6a650');c.fillText(str,0,0);c.restore()}
 function put(im,x,y,w){if(!im)return;let h=im.height*w/im.width;c.drawImage(im,x-w/2,y-h/2,w,h)}
 function glint(x,y,r){c.save();c.globalCompositeOperation='lighter';glow(x,y,r,r*.022,'#fff4bf');glow(x,y,r*.16,r*.16,'#ffb74d');glow(x,y,r*.018,r*.19,'#ffdf93');c.restore()}
 let r=0,rand=()=>{r=(r*1664525+1013904223)>>>0;return r/4294967296}
 let lit=s((t-.65)/.88),reveal=s((t-1.63)/.72),assemble=s((t-1.33)/.88),panel=s((t-3.04)/.66)
 let px=(V?337:569)+6*sin(t*.71),py=V?182:66,pw=V?1105:980
 let tx=V?755:1350,ty=V?495:385,tw=V?500:782
 let base=V?1272:719
 c.fillStyle=grad(0,0,W,H,'#020202','#20150b','#040302');c.fillRect(0,0,W,H)
 c.save();c.globalAlpha=lit
 glow(px,py+410,900,1040,'#805732')
 for(let j=0;j<5;j++){
 c.beginPath();c.arc(px,py+479,460+j*19,0,PI*2);c.strokeStyle=j%2?'#ffcd743b':'#ffce7529';c.lineWidth=j===4?4:1;c.stroke()}
 for(let side of [-1,1]){
 let x=side<0?W*.09:W*.91
 c.save();c.translate(x,54);c.rotate(side*.37+.045*sin(t))
 c.globalCompositeOperation='lighter'
 for(let i=0;i<4;i++){let xx=(i-1.5)*43
 c.save();c.translate(xx,0);c.rotate((i-1.5)*.069)
 for(let j=0;j<4;j++)glow(0,97+j*165,61+44*j,254+j*124,['#ffd59b29','#ffdeac18','#ffe7bf0c','#ffe7bf08'][j])
 glow(0,0,100,102,'#ffae5377');glow(0,0,39,39,'#ffde8dc0');glow(0,0,20,20,'#ffffff')
 c.restore()}c.restore()}
 for(let j=0;j<142;j++){
 let x=rand()*W+21*sin(t+j),y=(rand()*H+H-t*(8+rand()*22))%H,d=rand()**3*5+.6
 c.fillStyle='rgba(255,214,129,'+(.22+.46*rand())+')';c.beginPath();c.arc(x,y,d,0,2*PI);c.fill()
 if(j%9===0)glow(x,y,6*d,6*d,'#ffc37146')}
 c.restore()
 if(reveal>0){
 c.save();let y=py+58*(1-reveal)+4*sin(t*.94),w=pw*(1+.03*(1-reveal)+.005*sin(t))
 if(!photo){w*=.7;y+=105}
 if(number==6)y-=.044*w
 let cut=-260+reveal*(base+690)
 c.beginPath();c.moveTo(-200,cut+260);c.lineTo(W,cut);c.lineTo(W,0);c.lineTo(-200,0);c.closePath();c.clip()
 c.shadowBlur=26;c.shadowColor='#ffc5796e';c.shadowOffsetX=8
 const pic=photo||assets.kit
 c.drawImage(pic,px-w/2,y,w,w*pic.height/pic.width)
 if(!photo){c.shadowBlur=0;text(String(number),px,y+w*.65,w*.24,w*.57,'white','center','Oswald')}
 c.restore()
 if(reveal<1){c.save();c.translate(0,cut+260*W/(W+200));c.rotate(-Math.atan(260/(W+200)))
 c.fillStyle=grad(0,-42,0,14,'#eeb24100','#ffe0ab94','#fff7cc','#ffc66500');c.fillRect(0,-42,W+240,56);c.restore()}
 c.fillStyle=grad(0,base+15,0,base+149,'#0c050a00','#0a060c');c.fillRect(0,base+15,W,H-base-15)
 c.save();c.globalAlpha=reveal
 put(logo,V?935:146,V?187:162,V?116:152)
 if(V)text(team,540,106,36,545,'#fff0d3')
 c.restore()}
 if(t<1.6){c.fillStyle='rgba(2,2,3,'+(1-lit*.88)+')';c.fillRect(0,0,W,H)}
 let xTitle=mix(W/2,tx,assemble),yTitle=mix(H/2,ty,assemble)
 let sizeT=mix(V?1120:W,tw,assemble)
 if(V&&t<1.34)sizeT+=2550*(1-s((t-.1)/1.22))
 glow(xTitle,yTitle,sizeT*.58,sizeT*.35,'#22110364')
 if(assets.motion||assets.medal?.videoWidth){
 let w=sizeT*(t<2.2?1:1.345),h=w*(t<2.2?9/16:.75)
 c.save();c.globalCompositeOperation='screen';c.drawImage(assets.medal,xTitle-w/2,yTitle-h/2,w,h);c.restore()
 }else put(assets.medal,xTitle,yTitle,sizeT*(assets.medal?.width===1152||assets.framed?1.345:1))
 if(t>2.02){
 c.save();c.globalAlpha=s((t-2.02)/.23)
 text('М А Т Ч А',tx,ty+tw*.237+31*(1-assemble),tw*.084,tw*.59,null,'center','Oswald')
 if(!V)text(team,tx,ty+tw*.315,small?39:33,569,'#fff0d3');glint(tx+tw*(.295+.045*sin(t*2)),ty-tw*.094,tw*.205)
 c.restore()}
 if(panel>0){
 c.save();let x=V?40:126,y=base,z=V?1795:1004,w=W-2*x
 const edge=grad(0,y-68,0,z+12,'#603415','#fff8c6','#ffc469','#633910','#f9b84d','#fff8c8','#6c441c','#deb564')
 function plate(d,col,stroke,l){
 let a=x+d,b=y+d,r=W-a,h=z-d
 c.beginPath();c.moveTo(a+12,b+52);c.bezierCurveTo(a+55,b-62,r-43,b-65,r-12,b+52);c.lineTo(r-32,h-38);c.quadraticCurveTo(r-40,h,r-107,h);c.lineTo(a+101,h);c.quadraticCurveTo(a+46,h,a+32,h-38);c.closePath()
 if(col){c.fillStyle=col;c.fill()}if(stroke){c.strokeStyle=stroke;c.lineWidth=l;c.stroke()}}
 for(let j=0;j<(panel<1?5:1);j++){
 c.save()
 if(panel<1){let f=s((t-3.04-Math.abs(2-j)*.055)/.54)
 c.beginPath();c.rect(x-28+j*(w+56)/5,0,(w+56)/5+.5,H);c.clip();c.translate(0,(1-f)*(H-y+130))}
 plate(-10,edge,null,0)
 plate(-3,grad(0,y,0,z,'#1d1007','#623c16','#0d0a09'),null,0)
 plate(5,grad(0,y-34,0,z,'#53321b','#1c100b','#0e0909','#1e110d'),edge,2)
 c.restore()}
 if(panel>.24){
 c.save();c.setLineDash([Math.max(.5,2*(w+z-y)*s((t-3.17)/.62)),5500])
 plate(-5,null,'#fff0bd',1.8);c.restore()
 glint(x+(.08+.84*s((t-3.25)/.66))*w,y+7-43*panel,218)
 }
 let entered=s((t-3.47)/.3),xx=V?W/2:x+392,cy=y+(V?101:95)
 c.save();c.globalAlpha=entered
 const maxName=V?w-119:666;const names=String(name).trim().split(/\s+/);c.font='bold '+(V?72:small?76:70)+'px Volley';if(c.measureText(name).width>maxName*1.12&&names.length>1){let a=names.slice(0,Math.ceil(names.length/2)).join(' '),b=names.slice(Math.ceil(names.length/2)).join(' ');text(a,xx,cy-26,V?63:small?62:58,maxName,'#fff6ed');text(b,xx,cy+34,V?63:small?62:58,maxName,'#fff6ed')}else text(name,xx,cy+18*(1-entered),V?72:small?76:70,maxName,'#fff6ed')
 text('№'+number+'    /    '+role,xx,cy+(V?71:59),V?37:small?39:33,V?w-135:637,'#f2cd96');c.restore()
 if(V&&entered>0){c.fillStyle='#ffce7e6a';c.fillRect(130,y+219,820,2)}
 const left=V?x+43:x+767,step=(W-x-left-(V?43:53))/4
 ;['ОЧКИ','РЕЗ. АТАКИ','ЭЙСЫ','БЛОКИ'].forEach((label,j)=>{
 let a=s((t-3.76-.255*j)/.42),cx=left+step*(j+.5),yy=V?y+363:y+151
 if((j||!V)&&entered>0){c.fillStyle=grad(0,yy-125,0,yy+87,'#90724000','#ffe59b9c','#90724000');c.fillRect(cx-step*.5,yy-119,2,207)}
 c.save();c.globalAlpha=cl(a*3)
 const lead=person.leaders?.[j]===true
 if(lead){glow(cx,yy-43,step*.68,126,'#ffb52655');if(t>5.09)glint(cx,yy+12,step*.41*s((t-5.09-j*.04)/.28))}
 if(a<1)glow(cx,yy-31,134,106,'#ffb20e52')
 text(String(Math.round(stats[j]*a)),cx,yy+32*(1-a),V?108:103,step*.86,lead?'#ffcf53':'#fff8e9','center','Oswald')
 text(label,cx,yy+(V?66:58),V?31:small?32:27,step*.86,'#fff1dc');c.restore()})
 c.restore()}
 if(t>5.15&&t<6.56)glint(W*(.12+.76*s((t-5.15)/1.41)),base-33,162);if(qa&&t>2.02)text('ДЕМО    /    УСЛОВНАЯ СТАТИСТИКА',W/2,H-(V?69:27),V?24:small?25:21,W*.65,'#efdbc2')
 c.restore()
}
export {champion}
