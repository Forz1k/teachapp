import {studioIcon, studioButton, studioTeamPicker} from '../../js/coach-studio-design.js';
import {openSheet,closeSheet,toast,el} from '../../js/ui.js';
import {directory,schedule} from '../../js/screens/coach-studio.js';
const query=s=>[...document.querySelectorAll(s)];
const notice=document.querySelector('#lab-notice');
const dialog=document.querySelector('#lab-dialog');
for(const button of query('button[data-variant]')){
 const next=studioButton({text:button.textContent,label:button.getAttribute('aria-label')||'',glyph:button.dataset.icon||'',tone:button.dataset.variant,busy:button.ariaBusy==='true',disabled:button.disabled});
 for(const attr of button.attributes){if(!['class','type','data-variant','disabled','data-icon'].includes(attr.name))next.setAttribute(attr.name,attr.value);}
 button.replaceWith(next);
}
for(const icon of query('[data-icon]'))icon.append(studioIcon(icon.dataset.icon));
const teams=['Демо: Северная волейбольная команда спортивной школы','Демо: Волна'];
const teamSelect=el('select',{'aria-label':'Текущая команда'},teams.map(name=>el('option',{value:name,text:name})));
const team=studioTeamPicker(teamSelect,teamSelect.value);
document.querySelector('#lab-team').append(team);
teamSelect.onchange=()=>{team.querySelector('.cs-team-full-name').textContent=teamSelect.value;};
const roster=document.querySelector('#lab-roster');
const exampleTeam={id:'playground-local-team',name:'Условная команда'};
const players=[{id:'one',number:8,name:'Демо Александра Ростовская-Волконская',position:'setter'},{id:'two',number:12,name:'Демо Софья Ветрова',position:'receiver'}];
roster.append(...directory(exampleTeam,{players,trainings:[],matches:[]},{setter:'Связующая',receiver:'Доигровщица'},p=>toast('Локальный пример · игрок '+p.number)));
const timeline=document.querySelector('#lab-timeline');
const plan=[{name:'Разминка',minutes:15,activityId:'volley'},{name:'Приём подачи',minutes:20,activityId:'volley'},{name:'Атака',minutes:9,activityId:'volley'}];
let segment=null;
const drawTimeline=selected=>{
 segment?.remove();segment=schedule(plan,45,drawTimeline,selected);timeline.append(segment);
};
drawTimeline(-1);
for(const button of query('[data-theme-choice]'))button.addEventListener('click',()=>{
 document.documentElement.dataset.theme=button.dataset.themeChoice;
 for(const other of query('[data-theme-choice]')){
  other.setAttribute('aria-pressed',String(other===button));
  other.dataset.variant=other===button?'selected':'secondary';
 }
});
for(const button of query('[data-action]'))button.addEventListener('click',()=>{
 switch(button.dataset.action){
 case 'delete':dialog.showModal();break;
 case 'toast':toast('Сохранено локально · демонстрация');break;
 case 'drawer':openSheet(el('section',{class:'lab-stack'},[
   el('h2',{class:'cs-type-section',text:'Шторка Coach Studio'}),
   el('p',{class:'cs-type-secondary',text:'Это настоящая шторка приложения с тестовым содержимым.'}),
   studioButton({text:'Закрыть',tone:'secondary',onClick:closeSheet})
  ]));break;
 case 'toggle':{
  const pressed=button.getAttribute('aria-pressed')!=='true';
  button.setAttribute('aria-pressed',String(pressed));
  button.dataset.variant=pressed?'selected':'secondary';
  button.textContent=pressed?'Выбрано':'Не выбрано';
  break;
 }
 default:notice.textContent='Действие выполнено в локальном примере';
 }
});
dialog.addEventListener('close',()=>{notice.textContent=dialog.returnValue==='delete'?'Демо: удаление подтверждено':'Демо: действие отменено';});
const tabs=query('[role=tab]');
function selectTab(tab){
 for(const other of tabs){
  other.setAttribute('aria-selected',String(other===tab));other.tabIndex=other===tab?0:-1;
  other.dataset.variant=other===tab?'selected':'ghost';
 }
 const panel=document.querySelector('#lab-panel');
 panel.setAttribute('aria-labelledby',tab.id);panel.textContent='Состояние вкладки «'+tab.textContent+'»';
}
for(const [i,tab] of tabs.entries()){
 tab.addEventListener('click',()=>selectTab(tab));
 tab.addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();
  const next=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs[(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];
  selectTab(next);next.focus();
 });
}
for(const marker of query('.lab-court button'))marker.addEventListener('click',()=>{
 for(const button of query('.lab-court button'))button.setAttribute('aria-pressed',String(button===marker));
});
