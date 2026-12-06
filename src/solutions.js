// Recorded single-shot solutions, written by tools/solve.mjs + recenter.mjs and re-verified in the browser by tools/e2e.mjs.
// yaw: radians, 0 = toward -Z, + = toward +X.  power: 0..1.  t: obstacle clock tick (120 Hz) at release for timed holes.
// tol: half-widths of a box around (yaw, power) in which every shot makes (t fixed); t is the half-window in ticks (found by tools/box.mjs).
export const SOL = {
  1: {yaw: 0, power: 0.575, t: 0, tol: {yaw: 0.08, power: 0.04, t: 0}},
  2: {yaw: -0.2067, power: 0.6755, t: 0, tol: {yaw: 0.023, power: 0.029, t: 0}},
  3: {yaw: 0, power: 0.8265, t: 134, tol: {yaw: 0.0355, power: 0.068, t: 47}},
  4: {yaw: -0.0114, power: 0.8618, t: 0, tol: {yaw: 0.021, power: 0.034, t: 0}},
  5: {yaw: 0.7147, power: 0.8895, t: 0, tol: {yaw: 0.0395, power: 0.026, t: 0}},
  6: {yaw: 0.293, power: 0.6855, t: 0, tol: {yaw: 0.0335, power: 0.074, t: 0}},
  7: {yaw: 0, power: 0.391, t: 465, tol: {yaw: 0.018, power: 0.051, t: 204}},
  8: {yaw: 0.2227, power: 0.7197, t: 165, tol: {yaw: 0.048, power: 0.043, t: 39}},
  9: {yaw: -0.0418, power: 0.8035, t: 364, tol: {yaw: 0.0195, power: 0.019, t: 42}},
};
