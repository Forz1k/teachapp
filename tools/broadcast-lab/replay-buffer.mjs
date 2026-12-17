// Isolated video replay candidate. No network, persistence or private match data.
const kinds = new Set(['ace', 'block']);
const sideOK = side => side === 'ours' || side === 'theirs';
const finite = n => Number.isFinite(n) && n >= 0;
const eventKey = e => JSON.stringify([e?.type, e?.at, e?.side, e?.kind, e?.ending, e?.eventId]);
export const replayPolicy = Object.freeze({ preMs: 8000, postMs: 1000, maxAgeMs: 12000, cooldownMs: 10000 });

// Accept committed raw match-protocol events only, not public recent[] (no at).
// A trusted transport must normalize scorer time into the camera's clock domain.
export function createReplayTrigger({ toCameraTime, policy = replayPolicy } = {}) {
  if (typeof toCameraTime !== 'function') throw new TypeError('Clock mapping required');
  let match = null, previous = [], last = -Infinity, highWater = 0;
  return function observe({ matchId, events, now }) {
    if (typeof matchId !== 'string' || !matchId || !Array.isArray(events) || events.length > 5000 || !finite(now)) throw new TypeError('Invalid snapshot');
    const keys = events.map(eventKey);
    if (match !== matchId) { match = matchId; previous = keys; highWater = keys.length; last = -Infinity; return null; }
    const from = Math.max(previous.length, highWater);
    const append = previous.length <= keys.length && previous.every((key, i) => key === keys[i]);
    previous = keys; highWater = Math.max(highWater, keys.length);
    // Undo, correction, replacement and initial hydration never trigger a replay.
    if (!append || now - last < policy.cooldownMs) return null;
    for (let i = events.length - 1; i >= from; i--) {
      const e = events[i];
      if (e?.type !== 'rally' || !sideOK(e.side) || !(kinds.has(e.kind) || (e.kind === 'kill' && e.ending === 'clean'))) continue;
      if (typeof e.at !== 'string' || !Number.isFinite(Date.parse(e.at))) continue;
      const at = toCameraTime(Date.parse(e.at));
      if (!finite(at) || at > now || now - at > policy.maxAgeMs || at < policy.preMs) continue;
      last = now;
      return { matchId, eventIndex: i, side: e.side, kind: e.kind, start: at - policy.preMs, end: at + policy.postMs };
    }
    return null;
  };
}

// Independent, playable MediaRecorder blobs; never concatenate container bytes.
export class ReplayBuffer {
  #segments = [];
  #bytes = 0;
  #options;
  constructor({ retainMs = 45000, maxBytes = 32 * 1024 * 1024, maxGapMs = 150 } = {}) {
    if (![retainMs, maxBytes, maxGapMs].every(finite) || !retainMs || !maxBytes) throw new RangeError('Invalid buffer limits');
    this.#options = { retainMs, maxBytes, maxGapMs };
  }
  get size() { return this.#bytes; }
  get count() { return this.#segments.length; }
  clear() { this.#segments = []; this.#bytes = 0; }
  add({ start, end, blob }) {
    const last = this.#segments.at(-1);
    if (!finite(start) || !finite(end) || end <= start || !(blob instanceof Blob) || !blob.size || !blob.type.startsWith('video/') || (last && start < last.end)) throw new TypeError('Invalid or overlapping segment');
    if (blob.size > this.#options.maxBytes || end - start > this.#options.retainMs) { this.clear(); return false; }
    this.#segments.push({ start, end, blob }); this.#bytes += blob.size;
    while (this.#segments.length && (this.#bytes > this.#options.maxBytes || this.#segments[0].start < end - this.#options.retainMs)) {
      this.#bytes -= this.#segments.shift().blob.size;
    }
    return true;
  }
  select(start, end) {
    if (!finite(start) || !finite(end) || end <= start) throw new TypeError('Invalid replay window');
    const rows = this.#segments.filter(s => s.end > start && s.start < end);
    if (!rows.length || rows[0].start > start || rows.at(-1).end < end) return null;
    let cursor = start, gapMs = 0;
    const clips = [];
    for (const s of rows) {
      const gap = Math.max(0, s.start - cursor);
      gapMs += gap;
      if (gapMs > this.#options.maxGapMs) return null;
      clips.push({ blob: s.blob, fromMs: Math.max(0, start - s.start), toMs: Math.min(s.end, end) - s.start });
      cursor = s.end;
    }
    return { clips, gapMs, requestedMs: end - start };
  }
}

// One encoder at a time; a new recording produces a self-contained container.
// Segment timing uses a monotonic camera clock; real duration/gaps must be checked on iPhone.
export function startRecorder({ stream, buffer, Recorder = globalThis.MediaRecorder, clock = () => performance.timeOrigin + performance.now(), segmentMs = 4000, onError = () => {} }) {
  if (typeof Recorder !== 'function' || !(buffer instanceof ReplayBuffer) || !Number.isFinite(segmentMs) || segmentMs < 1000 || segmentMs > 10000) throw new TypeError('Unsupported recorder configuration');
  let active = true, recorder, timer, start, end, chunks;
  function stop() {
    active = false; clearTimeout(timer);
    if (recorder?.state === 'recording') { end = clock(); recorder.stop(); }
  }
  function fail(error) { if (!active) return; active = false; clearTimeout(timer); buffer.clear(); try { if (recorder?.state === 'recording') recorder.stop(); } catch {} onError(error); }
  function begin() {
    if (!active) return;
    try {
      recorder = new Recorder(stream, { videoBitsPerSecond: 1800000 });
      chunks = []; start = clock(); end = undefined;
      recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
      recorder.onerror = e => fail(e.error ?? new Error('Recorder error'));
      recorder.onstop = () => {
        if (!active) return; // stopped explicitly or failed; discard pending media
        try {
          if (end === undefined) throw new Error('Unexpected recorder stop');
          const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || '' });
          buffer.add({ start, end, blob });
          begin();
        } catch (error) { fail(error); }
      };
      recorder.start();
      timer = setTimeout(() => { try { end = clock(); recorder.stop(); } catch (error) { fail(error); } }, segmentMs);
    } catch (error) { fail(error); }
  }
  begin();
  return { stop, get active() { return active; } };
}
