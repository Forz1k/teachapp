const events = ["ACE!", "АТАКА!", "БЛОК!", "СЕРИЯ!", "MVP МАТЧА"],
  players = [8, 10, 11, 6, 6];
export function overlay(c, img, i, t, opts = {}) {
  let n = opts.number || players[i],
    P = opts.person?.photo ? [opts.person.name, opts.person.role] : null,
    photo = img[n] || img.kit,
    m = i === 4,
    run = i === 3;
  let ease = (x) => {
    x = Math.max(0, Math.min(1, x));
    return x * x * (3 - 2 * x);
  };
  let name = P ? P[0] : "Игрок №" + n,
    team = opts.team || "Гимназия №26",
    accent = i === 2 ? "#628bff" : m ? "#ffc069" : "#ff2b63";
  c.save();
  function text(
    s,
    x,
    y,
    size,
    max,
    col = "white",
    skew = 0,
    center = false,
    weight = 0,
  ) {
    c.save();
    c.translate(x, y);
    c.transform(1, 0, -skew, 1, 0, 0);
    c.font = "bold " + size + "px Volley";
    c.textAlign = center ? "center" : "left";
    let fit = Math.min(1, max / c.measureText(s).width);
    c.scale(fit, Math.min(1, fit * 1.12));
    c.fillStyle = col;
    c.lineJoin = "round";
    if (weight) {
      c.lineWidth = weight;
      c.strokeStyle = col;
      c.strokeText(s, 0, 0);
    }
    c.fillText(s, 0, 0);
    c.restore();
  }
  function gradient(y, end, ...cols) {
    let g = c.createLinearGradient(0, y, 0, end);
    cols.forEach((v, j) => g.addColorStop(j / (cols.length - 1), v));
    return g;
  }
  function light(x, y, w, h, col) {
    c.save();
    c.translate(x, y);
    c.scale(w, h);
    let g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, col);
    g.addColorStop(1, col.slice(0, 7) + "00");
    c.fillStyle = g;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }
  let start = [2.04, 1.9, 1.86, 2.01, 0.36][i];
  let u = ease((t - start) / (m ? 1.17 : 0.51)),
    v = ease((t - (m ? 1.94 : start + 0.118)) / 0.402);
  if (opts.portrait) {
    c.restore();
    c.save();
    c.scale(c.canvas.width / 1080, c.canvas.height / 1920);
    let w = n === 26 ? 634 : 1038,
      h = (w * photo.height) / photo.width;
    let x = 291 - w / 2 + (n === 8 ? 44 : 0),
      y = 409 + (1 - u) * 158;
    c.save();
    c.beginPath();
    c.rect(0, 0, 1080, 1101);
    c.clip();
    c.beginPath();
    c.moveTo(-60, 1190);
    c.lineTo(1170, 1190);
    c.lineTo(1170, 1420 - u * 1750);
    c.lineTo(-60, 1120 - u * 1750);
    c.closePath();
    c.clip();
    light(186, 751, 599, 978, "#ffc47195");
    c.shadowColor = "#fed89ba6";
    c.shadowBlur = 24;
    c.shadowOffsetX = -9;
    c.drawImage(photo, x, y, w, h);
    if (!P) text(String(n), 291, y + 466, 151, 248, "white", 0, true);
    c.restore();
    c.globalAlpha = v;
    text(name + "   №" + n, 540, 1210, 59, 940, "#fff5dc", 0, true);
    text(P ? P[1] : team, 540, 1276, 35, 880, "#ffdea2", 0, true);
    ["ОЧКИ", "АТАКИ", "ЭЙСЫ", "БЛОКИ"].forEach((a, j) => {
      c.globalAlpha = ease((t - 2.17 - j * 0.13) / 0.34);
      text(
        String((opts.stats || [15, 11, 2, 2])[j]),
        156 + 256 * j,
        1370,
        74,
        210,
        "#fff2ce",
        0,
        true,
      );
      text(a, 156 + 256 * j, 1422, 29, 235, "#efc88d", 0, true);
    });
    c.globalAlpha = v;
    text(
      "ДЕМО  /  УСЛОВНАЯ СТАТИСТИКА",
      540,
      1544,
      22,
      978,
      "#fbd699",
      0,
      true,
    );
    c.restore();
    return;
  }
  if (u && !run) {
    c.save();
    let cx = m ? 480 : 404,
      bottom = m ? 708 : 737,
      top = m ? 68 : 302;
    let width =
      ({ 6: 633, 8: 583, 10: 610, 11: 605 }[n] || 431) * (m ? 1.6 : 0.965);
    if (m && n === 11) width = 900;
    let h = (width * photo.height) / photo.width;
    let x = cx - width / 2 + ({ 6: 3, 8: 27, 10: 5, 11: 28 }[n] || 0),
      y = top + 66 * (1 - u) - (n === 6 ? width * 0.068 : 0);
    c.beginPath();
    c.moveTo(-100, bottom + 9);
    c.lineTo(1700, bottom - 39);
    c.lineTo(1700, -80);
    c.lineTo(-100, -80);
    c.closePath();
    c.clip();
    if (m) {
      c.beginPath();
      c.moveTo(-10, 930);
      c.lineTo(1130, 930);
      c.lineTo(1130, 1040 - u * 1220);
      c.lineTo(-10, 779 - u * 1220);
      c.closePath();
      c.clip();
    }
    c.globalAlpha = m ? 1 : u;
    light(cx - 38, top + 215, width * 0.6, width * 0.65, accent + "50");
    c.shadowColor = m ? "#ffd18d99" : "#ffd3e469";
    c.shadowBlur = m ? 25 : 18;
    c.shadowOffsetX = -8;
    c.drawImage(photo, x, y, width, h);
    c.shadowBlur = 0;
    c.shadowOffsetX = 0;
    if (!P)
      text(String(n), cx, y + width * 0.73, width * 0.27, 240, "#fff", 0, true);
    c.fillStyle = gradient(bottom - 91, bottom, "#23051a00", "#16071b80");
    c.fillRect(0, bottom - 91, 1440, 112);
    c.restore();
  }
  if (!v) {
    c.restore();
    return;
  }
  c.globalAlpha = v;
  if (m) {
    text(
      name + "   №" + n,
      960,
      785 + 19 * (1 - v),
      68,
      1380,
      "#fff8e9",
      0,
      true,
    );
    text(P ? P[1] : team, 960, 843, 35, 1300, "#f5d6b7", 0, true);
    let stats = opts.stats || [15, 11, 2, 2];
    ["ОЧКИ", "АТАКИ", "ЭЙСЫ", "БЛОКИ"].forEach((a, j) => {
      c.globalAlpha = ease((t - 2.17 - j * 0.13) / 0.34);
      text(String(stats[j]), 388 + 381 * j, 951, 77, 280, "#fff2ce", 0, true);
      text(a, 388 + 381 * j, 1002, 30, 275, "#efc88d", 0, true);
    });
    c.globalAlpha = v;
    text(
      "ДЕМО  /  УСЛОВНАЯ СТАТИСТИКА",
      960,
      1064,
      21,
      920,
      "#ffe9c9",
      0,
      true,
    );
  } else {
    c.translate(960, 555);
    c.rotate(-0.028);
    c.translate(-960, -555);
    let x = run ? 628 : 668,
      y = (run ? 553 : 518) + 19 * (1 - v),
      size = run ? 163 : 151;
    let title = opts.title || events[i],
      max = run ? 795 : 539;
    c.shadowColor = accent;
    c.shadowBlur = 14;
    text(title, x + 2, y + 7, size, max, "#39122f", 0.232, false, 7);
    c.shadowBlur = 0;
    text(
      title,
      x,
      y,
      size,
      max,
      gradient(-125, 5, "#fff9ff", "#ffffff", "#e3e1fa"),
      0.232,
      false,
      7,
    );
    if (run) {
      let r = opts.streak || 3;
      c.fillStyle = gradient(574, 692, "#b52e57", "#4b0d27");
      c.beginPath();
      c.roundRect(633, 579, 618, 104, 28);
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = "#ff6594";
      c.stroke();
      text(
        r +
          " " +
          (r % 10 === 1 && r % 100 !== 11
            ? "очко"
            : r % 10 >= 2 && r % 10 <= 4 && !(r % 100 >= 12 && r % 100 <= 14)
              ? "очка"
              : "очков") +
          " подряд",
        941,
        653,
        59,
        581,
        "#fff",
        0,
        true,
      );
    } else {
      text(name, x, 612, 62, 766, "#fff6fa", 0, false, 1);
      text(team + "   ·   №" + n, x + 2, 688, 43, 675, "#f1dae6");
      text("+1 очко", 1402, 512, 54, 261, "#fff6ff", 0.05, true);
    }
  }
  c.restore();
}

