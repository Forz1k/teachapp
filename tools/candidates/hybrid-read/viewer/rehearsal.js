const button = document.getElementById('retry-source');
const message = document.getElementById('source-state');
const update = mountViewer(MODEL);
const loadSource = async source => {
  const response = await fetch('/' + source, {
    method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
    signal: AbortSignal.timeout(28000),
  });
  if (response.status !== 200 || !response.body ||
      !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel();
    return null;
  }
  const length = Number(response.headers.get('content-length'));
  if (!Number.isSafeInteger(length) || length < 1 || length > 262144) {
    await response.body.cancel(); return null;
  }
  const data = new Uint8Array(length);
  const stream = response.body.getReader();
  let offset = 0;
  try {
    while (true) {
      const { value, done } = await stream.read();
      if (done) return offset === length ? data : null;
      if (offset + value.byteLength > length) { await stream.cancel(); return null; }
      data.set(value, offset);
      offset += value.byteLength;
    }
  } finally { stream.releaseLock(); }
};
const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  octet => octet.toString(16).padStart(2, '0')).join('');

button.addEventListener('click', async () => {
  button.disabled = true;
  message.textContent = 'Проверяю источник…';
  try {
    const decision = await chooseVerifiedViewer(EXPECTED, loadSource, digest);
    message.dataset.source = decision.source;
    if (decision.model) update(decision.model);
    else update({ archive: [], standings: [], archiveGrouped: false });
    message.textContent = {
      candidate: 'Тестовый ответ совпал со снимком.',
      baseline: 'Тестовый ответ отклонён. Данные заново прочитаны из Firebase.',
      unavailable: 'Нет подтверждённых данных. Таблица и архив скрыты.',
    }[decision.source];
  } finally { button.disabled = false; }
});
