/* Owner-only in-place editor; services verify each write and compare ETag. */
// The viewer service worker caches query-free shared JS. Pin the editor's
// requests so an already-open viewer cannot supply the previous schema.
import {clubTournamentGroups,tournamentCrossTable} from './public-fan.js?editor=12.9.2-1';
import {editPublishedGroupScore} from './public-tournament-edit.js?editor=12.9.2-1';

export async function mountAdminTournaments(container,{document,services,notify,isActive}){
 const el=(tag,text,...children)=>{const n=document.createElement(tag);if(text)n.textContent=text;n.append(...children);return n;};
 const btn=(text,action)=>{const n=el('button',text);n.type='button';n.onclick=action;return n;};
 let version,focus=null,editor,dialogCount=0,busy=false;
 const load=async()=>{try{const next=await services.readMedia();if(!isActive())return;version=next;render();}catch(e){if(isActive())notify(e.message,'error');}};
 function edit(group,a,b,initial,trigger){
  if(busy)return;
  editor?.close();
  const descriptionId='admin-score-help-'+(++dialogCount);
  const title=el('h3',a.name+' — '+b.name);title.id=descriptionId;
  const dialog=el('dialog',null,title);editor=dialog;dialog.className='admin-score-dialog';dialog.setAttribute('aria-labelledby',descriptionId);
  const field=(team,value)=>{const input=el('input');Object.assign(input,{type:'number',min:'0',max:'3',step:'1',required:true,value:value??''});return [el('label',team,input),input];};
  const [lhs,rhs]=initial.score?.split(':')??[],[ha,home]=field(a.name,lhs),[aw,away]=field(b.name,rhs);
  const included=el('input');included.type='checkbox';
  const notice=el('p');notice.setAttribute('role','status');
  const cancel=btn('Отмена',()=>dialog.close()),publish=el('button','Опубликовать счёт');publish.type='submit';
  const form=el('form',null,el('p','За 3:0 и 3:1 — 3/0 очков; за 3:2 — 2/1.'),ha,aw,
   ...(!initial.score?[el('label','Этот результат уже учтён в очках ',included)]:[]),notice,publish,cancel);
  form.onsubmit=async ev=>{
   ev.preventDefault();if(busy||!isActive())return;
   const args={group,home:a.name,away:b.name,score:{a:home.valueAsNumber,b:away.valueAsNumber},included:included.checked};
   try{
    const preview=editPublishedGroupScore(version.value.tournament,args);
    if(JSON.stringify(preview)===JSON.stringify(version.value.tournament)){dialog.close();notify('Счёт не изменился.');return;}
    busy=true;for(const x of [home,away,included,cancel,publish])x.disabled=true;
    const saved=await services.publishMedia(current=>({...current,tournament:editPublishedGroupScore(current.tournament,args)}),{expected:version});
    if(!isActive())return;
    version=saved;focus={group,team:a.name,opponent:b.name};dialog.close();render();notify('Счёт и таблица опубликованы.');
   }catch(e){if(isActive()){notice.textContent=e.status===412?'Таблица изменилась в другом окне. Отмени ввод и нажми «Обновить».':e.message;}}
   finally{busy=false;for(const x of [home,away,included,cancel,publish])x.disabled=false;}
  };
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  dialog.addEventListener('close',()=>{dialog.remove();if(editor===dialog)editor=null;if(trigger.isConnected)trigger.focus();});
  dialog.append(form);container.append(dialog);dialog.showModal();home.focus();
 }
 function render(){
  const tournament=version?.value?.tournament;
  container.replaceChildren(el('h2','Турниры'),btn('Обновить',load));
  if(!tournament){container.append(el('p','Нет опубликованного турнира. Его можно опубликовать из TeachApp.'));return;}
  container.append(el('h3',tournament.name));
  if(!tournament.manual||tournament.format!=='volleyball'){
   container.append(el('p','Редактор ячеек доступен для ручного волейбольного турнира с двумя группами.'));return;
  }
  container.append(el('p','Нажми на ячейку, чтобы внести итог. Места считаются по очкам; при равенстве места делятся. Команды вне зачёта остаются вне зачёта.'));
  const head=(text,scope)=>{const n=el('th',text);n.scope=scope;return n;};
  for(const group of clubTournamentGroups(tournament)){
   const title='Группа '+(group.group===1?'А':'Б'),matrix=tournamentCrossTable(tournament,group);
   const table=el('table',null,el('caption',title),
    el('thead',null,el('tr',null,head('Команда','col'),...matrix.rows.map(r=>head(r.name,'col')),head('Очки','col'),head('Место','col'))));
   table.className='tournament-matrix';
   const body=el('tbody');table.append(body);
   for(const [i,row] of matrix.rows.entries()){
    const team=group.rows[i],tr=el('tr',null,head(team.name,'row'));
    if(row.own)tr.className='own-team';
    for(const [j,cell] of row.cells.entries()){
     let label=cell.score??'—';const td=el('td');
     if(i!==j){
      const opponent=group.rows[j],control=btn(label,()=>edit(group.group,team,opponent,cell,control));
      control.setAttribute('aria-label',team.name+' — '+opponent.name+': '+(cell.score??'нет результата'));
      td.append(control);
      if(focus?.group===group.group&&focus?.team===team.name&&focus?.opponent===opponent.name)queueMicrotask(()=>control.focus());
     }else td.textContent=label;
     tr.append(td);
    }
    tr.append(el('td',String(team.points)),el('td',team.place?String(team.place):'Вне зачёта'));body.append(tr);
   }
   const wrap=el('div',null,table);wrap.className='table-wrap tournament-matrix-wrap';wrap.tabIndex=0;
   wrap.setAttribute('role','region');wrap.setAttribute('aria-label',title);
   container.append(wrap);
  }
  focus=null;
 }
 await load();
}
