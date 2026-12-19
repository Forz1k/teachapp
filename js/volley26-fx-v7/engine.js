import { CATALOG, LEVELS, MODES, PRIORITY, duration } from "./catalog.js";
const integer = (n) => Number.isSafeInteger(n) && n >= 0;
const idstr = (n) => typeof n === "string" && n.length > 0 && n.length <= 160;
const score = (s) =>
  Array.isArray(s) && s.length === 2 && s.every(integer) ? [...s] : null;
// No statistics mutation, no point calculation. The authoritative host owns these.
export function normalize(raw) {
  if (
    !raw ||
    !idstr(raw.id) ||
    !idstr(raw.matchId) ||
    !integer(raw.version) ||
    !integer(raw.sequence) ||
    !Object.hasOwn(CATALOG, raw.type)
  )
    throw Error("Invalid event envelope");
  if (raw.type === "streak" && !Object.hasOwn(LEVELS, raw.streak))
    throw Error("Unsupported streak level");
  if (raw.type === "mvp" && raw.matchStatus !== "finished")
    throw Error("MVP requires finished match");
  const persons = (raw.players || []).map((p) => {
    if (!integer(p.number) || p.number < 1 || p.number > 999)
      throw Error("Invalid number");
    return { number: p.number, profile: idstr(p.profile) ? p.profile : null };
  });
  if (persons.length > 2) throw Error("Too many players");
  if (CATALOG[raw.type].kind !== "team" && !persons.length)
    throw Error("Player required");
  if (raw.type === "doubleBlock" && persons.length !== 2)
    throw Error("Two blockers required");
  if (raw.type === "doubleBlock" && persons[0].number === persons[1].number)
    throw Error("Two different blockers required");
  return {
    id: raw.id,
    matchId: raw.matchId,
    version: raw.version,
    sequence: raw.sequence,
    type: raw.type,
    rallyId: idstr(raw.rallyId) ? raw.rallyId : raw.id,
    team:
      typeof raw.team === "string" ? raw.team.slice(0, 100) : "Гимназия №26",
    players: persons,
    score: score(raw.score),
    sets: score(raw.sets),
    setScores: Array.isArray(raw.setScores)
      ? raw.setScores.map(score).filter(Boolean).slice(0, 5)
      : [],
    streak: raw.streak,
    leaders:raw.leadersConfirmed===true&&Array.isArray(raw.leaders)?[0,1,2,3].map(i=>raw.leaders[i]===true):[],
    progress:raw.type==='comeback'?verifiedProgress(raw.progress,raw.score):[],
    stats:
      raw.stats &&
      ["points", "attackKills", "aces", "blocks"].map((k) =>
        integer(raw.stats[k]) ? raw.stats[k] : null,
      ),
    matchStatus: raw.matchStatus,
  };
}
export function verifiedProgress(points,end){
 if(!Array.isArray(points)||!score(end)||points.length<2||points.length>30)return []
 const rows=points.map(score);if(rows.some(p=>!p))return []
 if(rows.at(-1).join()!==end.join()||end[0]<=end[1])return []
 for(let j=1;j<rows.length;j++){
 const dx=rows[j][0]-rows[j-1][0],dy=rows[j][1]-rows[j-1][1]
 if(dx<0||dy<0||dx+dy!==1)return []
 }
 const from=rows.findIndex(([a,b])=>a<b)
 return from<0?[]:rows.slice(from)
}
const awardKind = bundle => bundle.events.some(e => e.type === "matchWin")
  ? "matchWin" : bundle.events.some(e => e.type === "mvp") ? "mvp" : null;
