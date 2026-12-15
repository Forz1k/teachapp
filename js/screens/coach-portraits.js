import {loadCoachTeamScope} from '../coach.js';
import {PRIVACY_VISIBILITY_EVENT} from '../privacy-shield.js';
import {isEncryptedStorage} from '../db.js';
import {coachPortraitRepository,makeCoachPortrait,portraitMaxBytes} from '../coach-portraits.js';
import {el,openSheet,closeSheet,confirmDialog} from '../ui.js';

const p=text=>el('p',{text});
const option=(value,text)=>el('option',{value,text});
const button=(text,onclick,primary=false)=>el('button',{text,onclick,type:'button',class:'btn '+(primary?'primary ':'')+'wide'});
const field=(label,node)=>el('label',{class:'field'},[el('span',{text:label}),node]);
const slots=[['В составе','chip'],['Профиль','profile'],['Событие','action'],['MVP','award']];
const controls=['x','y','zoom'];
function range(name,value,min,max){return el('input',{type:'range',name,min,max,value});}

export async function openCoachPortraits(currentTeam,back=closeSheet,{playerId=null,onPortraitChange=()=>{}}={}){
 const sheet=el('div',{class:'vb-stack th-portraits'});
 const title=el('h2',{text:'Фотографии игроков'});
 const status=el('p',{role:'status',text:'Загружаем локальный состав…'});
 const goBack=button('Назад',()=>{dispose();back();});
 let active=true,generation=0,url=null,wipe=()=>{};
 const permitted=()=>active&&sheet.isConnected&&!isEncryptedStorage()&&document.visibilityState!=='hidden'&&!document.body.classList.contains('privacy-covered');
 const repo=coachPortraitRepository({permitted});
 function release(){if(url)URL.revokeObjectURL(url);url=null;}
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
  const sliders={x:range('x',50,0,100),y:range('y',40,0,100),zoom:range('zoom',100,100,200)};
  const previews=el('div',{class:'th-portraits-previews','aria-label':'Локальный предпросмотр'});
  let queue=[],saved=null,preparing=false,saving=false,ready=false;
  const choice=()=>select.value===''?null:roster[Number(select.value)];
  const upload=()=>batch.value===''?null:queue[Number(batch.value)];
  function projected(){return Object.fromEntries(controls.map(key=>[key,Number(sliders[key].value)]));}
  function show(variant){
   release();
   if(variant?.blob&&permitted())url=URL.createObjectURL(variant.blob);
   previews.replaceChildren(...slots.map(([label,style])=>el('figure',{class:'th-preview-'+style},[
    el('figcaption',{text:label}),url?el('img',{src:url,alt:'Локальный портрет'}):el('div',{class:'th-portrait-blank','aria-hidden':'true',text:'—'})
   ])));
  }
  async function runPreview(){
   if(preparing||saving||!permitted())return;
   const source=upload(),id=++generation;ready=false;
   if(!source){show(saved?.variants?.[1]);update();return;}
   preparing=true;update();status.textContent='Проверяем файл и строим предпросмотр…';
   try{
    const preview=await makeCoachPortrait(source,{crop:projected(),preview:true});
    if(id===generation&&permitted()){
     show(preview.variants[0]);ready=true;status.textContent='Предпросмотр готов. Исходник не будет сохранён.';
    }
   }catch(e){if(id===generation&&permitted()){show(saved?.variants?.[1]);status.textContent=e.message;}}
   finally{preparing=false;update();}
  }
  function queueOptions(){
   batch.replaceChildren(option('','Выберите файл'),...queue.map((f,i)=>option(String(i),(i+1)+'. '+f.name)));
   batch.value=queue.length?'0':'';
  }
  const save=button('Сохранить локально',async()=>{
   if(!ready||saving||preparing||!permitted()||!basis.checked||!choice()||!upload())return;
   const person=choice(),source=upload(),id=++generation;
   saving=true;update();status.textContent='Готовим четыре размера WebP…';
   try{
    const prepared=await makeCoachPortrait(source,{crop:projected()});
    const {data:latest}=await loadCoachTeamScope(team.id,'portraits');
    const exact=latest.coachPlayers.find(p=>p.id===person.id&&!p.archived&&p.teamId===team.id);
    if(!permitted()||id!==generation||!exact)return;
    saved=await repo.replace(latest.coachTeams[0],exact,prepared);
    queue=queue.filter(f=>f!==source);queueOptions();batch.value='';basis.checked=false;ready=false;
    show(saved.variants[1]);status.textContent='Сохранено только в этом браузере. На сайт ничего не отправлено.';onPortraitChange();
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
   for(const node of [select,files,batch,basis,...Object.values(sliders)])node.disabled=busy;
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
   const token=++generation;basis.checked=false;saved=null;ready=false;show();update();
   const person=choice();if(!person)return;
   try{const item=await repo.read(team,person);if(token!==generation||!permitted())return;saved=item;if(upload())void runPreview();else{show(item?.variants?.[1]);status.textContent=item?'Локальный портрет сохранён.':'Нет локальной фотографии.';update();}}
   catch(e){if(token===generation&&permitted())status.textContent=e.message;}
  };
  batch.onchange=()=>{basis.checked=false;void runPreview();};
  basis.onchange=update;
  for(const slider of Object.values(sliders))slider.onchange=()=>{if(upload())void runPreview();};
  sheet.replaceChildren(title,p(team.name),p('Закрытый редактор: файлы не отправляются, не синхронизируются и не попадают в резервные копии приложения. После удаления данных браузера их не восстановить.'),
   field('Игрок',select),field('Добавить фотографии',files),field('Сопоставить файл с выбранным игроком',batch),
   el('div',{class:'th-portraits-crop'},[field('По горизонтали',sliders.x),field('По вертикали',sliders.y),field('Масштаб',sliders.zoom)]),
   previews,field('Есть основание хранить этот портрет локально. Эта отметка не разрешает публикацию.',basis),status,save,remove,goBack);
  wipe=()=>{queue=[];saved=null;ready=false;basis.checked=false;files.value='';select.value='';queueOptions();show();status.textContent='Предпросмотр очищен. Выберите игрока после возврата.';update();};
  status.textContent='Выберите игрока, затем фотографию.';show();update();
  const preselected=roster.findIndex(player=>player.id===playerId);
  if(preselected>=0){select.value=String(preselected);await select.onchange();}
 }catch(e){if(sheet.isConnected)status.textContent=e.message;}
}
