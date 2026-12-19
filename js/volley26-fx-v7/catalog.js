// Candidate visual identifiers. Not asserted to be TeachApp wire identifiers.
export const CATALOG = Object.freeze(
  Object.fromEntries(
    [
      ["ace", "ACE!", "Sonic Strike", "individual", "#fa3767", 4, "point"],
      [
        "attack",
        "АТАКА!",
        "Power Impact",
        "individual",
        "#fa3767",
        4.2,
        "point",
      ],
      [
        "block",
        "БЛОК!",
        "Titanium Wall",
        "individual",
        "#729dff",
        4.4,
        "point",
      ],
      ["tip", "СКИДКА!", "Silent Touch", "individual", "#c4a4ff", 4.2, "point"],
      [
        "assist",
        "АССИСТ!",
        "Perfect Connection",
        "individual",
        "#5ee1ed",
        4.2,
        "assist",
      ],
      [
        "openCourt",
        "АТАКА В ЧИСТОЕ ПОЛЕ",
        "Precision Strike",
        "individual",
        "#ffb18e",
        4.2,
        "point",
      ],
      [
        "doubleBlock",
        "ДВОЙНОЙ БЛОК",
        "Twin Fortress",
        "individual",
        "#769fff",
        4.4,
        "point",
      ],
      [
        "setterKill",
        "АТАКА СВЯЗУЮЩЕЙ",
        "Unexpected Strike",
        "individual",
        "#e9a6ff",
        4.4,
        "point",
      ],
      [
        "save",
        "СПАСЕНИЕ МЯЧА",
        "Last Second",
        "individual",
        "#75d4ff",
        4.2,
        "save",
      ],
      ["streak", "СЕРИЯ!", "Owl Inferno", "team", "#ff6640", 4.5, "streak"],
      ["setPoint", "СЕТБОЛ", "Set Point", "team", "#e0d9e3", 3.5, "score"],
      ["matchPoint", "МАТЧБОЛ", "Match Point", "team", "#f4c778", 4.1, "score"],
      ["comeback", "КАМБЭК!", "Rise Again", "team", "#f74070", 4.5, "score"],
      [
        "setWin",
        "ПАРТИЯ ЗА НАМИ!",
        "Set Victory",
        "team",
        "#ffbd7d",
        4.6,
        "score",
      ],
      ["matchWin", "ПОБЕДА!", "Victory", "team", "#ffcd7d", 7, "score"],
      ["owlMode", "OWL MODE", "Owl Mode", "team", "#fa3767", 5.5, "slogan"],
      ["mvp", "MVP МАТЧА", "Golden Champion", "award", "#ffdb86", 7.5, "award"],
    ].map(([key, title, concept, kind, color, duration, metric]) => [
      key,
      Object.freeze({ key, title, concept, kind, color, duration, metric }),
    ]),
  ),
);
export const LEVELS = Object.freeze({
  3: "СЕРИЯ!",
  5: "НА КУРАЖЕ!",
  7: "НЕУДЕРЖИМЫ!",
  10: "ДОМИНИРОВАНИЕ!",
});
export const MODES = Object.freeze({
  Cinematic: { w: 1920, h: 1080, fps: 60 },
  Standard: { w: 1280, h: 720, fps: 30 },
  Broadcast: { w: 1280, h: 720, fps: 30 },
  Lite: { w: 640, h: 360, fps: 20 },
});
export const PRIORITY = {
  matchWin: 100,
  setWin: 90,
  mvp: 85,
  ace: 70,
  attack: 70,
  block: 70,
  tip: 70,
  openCourt: 70,
  doubleBlock: 70,
  setterKill: 70,
  assist: 35,
  save: 30,
  streak: 25,
  matchPoint: 20,
  setPoint: 15,
  comeback: 20,
  owlMode: 10,
};
export function duration(event, mode) {
  return mode === "Broadcast"
    ? Math.min(3, CATALOG[event.type].duration)
    : mode === "Lite"
      ? Math.min(2.4, CATALOG[event.type].duration)
      : CATALOG[event.type].duration;
}
