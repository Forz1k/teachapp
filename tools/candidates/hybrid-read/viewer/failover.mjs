/** Isolated rehearsal only. Both responses must match the pinned whole snapshot. */
export async function chooseVerifiedViewer(expected, read, sha256) {
  async function tryRead(source) {
    try {
      const bytes = await read(source);
      if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > 262144 ||
          await sha256(bytes) !== expected) return null;
      const model = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      return model?.schema === 'teachapp-published-viewer-v1' &&
        Array.isArray(model.archive) && Array.isArray(model.standings) ? model : null;
    } catch { return null; }
  }
  const candidate = await tryRead('candidate');
  if (candidate) return { source: 'candidate', model: candidate };
  const baseline = await tryRead('baseline');
  return baseline ? { source: 'baseline', model: baseline } : { source: 'unavailable', model: null };
}
