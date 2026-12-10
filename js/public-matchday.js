import {localDay} from './public-portal.js';
import {archiveSeason, opponentHistory, resultLink} from './public-archive.js';

export function homeEdition(state, now) {
 const game = state.result || state.match;
 if (state.preMatch) return 'matchday';
 if (game && ['live', 'break'].includes(game.status)) return 'live';
 if (game) {
  const day = game.id.startsWith('result_') ? new Date(game.startedAt).toISOString().slice(0, 10) : localDay(game.startedAt);
  return day === localDay(now) ? 'final' : 'club';
 }
 return state.next && localDay(state.next.startAt) === localDay(now) ? 'matchday' : 'club';
}

function action(el, text, href) {
 const link = el('a', 'day-action', text);
 link.href = href;
 return link;
}

export function dressHomeHero(hero, {el, state, edition, team, past, href, fixtureHref, connectionLabel, now, rehearsal=false}) {
 const cover = hero.querySelector('.match-cover');
 const board = hero.querySelector('.board-body');
 const lineup = hero.querySelector('.teams');
 const game = state.result || state.match;
 const opponent = state.preMatch?.opponent || state.next?.opponent || game?.opponent;
 const season = archiveSeason(now);
 const copy = el('div', 'day-copy');
 const tag = edition === 'live' ? connectionLabel : edition === 'final' ? 'Итог игрового дня' :
  edition === 'matchday' ? 'День матча' : 'Сезон ' + season + '/' + String(season + 1).slice(-2);
 const oldTitle = cover.querySelector('h1')?.textContent;
 const title = state.preMatch ? oldTitle : edition === 'matchday' && state.mode !== 'waiting' ? 'Сегодня играем' :
  edition === 'club' && game && !state.next ? team : oldTitle;
 const label = el('p', 'day-label', rehearsal ? 'Тестовый матч · '+tag : edition==='live'&&tag==='На связи'?'':tag);
 const badge = hero.querySelector('.status-pill');
 if (state.next && state.mode === 'upcoming' && edition === 'matchday' && badge) badge.textContent = 'Следующий матч';
 if (edition === 'live' && badge) label.prepend(badge);
 copy.append(label, el('h1', '', title));
 const detail = cover.querySelector('.cover-detail, .broadcast-date');
 if (detail && edition!=='live' && (edition !== 'club' || state.next || !game)) copy.append(detail);
 if (!rehearsal && game && edition !== 'club') {
  const matchLink=action(el,edition==='final'?'Протокол матча':'В матч-центр',resultLink(href,game));
  if(edition==='live')hero.querySelector('.board-actions')?.prepend(matchLink);else copy.append(matchLink);
 }
 else if (state.next) copy.append(action(el, 'Карточка встречи', fixtureHref(state.next.id)));
 else if (state.preMatch?.scheduledId) copy.append(action(el, 'Карточка встречи', fixtureHref(state.preMatch.scheduledId)));
 else if (!rehearsal && game) copy.append(action(el, 'Последний результат · '+game.opponent+' '+game.setsWon.ours+':'+game.setsWon.theirs, resultLink(href, game)));

 const stage = el('div', 'day-stage');
 if (edition === 'club' && !state.next && !state.preMatch) {
  const rows = past.filter(row => archiveSeason(row.startedAt) === season);
  if (rows.length) {
   stage.append(el('div', 'day-stage-head', 'Команда в сезоне'), el('div', 'day-season', null,
    el('div', '', null, el('strong','',rows.length),el('span','','Матчи')),
    el('div', '', null, el('strong','',rows.filter(row=>row.setsWon.ours>row.setsWon.theirs).length),el('span','','Победы'))));
  }
  lineup?.remove();
  board?.querySelector('.sets')?.remove();
  board?.querySelector('.board-meta')?.remove();
 } else if (opponent && lineup) {
  const heading = el('div', 'day-stage-head');
  const status = badge?.parentNode === label ? null : badge;
  const caption = hero.querySelector('.board-meta .board-caption') || (edition === 'live' && board?.querySelector('.board-caption'));
  if (status) heading.append(status);
  if (caption) heading.append(caption);
  if (edition === 'club' && game) heading.append(el('span', 'board-caption', 'Последний результат'));
  if (heading.childElementCount) stage.append(heading);
  stage.append(lineup);
  const strip = hero.querySelector('.countdown-row, .sets');
  if(edition==='live')strip?.querySelector('.current')?.remove();
  if (strip?.childElementCount) stage.append(strip); else strip?.remove();
 }
 cover.className = 'match-cover day-cover';
 cover.replaceChildren(copy);
 if (stage.childElementCount) cover.append(stage);
 hero.classList.add('matchday-home');
 hero.dataset.edition = edition;
 // Keep the existing share, calendar, poster and TV controls in the same card.
 for (const empty of board?.querySelectorAll('.board-meta:empty') || []) empty.remove();
 if (board && !board.textContent.trim()) board.remove();

 if (opponent && (state.next || state.preMatch)) {
  const normalize = name => name.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('ru');
  const series = opponentHistory(past).find(group => normalize(group.opponent) === normalize(opponent));
  const history = el('div', 'day-history', null, el('strong', '', 'Очные встречи'));
  if (series) {
   history.append(el('span', '', 'Победы ' + series.win + ' · Поражения ' + series.loss + (series.draw ? ' · Ничьи ' + series.draw : '')));
   const last = series.rows[0];
   history.append(action(el, 'Последняя игра ' + last.setsWon.ours + ':' + last.setsWon.theirs, resultLink(href, last)));
  } else history.append(el('span', '', 'В опубликованном архиве встреч пока нет.'));
  hero.append(history);
 }
 return hero;
}

export function editionNews(el, news, openNews) {
 if (!news?.length) return null;
 const latest = news[0];
 const section = el('section', 'card day-news');
 const title = el('h2', '', latest.title);
 const time = el('time', '', latest.date.split('-').reverse().join('.'));
 time.dateTime = latest.date;
 const more = el('button', 'archive-link', 'Все новости');
 more.type = 'button';
 more.onclick = openNews;
 section.append(el('div', 'day-news-meta', null, el('span', '', 'Новости команды'), time),
  title, el('p', 'day-excerpt', latest.body), more);
 return section;
}

export function homeMoment(match, team) {
 if (!match) return null;
 const mark = match.spotlight;
 if (mark?.kind === 'mvp' && match.status === 'finished') {
  const winners = [[team,mark.ours],[match.opponent,mark.theirs]].filter(([,n])=>Number.isInteger(n));
  if (winners.length) return {key:match.id+'/mvp', title:'MVP матча', detail:winners.map(([name,n])=>name+' · №'+n).join(' / ')};
 }
 if (match.status !== 'live') return null;
 if (mark?.kind === 'point') {
  const sides=[mark.ours&&team, mark.theirs&&match.opponent].filter(Boolean);
  return {key:[match.id,match.set,'point',mark.at].join('/'), title:'Матчбол', detail:sides.join(' / ')};
 }
 // Five is the maximum published match length. Earlier deciding sets require the official format.
 if (mark?.kind === 'decider' || (match.set===5 && match.setsWon.ours===2 && match.setsWon.theirs===2 &&
     match.sets.length===4 && match.sets.every(s=>s.ours!==s.theirs) && match.sets.filter(s=>s.ours>s.theirs).length===2)) {
  return {key:match.id+'/'+match.set+'/decider', title:'Решающая партия', detail:'Партия '+match.set};
 }
 return null;
}