export class Engine {
  constructor({
    renderer,
    permission,
    sound,
    clock = () => performance.now(),
    raf = (cb) => requestAnimationFrame(cb),
    caf = (id) => cancelAnimationFrame(id),
    onState = () => {},
    mode = "Standard",
    maxQueue = 12,
    coalesceMs = 180,
    maxDelay = 6000,
  } = {}) {
    if (!renderer || !Object.hasOwn(MODES, mode))
      throw Error("Renderer and valid quality required");
    Object.assign(this, {
      renderer,
      permission,
      sound,
      clock,
      raf,
      caf,
      onState,
      mode,
      maxQueue,
      coalesceMs,
      maxDelay,
    });
    this.queue = [];
    this.seen = new Map();
    this.history = new Map();
    this.streaks = new Set();
    this.cursor = -1;
    this.active = null;
    this.matchId = null;
    this.frame = null;
    this.timer = null;
    this.dead = false;
    this.muted = true;
  }
  connect({ matchId, sequence = -1 }) {
    if (!idstr(matchId) || !Number.isSafeInteger(sequence) || sequence < -1)
      throw Error("Invalid snapshot");
    this.stop();
    if (this.matchId !== matchId) {
      this.seen.clear();
      this.history.clear();
      this.streaks.clear();
      this.cursor = -1;
    }
    this.matchId = matchId;
    this.cursor = Math.max(this.cursor, sequence);
    this.renderer.clear();
  }
  ingest(raw) {
    if (this.dead) return false;
    const e = normalize(raw);
    if (e.matchId !== this.matchId) return false;
    const prev = this.seen.get(e.id);
    if (prev && e.version <= prev.version) return false;
    if (!prev && e.sequence <= this.cursor) return false;
    if (prev && (prev.cancelled || e.sequence !== prev.sequence)) return false;
    if (e.type === "save" && raw.rallyEnded !== true) return false;
    const old = this.history.get(e.id);
    if (old && old.rallyId !== e.rallyId) return false;
    if (
      !prev &&
      e.type === "streak" &&
      this.streaks.has(e.rallyId + ":" + e.streak)
    )
      return false;
    if (
      !prev &&
      [...this.history.values()].some(
        (x) => x.rallyId === e.rallyId && x.type === e.type,
      )
    )
      return false;
    // A corrected event replaces queued/active data; never replay completed events automatically.
    this.seen.set(e.id, { version: e.version, sequence: e.sequence });
    this.cursor = Math.max(this.cursor, e.sequence);
    this.history.set(e.id, e);
    if (!this.active && !this.queue.length) this.renderer.prepare?.(e, this.mode);
    if (this.history.size > 512)
      this.history.delete(this.history.keys().next().value);
    if (this.seen.size > 1024) this.seen.delete(this.seen.keys().next().value);
    if (prev) {
      const bundle = this.queue.find((q) =>
        q.events.some((x) => x.id === e.id),
      );
      if (bundle) {
        bundle.events = bundle.events.map((x) => (x.id === e.id ? e : x));
        return true;
      }
      if (this.active?.bundle.events.some((x) => x.id === e.id)) {
        const b = this.active.bundle;
        b.events = b.events.map((x) => (x.id === e.id ? e : x));
        this.replace(b);
        return true;
      }
      return false;
    }
    if (e.type === "streak") this.streaks.add(e.rallyId + ":" + e.streak);
    if (this.streaks.size > 512)
      this.streaks.delete(this.streaks.values().next().value);
    let bundle = this.queue.find((q) => q.rallyId === e.rallyId);
    if (bundle) {
      bundle.events.push(e);
      return true;
    }
    // Late companions are displayed in a compact chip during the current effect.
    if (this.active?.bundle.rallyId === e.rallyId) {
      this.active.bundle.events.push(e);
      const composed = this.compose(this.active.bundle.events);
      if (composed.main.id !== this.active.main.id) {
        const b = this.active.bundle;
        this.replace(b);
      } else {
        this.active.extra = composed.extras;
        this.refreshPeople(this.active);
      }
      return true;
    }
    if (
      [...this.history.values()].some(
        (x) => x.id !== e.id && x.rallyId === e.rallyId,
      ) &&
      !this.queue.some((q) => q.rallyId === e.rallyId)
    )
      return false;
    const incoming = { rallyId: e.rallyId, events: [e], at: this.clock() };
    const priority = awardKind(incoming);
    if (priority) this.queue = this.queue.filter(q => awardKind(q) !== priority);
    this.queue.push(incoming);
    if (this.queue.length > this.maxQueue) {
      const oldestOrdinary = this.queue.findIndex(q => !awardKind(q));
      if (oldestOrdinary !== -1) this.queue.splice(oldestOrdinary, 1);
    }
    this.schedule();
    return true;
  }
  compose(events) {
    let ordered = [...events].sort(
      (a, b) => PRIORITY[b.type] - PRIORITY[a.type],
    );
    return { main: ordered[0], extras: ordered.slice(1) };
  }
  schedule() {
    if (this.active || this.timer || this.dead || !this.queue.length) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const now = this.clock();
      this.queue = this.queue.filter(q =>
        now - q.at <= (awardKind(q) ? Math.max(this.maxDelay, 14000) : this.maxDelay));
      if (this.active || !this.queue.length) return;
      let index = this.queue.findIndex(q => awardKind(q) === "matchWin");
      if (index === -1) index = this.queue.findIndex(q => awardKind(q) === "mvp");
      const next = this.queue.splice(Math.max(0, index), 1)[0];
      // The final or award supersedes behind-the-score ordinary scenes.
      if (awardKind(next)) this.queue = this.queue.filter(q => awardKind(q) || q.at > next.at);
      this.start(next);
    }, this.coalesceMs);
  }
  replace(bundle) {
    const a = this.active,
      { main, extras } = this.compose(bundle.events);
    if (main.type !== a.main.type) {
      this.finish();
      this.start(bundle,true);
      return;
    }
    a.main = main;
    a.extra = extras;
    this.refreshPeople(a);
    this.paint(a, this.clock());
  }
  start(bundle, silent = false) {
    this.renderer.prepare?.(this.compose(bundle.events).main, this.mode);
    const { main, extras } = this.compose(bundle.events);
    this.renderer.resize(this.mode);
    const critical = awardKind(bundle) !== null;
    const active = {
      mode: this.mode,
      critical,
      waitUntil: critical && ['Standard','Cinematic'].includes(this.mode) &&
        this.renderer.hasPlate && !this.renderer.hasPlate(main) ? this.clock()+1400 : 0,
      bundle,
      main,
      extra: extras,
      start: this.clock(),
      end: duration(main, this.mode),
      people: new Map(),
      sessions: [],
      generation: 0,
    };
    this.active = active;
    this.refreshPeople(active);
    if(!silent)this.sound?.play(main.type, {
      muted: this.muted,
      volume: this.volume ?? 0.6,
      streak: main.streak,
    });
    this.onState({ status: "playing", id: main.id, type: main.type });
    this.tick(this.clock());
  }
  refreshPeople(a) {
    a.generation++;
    const generation = a.generation;
    a.sessions.forEach((x) => x.stop());
    a.sessions = [];
    a.people.clear();
    for (const e of [a.main, ...a.extra])
      for (const p of e.players) {
        const key = p.profile || "#" + p.number;
        if (a.people.has(key)) continue;
        a.people.set(key, {
          number: p.number,
          name: "Игрок №" + p.number,
          photo: null,
        });
        if (this.permission && p.profile)
          a.sessions.push(
            this.permission.watch(p, (v) => {
              if (this.active !== a || a.generation !== generation) return;
              a.people.set(key, v);
              this.paint(a, this.clock());
            }),
          );
      }
  }
  paint(a, now) {
    if (this.active !== a) return;
    let t = Math.max(0, (now - a.start) / 1000);
    this.renderer.draw({
      event: a.main,
      extras: a.extra,
      people: a.people,
      time: t,
      mode: a.mode,
      duration: a.end,
    });
  }
  tick(now) {
    let a = this.active;
    if (!a) return;
    // Keep an official ending in its own bounded buffer, not competing with
    // earlier replay frames. Never delay the published scoreboard.
    if(a.waitUntil){
      if(now<a.waitUntil&&!this.renderer.hasPlate?.(a.main)){
        this.frame=this.raf(t=>this.tick(t));return;
      }
      a.waitUntil=0;a.start=now;
    }
    if ((now - a.start) / 1000 >= a.end) {
      this.finish();
      this.schedule();
      return;
    }
    const softwarePlate=this.renderer.capped===true;
    if (
      a.lastPaint === undefined ||
      now - a.lastPaint >= 1000 / (a.slowCadence ? 12 : softwarePlate ? 20 : MODES[a.mode].fps) - 1
    ) {
      this.paint(a, now);
      a.lastPaint = now;
    }
    if(this.active!==a)return
    if(a.previous!==undefined&&!a.slowCadence&&['Standard','Cinematic'].includes(a.mode)){
      const late=now-a.previous>(softwarePlate?165:Math.max(51,2100/MODES[a.mode].fps));
      a.slow=late?(a.slow||0)+1:0;
      if(a.slow>=6){
        if(a.critical){
          a.slowCadence=true;
        }else{
          // Degrade this scene only. Each new rally and award gets a fresh
          // decoder budget rather than inheriting an indefinite Lite mode.
          a.mode='Lite';
          this.renderer.resize(a.mode);
          this.onState({status:'adaptive',mode:a.mode,reason:'frame-time'});
        }
      }
    }
    a.previous=now
    this.frame = this.raf((t) => this.tick(t));
  }
  cancel(id, version) {
    if (!integer(version) || !idstr(id)) return false;
    const prev = this.seen.get(id);
    if (prev && version <= prev.version) return false;
    this.seen.set(id, {
      version,
      cancelled: true,
      sequence: prev?.sequence ?? -1,
    });
    if(this.seen.size>1024)this.seen.delete(this.seen.keys().next().value);
    this.history.delete(id);
    for (const q of this.queue) q.events = q.events.filter((e) => e.id !== id);
    this.queue = this.queue.filter((q) => q.events.length);
    if (this.active?.bundle.events.some((e) => e.id === id)) {
      const b = this.active.bundle;
      b.events = b.events.filter((e) => e.id !== id);
      if (b.events.length) this.replace(b);
      else {
        this.finish();
        this.schedule();
      }
    }
    return true;
  }
  replay(id) {
    let e = this.history.get(id);
    if (!e || this.dead) return false;
    this.stop();
    this.start({
      rallyId: e.rallyId,
      events: [...this.history.values()].filter((x) => x.rallyId === e.rallyId),
      at: this.clock(),
    });
    return true;
  }
  cancelRally(rallyId) {
    const matches = [...this.history.values()].filter(
      (x) => x.rallyId === rallyId,
    );
    if (this.active?.bundle.rallyId === rallyId) this.finish();
    this.queue = this.queue.filter((b) => b.rallyId !== rallyId);
    for (const x of matches) this.cancel(x.id, x.version + 1);
    this.schedule();
    return matches.length;
  }
  revoke(profile) {
    this.permission?.revoke(profile);
  }
  offline() {
    this.permission?.offline();
  }
  online() {
    this.permission?.online();
  }
  setQuality(mode) {
    if (!Object.hasOwn(MODES, mode)) throw Error("Unknown quality");
    this.mode = mode;
    this.renderer.resize(mode);
    if (this.active) {
      this.active.mode=mode;this.active.waitUntil=0;this.active.slowCadence=false;this.active.slow=0;
      this.renderer.prepare?.(this.active.main, mode);
      this.active.end = Math.max(duration(this.active.main, mode),(this.clock()-this.active.start)/1000+.44);
      this.paint(this.active, this.clock());
    }
  }
  setAudio({ muted = this.muted, volume = this.volume ?? 0.6 } = {}) {
    this.muted = Boolean(muted);
    this.volume = Math.max(0, Math.min(1, Number(volume) || 0));
    this.sound?.set?.(this.muted, this.volume);
  }
  finish() {
    const a = this.active;
    if (!a) return;
    this.active = null;
    this.caf(this.frame);
    this.frame = null;
    a.sessions.forEach((s) => s.stop());
    this.sound?.stop();
    this.renderer.clear();
    this.onState({ status: "idle" });
  }
  stop() {
    clearTimeout(this.timer);
    this.timer = null;
    this.queue = [];
    this.finish();
    this.renderer.clear();
  }
  dispose() {
    if (this.dead) return;
    this.stop();
    this.dead = true;
    this.permission?.dispose();
    this.sound?.dispose();
    this.renderer.dispose();
    this.seen.clear();
    this.history.clear();
    this.streaks.clear();
  }
}
