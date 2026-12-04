import {el,openSheet,confirmDialog} from '../ui.js';
import {readStudioStyle} from '../media-studio.js';
import {storyFrameAt,storyStudioModel,storyFormats,storyPackage} from '../match-story.js';
import {openStudio} from './studio.js';

const btn=(text,onclick)=>el('button',{type:'button',class:'btn wide',text,onclick});
const p=text=>el('p',{text});
export function openMatchStory(story,scope,back){
 const heading=el('h2',{text:'Матч за 60 секунд'}),source=p('Источник: '+story.source+'. Только командные сведения. Предпросмотр и экспорт не публикуют материалы.');
 const format=el('select',{'aria-label':'Формат кадров истории'},Object.entries(storyFormats).map(([value,text])=>el('option',{value,text})));format.value='story';
 const title=el('h3',{}),score=el('strong',{style:'font-size:clamp(2rem,10vw,4.5rem);font-variant-numeric:tabular-nums'}),details=p(''),number=p('');
 const stage=el('section',{class:'card-block vb-stack','aria-label':'Текущий кадр истории',style:'color:#fff;background:linear-gradient(145deg,#220c19,#46122b);padding:clamp(1rem,4vw,2.4rem);overflow-wrap:anywhere'},
  [number,title,p(story.team+' — '+story.opponent),score,details]);
 const time=el('progress',{value:0,max:story.duration,'aria-label':'Ход истории, секунды'}),status=el('p',{role:'status'});
 let second=0,frame=0,timer=null,start=0,busy=false,closed=false;
 const tick=()=>{if(!sheet.isConnected||document.visibilityState==='hidden'){pause();return;}second=Math.min(story.duration,(Date.now()-start)/1000);draw();if(second>=story.duration)pause();};
 const pause=()=>{if(timer!==null){clearInterval(timer);timer=null;}play.textContent='Воспроизвести';};
 const play=btn('Воспроизвести',()=>{if(timer!==null){pause();return;}if(second>=story.duration)second=0;start=Date.now()-second*1000;timer=setInterval(tick,200);play.textContent='Пауза';draw();});
 const go=i=>{pause();second=story.frames[Math.max(0,Math.min(story.frames.length-1,i))].from;draw();};
 const prev=btn('Предыдущий кадр',()=>go(frame-1)),next=btn('Следующий кадр',()=>go(frame+1));
 const clear=()=>{pause();closed=true;window.removeEventListener('teachapp:sheet-content',onSheetChange);};
 const onSheetChange=()=>{if(!sheet.isConnected)clear();};
 const leave=()=>{clear();back();};
 const exportZip=btn('Скачать кадры ZIP',async()=>{
  if(busy||closed)return;
  pause();
  if(!await confirmDialog({title:'Скачать кадры истории?',text:'Архив содержит PNG и порядок кадров. Это не видео. На сайт ничего не отправляется.',ok:'Скачать'}))return;
  if(closed||!sheet.isConnected)return;
  busy=true;exportZip.disabled=format.disabled=true;status.textContent='Готовим кадры…';
  let style={};try{style=readStudioStyle(scope);}catch{}
  try{
   const blob=await storyPackage(document.createElement('canvas'),story,format.value,{style,cancelled:()=>closed||!sheet.isConnected});
   if(closed||!sheet.isConnected)return;
   const url=URL.createObjectURL(blob),link=el('a',{href:url,download:'teachapp-match-story-'+format.value+'.zip'});document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
   status.textContent='Архив подготовлен. Проверьте загрузки.';
  }catch(e){if(!closed)status.textContent=e.message;}finally{busy=false;exportZip.disabled=format.disabled=false;}
 });
 const edit=btn('Оформить этот кадр в Studio',()=>{
  let model;try{model=storyStudioModel(story,frame,format.value,readStudioStyle(scope));}catch{model=storyStudioModel(story,frame,format.value);}
  clear();openStudio({...model,scope},()=>openMatchStory(story,scope,back));
 });
 const sheet=el('div',{class:'vb-stack','data-match-story':''},[heading,source,stage,time,el('div',{class:'vp-actions'},[prev,next]),play,
  el('label',{class:'field'},[el('span',{text:'Формат PNG'}),format]),edit,exportZip,status,btn('Назад к материалам',leave)]);
 function draw(){
  const index=storyFrameAt(story,second),f=story.frames[index],changed=frame!==index||!title.textContent;
  frame=index;time.value=second;
  if(changed){
   number.textContent='Кадр '+(frame+1)+' из '+story.frames.length+' · '+f.from+'–'+f.until+' с';
   title.textContent=f.title;score.textContent=f.score;details.textContent=f.details;
   if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)stage.animate?.([{opacity:.55},{opacity:1}],{duration:240});
  }
  prev.disabled=frame===0;next.disabled=frame===story.frames.length-1;
 }
 openSheet(sheet,{fullHeight:true,onClose:clear});window.addEventListener('teachapp:sheet-content',onSheetChange);draw();
}
