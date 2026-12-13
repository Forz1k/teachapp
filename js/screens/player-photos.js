// Private drafts only. Never include these blobs in portal snapshots, sync or backups.
export async function decodePortrait(file){
 if(!file?.size||file.size>10*1024*1024)throw Error('Выберите фотографию до 10 МБ.');
 const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
 const magic=String.fromCharCode(...header);
 const type=magic.startsWith('\xff\xd8\xff')?'image/jpeg':magic.startsWith('\x89PNG\r\n\x1a\n')?'image/png':
  magic.startsWith('RIFF')&&magic.endsWith('WEBP')?'image/webp':null;
 if(!type||file.type!==type)throw Error('Нужен файл JPEG, PNG или WebP с корректным содержимым.');
 const image=await createImageBitmap(file,{imageOrientation:'from-image'});
 if(image.width*image.height>24000000||Math.min(image.width,image.height)<96){
  image.close();throw Error('Нужно фото от 96 пикселей по короткой стороне, до 24 Мп.');
 }
 return image;
}
export function crop(canvas,image,{x,y,zoom}){
 const context=canvas.getContext('2d',{alpha:false});
 const scale=Math.max(canvas.width/image.width,canvas.height/image.height)*zoom;
 context.fillStyle='#102039';context.fillRect(0,0,canvas.width,canvas.height);
 context.imageSmoothingQuality='high';
 context.drawImage(image,(canvas.width-image.width*scale)*x,(canvas.height-image.height*scale)*y,image.width*scale,image.height*scale);
}
export async function variants(image,position){
 const out={};
 for(const width of [96,256,512,1024]){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=width*1.25;
  crop(canvas,image,position);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.84));
  if(blob?.type!=='image/webp')throw Error('Браузер не поддерживает сохранение WebP.');
  out[width]=blob;
 }
 return out;
}
async function draft(key,action,value){
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('teachapp-private-portraits',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('drafts');
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 });
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction('drafts',action==='get'?'readonly':'readwrite');
  const store=tx.objectStore('drafts');
  const req=action==='put'?store.put(value,key):action==='delete'?store.delete(key):store.get(key);
  tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(tx.error);
 });}finally{db.close();}
}
export function portraitEditor(team,players,back){
 const root=document.createElement('div');root.className='vb-stack';
 const make=(tag,text,parent=root)=>{
  const n=document.createElement(tag);if(text)n.textContent=text;parent.append(n);return n;
 };
 const button=(label,fn)=>{const n=make('button',label);n.type='button';n.className='btn wide';n.onclick=fn;return n;};
 make('h2','Фотографии игроков');
 make('p','Черновики хранятся только в этом браузере. На общем устройстве их смогут увидеть другие пользователи этого состава. Публикация отключена.');
 const file=make('input');file.style.maxWidth='100%';file.type='file';file.accept='image/jpeg,image/png,image/webp';file.multiple=true;
 const status=make('p');status.setAttribute('role','status');
 const select=make('select');select.style.maxWidth='100%';select.setAttribute('aria-label','Игрок');
 select.add(new Option('Выберите игрока',''));
 for(const p of players.filter(p=>p.teamId===team.id&&!p.archived))select.add(new Option([p.number!=null?'№'+p.number:'',p.name].filter(Boolean).join(' '),p.id));
 const previews=make('div');
 previews.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,238px),1fr));gap:10px';
 const captions=[];
 const backgrounds=['#10203a','linear-gradient(110deg,#8e153a,#0d213d)','linear-gradient(110deg,#9d133e,#270e24)','radial-gradient(ellipse at 42% 0%,#98662f,transparent 70%),#241613'];
 const canvases=['Карточка','Профиль','Событие','MVP'].map((title,i)=>{
  const box=make('div',null,previews),c=make('canvas',null,box);
  box.style.cssText='display:flex;align-items:center;overflow:hidden;border:1px solid '+(i===3?'#dca944':'#354d70')+';border-radius:12px;background:'+backgrounds[i]+';color:white';
  c.width=[96,320,144,256][i];c.height=c.width*1.25;
  c.style.cssText='display:block;max-width:42%;height:auto;flex:none;width:'+c.width/2+'px;background:#0d192c;'+(i===1||i===3?'mask-image:linear-gradient(to right,black 77%,transparent)':'');
  const copy=make('div',null,box);copy.style.cssText='padding:10px;overflow-wrap:anywhere;line-height:1.2';
  const heading=make('strong',i===2?'ЭЙС':title,copy);
  heading.style.cssText=i===3?'font:italic 950 2.2rem/1 system-ui;color:#ffdd85':i===2?'font:italic 900 1.4rem system-ui':'color:#b4cbe9;font-size:.78rem';
  const caption=make('div','Выберите игрока',copy);
  caption.style.cssText='font-size:.92rem;font-weight:700;margin-top:5px';
  captions.push(caption);
  return c;
 });
 let image=null,queue=[],epoch=0,busy=false;
 const sliders=['По горизонтали','По вертикали','Масштаб'].map((title,i)=>{
  const label=make('label',title),s=make('input',null,label);s.type='range';s.min=i===2?100:0;s.max=i===2?300:100;s.value=i===2?100:50;s.oninput=paint;return s;
 });
 const position=()=>({x:sliders[0].value/100,y:sliders[1].value/100,zoom:sliders[2].value/100});
 function paint(){for(const c of canvases)if(image)crop(c,image,position());else c.width=c.width;}
 function updateCaptions(){
  const title=select.selectedOptions[0]?.textContent||'Выберите игрока';
  for(const n of captions)n.textContent=title;
 }
 const consent=make('input');consent.type='checkbox';
 const label=make('label',' Согласие на публикацию получено');label.prepend(consent);
 const key=()=>[team.id,select.value];
 function release(){updateCaptions();image?.close();image=null;paint();consent.checked=false;sliders.forEach((s,i)=>s.value=i===2?100:50);}
 async function load(){
  const token=++epoch;release();
  try{
   const record=select.value?await draft(key(),'get'):null;
   if(token!==epoch)return;
   const source=queue[0]||(record&&new Blob([record.sizes[1024]],{type:'image/webp'}));
   if(!source){status.textContent='Выберите фото или сохранённого игрока.';return;}
   const decoded=await decodePortrait(source);
   if(token!==epoch||!root.isConnected){decoded.close();return;}
   image=decoded;paint();
   consent.checked=!queue.length&&record?.consent===true;
   status.textContent=queue.length?queue[0].name+' · осталось '+queue.length+(record?' · заменит сохранённый портрет':''):'Локальный портрет';
  }catch(e){if(token===epoch)status.textContent='Файл не открыт. '+e.message;}
 }
 file.onchange=()=>{queue=Array.from(file.files);file.value='';select.value='';load();};
 select.onchange=()=>{updateCaptions();if(!queue.length)load();else consent.checked=false;};
 async function commit(remove){
  if(busy||!select.value||(!remove&&!image)){status.textContent='Выберите игрока и фотографию.';return;}
  if(remove&&!confirm('Удалить локальную фотографию и отметку о согласии?'))return;
  busy=true;const id=key();++epoch;
  const controls=root.querySelectorAll('input,button,select');controls.forEach(c=>c.disabled=true);
  try{
   if(remove)await draft(id,'delete');
   else{
    const frame=position(),files=await variants(image,frame),sizes={};
    // WebKit private contexts may reject Blob values in IndexedDB.
    for(const [width,blob] of Object.entries(files))sizes[width]=await blob.arrayBuffer();
    await draft(id,'put',{sizes,frame,consent:consent.checked,public:false});
    queue.shift();
   }
   select.value='';release();
   if(queue.length)await load();else status.textContent=remove?'Фотография удалена.':'Черновик сохранён на устройстве.';
  }catch(e){status.textContent='Изменения не сохранены. '+e.message;}
  finally{busy=false;controls.forEach(c=>c.disabled=false);}
 }
 button('Сохранить локально',()=>commit(false));
 button('Пропустить фото',()=>{queue.shift();select.value='';load();});
 button('Удалить портрет игрока',()=>commit(true));
 button('Назад',()=>{++epoch;release();queue=[];back();});
 return root;
}
