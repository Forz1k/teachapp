import {config} from './config.js';

export function calendarPreviewUrls(page,base,settings){
 try{
  const u=new URL(page),scope=new URL(base),worker=new URL(settings?.workerOrigin);
  if(settings?.calendarEnabled!==true||u.protocol!=='https:'||u.origin!==settings.previewOrigin||u.origin!==scope.origin||u.username||u.password||u.search||u.hash||!scope.pathname.endsWith('/fan-notify-candidate/')||u.pathname!==new URL('calendar.html',scope).pathname||worker.protocol!=='https:'||worker.origin!==settings.workerOrigin||worker.port||worker.username||worker.password||[u.host,worker.host].includes('live.myteachapp.ru'))return null;
  const https=new URL('/v1/calendar.ics',worker).href;
  return {https,webcal:'webcal://'+worker.host+'/v1/calendar.ics'};
 }catch{return null;}
}
export function mountCalendarPreview(doc,win,settings){
 const urls=calendarPreviewUrls(win.location.href,new URL('./',import.meta.url),settings);
 if(!urls)return false;
 const panel=doc.getElementById('calendar-subscription'),open=doc.getElementById('open-calendar'),field=doc.getElementById('calendar-url'),copy=doc.getElementById('copy-calendar'),status=doc.getElementById('calendar-status');
 if(!panel||!open||!field||!copy||!status)return false;
 open.href=urls.webcal;field.value=urls.https;panel.hidden=false;status.textContent='Подписка на тестовые встречи не требует входа.';
 copy.onclick=async()=>{
  try{await win.navigator.clipboard.writeText(urls.https);status.textContent='Адрес скопирован.';}
  catch{field.focus();field.select();status.textContent='Адрес выделен. Скопируйте его вручную.';}
 };
 return true;
}
if(typeof window!=='undefined')mountCalendarPreview(document,window,config);
