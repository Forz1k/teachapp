// Read-only candidate adapter for the existing public projection (main, public-portal.js
// blob 63e771c14450a70537d3a905f3336dcb156c196f). Import the authoritative helpers
// from TeachApp; this module deliberately does not implement its scoring rules.
import { LEVELS } from "./catalog.js";
const pair = (s) => [s.ours, s.theirs];
const valid = (m) =>
  m &&
  typeof m.id === "string" &&
  Number.isInteger(m.set) &&
  m.set > 0 &&
  m.score &&
  pair(m.score).every((x) => Number.isSafeInteger(x) && x >= 0) &&
  Array.isArray(m.events) &&
  m.setsWon &&
  pair(m.setsWon).every((x) => Number.isSafeInteger(x) && x >= 0) &&
  Array.isArray(m.sets);
const last = (m) => m.events.at(-1),
  signature = (m) =>
    JSON.stringify([
      m.set,
      m.score,
      m.status,
      m.events,
      m.spotlight,
      m.setsWon,
      m.sets,
      m.stats,
    ]);
export class TeachAppPublicAdapter {
  constructor({
    engine,
    liveFeedback,
    createLiveFeedbackGate,
    liveDrama,
    publicMatchMoments,
    confirmedLeaders = () => [],
    profileFor = () => null,
  }) {
    if (
      ![
        liveFeedback,
        createLiveFeedbackGate,
        liveDrama,
        publicMatchMoments,
      ].every((f) => typeof f === "function")
    )
      throw Error("Inject existing TeachApp public-portal helpers");
    Object.assign(this, {
      engine,
      liveFeedback,
      createLiveFeedbackGate,
      liveDrama,
      publicMatchMoments,
      profileFor,
      confirmedLeaders,
    });
    this.gate = createLiveFeedbackGate();
    this.before = null;
    this.seq = 0;
    this.lastRally = [];
    this.dramas = new Set();
    this.lastAward = null;
  }
  reset(match) {
    this.before = match;
    this.engine.connect({ matchId: match.id, sequence: this.seq });
    this.gate(match);
    this.lastRally = [];
    this.lastAward = null;
    this.awardKey = this.awardData(match)?.key;
    let d = this.liveDrama(match, "");
    this.dramas = new Set(d ? [d.key] : []);
  }
  awardData(m) {
    const number =
      m.status === "finished" && m.spotlight?.kind === "mvp"
        ? m.spotlight.ours
        : null;
    if (!Number.isInteger(number) || number < 1) return null;
    const s = m.stats?.find((x) => x.side === "ours" && x.number === number);
    if (!s) return null;
    const stats = {
      points: s.points,
      attackKills: s.attack,
      aces: s.ace,
      blocks: s.block,
    };
    const leaders=this.confirmedLeaders(m,number);return { number, stats,leaders, key: JSON.stringify([number, stats,leaders]) };
  }
  updateAward(m, team, created) {
    const data = this.awardData(m);
    if (this.awardKey === data?.key) return;
    this.awardKey = data?.key;
    if (this.lastAward) this.engine.cancel(this.lastAward, 2);
    this.lastAward = null;
    if (!data) return;
    const sequence = ++this.seq,
      id = m.id + "/mvp/" + sequence;
    if (
      this.engine.ingest({
        id,
        matchId: m.id,
        version: 1,
        sequence,
        rallyId: id,
        type: "mvp",
        matchStatus: "finished",
        team,
        players: [
          {
            number: data.number,
            profile: this.profileFor(m, "ours", data.number),
          },
        ],
        stats: data.stats,leaders:data.leaders,leadersConfirmed:true,
      })
    ) {
      this.lastAward = id;
      created.push(id);
    }
  }
  disconnect() {
    this.engine.offline();
    this.engine.stop();
    this.before = null;
  }
  // Called only on snapshots already accepted by TeachApp (readPortal + freshness/CAS).
  accept(match, team, { fresh = true } = {}) {
    if (!fresh || !valid(match)) {
      this.disconnect();
      return [];
    }
    if (!this.before || this.before.id !== match.id) {
      this.reset(match);
      this.engine.online();
      return [];
    }
    const before = this.before;
    this.before = match;
    if (signature(before) === signature(match)) {
      this.gate(match);
      return [];
    }
    const confirmed = this.liveFeedback(before, match, team),
      high = this.gate(match),
      created = [];
    if (!confirmed || !high) {
      // Score regression, edits and skipped snapshots must never trigger retrospective effects.
      const changed =
        before.set !== match.set ||
        before.score.ours !== match.score.ours ||
        before.score.theirs !== match.score.theirs ||
        JSON.stringify(last(before)) !== JSON.stringify(last(match)) ||
        before.status !== match.status;
      if (changed) {
        if (before.set === match.set)
          for (const id of this.lastRally) this.engine.cancel(id, 2);
        this.lastRally = [];
        if (before.set !== match.set) this.engine.stop();
      }
      this.updateAward(match, team, created);
      return created;
    }
    this.lastRally = [];
    const row = last(match);
    if (
      !row ||
      row.side !== "ours" ||
      row.set !== match.set ||
      row.score !== match.score.ours + ":" + match.score.theirs
    ) {
      this.updateAward(match, team, created);
      return created;
    }
    const rallyId = confirmed.key,
      base = {
        matchId: match.id,
        version: 1,
        rallyId,
        team,
        score: pair(match.score),
        sets: pair(match.setsWon),
        setScores: match.sets.map(pair),
        matchStatus: match.status,
      };
    const person = (number) => ({
      number,
      profile: this.profileFor(match, "ours", number) || null,
    });
    const emit = (type, extra = {}) => {
      const e = {
        ...base,
        id: rallyId + "/" + type,
        sequence: ++this.seq,
        type,
        players: [],
        ...extra,
      };
      if (this.engine.ingest(e)) created.push(e.id);
    };
    const kind = {
      ace: "ace",
      kill: row.cleanAttack === true ? "openCourt" : "attack",
      tip: "tip",
      block: "block",
    }[row.kind];
    if (
      kind &&
      row.actor === "ours" &&
      Number.isInteger(row.number) &&
      row.number > 0
    )
      emit(kind, { players: [person(row.number)] });
    // The actual publicMatchMoments helper resets series on score gaps and set changes.
    const moment = this.publicMatchMoments(match).at(-1);
    const run = Number(
      moment?.notes
        ?.find((s) => s.startsWith("Серия: "))
        ?.match(/^Серия: (\d+)/)?.[1],
    );
    if (Object.hasOwn(LEVELS, run)) emit("streak", { streak: run });
    const drama = this.liveDrama(match, team);
    if (drama && !this.dramas.has(drama.key)) {
      this.dramas.add(drama.key);
      if (
        (drama.kind === "setPoint" || drama.kind === "matchPoint") &&
        match.spotlight?.ours === true
      )
        emit(drama.kind);
      if (
        drama.kind === "comeback" &&
        drama.side === "ours" &&
        drama.phase === "ahead"
      )
        {
 const points=[]
 for(const event of [...match.events].reverse()){
 if(event.set!==match.set||!/^\d+:\d+$/.test(event.score))break
 const p=event.score.split(':').map(Number)
 if(points.length){
 const dx=points[0][0]-p[0],dy=points[0][1]-p[1]
 if(dx<0||dy<0||dx+dy!==1)break
 }
 points.unshift(p)
 if(points.length===30||p[0]+p[1]<=match.spotlight?.from)break
 }
 emit('comeback',{progress:points})
 }
    }
    if (
      confirmed.kind === "match" &&
      match.status === "finished" &&
      match.setsWon.ours > match.setsWon.theirs
    )
      emit("matchWin");
    else if (
      confirmed.kind === "set" &&
      match.sets?.[match.set - 1]?.ours > match.sets?.[match.set - 1]?.theirs
    )
      emit("setWin");
    // Owl Mode can only be requested manually.
    this.lastRally = created.slice();
    // MVP is an explicit confirmed award, not inferred from points. Keep it separate
    // from the winning rally, so the owner can request replay after the win scene.
    this.updateAward(match, team, created);
    return created;
  }
}
