import {loadCoachTeamScope} from '../coach.js';
import {playerProfilePreview,playerPreviewSeasons,profileMetrics} from '../public-player-preview.js';
import {el,openSheet,closeSheet,toast} from '../ui.js';

const p=text=>el('p',{text});
const option=(value,text)=>el('option',{value,text});
const field=(text,node)=>el('label',{class:'field'},[el('span',{text}),node]);
export function playerPreviewForm(team,roster,matches,back){
 const players=roster.filter(x=>x.teamId===team.id&&!x.archived&&x.number!=null).sort((a,b)=>a.number-b.number);
 const select=el('select',{'aria-label':'Игрок (видно только тренеру)'},[option('','Выберите игрока'),...players.map((x,i)=>option(String(i),'№ '+x.number+' · '+x.name))]);
 const visibility=el('select',{'aria-label':'Видимость для выбранного игрока'},[option('hidden','Скрыт'),option('number','Только игровой номер'),option('stats','Номер и спортивная статистика')]);
 const confirmed=el('input',{type:'checkbox'}),season=el('select',{'aria-label':'Сезон'});
 const preview=el('section',{class:'card-block vb-stack','aria-label':'Что увидит зритель','aria-live':'polite'});
 const player=()=>select.value===''?null:players[Number(select.value)];
 const modes=new Map();
 function draw(){
  const current=player();
  visibility.disabled=!current||team.archived;
  confirmed.disabled=!current||visibility.value==='hidden'||team.archived;
  season.disabled=confirmed.disabled||visibility.value!=='stats'||!confirmed.checked||!season.options.length;
  const data=playerProfilePreview({team,player:current,roster,matches,visibility:visibility.value,confirmed:confirmed.checked,season:season.value?Number(season.value):null});
  if(!data){preview.replaceChildren(el('h3',{text:'Что увидит зритель'}),p('Карточка скрыта.'));return;}
  preview.replaceChildren(el('h3',{text:'Игрок № '+data.number}));
  if(data.metrics){
   preview.append(p('Сезон '+data.season+'/'+(data.season+1)+' · протоколов с данными: '+data.matches),
    el('dl',{},Object.entries(data.metrics).flatMap(([k,v])=>[el('dt',{text:profileMetrics[k]}),el('dd',{text:v.total+' · протоколов: '+v.matches})])),
    data.bestMatchPoints?p('Лучший матч по очкам: '+data.bestMatchPoints):'',
    p('Только зафиксированные данные завершённых подробных матчей. Незарегистрированные действия не считаются нулями.'));
  }else if(visibility.value==='stats')preview.append(p('Нет подходящей матчевой статистики.'));
 }
 select.onchange=()=>{
  const current=player();visibility.value=modes.get(current?.id)??'hidden';confirmed.checked=false;
  season.replaceChildren(...playerPreviewSeasons(team,current,matches).map(y=>option(String(y),y+'/'+(y+1))));draw();
 };
 visibility.onchange=()=>{if(player())modes.set(player().id,visibility.value);confirmed.checked=false;draw();};
 confirmed.onchange=draw;season.onchange=draw;draw();
 return el('div',{class:'vb-stack'},[
  el('h2',{text:'Профили игроков · предпросмотр'}),
  p('Только на этом экране. Ничего не отправляется на сайт, настройки не сохраняются после закрытия.'),
  players.length?field('Игрок (видно только тренеру)',select):p('Нет действующих игроков с номерами.'),
  field('Видимость для выбранного игрока',visibility),
  el('label',{class:'vp-portal-check'},[confirmed,el('span',{text:'Есть разрешение показать выбранные поля в карточке. По номеру игрока можно опознать.'})]),
  field('Сезон',season),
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
  if(sheet.isConnected)sheet.replaceChildren(playerPreviewForm(data.coachTeams[0],data.coachPlayers,data.coachMatches,back));
 }catch(e){if(sheet.isConnected)toast(e.message);}
}
