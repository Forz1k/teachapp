/* Spectator copy. Selection belongs to an event, never to a redraw or viewer. */
const rallyLines={
 ace:{
  ours:['Подача сделала своё дело.','С линии подачи сразу в счёт.','Мяч введён в игру, а очко уже за нами.','Подача снова задаёт тон.'],
  theirs:['Подача соперника принесла очко.','На приёме ждём следующую подачу.','Соперник забирает очко подачей.'],
 },
 block:{
  ours:['У сетки плотно: дорога закрыта.','Наш блок читает атаку.','Стена на месте, очко за нами.','У сетки всё решили вовремя.'],
  theirs:['Соперник закрыл направление у сетки.','В этом розыгрыше блок оказался точнее атаки.','У сетки очко на стороне соперника.'],
 },
 clean:{
  ours:['Мяч в свободной зоне. Защита не успела.','Нашли свободное место и не промахнулись.','Точно в площадку, без касания защиты.','Удар туда, где никого не оказалось.'],
  theirs:['Соперник нашёл свободную зону.','В этот раз мяч лёг между защитниками.','Удар пришёлся туда, где не было страховки.'],
 },
 kill:{
  ours:['Наши довели атаку до очка.','Розыгрыш закрыт нашей атакой.','Атака приносит нам очко.'],
  theirs:['Соперник завершает розыгрыш атакой.','В этот раз соперник пробил защиту.','Атака на той стороне принесла очко.'],
 },
 tip:{
  ours:['Не силой, а точностью.','Мягкое касание, твёрдое очко.','Наши сменили темп и выиграли розыгрыш.'],
  theirs:['Соперник выиграл розыгрыш точной скидкой.','Мягкое касание меняет счёт.','Скидка застала защиту врасплох.'],
 },
 point:{
  ours:['Очко в нашу копилку.','Двигаем счёт в свою пользу.','Наши забирают этот розыгрыш.','Ещё одно очко на нашей стороне.'],
  theirs:['Это очко уходит сопернику.','Следующий розыгрыш всё ещё впереди.','Соперник добавляет очко.'],
 },
 set:{
  ours:['Партию забрали. Дальше с тем же настроем.','Эта партия за нами.','Поставили точку в партии.'],
  theirs:['Партию забирает соперник.','В этой партии соперник оказался сильнее.','Партия завершена в пользу соперника.'],
 },
 match:{
  ours:['Финальный свисток. Победа за нами!','Матч наш. Отличная работа команды!','Победная точка поставлена.'],
  theirs:['Матч завершён в пользу соперника.','Финальный свисток: победа у соперника.','Соперник забирает матч.'],
 },
 tie:{
  ours:['Наши сравняли. Счёт равный, розыгрыш за розыгрышем.','Сравняли счёт. Теперь важно забрать следующий мяч.','Теперь на табло равенство.'],
  theirs:['Соперник сравнял, впереди новый розыгрыш.','Счёт снова равный.','Пока никто не впереди.'],
 },
 lead:{
  ours:['Вышли вперёд. Теперь удержать темп.','Наши перехватывают лидерство.','Перевес снова на нашей стороне.'],
  theirs:['Соперник забирает лидерство.','На табло впереди соперник.','На этот раз соперник перехватывает лидерство.'],
 },
 streak:{
  ours:['Наши поймали ритм.','Серия продолжается. Сохраняем темп.','Команда развивает удачный отрезок.'],
  theirs:['Соперник развил серию. Пора вернуть подачу.','У соперника удачный отрезок.','Нужно прервать серию соперника.'],
 },
};

const errorLines={
 ours:['Соперник ошибается. Очко и подача у наших.','Очко за нами после ошибки соперника.','Эту возможность соперник не использовал.'],
 theirs:['Ошибка стоит нам очка. Дальше новый розыгрыш.','Очко у соперника после нашей ошибки.','Соперник получает очко. Надо вернуть мяч.'],
};
const errorKinds=new Set(['serveError','attackError','receiveError','defenseError','setError','netError','otherError']);

/** Context is derived from already verified public notes, never guessed from
 * a hardcoded point target or an isolated score without a rally sequence. */
function contextualVariant(kind,notes){
 if(kind==='set'||kind==='match')return kind;
 if(notes.includes('Смена лидера'))return 'lead';
 if(notes.includes('Счёт сравнялся'))return 'tie';
 if(notes.some(note=>typeof note==='string'&&note.startsWith('Серия:')))return 'streak';
 return null;
}

const timeoutLines={
 ours:['Короткая пауза, чтобы собраться и вернуться в игру.','Берём паузу. Следующий розыгрыш может задать новый темп.','Время сверить план и вернуться на площадку.','Пауза для подсказок: скоро снова в игру.'],
 theirs:['Соперник берёт паузу. Нашим важно не потерять темп.','Игра на паузе, но настрой сохраняем.','Соперник берёт время на разговор. Наши готовы к продолжению.','Пауза у соперника. Посмотрим, каким будет следующий розыгрыш.'],
 pressure:[
  n=>'Наши взяли '+n+' очков подряд. Поможет ли сопернику пауза?',
  n=>n+' очков подряд за нами, и соперник останавливает игру. Сумеет ли он сбить темп?',
  n=>'После '+n+' очков подряд у наших соперник жмёт на паузу. Проверим, сработает ли.',
  n=>n+' очков кряду за нами. Перерыв у соперника, а инициатива пока у наших.',
  n=>'Соперник взял паузу после нашей серии из '+n+' очков. Сумеем продолжить?',
 ],
};

function pick(lines,seed){
 // FNV-1a plus final avalanche for nearby scores and timestamps.
 let h=2166136261;
 for(const c of JSON.stringify(seed))h=Math.imul(h^c.codePointAt(0),16777619);
 h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);
 return lines[((h^(h>>>16))>>>0)%lines.length];
}
const isSide=side=>side==='ours'||side==='theirs';

export function rallyCommentaryVariant({matchId,set,score,kind,side,cleanAttack,notes=[],eventKind=kind,actor}={}){
 if(!isSide(side))return null;
 const context=contextualVariant(kind,Array.isArray(notes)?notes:[]);
 const verifiedError=errorKinds.has(eventKind)&&isSide(actor)&&actor!==side;
 const variant=context||(kind==='kill'&&cleanAttack===true?'clean':verifiedError?'error':kind);
 const choices=variant==='error'?errorLines[side]:Object.hasOwn(rallyLines,variant)?rallyLines[variant][side]:rallyLines.point[side];
 return pick(choices,[matchId,set,score,variant,side]);
}

export function timeoutCountLabel(remaining){
 if(!Number.isInteger(remaining)||remaining<0||remaining>5)return '';
 if(remaining===0)return 'В этой партии тайм-аутов больше нет.';
 return 'В этой партии '+(remaining===1?'остался 1 тайм-аут.':'осталось '+remaining+' тайм-аут'+(remaining===5?'ов.':'а.'));
}

export function timeoutCommentary({matchId,set,startedAt,side,team,opponent,remaining,ourStreak}={}){
 if(!isSide(side))return null;
 const name=(side==='ours'?team:opponent)||(side==='ours'?'Наша команда':'Соперник');
 const pressure=side==='theirs'&&Number.isSafeInteger(ourStreak)&&ourStreak>=5;
 const selection=pick(pressure?timeoutLines.pressure:timeoutLines[side],[matchId,set,startedAt,side]);
 const note=pressure?selection(ourStreak):selection;
 return {headline:'Тайм-аут: '+name,detail:[timeoutCountLabel(remaining),note].filter(Boolean).join(' ')};
}
