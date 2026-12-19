const clamp = (x) => Math.max(0, Math.min(1, x)),
  ease = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x)),
  mix = (a, b, t) => a + (b - a) * t;
const v = (x, y, z) => ({ x, y, z }),
  R = 0.245;
// Piecewise trajectories are in actual court coordinates. y is the centre of the ball.
// Segment knots are chosen for the visual storyboard, not derived from match tracking.
const PATHS = {
  ace: [
    [0, -3.6, 3.8, -7],
    [0.55, -1, 3.4, 0],
    [1.4, 1.45, R, 4.96],
    [1.72, 1.95, 0.85, 5.9],
  ],
  attack: [
    [0, -1.7, 3.4, -3],
    [0.58, -0.8, 3.6, 0],
    [82 / 60, -0.37, R, 5.9],
    [1.72, 0.1, 1, 6.6],
  ],
  tip: [
    [0, -1.8, 2.9, -2.8],
    [0.72, -0.8, 3.1, -0.2],
    [1.04, -0.2, 2.8, 0.8],
    [1.78, 1.7, R, 2.9],
    [2.04, 1.9, 0.55, 3.2],
  ],
  assist: [
    [0, 2.8, 1.2, -6],
    [0.6, 1, 2.9, -3.7],
    [1.04, -0.6, 4.3, -1.9],
    [1.55, -2.8, 3.3, -0.9],
  ],
  openCourt: [
    [0, -3, 3.4, -3.2],
    [0.62, -1.7, 3.8, 0],
    [1.56, 3.1, R, 6.4],
    [1.8, 3.3, 0.65, 6.6],
  ],
  doubleBlock: [
    [0, 0.1, 3.5, -4],
    [0.88, 0.1, 3.0, -0.585],
    [1.12, 0.1, 3.15, -1.9],
    [1.78, 0.5, R, -4],
  ],
  block: [
    [0, 1.1, 3.6, -4],
    [0.88, 1.1, 3.1, -0.55],
    [1.16, 1.2, 3.25, -2.2],
    [1.76, 1.5, R, -4],
  ],
  setterKill: [
    [0, -2.2, 1.9, -3],
    [0.66, -0.8, 3.3, -0.65],
    [1.02, 0.58, 2.77, 0.82],
    [1.7, 2.9, R, 3.3],
    [1.95, 3, 0.6, 3.6],
  ],
  save: [
    [0, -2.7, 3.5, -4.5],
    [1.02, -1.4, 0.405, -2.2],
    [1.48, -0.4, 2.4, -1.2],
    [1.86, 0.8, 3.3, -0.7],
  ],
};
export function ballAt(type, t) {
  let path = PATHS[type];
  if (!path) return null;
  let a = path[0],
    b = path[1];
  for (let j = 1; j < path.length; j++) {
    a = path[j - 1];
    b = path[j];
    if (t <= b[0]) break;
  }
  let u = clamp((t - a[0]) / (b[0] - a[0]));if(type==='tip'){if(b[0]===.72)u=1-(1-u)**1.5;if(b[0]===1.78)u=u**1.5}if(type==='save'&&b[0]===1.02)u=1-(1-u)**1.5;
  return v(
    mix(a[1], b[1], u),
    mix(a[2], b[2], u) +
      Math.sin(u * Math.PI) * (type === "assist" ? 0.22 : 0.04),
    mix(a[3], b[3], u),
  );
}
