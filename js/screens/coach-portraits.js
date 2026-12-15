import {loadCoachTeamScope} from '../coach.js';
import {PRIVACY_VISIBILITY_EVENT} from '../privacy-shield.js';
import {isEncryptedStorage} from '../db.js';
import {coachPortraitRepository,localPortraitFrame,makeCoachPortrait,normalizePortraitFrames,portraitFrames,portraitMaxBytes,portraitSourceRect,preparePortraitPreview} from '../coach-portraits.js';
import {el,openSheet,closeSheet,confirmDialog} from '../ui.js';

const p=text=>el('p',{text});
const option=(value,text)=>el('option',{value,text});
const button=(text,onclick,primary=false)=>el('button',{text,onclick,type:'button',class:'btn '+(primary?'primary ':'')+'wide'});
const field=(label,node)=>el('label',{class:'field'},[el('span',{text:label}),node]);
const entries=Object.entries(portraitFrames);
const clamp=(value,min,max)=>Math.max(min,Math.min(max,Math.round(value)));
const smallAction=(label,text,onclick)=>el('button',{type:'button',class:'btn th-frame-action',text,'aria-label':label,onclick});

export async function openCoachPortraits(currentTeam,back=closeSheet,{playerId=null,onPortraitChange=()=>{}}={}){
 const sheet=el('div',{class:'vb-stack th-portraits'});
 const title=el('h2',{text:'Фотографии игроков'});
 const status=el('p',{role:'status',text:'Загружаем локальный состав…'});
 const goBack=button('Назад',()=>{dispose();back();});
 let active=true,generation=0,wipe=()=>{};
 const urls=new Set();
 const permitted=()=>active&&sheet.isConnected&&!isEncryptedStorage()&&document.visibilityState!=='hidden'&&!document.body.classList.contains('privacy-covered');
 const repo=coachPortraitRepository({permitted});
 function release(){for(const url of urls)URL.revokeObjectURL(url);urls.clear();}
 function ownUrl(blob){const url=URL.createObjectURL(blob);urls.add(url);return url;}
 function dispose(){if(!active)return;active=false;generation++;release();wipe();window.removeEventListener('teachapp:sheet-content',onSheetChange);window.removeEventListener('pagehide',dispose);window.removeEventListener(PRIVACY_VISIBILITY_EVENT,onVisibility);document.removeEventListener('visibilitychange',onVisibility);}
 function onVisibility(){if(!permitted()){generation++;release();wipe();}else if(typeof sheet.querySelector('select')?.onchange==='function'){sheet.querySelector('select').disabled=false;const f=sheet.querySelector('input[type=file]');if(f)f.disabled=false;}}
 function onSheetChange(){if(!sheet.isConnected||!sheet.closest('.sheet')?.classList.contains('show'))dispose();}
 sheet.append(title,status,goBack);
 openSheet(sheet,{fullHeight:true,onClose:dispose});
 window.addEventListener('teachapp:sheet-content',onSheetChange);
 window.addEventListener('pagehide',dispose,{once:true});
 window.addEventListener(PRIVACY_VISIBILITY_EVENT,onVisibility);
 document.addEventListener('visibilitychange',onVisibility);
 if(isEncryptedStorage()){
  status.textContent='В защищённом режиме отдельное локальное хранилище фотографий отключено. Ничего сохранять вне хранилища не нужно.';
  return;
 }
 try{
  const {data}=await loadCoachTeamScope(currentTeam.id,'portraits');
  if(!permitted())return;
  const team=data.coachTeams[0];const roster=data.coachPlayers.filter(x=>!x.archived&&x.teamId===team.id);
  if(team.archived||!roster.length){status.textContent='В действующем составе нет игроков для кадрирования.';return;}
  const select=el('select',{'aria-label':'Игрок'},[option('','Выберите игрока'),...roster.map((x,i)=>option(String(i),(x.number!=null?'№'+x.number+' · ':'')+x.name))]);
  const files=el('input',{type:'file',multiple:true,accept:'image/jpeg,image/png,image/webp','aria-label':'Добавить одну или несколько фотографий'});
  const batch=el('select',{'aria-label':'Файл из очереди'},[option('','Сначала добавьте фотографии')]);
  const basis=el('input',{type:'checkbox'});
  const previews=el('div',{class:'th-portraits-previews','aria-label':'Локальный предпросмотр'});
  let queue=[],saved=null,preparing=false,saving=false,ready=false,editable=null,crops=normalizePortraitFrames();
  const choice=()=>select.value===''?null:roster[Number(select.value)];
  const upload=()=>batch.value===''?null:queue[Number(batch.value)];
  function show(){
   release();
   const draft=editable&&permitted()?editable:null,source=draft?ownUrl(draft.blob):null;
   previews.replaceChildren(...entries.map(([key,{label,width,height}])=>{
    const existing=!source&&permitted()?localPortraitFrame(saved,key):null,src=source||(existing?ownUrl(existing.blob):null);
    const img=src?el('img',{src,alt:'',draggable:'false'}):null;
    const frame=el('div',{class:'th-photo-frame'+(source?' th-photo-frame-editable':''),style:'--portrait-ratio:'+width+'/'+height,
      'data-crop-slot':key,tabindex:source?'0':null,role:source?'region':null,
      'aria-label':source?label+' · кадрирование стрелками':null},[img||el('span',{class:'th-portrait-blank','aria-hidden':'true',text:'—'})]);
    const caption=el('figcaption',{text:label});
    if(!source)return el('figure',{class:'th-preview-'+key},[caption,frame]);
    const canEdit=()=>permitted()&&editable===draft&&!saving&&!preparing;
    const paint=()=>{
     const c=crops[key],rect=portraitSourceRect(draft.width,draft.height,c,width/height);
     img.style.width=(100*draft.width/rect.width)+'%';img.style.left=(-100*rect.x/rect.width)+'%';
     img.style.height=(100*draft.height/rect.height)+'%';img.style.top=(-100*rect.y/rect.height)+'%';
     frame.dataset.cropX=String(c.x);frame.dataset.cropY=String(c.y);frame.dataset.cropZoom=String(c.zoom);
     zoomValue.textContent=c.zoom+'%';
    };
    const patch=next=>{if(canEdit()){Object.assign(crops[key],next);paint();}};
    const zoomValue=el('span',{class:'th-frame-scale','aria-hidden':'true'});
    const zoom=step=>patch({zoom:clamp(crops[key].zoom+step,100,200)});
    let drag=null;
    frame.onpointerdown=e=>{
     if(!canEdit()||drag||e.button!==0)return;
     const c=crops[key],rect=portraitSourceRect(draft.width,draft.height,c,width/height);
     const view=frame.getBoundingClientRect();
     if(!view.width||!view.height)return;
     frame.focus({preventScroll:true});frame.setPointerCapture(e.pointerId);
     drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:{...c},travelX:(draft.width-rect.width)*view.width/rect.width,travelY:(draft.height-rect.height)*view.height/rect.height};
     frame.dataset.dragging='true';e.preventDefault();
    };
    frame.onpointermove=e=>{
     if(!drag||drag.id!==e.pointerId||!canEdit())return;
     patch({
      x:drag.travelX>0.5?clamp(drag.start.x-100*(e.clientX-drag.x)/drag.travelX,0,100):drag.start.x,
      y:drag.travelY>0.5?clamp(drag.start.y-100*(e.clientY-drag.y)/drag.travelY,0,100):drag.start.y
     });
    };
    const end=e=>{if(drag?.id!==e.pointerId)return;drag=null;delete frame.dataset.dragging;};
    frame.onpointerup=end;frame.onpointercancel=end;frame.onlostpointercapture=end;
    frame.onkeydown=e=>{
     if(!canEdit()||e.altKey||e.ctrlKey||e.metaKey)return;
     const c=crops[key],delta=e.shiftKey?10:4;
     if(e.key==='ArrowLeft'||e.key==='ArrowRight')patch({x:clamp(c.x+(e.key==='ArrowLeft'?delta:-delta),0,100)});
     else if(e.key==='ArrowUp'||e.key==='ArrowDown')patch({y:clamp(c.y+(e.key==='ArrowUp'?delta:-delta),0,100)});
     else if(e.key==='+'||e.key==='=')zoom(10);else if(e.key==='-')zoom(-10);else return;
     e.preventDefault();
    };
    const controls=el('div',{class:'th-frame-controls'},[
     smallAction('Уменьшить · '+label,'−',()=>zoom(-10)),zoomValue,
     smallAction('Увеличить · '+label,'+',()=>zoom(10)),
     smallAction('Сбросить кадр · '+label,'↺',()=>patch(normalizePortraitFrames()[key]))
    ]);
    paint();
    return el('figure',{class:'th-preview-'+key},[caption,frame,controls]);
   }));
  }
  async function runPreview(){
   if(preparing||saving||!permitted())return;
   const source=upload(),id=++generation;ready=false;editable=null;
   crops=normalizePortraitFrames(saved?.frameCrops??(saved?.crop?{profile:saved.crop}:{}));
   if(!source){show();update();return;}
   preparing=true;update();status.textContent='Проверяем файл и строим предпросмотр…';
   try{
    const preview=await preparePortraitPreview(source);
    if(id===generation&&permitted()){
     editable=preview;show();ready=true;status.textContent='Предпросмотр готов. Исходник не будет сохранён.';
    }
   }catch(e){if(id===generation&&permitted()){editable=null;show();status.textContent=e.message;}}
   finally{preparing=false;update();}
  }
  function queueOptions(){
   batch.replaceChildren(option('','Выберите файл'),...queue.map((f,i)=>option(String(i),(i+1)+'. '+f.name)));
   batch.value=queue.length?'0':'';
  }
  const save=button('Сохранить локально',async()=>{
   if(!ready||saving||preparing||!permitted()||!basis.checked||!choice()||!upload())return;
   const person=choice(),source=upload(),id=++generation;
   saving=true;update();status.textContent='Готовим отдельно каждый кадр…';
   try{
    const prepared=await makeCoachPortrait(source,{frameCrops:normalizePortraitFrames(crops)});
    const {data:latest}=await loadCoachTeamScope(team.id,'portraits');
    const exact=latest.coachPlayers.find(p=>p.id===person.id&&!p.archived&&p.teamId===team.id);
    if(!permitted()||id!==generation||!exact)return;
    saved=await repo.replace(latest.coachTeams[0],exact,prepared);
    queue=queue.filter(f=>f!==source);queueOptions();batch.value='';basis.checked=false;ready=false;editable=null;
    show();status.textContent='Сохранено только в этом браузере. На сайт ничего не отправлено.';onPortraitChange();
   }catch(e){if(permitted())status.textContent=e.message;}
   finally{saving=false;update();}
  },true);
  const remove=button('Удалить локальную копию',async()=>{
   if(saving||!saved||!choice()||!permitted())return;
   const person=choice();
   if(!await confirmDialog({title:'Удалить портрет с этого устройства?',text:'Состав и результаты не изменятся. Копии на сайте нет.',ok:'Удалить',danger:true})||!permitted())return;
   saving=true;update();
   try{await repo.remove(team,person);saved=null;show();status.textContent='Локальный портрет удалён.';onPortraitChange();}
   catch(e){if(permitted())status.textContent=e.message;}
   finally{saving=false;update();}
  });
  function update(){
   const busy=preparing||saving||!permitted();
   for(const node of [select,files,batch,basis,...previews.querySelectorAll('button')])node.disabled=busy;
   batch.disabled||=!queue.length;
   save.disabled=busy||!choice()||!upload()||!basis.checked||!ready;
   remove.disabled=busy||!choice()||!saved;
  }
  files.onchange=()=>{
   const selection=[...files.files];files.value='';
   if(selection.length>8||selection.some(f=>f.size>portraitMaxBytes)||selection.reduce((n,f)=>n+f.size,0)>24*1024*1024){
    status.textContent='За раз можно выбрать до 8 файлов, не более 8 МБ каждый и 24 МБ вместе.';return;
   }
   queue=selection;queueOptions();basis.checked=false;void runPreview();
  };
  select.onchange=async()=>{
   const token=++generation;basis.checked=false;saved=null;ready=false;editable=null;show();update();
   const person=choice();if(!person)return;
   try{const item=await repo.read(team,person);if(token!==generation||!permitted())return;saved=item;if(upload())void runPreview();else{show();status.textContent=item?'Локальный портрет сохранён.':'Нет локальной фотографии.';update();}}
   catch(e){if(token===generation&&permitted())status.textContent=e.message;}
  };
  batch.onchange=()=>{basis.checked=false;void runPreview();};
  basis.onchange=update;
  sheet.replaceChildren(title,p(team.name),p('Закрытый редактор: файлы не отправляются, не синхронизируются и не попадают в резервные копии приложения. После удаления данных браузера их не восстановить.'),
   field('Игрок',select),field('Добавить фотографии',files),field('Сопоставить файл с выбранным игроком',batch),
   p('Перетаскивай фото внутри каждого кадра. Масштаб меняется кнопками + и −. С клавиатуры работают стрелки. Чтобы заново подогнать сохранённый кадр, выбери исходный файл.'),
   previews,field('Есть основание хранить этот портрет локально. Эта отметка не разрешает публикацию.',basis),status,save,remove,goBack);
  wipe=()=>{queue=[];saved=null;editable=null;ready=false;basis.checked=false;files.value='';select.value='';queueOptions();show();status.textContent='Предпросмотр очищен. Выберите игрока после возврата.';update();};
  status.textContent='Выберите игрока, затем фотографию.';show();update();
  const preselected=roster.findIndex(player=>player.id===playerId);
  if(preselected>=0){select.value=String(preselected);await select.onchange();}
 }catch(e){if(sheet.isConnected)status.textContent=e.message;}
}
