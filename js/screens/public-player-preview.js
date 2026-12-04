import * as db from '../db.js';
import {loadCoachTeamScope,positions} from '../coach.js';
import {playerProfilePreview,playerPreviewSeasons,profileMetrics,profileVisibility,playerPreviewPreferences} from '../public-player-preview.js';
import {el,openSheet,closeSheet,toast} from '../ui.js';

const p=text=>el('p',{text});
const option=(value,text)=>el('option',{value,text});
const field=(text,node)=>el('label',{class:'field'},[el('span',{text}),node]);
export function playerPreviewForm(team,roster,matches,back,preferences=null){
 const players=roster.filter(x=>x.teamId===team.id&&!x.archived&&x.number!=null).sort((a,b)=>a.number-b.number);
 const select=el('select',{'aria-label':'Игрок (видно только тренеру)'},[option('','Выберите игрока'),...players.map((x,i)=>option(String(i),'№ '+x.number+' · '+x.name))]);
 const visibility=el('select',{'aria-label':'Видимость для выбранного игрока'},Object.entries(profileVisibility).map(([v,label])=>option(v,label)));
 const confirmed=el('input',{type:'checkbox'}),season=el('select',{'aria-label':'Сезон'});
 const preview=el('section',{class:'card-block vb-stack','aria-label':'Что увидит зритель','aria-live':'polite'});
 const player=()=>select.value===''?null:players[Number(select.value)];
 const modes=new Map(),status=el('p',{role:'status'});
 let selection=0,busy=false,saved=null;
 const save=el('button',{class:'btn wide',type:'button',text:'Сохранить отметку'});
 const revoke=el('button',{class:'btn wide',type:'button',text:'Отозвать отметку'});
 const updateActions=()=>{select.disabled=busy;save.disabled=busy||team.archived||!player()||visibility.value==='hidden'||!confirmed.checked;revoke.disabled=busy||!player()||!saved;};
 function showSaved(){
  status.textContent=saved?profileVisibility[saved.visibility]+' · отметка на этом устройстве действует до '+new Date(saved.expiresAt).toLocaleDateString('ru-RU')+'.':'Нет действующей сохранённой отметки.';
 }
 async function writeDecision(remove){
  if(!preferences||!player()||busy)return;
  const current=player(),token=++selection,mode=visibility.value,ok=confirmed.checked;
  busy=true;updateActions();
  if(remove){confirmed.checked=false;visibility.value='hidden';modes.delete(current.id);draw();}
  try{
   const next=remove?(await preferences.revoke(team,current),null):await preferences.save(team,current,mode,ok);
   if(token===selection){saved=next;showSaved();}
  }catch(e){if(token===selection)status.textContent='Не удалось изменить запись: '+e.message;}
  finally{busy=false;updateActions();}
 }
 save.onclick=()=>void writeDecision(false);
 revoke.onclick=()=>void writeDecision(true);
 function draw(){
  const current=player();
  visibility.disabled=!current||team.archived;
  confirmed.disabled=!current||visibility.value==='hidden'||team.archived;
  season.disabled=confirmed.disabled||visibility.value==='number'||!confirmed.checked||!season.options.length;
  updateActions();
  const data=playerProfilePreview({team,player:current,roster,matches,visibility:visibility.value,confirmed:confirmed.checked,season:season.value?Number(season.value):null});
  if(!data){preview.replaceChildren(el('h3',{text:'Что увидит зритель'}),p('Карточка скрыта.'));return;}
  preview.replaceChildren(el('h3',{text:'Игрок № '+data.number}));
  if(data.position)preview.append(p('Амплуа: '+positions[data.position]));
  if(data.metrics){
   preview.append(p('Сезон '+data.season+'/'+(data.season+1)+' · протоколов с данными: '+data.matches),
    el('dl',{},Object.entries(data.metrics).flatMap(([k,v])=>[el('dt',{text:profileMetrics[k]}),el('dd',{text:v.total+' · протоколов: '+v.matches})])),
    data.bestMatchPoints?p('Лучший матч по очкам: '+data.bestMatchPoints):'',
    p('Только зафиксированные данные завершённых подробных матчей. Незарегистрированные действия не считаются нулями.'));
  }else if(visibility.value!=='number')preview.append(p('Нет подходящей матчевой статистики.'));
 }
 select.onchange=()=>{
  const current=player(),token=++selection;
  visibility.value=preferences?'hidden':modes.get(current?.id)??'hidden';confirmed.checked=false;saved=null;showSaved();
  season.replaceChildren(...playerPreviewSeasons(team,current,matches).map(y=>option(String(y),y+'/'+(y+1))));draw();
  if(preferences&&current){
   void preferences.read(team,current).then(result=>{
    if(token!==selection)return;
    saved=result;showSaved();updateActions();
    // An old device backup can contain an old decision. It never grants
    // permission automatically: do not activate the preview from this record.
   }).catch(()=>{if(token===selection)status.textContent='Не удалось прочитать сохранённую отметку.';});
  }
 };
 visibility.onchange=()=>{if(player())modes.set(player().id,visibility.value);confirmed.checked=false;draw();};
 confirmed.onchange=draw;season.onchange=draw;draw();
 return el('div',{class:'vb-stack'},[
  el('h2',{text:'Профили игроков · предпросмотр'}),
  p(preferences?'Это локальный предпросмотр. Ничего не отправляется на сайт. Отметка не заменяет согласие и не включает публикацию.':'Только на этом экране. Ничего не отправляется на сайт, настройки не сохраняются после закрытия.'),
  players.length?field('Игрок (видно только тренеру)',select):p('Нет действующих игроков с номерами.'),
  field('Видимость для выбранного игрока',visibility),
  el('label',{class:'vp-portal-check'},[confirmed,el('span',{text:'Есть разрешение показать выбранные поля в карточке. По номеру игрока можно опознать.'})]),
  field('Сезон',season),
  preferences?el('div',{class:'vb-stack'},[status,save,revoke]):null,
  preview,el('button',{class:'btn wide',type:'button',text:'Назад',onclick:back})
 ]);
}
export async function openPlayerProfilePreview(team,back=closeSheet){
 const sheet=el('div',{class:'vb-stack'},[
  el('h2',{text:'Профили игроков · предпросмотр'}),p('Загружаем локальный состав…'),
  el('button',{class:'btn wide',type:'button',text:'Назад',onclick:back})]);
 openSheet(sheet,{fullHeight:true});
 try{
  const {data}=await loadCoachTeamScope(team.id,'publicProfilePreview');
  if(sheet.isConnected)sheet.replaceChildren(playerPreviewForm(data.coachTeams[0],data.coachPlayers,data.coachMatches,back,playerPreviewPreferences(db)));
 }catch(e){if(sheet.isConnected)toast(e.message);}
}
