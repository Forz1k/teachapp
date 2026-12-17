// Isolated coordinator. Authentication and event identity validation are supplied by the caller.
// A session identity must uniquely bind the match and its authorized lease.
export function createReplayCoordinator({buffer, isCurrent, timeoutMs = 7000} = {}) {
  if (typeof buffer?.select !== 'function' || typeof isCurrent !== 'function' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError('Invalid coordinator configuration');
  let session = null, pending = null, watermark = -1, lastNow = -Infinity;
  function reset(nextSession) {
    if (typeof nextSession !== 'string' || !nextSession || nextSession === session) throw new TypeError('New session identity required');
    session = nextSession; pending = null; watermark = -1; lastNow = -Infinity;
  }
  function time(now) {
    if (!Number.isFinite(now) || now < 0 || now < lastNow) throw new RangeError('Invalid or non-monotonic camera time');
    lastNow = now;
  }
  function valid(request) {
    return isCurrent(request) === true;
  }
  function submit(request, now) {
    time(now);
    if (!session || request?.session !== session || typeof request.matchId !== 'string' || !request.matchId || !Number.isSafeInteger(request.eventIndex) || request.eventIndex < 0 || !Number.isFinite(request.start) || !Number.isFinite(request.end) || request.start < 0 || request.end <= request.start || request.start > now || typeof request.eventKey !== 'string' || !request.eventKey) return false;
    if (request.eventIndex <= watermark || now >= request.end + timeoutMs || !valid(request)) return false;
    watermark = request.eventIndex;
    pending = {request: Object.freeze({...request}), deadline: request.end + timeoutMs};
    return true;
  }
  function poll(now) {
    time(now);
    if (!pending) return {status:'idle'};
    const {request, deadline} = pending;
    if (now >= deadline || !valid(request)) {
      pending = null;
      return {status:'discarded', reason: now >= deadline ? 'expired' : 'invalidated'};
    }
    if (now < request.end) return {status:'waiting'};
    const media = buffer.select(request.start, request.end);
    if (!media) return {status:'waiting'};
    pending = null;
    return {status:'ready', request, media};
  }
  function cancel() { pending = null; }
  // The consumer must check this again immediately before playback/publication.
  function canPresent(request) { return session !== null && request?.session === session && request.eventIndex === watermark && valid(request); }
  return {reset, submit, poll, cancel, canPresent};
}
