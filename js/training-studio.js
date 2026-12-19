/* Training Studio: read-only catalogue adapters; never write private data here. */
const toneByCategory={attack:'attack',block:'block',serve:'serve',receive:'receive',defense:'defense',setting:'pass',warmup:'warm',games:'game',recovery:'rest',tactics:'game'};
export const trainingLevels={1:'Начальный',2:'Средний',3:'Продвинутый'};
export const trainingIntensities={low:'Низкая',medium:'Средняя',high:'Высокая'};
export const trainingTone=entry=>toneByCategory[entry?.catalogItem?.category]||null;
export function activityFor(e){
  if(e.category==='setting')return 'pass';
  if(e.category==='strength')return 'strength';
  if(e.category==='specific')return /прыж|скакал/i.test(e.title)?'jump':'other';
  if(e.category==='warmup'||e.category==='recovery')return 'other';
  return 'volley';
}
export function catalogEntries(data){
  const labels=new Map(data.categories.map(x=>[x.id,x.name]));
  return data.exercises.map(e=>({
    id:'training-'+e.id,name:e.title,category:e.category,categoryLabel:labels.get(e.category),
    activityId:activityFor(e),minutes:e.defaultMinutes,description:e.execution,
    equipment:e.equipment.join(', '),catalogItem:e,scene:data.scenes[e.sceneTemplate],
    featured:e.featured===true,featuredRank:e.featuredRank
  }));
}
const normalize=s=>String(s??'').toLocaleLowerCase('ru').replaceAll('ё','е').trim();
export function filterTrainingRows(rows,{query='',category='',featuredOnly=false,level=''}={}){
  const q=normalize(query);
  return rows.filter(r=>(!category||r.category===category)&&(!featuredOnly||r.featured)&&
    (!level||String(r.catalogItem?.level)===String(level))&&(!q||
    normalize([r.name,r.categoryLabel,r.description,r.equipment,r.catalogItem?.objective,r.catalogItem?.recognizedFormat].join(' ')).includes(q)))
    .sort((a,b)=>Number(!!b.featured)-Number(!!a.featured)||(a.featured&&b.featured?(a.featuredRank??Infinity)-(b.featuredRank??Infinity):0));
}
export function templatePlan(template,rows){
  const byId=new Map(rows.filter(r=>r.catalogItem).map(r=>[r.catalogItem.id,r]));
  if(!template||!Array.isArray(template.items)||!template.items.length)throw Error('Шаблон не найден');
  const items=template.items.map(i=>{
    const row=byId.get(i.exerciseId);
    if(!row||!Number.isInteger(i.minutes)||i.minutes<1)throw Error('Шаблон содержит недоступное упражнение');
    return {name:row.name,activityId:row.activityId,minutes:i.minutes,sourceId:row.id};
  });
  const total=items.reduce((n,i)=>n+i.minutes,0);
  if(total!==template.durationMinutes||total>600)throw Error('Проверьте длительность шаблона');
  return {name:template.title,minutes:total,exercises:items};
}
export function trainingSource(rows,item){
  if(!item)return null;
  const matches=rows.filter(r=>r.name===item.name&&r.activityId===item.activityId);
  return matches.find(r=>r.id===item.sourceId)||(matches.length===1?matches[0]:null);
}
export function participantNotice(entry,count){
  const limits=entry?.catalogItem?.participants;
  if(!limits||!Number.isInteger(count))return '';
  return count<limits.min||count>limits.max?'В составе '+count+'; пример рассчитан на '+limits.min+'–'+limits.max+'. Адаптируйте группы.':'';
}
export function liveSnapshot(items){
  if(!Array.isArray(items)||!items.length||items.some(x=>!String(x.name??'').trim()||!Number.isInteger(x.minutes)||x.minutes<1||x.minutes>600)||items.reduce((s,x)=>s+x.minutes,0)>600)
    throw Error('Заполните названия и длительность упражнений (до 600 минут)');
  return items.map(x=>({...x}));
}
export const remainingMs=(deadline,now)=>Math.max(0,deadline-now);
export const clockLabel=ms=>{const s=Math.ceil(Math.max(0,ms)/1000);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};

/** A strict workbench snapshot: no new keys or database schema changes. */
export function workExercise(entry){
  const e=entry.catalogItem;
  if(!e)throw Error('Требуется карточка каталога');
  const category=({warmup:'warmup',recovery:'cooldown',strength:'fitness',specific:'fitness',games:'games'})[e.category]||'volleyball';
  const description=[e.execution,'Цель: '+e.objective,'Акцент: '+e.coachingCue,'Критерий: '+e.successMetric,'Упростить: '+e.easier,'Усложнить: '+e.harder,'Безопасность: '+e.safety,'Методический черновик; проверить нагрузку.'].join('\n');
  return {id:'builtin-'+entry.id,kind:'exercise',name:entry.name,category,activityId:entry.activityId,minutes:entry.minutes,description,equipment:entry.equipment,level:e.level===1?'beginner':e.level===3?'advanced':'all'};
}
export async function loadTrainingWorkExercises(){
  const {default:data}=await import('./training-catalog-data.js');
  return filterTrainingRows(catalogEntries(data)).map(workExercise);
}
export function catalogTopicFromWorkId(id){
  return /^builtin-training-(attack|block|serve|receive|defense|setting|tactics|strength|specific|warmup|games|recovery)-\d+$/.exec(String(id))?.[1]||null;
}
