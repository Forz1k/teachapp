// Local-only capture controller. No signaling, upload or persistent storage.
export function createCameraController({mediaDevices, preview, buffer, startRecorder, Recorder, onState = () => {}, isVisible = () => true}) {
  if (!preview || typeof buffer?.clear !== 'function' || typeof startRecorder !== 'function') throw new TypeError('Invalid camera dependencies');
  let generation = 0, stream = null, recording = null, listeners = [], status = 'idle';
  const publish = (next, detail = '') => { status = next; onState({status:next,detail}); };
  function release(s) {
    for (const track of s?.getTracks() ?? []) { try { track.stop(); } catch {} }
  }
  function stop(reason = '', next = 'idle') {
    generation++;
    const old = recording; recording = null;
    for (const [track, fn] of listeners) track.removeEventListener('ended',fn);
    listeners = [];
    try { old?.stop(); } catch {}
    release(stream); stream = null;
    try { preview.pause(); } catch {}
    preview.srcObject = null; buffer.clear();
    publish(next,reason);
  }
  async function start({confirmed = false} = {}) {
    if (status === 'requesting' || status === 'recording') return false;
    if (!confirmed || !isVisible()) { publish('error','consent-or-visibility'); return false; }
    if (typeof mediaDevices?.getUserMedia !== 'function' || typeof Recorder !== 'function') { publish('error','unsupported'); return false; }
    const token = ++generation;
    buffer.clear(); publish('requesting');
    try {
      const acquired = await mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}}});
      if (token !== generation) { release(acquired); return false; }
      stream = acquired;
      if (!isVisible() || !stream.getVideoTracks().some(t=>t.readyState==='live')) { stop('camera-unavailable','error'); return false; }
      for (const track of stream.getTracks()) {
        const ended = () => { if (token === generation) stop('track-ended','error'); };
        track.addEventListener('ended',ended); listeners.push([track,ended]);
      }
      preview.muted = true; preview.playsInline = true; preview.srcObject = stream;
      await preview.play();
      if (token !== generation) return false;
      if (!isVisible()) { stop('hidden'); return false; }
      const candidate = startRecorder({stream,buffer,Recorder,onError:()=>{if(token===generation)stop('recorder-failed','error');}});
      if (token !== generation) { try {candidate.stop();} catch {} return false; }
      recording = candidate;
      if (!recording.active) { stop('recorder-inactive','error'); return false; }
      publish('recording'); return true;
    } catch (error) {
      if (token === generation) stop(error?.name === 'NotAllowedError' ? 'permission-denied' : 'camera-failed','error');
      return false;
    }
  }
  function visibilityChanged() { if (!isVisible() && (status==='requesting' || status==='recording')) stop('hidden'); }
  return {start,stop,visibilityChanged,get status(){return status;}};
}
