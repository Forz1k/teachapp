function mountViewer(initialModel) {
  let model = initialModel;
  const stadium = document.getElementById('standings');
  const results = document.getElementById('matches');
  const status = document.getElementById('status');
  const groups = { A: 'Группа А', B: 'Группа Б' };
  const date = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  function element(tag, value = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function standingsCard(group) {
    const block = element('section', '', 'group-card');
    const heading = element('h3', groups[group.group]);
    heading.id = 'group-' + group.group;
    const frame = element('div', '', 'table-scroll');
    frame.setAttribute('role', 'region');
    frame.setAttribute('aria-labelledby', heading.id);
    frame.tabIndex = 0;
    const table = element('table');
    table.setAttribute('aria-labelledby', heading.id);
    const head = table.createTHead().insertRow();
    [['№'], ['Команда'], ['И', 'Игры'], ['В', 'Победы'], ['П', 'Поражения'], ['Сеты', 'Партии'], ['Очки']]
      .forEach(([label, full]) => {
        const cell = element('th', label);
        cell.scope = 'col';
        if (full) cell.setAttribute('aria-label', full);
        head.append(cell);
      });
    const body = table.createTBody();
    for (const team of group.rows) {
      const row = body.insertRow();
      const name = element('th', team.name);
      if (team.own) row.className = 'own-team';
      name.scope = 'row';
      row.append(element('td', team.place), name, element('td', team.played),
        element('td', team.wins), element('td', team.losses),
        element('td', team.wonSets + ':' + team.lostSets), element('td', team.points));
    }
    frame.append(table);
    block.append(heading, frame);
    return block;
  }

  function matchCard(game) {
    const details = element('details');
    const summary = element('summary');
    const label = element('span', game.group ? groups[game.group] + ' · ' : '', 'match-caption');
    const time = element('time', date.format(new Date(game.date + 'T12:00:00Z')));
    time.dateTime = game.date;
    label.append(time);
    const line = element('span', '', 'match-score');
    line.append(element('span', game.homeName), element('strong', game.homeSets + ':' + game.awaySets), element('span', game.awayName));
    summary.append(label, line);
    const sets = element('ol', '', 'sets');
    sets.setAttribute('aria-label', 'Счёт по партиям');
    game.sets.forEach(([a, b], i) => {
      const set = element('li');
      set.append(element('small', 'Сет ' + (i + 1)), element('strong', a + ':' + b));
      sets.append(set);
    });
    details.append(summary, sets);
    return details;
  }

  function show(selected) {
    const include = item => selected === 'all' || selected === item.group;
    const standings = model.standings.filter(include);
    const matches = model.archiveGrouped === false ? model.archive : model.archive.filter(include);
    stadium.replaceChildren(...standings.map(standingsCard));
    results.replaceChildren(...matches.map(matchCard));
    if (!standings.length) stadium.append(element('p', 'В этой группе нет команд.', 'empty'));
    if (!matches.length) results.append(element('p', 'В этой группе нет завершённых матчей.', 'empty'));
    status.textContent = 'Групп: ' + standings.length + ' · Матчей в архиве: ' + matches.length;
  }

  document.querySelectorAll('input[name=group]').forEach(radio =>
    radio.addEventListener('change', () => { if (radio.checked) show(radio.value); }));
  const redraw = () => show(document.querySelector('input[name=group]:checked').value);
  redraw();
  return next => { model = next; redraw(); };
}
