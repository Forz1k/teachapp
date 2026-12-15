import {studioIcon} from '../../js/coach-studio-design.js';
const query=s=>[...document.querySelectorAll(s)];
const notice=document.querySelector('#lab-notice');
const dialog=document.querySelector('#lab-dialog');
for(const el of query('[data-icon]'))el.append(studioIcon(el.dataset.icon));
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