import { LEVELS } from "./catalog.js";
const ease = (x) =>
  Math.min(1, Math.max(0, x)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, x)));
export function classicFrame(ctx, v, t, e, i, p, r, kit) {
  const n = e.streak || 3,
    level = [3, 5, 7, 10].indexOf(n);
  ctx.save();
  if (i === 3 && level > 0) {
    const z =
      1 +
      0.085 * level * (1 - ease(t / 2.5)) +
      0.018 * level * (1 + Math.sin(t * level * 1.6));
    ctx.translate(960, 540);
    ctx.scale(z, z);
    ctx.rotate(
      [0, 0.034, -0.062, 0.081][level] * Math.cos(t * 2) * (1 - ease(t / 2.3)),
    );
    ctx.translate(-960, -540);
  }
  ctx.drawImage(v, 0, 0, 1920, 1080);
  if (i === 3 && level > 0) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.6 * ease((t - 2) / 0.4);
    for (let j = 0; j < level * 4; j++) {
      const u = (t * (0.82 + 0.13 * level + (j % 3) * 0.17) + j * 0.47) % 1;
      const x =
        1577 +
        Math.sin(j * 19 + t * level) * 94 * (1 - u * 0.68) +
        u * level * 18 * Math.cos(4 * t + j);
      const y = 684 - u * (162 + level * 56),
        w = (1 - u) * 57 + 7,
        h = 94 + level * 16;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(0.31 * Math.sin(t * 7 + j));
      ctx.scale(w, h);
      let g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, "rgba(255,154,21," + 0.82 * (1 - u) + ")");
      g.addColorStop(0.52, "rgba(247,55,7," + 0.47 * (1 - u) + ")");
      g.addColorStop(1, "#ec3d0000");
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
    ctx.fillStyle = "#ffae52";
    for (let j = 0; j < level * 51; j++) {
      let u = (j * 0.712 + t * (0.36 + (j % 4) * 0.11)) % 1;
      ctx.fillRect(
        1580 + Math.sin(j * 261 + t * 3) * (114 + u * 110),
        720 - u * 638,
        3,
        7,
      );
    }
    ctx.restore();
  }
  overlay(ctx, { [p?.number]: r?.photo, kit }, i, t, {
    number: p?.number,
    person: r,
    title: i === 3 ? LEVELS[n] : null,
    team: e.team,
    streak: n,
  });
  ctx.restore();
}
